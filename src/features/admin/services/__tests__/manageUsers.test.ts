/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { z } from 'zod';
import { describe, expect, it, vi } from 'vitest';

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
        listUsers:vi.fn().mockResolvedValue({data:{users:[]},error:null}),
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
        single:async()=>({data:profiles.get(id) ?? null,error:null}),
        then:(resolve:(value:unknown)=>unknown)=>Promise.resolve({data:[...profiles.values()],error:null}).then(resolve),
      };
      return query;
    }),
    rpc:vi.fn().mockResolvedValue({data:{success:true},error:null}),
  };
  let handler: ((request:Request)=>Promise<Response>) | undefined;
  runInNewContext(executable,{
    Deno:{env:{get:(name:string)=>name==='ALLOWED_ORIGINS'?'https://test-app.invalid':'test-value'}},
    createClient:()=>client,z,Response,URL,console,
    serve:(callback:(request:Request)=>Promise<Response>)=>{handler=callback;},
  });
  if(!handler)throw new Error('Handler was not registered');
  const request = (body:object, token:string|null = 'verified-token') => handler!(new Request(
    'https://project.supabase.co/functions/v1/manage-users/update-user',{
      method:'PATCH',headers:{'Content-Type':'application/json',Origin:'https://test-app.invalid',
        ...(token?{Authorization:`Bearer ${token}`}:{})},body:JSON.stringify({id:TARGET_ID,...body}),
    }));
  return {client,profiles,request};
};

describe('account management is exclusive to an active General Manager',()=>{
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
    client.rpc.mockResolvedValueOnce({data:null,error:{message:'database detail must not leak'}});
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
