/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { z } from 'zod';
import { describe, expect, it, vi } from 'vitest';
import { MIN_PASSWORD_LENGTH } from '../../../../../supabase/functions/_shared/password-policy';

// Execute the actual Deno handler with in-memory platform adapters. No external
// service is called, and the authorization logic is not copied into the tests.
const path = resolve('supabase/functions/manage-users/index.ts');
const source = ts.createSourceFile('index.ts',readFileSync(path,'utf8'),ts.ScriptTarget.Latest,true);
const withoutImports = ts.factory.updateSourceFile(source,
  source.statements.filter(statement=>!ts.isImportDeclaration(statement)));
const executable = ts.transpileModule(ts.createPrinter().printFile(withoutImports),{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None},
}).outputText;
const CALLER_ID = '10000000-0000-4000-8000-000000000001';
const TARGET_ID = '20000000-0000-4000-8000-000000000002';

const setup = (role: string, active = true) => {
  const profiles = new Map([
    [CALLER_ID,{id:CALLER_ID,role,is_active:active}],
    [TARGET_ID,{id:TARGET_ID,role:'cashier',is_active:true}],
  ]);
  const auditInsert=vi.fn().mockResolvedValue({data:null,error:null});
  const client = {
    auth:{
      getUser:vi.fn().mockResolvedValue({data:{user:{id:CALLER_ID,
        user_metadata:{role:'admin'},app_metadata:{role:'admin'}}},error:null}),
      admin:{
        listUsers:vi.fn().mockResolvedValue({data:{users:[] as {id:string;email:string;created_at:string;last_sign_in_at?:string}[]},error:null}),
        updateUserById:vi.fn().mockResolvedValue({data:{},error:null}),
        createUser:vi.fn().mockResolvedValue({data:{user:{id:TARGET_ID,email:'new@example.com'}},error:null}),
        deleteUser:vi.fn().mockResolvedValue({data:{},error:null}),
      },
    },
    auditInsert,
    from:vi.fn((table:string) => {
      let id = '';
      const query = {
          insert:table==='admin_user_update_failures'?auditInsert:vi.fn(),
        select:()=>query,
        eq:(_column:string,value:string)=>{id=value;return query;},
        in:()=>query,
        single:async()=>({data:profiles.get(id) ?? null,error:null}),
        then:(resolve:(value:unknown)=>unknown)=>Promise.resolve({data:[...profiles.values()],error:null}).then(resolve),
      };
      return query;
    }),
    rpc:vi.fn().mockResolvedValue({data:true,error:null}),
  };
  let handler: ((request:Request)=>Promise<Response>) | undefined;
  runInNewContext(executable,{
    Deno:{env:{get:(name:string)=>name==='ALLOWED_ORIGINS'?'https://test-app.invalid':'test-value'}},
    createClient:()=>client,z,Response,URL,console,MIN_PASSWORD_LENGTH,
    serve:(callback:(request:Request)=>Promise<Response>)=>{handler=callback;},
  });
  if(!handler)throw new Error('Handler was not registered');
  const request = (body:object, token:string|null = 'verified-token', action='update-user', method='PATCH') => handler!(new Request(
    `https://project.supabase.co/functions/v1/manage-users/${action}`,{
      method,headers:{'Content-Type':'application/json',Origin:'https://test-app.invalid',
        ...(token?{Authorization:`Bearer ${token}`}:{})},...(method === 'GET' ? {} : {body:JSON.stringify({id:TARGET_ID,...body})}),
    }));
  return {client,profiles,request};
};

describe('account management is exclusive to an active General Manager',()=>{
  it('loads only the requested page and rejects invalid pages', async () => {
    const { client, request } = setup('admin');
    const response = await request({}, 'verified-token', 'users-page?page=2', 'GET');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ users: [], nextPage: null });
    expect(client.auth.admin.listUsers).toHaveBeenCalledWith({ page: 2, perPage: 50 });
    expect((await request({}, 'verified-token', 'users-page?page=0', 'GET')).status).not.toBe(200);
  });
  it('reserves an account operation without storing the password and recovers its result', async () => {
    const { client, request } = setup('admin');
    const operationId = '30000000-0000-4000-8000-000000000003';
    const upsert = vi.fn(() => ({ select: async () => ({ data: [{ operation_id: operationId }], error: null }) }));
    const originalFrom = client.from.getMockImplementation()!;
    client.from.mockImplementation((table: string) => table === 'admin_account_creations'
      ? { upsert } as unknown as ReturnType<typeof originalFrom> : originalFrom(table));
    client.rpc.mockImplementation(async (name: string) => name === 'finalize_admin_created_account'
      ? { data: { status: 'complete', id: TARGET_ID, email: 'new@example.com' }, error: null }
      : { data: true, error: null });
    const response = await request({ operationId, email: 'new@example.com', password: 'New-test-password-123',
      displayName: 'New', role: 'cashier' }, 'verified-token', 'create-user', 'POST');
    expect(response.status).toBe(201);
    expect(JSON.stringify(upsert.mock.calls)).not.toContain('New-test-password-123');
    expect(client.auth.admin.createUser).toHaveBeenCalledWith(expect.objectContaining({
      app_metadata: { admin_creation_operation_id: operationId },
    }));
    const recovered = await request({ operationId }, 'verified-token', 'recover-create-user', 'POST');
    expect(await recovered.json()).toMatchObject({ status: 'complete', id: TARGET_ID });
    expect(client.auth.admin.createUser).toHaveBeenCalledTimes(1);
  });
  for(const [role,active] of [['manager',true],['cashier',true],['admin',false]] as const){
    for(const [operation,body] of [
      ['password reset',{password:'New-test-password-123'}],
      ['role change',{role:'admin'}],
      ['combined change',{role:'manager',password:'New-test-password-123'}],
    ] as const){
      it(`${role} (${active?'active':'disabled'}) cannot perform ${operation}`,async()=>{
        const {client,request}=setup(role,active);
        expect((await request(body)).status).toBe(403);
        expect(client.auth.admin.updateUserById).not.toHaveBeenCalled();
        expect(client.rpc).not.toHaveBeenCalled();
      });
    }
  }

  it('rejects a request without a verified caller',async()=>{
    const {client,request}=setup('admin');
    expect((await request({password:'New-test-password-123'},null)).status).toBe(401);
    expect(client.auth.admin.updateUserById).not.toHaveBeenCalled();
  });

  it('rejects an account without a profile',async()=>{
    const {client,profiles,request}=setup('admin');
    profiles.delete(CALLER_ID);
    expect((await request({password:'New-test-password-123'})).status).toBe(403);
    expect(client.auth.admin.updateUserById).not.toHaveBeenCalled();
  });

  it('allows an active General Manager to reset another account password',async()=>{
    const {client,request}=setup('admin');
    expect((await request({password:'New-test-password-123'})).status).toBe(200);
    expect(client.auth.admin.updateUserById).toHaveBeenCalledWith(TARGET_ID,{password:'New-test-password-123'});
  });

  it('passes role changes through the service-only RPC with the verified actor',async()=>{
    const {client,request}=setup('admin');
    expect((await request({role:'manager'})).status).toBe(200);
    expect(client.rpc).toHaveBeenCalledWith('admin_update_profile',{
      p_actor_id:CALLER_ID,p_user_id:TARGET_ID,p_display_name:null,p_role:'manager',p_is_active:null,
    });
  });

  it('reports and audits when Auth updates but the profile RPC fails',async()=>{
    const {client,request}=setup('admin');
    client.rpc.mockImplementation(async (name:string)=>name==='admin_update_profile' ? {data:null,error:{message:'database detail must not leak'}} : {data:true,error:null});
    const response=await request({password:'New-test-password-123',role:'manager'});
    const body=await response.json();
    expect(response.status).toBe(409);
    expect(body).toMatchObject({
      error:'Authentication updated, but profile update failed. Refresh users before retrying.',
      partial_update:{auth_updated:true,profile_updated:false,audit_recorded:true},
    });
    expect(JSON.stringify(body)).not.toContain('New-test-password-123');
    expect(client.auth.admin.updateUserById).toHaveBeenCalledWith(TARGET_ID,{password:'New-test-password-123'});
    expect(client.from).toHaveBeenCalledWith('admin_user_update_failures');
    expect(client.auditInsert).toHaveBeenCalledWith(expect.objectContaining({
      actor_id:CALLER_ID,target_id:TARGET_ID,auth_fields:['password'],profile_fields:['role'],
      failed_stage:'profile_update',
    }));
    expect(JSON.stringify(client.auditInsert.mock.calls)).not.toContain('New-test-password-123');
  });
});

describe('account reconciliation and authorization changes',()=>{
  it('keeps the local Auth configuration aligned with the shared policy',()=>{
    const config=readFileSync(resolve('supabase/config.toml'),'utf8');
    expect(config).toMatch(new RegExp(`^minimum_password_length = ${MIN_PASSWORD_LENGTH}$`,'m'));
  });
  it('rejects new passwords shorter than 12 characters before calling Auth',async()=>{
    const {client,request}=setup('admin');
    expect((await request({password:'elevenchars'})).status).toBe(400);
    expect((await request({email:'new@example.com',password:'elevenchars',displayName:'New',role:'cashier'},
      'verified-token','create-user','POST')).status).toBe(400);
    expect(client.auth.admin.updateUserById).not.toHaveBeenCalled();
    expect(client.auth.admin.createUser).not.toHaveBeenCalled();
    expect((await request({password:'twelve-chars'})).status).toBe(200);
  });
  it('records an uncertain Auth update after a transport failure',async()=>{
    const {client,request}=setup('admin');
    client.auth.admin.updateUserById.mockRejectedValue(new Error('private transport detail'));
    const response=await request({password:'Secret-test-123'});
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({partial_update:{auth_outcome_unknown:true,audit_recorded:true}});
    expect(client.auditInsert).toHaveBeenCalledWith(expect.objectContaining({
      failed_stage:'auth_update_unknown',auth_fields:['password'],
    }));
  });
  it('does not delete an account when the profile RPC outcome is unknown',async()=>{
    const {client,request}=setup('admin');
    client.rpc.mockImplementation(async (name:string)=>{
      if(name==='admin_update_profile') throw new Error('transport failed');
      return {data:true,error:null};
    });
    const response=await request({email:'new@example.com',password:'Secret-test-123',displayName:'New',role:'cashier'},'verified-token','create-user','POST');
    expect(response.status).toBe(409);
    expect(client.auth.admin.deleteUser).not.toHaveBeenCalled();
    expect(client.auditInsert).toHaveBeenCalledWith(expect.objectContaining({failure_code:'profile_outcome_unknown'}));
  });
  it('reports when a reconciliation cannot be recorded',async()=>{
    const {client,request}=setup('admin');
    client.rpc.mockImplementation(async (name:string)=>name==='admin_update_profile' ? {error:{code:'P0001'}} : {data:true,error:null});
    client.auditInsert.mockRejectedValue(new Error('private database detail'));
    const response=await request({password:'Secret-test-123',role:'manager'});
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({partial_update:{audit_recorded:false}});
  });
  it('records an orphan when provisioning and Auth cleanup both fail',async()=>{
    const {client,request}=setup('admin');
    client.rpc.mockImplementation(async (name:string)=>name==='admin_update_profile' ? {error:{code:'P0001'}} : {data:true,error:null});
    client.auth.admin.deleteUser.mockResolvedValue({data:{},error:{message:'private detail'}});
    const response=await request({email:'new@example.com',password:'Secret-test-123',displayName:'New',role:'cashier'},'verified-token','create-user','POST');
    expect(response.status).toBe(409);
    expect(client.auditInsert).toHaveBeenCalledWith(expect.objectContaining({
      actor_id:CALLER_ID,target_id:TARGET_ID,failed_stage:'create_profile_cleanup',failure_code:'cleanup_failed',
    }));
    expect(JSON.stringify(client.auditInsert.mock.calls)).not.toContain('Secret-test-123');
    expect(JSON.stringify(await response.json())).not.toContain('private detail');
  });
  it('does not change Auth when preflight authorization is revoked',async()=>{
    const {client,request}=setup('admin');
    client.rpc.mockResolvedValue({data:null,error:{code:'42501'}});
    expect((await request({password:'Secret-test-123'})).status).toBe(403);
    expect(client.auth.admin.updateUserById).not.toHaveBeenCalled();
  });
  it('records an Auth change if authorization is revoked while Auth runs',async()=>{
    const {client,request}=setup('admin');
    client.rpc.mockResolvedValueOnce({data:true,error:null}).mockResolvedValueOnce({data:null,error:{code:'42501'}});
    const response=await request({password:'Secret-test-123'});
    expect(response.status).toBe(409);
    expect(client.auditInsert).toHaveBeenCalledWith(expect.objectContaining({
      target_id:TARGET_ID,failed_stage:'auth_authorization_recheck',auth_fields:['password'],
    }));
  });
});
