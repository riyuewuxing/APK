import { beforeEach, describe, expect, it, vi } from 'vitest';
const f = vi.hoisted(() => ({
  api: vi.fn(), read: vi.fn(), guard: vi.fn(), scope: vi.fn(() => 'fixture-scope'), native: vi.fn(() => true),
  hasRemote: vi.fn(() => false), direct: vi.fn(), experimental: vi.fn(),
  indQuotes: vi.fn(), indChart: vi.fn(),
  sdkHkQuotes: vi.fn(), sdkUsQuotes: vi.fn(), sdkHkKline: vi.fn(), sdkUsKline: vi.fn(),
}));
vi.mock('./apiClient', () => ({ apiRequestJson: f.api, captureApiAuthorizationGuard: () => ({ assertCurrent: f.guard }) }));
vi.mock('@/platform/runtime', () => ({ isNativeApp: f.native, getMobileCacheScope: f.scope, hasConfiguredRemoteBackend: f.hasRemote }));
vi.mock('./offlineCache', () => ({ readOfflineSnapshotAsync: f.read }));
vi.mock('./independentGlobalMarket', () => ({ fetchIndependentGlobalOverview: f.direct, readIndependentGlobalSnapshot: f.experimental, independentBoardFromOverview: vi.fn() }));
vi.mock('./independentGlobalStock', () => ({
  fetchIndependentGlobalQuotes: f.indQuotes,
  fetchIndependentGlobalChart: f.indChart,
  searchIndependentGlobalSymbols: vi.fn(),
  parseIndependentSymbol: (input: string) => {
    const m = /^(hk|us|jp|kr|eu)(.+)$/i.exec(input.trim());
    if (!m) return null;
    const p = m[1].toLowerCase();
    return { canonical: p === 'hk' ? 'hk' + m[2].padStart(5, '0') : p + m[2].toUpperCase(), market: p, yahoo: m[2], tv: null, raw: m[2].toUpperCase() };
  },
}));
vi.mock('./sdk', () => ({
  sdk: {
    quotes: { hk: f.sdkHkQuotes, us: f.sdkUsQuotes },
    kline: { hk: f.sdkHkKline, hkMinute: vi.fn(), us: f.sdkUsKline, usMinute: vi.fn() },
  },
}));
// Desktop branch in the private application retains its existing SWR mechanism.
vi.mock('./swrStore', () => ({ loadSwr: vi.fn() }));
import { fetchGlobalChart, fetchGlobalMarketOverview, fetchGlobalQuotes } from './globalMarketsApi';
const path = '/api/market/global/overview?market=eu&sort_by=market_cap&limit=160';
const payload = { market: 'eu', status: 'OK', stocks: [{ symbol: 'FIXTURE' }], as_of_bj: '2026-12-02 16:00:00', session: { state: 'CLOSED', label: '收盘', exchange_tz: 'Europe/Berlin' }, warnings: [], research_only: true, execution_allowed: false, stale: false };
beforeEach(() => { vi.resetAllMocks(); f.native.mockReturnValue(true); f.scope.mockReturnValue('fixture-scope'); f.direct.mockRejectedValue(Error('disabled experimental source')); f.api.mockRejectedValue(Error('computer unavailable')); f.experimental.mockReturnValue(null) });
describe('existing synced outer-market display', () => {
  it('never calls /api/market/global/* on native app and uses scoped local 160-row snapshot only when direct fails', async () => {
    f.hasRemote.mockReturnValue(true);
    f.read.mockResolvedValue({ payload, fetched_at: '2026-12-02T08:00:00Z' });
    const result = await fetchGlobalMarketOverview('eu', 'market_cap', 500);
    expect(f.api).not.toHaveBeenCalled();
    expect(f.read).toHaveBeenCalledExactlyOnceWith(path, 'fixture-scope');
    expect(result.stale).toBe(true); expect(result.as_of_bj).toBe(payload.as_of_bj); expect(result.stocks).toEqual(payload.stocks);
    expect(result.warnings.join(' ')).toContain('非实时'); expect(result.warnings.join(' ')).toContain('160'); expect(result.session.label).toBe('本地历史快照');
  });
  it('prefers live direct outer-market overview on native app without touching /api/market/global/* or offline bundle', async () => {
    f.direct.mockResolvedValue({ ...payload, mobile_source: 'eastmoney_mobile' });
    const res = await fetchGlobalMarketOverview('eu', 'market_cap', 500);
    expect(res.mobile_source).toBe('eastmoney_mobile');
    expect(f.api).not.toHaveBeenCalled();
    expect(f.read).not.toHaveBeenCalled();
  });
  it('rejects cross-market and experimental cached data, and does not substitute a different sort or smaller request', async () => {
    f.hasRemote.mockReturnValue(true);
    for (const bad of [{ ...payload, market: 'us' }, { ...payload, mobile_source: 'tradingview_mobile' }, { ...payload, execution_allowed: true }]) {
      f.read.mockResolvedValue({ payload: bad }); await expect(fetchGlobalMarketOverview('eu', 'market_cap', 500)).rejects.toThrow();
    }
    f.read.mockClear();
    await expect(fetchGlobalMarketOverview('eu', 'change', 500)).rejects.toThrow(); await expect(fetchGlobalMarketOverview('eu', 'market_cap', 100)).rejects.toThrow();
    expect(f.read).not.toHaveBeenCalled();
  });
  it('rejects an authorization scope change during the cache lookup', async () => {
    f.hasRemote.mockReturnValue(true);
    f.read.mockImplementation(async () => { f.guard.mockImplementation(() => { throw Error('pairing changed') }); return { payload } });
    await expect(fetchGlobalMarketOverview('eu', 'market_cap', 500)).rejects.toThrow('pairing changed');
  });
  it('uses stock-sdk for missing HK and US quotes and charts only after the primary phone route fails', async () => {
    f.indQuotes.mockRejectedValue(Error('primary unavailable'));
    f.indChart.mockRejectedValue(Error('primary unavailable'));
    f.sdkHkQuotes.mockResolvedValue([{ code: '00700', name: '腾讯控股', price: 400, prevClose: 395, changePercent: 1.27, volume: 100000, amount: 40000000, totalMarketCap: 37000, currency: 'HKD' }]);
    f.sdkUsQuotes.mockResolvedValue([{ code: 'AAPL', name: 'Apple', price: 230, prevClose: 228, changePercent: 0.88, volume: 200000, amount: 46000000, totalMarketCap: 34000, pe: 32 }]);
    const res = await fetchGlobalQuotes(['hk00700', 'usAAPL']);
    expect(res.items).toHaveLength(2);
    expect(res.items[0]).toMatchObject({ symbol: 'hk00700', price: 400, market_cap: 3.7e12, source: 'stock_sdk_hk' });
    expect(res.items[1]).toMatchObject({ symbol: 'usAAPL', price: 230, market_cap: 3.4e12, source: 'stock_sdk_us' });
    expect(f.indQuotes).toHaveBeenCalledOnce();

    f.sdkUsKline.mockResolvedValue([{ date: '2026-12-01', open: 225, close: 230, high: 231, low: 224, volume: 1000 }]);
    const chart = await fetchGlobalChart('usAAPL', 'daily');
    expect(chart.source).toBe('stock_sdk_us_kline');
    expect(chart.bars).toHaveLength(1);
    expect(f.indChart).toHaveBeenCalledOnce();

    // Desktop branch delegates directly to /api/market/global/*
    f.native.mockReturnValue(false);
    f.api.mockResolvedValue({ items: [], count: 0, warnings: [], research_only: true, execution_allowed: false });
    await fetchGlobalQuotes(['hk00700']);
    expect(f.api).toHaveBeenCalledWith('/api/market/global/quotes?symbols=hk00700', { signal: undefined });
  });
  it('returns the primary public quote and chart without calling alternate feeds or the workstation', async () => {
    const item = { symbol: 'usAAPL', price: 230, source: 'tradingview_mobile_quote' };
    const direct = { items: [item], count: 1, warnings: [], research_only: true, execution_allowed: false };
    const chart = { source: 'yahoo_mobile_chart', bars: [{ date: '2026-12-01', close: 230 }] };
    f.indQuotes.mockResolvedValue(direct);
    f.indChart.mockResolvedValue(chart);
    expect(await fetchGlobalQuotes(['usAAPL'])).toEqual(direct);
    expect(await fetchGlobalChart('usAAPL', 'daily')).toEqual(chart);
    expect(f.sdkHkQuotes).not.toHaveBeenCalled();
    expect(f.sdkUsQuotes).not.toHaveBeenCalled();
    expect(f.sdkUsKline).not.toHaveBeenCalled();
    expect(f.api).not.toHaveBeenCalled();
  });
  it('keeps the primary quote and uses the alternate feed for only the missing canonical symbol', async () => {
    const item = { symbol: 'usAAPL', price: 230, source: 'tradingview_mobile_quote' };
    f.indQuotes.mockResolvedValue({ items: [item], count: 1, warnings: [], research_only: true, execution_allowed: false });
    f.sdkHkQuotes.mockResolvedValue([
      { code: '00700', name: 'Synthetic', price: 400, prevClose: 395, changePercent: 1.27, volume: 1000, totalMarketCap: 1, currency: 'HKD' },
      { code: '00001', name: 'Unrequested', price: 300, prevClose: 295, changePercent: 1.7, volume: 1000, totalMarketCap: 1, currency: 'HKD' },
    ]);
    const result = await fetchGlobalQuotes(['usAAPL','hk00700']);
    expect(result.items.map(row => row.symbol)).toEqual(['usAAPL','hk00700']);
    expect(result.items[0]).toEqual(item);
    expect(f.sdkHkQuotes).toHaveBeenCalledExactlyOnceWith(['00700']);
    expect(f.sdkUsQuotes).not.toHaveBeenCalled();
    expect(f.api).not.toHaveBeenCalled();
  });
});