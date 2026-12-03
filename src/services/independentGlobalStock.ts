/**
 * Independent read-only individual equity observations.
 * Fixed public HTTPS hosts, strict symbol binding; no private/workstation credentials.
 * A quote observation is not a guaranteed real-time exchange feed.
 */
import type { GlobalChartResponse, GlobalChartBar, GlobalTimelinePoint, GlobalQuotesResponse, GlobalSearchResponse, GlobalStockRow, OuterMarketId } from './globalMarketsApi';
import { decodeIndependentStock, PUBLIC_STOCK_COLUMNS } from './independentGlobalMarket';

type Period = 'timeline'|'daily'|'weekly'|'5'|'15'|'30'|'60';
type Fetcher = typeof fetch;
interface SymbolSpec { canonical:string; market:OuterMarketId; yahoo:string; tv:string|null; raw:string; }
const SUFFIX_EX:Record<string,string>={DE:'XETR',L:'LSE',SW:'SIX',AS:'EURONEXT',PA:'EURONEXT',BR:'EURONEXT',LS:'EURONEXT',IR:'EURONEXT',MI:'EURONEXT',OL:'EURONEXT'};
const EXCHANGES=['NASDAQ','NYSE','AMEX','HKEX','TSE','KRX','KOSDAQ','XETR','EURONEXT','LSE','SIX'];
const CHART_PARAMS:Record<Period,[string,string]>={timeline:['1m','1d'],daily:['1d','1y'],weekly:['1wk','5y'],'5':['5m','5d'],'15':['15m','5d'],'30':['30m','1mo'],'60':['60m','1mo']};
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const positive=(x:unknown):x is number=>finite(x)&&x>0;

export function parseIndependentSymbol(input:string):SymbolSpec|null{
  const m=/^(hk|us|jp|kr|kq|eu)([A-Za-z0-9][A-Za-z0-9.-]{0,22})$/i.exec(input.trim());
  if(!m)return null;
  const p=m[1].toLowerCase(),raw=m[2].toUpperCase();
  if(p==='hk'){
    if(!/^\d{1,5}$/.test(raw)||Number(raw)<=0)return null;
    const digits=String(Number(raw));return {canonical:'hk'+digits.padStart(5,'0'),market:'hk',yahoo:digits.padStart(4,'0')+'.HK',tv:'HKEX:'+digits,raw:digits};
  }
  if(p==='jp'){
    if(!/^[0-9]{3}[0-9A-Z]$/.test(raw))return null;
    return {canonical:'jp'+raw,market:'jp',yahoo:raw+'.T',tv:'TSE:'+raw,raw};
  }
  if(p==='kr'||p==='kq'){
    if(!/^\d{6}$/.test(raw))return null;
    return {canonical:p+raw,market:'kr',yahoo:raw+(p==='kr'?'.KS':'.KQ'),tv:(p==='kr'?'KRX:':'KOSDAQ:')+raw,raw};
  }
  if(p==='us'){
    if(!/^[A-Z][A-Z0-9]{0,9}(?:[.-][A-Z0-9]{1,4})?$/.test(raw))return null;
    const ticker=raw.replace('-','.');
    return {canonical:'us'+ticker,market:'us',yahoo:ticker.replace('.','-'),tv:null,raw:ticker};
  }
  const dot=raw.lastIndexOf('.');
  const name=raw.slice(0,dot),suffix=raw.slice(dot+1),exchange=SUFFIX_EX[suffix];
  if(dot<=0||!exchange||!/^[A-Z0-9][A-Z0-9.-]{0,15}$/.test(name))return null;
  return {canonical:'eu'+raw,market:'eu',yahoo:raw,tv:exchange+':'+name,raw:name};
}

function abortCheck(signal?:AbortSignal){if(signal?.aborted)throw new DOMException('Aborted','AbortError');}
async function getJson(url:string,init:RequestInit,signal?:AbortSignal,fetcher?:Fetcher):Promise<unknown>{
  if(!fetcher)throw Error('实验行情源未获准上线');
  abortCheck(signal);
  if(typeof navigator!=='undefined'&&navigator.onLine===false)throw Error('手机网络不可用');
  const controller=new AbortController(),abort=()=>controller.abort();
  signal?.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(abort,12000);
  try{
    const response=await fetcher(url,{...init,credentials:'omit',redirect:'error',signal:controller.signal});
    if(!response.ok)throw Error('公开数据接口 HTTP '+response.status);
    const body=await response.text();
    if(!body||body.length>2_000_000)throw Error('公开数据响应大小异常');
    abortCheck(signal);
    return JSON.parse(body);
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
async function scan(region:'global'|'america',body:Record<string,unknown>,signal?:AbortSignal,fetcher?:Fetcher){
  const value=await getJson('https://scanner.tradingview.com/'+region+'/scan',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,columns:PUBLIC_STOCK_COLUMNS,options:{lang:'zh'}})},signal,fetcher);
  const rows=(value as {data?:unknown})?.data;
  if(!Array.isArray(rows)||rows.length>200)throw Error('公开行情格式或数量异常');
  return rows.map(decodeIndependentStock).filter((r):r is GlobalStockRow=>r!==null);
}
const quoteWarnings=['手机直接获取公开报价，可能延迟；非交易所实时保证。'];

export async function fetchIndependentGlobalQuotes(symbols:string[],signal?:AbortSignal,fetcher?:Fetcher):Promise<GlobalQuotesResponse>{
  abortCheck(signal);
  const unique=[...new Set(symbols.map(s=>s.trim()).filter(Boolean))];
  if(unique.length>100)throw Error('单次独立查询最多100个标的');
  const specs=unique.map(parseIndependentSymbol).filter((s):s is SymbolSpec=>s!==null);
  if(!specs.length)return {items:[],count:0,warnings:unique.length?['未支持的标的代码']:[],research_only:true,execution_allowed:false};
  const bySymbol=new Map<string,GlobalStockRow>(),warnings=[...quoteWarnings];
  const chunks:SymbolSpec[][]=[];
  for(let i=0;i<specs.length;i+=25)chunks.push(specs.slice(i,i+25));
  for(const chunk of chunks){
    const tv=chunk.filter(s=>s.tv).map(s=>s.tv!),us=chunk.filter(s=>s.market==='us').map(s=>s.raw);
    const requests:Promise<GlobalStockRow[]>[]=[];
    if(tv.length)requests.push(scan('global',{symbols:{tickers:[...new Set(tv)]}},signal,fetcher));
    if(us.length)requests.push(scan('america',{filter:[{left:'exchange',operation:'in_range',right:['NASDAQ','NYSE','AMEX']},{left:'name',operation:'in_range',right:[...new Set(us)]},{left:'type',operation:'in_range',right:['stock','dr']}],range:[0,100]},signal,fetcher));
    for(const result of await Promise.allSettled(requests)){
      abortCheck(signal);
      if(result.status==='rejected'){warnings.push('部分公开报价请求失败');continue;}
      for(const row of result.value){
        const requested=chunk.find(s=>s.canonical===row.symbol&&(!s.tv||s.tv===row.tv_symbol));
        if(!requested)continue;
        const old=bySymbol.get(row.symbol);
        if(old&&old.tv_symbol!==row.tv_symbol){
          // Ambiguous exchange listing for the same canonical ticker is not admitted.
          bySymbol.delete(row.symbol);warnings.push('存在交易所身份冲突：'+row.symbol);continue;
        }
        bySymbol.set(row.symbol,{...row,source:'tradingview_mobile_quote'});
      }
    }
  }
  const items=[...new Set(specs.map(s=>s.canonical))].flatMap(s=>bySymbol.has(s)?[bySymbol.get(s)!]:[]);
  if(!items.length)throw Error('公开报价未返回任何已核验标的');
  if(items.length<unique.length)warnings.push('仅取得 '+items.length+'/'+unique.length+' 个标的；其余未返回或未通过身份核验。');
  return {items,count:items.length,warnings,research_only:true,execution_allowed:false};
}

export async function searchIndependentGlobalSymbols(query:string,limit=12,signal?:AbortSignal,fetcher?:Fetcher):Promise<GlobalSearchResponse>{
  abortCheck(signal);
  const q=query.trim(),n=Math.max(1,Math.min(30,Math.trunc(limit)||12));
  if(!q)return {items:[],count:0,research_only:true,execution_allowed:false};
  if(q.length>80||/[\x00-\x1f\x7f]/.test(q))throw Error('搜索词无效');
  const spec=parseIndependentSymbol(q);
  if(spec){
    const data=await fetchIndependentGlobalQuotes([spec.canonical],signal,fetcher);
    return {items:data.items,count:data.count,research_only:true,execution_allowed:false};
  }
  const filters=[{left:'exchange',operation:'in_range',right:EXCHANGES},{left:'type',operation:'in_range',right:['stock','dr']}];
  const requests=['name','description'].map(col=>scan('global',{filter:[...filters,{left:col,operation:'match',right:q}],sort:{sortBy:'market_cap_basic',sortOrder:'desc'},range:[0,n]},signal,fetcher));
  const results=await Promise.allSettled(requests);abortCheck(signal);
  if(results.every(r=>r.status==='rejected'))throw Error('公开搜索请求失败');
  const found=new Map<string,GlobalStockRow>();
  const queryLower=q.toLowerCase();
  for(const result of results)if(result.status==='fulfilled')for(const row of result.value){
    if([row.raw_code,row.name,row.en_name,row.symbol].some(v=>v.toLowerCase().includes(queryLower))&&!found.has(row.symbol))found.set(row.symbol,row);
  }
  const items=[...found.values()].sort((a,b)=>Number(b.raw_code.toLowerCase()===queryLower)-Number(a.raw_code.toLowerCase()===queryLower)).slice(0,n);
  return {items,count:items.length,research_only:true,execution_allowed:false};
}

type RawChart={meta?:Record<string,unknown>;timestamp?:unknown[];indicators?:{quote?:Array<Record<string,unknown[]>>}};
const round=(n:number)=>Math.round(n*1e6)/1e6;
const ma=(values:number[],i:number,n:number)=>i+1<n?null:round(values.slice(i+1-n,i+1).reduce((s,v)=>s+v,0)/n);
export function decodeIndependentChart(spec:SymbolSpec,period:Period,raw:unknown):GlobalChartResponse{
  const x=raw as RawChart,meta=x?.meta;
  if(!meta||typeof meta.symbol!=='string'||meta.symbol.toUpperCase()!==spec.yahoo.toUpperCase())throw Error('图表标的身份不一致');
  const currency=meta.currency==='GBp'||meta.currency==='GBX'?'GBX':meta.currency;
  const tz=meta.exchangeTimezoneName;
  if(typeof currency!=='string'||!/^[A-Z]{3}$/.test(currency)||typeof tz!=='string'||tz.length>64)throw Error('图表币种或交易时区无效');
  const fmt=new Intl.DateTimeFormat('sv-SE',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const timestamps=x.timestamp,quote=x.indicators?.quote?.[0];
  if(!Array.isArray(timestamps)||timestamps.length>20000||!quote)throw Error('图表数据格式无效');
  const records:{date:string;time:string;price:number;open:unknown;high:unknown;low:unknown;volume:number}[]=[];
  let last=0,skipped=0;
  for(let i=0;i<timestamps.length;i++){
    const t=timestamps[i],price=quote.close?.[i],volume=quote.volume?.[i];
    if(!finite(t)||t<=last||t>Date.now()/1000+86400||!positive(price)||!finite(volume)||volume<0){skipped++;continue;}
    last=t;
    const datetime=fmt.format(new Date(t*1000));
    records.push({date:datetime.slice(0,10),time:datetime.slice(11,16),price,open:quote.open?.[i],high:quote.high?.[i],low:quote.low?.[i],volume});
  }
  if(!records.length)throw Error('图表未返回有效价格与成交量');
  const warnings=['手机直接获取 Yahoo Finance 公开图表，可能延迟；原始报价币种及交易所时区。'];
  const base={symbol:spec.canonical,market:spec.market,currency,exchange_tz:tz,period,source:'yahoo_mobile_chart',stale:false,warnings,research_only:true,execution_allowed:false};
  if(period==='timeline'){
    const date=records.at(-1)!.date;
    let pv=0,v=0;
    const data:GlobalTimelinePoint[]=records.filter(r=>r.date===date).map(r=>{
      pv+=r.price*r.volume;v+=r.volume;
      return {time:r.time,price:round(r.price),avgPrice:round(v>0?pv/v:r.price),volume:r.volume};
    });
    const prevClose=positive(meta.chartPreviousClose)?meta.chartPreviousClose:positive(meta.previousClose)?meta.previousClose:null;
    if(skipped)warnings.push('已跳过 '+skipped+' 条无效记录。');
    warnings.push('分时均价按有效分钟成交量近似加权。');
    return {...base,date,prevClose,data};
  }
  const bars:GlobalChartBar[]=[],closes:number[]=[];
  for(const r of records){
    if(!positive(r.open)||!positive(r.high)||!positive(r.low)||r.high<Math.max(r.open,r.price,r.low)||r.low>Math.min(r.open,r.price)){skipped++;continue;}
    closes.push(r.price);
    const i=closes.length-1;
    const date=period==='daily'||period==='weekly'?r.date:r.date+' '+r.time;
    bars.push({date,time:date,open:round(r.open),close:round(r.price),high:round(r.high),low:round(r.low),volume:r.volume,ma:{ma5:ma(closes,i,5),ma10:ma(closes,i,10),ma20:ma(closes,i,20)}});
  }
  if(!bars.length)throw Error('图表未返回有效 OHLC');
  if(skipped)warnings.push('已跳过 '+skipped+' 条无效记录。');
  return {...base,bars};
}

export async function fetchIndependentGlobalChart(symbol:string,period:Period,signal?:AbortSignal,fetcher?:Fetcher):Promise<GlobalChartResponse>{
  const spec=parseIndependentSymbol(symbol);
  if(!spec||!CHART_PARAMS[period])throw Error('未支持的独立图表标的或周期');
  const [interval,range]=CHART_PARAMS[period];
  const url='https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(spec.yahoo)+'?'+new URLSearchParams({interval,range});
  const value=await getJson(url,{},signal,fetcher) as {chart?:{result?:unknown[];error?:unknown}};
  if(value?.chart?.error||!value?.chart?.result?.length)throw Error('公开图表源未返回该标的');
  return decodeIndependentChart(spec,period,value.chart.result[0]);
}
