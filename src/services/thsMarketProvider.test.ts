import {describe,expect,it,vi} from 'vitest';
import {createThsMarketProvider,decodeThsSnapshots,decodeThsDaily,parseThsBoardCode,thsBoardCode,ThsMarketError} from './thsMarketProvider';
const now=Date.UTC(2026,10,30,7);
const envelope=(item:unknown[])=>({code:0,data:{timestamp:now,item}});
const index='881101.TI', stock='600519.SH', stock2='000858.SZ';
const quote=(thscode:string)=>({thscode,ticker:thscode.slice(0,6),last_price:10,price_change:1,price_change_ratio_pct:11.1,open_price:9,high_price:11,low_price:8,prev_price:9,volume:10000,turnover:1000000});
const json=(v:unknown)=>new Response(JSON.stringify(v),{status:200});
function fakeFetch(handler:(u:URL)=>unknown){
  return vi.fn(async (input:RequestInfo|URL,init?:RequestInit)=>{
    const u=new URL(String(input));expect(u.origin).toBe('https://fuyao.aicubes.cn');
    expect(u.search).not.toContain('fixture-key');expect(init?.credentials).toBe('omit');expect(init?.redirect).toBe('error');
    expect(new Headers(init?.headers).get('X-api-key')).toBe('fixture-key');
    return json(handler(u));
  });
}
describe('official HiThink candidate transport',()=>{
  it('uses the exact full catalog and matching snapshot to form board rows, without inventing cap',async()=>{
    const f=fakeFetch(u=>{
      if(u.pathname.endsWith('/ths-index-list')){expect(u.searchParams.get('tag')).toBe('industry');return envelope([{thscode:index,name:'合成行业'}]);}
      expect(u.pathname).toBe('/api/a-share-index/prices/snapshot');expect(u.searchParams.get('thscodes')).toBe(index);
      return envelope([quote(index)]);
    });
    const p=createThsMarketProvider('fixture-key',f);
    const x=await p.boardList('industry');
    expect(x.expectedCount).toBe(1);expect(x.rows[0]).toMatchObject({code:'hithink_industry_881101',amountWan:100,totalMarketCap:null,turnoverRate:null});
    expect(x.batchReadyAt).toEqual([now,now]);expect(x.freshness).toBe('unverified');
    expect(f).toHaveBeenCalledTimes(2);
    expect(parseThsBoardCode(x.rows[0].code)).toEqual({kind:'industry',thscode:index});
    expect(parseThsBoardCode('hangye_881101')).toBeNull();expect(thsBoardCode('concept','886042.TI')).toBe('hithink_concept_886042');
  });
  it('uses the exact member identities, preserves exchange codes, and converts shares/CNY once',async()=>{
    const f=fakeFetch(u=>{
      if(u.pathname.endsWith('/ths-stock-list')){expect(u.searchParams.get('thscode')).toBe(index);
        return envelope([{thscode:stock,ticker:'600519',name:'合成股票甲'},{thscode:stock2,ticker:'000858',name:'合成股票乙'}]);}
      expect(u.pathname).toBe('/api/a-share/prices/snapshot');
      expect(u.searchParams.get('thscodes')).toBe(stock+','+stock2);
      return envelope([quote(stock2),quote(stock)]);
    });
    const p=createThsMarketProvider('fixture-key',f);
    const x=await p.constituents('hithink_industry_881101');
    expect(x.rows.map(r=>r.thscode)).toEqual([stock,stock2]);expect(x.rows[0]).toMatchObject({volumeLots:100,amountWan:100,totalMarketCap:null});
  });
  it('rejects partial, duplicate, foreign and cross-exchange response identities',()=>{
    expect(()=>decodeThsSnapshots(envelope([quote(stock)]),[stock,stock2],'stock')).toThrow('COVERAGE');
    expect(()=>decodeThsSnapshots(envelope([quote(stock),quote(stock)]),[stock],'stock')).toThrow('COVERAGE');
    expect(()=>decodeThsSnapshots(envelope([quote('600519.SZ')]),[stock],'stock')).toThrow('COVERAGE');
    expect(()=>decodeThsSnapshots(envelope([{...quote(stock),ticker:'000858'}]),[stock],'stock')).toThrow('COVERAGE');
    expect(()=>decodeThsSnapshots(envelope([quote(index)]),[index],'stock')).toThrow('INPUT');
  });
  it('keeps missing and invalid numeric fields unknown, not zero',()=>{
    const x=decodeThsSnapshots(envelope([{...quote(stock),last_price:null,price_change_ratio_pct:'2',turnover:-3,volume:null}]),[stock],'stock');
    expect(x.rows[0]).toMatchObject({price:null,changePercent:null,turnoverCny:null,volumeShares:null});
  });
  it('classifies HTTP-200 business authorization failures without leaking provider error messages',async()=>{
    for(const [code,kind] of [[2001,'AUTH'],[2003,'ENTITLEMENT'],[4001,'RATE_LIMIT']] as const){
      const f=fakeFetch(()=>({code,message:'secret-fixture-key',data:null}));
      await expect(createThsMarketProvider('fixture-key',f).catalog('industry')).rejects.toMatchObject({kind,businessCode:code,message:'同花顺行情：'+kind});
      expect(f).toHaveBeenCalledTimes(1);
    }
  });
  it('bounds requests and blocks all new calls after close',async()=>{
    const f=fakeFetch(()=>envelope([quote(stock)])), p=createThsMarketProvider('fixture-key',f);
    for(let i=0;i<20;i++)await p.stockQuotes([stock]);
    await expect(p.stockQuotes([stock])).rejects.toMatchObject({kind:'RATE_LIMIT'});
    p.close();await expect(p.stockQuotes([stock])).rejects.toMatchObject({kind:'ABORTED'});expect(f).toHaveBeenCalledTimes(20);
  });
  it('checks daily OHLC, timestamp and requested adjustment; no synthetic minutes',async()=>{
    const b={date_ms:now,open_price:-1,high_price:2,low_price:-2,close_price:1,volume:100,turnover:1000};
    expect(decodeThsDaily(envelope([b]),now-1000,now).rows[0].open).toBe(-1);
    expect(()=>decodeThsDaily(envelope([{...b,high_price:-3}]),now-1000,now)).toThrow('SCHEMA');
    expect(()=>decodeThsDaily(envelope([b,b]),now-1000,now)).toThrow('SCHEMA');
    const f=fakeFetch(u=>{expect(u.searchParams.get('adjust')).toBe('forward');expect(u.searchParams.get('interval')).toBe('1d');return envelope([b])});
    const p=createThsMarketProvider('fixture-key',f);
    expect((await p.daily(stock,now-1000,now,'forward')).adjust).toBe('forward');
    await expect(p.daily(index,now-1000,now,'forward')).rejects.toBeInstanceOf(ThsMarketError);
  });
  it('does not allow requests with malformed credential or user input',async()=>{
    expect(()=>createThsMarketProvider('bad\nkey')).toThrow('INPUT');
    const f=fakeFetch(()=>({})),p=createThsMarketProvider('fixture-key',f);
    await expect(p.stockQuotes(['600519'])).rejects.toThrow('INPUT');
    await expect(p.constituents('hangye_ZA01')).rejects.toThrow('INPUT');expect(f).not.toHaveBeenCalled();
  });
});
