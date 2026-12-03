/**
 * 全球多市场只读 API 与偏好持久化服务
 * 对接后端 5 个 /api/market/global/* 接口，自动走 apiRequestJson 支持桌面同源与手机 Bearer 鉴权。
 */

import { apiRequestJson, captureApiAuthorizationGuard } from './apiClient';
import { readOfflineSnapshotAsync } from './offlineCache';
import { getMobileCacheScope, isNativeApp } from '@/platform/runtime';
import { fetchIndependentGlobalOverview, readIndependentGlobalSnapshot, independentBoardFromOverview } from './independentGlobalMarket';
import { fetchIndependentGlobalQuotes, fetchIndependentGlobalChart, searchIndependentGlobalSymbols } from './independentGlobalStock';

export type GlobalMarketId = 'cn' | 'hk' | 'us' | 'jp' | 'kr' | 'eu';
export type OuterMarketId = Exclude<GlobalMarketId, 'cn'>;
export type GlobalSortBy = 'market_cap' | 'change' | 'change_asc' | 'amount';

export interface GlobalMarketMeta {
  id: GlobalMarketId;
  label: string;
  badge: string;
  currency: string;
  pulseCode: string;
}

export const GLOBAL_MARKET_LIST: GlobalMarketMeta[] = [
  { id: 'cn', label: '大A', badge: 'CN', currency: 'CNY', pulseCode: 'SH' },
  { id: 'hk', label: '港股', badge: 'HK', currency: 'HKD', pulseCode: 'HSI' },
  { id: 'us', label: '美股', badge: 'US', currency: 'USD', pulseCode: 'NDX' },
  { id: 'jp', label: '日股', badge: 'JP', currency: 'JPY', pulseCode: 'N225' },
  { id: 'kr', label: '韩股', badge: 'KR', currency: 'KRW', pulseCode: 'KS11' },
  { id: 'eu', label: '欧股', badge: 'EU', currency: 'EUR', pulseCode: 'GDAXI' },
];

export const ACTIVE_GLOBAL_MARKET_KEY = 'ui.activeGlobalMarket';

export function getActiveGlobalMarket(): GlobalMarketId {
  try {
    const raw = localStorage.getItem(ACTIVE_GLOBAL_MARKET_KEY);
    if (raw && GLOBAL_MARKET_LIST.some((m) => m.id === raw)) {
      return raw as GlobalMarketId;
    }
  } catch {
    // ignore storage failures
  }
  return 'cn';
}

export function saveActiveGlobalMarket(market: GlobalMarketId): void {
  try {
    localStorage.setItem(ACTIVE_GLOBAL_MARKET_KEY, market);
  } catch {
    // ignore storage failures
  }
}

export interface GlobalSessionInfo {
  state: 'TRADING' | 'CLOSED' | '24H' | 'DAILY';
  label: string;
  exchange_tz: string;
}

export interface GlobalStockRow {
  symbol: string;
  raw_code: string;
  tv_symbol?: string;
  market: OuterMarketId;
  name: string;
  en_name: string;
  exchange?: string;
  country?: string;
  currency: string;
  value_currency?: string;
  volume_unit?: 'lot' | 'share';
  prev_close?: number | null;
  currency_note?: string;
  price: number | null;
  change_pct: number | null;
  volume?: number | null;
  market_cap?: number | null;
  market_cap_base?: number;
  amount_base?: number;
  amount?: number | null;
  pe_ttm?: number | null;
  sector_key: string;
  sector: string;
  industry: string;
  source?: string;
}

export interface GlobalSectorRow {
  board_code: string;
  name: string;
  change_pct: number;
  change_method: 'cap_weighted' | 'equal_weighted';
  total_market_cap: number;
  total_amount: number;
  rise_count: number;
  fall_count: number;
  flat_count: number;
  constituent_count: number;
  leading_stock_symbol: string;
  leading_stock_name: string;
  leading_stock_pct: number;
}

export interface GlobalMarketOverviewResponse {
  mobile_source?: 'tradingview_mobile';
  market: OuterMarketId;
  market_label: string;
  currency: string;
  status: 'OK' | 'UNAVAILABLE';
  as_of_bj: string;
  session: GlobalSessionInfo;
  summary: {
    total_count: number;
    rise_count: number;
    fall_count: number;
    flat_count: number;
    total_amount: number;
    total_market_cap: number;
    index_anchors: Array<{
      code: string;
      name: string;
      short_name: string;
      price: number | null;
      change_pct: number | null;
      status: string;
    }>;
  };
  sectors: GlobalSectorRow[];
  sub_industries: GlobalSectorRow[];
  stocks: GlobalStockRow[];
  stale: boolean;
  warnings: string[];
  research_only: boolean;
  execution_allowed: boolean;
}

export interface GlobalBoardConstituentsResponse {
  market: OuterMarketId;
  sector_key: string;
  sector_name: string;
  as_of_bj: string;
  session: GlobalSessionInfo;
  items: GlobalStockRow[];
  total_count: number;
  stale: boolean;
  warnings: string[];
  research_only: boolean;
  execution_allowed: boolean;
}

export interface GlobalQuotesResponse {
  items: GlobalStockRow[];
  count: number;
  warnings: string[];
  research_only: boolean;
  execution_allowed: boolean;
}

export interface GlobalTimelinePoint {
  time: string;
  price: number;
  avgPrice: number;
  volume: number;
}

export interface GlobalChartBar {
  date: string;
  time: string;
  open: number;
  close: number;
  high: number;
  low: number;
  volume: number;
  ma?: { ma5: number | null; ma10: number | null; ma20: number | null };
}

export interface GlobalChartResponse {
  symbol: string;
  market: OuterMarketId;
  currency: string;
  exchange_tz?: string;
  date?: string;
  prevClose?: number | null;
  period?: string;
  data?: GlobalTimelinePoint[];
  bars?: GlobalChartBar[];
  status?: string;
  source?: string;
  stale: boolean;
  warnings: string[];
  research_only: boolean;
  execution_allowed: boolean;
}

export interface GlobalSearchResponse {
  items: Array<
    Partial<GlobalStockRow> & {
      symbol: string;
      raw_code: string;
      market: OuterMarketId;
      name: string;
      en_name: string;
      currency: string;
      sector?: string;
    }
  >;
  count: number;
  research_only: boolean;
  execution_allowed: boolean;
}

export function fetchGlobalMarketOverview(
  market: OuterMarketId,
  sortBy: GlobalSortBy = 'market_cap',
  limit = 160,
  signal?: AbortSignal,
  force = false
): Promise<GlobalMarketOverviewResponse> {
  const params = new URLSearchParams({
    market,
    sort_by: sortBy,
    limit: String(limit),
  });
  if (isNativeApp()) {
    if (signal?.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
    const cacheScope = getMobileCacheScope();
    const authGuard = captureApiAuthorizationGuard();
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const local = readIndependentGlobalSnapshot(market, sortBy, limit);
      if (local) return Promise.resolve(local);
    }
    return fetchIndependentGlobalOverview(market, sortBy, limit, signal, force).catch(async error => {
      if (signal?.aborted) throw error;
      try {
        let usedBackendCache = false;
        const backend = await apiRequestJson<GlobalMarketOverviewResponse>(
          `/api/market/global/overview?${params.toString()}`, { signal, timeoutMs: 8000, onCacheFallback: () => { usedBackendCache = true; } }
        );
        if (backend.market === market && backend.status === 'OK' && backend.stocks.length > 0) {
          if (usedBackendCache || backend.stale) {
            const local = readIndependentGlobalSnapshot(market, sortBy, limit);
            if (local) return local;
            return {...backend, stale:true, session:{...backend.session,label:'电脑历史快照'}, warnings:[...backend.warnings,'电脑历史快照 · 非实时；保留原始行情时间。']};
          }
          return backend;
        }
      } catch (backendError) {
        if (signal?.aborted) throw backendError;
      }
      if (signal?.aborted) throw error;
      const cached = readIndependentGlobalSnapshot(market, sortBy, limit);
      if (cached) return cached;
      // The existing desktop sync bundle explicitly stores market_cap/160.
      // Prefer the exact request above; only display a narrower historic sample
      // when the larger request fails. Do not re-key it or claim live coverage.
      if (sortBy === 'market_cap' && limit > 160) {
        authGuard.assertCurrent();
        signal?.throwIfAborted();
        const bundledPath = '/api/market/global/overview?' + new URLSearchParams({ market, sort_by: 'market_cap', limit: '160' });
        const bundled = await readOfflineSnapshotAsync<GlobalMarketOverviewResponse>(bundledPath, cacheScope);
        authGuard.assertCurrent();
        signal?.throwIfAborted();
        const data = bundled?.payload;
        if (data && data.market === market && data.status === 'OK' && !data.mobile_source &&
            data.research_only === true && data.execution_allowed === false &&
            typeof data.as_of_bj === 'string' && data.as_of_bj.length > 0 &&
            Array.isArray(data.stocks) && data.stocks.length > 0 &&
            Array.isArray(data.warnings) && data.session) {
          return { ...data, stale: true, session: { ...data.session, label: '电脑历史快照' },
            warnings: [...data.warnings, '电脑已同步的最多 160 条历史行情 · 非实时；保留原始行情时间，非完整在线范围。'] };
        }
      }
      throw error;
    });
  }
  return apiRequestJson<GlobalMarketOverviewResponse>(
    `/api/market/global/overview?${params.toString()}`,
    { signal }
  );
}

export function fetchGlobalBoardConstituents(
  market: OuterMarketId,
  sectorKey: string,
  sortBy: GlobalSortBy = 'market_cap',
  limit = 120,
  signal?: AbortSignal
): Promise<GlobalBoardConstituentsResponse> {
  const params = new URLSearchParams({ sort_by: sortBy, limit: String(limit) });
  if (isNativeApp()) {
    return fetchGlobalMarketOverview(market, sortBy, 500, signal).then(overview => {
      if (!overview.mobile_source) {
        return apiRequestJson<GlobalBoardConstituentsResponse>(
          `/api/market/global/boards/${encodeURIComponent(market)}/${encodeURIComponent(sectorKey)}/constituents?${params.toString()}`, { signal }
        );
      }
      return independentBoardFromOverview(overview, sectorKey, limit);
    });
  }
  return apiRequestJson<GlobalBoardConstituentsResponse>(
    `/api/market/global/boards/${encodeURIComponent(market)}/${encodeURIComponent(sectorKey)}/constituents?${params.toString()}`,
    { signal }
  );
}

export function fetchGlobalQuotes(
  symbols: string[],
  signal?: AbortSignal
): Promise<GlobalQuotesResponse> {
  const params = new URLSearchParams({ symbols: symbols.join(',') });
  if (isNativeApp()) {
    return fetchIndependentGlobalQuotes(symbols, signal).catch(error => {
      if (signal?.aborted) throw error;
      return apiRequestJson<GlobalQuotesResponse>(
        `/api/market/global/quotes?${params.toString()}`, {signal, timeoutMs:8000, fallbackToCache:false}
      );
    });
  }
  return apiRequestJson<GlobalQuotesResponse>(
    `/api/market/global/quotes?${params.toString()}`,
    { signal }
  );
}

export function fetchGlobalChart(
  symbol: string,
  period: 'timeline' | 'daily' | 'weekly' | '5' | '15' | '30' | '60',
  signal?: AbortSignal
): Promise<GlobalChartResponse> {
  const params = new URLSearchParams({ symbol, period });
  if (isNativeApp()) {
    return fetchIndependentGlobalChart(symbol, period, signal).catch(async error => {
      if (signal?.aborted) throw error;
      let fromCache = false;
      const result = await apiRequestJson<GlobalChartResponse>(
        `/api/market/global/chart?${params.toString()}`, {signal, timeoutMs:8000, onCacheFallback:()=>{fromCache=true;}}
      );
      if (!(period==='timeline'?result.data?.length:result.bars?.length)) throw error;
      return fromCache ? {...result,stale:true,warnings:[...result.warnings,'电脑历史图表快照 · 非实时']} : result;
    });
  }
  return apiRequestJson<GlobalChartResponse>(
    `/api/market/global/chart?${params.toString()}`,
    { signal }
  );
}

export function searchGlobalSymbols(
  query: string,
  limit = 12,
  signal?: AbortSignal
): Promise<GlobalSearchResponse> {
  const params = new URLSearchParams({ q: query, limit: String(limit) });
  if (isNativeApp()) {
    return searchIndependentGlobalSymbols(query, limit, signal).then(async result=>{
      if(result.items.length || !query.trim() || signal?.aborted)return result;
      try{
        return await apiRequestJson<GlobalSearchResponse>(
          `/api/market/global/search?${params.toString()}`, {signal,timeoutMs:8000,fallbackToCache:false}
        );
      }catch(error){if(signal?.aborted)throw error;return result;}
    },error=>{
      if(signal?.aborted)throw error;
      return apiRequestJson<GlobalSearchResponse>(
        `/api/market/global/search?${params.toString()}`, {signal,timeoutMs:8000,fallbackToCache:false}
      );
    });
  }
  return apiRequestJson<GlobalSearchResponse>(
    `/api/market/global/search?${params.toString()}`,
    { signal }
  );
}
