import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OuterMarketId } from './globalMarketsApi';
import { fetchIndependentGlobalOverview, independentBoardFromOverview, readIndependentGlobalSnapshot } from './independentGlobalMarket';

const storage=new Map<string,string>();
const response=(x:unknown)=>new Response(JSON.stringify(x),{headers:{'Content-Type':'application/json'}});
function row(n:number,ex='LSE',currency='GBX',country='United Kingdom',change=2,cap=1000,amount=200){
  const code='TEST'+n;
  return {s:ex+':'+code,d:[code,'Company '+n,100,change,20,cap,'Technology Services','Software','科技服务','软件',ex,currency,amount,10,country,'stock',98,2]};
}
const eurRows=Array.from({length:12},(_,i)=>row(i,i<6?'LSE':'XETR',i<6?'GBX':'EUR',i<6?'United Kingdom':'Germany',i<6?2:-1));
const date=new Date().toISOString().slice(0,10);
function provider(rows:unknown[],fx:unknown={base:'EUR',date,rates:{GBP:0.8,CHF:0.9}}){
  return vi.fn(async (url:RequestInfo|URL)=>String(url).includes('frankfurter')?response(fx):response({data:rows}));
}
beforeEach(()=>{
  storage.clear();
  vi.stubGlobal('localStorage',{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v)});
});
describe('independent global market overview',()=>{
  it('deduplicates two scans, keeps GBX price separate from GBP money and aggregates in EUR',async()=>{
    const fetcher=provider(eurRows);
    const result=await fetchIndependentGlobalOverview('eu','market_cap',500,undefined,true,fetcher);
    expect(result.summary.total_count).toBe(12);
    expect(result.summary.total_market_cap).toBeCloseTo(13500);
    expect(result.summary.total_amount).toBeCloseTo(2700);
    expect(result.sectors[0].change_pct).toBeCloseTo((7500*2-6000)/13500);
    expect(result.stocks[0]).toMatchObject({symbol:'euTEST0.L',currency:'GBX',value_currency:'GBP',market_cap:1000,market_cap_base:1250,price:100});
    expect(result.summary.rise_count+result.summary.fall_count+result.summary.flat_count).toBe(12);
    expect(result.execution_allowed).toBe(false);
    const calls=fetcher.mock.calls;
    expect(calls).toHaveLength(3);
    expect(storage.get('independent-global-v1:eu')).toBeTruthy();
    const old=readIndependentGlobalSnapshot('eu','market_cap',500,true);
    expect(old?.as_of_bj).toBe(result.as_of_bj);
    expect(old?.stale).toBe(true);
    expect(readIndependentGlobalSnapshot('eu','market_cap',500)).toBeNull();
    expect(independentBoardFromOverview(result,result.sectors[0].board_code,100).total_count).toBe(12);
    expect(()=>independentBoardFromOverview({...result,stocks:result.stocks.slice(0,3)},result.sectors[0].board_code,100)).toThrow('覆盖不完整');
  });
  it('quarantines invalid and extreme values and unsupported currency without inventing zero',async()=>{
    const rows=[...eurRows,...Array.from({length:6},(_,i)=>row(i+20,'XETR','EUR','Germany',1)),row(50,'XETR','EUR','Germany',80),row(51,'XETR','EUR','Germany',NaN),row(52,'LSE','GBP','United Kingdom',1),row(53,'XETR','EUR','Germany',1,-5)];
    const result=await fetchIndependentGlobalOverview('eu','market_cap',500,undefined,true,provider(rows,null));
    expect(result.summary.total_count).toBe(12);
    expect(result.stocks.every(r=>r.currency==='EUR')).toBe(true);
    expect(result.warnings.some(w=>w.includes('仅纳入 EUR'))).toBe(true);
  });
  it('honors cancellation before network access and rejects a failed scan',async()=>{
    const controller=new AbortController();controller.abort();
    const fetcher=provider(eurRows);
    await expect(fetchIndependentGlobalOverview('eu','market_cap',500,controller.signal,true,fetcher)).rejects.toMatchObject({name:'AbortError'});
    expect(fetcher).not.toHaveBeenCalled();
    await expect(fetchIndependentGlobalOverview('eu','market_cap',500,undefined,true,async()=>new Response('',{status:503}))).rejects.toThrow('503');
  });
  it('refuses default unapproved transport',async()=>{
    await expect(fetchIndependentGlobalOverview('eu')).rejects.toThrow('未获准上线');
  });
  it('rejects malformed storage rather than mixing markets',()=>{
    const market:OuterMarketId='hk';
    storage.set('independent-global-v1:'+market,JSON.stringify({fetchedAt:Date.now(),raw:eurRows,fx:null}));
    expect(readIndependentGlobalSnapshot(market,'market_cap',500)).toBeNull();
  });
});
