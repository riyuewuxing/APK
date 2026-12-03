import {beforeEach,describe,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({api:vi.fn(),read:vi.fn(),guard:vi.fn(),scope:vi.fn(()=> 'fixture-scope'),native:vi.fn(()=>true),direct:vi.fn(),experimental:vi.fn()}));
vi.mock('./apiClient',()=>({apiRequestJson:f.api,captureApiAuthorizationGuard:()=>({assertCurrent:f.guard})}));
vi.mock('@/platform/runtime',()=>({isNativeApp:f.native,getMobileCacheScope:f.scope}));
vi.mock('./offlineCache',()=>({readOfflineSnapshotAsync:f.read}));
vi.mock('./independentGlobalMarket',()=>({fetchIndependentGlobalOverview:f.direct,readIndependentGlobalSnapshot:f.experimental,independentBoardFromOverview:vi.fn()}));
vi.mock('./independentGlobalStock',()=>({fetchIndependentGlobalQuotes:vi.fn(),fetchIndependentGlobalChart:vi.fn(),searchIndependentGlobalSymbols:vi.fn()}));
// Desktop branch in the private application retains its existing SWR mechanism.
vi.mock('./swrStore',()=>({loadSwr:vi.fn()}));
import {fetchGlobalMarketOverview} from './globalMarketsApi';
const path='/api/market/global/overview?market=eu&sort_by=market_cap&limit=160';
const payload={market:'eu',status:'OK',stocks:[{symbol:'FIXTURE'}],as_of_bj:'2026-12-02 16:00:00',session:{state:'CLOSED',label:'收盘',exchange_tz:'Europe/Berlin'},warnings:[],research_only:true,execution_allowed:false,stale:false};
beforeEach(()=>{vi.resetAllMocks();f.native.mockReturnValue(true);f.scope.mockReturnValue('fixture-scope');f.direct.mockRejectedValue(Error('disabled experimental source'));f.api.mockRejectedValue(Error('computer unavailable'));f.experimental.mockReturnValue(null)});
describe('existing synced outer-market display',()=>{
 it('uses the exact scoped 160-row bundle only if the requested 500-row result is unavailable',async()=>{
  f.read.mockResolvedValue({payload,fetched_at:'2026-12-02T08:00:00Z'});
  const result=await fetchGlobalMarketOverview('eu','market_cap',500);
  expect(f.api.mock.calls[0][0]).toBe('/api/market/global/overview?market=eu&sort_by=market_cap&limit=500');
  expect(f.read).toHaveBeenCalledExactlyOnceWith(path,'fixture-scope');
  expect(result.stale).toBe(true);expect(result.as_of_bj).toBe(payload.as_of_bj);expect(result.stocks).toEqual(payload.stocks);
  expect(result.warnings.join(' ')).toContain('160');expect(result.warnings.join(' ')).toContain('非实时');expect(result.session.label).toBe('电脑历史快照');
 });
 it('does not substitute 160-row history when the exact request succeeds',async()=>{
  f.api.mockResolvedValue(payload);
  expect(await fetchGlobalMarketOverview('eu','market_cap',500)).toEqual(payload);expect(f.read).not.toHaveBeenCalled();
 });
 it('rejects cross-market and experimental cached data, and does not substitute a different sort or smaller request',async()=>{
  for(const bad of [{...payload,market:'us'},{...payload,mobile_source:'tradingview_mobile'},{...payload,execution_allowed:true}]){
   f.read.mockResolvedValue({payload:bad});await expect(fetchGlobalMarketOverview('eu','market_cap',500)).rejects.toThrow(); 
  }
  f.read.mockClear();
  await expect(fetchGlobalMarketOverview('eu','change',500)).rejects.toThrow();await expect(fetchGlobalMarketOverview('eu','market_cap',100)).rejects.toThrow();
  expect(f.read).not.toHaveBeenCalled();
 });
 it('rejects an authorization scope change during the cache lookup',async()=>{
  f.read.mockImplementation(async()=>{f.guard.mockImplementation(()=>{throw Error('pairing changed')});return {payload}});
  await expect(fetchGlobalMarketOverview('eu','market_cap',500)).rejects.toThrow('pairing changed');
 });
});