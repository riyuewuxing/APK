/**
 * Stock SDK 服务层
 * 封装 SDK 调用，提供缓存与错误处理
 *
 * 单位契约：经本层出口的金额字段统一为——市值:亿元、成交额/资金流:万元。
 * 东财板块接口原样透传 f20/f6（单位:元），在本层归一；腾讯 FullQuote.amount(万)、
 * totalMarketCap(亿)、fundFlow(万) 原生即符合契约，直接透传。页面不得再自行换算。
 */

import { StockSDK, addIndicators } from 'stock-sdk';
import { MemoryCache } from 'stock-sdk/cache';
import type {
  ConceptBoard,
  ConceptBoardConstituent,
  ConceptBoardKline,
  ConceptBoardSpot,
  DividendDetail,
  FundFlow,
  FundFlowRankItem,
  FullQuote,
  HistoryKline,
  IndustryBoard,
  IndustryBoardConstituent,
  IndustryBoardKline,
  IndustryBoardSpot,
  MarketFundFlow,
  SearchResult as SDKSearchResult,
  SectorFundFlowItem,
  StockFundFlowDaily,
} from 'stock-sdk';
import { detectAssetMarket, normalizeStockCode } from '@/utils/format';
import { apiRequestJson } from './apiClient';
import { isNativeApp } from '@/platform/runtime';
import { isMobileDirectMarketRead, loadMobileMarketRows } from './mobileMarketRouting';
import { fetchSinaBoardList, fetchSinaBoardConstituents, isSinaBoardCode } from './sinaBoardMarket';
import { mobileCompatFetch, nativeFetchJson, nativeFetchText } from './mobileNativeHttp';
import { fetchMobileMarketBreadth } from './mobileMarketBreadth';

export type SearchEntityType = 'stock' | 'industry' | 'concept' | 'unsupported';

export interface AppSearchResult extends SDKSearchResult {
  entityType: SearchEntityType;
  isSupported: boolean;
  route: string | null;
  typeLabel: string;
}

const SEARCH_CATEGORY_LABELS: Record<string, string> = {
  stock: '股票',
  index: '指数',
  fund: '基金',
  bond: '债券',
  futures: '期货',
  option: '期权',
  other: '其他',
};

export function getSearchTypeLabel(item: Pick<SDKSearchResult, 'type' | 'category'>): string {
  return SEARCH_CATEGORY_LABELS[item.category ?? ''] ?? item.type;
}

export function normalizeBoardCode(code: string): string {
  let cur = String(code ?? '').trim();
  for (let i = 0; i < 2; i += 1) {
    try {
      const next = decodeURIComponent(cur);
      if (next === cur) break;
      cur = next;
    } catch {
      break;
    }
  }
  return cur;
}

export function buildBoardRoute(type: 'industry' | 'concept', code: string): string {
  return `/boards/${type}/${encodeURIComponent(normalizeBoardCode(code))}`;
}

/**
 * 统一的搜索实体路由解析：搜索结果与历史记录共用，避免两处映射漂移。
 * '行业板块'/'概念板块' 分支仅为兼容旧版本存下的搜索历史（SDK v2 搜索不再返回板块实体）。
 */
export function resolveSearchRoute(item: {
  code: string;
  market?: string;
  type?: string;
}): { entityType: SearchEntityType; route: string | null } {
  if (item.type === '行业板块') {
    return { entityType: 'industry', route: buildBoardRoute('industry', item.code) };
  }
  if (item.type === '概念板块') {
    return { entityType: 'concept', route: buildBoardRoute('concept', item.code) };
  }

  const normalizedCode = normalizeStockCode(item.code);
  if (detectAssetMarket(normalizedCode) !== 'cn') {
    return { entityType: 'stock', route: `/s/${normalizedCode}` };
  }
  if (
    item.market &&
    ['sh', 'sz', 'bj'].includes(item.market.toLowerCase()) &&
    /^(sh|sz|bj)\d{6}$/i.test(normalizedCode)
  ) {
    return { entityType: 'stock', route: `/s/${normalizedCode}` };
  }

  return { entityType: 'unsupported', route: null };
}

// SDK 单例
export const sdk = new StockSDK({
  timeout: 30000,
  fetchImpl: mobileCompatFetch,
  retry: {
    maxRetries: 3,
    baseDelay: 1000,
    maxDelay: 10000,
    backoffMultiplier: 2,
  },
  rateLimit: {
    requestsPerSecond: 4,
    maxBurst: 8,
  },
  circuitBreaker: {
    failureThreshold: 8,
    resetTimeout: 30000,
    halfOpenRequests: 1,
  },
});

// 内存缓存
const cache = new MemoryCache<unknown>({ maxSize: 300 });

export function clearSdkCache(): void {
  cache.clear();
}

// 默认 TTL 配置（毫秒）
// 优化：增加缓存时间以减少 API 请求频率
const DEFAULT_TTL = {
  boardList: 60000, // 板块列表 60s（从 30s 增加）
  constituents: 180000, // 成分股 3min（从 2min 增加）
  historyKline: 600000, // 历史 K 线 10min
  indicatorKline: 600000, // 指标 K 线 10min
  quotes: 2500, // 实时行情 2.5s（支持 3s 实时盯盘）
  fundFlow: 30000, // 资金流 30s（从 10s 增加）
  timeline: 2500, // 分时 2.5s（支持 5s 实时刷新）
  dividends: 21600000, // 分红数据 6h
  capitalHistory: 30000, // 资金流历史 30s
  northbound: 30000, // 北向资金 30s
  stockChanges: 15000, // 异动池 15s
  boardChanges: 30000, // 板块异动 30s
  dragonTiger: 3600000, // 龙虎榜 1h
  blockTrade: 3600000, // 大宗交易 1h
  margin: 21600000, // 融资融券 6h
  marketSnapshot: 60000, // 全市场快照 60s（约 10+ 请求/次，Dashboard/Scanner/analysis 共享）
};

function normalizeSearchResult(item: SDKSearchResult): AppSearchResult {
  const typeLabel = getSearchTypeLabel(item);
  // 详情页只接入了 A 股股票/指数；基金、债券等 category 一律标记不支持
  const categorySupported =
    item.category === undefined || ['stock', 'index'].includes(item.category);
  const { entityType, route } = categorySupported
    ? resolveSearchRoute(item)
    : { entityType: 'unsupported' as const, route: null };

  if (entityType === 'stock' && route) {
    return {
      ...item,
      code: normalizeStockCode(item.code),
      entityType,
      isSupported: true,
      route,
      typeLabel,
    };
  }

  return {
    ...item,
    entityType: 'unsupported',
    isSupported: false,
    route: null,
    typeLabel,
  };
}

/**
 * 生成缓存键
 */
function getCacheKey(method: string, ...args: unknown[]): string {
  return `${method}:${JSON.stringify(args)}`;
}

/**
 * 带缓存的 SDK 调用包装器
 */
function withCache<T>(
  key: string,
  ttl: number,
  fetcher: () => Promise<T>
): Promise<T> {
  return cache.getOrFetch(key, fetcher, ttl) as Promise<T>;
}

// ========== 实时行情 API ==========

/**
 * 获取完整行情（A股/指数）
 */
export async function getFullQuotes(codes: string[], useCache = true) {
  const key = getCacheKey('getFullQuotes', codes);
  const fetchQuotes = async (): Promise<FullQuote[]> => {
    if (!codes.length) return [];
    const query = new URLSearchParams({ codes: codes.join(',') });
    const workstation = async () => {
      const payload = await fetchBackendMarketJson<{ items: FullQuote[] }>(
        `/api/market/stocks/quotes?${query.toString()}`
      );
      return payload.items;
    };
    return isNativeApp()
      ? loadMobileMarketRows(() => sdk.quotes.cn(codes), workstation, '', { disableWorkstationFallback: true })
      : workstation();
  };
  return useCache ? withCache(key, DEFAULT_TTL.quotes, fetchQuotes) : fetchQuotes();
}

/**
 * 批量获取行情（按 batchSize 分批、concurrency 并发，单批失败不丢失其余批次）
 */
export async function getAllQuotesByCodes(
  codes: string[],
  options?: {
    batchSize?: number;
    concurrency?: number;
    onProgress?: (completed: number, total: number) => void;
  }
) {
  const uniqueCodes = Array.from(new Set(codes.map((c) => c.trim()).filter(Boolean)));
  if (uniqueCodes.length === 0) {
    options?.onProgress?.(0, 0);
    return [];
  }
  const batchSize = Math.max(1, Math.min(options?.batchSize ?? 60, 200));
  const concurrency = Math.max(1, Math.min(options?.concurrency ?? 4, 8));
  const chunks: string[][] = [];
  for (let i = 0; i < uniqueCodes.length; i += batchSize) {
    chunks.push(uniqueCodes.slice(i, i + batchSize));
  }

  const collected: FullQuote[] = [];
  let completedCodes = 0;
  let failedChunks = 0;
  let lastError: unknown = null;

  for (let i = 0; i < chunks.length; i += concurrency) {
    const wave = chunks.slice(i, i + concurrency);
    const settled = await Promise.allSettled(
      wave.map((chunk) => getFullQuotes(chunk, false))
    );
    settled.forEach((res, idx) => {
      const chunkLen = wave[idx]?.length ?? 0;
      completedCodes += chunkLen;
      if (res.status === 'fulfilled') {
        collected.push(...res.value);
      } else {
        failedChunks += 1;
        lastError = res.reason;
      }
      options?.onProgress?.(Math.min(completedCodes, uniqueCodes.length), uniqueCodes.length);
    });
  }

  if (collected.length === 0 && failedChunks > 0) {
    throw lastError instanceof Error ? lastError : new Error('批量获取行情失败');
  }
  return collected;
}

/**
 * 获取全部 A 股行情（60s 快照缓存；缓存命中时 onProgress 不会触发）
 */
export async function getAllAShareQuotes(options?: {
  batchSize?: number;
  concurrency?: number;
  onProgress?: (completed: number, total: number) => void;
  mode?: 'full' | 'dashboard_summary';
  signal?: AbortSignal;
}) {
  const key = getCacheKey('getAllAShareQuotes', options?.batchSize, options?.concurrency, options?.mode ?? 'full');
  const load = async () => {
    if (options?.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    if (isNativeApp()) {
      if (options?.mode === 'dashboard_summary') {
        const breadth = await fetchMobileMarketBreadth({ signal: options.signal });
        const dedup = new Map<string, FullQuote>();
        const allGroups = [
          breadth.rankings.rise,
          breadth.rankings.fall,
          breadth.rankings.amount,
          breadth.rankings.turnover,
        ];
        for (const list of allGroups) {
          for (const row of list) {
            if (dedup.has(row.code)) continue;
            dedup.set(row.code, {
              marketId: row.code.slice(0, 2),
              name: row.name,
              code: row.code,
              price: row.price ?? 0,
              prevClose: row.price !== null && row.change !== null ? row.price - row.change : 0,
              open: row.price ?? 0,
              volume: 0,
              outerVolume: 0,
              innerVolume: 0,
              bid: [],
              ask: [],
              time: breadth.asOfBj,
              timestamp: breadth.retrievedAt,
              tz: 'Asia/Shanghai',
              change: row.change ?? 0,
              changePercent: row.changePercent,
              high: row.price ?? 0,
              low: row.price ?? 0,
              volume2: 0,
              amount: row.amount ?? 0,
              turnoverRate: row.turnoverRate,
              pe: null,
              amplitude: null,
              circulatingMarketCap: null,
              totalMarketCap: null,
              pb: null,
              limitUp: null,
              limitDown: null,
              volumeRatio: null,
              avgPrice: null,
              peStatic: null,
              peDynamic: null,
              high52w: null,
              low52w: null,
              circulatingShares: null,
              totalShares: null,
              market: 'CN',
              assetType: 'stock',
              source: 'eastmoney',
            });
          }
        }
        const items = Array.from(dedup.values());
        options?.onProgress?.(items.length, items.length);
        return items;
      }

      const batchSize = Math.max(1, Math.min(options?.batchSize ?? 300, 300));
      const concurrency = Math.max(1, Math.min(options?.concurrency ?? 3, 6));
      const codes = await sdk.codes.cn();
      if (options?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const chunks: string[][] = [];
      for (let i = 0; i < codes.length; i += batchSize) {
        chunks.push(codes.slice(i, i + batchSize));
      }
      const collected: FullQuote[] = [];
      let completed = 0;
      for (let i = 0; i < chunks.length; i += concurrency) {
        if (options?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        const wave = chunks.slice(i, i + concurrency);
        const settled = await Promise.allSettled(wave.map((chunk) => sdk.quotes.cn(chunk)));
        settled.forEach((res, idx) => {
          completed += wave[idx]?.length ?? 0;
          if (res.status === 'fulfilled') collected.push(...res.value);
        });
        options?.onProgress?.(Math.min(completed, codes.length), codes.length);
      }
      if (options?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      if (collected.length > 0) return collected;
      throw new Error('手机直连全市场行情暂不可用');
    }

    const query = new URLSearchParams({
      batch_size: String(options?.batchSize ?? 80),
      concurrency: String(options?.concurrency ?? 6),
    });
    const payload = await fetchBackendMarketJson<{
      items: FullQuote[];
      complete?: boolean;
    }>(`/api/market/stocks/all-quotes?${query.toString()}`, 60_000);
    if (!payload.complete || !Array.isArray(payload.items)) {
      throw new Error('A 股全市场行情快照不完整');
    }
    options?.onProgress?.(payload.items.length, payload.items.length);
    return payload.items;
  };
  if (options?.onProgress || options?.signal) {
    return load();
  }
  return withCache(key, DEFAULT_TTL.marketSnapshot, load);
}

// ========== K 线数据 API ==========

async function fetchStockKlineFromBackend(
  symbol: string,
  options?: {
    period?: 'daily' | 'weekly' | 'monthly';
    adjust?: '' | 'qfq' | 'hfq';
    startDate?: string;
    endDate?: string;
  }
): Promise<HistoryKline[] | null> {
  const qs = new URLSearchParams();
  if (options?.period) qs.set('period', options.period);
  if (options?.adjust !== undefined) qs.set('adjust', options.adjust);
  if (options?.startDate) qs.set('startDate', options.startDate);
  if (options?.endDate) qs.set('endDate', options.endDate);
  const query = qs.toString();
  const path = `/api/market/stocks/${encodeURIComponent(symbol)}/kline${query ? `?${query}` : ''}`;
  const { data } = await fetchBackendMarketRaw<{ items?: HistoryKline[] }>(path);
  if (!Array.isArray(data?.items)) {
    throw new Error(`行情代理响应缺少 items：${path}`);
  }
  return data.items;
}

/**
 * 获取历史 K 线
 */
export async function getHistoryKline(
  symbol: string,
  options?: {
    period?: 'daily' | 'weekly' | 'monthly';
    adjust?: '' | 'qfq' | 'hfq';
    startDate?: string;
    endDate?: string;
  }
) {
  const key = getCacheKey('getHistoryKline', symbol, options);
  return withCache(key, DEFAULT_TTL.historyKline, async () => {
    const workstation = async () => (await fetchStockKlineFromBackend(symbol, options)) ?? [];
    return isNativeApp()
      ? loadMobileMarketRows(() => sdk.kline.cn(normalizeStockCode(symbol), options), workstation, '', { disableWorkstationFallback: true })
      : workstation();
  });
}

/**
 * 获取带指标的 K 线
 */
export async function getKlineWithIndicators(
  symbol: string,
  options?: Parameters<typeof sdk.kline.withIndicators>[1]
) {
  const key = getCacheKey('getKlineWithIndicators', symbol, options);
  return withCache(key, DEFAULT_TTL.indicatorKline, async () => {
    const workstation = async () => addIndicators((await fetchStockKlineFromBackend(symbol, options)) ?? [], options?.indicators);
    return isNativeApp()
      ? loadMobileMarketRows(() => sdk.kline.withIndicators(normalizeStockCode(symbol), options), workstation, '', { disableWorkstationFallback: true })
      : workstation();
  });
}

/**
 * 获取分钟 K 线
 */
export async function getMinuteKline(
  symbol: string,
  options?: {
    period?: '1' | '5' | '15' | '30' | '60';
    adjust?: '' | 'qfq' | 'hfq';
    startDate?: string;
    endDate?: string;
  }
) {
  const query = new URLSearchParams();
  if (options?.period) query.set('period', options.period);
  if (options?.adjust) query.set('adjust', options.adjust);
  if (options?.startDate) query.set('startDate', options.startDate);
  if (options?.endDate) query.set('endDate', options.endDate);
  const path = `/api/market/stocks/${encodeURIComponent(symbol)}/minute-kline${query.size ? `?${query.toString()}` : ''}`;
  const workstation = () => fetchBackendMarketItems<Awaited<ReturnType<typeof sdk.kline.cnMinute>>[number][]>(path);
  return isNativeApp()
    ? loadMobileMarketRows(() => sdk.kline.cnMinute(normalizeStockCode(symbol), options), workstation, '', { disableWorkstationFallback: true })
    : workstation();
}

/**
 * 获取当日分时（默认穿透缓存拉取最新分钟点；可选启用 2.5s 短缓存）
 */
export async function getTodayTimeline(code: string, useCache = false) {
  const path = `/api/market/stocks/${encodeURIComponent(code)}/timeline`;
  const workstation = () => fetchBackendMarketJson<Awaited<ReturnType<typeof sdk.quotes.timeline>>>(path);
  const fetchTimeline = async () => {
    if (isNativeApp()) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) throw Error('设备未联网');
      const direct = await sdk.quotes.timeline(normalizeStockCode(code));
      if (Array.isArray(direct?.data) && direct.data.length > 0) return direct;
      throw Error('分时行情暂不可用');
    }
    return workstation();
  };
  if (useCache) {
    const key = getCacheKey('getTodayTimeline', code);
    return withCache(key, DEFAULT_TTL.timeline, fetchTimeline);
  }
  return fetchTimeline();
}

// ========== 板块 API ==========

// 后端零Key市场数据代理优先读取；若本地后端已在线则不再向不可达的东财 push2 域名发起浏览器回退请求
async function fetchBackendMarketRaw<T>(url: string, timeoutMs = 20_000): Promise<{ data: T }> {
  try {
    const data = await apiRequestJson<T>(url, { fallbackToCache: false, timeoutMs });
    return { data };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`本地行情代理请求失败（${url}）：${message}`, { cause: err });
  }
}

async function fetchBackendMarketJson<T>(url: string, timeoutMs?: number): Promise<T> {
  const { data } = await fetchBackendMarketRaw<T>(url, timeoutMs);
  return data;
}

async function fetchBackendMarketItems<T>(
  url: string,
  fallback?: () => Promise<T>,
  options?: { allowEmpty?: boolean }
): Promise<T> {
  const workstation = async (): Promise<T> => {
    const { data } = await fetchBackendMarketRaw<{ items?: T }>(url);
    if (Array.isArray(data?.items)) return data.items;
    throw new Error(`本地行情代理响应缺少 items：${url}`);
  };
  if (isNativeApp() && fallback && isMobileDirectMarketRead(url)) {
    return loadMobileMarketRows(fallback, workstation, url, { ...options, disableWorkstationFallback: true });
  }
  return workstation();
}

export interface BoardKlineWithMetaResult {
  items: (IndustryBoardKline | ConceptBoardKline)[];
  klineSource: string | null;
  klineSourceLabel: string | null;
  sampledConstituents: number | null;
  klinePriceLabel: string | null;
  klineWeighting: string | null;
}

export interface BoardSummaryMeta {
  rank?: number;
  name?: string;
  code?: string;
  price?: number | null;
  priceScale?: 'index' | 'avg_price' | string | null;
  priceLabel?: string | null;
  change?: number | null;
  changePercent?: number | null;
  totalMarketCap?: number | null;
  turnoverRate?: number | null;
  riseCount?: number | null;
  fallCount?: number | null;
  leadingStock?: string | null;
  leadingStockCode?: string | null;
  leadingStockChangePercent?: number | null;
  amount?: number | null;
  netInflowYi?: number | null;
  constituentCount?: number | null;
  loadedConstituentCount?: number | null;
  source?: string;
  derivedFields?: Record<string, string>;
}

export interface BoardSummaryResult {
  meta: BoardSummaryMeta | null;
  spot: (IndustryBoardSpot | ConceptBoardSpot)[];
}

export interface BoardPeriodFlowItem {
  period: string;
  label: string;
  netInflowYi: number | null;
  inflowYi: number | null;
  outflowYi: number | null;
  changePercent: number | null;
}

export interface BoardFundFlowDailyItem {
  date: string;
  mainNetInflow: number;
  mainNetInflowPercent: number | null;
  superLargeNetInflow: number | null;
  largeNetInflow?: number | null;
  mediumNetInflow?: number | null;
  smallNetInflow: number | null;
}

export interface BoardFundFlowResult {
  periods: BoardPeriodFlowItem[];
  dailyHistory: BoardFundFlowDailyItem[];
  flowSource: string;
  flowSourceLabel: string;
  sampledConstituents: number;
}

// 东财板块口径归一：f20(元)→亿、f6(元)→万，对齐本层单位契约
function normalizeBoardUnits<T extends { totalMarketCap: number | null }>(board: T): T {
  return {
    ...board,
    totalMarketCap:
      board.totalMarketCap === null ? null : board.totalMarketCap / 1e8,
  };
}

function normalizeConstituentUnits<T extends { amount: number | null }>(row: T): T {
  return {
    ...row,
    amount: row.amount === null ? null : row.amount / 1e4,
  };
}

/**
 * 获取行业板块列表
 */
export async function getIndustryList() {
  const key = getCacheKey('getIndustryList');
  return withCache(key, DEFAULT_TTL.boardList, async () =>
    fetchBackendMarketItems<IndustryBoard[]>('/api/market/boards/industry', async () =>
      isNativeApp() ? fetchSinaBoardList('industry') : (await sdk.board.industry.list()).map(normalizeBoardUnits)
    )
  );
}

/**
 * 获取概念板块列表
 */
export async function getConceptList() {
  const key = getCacheKey('getConceptList');
  return withCache(key, DEFAULT_TTL.boardList, async () =>
    fetchBackendMarketItems<ConceptBoard[]>('/api/market/boards/concept', async () =>
      isNativeApp() ? fetchSinaBoardList('concept') : (await sdk.board.concept.list()).map(normalizeBoardUnits)
    )
  );
}

/**
 * 获取行业成分股
 */
export async function getIndustryConstituents(symbol: string) {
  const normalized = normalizeBoardCode(symbol);
  const key = getCacheKey('getIndustryConstituents', normalized);
  return withCache(key, DEFAULT_TTL.constituents, async () =>
    fetchBackendMarketItems<IndustryBoardConstituent[]>(
      `/api/market/boards/industry/${encodeURIComponent(normalized)}/constituents`,
      async () => isNativeApp() && isSinaBoardCode(normalized) ? fetchSinaBoardConstituents(normalized) : (await sdk.board.industry.constituents(normalized)).map(normalizeConstituentUnits)
    )
  );
}

/**
 * 获取概念成分股
 */
export async function getConceptConstituents(symbol: string) {
  const normalized = normalizeBoardCode(symbol);
  const key = getCacheKey('getConceptConstituents', normalized);
  return withCache(key, DEFAULT_TTL.constituents, async () =>
    fetchBackendMarketItems<ConceptBoardConstituent[]>(
      `/api/market/boards/concept/${encodeURIComponent(normalized)}/constituents`,
      async () => isNativeApp() && isSinaBoardCode(normalized) ? fetchSinaBoardConstituents(normalized) : (await sdk.board.concept.constituents(normalized)).map(normalizeConstituentUnits)
    )
  );
}

/**
 * 获取行业 K 线
 */
export async function getIndustryKline(
  symbol: string,
  options?: {
    period?: 'daily' | 'weekly' | 'monthly';
    adjust?: '' | 'qfq' | 'hfq';
    startDate?: string;
    endDate?: string;
  }
) {
  const normalized = normalizeBoardCode(symbol);
  const key = getCacheKey('getIndustryKline', normalized, options);
  const period = options?.period ?? 'daily';
  return withCache(key, DEFAULT_TTL.historyKline, () =>
    fetchBackendMarketItems<IndustryBoardKline[]>(
      `/api/market/boards/industry/${encodeURIComponent(normalized)}/kline?period=${encodeURIComponent(period)}`,
      () => sdk.board.industry.kline(normalized, options)
    )
  );
}

/**
 * 获取概念 K 线
 */
export async function getConceptKline(
  symbol: string,
  options?: {
    period?: 'daily' | 'weekly' | 'monthly';
    adjust?: '' | 'qfq' | 'hfq';
    startDate?: string;
    endDate?: string;
  }
) {
  const normalized = normalizeBoardCode(symbol);
  const key = getCacheKey('getConceptKline', normalized, options);
  const period = options?.period ?? 'daily';
  return withCache(key, DEFAULT_TTL.historyKline, () =>
    fetchBackendMarketItems<ConceptBoardKline[]>(
      `/api/market/boards/concept/${encodeURIComponent(normalized)}/kline?period=${encodeURIComponent(period)}`,
      () => sdk.board.concept.kline(normalized, options)
    )
  );
}

export async function getBoardKlineWithMeta(
  boardType: 'industry' | 'concept',
  symbol: string,
  options?: { period?: 'daily' | 'weekly' | 'monthly' }
): Promise<BoardKlineWithMetaResult> {
  const normalized = normalizeBoardCode(symbol);
  const period = options?.period ?? 'daily';
  const key = getCacheKey('getBoardKlineWithMeta', boardType, normalized, period);
  return withCache(key, DEFAULT_TTL.historyKline, async () => {
    const { data: payload } = await fetchBackendMarketRaw<{
      items?: (IndustryBoardKline | ConceptBoardKline)[];
      kline_source?: string | null;
      kline_source_label?: string | null;
      sampled_constituents?: number | null;
      kline_price_label?: string | null;
      kline_weighting?: string | null;
    }>(
      `/api/market/boards/${boardType}/${encodeURIComponent(normalized)}/kline?period=${encodeURIComponent(period)}`
    );
    if (!Array.isArray(payload.items)) {
      throw new Error('板块 K 线代理响应缺少 items');
    }
    return {
      items: payload.items,
      klineSource: payload.kline_source ?? null,
      klineSourceLabel: payload.kline_source_label ?? null,
      sampledConstituents: payload.sampled_constituents ?? null,
      klinePriceLabel: payload.kline_price_label ?? null,
      klineWeighting: payload.kline_weighting ?? null,
    };
  });
}

export async function getBoardSummary(
  boardType: 'industry' | 'concept',
  symbol: string
): Promise<BoardSummaryResult> {
  const normalized = normalizeBoardCode(symbol);
  const key = getCacheKey('getBoardSummary', boardType, normalized);
  return withCache(key, DEFAULT_TTL.boardList, async () => {
    const payload = await fetchBackendMarketJson<{
      meta?: BoardSummaryMeta | null;
      spot?: (IndustryBoardSpot | ConceptBoardSpot)[];
    }>(`/api/market/boards/${boardType}/${encodeURIComponent(normalized)}/summary`);
    return {
      meta: payload?.meta ?? null,
      spot: Array.isArray(payload?.spot) ? payload.spot : [],
    };
  });
}

export async function getBoardFundFlow(
  boardType: 'industry' | 'concept',
  symbol: string
): Promise<BoardFundFlowResult> {
  const normalized = normalizeBoardCode(symbol);
  const key = getCacheKey('getBoardFundFlow', boardType, normalized);
  return withCache(key, DEFAULT_TTL.capitalHistory, async () => {
    const payload = await fetchBackendMarketJson<{
      periods?: BoardPeriodFlowItem[];
      daily_history?: BoardFundFlowDailyItem[];
      flow_source?: string;
      flow_source_label?: string;
      sampled_constituents?: number;
    }>(`/api/market/boards/${boardType}/${encodeURIComponent(normalized)}/fund-flow`);
    if (payload) {
      return {
        periods: Array.isArray(payload.periods) ? payload.periods : [],
        dailyHistory: Array.isArray(payload.daily_history) ? payload.daily_history : [],
        flowSource: payload.flow_source ?? 'unavailable',
        flowSourceLabel: payload.flow_source_label ?? '',
        sampledConstituents: payload.sampled_constituents ?? 0,
      };
    }
    return {
      periods: [],
      dailyHistory: [],
      flowSource: 'unavailable',
      flowSourceLabel: '暂无可用资金流明细',
      sampledConstituents: 0,
    };
  });
}

/**
 * 获取行业分钟 K 线
 */
export async function getIndustryMinuteKline(
  symbol: string,
  options?: { period?: '1' | '5' | '15' | '30' | '60' }
) {
  const query = new URLSearchParams();
  if (options?.period) query.set('period', options.period);
  const suffix = query.size ? `?${query.toString()}` : '';
  return fetchBackendMarketItems<Awaited<ReturnType<typeof sdk.board.industry.minuteKline>>[number][]>(
    `/api/market/boards/industry/${encodeURIComponent(normalizeBoardCode(symbol))}/minute-kline${suffix}`
  );
}

/**
 * 获取概念分钟 K 线
 */
export async function getConceptMinuteKline(
  symbol: string,
  options?: { period?: '1' | '5' | '15' | '30' | '60' }
) {
  const query = new URLSearchParams();
  if (options?.period) query.set('period', options.period);
  const suffix = query.size ? `?${query.toString()}` : '';
  return fetchBackendMarketItems<Awaited<ReturnType<typeof sdk.board.concept.minuteKline>>[number][]>(
    `/api/market/boards/concept/${encodeURIComponent(normalizeBoardCode(symbol))}/minute-kline${suffix}`
  );
}

/**
 * 获取行业 Spot 指标
 */
export async function getIndustrySpot(symbol: string) {
  const normalized = normalizeBoardCode(symbol);
  return fetchBackendMarketItems<IndustryBoardSpot[]>(
    `/api/market/boards/industry/${encodeURIComponent(normalized)}/spot`,
    () => sdk.board.industry.spot(normalized)
  );
}

/**
 * 获取概念 Spot 指标
 */
export async function getConceptSpot(symbol: string) {
  const normalized = normalizeBoardCode(symbol);
  return fetchBackendMarketItems<ConceptBoardSpot[]>(
    `/api/market/boards/concept/${encodeURIComponent(normalized)}/spot`,
    () => sdk.board.concept.spot(normalized)
  );
}

// ========== 资金与大单 API ==========

/**
 * 获取个股资金流向（统一走本地可用后端新浪 MoneyFlow 代理；已弃用失效的 sdk.quotes.fundFlow）
 */
export async function getFundFlow(codes: string[]): Promise<FundFlow[]> {
  const key = getCacheKey('getFundFlow', codes);
  return withCache(key, DEFAULT_TTL.fundFlow, async () => {
    const cleanCodes = codes.map((c) => normalizeStockCode(c)).filter(Boolean);
    if (cleanCodes.length === 0) return [];
    const settled = await Promise.allSettled(
      cleanCodes.map(async (sym): Promise<FundFlow | null> => {
        const rows = await getIndividualFundFlow(sym, { period: 'daily' });
        const latest = rows.at(-1);
        if (!latest) return null;
        const superLarge = latest.superLargeNetInflow ?? 0;
        const large = latest.largeNetInflow ?? 0;
        const small = latest.smallNetInflow ?? 0;
        const medium = latest.mediumNetInflow ?? 0;
        const mainNetYuan = latest.mainNetInflow ?? superLarge + large;
        const retailNetYuan = small + medium;
        const totalFlowYuan = Math.max(
          Math.abs(mainNetYuan) + Math.abs(retailNetYuan),
          Math.abs(mainNetYuan)
        );
        const parsedEpoch = /^\d{4}-\d{2}-\d{2}/.test(latest.date)
          ? Date.parse(`${latest.date.slice(0, 10)}T00:00:00+08:00`)
          : Number.NaN;
        return {
          code: sym,
          name: sym,
          date: latest.date,
          timestamp: Number.isFinite(parsedEpoch) ? parsedEpoch : null,
          tz: 'Asia/Shanghai',
          mainInflow: mainNetYuan > 0 ? mainNetYuan / 1e4 : 0,
          mainOutflow: mainNetYuan < 0 ? Math.abs(mainNetYuan) / 1e4 : 0,
          mainNet: mainNetYuan / 1e4,
          mainNetRatio: latest.mainNetInflowPercent ?? 0,
          retailInflow: retailNetYuan > 0 ? retailNetYuan / 1e4 : 0,
          retailOutflow: retailNetYuan < 0 ? Math.abs(retailNetYuan) / 1e4 : 0,
          retailNet: retailNetYuan / 1e4,
          retailNetRatio:
            totalFlowYuan > 0 ? Number(((retailNetYuan / totalFlowYuan) * 100).toFixed(2)) : 0,
          totalFlow: totalFlowYuan / 1e4,
        };
      })
    );
    return settled
      .filter((item): item is PromiseFulfilledResult<FundFlow | null> => item.status === 'fulfilled')
      .map((item) => item.value)
      .filter((row): row is FundFlow => row !== null);
  });
}

/**
 * 获取盘口大单
 */
export async function getPanelLargeOrder(codes: string[]) {
  const key = getCacheKey('getPanelLargeOrder', codes);
  const normalized = codes.map(normalizeStockCode).filter(Boolean);
  return withCache(key, DEFAULT_TTL.fundFlow, () => {
    const query = new URLSearchParams({ codes: codes.join(',') });
    return fetchBackendMarketItems<Awaited<ReturnType<typeof sdk.quotes.largeOrder>>>(
      `/api/market/stocks/large-order?${query.toString()}`,
      () => sdk.quotes.largeOrder(normalized),
      { allowEmpty: true }
    );
  });
}

/**
 * 获取个股历史资金流
 */
export async function getIndividualFundFlow(
  symbol: string,
  options?: {
    period?: 'daily' | 'weekly' | 'monthly';
  }
) {
  const normalized = normalizeStockCode(symbol);
  const period = options?.period ?? 'daily';
  const key = getCacheKey('getIndividualFundFlow', normalized, period);
  return withCache(key, DEFAULT_TTL.capitalHistory, () =>
    fetchBackendMarketItems<StockFundFlowDaily[]>(
      `/api/market/stocks/${encodeURIComponent(normalized)}/fund-flow?period=${encodeURIComponent(period)}`,
      () => sdk.fundFlow.individual(symbol, options)
    )
  );
}

/**
 * 获取大盘资金流
 */
export async function getMarketFundFlow() {
  const key = getCacheKey('getMarketFundFlow');
  return withCache(key, DEFAULT_TTL.capitalHistory, () =>
    fetchBackendMarketItems<MarketFundFlow[]>(
      '/api/market/fund-flow/market',
      () => sdk.fundFlow.market()
    )
  );
}

const SINA_MONEYFLOW_HEADERS = {
  Referer: 'https://vip.stock.finance.sina.com.cn/',
  'User-Agent': 'Mozilla/5.0',
};

function parseFiniteNum(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const trimmed = v.trim();
    if (!trimmed || trimmed === '-' || trimmed === '--') return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

async function fetchSinaFundFlowRank(): Promise<FundFlowRankItem[]> {
  const url =
    'https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/MoneyFlow.ssl_bkzj_ssggzj?' +
    new URLSearchParams({
      page: '1',
      num: '50',
      sort: 'r0_net',
      asc: '0',
      bankuai: '',
      shuaixuan: '',
    }).toString();
  const { data } = await nativeFetchJson<Array<Record<string, unknown>>>(url, {
    headers: SINA_MONEYFLOW_HEADERS,
    timeoutMs: 8000,
  });
  if (!Array.isArray(data)) return [];
  const rows: FundFlowRankItem[] = [];
  for (const r of data) {
    const rawCode = typeof r.symbol === 'string' ? r.symbol.trim() : '';
    const name = typeof r.name === 'string' ? r.name.trim() : '';
    if (!rawCode || !name) continue;
    const changeRatio = parseFiniteNum(r.changeratio);
    const r0Ratio = parseFiniteNum(r.r0_ratio);
    const r3Ratio = parseFiniteNum(r.r3_ratio);
    rows.push({
      code: normalizeStockCode(rawCode),
      name,
      price: parseFiniteNum(r.trade),
      changePercent: changeRatio !== null ? changeRatio * 100 : null,
      mainNetInflow: parseFiniteNum(r.r0_net),
      mainNetInflowPercent: r0Ratio !== null ? r0Ratio * 100 : null,
      superLargeNetInflow: null,
      superLargeNetInflowPercent: null,
      largeNetInflow: null,
      largeNetInflowPercent: null,
      mediumNetInflow: null,
      mediumNetInflowPercent: null,
      smallNetInflow: parseFiniteNum(r.r3_net),
      smallNetInflowPercent: r3Ratio !== null ? r3Ratio * 100 : null,
    });
  }
  return rows;
}

async function fetchSinaSectorFundFlowRank(
  sectorType: 'industry' | 'concept' | 'region'
): Promise<SectorFundFlowItem[]> {
  if (sectorType === 'region') return [];
  const fenlei = sectorType === 'concept' ? '1' : '0';
  const url =
    'https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/MoneyFlow.ssl_bkzj_bk?' +
    new URLSearchParams({
      page: '1',
      num: '50',
      sort: 'netamount',
      asc: '0',
      fenlei,
    }).toString();
  const { data } = await nativeFetchJson<Array<Record<string, unknown>>>(url, {
    headers: SINA_MONEYFLOW_HEADERS,
    timeoutMs: 8000,
  });
  if (!Array.isArray(data)) return [];
  const rows: SectorFundFlowItem[] = [];
  for (const r of data) {
    const code = typeof r.category === 'string' ? r.category.trim() : '';
    const name = typeof r.name === 'string' ? r.name.trim() : '';
    if (!name) continue;
    const chgRatio = parseFiniteNum(r.avg_changeratio);
    const ratioAmt = parseFiniteNum(r.ratioamount);
    const topCodeRaw = typeof r.ts_symbol === 'string' ? r.ts_symbol.trim() : '';
    const topNameRaw = typeof r.ts_name === 'string' ? r.ts_name.trim() : '';
    rows.push({
      code: code || name,
      name,
      changePercent: chgRatio !== null ? chgRatio * 100 : null,
      mainNetInflow: parseFiniteNum(r.netamount),
      mainNetInflowPercent: ratioAmt !== null ? ratioAmt * 100 : null,
      superLargeNetInflow: null,
      largeNetInflow: null,
      mediumNetInflow: null,
      smallNetInflow: null,
      topStockName: topNameRaw || undefined,
      topStockCode: topCodeRaw ? normalizeStockCode(topCodeRaw) : undefined,
    });
  }
  return rows;
}

/**
 * 获取个股资金流排行
 */
export async function getFundFlowRank(options?: {
  indicator?: 'today' | '3day' | '5day' | '10day';
}) {
  const key = getCacheKey('getFundFlowRank', options);
  const indicator = options?.indicator ?? 'today';
  return withCache(key, DEFAULT_TTL.fundFlow, () =>
    fetchBackendMarketItems<FundFlowRankItem[]>(
      `/api/market/fund-flow/stocks?indicator=${encodeURIComponent(indicator)}`,
      async () => {
        try {
          const rows = await sdk.fundFlow.rank(options);
          if (Array.isArray(rows) && rows.length > 0) return rows;
        } catch {
          // Eastmoney clist 节点受限时回退新浪公开资金流榜
        }
        return indicator === 'today' ? fetchSinaFundFlowRank() : [];
      }
    )
  );
}

/**
 * 获取板块资金流排行
 */
export async function getSectorFundFlowRank(options?: {
  indicator?: 'today' | '3day' | '5day' | '10day';
  sectorType?: 'industry' | 'concept' | 'region';
}) {
  const key = getCacheKey('getSectorFundFlowRank', options);
  const sectorType = options?.sectorType ?? 'industry';
  const indicator = options?.indicator ?? 'today';
  return withCache(key, DEFAULT_TTL.fundFlow, () =>
    fetchBackendMarketItems<SectorFundFlowItem[]>(
      `/api/market/fund-flow/sectors?sector_type=${encodeURIComponent(sectorType)}&indicator=${encodeURIComponent(indicator)}`,
      async () => {
        try {
          const rows = await sdk.fundFlow.sectorRank(options);
          if (Array.isArray(rows) && rows.length > 0) return rows;
        } catch {
          // Eastmoney clist 节点受限时回退新浪行业/概念资金流榜
        }
        return indicator === 'today' ? fetchSinaSectorFundFlowRank(sectorType) : [];
      }
    )
  );
}

/**
 * 获取单个板块历史资金流
 */
export async function getSectorFundFlowHistory(
  symbol: string,
  options?: {
    period?: 'daily' | 'weekly' | 'monthly';
  }
) {
  if (!/^BK\d+/i.test(symbol)) {
    return [];
  }
  const key = getCacheKey('getSectorFundFlowHistory', symbol, options);
  return withCache(key, DEFAULT_TTL.capitalHistory, () =>
    sdk.fundFlow.sectorHistory(symbol, options)
  );
}

/**
 * 获取北向/南向资金汇总
 */
export async function getNorthboundFlowSummary() {
  const key = getCacheKey('getNorthboundFlowSummary');
  return withCache(key, DEFAULT_TTL.northbound, () =>
    fetchBackendMarketItems<Awaited<ReturnType<typeof sdk.northbound.summary>>[number][]>(
      '/api/market/northbound/summary',
      () => sdk.northbound.summary()
    )
  );
}

/**
 * 获取北向/南向资金历史
 */
export async function getNorthboundHistory(
  direction: 'north' | 'south' = 'north',
  options?: {
    startDate?: string;
    endDate?: string;
  }
) {
  const key = getCacheKey('getNorthboundHistory', direction, options);
  return withCache(key, DEFAULT_TTL.northbound, () =>
    sdk.northbound.history(direction, options)
  );
}

/**
 * 获取个股北向持仓历史
 */
export async function getNorthboundIndividual(
  symbol: string,
  options?: {
    startDate?: string;
    endDate?: string;
  }
) {
  const normalized = normalizeStockCode(symbol);
  const key = getCacheKey('getNorthboundIndividual', symbol, options);
  const query = new URLSearchParams();
  if (options?.startDate) query.set('startDate', options.startDate);
  if (options?.endDate) query.set('endDate', options.endDate);
  const suffix = query.size ? `?${query.toString()}` : '';
  return withCache(key, DEFAULT_TTL.northbound, () =>
    fetchBackendMarketItems<Awaited<ReturnType<typeof sdk.northbound.individual>>>(
      `/api/market/stocks/${encodeURIComponent(normalized)}/northbound-individual${suffix}`,
      () => sdk.northbound.individual(normalized, options),
      { allowEmpty: true }
    )
  );
}

/**
 * 获取涨停股池
 */
export async function getZTPool(
  type: 'zt' | 'yesterday' | 'strong' | 'sub_new' | 'broken' | 'dt' = 'zt',
  date?: string
) {
  const key = getCacheKey('getZTPool', type, date);
  const query = new URLSearchParams({ type });
  if (date) query.set('date', date);
  return withCache(key, DEFAULT_TTL.stockChanges, () =>
    fetchBackendMarketItems<Awaited<ReturnType<typeof sdk.marketEvent.ztPool>>[number][]>(
      `/api/market/events/zt-pool?${query.toString()}`,
      () => sdk.marketEvent.ztPool(type, date),
      { allowEmpty: true }
    )
  );
}

/**
 * 获取盘口异动
 */
export async function getStockChanges(
  type:
    | 'rocket_launch'
    | 'quick_rebound'
    | 'large_buy'
    | 'limit_up_seal'
    | 'limit_down_open'
    | 'big_buy_order'
    | 'auction_up'
    | 'high_open_5d'
    | 'gap_up'
    | 'high_60d'
    | 'surge_60d'
    | 'accelerate_down'
    | 'high_dive'
    | 'large_sell'
    | 'limit_down_seal'
    | 'limit_up_open'
    | 'big_sell_order'
    | 'auction_down'
    | 'low_open_5d'
    | 'gap_down'
    | 'low_60d'
    | 'drop_60d' = 'large_buy'
) {
  const key = getCacheKey('getStockChanges', type);
  const query = new URLSearchParams({ type });
  return withCache(key, DEFAULT_TTL.stockChanges, () =>
    fetchBackendMarketItems<Awaited<ReturnType<typeof sdk.marketEvent.stockChanges>>[number][]>(
      `/api/market/events/changes?${query.toString()}`,
      () => sdk.marketEvent.stockChanges(type),
      { allowEmpty: true }
    )
  );
}

/**
 * 获取龙虎榜详情
 */
export async function getDragonTigerDetail(options: {
  startDate: string;
  endDate: string;
}) {
  const key = getCacheKey('getDragonTigerDetail', options);
  return withCache(key, DEFAULT_TTL.dragonTiger, () => sdk.dragonTiger.detail(options));
}

/**
 * 获取大宗交易明细
 */
export async function getBlockTradeDetail(options?: {
  startDate?: string;
  endDate?: string;
}) {
  const key = getCacheKey('getBlockTradeDetail', options);
  return withCache(key, DEFAULT_TTL.blockTrade, () => sdk.blockTrade.detail(options));
}

/**
 * 获取融资融券账户统计
 */
export async function getMarginAccountInfo() {
  const key = getCacheKey('getMarginAccountInfo');
  return withCache(key, DEFAULT_TTL.margin, () => sdk.margin.accountInfo());
}

// ========== 搜索 API ==========

/**
 * 搜索股票/板块
 * @param keyword - 搜索关键词
 * @returns 搜索结果列表
 */
export async function search(keyword: string) {
  const q = keyword.trim();
  if (!q) return [];
  if (isNativeApp()) {
    try {
      const { text } = await nativeFetchText(
        `https://smartbox.gtimg.cn/s3/?v=2&t=all&q=${encodeURIComponent(q)}`,
        { headers: { Referer: 'https://gu.qq.com/' }, timeoutMs: 7000 }
      );
      const match = /v_hint="([^"]*)"/.exec(text);
      const raw = match?.[1] ?? '';
      if (raw && raw !== 'N') {
        const parsed: SDKSearchResult[] = [];
        for (const entry of raw.split('^')) {
          if (!entry) continue;
          const parts = entry.split('~');
          const market = (parts[0] || '').toLowerCase();
          const rawSym = (parts[1] || '').trim();
          const name = (parts[2] || '').replace(/\\u([0-9a-fA-F]{4})/g, (_m, hex) =>
            String.fromCharCode(parseInt(hex, 16))
          );
          const itemType = (parts[4] || '').toUpperCase();
          const bare = market === 'us' ? rawSym.split('.')[0].toUpperCase() : rawSym;
          const category = itemType === 'ZS' || itemType.includes('INDEX')
            ? 'index'
            : itemType.startsWith('GP') || itemType.includes('STOCK')
              ? 'stock'
              : itemType.startsWith('QDII') || itemType.startsWith('ETF') || itemType.startsWith('LOF') || itemType.startsWith('JJ')
                ? 'fund'
                : 'other';
          if (market && bare) {
            parsed.push({ code: `${market}${bare}`, name, market, type: itemType, category } as SDKSearchResult);
          }
        }
        if (parsed.length > 0) {
          return parsed.map(normalizeSearchResult);
        }
      }
    } catch {
      // Fallback to sdk.search if native smartbox fails
    }
  }
  const results = await sdk.search(q);
  return results.map(normalizeSearchResult);
}

// ========== 其他 API ==========

/**
 * 获取分红派息详情
 */
export async function getDividendDetail(symbol: string): Promise<DividendDetail[]> {
  const normalized = normalizeStockCode(symbol);
  const key = getCacheKey('getDividendDetail', symbol);
  return withCache(key, DEFAULT_TTL.dividends, () =>
    fetchBackendMarketItems<DividendDetail[]>(
      `/api/market/stocks/${encodeURIComponent(normalized)}/dividends`,
      () => sdk.reference.dividendDetail(normalized),
      { allowEmpty: true }
    )
  );
}

/**
 * 获取交易日历
 */
export async function getTradingCalendar() {
  const key = getCacheKey('getTradingCalendar');
  return withCache(key, 3600000, () => sdk.reference.tradingCalendar()); // 1 小时缓存
}
