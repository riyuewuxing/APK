import {describe,it,expect,vi} from 'vitest';
import {createLicensedStockProvider,decodeLicensedQuote,decodeLicensedBars} from './licensedStockProvider';
const id={symbol:'AAPL',mic:'XNAS',currency:'USD'};
const q={symbol:'AAPL',mic_code:'XNAS',currency:'USD',close:'200.5',percent_change:'1.2',datetime:'2026-01-05',volume:'1000'};
const meta={symbol:'AAPL',mic_code:'XNAS',currency:'USD',exchange_timezone:'America/New_York',interval:'1day'};
const bar={datetime:'2026-01-05',open:'10',high:'12',low:'9',close:'11',volume:'100'};
const response=(x:unknown)=>new Response(JSON.stringify(x));
describe('documented licensed provider candidate',()=>{
 it('does not infer amount or market cap from quote currency',()=>{expect(decodeLicensedQuote(q,id)).toMatchObject({price:200.5,marketCap:null,amount:null,freshness:'unverified'});expect(()=>decodeLicensedQuote({...q,mic_code:'XNYS'},id)).toThrow('identity');expect(()=>decodeLicensedQuote({...q,currency:'HKD'},id)).toThrow('currency')});
 it('preserves exchange time and refuses duplicate or invalid candles',()=>{expect(decodeLicensedBars({meta,values:[bar,{...bar,datetime:'2026-01-04'}]},id,'1day').bars[0].date).toBe('2026-01-04');expect(()=>decodeLicensedBars({meta,values:[bar,bar]},id,'1day')).toThrow('duplicate');expect(()=>decodeLicensedBars({meta,values:[{...bar,high:'8'}]},id,'1day')).toThrow('Invalid')});
 it('uses explicit authorization header and no key in URL',async()=>{const f=vi.fn(async (url:RequestInfo|URL,init?:RequestInit)=>{expect(String(url)).not.toContain('secret_test');expect(String(url)).toContain('mic_code=XNAS');expect(init?.headers).toEqual({Authorization:'apikey secret_test'});expect(init?.redirect).toBe('error');return response(q)});const p=createLicensedStockProvider('secret_test',f);await expect(p.quote(id)).resolves.toMatchObject({price:200.5});expect(f).toHaveBeenCalledTimes(1)});
 it('limits repeated requests and never exposes upstream credential-bearing messages',async()=>{const f=vi.fn(async()=>response({status:'error',message:'secret_test'}));const p=createLicensedStockProvider('secret_test',f);for(let i=0;i<8;i++)await expect(p.quote(id)).rejects.toThrow('Licensed provider request failed');await expect(p.quote(id)).rejects.toThrow('Local request limit');expect(f).toHaveBeenCalledTimes(8)});
 it('aborts before network',async()=>{const f=vi.fn(async()=>response(q));const c=new AbortController();c.abort();await expect(createLicensedStockProvider('secret_test',f).quote(id,c.signal)).rejects.toMatchObject({name:'AbortError'});expect(f).not.toHaveBeenCalled()});
});
