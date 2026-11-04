import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setExchangeRate } from '@/features/settings/services/api';

const db=vi.hoisted(()=>({rpc:vi.fn(),from:vi.fn()}));
vi.mock('@/lib/supabase',()=>({supabase:db}));
describe('atomic exchange rate service',()=>{
  beforeEach(()=>{vi.clearAllMocks();db.rpc.mockResolvedValue({data:225,error:null});});
  it('uses one server transaction without a separate settings write',async()=>{
    expect(await setExchangeRate(146)).toBe(225);
    expect(db.rpc).toHaveBeenCalledExactlyOnceWith('set_exchange_rate',{p_rate:146});
    expect(db.from).not.toHaveBeenCalled();
  });
  it.each([0,-1,NaN,Infinity,-Infinity])('rejects invalid rate %s before sending it',async(rate)=>{
    await expect(setExchangeRate(rate)).rejects.toThrow('finite positive');
    expect(db.rpc).not.toHaveBeenCalled();
  });
  it('reports a server failure instead of declaring success',async()=>{
    db.rpc.mockResolvedValue({data:null,error:{message:'numeric field overflow'}});
    await expect(setExchangeRate(146)).rejects.toThrow('numeric field overflow');
  });
  it('accepts zero affected products for an empty catalog',async()=>{
    db.rpc.mockResolvedValue({data:0,error:null});
    expect(await setExchangeRate(146)).toBe(0);
  });
  it.each([null,{},'225',-1,1.5])('rejects a malformed success response %s',async(data)=>{
    db.rpc.mockResolvedValue({data,error:null});
    await expect(setExchangeRate(146)).rejects.toThrow('Invalid exchange rate update response');
  });
});
