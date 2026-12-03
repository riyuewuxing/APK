/**
 * 全球多市场只读 API 与偏好持久化服务
 * 对接后端 5 个 /api/market/global/* 接口，自动走 apiRequestJson 支持桌面同源与手机 Bearer 鉴权。
 */

import { apiRequestJson, captureApiAuthorizationGuard } from './apiClient';
import { readOfflineSnapshotAsync } from './offlineCache';
import { getMobileCacheScope, hasConfiguredRemoteBackend, isNativeApp } from '@/platform/runtime';
import { fetchIndependentGlobalOverview, readIndependentGlobalSnapshot, independentBoardFromOverview } from './independentGlobalMarket';
import { fetchIndependentGlobalQuotes, fetchIndependentGlobalChart, parseIndependentSymbol, searchIndependentGlobalSymbols } from './independentGlobalStock';
import { GLOBAL_ZH_NAMES } from './globalZhNames';
import { loadSwr } from './swrStore';
import { sdk } from './sdk';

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
  currency_note?: string;
  amount_note?: string;
  price: number | null;
  prev_close?: number | null;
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
  mobile_source?: string;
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
      const cached = readIndependentGlobalSnapshot(market, sortBy, limit);
      if (cached) return { ...cached, warnings: [...cached.warnings, '实时行情源暂不可达：请检查手机网络或系统代理，联网后手动刷新。'] };
      // Only read already-synced local offline cache when no live/public snapshot exists;
      // never call desktop /api/market/global/* over the network from ordinary market routes.
      if (sortBy === 'market_cap' && limit > 160 && hasConfiguredRemoteBackend()) {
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
          return { ...data, stale: true, session: { ...data.session, label: '本地历史快照' },
            warnings: [...data.warnings, '已同步的历史行情快照（最多160条） · 非实时；保留原始行情时间。实时行情请检查手机网络或系统代理后刷新。'] };
        }
      }
      throw error;
    });
  }
  void signal;
  return loadSwr(
    `global-overview:${market}:${sortBy}:${limit}`,
    () =>
      apiRequestJson<GlobalMarketOverviewResponse>(
        `/api/market/global/overview?${params.toString()}`
      ),
    { freshTtlMs: 30_000, staleTtlMs: 10 * 60 * 1000, force }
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
      return independentBoardFromOverview(overview, sectorKey, limit);
    });
  }
  return apiRequestJson<GlobalBoardConstituentsResponse>(
    `/api/market/global/boards/${encodeURIComponent(market)}/${encodeURIComponent(sectorKey)}/constituents?${params.toString()}`,
    { signal }
  );
}

function mapHkQuoteToGlobalRow(q: Awaited<ReturnType<typeof sdk.quotes.hk>>[number]): GlobalStockRow {
  const digits = String(q.code ?? '').replace(/^hk/i, '').padStart(5, '0');
  const symbol = `hk${digits}`;
  const marketCap = q.totalMarketCap !== null && Number.isFinite(q.totalMarketCap) ? q.totalMarketCap * 1e8 : null;
  const zhName = GLOBAL_ZH_NAMES[symbol] || q.name || symbol;
  return {
    symbol,
    raw_code: digits,
    market: 'hk',
    name: zhName,
    en_name: q.name || symbol,
    exchange: 'HKEX',
    currency: q.currency || 'HKD',
    value_currency: q.currency || 'HKD',
    volume_unit: 'share',
    price: Number.isFinite(q.price) && q.price > 0 ? q.price : null,
    prev_close: Number.isFinite(q.prevClose) && q.prevClose > 0 ? q.prevClose : null,
    change_pct: Number.isFinite(q.changePercent) ? q.changePercent : null,
    volume: Number.isFinite(q.volume) ? q.volume : null,
    market_cap: marketCap,
    amount: Number.isFinite(q.amount) && q.amount > 0 ? q.amount : null,
    pe_ttm: null,
    sector_key: 'other',
    sector: '港股',
    industry: '港股',
    source: 'stock_sdk_hk',
  };
}

function mapUsQuoteToGlobalRow(q: Awaited<ReturnType<typeof sdk.quotes.us>>[number]): GlobalStockRow {
  const raw = String(q.code ?? '').replace(/^us/i, '').toUpperCase();
  const symbol = `us${raw}`;
  const marketCap = q.totalMarketCap !== null && Number.isFinite(q.totalMarketCap) ? q.totalMarketCap * 1e8 : null;
  const zhName = GLOBAL_ZH_NAMES[symbol] || q.name || symbol;
  return {
    symbol,
    raw_code: raw,
    market: 'us',
    name: zhName,
    en_name: q.name || symbol,
    currency: 'USD',
    value_currency: 'USD',
    volume_unit: 'share',
    price: Number.isFinite(q.price) && q.price > 0 ? q.price : null,
    prev_close: Number.isFinite(q.prevClose) && q.prevClose > 0 ? q.prevClose : null,
    change_pct: Number.isFinite(q.changePercent) ? q.changePercent : null,
    volume: Number.isFinite(q.volume) ? q.volume : null,
    market_cap: marketCap,
    amount: Number.isFinite(q.amount) && q.amount > 0 ? q.amount : null,
    pe_ttm: q.pe ?? null,
    sector_key: 'other',
    sector: '美股',
    industry: '美股',
    source: 'stock_sdk_us',
  };
}

function computeSimpleMa(values: number[], idx: number, period: number): number | null {
  if (idx + 1 < period) return null;
  let sum = 0;
  for (let i = idx + 1 - period; i <= idx; i += 1) sum += values[i];
  return Math.round((sum / period) * 1e6) / 1e6;
}

export async function fetchGlobalQuotes(
  symbols: string[],
  signal?: AbortSignal
): Promise<GlobalQuotesResponse> {
  const params = new URLSearchParams({ symbols: symbols.join(',') });
  if (isNativeApp()) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const unique = [...new Set(symbols.map((s) => s.trim()).filter(Boolean))];
    const bySymbol = new Map<string, GlobalStockRow>();
    const warnings: string[] = [];
    const requested = new Set(unique.map(sym => parseIndependentSymbol(sym)?.canonical ?? sym));
    let primaryError: unknown;
    try {
      const direct = await fetchIndependentGlobalQuotes(unique, signal);
      for (const item of direct.items) {
        if (requested.has(item.symbol)) bySymbol.set(item.symbol, item);
      }
      warnings.push(...direct.warnings);
    } catch (err) {
      if (signal?.aborted) throw err;
      primaryError = err;
    }
    signal?.throwIfAborted();

    // The device's own network (including its system VPN) is the primary route.
    // stock-sdk is a public-source fallback only for missing HK/US symbols.
    const hkSpecs: Array<{ canonical: string; raw: string }> = [];
    const usSpecs: Array<{ canonical: string; raw: string }> = [];
    for (const sym of unique) {
      const spec = parseIndependentSymbol(sym);
      if (!spec || bySymbol.has(spec.canonical)) continue;
      if (spec.market === 'hk') hkSpecs.push({ canonical: spec.canonical, raw: spec.canonical.slice(2) });
      else if (spec.market === 'us') usSpecs.push({ canonical: spec.canonical, raw: spec.raw });
    }
    const [hkRes, usRes] = await Promise.allSettled([
      hkSpecs.length ? sdk.quotes.hk(hkSpecs.map(s => s.raw)) : Promise.resolve([]),
      usSpecs.length ? sdk.quotes.us(usSpecs.map(s => s.raw)) : Promise.resolve([]),
    ]);
    signal?.throwIfAborted();
    if (hkRes.status === 'fulfilled') {
      const allowed = new Set(hkSpecs.map(spec => spec.canonical));
      for (const q of hkRes.value) {
        const row = mapHkQuoteToGlobalRow(q);
        if (allowed.has(row.symbol) && row.price !== null && !bySymbol.has(row.symbol)) bySymbol.set(row.symbol, row);
      }
    }
    if (usRes.status === 'fulfilled') {
      const allowed = new Set(usSpecs.map(spec => spec.canonical));
      for (const q of usRes.value) {
        const row = mapUsQuoteToGlobalRow(q);
        if (allowed.has(row.symbol) && row.price !== null && !bySymbol.has(row.symbol)) bySymbol.set(row.symbol, row);
      }
    }
    if (unique.length && !bySymbol.size && primaryError) throw primaryError;
    if (bySymbol.size < requested.size) warnings.push('部分标的行情不可用，请检查手机网络或系统代理后刷新。');
    const items = unique
      .map((sym) => parseIndependentSymbol(sym)?.canonical ?? sym)
      .flatMap((canon) => (bySymbol.has(canon) ? [bySymbol.get(canon)!] : []));
    return {
      items,
      count: items.length,
      warnings,
      research_only: true,
      execution_allowed: false,
    };
  }
  return apiRequestJson<GlobalQuotesResponse>(
    `/api/market/global/quotes?${params.toString()}`,
    { signal }
  );
}

export async function fetchGlobalChart(
  symbol: string,
  period: 'timeline' | 'daily' | 'weekly' | '5' | '15' | '30' | '60',
  signal?: AbortSignal
): Promise<GlobalChartResponse> {
  const params = new URLSearchParams({ symbol, period });
  if (isNativeApp()) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    let primaryError: unknown;
    try {
      return await fetchIndependentGlobalChart(symbol, period, signal);
    } catch (err) {
      if (signal?.aborted) throw err;
      primaryError = err;
    }
    signal?.throwIfAborted();
    const spec = parseIndependentSymbol(symbol);
    if (spec && (spec.market === 'hk' || spec.market === 'us')) {
      try {
        const sdkCode = spec.market === 'hk' ? spec.canonical.slice(2) : spec.raw;
        const currency = spec.market === 'hk' ? 'HKD' : 'USD';
        const tz = spec.market === 'hk' ? 'Asia/Hong_Kong' : 'America/New_York';
        if (period === 'timeline') {
          const rows = spec.market === 'hk'
            ? await sdk.kline.hkMinute(sdkCode, { period: '1' })
            : await sdk.kline.usMinute(sdkCode, { period: '1' });
          if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
          if (Array.isArray(rows) && rows.length > 0) {
            const latestDate = String(rows[rows.length - 1]?.time ?? '').slice(0, 10);
            const dayRows = latestDate ? rows.filter((r) => String(r.time ?? '').startsWith(latestDate)) : rows;
            const data: GlobalTimelinePoint[] = [];
            for (const r of dayRows) {
              const price = r.close ?? r.open;
              if (price === null || !Number.isFinite(price) || price <= 0) continue;
              const tStr = String(r.time ?? '');
              const rawAvg = 'avgPrice' in r ? r.avgPrice : null;
              data.push({
                time: tStr.length >= 16 ? tStr.slice(11, 16) : tStr,
                price,
                avgPrice: typeof rawAvg === 'number' && Number.isFinite(rawAvg) ? rawAvg : price,
                volume: r.volume ?? 0,
              });
            }
            if (data.length > 0) {
              return {
                symbol: spec.canonical,
                market: spec.market,
                currency,
                exchange_tz: tz,
                date: latestDate,
                period,
                data,
                source: `stock_sdk_${spec.market}_timeline`,
                stale: false,
                warnings: ['手机直连公开分时行情，可能存在短暂延迟。'],
                research_only: true,
                execution_allowed: false,
              };
            }
          }
        } else if (period === 'daily' || period === 'weekly') {
          const rows = spec.market === 'hk'
            ? await sdk.kline.hk(sdkCode, { period })
            : await sdk.kline.us(sdkCode, { period });
          if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
          if (Array.isArray(rows) && rows.length > 0) {
            const bars: GlobalChartBar[] = [];
            const closes: number[] = [];
            for (const r of rows) {
              if (
                r.open === null || r.high === null || r.low === null || r.close === null
                || !Number.isFinite(r.open) || !Number.isFinite(r.high) || !Number.isFinite(r.low) || !Number.isFinite(r.close)
                || r.close <= 0
              ) {
                continue;
              }
              closes.push(r.close);
              const idx = closes.length - 1;
              bars.push({
                date: r.date,
                time: r.date,
                open: r.open,
                close: r.close,
                high: r.high,
                low: r.low,
                volume: r.volume ?? 0,
                ma: {
                  ma5: computeSimpleMa(closes, idx, 5),
                  ma10: computeSimpleMa(closes, idx, 10),
                  ma20: computeSimpleMa(closes, idx, 20),
                },
              });
            }
            if (bars.length > 0) {
              return {
                symbol: spec.canonical,
                market: spec.market,
                currency,
                exchange_tz: tz,
                period,
                bars,
                source: `stock_sdk_${spec.market}_kline`,
                stale: false,
                warnings: ['手机直连公开历史 K 线数据。'],
                research_only: true,
                execution_allowed: false,
              };
            }
          }
        } else {
          const rows = spec.market === 'hk'
            ? await sdk.kline.hkMinute(sdkCode, { period })
            : await sdk.kline.usMinute(sdkCode, { period });
          if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
          if (Array.isArray(rows) && rows.length > 0) {
            const bars: GlobalChartBar[] = [];
            const closes: number[] = [];
            for (const r of rows) {
              if (
                r.open === null || r.high === null || r.low === null || r.close === null
                || !Number.isFinite(r.open) || !Number.isFinite(r.high) || !Number.isFinite(r.low) || !Number.isFinite(r.close)
                || r.close <= 0
              ) {
                continue;
              }
              closes.push(r.close);
              const idx = closes.length - 1;
              bars.push({
                date: r.time,
                time: r.time,
                open: r.open,
                close: r.close,
                high: r.high,
                low: r.low,
                volume: r.volume ?? 0,
                ma: {
                  ma5: computeSimpleMa(closes, idx, 5),
                  ma10: computeSimpleMa(closes, idx, 10),
                  ma20: computeSimpleMa(closes, idx, 20),
                },
              });
            }
            if (bars.length > 0) {
              return {
                symbol: spec.canonical,
                market: spec.market,
                currency,
                exchange_tz: tz,
                period,
                bars,
                source: `stock_sdk_${spec.market}_minute`,
                stale: false,
                warnings: ['手机直连公开分钟 K 线数据。'],
                research_only: true,
                execution_allowed: false,
              };
            }
          }
        }
      } catch (sdkErr) {
        if (signal?.aborted) throw sdkErr;
      }
    }

    throw primaryError;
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
    return searchIndependentGlobalSymbols(query, limit, signal);
  }
  return apiRequestJson<GlobalSearchResponse>(
    `/api/market/global/search?${params.toString()}`,
    { signal }
  );
}
