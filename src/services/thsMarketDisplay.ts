import {createThsMarketProvider,parseThsBoardCode,ThsMarketError,type ThsBoardKind,type ThsObservation,type ThsBoardRow,type ThsMemberRow} from './thsMarketProvider';
import type {MarketReceipt} from './mobileMarketRouting';
import type {BoardDisplayRow} from './boardDisplaySnapshot';
import type {IndustryBoard,ConceptBoard} from 'stock-sdk';

type Provider=ReturnType<typeof createThsMarketProvider>;
type BoardRows=IndustryBoard[]&ConceptBoard[];
export type ThsDisplayStatus={active:boolean;generation:number;verifiedAt:number|null;industry:{valid:number;total:number}|null;concept:{valid:number;total:number}|null;checkedMembers:number|null;checkedDailyBars:number|null};
let status:ThsDisplayStatus={active:false,generation:0,verifiedAt:null,industry:null,concept:null,checkedMembers:null,checkedDailyBars:null};
const listeners=new Set<()=>void>();
let current:Provider|null=null, attempt=0;
const boardMemory=new Map<ThsBoardKind,ThsObservation<ThsBoardRow>>();
const memberMemory=new Map<string,ThsObservation<ThsMemberRow>>();
const inflight=new Map<string,Promise<unknown>>();
const TTL=120000;
export const getThsDisplayStatus=()=>status;
export function subscribeThsDisplay(listener:()=>void){listeners.add(listener);return ()=>{listeners.delete(listener)}}
function publish(value:ThsDisplayStatus){status=value;for(const listener of listeners)listener()}
function reset(){current?.close();current=null;boardMemory.clear();memberMemory.clear();inflight.clear()}
export function disableThsDisplay(){
  attempt++;reset();publish({active:false,generation:status.generation+1,verifiedAt:null,industry:null,concept:null,checkedMembers:null,checkedDailyBars:null});
}
function usable(r:ThsBoardRow){return r.changePercent!==null&&r.amountWan!==null&&r.amountWan>0}
function coverage(x:ThsObservation<ThsBoardRow>){return {valid:x.rows.filter(usable).length,total:x.expectedCount}}
function receipt<T>(x:ThsObservation<T>,displayedCount:number):MarketReceipt{
  return {source:'mobile',retrievedAt:x.retrievedAt,provider:'hithink_finance',expectedCount:x.expectedCount,displayedCount,
    sourceReadyAt:Math.max(...x.batchReadyAt)};
}
function assertCurrent(p:Provider,generation:number){
  if(p!==current||!status.active||status.generation!==generation)throw new ThsMarketError('ABORTED');
}
/** Only explicit settings action calls this. The official routes are tried
 * before a provider can enter the board display; no persistence and no retries. */
export async function verifyAndEnableThsDisplay(key:string,fetcher:typeof fetch,signal?:AbortSignal){
  const own=++attempt,p=createThsMarketProvider(key,fetcher);
  let admitted=false;
  try{
    const industry=await p.boardList('industry',signal);
    const concept=await p.boardList('concept',signal);
    const ic=coverage(industry),cc=coverage(concept);
    if(!ic.valid||!cc.valid)throw new ThsMarketError('COVERAGE');
    const selected=industry.rows.filter(usable).sort((a,b)=>b.amountWan!-a.amountWan!)[0];
    const members=await p.constituents(selected.code,signal);
    const quoted=members.rows.find(r=>r.price!==null&&r.changePercent!==null&&r.turnoverCny!==null);
    if(!quoted)throw new ThsMarketError('COVERAGE');
    const end=Date.now(),start=end-30*86400000;
    const daily=await p.daily(quoted.thscode,start,end,'forward',signal);
    await p.daily(parseThsBoardCode(selected.code)!.thscode,start,end,'none',signal);
    if(signal?.aborted||own!==attempt)throw new ThsMarketError('ABORTED');
    reset();current=p;admitted=true;
    boardMemory.set('industry',industry);boardMemory.set('concept',concept);memberMemory.set(selected.code,members);
    publish({active:true,generation:status.generation+1,verifiedAt:Date.now(),industry:ic,concept:cc,checkedMembers:members.expectedCount,checkedDailyBars:daily.rows.length});
    return status;
  }finally{if(!admitted)p.close()}
}
async function single<T>(key:string,loader:()=>Promise<T>):Promise<T>{
  const old=inflight.get(key);if(old)return old as Promise<T>;
  const job=loader();inflight.set(key,job);
  try{return await job}finally{if(inflight.get(key)===job)inflight.delete(key)}
}
function active(){if(!current||!status.active)throw new ThsMarketError('AUTH');return {p:current,generation:status.generation}}
function checkOnline(){if(typeof navigator!=='undefined'&&navigator.onLine===false)throw new ThsMarketError('NETWORK')}
function mapBoard(x:ThsObservation<ThsBoardRow>){
  // No fake change/cap/amount. Unusable cells are omitted and coverage displayed.
  const rows=x.rows.filter(usable).sort((a,b)=>b.amountWan!-a.amountWan!).map((r,i)=>({
    rank:i+1,code:r.code,name:r.name,price:r.price,change:r.change,changePercent:r.changePercent,
    totalMarketCap:null,turnoverRate:null,riseCount:null,fallCount:null,leadingStock:null,
    leadingStockChangePercent:null,amount:r.amountWan,constituentCount:null,source:'hithink_finance',priceScale:'index',
  }));
  if(!rows.length)throw new ThsMarketError('COVERAGE');
  return {rows:rows as BoardRows,receipt:receipt(x,rows.length)};
}
export async function readThsBoardDisplay(kind:ThsBoardKind){
  const {p,generation}=active();checkOnline();
  const saved=boardMemory.get(kind);
  if(saved&&Date.now()-saved.retrievedAt<TTL)return mapBoard(saved);
  const x=await single('board:'+kind,()=>p.boardList(kind));assertCurrent(p,generation);
  const mapped=mapBoard(x);boardMemory.set(kind,x);return mapped;
}
function stockCode(thscode:string){return thscode.slice(7).toLowerCase()+thscode.slice(0,6)}
export async function readThsMemberDisplay(code:string):Promise<{rows:BoardDisplayRow[];receipt:MarketReceipt}>{
  if(!parseThsBoardCode(code))throw new ThsMarketError('INPUT');
  const {p,generation}=active();checkOnline();
  let x=memberMemory.get(code);
  if(!x||Date.now()-x.retrievedAt>=TTL){
    x=await single('members:'+code,()=>p.constituents(code));assertCurrent(p,generation);
    memberMemory.set(code,x);
    // Only a bounded number of in-memory drilldowns; no local/IndexedDB persistence.
    while(memberMemory.size>8){const k=memberMemory.keys().next().value;if(k===undefined)break;memberMemory.delete(k)}
  }
  const rows=[...x.rows].sort((a,b)=>(b.amountWan??-1)-(a.amountWan??-1)).map((r,i)=>({
    rank:i+1,code:stockCode(r.thscode),name:r.name,price:r.price,changePercent:r.changePercent,amount:r.amountWan,turnoverRate:null,pe:null,
  }));
  return {rows,receipt:receipt(x,rows.length)};
}
export async function readThsBoardDaily(code:string){
  const id=parseThsBoardCode(code);if(!id)throw new ThsMarketError('INPUT');
  const {p,generation}=active();checkOnline();
  const end=Date.now(),start=end-120*86400000;
  const x=await single('daily:'+code,()=>p.daily(id.thscode,start,end,'none'));assertCurrent(p,generation);
  // The API date is UTC ms, interpreted on the exchange calendar (not device locale).
  const format=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'});
  return {rows:x.rows.slice(-60).map(r=>({date:format.format(new Date(r.dateMs)),open:r.open,high:r.high,low:r.low,close:r.close})),receipt:receipt(x,Math.min(x.rows.length,60))};
}
