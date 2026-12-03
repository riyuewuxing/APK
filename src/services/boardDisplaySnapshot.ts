/** Board constituent display only. No stale data is returned from shared SDK functions. */
import type { MarketReceipt } from './mobileMarketRouting';
export type BoardKind='industry'|'concept';
export type BoardDisplayRow={rank:number;code:string;name:string;price:number|null;changePercent:number|null;amount:number|null;turnoverRate:number|null;pe:number|null};
type Entry={version:1;kind:BoardKind;code:string;retrievedAt:number;rows:BoardDisplayRow[]};
const PREFIX='mobile-board-display-v1:', MAX_ENTRIES=12, MAX_CHARS=600000, MAX_ITEM=240000;
const numeric=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
function identity(kind:BoardKind,code:string){
 return (kind==='industry'?/^hangye_[A-Za-z0-9_]{1,80}$/:/^gn_[A-Za-z0-9_]{1,80}$/).test(code);
}
function key(kind:BoardKind,code:string){if(!identity(kind,code))throw Error('无效板块身份');return PREFIX+kind+':'+code;}
export function normalizeBoardDisplayRows(data:unknown):BoardDisplayRow[]{
 if(!Array.isArray(data)||!data.length||data.length>2000)throw Error('成分股数量异常');
 const seen=new Set<string>();
 return data.map((r,i)=>{
  if(!r||typeof r!=='object'||typeof r.code!=='string'||!/^(?:(?:sh|sz|bj))?\d{6}$/.test(r.code)||seen.has(r.code.replace(/^(sh|sz|bj)/,''))||
   typeof r.name!=='string'||!r.name.trim()||r.name.length>100||/[<>{}\x00-\x1f\x7f]/.test(r.name))throw Error('成分股身份异常');
  seen.add(r.code.replace(/^(sh|sz|bj)/,''));
  for(const field of ['price','changePercent','amount','turnoverRate','pe']){
   if(r[field]!=null&&!numeric(r[field]))throw Error('成分股数值异常');
  }
  if(r.price!=null&&r.price<0||r.amount!=null&&r.amount<0||r.turnoverRate!=null&&r.turnoverRate<0)throw Error('成分股价格或金额异常');
  return {rank:i+1,code:r.code,name:r.name,price:r.price??null,changePercent:r.changePercent??null,amount:r.amount??null,turnoverRate:r.turnoverRate??null,pe:r.pe??null};
 });
}
function storage():Storage|undefined{try{return typeof localStorage==='undefined'?undefined:localStorage}catch{return undefined}}
function keys(s:Storage){const out:string[]=[];for(let i=0;i<s.length;i++){const k=s.key(i);if(k?.startsWith(PREFIX))out.push(k)}return out}
function read(s:Storage,k:string):Entry|null{
 try{
  const raw=s.getItem(k);if(!raw||raw.length>MAX_ITEM)return null;
  const x=JSON.parse(raw) as Entry;
  if(x.version!==1||key(x.kind,x.code)!==k||!numeric(x.retrievedAt)||x.retrievedAt<=0||x.retrievedAt>Date.now())return null;
  return {...x,rows:normalizeBoardDisplayRows(x.rows)};
 }catch{return null}
}
function write(s:Storage,k:string,x:Entry){
 const value=JSON.stringify(x);if(value.length>MAX_ITEM)return;
 const old=read(s,k);if(old&&old.retrievedAt>x.retrievedAt)return;
 const list=keys(s).filter(t=>t!==k).map(t=>({k:t,size:(s.getItem(t)||'').length,at:read(s,t)?.retrievedAt??0})).sort((a,b)=>a.at-b.at);
 let total=list.reduce((n,t)=>n+t.size,value.length);
 while(list.length>=MAX_ENTRIES||total>MAX_CHARS){const t=list.shift();if(!t)break;s.removeItem(t.k);total-=t.size}
 s.setItem(k,value);
}
export async function observeBoardDisplay(kind:BoardKind,code:string,load:()=>Promise<{rows:unknown;receipt?:MarketReceipt}>,options:{offline?:boolean;storage?:Storage}={}):Promise<{rows:BoardDisplayRow[];receipt?:MarketReceipt}>{
 const k=key(kind,code),s=options.storage??storage(),offline=options.offline??(typeof navigator!=='undefined'&&navigator.onLine===false);
 let failure:unknown;
 if(!offline)try{
  const observed=await load(),rows=normalizeBoardDisplayRows(observed.rows),receipt=observed.receipt;
  // Only the original direct receipt can establish local public cache provenance.
  if(s&&receipt?.source==='mobile'&&numeric(receipt.retrievedAt)&&receipt.retrievedAt>0&&receipt.retrievedAt<=Date.now()){
   try{write(s,k,{version:1,kind,code,retrievedAt:receipt.retrievedAt,rows})}catch{/* keep observed rows */}
  }
  return {rows,receipt};
 }catch(e){failure=e}
 if(s){const x=read(s,k);if(x)return {rows:x.rows,receipt:{source:'snapshot',retrievedAt:x.retrievedAt}}}
 throw failure??Error('手机离线，未保存此板块的成分股快照');
}
export function boardDisplayCacheStats(s=storage()){
 let count=0,bytes=0;
 if(s)try{for(const k of keys(s))if(read(s,k)){count++;bytes+=(s.getItem(k)||'').length*2}}catch{/* storage unavailable */}
 return {count,bytes};
}
export function clearBoardDisplayCache(s=storage()){if(s)try{for(const k of keys(s))s.removeItem(k)}catch{/* storage unavailable */}}
