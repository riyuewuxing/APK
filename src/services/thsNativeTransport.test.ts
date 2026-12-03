import {beforeEach,describe,expect,it,vi} from 'vitest';
const native=vi.hoisted(()=>({request:vi.fn(),isNativePlatform:vi.fn(()=>true)}));
vi.mock('@capacitor/core',()=>({Capacitor:{isNativePlatform:native.isNativePlatform},CapacitorHttp:{request:native.request}}));
import {nativeThsFetch} from './thsNativeTransport';
const url='https://fuyao.aicubes.cn/api/a-share/prices/snapshot?thscodes=600519.SH';
const init={method:'GET',headers:{'X-api-key':'fixture-key'}};
beforeEach(()=>{native.request.mockReset();native.isNativePlatform.mockReturnValue(true)});
describe('native official provider boundary',()=>{
 it('sends the credential only in the header to the fixed HTTPS endpoint; disables redirects',async()=>{
  native.request.mockResolvedValue({url,status:200,data:{code:0}});
  const r=await nativeThsFetch(url,init);expect(await r.json()).toEqual({code:0});
  expect(native.request).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({url,method:'GET',headers:{'X-api-key':'fixture-key',Accept:'application/json'},disableRedirects:true,connectTimeout:8000,readTimeout:10000}));
 });
 it('blocks foreign hosts, unrelated routes, URL secrets, and non-native calls',async()=>{
  for(const u of [url.replace('https:','http:'),url.replace('fuyao.aicubes.cn','example.com'),url.replace('/prices/snapshot','/prices/tick'),url+'&api_key=fixture-key'])await expect(nativeThsFetch(u,init)).rejects.toMatchObject({kind:'INPUT'});
  native.isNativePlatform.mockReturnValue(false);await expect(nativeThsFetch(url,init)).rejects.toMatchObject({kind:'INPUT'});expect(native.request).not.toHaveBeenCalled();
 });
 it('rejects redirected responses and already aborted requests',async()=>{
  native.request.mockResolvedValue({url:'https://example.com/',status:302,data:'redirect'});
  await expect(nativeThsFetch(url,init)).rejects.toMatchObject({kind:'HTTP'});
  const ctrl=new AbortController();ctrl.abort();await expect(nativeThsFetch(url,{...init,signal:ctrl.signal})).rejects.toMatchObject({kind:'ABORTED'});expect(native.request).toHaveBeenCalledTimes(1);
 });
});