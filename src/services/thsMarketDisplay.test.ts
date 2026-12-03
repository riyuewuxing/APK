import {afterEach,describe,expect,it,vi} from 'vitest';
import {disableThsDisplay,verifyAndEnableThsDisplay,getThsDisplayStatus,readThsBoardDisplay,readThsMemberDisplay,readThsBoardDaily} from './thsMarketDisplay';
const index='881101.TI',stock='600519.SH';
function fake(deny=false){
 const now=Date.now()-3600000;
 const quote=(thscode:string)=>({thscode,ticker:thscode.slice(0,6),last_price:10,price_change:1,price_change_ratio_pct:11.1,open_price:9,high_price:11,low_price:8,prev_price:9,volume:10000,turnover:1000000});
 return vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
   const u=new URL(String(input));expect(u.origin).toBe('https://fuyao.aicubes.cn');expect(new Headers(init?.headers).get('X-api-key')).toBe('fixture-key');
   let item:unknown[];
   if(u.pathname.endsWith('/ths-index-list'))item=[{thscode:index,name:'合成板块'}];
   else if(u.pathname.endsWith('/ths-stock-list'))item=[{thscode:stock,ticker:'600519',name:'合成股票'}];
   else if(u.pathname.endsWith('/snapshot'))item=[quote(u.searchParams.get('thscodes')!)];
   else if(u.pathname.endsWith('/historical'))item=[{date_ms:now,open_price:9,high_price:11,low_price:8,close_price:10,volume:100,turnover:1000}];
   else throw Error('unexpected endpoint');
   return new Response(JSON.stringify(deny?{code:2003,message:'private fixture'}:{code:0,data:{timestamp:now,item}}),{status:200});
 });
}
afterEach(()=>disableThsDisplay());
describe('official source isolated display session',()=>{
 it('does not enable or read when provider rejects entitlement',async()=>{
  await expect(verifyAndEnableThsDisplay('fixture-key',fake(true))).rejects.toMatchObject({kind:'ENTITLEMENT'});
  expect(getThsDisplayStatus().active).toBe(false);await expect(readThsBoardDisplay('industry')).rejects.toMatchObject({kind:'AUTH'});
 });
 it('preflights catalogs, members and stock daily; uses existing memory with exact receipts; closes session',async()=>{
  const f=fake();const status=await verifyAndEnableThsDisplay('fixture-key',f);expect(status.active).toBe(true);expect(status.checkedDailyBars).toBe(1);
  const board=await readThsBoardDisplay('industry');expect(board.rows[0]).toMatchObject({code:'hithink_industry_881101',amount:100,totalMarketCap:null});expect(board.receipt).toMatchObject({provider:'hithink_finance',expectedCount:1,displayedCount:1});
  const n=f.mock.calls.length;const member=await readThsMemberDisplay(board.rows[0].code);expect(member.rows[0]).toMatchObject({code:'sh600519',amount:100,price:10});expect(f).toHaveBeenCalledTimes(n);
  const daily=await readThsBoardDaily(board.rows[0].code);expect(daily.rows[0]).toMatchObject({open:9,high:11,low:8,close:10});
  disableThsDisplay();expect(getThsDisplayStatus().active).toBe(false);await expect(readThsMemberDisplay(board.rows[0].code)).rejects.toMatchObject({kind:'AUTH'});
 });
});