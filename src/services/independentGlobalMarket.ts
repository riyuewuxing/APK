/**
 * Public, read-only mobile market adapter.
 * No workstation credentials, account data or investment conclusions enter it.
 * TradingView scan observations are representative samples, not exchange-wide totals.
 */
import type { GlobalMarketOverviewResponse, GlobalSectorRow, GlobalStockRow, GlobalSortBy, OuterMarketId, GlobalBoardConstituentsResponse } from './globalMarketsApi';

const SPECS = {
  hk: { region: 'hongkong', exchanges: ['HKEX'], label: '港股', currency: 'HKD', tz: 'Asia/Hong_Kong' },
  us: { region: 'america', exchanges: ['NASDAQ','NYSE','AMEX'], label: '美股', currency: 'USD', tz: 'America/New_York' },
  jp: { region: 'japan', exchanges: ['TSE'], label: '日股', currency: 'JPY', tz: 'Asia/Tokyo' },
  kr: { region: 'korea', exchanges: ['KRX','KOSDAQ'], label: '韩股', currency: 'KRW', tz: 'Asia/Seoul' },
  eu: { region: 'global', exchanges: ['XETR','EURONEXT','LSE','SIX'], label: '欧股', currency: 'EUR', tz: 'Europe/Paris' },
} as const;
export const PUBLIC_STOCK_COLUMNS = ['name','description','close','change','volume','market_cap_basic','sector','industry','sector.tr','industry.tr','exchange','currency','Value.Traded','price_earnings_ttm','country','type','prev_close_price','change_abs'];
const SUFFIX: Record<string,string> = { XETR:'.DE',LSE:'.L',SIX:'.SW','EURONEXT:Netherlands':'.AS','EURONEXT:France':'.PA','EURONEXT:Belgium':'.BR','EURONEXT:Portugal':'.LS','EURONEXT:Ireland':'.IR','EURONEXT:Italy':'.MI','EURONEXT:Norway':'.OL' };
const FX_URL = 'https://api.frankfurter.dev/v1/latest?base=EUR&symbols=GBP,CHF,DKK,SEK,NOK,PLN,CZK,HUF,USD';
const TTL = 30_000;
const MAX_SNAPSHOT_CHARS = 1_500_000;
interface FxReference { base: string; date: string; rates: Record<string,number> }
interface RawSnapshot { fetchedAt: number; raw: unknown[]; fx: unknown }
const memory = new Map<OuterMarketId, RawSnapshot>();
const key = (market: OuterMarketId) => 'independent-global-v1:' + market;
const finite = (x: unknown): number | null => typeof x === 'number' && Number.isFinite(x) ? x : null;
const clean = (x: unknown): string => typeof x === 'string' && x.length <= 180 && !/[<>{}\x00-\x1f\x7f]/.test(x) ? x.trim() : '';
const positive = (x: unknown) => { const n=finite(x); return n!==null && n>0 ? n : null; };
const nonnegative = (x: unknown) => { const n=finite(x); return n!==null && n>=0 ? n : null; };
const sectorKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'') || 'other';

function canonical(market: OuterMarketId, raw: string, ex: string, country: string): string | null {
  if (!/^[A-Z0-9][A-Z0-9._ -]{0,19}$/.test(raw)) return null;
  if (market === 'hk') return /^\d{1,5}$/.test(raw) ? 'hk'+raw.padStart(5,'0') : null;
  if (market === 'kr') return /^\d{6}$/.test(raw) ? (ex==='KOSDAQ'?'kq':'kr')+raw : null;
  if (market !== 'eu') return market+raw;
  const suffix = SUFFIX[ex+':'+country] || SUFFIX[ex];
  return suffix ? 'eu'+raw.replace(/ /g,'-')+suffix : null;
}

function fxRates(raw: unknown, fetchedAt: number): FxReference | null {
  if (!raw || typeof raw !== 'object') return null;
  const x = raw as Partial<FxReference>;
  if (x.base !== 'EUR' || typeof x.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x.date) || !x.rates || typeof x.rates !== 'object') return null;
  const date = Date.parse(x.date+'T00:00:00Z');
  if (!Number.isFinite(date) || date > fetchedAt+86400000 || fetchedAt-date > 7*86400000) return null;
  const rates: Record<string,number> = {EUR:1};
  for (const [cur,n] of Object.entries(x.rates)) if (/^[A-Z]{3}$/.test(cur) && positive(n) !== null) rates[cur]=n;
  return {base:'EUR',date:x.date,rates};
}

function decode(market: OuterMarketId, raw: unknown, rates: FxReference | null, aggregateRequired = true): GlobalStockRow | null {
  if (!raw || typeof raw !== 'object') return null;
  const x=raw as {s?:unknown;d?:unknown};
  if (!Array.isArray(x.d) || x.d.length !== PUBLIC_STOCK_COLUMNS.length) return null;
  const d=x.d;
  const name=clean(d[0]), desc=clean(d[1]), exchange=clean(d[10]), country=clean(d[14]);
  if (!(SPECS[market].exchanges as readonly string[]).includes(exchange) || !['stock','dr'].includes(d[15])) return null;
  if (clean(x.s)!==exchange+':'+name) return null;
  const symbol=canonical(market,name,exchange,country);
  const price=positive(d[2]), change=finite(d[3]), cap=positive(d[5]), amount=nonnegative(d[12]);
  // No uncorroborated extreme changes in mobile ranking or aggregation.
  if (!symbol || !desc || price===null || change===null || Math.abs(change)>25 || (aggregateRequired && (cap===null || amount===null))) return null;
  const currency=clean(d[11]);
  const priceCurrency=currency==='GBp' || currency.toUpperCase()==='GBX' ? 'GBX' : currency.toUpperCase();
  const valueCurrency=priceCurrency==='GBX'?'GBP':priceCurrency;
  const rate=market==='eu' ? (valueCurrency==='EUR'?1:rates?.rates[valueCurrency]) : valueCurrency===SPECS[market].currency?1:undefined;
  if (!/^[A-Z]{3}$/.test(valueCurrency) || (aggregateRequired && !rate)) return null;
  const sectorEn=clean(d[6]), sector=clean(d[8])||sectorEn||'其他', industry=clean(d[9])||clean(d[7])||sector;
  const changeAbs=finite(d[17]), prev=positive(d[16]) ?? (changeAbs!==null?positive(price-changeAbs):null);
  const marketCapBase=cap!==null&&rate?cap/rate:undefined, amountBase=amount!==null&&rate?amount/rate:undefined;
  if (aggregateRequired && (!Number.isFinite(marketCapBase) || !Number.isFinite(amountBase))) return null;
  return {symbol,raw_code:name,tv_symbol:exchange+':'+name,market,name:desc,en_name:desc,exchange,country,
    currency:priceCurrency,value_currency:valueCurrency,volume_unit:'share',currency_note:priceCurrency==='GBX'?'便士(GBX=0.01GBP)':'',
    price,prev_close:prev,change_pct:change,volume:nonnegative(d[4]),market_cap:aggregateRequired?cap:null,amount:aggregateRequired?amount:null,
    market_cap_base:aggregateRequired?marketCapBase:undefined,amount_base:aggregateRequired?amountBase:undefined,pe_ttm:finite(d[13]),sector_key:sectorKey(sectorEn),
    sector,industry,source:'tradingview_mobile'};
}

export function decodeIndependentStock(raw: unknown): GlobalStockRow | null {
  if (!raw || typeof raw !== 'object') return null;
  const d=(raw as {d?:unknown}).d;
  if(!Array.isArray(d)) return null;
  const exchange=clean(d[10]);
  const market=(Object.keys(SPECS) as OuterMarketId[]).find(m=>(SPECS[m].exchanges as readonly string[]).includes(exchange));
  return market?decode(market,raw,null,false):null;
}

function aggregate(rows: GlobalStockRow[], byIndustry = false): GlobalSectorRow[] {
  const groups=new Map<string,GlobalStockRow[]>();
  for (const r of rows) {
    const k=byIndustry?r.industry:r.sector_key;
    const list=groups.get(k)??[]; list.push(r); groups.set(k,list);
  }
  return [...groups.entries()].map(([code,items]): GlobalSectorRow => {
    const total=items.reduce((v,r)=>v+r.market_cap_base!,0);
    const amount=items.reduce((v,r)=>v+r.amount_base!,0);
    const leading=items.reduce((a,b)=>b.change_pct!>a.change_pct!?b:a);
    return {board_code:code,name:byIndustry?items[0].industry:items[0].sector,
      change_pct:items.reduce((v,r)=>v+r.change_pct!*r.market_cap_base!,0)/total,change_method:'cap_weighted',
      total_market_cap:total,total_amount:amount,rise_count:items.filter(r=>r.change_pct!>0).length,
      fall_count:items.filter(r=>r.change_pct!<0).length,flat_count:items.filter(r=>r.change_pct===0).length,
      constituent_count:items.length,leading_stock_symbol:leading.symbol,leading_stock_name:leading.name,leading_stock_pct:leading.change_pct!};
  }).sort((a,b)=>b.total_market_cap-a.total_market_cap);
}

export function sortIndependentRows(rows: GlobalStockRow[], sort: GlobalSortBy): GlobalStockRow[] {
  const score=(r:GlobalStockRow)=>sort==='change'?r.change_pct!:sort==='change_asc'?-r.change_pct!:sort==='amount'?r.amount_base!:r.market_cap_base!;
  return [...rows].sort((a,b)=>score(b)-score(a));
}
function validSnapshot(value: unknown): value is RawSnapshot {
  if (!value || typeof value!=='object') return false;
  const x=value as Partial<RawSnapshot>;
  return typeof x.fetchedAt==='number' && Number.isFinite(x.fetchedAt) && x.fetchedAt>0 && x.fetchedAt<=Date.now() &&
    Array.isArray(x.raw) && x.raw.length>0 && x.raw.length<=500;
}
function build(market:OuterMarketId,snapshot:RawSnapshot,sort:GlobalSortBy,limit:number,stale:boolean):GlobalMarketOverviewResponse {
  const spec=SPECS[market];
  const rates=market==='eu'?fxRates(snapshot.fx,snapshot.fetchedAt):null;
  const seen=new Map<string,GlobalStockRow>();
  let omitted=0;
  for(const item of snapshot.raw){
    const row=decode(market,item,rates);
    if(!row){omitted++;continue;}
    if(!seen.has(row.symbol))seen.set(row.symbol,row);
  }
  const rows=[...seen.values()];
  if(rows.length<10)throw Error('外围行情有效样本不足');
  const warnings=[(stale?'手机本地快照':'手机独立联网')+' · TradingView 公开行情观察，报价可能延迟；市值/成交额及涨跌家数均为代表样本统计，不是交易所全市场。'];
  if(omitted)warnings.push('已排除 '+omitted+' 条无效、币种未覆盖或未核验大幅波动记录。');
  if(market==='eu')warnings.push(rates?'欧股按 '+rates.date+' 日度汇率折算 EUR，个股原始报价币种保留。':'汇率暂不可得，欧股仅纳入 EUR 币种标的。');
  if(stale)warnings.push('离线快照 · 非实时；保留原始获取时间。');
  return {market,market_label:spec.label,currency:spec.currency,status:'OK',
    as_of_bj:new Date(snapshot.fetchedAt).toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'}),
    session:{state:'DAILY',label:stale?'离线快照':'手机联网 · 可能延迟',exchange_tz:spec.tz},
    summary:{total_count:rows.length,rise_count:rows.filter(r=>r.change_pct!>0).length,
      fall_count:rows.filter(r=>r.change_pct!<0).length,flat_count:rows.filter(r=>r.change_pct===0).length,
      total_amount:rows.reduce((v,r)=>v+r.amount_base!,0),total_market_cap:rows.reduce((v,r)=>v+r.market_cap_base!,0),index_anchors:[]},
    sectors:aggregate(rows),sub_industries:aggregate(rows,true).slice(0,40),
    stocks:sortIndependentRows(rows,sort).slice(0,Math.max(1,Math.min(500,limit))),stale,warnings,research_only:true,execution_allowed:false,
    mobile_source:'tradingview_mobile'};
}
async function json(url:string,init:RequestInit,fetcher:typeof fetch,signal?:AbortSignal):Promise<unknown>{
  const controller=new AbortController();
  const onAbort=()=>controller.abort();
  if(signal?.aborted)throw new DOMException('Aborted','AbortError');
  signal?.addEventListener('abort',onAbort,{once:true});
  const timer=setTimeout(onAbort,15000);
  try{
    const resp=await fetcher(url,{...init,credentials:'omit',redirect:'error',signal:controller.signal});
    if(!resp.ok)throw Error('公共行情 HTTP '+resp.status);
    const body=await resp.text();
    if(!body || body.length>MAX_SNAPSHOT_CHARS)throw Error('公共行情响应大小异常');
    return JSON.parse(body);
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',onAbort);}
}
async function scan(market:OuterMarketId,sort:string,limit:number,fetcher:typeof fetch,signal?:AbortSignal):Promise<unknown[]>{
  const spec=SPECS[market];
  const body={columns:PUBLIC_STOCK_COLUMNS,filter:[{left:'is_primary',operation:'equal',right:true},{left:'exchange',operation:'in_range',right:spec.exchanges},{left:'type',operation:'in_range',right:['stock','dr']}],
    options:{lang:'zh'},sort:{sortBy:sort,sortOrder:'desc'},range:[0,limit]};
  const result=await json('https://scanner.tradingview.com/'+spec.region+'/scan',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)},fetcher,signal) as {data?:unknown};
  if(!Array.isArray(result?.data)||result.data.length===0||result.data.length>limit)throw Error('公共行情样本无效');
  return result.data;
}

export async function fetchIndependentGlobalOverview(market:OuterMarketId,sort:GlobalSortBy='market_cap',limit=160,signal?:AbortSignal,force=false,fetcher?:typeof fetch):Promise<GlobalMarketOverviewResponse>{
  if(signal?.aborted)throw new DOMException('Aborted','AbortError');
  if(!fetcher)throw Error('独立行情源未获准上线：待核实数据授权与金额单位');
  if(typeof navigator!=='undefined' && navigator.onLine===false)throw Error('设备未联网');
  const current=memory.get(market);
  if(!force&&current&&Date.now()-current.fetchedAt<TTL)return build(market,current,sort,limit,false);
  const [byCap,byAmount,fx]=await Promise.all([
    scan(market,'market_cap_basic',300,fetcher,signal),scan(market,'Value.Traded',150,fetcher,signal),
    market==='eu'?json(FX_URL,{},fetcher,signal).catch(()=>null):Promise.resolve(null)]);
  if(signal?.aborted)throw new DOMException('Aborted','AbortError');
  const snapshot:RawSnapshot={fetchedAt:Date.now(),raw:[...byCap,...byAmount],fx};
  const overview=build(market,snapshot,sort,limit,false);
  memory.set(market,snapshot);
  try{const serialized=JSON.stringify(snapshot);if(serialized.length<=MAX_SNAPSHOT_CHARS)localStorage.setItem(key(market),serialized);}catch{/* public data persistence is optional */}
  return overview;
}
export function readIndependentGlobalSnapshot(market:OuterMarketId,sort:GlobalSortBy,limit:number,fixtureOnly=false):GlobalMarketOverviewResponse|null{
  // Experimental legacy snapshots have unverified monetary units. Retain, but never promote them into the app.
  if(!fixtureOnly)return null;
  try{
    let raw:unknown=memory.get(market);
    if(!raw){const text=localStorage.getItem(key(market));if(!text||text.length>MAX_SNAPSHOT_CHARS)return null;raw=JSON.parse(text);}
    if(!validSnapshot(raw))return null;
    return build(market,raw,sort,limit,true);
  }catch{return null;}
}
export function independentBoardFromOverview(overview:GlobalMarketOverviewResponse,sectorKey:string,limit:number):GlobalBoardConstituentsResponse{
  const board=overview.sectors.find(s=>s.board_code===sectorKey);
  const items=overview.stocks.filter(s=>s.sector_key===sectorKey);
  if(!board||items.length!==board.constituent_count)throw Error('独立板块成分覆盖不完整');
  return {market:overview.market,sector_key:sectorKey,sector_name:board.name,as_of_bj:overview.as_of_bj,session:overview.session,
    items:items.slice(0,Math.max(1,Math.min(500,limit))),total_count:items.length,stale:overview.stale,warnings:overview.warnings,research_only:true,execution_allowed:false};
}

export function clearIndependentGlobalSnapshots(): void {
  memory.clear();
  for (const market of Object.keys(SPECS) as OuterMarketId[]) {
    try { localStorage.removeItem(key(market)); } catch { /* storage unavailable */ }
  }
}
