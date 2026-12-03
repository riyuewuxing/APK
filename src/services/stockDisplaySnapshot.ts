/**
 * Read-only single-stock display snapshots. Never consumed by scanners, research,
 * alerts, portfolio valuation or order logic. Only the StockDetail view calls this.
 * Preserve original provider observation fields and distinguish retrieval time.
 */
export type DisplayKind = 'quote' | 'timeline' | 'minute' | 'history';
export type DisplayReceipt = { source:'read'|'snapshot'; retrievedAt:number; symbol:string; kind:DisplayKind; variant:string };
export type DisplayObservation<T> = { data:T; receipt:DisplayReceipt };
type Entry={ version:1; symbol:string; kind:DisplayKind; variant:string; retrievedAt:number; data:unknown };
const PREFIX='mobile-stock-display-v1:';
const MAX_ENTRY=480_000, MAX_TOTAL=900_000, MAX_ENTRIES=24;
const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
const positive=(n:unknown):n is number=>finite(n)&&n>0;
const safeText=(v:unknown)=>typeof v==='string'&&v.length>0&&v.length<=180&&!/[<>{}\x00-\x1f\x7f]/.test(v);
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const validSymbol=(s:string)=>/^(sh|sz|bj)\d{6}$/.test(s);
function codeMatches(v:unknown,symbol:string){
 if(typeof v!=='string')return false;
 return v.toLowerCase()===symbol || v===symbol.slice(2) || v.toLowerCase()===symbol.slice(2)+'.'+symbol.slice(0,2);
}
function sameDate(s:unknown):s is string{
 if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?)?$/.test(s))return false;
 const date=s.slice(0,10),t=Date.parse(date+'T00:00:00Z');
 return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===date;
}
function validBar(v:unknown,symbol:string,adjusted:boolean){
 if(!obj(v)||!sameDate(v.date??v.time)||!(v.code===undefined||codeMatches(v.code,symbol)))return false;
 const {open,high,low,close,volume}=v;
 return finite(open)&&finite(high)&&finite(low)&&finite(close)&&finite(volume)&&volume>=0
   &&(adjusted||Math.min(open,high,low,close)>0)
   &&high>=Math.max(open,close,low)&&low<=Math.min(open,close,high);
}
export function validateDisplayData(kind:DisplayKind,symbol:string,variant:string,data:unknown):boolean{
 if(!validSymbol(symbol))return false;
 if(kind==='quote'){
  return obj(data)&&codeMatches(data.code,symbol)&&safeText(data.name)&&positive(data.price)
   &&finite(data.changePercent)&&finite(data.change)&&finite(data.amount)&&data.amount>=0;
 }
 if(kind==='timeline'){
  if(!obj(data)||!codeMatches(data.code,symbol)||!safeText(data.date)||!Array.isArray(data.data)||!data.data.length||data.data.length>2000)return false;
  let last='';
  for(const point of data.data){
   if(!obj(point)||typeof point.time!=='string'||!/^\d{2}:\d{2}(?::\d{2})?$/.test(point.time)
     ||point.time<=last||!positive(point.price)||!positive(point.avgPrice)||!finite(point.volume)||point.volume<0)return false;
   last=point.time;
  }
  return true;
 }
 if(!Array.isArray(data)||!data.length||data.length>20000)return false;
 let last='';
 for(const row of data){
  if(!validBar(row,symbol,variant.includes(':qfq:')||variant.endsWith(':qfq')))return false;
  const time=String(row.date??row.time);
  if(time<=last)return false;
  last=time;
 }
 return true;
}
function key(symbol:string,kind:DisplayKind,variant:string){
 if(!validSymbol(symbol)||!['quote','timeline','minute','history'].includes(kind)||!/^[A-Za-z0-9:._-]{1,96}$/.test(variant))throw Error('Invalid display snapshot identity');
 return PREFIX+symbol+':'+kind+':'+variant;
}
function readEntry(storage:Storage,k:string):Entry|null{
 try{
  const raw=storage.getItem(k);
  if(!raw||raw.length>MAX_ENTRY)return null;
  const x=JSON.parse(raw) as Entry;
  if(x.version!==1||!finite(x.retrievedAt)||x.retrievedAt<=0||x.retrievedAt>Date.now()
    ||key(x.symbol,x.kind,x.variant)!==k||!validateDisplayData(x.kind,x.symbol,x.variant,x.data))return null;
  return x;
 }catch{return null;}
}
function list(storage:Storage){
 const keys:string[]=[];
 for(let i=0;i<storage.length;i++){const k=storage.key(i);if(k?.startsWith(PREFIX))keys.push(k);}
 return keys;
}
function write(storage:Storage,k:string,entry:Entry){
 const value=JSON.stringify(entry);if(value.length>MAX_ENTRY)return;
 const rows=list(storage).filter(x=>x!==k).map(x=>({key:x,size:(storage.getItem(x)||'').length,at:readEntry(storage,x)?.retrievedAt??0})).sort((a,b)=>a.at-b.at);
 let total=rows.reduce((sum,x)=>sum+x.size,0)+value.length;
 while(rows.length>=MAX_ENTRIES||total>MAX_TOTAL){const x=rows.shift();if(!x)break;storage.removeItem(x.key);total-=x.size;}
 storage.setItem(k,value);
}
function defaultStorage():Storage|undefined{try{return typeof localStorage==='undefined'?undefined:localStorage}catch{return undefined;}}
export async function observeStockDisplay<T>(symbol:string,kind:DisplayKind,variant:string,load:()=>Promise<T>,options:{native:boolean;offline?:boolean;storage?:Storage}):Promise<DisplayObservation<T>>{
 const k=key(symbol,kind,variant);
 const storage=options.native?(options.storage??defaultStorage()):undefined;
 const offline=options.native&&(options.offline??(typeof navigator!=='undefined'&&navigator.onLine===false));
 let error:unknown;
 if(!offline){
  try{
   const data=await load();
   if(!validateDisplayData(kind,symbol,variant,data))throw Error('行情返回的标的或数据格式不匹配');
   const retrievedAt=Date.now(),entry:Entry={version:1,symbol,kind,variant,retrievedAt,data};
   if(storage){try{write(storage,k,entry)}catch{/* storage failure cannot hide the observed data */}}
   return {data,receipt:{source:'read',retrievedAt,symbol,kind,variant}};
  }catch(e){error=e;}
 }
 if(storage){
  const x=readEntry(storage,k);
  if(x)return {data:x.data as T,receipt:{source:'snapshot',retrievedAt:x.retrievedAt,symbol,kind,variant}};
 }
 throw error??Error('手机离线，未保存该标的的对应行情快照');
}
export function getStockDisplayCacheStats(storage=defaultStorage()){
 let count=0,approximateBytes=0;
 if(storage)try{for(const k of list(storage)){if(readEntry(storage,k)){count++;approximateBytes+=(storage.getItem(k)||'').length*2;}}}catch{/* unavailable */}
 return {count,approximateBytes};
}
export function clearStockDisplayCache(storage=defaultStorage()){
 if(storage)try{for(const k of list(storage))storage.removeItem(k);}catch{/* unavailable */}
}
