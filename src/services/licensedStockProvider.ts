/** Candidate documented Twelve Data transport. Explicit caller only; never polled automatically.
 * No credentials in URLs, storage, logs or build artifacts. Do not enable until the user's
 * exchange entitlements, display and caching rights are confirmed. */
export type QuoteIdentity={symbol:string;mic:string;currency:string};
export type LicensedQuote=QuoteIdentity&{price:number;changePct:number|null;asOf:string;volume:number|null;marketCap:null;amount:null;source:'twelve_data';freshness:'unverified'};
export type LicensedBar={date:string;open:number;high:number;low:number;close:number;volume:number|null};
type Dict=Record<string,unknown>;
const obj=(x:unknown):Dict=>{if(!x||typeof x!=='object'||Array.isArray(x))throw Error('Invalid provider response');return x as Dict};
const str=(x:unknown)=>typeof x==='string'?x.trim():'';
function num(x:unknown):number|null{
 if(typeof x!=='number'&&(typeof x!=='string'||!x.trim()))return null;
 const n=Number(x);return Number.isFinite(n)?n:null;
}
const pos=(x:unknown)=>{const n=num(x);return n!==null&&n>0?n:null};
const nonneg=(x:unknown)=>{const n=num(x);return n!==null&&n>=0?n:null};
function identity(x:Dict,expected:QuoteIdentity){
 if(str(x.symbol).toUpperCase()!==expected.symbol||str(x.mic_code).toUpperCase()!==expected.mic||str(x.currency)!==expected.currency)throw Error('Provider identity or currency mismatch');
}
function validIdentity(x:QuoteIdentity){
 if(!/^[A-Z0-9][A-Z0-9.\-]{0,23}$/.test(x.symbol)||!(/^[A-Z0-9]{4}$/.test(x.mic))||!(/^[A-Z]{3}$|^GBp$/.test(x.currency)))throw Error('Invalid instrument identity');
}
function date(x:unknown):string{
 const s=str(x);
 if(!/^\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2}:\d{2})?$/.test(s)||!Number.isFinite(Date.parse(s.replace(' ','T')+(s.includes(' ')?'Z':''))))throw Error('Invalid observation time');
 return s;
}
export function decodeLicensedQuote(raw:unknown,expected:QuoteIdentity):LicensedQuote{
 validIdentity(expected);const x=obj(raw);identity(x,expected);
 const price=pos(x.close);if(price===null)throw Error('Missing quote price');
 return {...expected,price,changePct:num(x.percent_change),asOf:date(x.datetime),volume:nonneg(x.volume),marketCap:null,amount:null,source:'twelve_data',freshness:'unverified'};
}
export function decodeLicensedBars(raw:unknown,expected:QuoteIdentity,interval:string):{bars:LicensedBar[];exchangeTimezone:string;source:'twelve_data'}{
 validIdentity(expected);const x=obj(raw),meta=obj(x.meta);identity(meta,expected);
 if(str(meta.interval)!==interval)throw Error('Provider interval mismatch');
 const exchangeTimezone=str(meta.exchange_timezone);if(!exchangeTimezone)throw Error('Missing exchange timezone');
 try{new Intl.DateTimeFormat('en',{timeZone:exchangeTimezone}).format()}catch{throw Error('Invalid exchange timezone')}
 if(!Array.isArray(x.values)||!x.values.length||x.values.length>5000)throw Error('Invalid chart length');
 const seen=new Set<string>(),bars:LicensedBar[]=[];
 for(const rawBar of x.values){const v=obj(rawBar),d=date(v.datetime),open=pos(v.open),high=pos(v.high),low=pos(v.low),close=pos(v.close);
  if(seen.has(d)||open===null||high===null||low===null||close===null||high<Math.max(open,close,low)||low>Math.min(open,close,high))throw Error('Invalid or duplicate candle');
  seen.add(d);bars.push({date:d,open,high,low,close,volume:nonneg(v.volume)});
 }
 return {bars:bars.sort((a,b)=>a.date.localeCompare(b.date)),exchangeTimezone,source:'twelve_data'};
}
export function createLicensedStockProvider(key:string,fetcher:typeof fetch=fetch){
 if(!/^[A-Za-z0-9_-]{4,128}$/.test(key))throw Error('Invalid provider credential');
 let last:number[]=[];
 async function get(path:'quote'|'time_series',params:Record<string,string>,signal?:AbortSignal):Promise<unknown>{
  if(signal?.aborted)throw new DOMException('Aborted','AbortError');
  const now=Date.now();last=last.filter(t=>now-t<60000);if(last.length>=8)throw Error('Local request limit reached');last.push(now);
  const ctrl=new AbortController(),abort=()=>ctrl.abort();signal?.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(abort,12000);
  try{
   const res=await fetcher('https://api.twelvedata.com/'+path+'?'+new URLSearchParams(params),{headers:{Authorization:'apikey '+key},credentials:'omit',redirect:'error',signal:ctrl.signal,cache:'no-store'});
   if(!res.ok)throw Error('Provider HTTP '+res.status);
   const body=await res.text();if(body.length>2000000)throw Error('Provider response too large');
   const result=obj(JSON.parse(body));if(result.status==='error'||typeof result.code==='number')throw Error('Provider request rejected');
   return result;
  }catch(e){if(ctrl.signal.aborted)throw new DOMException('Aborted','AbortError');throw Error('Licensed provider request failed',{cause:undefined})}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort)}
 }
 return {
  async quote(expected:QuoteIdentity,signal?:AbortSignal){validIdentity(expected);return decodeLicensedQuote(await get('quote',{symbol:expected.symbol,mic_code:expected.mic},signal),expected)},
  async chart(expected:QuoteIdentity,interval:string,outputsize=120,signal?:AbortSignal){validIdentity(expected);
   if(!['1min','5min','15min','30min','1h','1day','1week'].includes(interval)||!Number.isInteger(outputsize)||outputsize<1||outputsize>5000)throw Error('Invalid chart request');
   return decodeLicensedBars(await get('time_series',{symbol:expected.symbol,mic_code:expected.mic,interval,outputsize:String(outputsize),adjust:'none',timezone:'Exchange'},signal),expected,interval)
  }
 };
}
