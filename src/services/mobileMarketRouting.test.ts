import { describe, expect, it, vi } from 'vitest';
import {
  getMobileMarketReadReceipt,
  isIndependentBoardRead,
  isMobileDirectMarketRead,
  loadMobileMarketRows,
} from './mobileMarketRouting';

describe('independent mobile public market routing', () => {
  it('returns a nonempty direct result without contacting a workstation', async () => {
    const direct = vi.fn(async () => [{ code: 'BK0001' }]);
    const workstation = vi.fn(async () => { throw new Error('computer off'); });
    await expect(loadMobileMarketRows(direct, workstation)).resolves.toEqual([{ code: 'BK0001' }]);
    expect(workstation).not.toHaveBeenCalled();
  });
  it('falls back when the direct source throws or returns no rows', async () => {
    for (const direct of [async () => { throw new Error('network'); }, async () => []]) {
      const workstation = vi.fn(async () => [{ code: 'BK0002' }]);
      await expect(loadMobileMarketRows(direct, workstation)).resolves.toEqual([{ code: 'BK0002' }]);
      expect(workstation).toHaveBeenCalledOnce();
    }
  });
  it('does not present empty data as a successful response', async () => {
    await expect(loadMobileMarketRows(async () => [], async () => [])).rejects.toThrow('行情暂不可用');
    await expect(loadMobileMarketRows(async () => [], async () => { throw new Error('offline'); })).rejects.toThrow('offline');
  });
  it('admits only explicit board reads, never private or analysis routes', () => {
    for (const path of ['/api/market/boards/industry', '/api/market/boards/concept/BK0001/constituents']) {
      expect(isIndependentBoardRead(path)).toBe(true);
    }
    for (const path of ['/api/research/abc', '/api/workbench', '/api/market/boards/industry/BK0001/kline', '/api/market/boards/industry?private=1']) {
      expect(isIndependentBoardRead(path)).toBe(false);
    }
  });
  it('admits public mobile direct market reads while rejecting private routes', () => {
    for (const path of [
      '/api/market/fund-flow/market',
      '/api/market/fund-flow/stocks?indicator=today',
      '/api/market/fund-flow/sectors?sector_type=industry',
      '/api/market/stocks/sh600519/fund-flow?period=daily',
      '/api/market/northbound/summary',
      '/api/market/stocks/sh600519/northbound-individual',
      '/api/market/events/zt-pool?type=zt',
      '/api/market/events/changes?type=rocket_launch',
      '/api/market/stocks/large-order?codes=sh600519',
      '/api/market/stocks/sh600519/dividends',
    ]) {
      expect(isMobileDirectMarketRead(path)).toBe(true);
    }
    for (const path of ['/api/research/abc', '/api/workbench', '/api/paper-book/alipay']) {
      expect(isMobileDirectMarketRead(path)).toBe(false);
    }
  });
});

describe('public snapshot fallback', () => {
  it('keeps the original retrieval time and rejects corrupt storage', async () => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v) });
    const path = '/api/market/boards/industry';
    const rows = [{ code:'hangye_ZA01', name:'农业', changePercent:1, amount:123, leadingStock:null }];
    const offline = async () => { throw Error('offline'); };
    try {
      await expect(loadMobileMarketRows(async () => rows, offline, path)).resolves.toEqual(rows);
      const receipt = getMobileMarketReadReceipt(path);
      expect(receipt?.source).toBe('mobile');
      await expect(loadMobileMarketRows(offline, offline, path)).resolves.toEqual(rows);
      expect(getMobileMarketReadReceipt(path)).toEqual({source:'snapshot',retrievedAt:receipt?.retrievedAt});
      data.set('public-market-v1:' + path, JSON.stringify({ retrievedAt:Date.now(), rows:[{code:'hangye_ZA01',name:'<script>',amount:123,changePercent:1}]}));
      await expect(loadMobileMarketRows(offline, offline, path)).rejects.toThrow('offline');
    } finally { vi.unstubAllGlobals(); }
  });
});

it('never waits for either network path when offline board snapshot is available',async()=>{
 const path='/api/market/boards/industry',at=Date.now()-1000;
 const rows=[{code:'hangye_TEST',name:'合成板块',changePercent:1,amount:123,leadingStock:null}];
 const net=vi.fn(async()=>{throw Error('network should not run')});
 vi.stubGlobal('navigator',{onLine:false});
 vi.stubGlobal('localStorage',{getItem:(k:string)=>k==='public-market-v1:'+path?JSON.stringify({retrievedAt:at,rows}):null});
 try{
  await expect(loadMobileMarketRows(net,net,path)).resolves.toEqual(rows);
  expect(getMobileMarketReadReceipt(path)).toEqual({source:'snapshot',retrievedAt:at});
  await expect(loadMobileMarketRows(net,net,'/api/market/boards/concept')).rejects.toThrow('尚无可用');
  expect(net).not.toHaveBeenCalled();
 }finally{vi.unstubAllGlobals()}
});
