import { describe,expect,it,vi } from 'vitest';
import { parseIndependentSymbol,fetchIndependentGlobalQuotes,searchIndependentGlobalSymbols,fetchIndependentGlobalChart,decodeIndependentChart } from './independentGlobalStock';
const response=(x:unknown)=>new Response(JSON.stringify(x),{headers:{'Content-Type':'application/json'}});
function row(ex:string,code:string,currency:string,country:string,kind='stock'){
  return {s:ex+':'+code,d:[code,'Company '+code,100,2,1000,100000,'Technology Services','Software','科技服务','软件',ex,currency,50000,20,country,kind,98,2]};
}
const start=Math.floor(Date.UTC(2026,0,5,1,30)/1000);
const chart=(symbol='0700.HK')=>({meta:{symbol,currency:'HKD',exchangeTimezoneName:'Asia/Hong_Kong',chartPreviousClose:98},timestamp:[start,start+60,start+120,start+180],indicators:{quote:[{open:[100,101,102,103],high:[102,103,104,104],low:[99,100,101,102],close:[101,102,103,104],volume:[10,0,30,40]}]}});
describe('independent individual public market data',()=>{
  it('strictly resolves canonical identities and exchange-specific chart symbols',()=>{
    expect(parseIndependentSymbol('hk00700')).toMatchObject({canonical:'hk00700',yahoo:'0700.HK',tv:'HKEX:700'});
    expect(parseIndependentSymbol('usBRK.B')).toMatchObject({yahoo:'BRK-B',raw:'BRK.B'});
    expect(parseIndependentSymbol('euAZN.L')).toMatchObject({yahoo:'AZN.L',tv:'LSE:AZN'});
    expect(parseIndependentSymbol('kq035720')).toMatchObject({market:'kr',yahoo:'035720.KQ',tv:'KOSDAQ:035720'});
    for(const s of ['sh600519','usAAPL/../','euSAP.BAD','hkABCDEFG','jp123456','kr12345'])expect(parseIndependentSymbol(s)).toBeNull();
  });
  it('returns requested identities only, including US ADRs and original GBX price',async()=>{
    const fetcher=vi.fn(async (url:RequestInfo|URL,init?:RequestInit)=>{
      expect(init?.credentials).toBe('omit');
      expect(init?.redirect).toBe('error');
      return response({data:String(url).includes('/america/')?[row('NASDAQ','AAPL','USD','United States'),row('NYSE','TSM','USD','Taiwan','dr'),row('NYSE','UNREQUESTED','USD','United States')]:[row('HKEX','700','HKD','China'),row('LSE','AZN','GBX','United Kingdom'),row('SIX','AZN','CHF','United Kingdom')]});
    });
    const x=await fetchIndependentGlobalQuotes(['usTSM','hk00700','euAZN.L','usAAPL'],undefined,fetcher);
    expect(x.items.map(r=>r.symbol)).toEqual(['usTSM','hk00700','euAZN.L','usAAPL']);
    expect(x.items[2]).toMatchObject({currency:'GBX',value_currency:'GBP',price:100,source:'tradingview_mobile_quote'});
    expect(x.execution_allowed).toBe(false);
    expect(x.items.every(r=>r.market_cap===null&&r.amount===null)).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('does not replace an unavailable symbol with a wrong exchange',async()=>{
    await expect(fetchIndependentGlobalQuotes(['euASML.AS'],undefined,async()=>response({data:[row('EURONEXT','ASML','EUR','France')]}))).rejects.toThrow('已核验标的');
  });
  it('uses exact search identity or verified partial ticker/name matches',async()=>{
    const f=async()=>response({data:[row('NASDAQ','AAPL','USD','United States'),row('SIX','AAPL','CHF','United States'),row('NASDAQ','OTHER','USD','United States')]});
    const exact=await searchIndependentGlobalSymbols('usAAPL',12,undefined,f);
    expect(exact.items.map(r=>r.symbol)).toEqual(['usAAPL']);
    const search=await searchIndependentGlobalSymbols('AAPL',12,undefined,f);
    expect(search.items.map(r=>r.symbol)).toContain('usAAPL');
    expect(search.items.some(r=>r.raw_code==='OTHER')).toBe(false);
  });
  it('decodes exchange-local timeline with observed volume, and OHLC with strict identity',async()=>{
    const spec=parseIndependentSymbol('hk00700')!;
    const data=decodeIndependentChart(spec,'timeline',chart());
    expect(data.data?.[0]).toEqual({time:'09:30',price:101,avgPrice:101,volume:10});
    expect(data.data?.[1]).toEqual({time:'09:31',price:102,avgPrice:101,volume:0});
    expect(data.data?.[2]?.avgPrice).toBeCloseTo(102.5);
    expect(data.prevClose).toBe(98);
    expect(()=>decodeIndependentChart(spec,'daily',chart('WRONG'))).toThrow('身份');
    const x=await fetchIndependentGlobalChart('hk00700','daily',undefined,async url=>{
      expect(String(url)).toContain('0700.HK?interval=1d&range=1y');
      return response({chart:{result:[chart()],error:null}});
    });
    expect(x.bars?.length).toBe(4);
    expect(x.bars?.[0]).toMatchObject({date:'2026-01-05',open:100,close:101,volume:10});
    expect(x.stale).toBe(false);
  });
  it('rejects absent or impossible values instead of synthesizing candles',()=>{
    const x=chart();
    x.indicators.quote[0].high[0]=90;
    x.indicators.quote[0].volume[1]=-1;
    const result=decodeIndependentChart(parseIndependentSymbol('hk00700')!,'daily',x);
    expect(result.bars?.length).toBe(2);
    expect(result.warnings.some(w=>w.includes('2 条无效'))).toBe(true);
  });
  it('uses default mobileCompatFetch transport and fails closed when offline',async()=>{
    vi.stubGlobal('navigator',{onLine:false});
    try{
      await expect(fetchIndependentGlobalChart('usAAPL','daily')).rejects.toThrow('手机网络不可用');
    }finally{vi.unstubAllGlobals();}
  });
  it('respects cancellation and empty/failed sources',async()=>{
    const c=new AbortController();c.abort();const f=vi.fn(async()=>response({data:[]}));
    await expect(fetchIndependentGlobalQuotes(['usAAPL'],c.signal,f)).rejects.toMatchObject({name:'AbortError'});
    await expect(fetchIndependentGlobalChart('usAAPL','daily',c.signal,f)).rejects.toMatchObject({name:'AbortError'});
    expect(f).not.toHaveBeenCalled();
    await expect(fetchIndependentGlobalQuotes(['usAAPL'],undefined,f)).rejects.toThrow();
  });
  it('falls back to Tencent HK/US chart endpoints when Yahoo rate-limits with 429',async()=>{
    const f=vi.fn(async(url:RequestInfo|URL)=>{
      const u=String(url);
      if(u.includes('yahoo.com'))return new Response('Too Many Requests',{status:429});
      if(u.includes('day/query?code=hk00700')){
        return response({code:0,data:{hk00700:{data:[{date:'20261203',prec:'345.000',data:['0930 347.800 1000 347800.0','0931 344.000 3000 1035800.0']}]}}});
      }
      if(u.includes('hkfqkline/get')){
        return response({code:0,data:{hk00700:{qfqday:[['2026-12-02','347.2','345.0','351.4','339.0','24026461'],['2026-12-03','347.8','341.8','347.8','339.6','13525378']]}}});
      }
      throw Error('unexpected '+u);
    });
    const tl=await fetchIndependentGlobalChart('hk00700','timeline',undefined,f);
    expect(tl.source).toBe('tencent_mobile_chart');
    expect(tl.date).toBe('2026-12-03');
    expect(tl.prevClose).toBe(345);
    expect(tl.data?.[1]).toMatchObject({time:'09:31',price:344,volume:2000});
    expect(tl.data?.[1]?.avgPrice).toBeCloseTo(1035800/3000,3);

    const kl=await fetchIndependentGlobalChart('hk00700','daily',undefined,f);
    expect(kl.source).toBe('tencent_mobile_chart');
    expect(kl.bars).toHaveLength(2);
    expect(kl.bars?.[1]).toMatchObject({date:'2026-12-03',open:347.8,close:341.8});
  });
});
