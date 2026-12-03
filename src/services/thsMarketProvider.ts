/**
 * Official HiThink Finance REST candidate. Display-only, explicit caller,
 * never a research/admission input. Key is closure-local; no persistent storage,
 * logging, retries, redirects, or workstation dependency.
 *
 * Contract: https://fuyao.aicubes.cn/docs/api-reference/a-share-index/
 *           https://fuyao.aicubes.cn/docs/api-reference/prices/
 * Current external scope: catalogs, constituent identities, snapshots, daily K.
 * Minute/tick endpoints are NOT externally admitted.
 */
export type ThsBoardKind = 'industry' | 'concept';
export type ThsFailure = 'INPUT' | 'AUTH' | 'ENTITLEMENT' | 'RATE_LIMIT' | 'HTTP' | 'NETWORK' | 'SCHEMA' | 'COVERAGE' | 'ABORTED';
export class ThsMarketError extends Error {
  readonly kind: ThsFailure;
  readonly businessCode?: number;
  constructor(kind: ThsFailure, businessCode?: number) {
    super('同花顺行情：'+kind); this.name='ThsMarketError';
    this.kind=kind; this.businessCode=businessCode;
  }
}
type Dict=Record<string,unknown>;
const fail=(kind:ThsFailure,code?:number):never=>{throw new ThsMarketError(kind,code)};
const object=(v:unknown):Dict=>v&&typeof v==='object'&&!Array.isArray(v)?v as Dict:fail('SCHEMA');
const num=(v:unknown):number|null=>typeof v==='number'&&Number.isFinite(v)?v:null;
const nonnegative=(v:unknown)=>{const n=num(v);return n!==null&&n>=0?n:null};
const positive=(v:unknown)=>{const n=num(v);return n!==null&&n>0?n:null};
const text=(v:unknown):string=>typeof v==='string'&&v.trim().length>0&&v.length<=100&&!/[<>{}\x00-\x1f\x7f]/.test(v)?v.trim():fail('SCHEMA');
const STOCK=/^\d{6}\.(?:SH|SZ|BJ)$/;
const INDEX=/^\d{6}\.TI$/;
const MAX_ROWS=2000, BATCH=80, MAX_BODY=2_000_000;
const ROOT='https://fuyao.aicubes.cn';
const PATHS={
 catalog:'/api/a-share-index/catalog/ths-index-list',
 members:'/api/a-share-index/constituents/ths-stock-list',
 indices:'/api/a-share-index/prices/snapshot',
 stocks:'/api/a-share/prices/snapshot',
 history:'/api/a-share/prices/historical',
 indexHistory:'/api/a-share-index/prices/historical',
} as const;
type Path=typeof PATHS[keyof typeof PATHS];
export type ThsIdentity={thscode:string;name:string};
export type ThsPrice={thscode:string;price:number|null;change:number|null;changePercent:number|null;open:number|null;high:number|null;low:number|null;prevClose:number|null;volumeShares:number|null;turnoverCny:number|null};
export type ThsBar={dateMs:number;open:number;high:number;low:number;close:number;volumeShares:number|null;turnoverCny:number|null};
export type ThsObservation<T>={rows:T[];source:'hithink_finance';currency:'CNY';batchReadyAt:number[];retrievedAt:number;freshness:'unverified';expectedCount:number};
export type ThsBoardRow=ThsIdentity&ThsPrice&{kind:ThsBoardKind;code:string;amountWan:number|null;totalMarketCap:null;turnoverRate:null};
export type ThsMemberRow=ThsIdentity&ThsPrice&{amountWan:number|null;volumeLots:number|null;totalMarketCap:null};
function timestamp(v:unknown, now=Date.now()):number {
  if(typeof v!=='number'||!Number.isSafeInteger(v)||v<946684800000||v>now+60_000)fail('SCHEMA');
  return v as number;
}
function envelope(raw:unknown):{rows:unknown[];readyAt:number} {
  const x=object(raw);
  if(x.code!==0){
    const code=num(x.code)??undefined;
    fail(code===2001?'AUTH':code===2003?'ENTITLEMENT':code===4001?'RATE_LIMIT':'SCHEMA',code);
  }
  const data=object(x.data);
  if(!Array.isArray(data.item)||data.item.length>MAX_ROWS)fail('SCHEMA');
  return {rows:data.item as unknown[],readyAt:timestamp(data.timestamp)};
}
function assertCode(v:unknown, pattern:RegExp):string {
  if(typeof v!=='string'||!pattern.test(v))fail('SCHEMA');
  return v as string;
}
function exactUnique(ids:string[],pattern:RegExp):string[]{
  if(!ids.length||ids.length>MAX_ROWS||ids.some(x=>!pattern.test(x))||new Set(ids).size!==ids.length)fail('INPUT');
  return ids;
}
function identities(raw:unknown,pattern:RegExp):{rows:ThsIdentity[];readyAt:number}{
  const e=envelope(raw), seen=new Set<string>();
  if(!e.rows.length)fail('COVERAGE');
  const rows=e.rows.map(r=>{
    const x=object(r),thscode=assertCode(x.thscode,pattern);
    if(seen.has(thscode))fail('SCHEMA');seen.add(thscode);
    if(pattern===STOCK&&x.ticker!==thscode.slice(0,6))fail('SCHEMA');
    return {thscode,name:text(x.name)};
  });
  return {rows,readyAt:e.readyAt};
}
export function decodeThsCatalog(raw:unknown){return identities(raw,INDEX)}
export function decodeThsMembers(raw:unknown){return identities(raw,STOCK)}
export function decodeThsSnapshots(raw:unknown,expected:string[],kind:'index'|'stock'):{
  rows:ThsPrice[];readyAt:number;
}{
  const ids=exactUnique(expected,kind==='index'?INDEX:STOCK),e=envelope(raw), byId=new Map<string,ThsPrice>();
  const wanted=new Set(ids);
  for(const r of e.rows){
    const x=object(r),thscode=assertCode(x.thscode,kind==='index'?INDEX:STOCK);
    if(!wanted.has(thscode)||byId.has(thscode)||x.ticker!==thscode.slice(0,6))fail('COVERAGE');
    const price=positive(x.last_price),open=positive(x.open_price),high=positive(x.high_price),low=positive(x.low_price);
    if(high!==null&&low!==null&&high<low)fail('SCHEMA');
    byId.set(thscode,{thscode,price,change:num(x.price_change),changePercent:num(x.price_change_ratio_pct),open,high,low,prevClose:positive(x.prev_price),volumeShares:nonnegative(x.volume),turnoverCny:nonnegative(x.turnover)});
  }
  if(byId.size!==ids.length)fail('COVERAGE');
  return {rows:ids.map(id=>byId.get(id)!),readyAt:e.readyAt};
}
export function decodeThsDaily(raw:unknown,start:number,end:number):{rows:ThsBar[];readyAt:number}{
  const e=envelope(raw),seen=new Set<number>();
  if(!e.rows.length)fail('COVERAGE');
  const rows=e.rows.map(r=>{
    const x=object(r),dateMs=timestamp(x.date_ms);
    const open=num(x.open_price),high=num(x.high_price),low=num(x.low_price),close=num(x.close_price);
    // Forward-adjusted historical prices can be negative; never alter them.
    if(dateMs<start||dateMs>end||seen.has(dateMs)||open===null||high===null||low===null||close===null||
      high<Math.max(open,close,low)||low>Math.min(open,close,high))return fail('SCHEMA');
    seen.add(dateMs);
    return {dateMs,open,high,low,close,volumeShares:nonnegative(x.volume),turnoverCny:nonnegative(x.turnover)};
  });
  return {rows:rows.sort((a,b)=>a.dateMs-b.dateMs),readyAt:e.readyAt};
}
export function thsBoardCode(kind:ThsBoardKind,thscode:string){
  if((kind!=='industry'&&kind!=='concept')||!INDEX.test(thscode))fail('INPUT');
  return 'hithink_'+kind+'_'+thscode.slice(0,6);
}
export function parseThsBoardCode(code:string):{kind:ThsBoardKind;thscode:string}|null{
  const m=/^hithink_(industry|concept)_(\d{6})$/.exec(code);
  return m?{kind:m[1] as ThsBoardKind,thscode:m[2]+'.TI'}:null;
}
function observation<T>(rows:T[],batchReadyAt:number[],expectedCount:number):ThsObservation<T>{
  return {rows,source:'hithink_finance',currency:'CNY',batchReadyAt,retrievedAt:Date.now(),freshness:'unverified',expectedCount};
}
export function createThsMarketProvider(apiKey:string,fetcher:typeof fetch=fetch){
  if(typeof apiKey!=='string'||apiKey.length<4||apiKey.length>512||/[\s\x00-\x1f\x7f]/.test(apiKey))fail('INPUT');
  let active=true, requests:number[]=[];
  const controllers=new Set<AbortController>();
  const assertActive=()=>{if(!active)fail('ABORTED')};
  async function request(path:Path,params:Record<string,string>,signal?:AbortSignal):Promise<unknown>{
    assertActive();if(signal?.aborted)fail('ABORTED');
    const now=Date.now();requests=requests.filter(t=>now-t<60_000);
    // Local conservative ceiling, not an assertion about the account quota.
    if(requests.length>=20)fail('RATE_LIMIT');
    requests.push(now);
    const ctrl=new AbortController();controllers.add(ctrl);
    const abort=()=>ctrl.abort();
    signal?.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(abort,12_000);
    try{
      const res=await fetcher(ROOT+path+'?'+new URLSearchParams(params),{
        method:'GET',headers:{'X-api-key':apiKey,Accept:'application/json'},
        credentials:'omit',redirect:'error',cache:'no-store',signal:ctrl.signal,
      });
      assertActive();if(ctrl.signal.aborted)fail('ABORTED');
      if(!res.ok)fail(res.status===401?'AUTH':res.status===403?'ENTITLEMENT':res.status===429?'RATE_LIMIT':'HTTP');
      const body=await res.text();
      assertActive();if(ctrl.signal.aborted)fail('ABORTED');
      if(!body||body.length>MAX_BODY)fail('SCHEMA');
      try{return JSON.parse(body)}catch{return fail('SCHEMA')}
    }catch(e){
      if(ctrl.signal.aborted||!active)fail('ABORTED');
      if(e instanceof ThsMarketError)throw e;
      return fail('NETWORK');
    }finally{
      clearTimeout(timer);signal?.removeEventListener('abort',abort);controllers.delete(ctrl);
    }
  }
  async function snapshots(ids:string[],kind:'index'|'stock',signal?:AbortSignal){
    exactUnique(ids,kind==='index'?INDEX:STOCK);
    const rows:ThsPrice[]=[],ready:number[]=[];
    for(let i=0;i<ids.length;i+=BATCH){
      const chunk=ids.slice(i,i+BATCH);
      const result=decodeThsSnapshots(await request(kind==='index'?PATHS.indices:PATHS.stocks,{thscodes:chunk.join(',')},signal),chunk,kind);
      rows.push(...result.rows);ready.push(result.readyAt);
    }
    assertActive();return observation(rows,ready,ids.length);
  }
  return {
    close(){active=false;for(const ctrl of controllers)ctrl.abort();controllers.clear();},
    async catalog(kind:ThsBoardKind,signal?:AbortSignal){
      if(kind!=='industry'&&kind!=='concept')fail('INPUT');
      const x=decodeThsCatalog(await request(PATHS.catalog,{tag:kind==='industry'?'industry':'cn_concept'},signal));
      return observation(x.rows,[x.readyAt],x.rows.length);
    },
    async boardList(kind:ThsBoardKind,signal?:AbortSignal):Promise<ThsObservation<ThsBoardRow>>{
      if(kind!=='industry'&&kind!=='concept')fail('INPUT');
      const cat=decodeThsCatalog(await request(PATHS.catalog,{tag:kind==='industry'?'industry':'cn_concept'},signal));
      const snap=await snapshots(cat.rows.map(x=>x.thscode),'index',signal);
      const rows=cat.rows.map((x,i)=>({...x,...snap.rows[i],kind,code:thsBoardCode(kind,x.thscode),
        amountWan:snap.rows[i].turnoverCny===null?null:snap.rows[i].turnoverCny!/10000,
        totalMarketCap:null,turnoverRate:null}));
      return observation(rows,[cat.readyAt,...snap.batchReadyAt],cat.rows.length);
    },
    async constituents(code:string,signal?:AbortSignal):Promise<ThsObservation<ThsMemberRow>>{
      const identity=parseThsBoardCode(code);if(!identity)return fail('INPUT');
      const cat=decodeThsMembers(await request(PATHS.members,{thscode:identity.thscode},signal));
      const snap=await snapshots(cat.rows.map(x=>x.thscode),'stock',signal);
      const rows=cat.rows.map((x,i)=>({...x,...snap.rows[i],
        amountWan:snap.rows[i].turnoverCny===null?null:snap.rows[i].turnoverCny!/10000,
        volumeLots:snap.rows[i].volumeShares===null?null:snap.rows[i].volumeShares!/100,
        totalMarketCap:null}));
      return observation(rows,[cat.readyAt,...snap.batchReadyAt],cat.rows.length);
    },
    stockQuotes(ids:string[],signal?:AbortSignal){return snapshots(ids,'stock',signal)},
    async daily(thscode:string,start:number,end:number,adjust:'none'|'forward'|'backward',signal?:AbortSignal){
      const index=INDEX.test(thscode);
      if((!index&&!STOCK.test(thscode))||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||
          start<946684800000||end<start||end>Date.now()+60_000||end-start>366*86400000||
          !['none','forward','backward'].includes(adjust)||index&&adjust!=='none')fail('INPUT');
      const params:Record<string,string>={thscode,interval:'1d',start:String(start),end:String(end)};
      if(!index)params.adjust=adjust;
      const x=decodeThsDaily(await request(index?PATHS.indexHistory:PATHS.history,params,signal),start,end);
      return {...observation(x.rows,[x.readyAt],x.rows.length),thscode,adjust,interval:'1d' as const};
    },
  };
}
