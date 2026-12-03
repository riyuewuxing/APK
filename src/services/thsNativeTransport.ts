import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { ThsMarketError } from './thsMarketProvider';

/** Native authenticated transport: never hand provider credentials to the
 * patched WebView fetch implementation, which may ignore redirect options. */
export const nativeThsFetch:typeof fetch=async(input,init)=>{
  const u=new URL(String(input));
  if(u.origin!=='https://fuyao.aicubes.cn'||u.username||u.password||
     !/^\/api\/a-share(?:-index)?\/(?:catalog|constituents|prices)\//.test(u.pathname)||
     init?.method!=='GET')throw new ThsMarketError('INPUT');
  const key=new Headers(init.headers).get('X-api-key');
  if(!key)throw new ThsMarketError('AUTH');
  if(init.signal?.aborted)throw new ThsMarketError('ABORTED');
  if(!Capacitor.isNativePlatform())throw new ThsMarketError('INPUT');
  const result=await CapacitorHttp.request({url:u.href,method:'GET',
    headers:{'X-api-key':key,Accept:'application/json'},
    disableRedirects:true,connectTimeout:8000,readTimeout:10000,responseType:'text'});
  if(init.signal?.aborted)throw new ThsMarketError('ABORTED');
  // No redirects or third-party destination accepted. Provider body is never logged.
  if(new URL(result.url).origin!==u.origin||result.status>=300&&result.status<400)throw new ThsMarketError('HTTP');
  const body=typeof result.data==='string'?result.data:JSON.stringify(result.data);
  return new Response([204,205,304].includes(result.status)?null:body,{status:result.status});
};
