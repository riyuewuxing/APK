import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { ThsMarketError } from './thsMarketProvider';

/** Native authenticated transport: never hand provider credentials to the
 * patched WebView fetch implementation, which may ignore redirect options. */
const paths=new Set(['/api/a-share-index/catalog/ths-index-list','/api/a-share-index/constituents/ths-stock-list','/api/a-share-index/prices/snapshot','/api/a-share/prices/snapshot','/api/a-share/prices/historical','/api/a-share-index/prices/historical']);
export const nativeThsFetch:typeof fetch=async(input,init)=>{
  const u=new URL(String(input));
  if(u.origin!=='https://fuyao.aicubes.cn'||u.username||u.password||
     !paths.has(u.pathname)||u.hash||
     init?.method!=='GET')throw new ThsMarketError('INPUT');
  const key=new Headers(init.headers).get('X-api-key');
  if(!key)throw new ThsMarketError('AUTH');
  for(const [name,value] of u.searchParams){if(/key|token|secret|auth/i.test(name)||value===key)throw new ThsMarketError('INPUT');}
  if(init.signal?.aborted)throw new ThsMarketError('ABORTED');
  if(!Capacitor.isNativePlatform())throw new ThsMarketError('INPUT');
  const result=await CapacitorHttp.request({url:u.href,method:'GET',
    headers:{'X-api-key':key,Accept:'application/json'},
    disableRedirects:true,connectTimeout:8000,readTimeout:10000,responseType:'text'});
  if(init.signal?.aborted)throw new ThsMarketError('ABORTED');
  // No redirects or third-party destination accepted. Provider body is never logged.
  if(result.status>=300&&result.status<400)throw new ThsMarketError('HTTP');
  if(typeof result.url!=='string'||!result.url||new URL(result.url).origin!==u.origin)throw new ThsMarketError('HTTP');
  const body=typeof result.data==='string'?result.data:JSON.stringify(result.data);
  return new Response([204,205,304].includes(result.status)?null:body,{status:result.status});
};
