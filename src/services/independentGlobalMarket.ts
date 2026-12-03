/**
 * Public, read-only mobile market adapter.
 * Prefer the broad TradingView sample through the device's existing network.
 * Other public sources are bounded fallbacks; never use workstation credentials.
 */
import type {
  GlobalBoardConstituentsResponse,
  GlobalMarketOverviewResponse,
  GlobalSectorRow,
  GlobalSortBy,
  GlobalStockRow,
  OuterMarketId,
} from './globalMarketsApi';
import { hasUnsafeTextChar } from '@/utils/textSanitize';
import { mobileCompatFetch } from './mobileNativeHttp';
import {
  isMobileCircuitOpen,
  recordMobileCircuitFailure,
  recordMobileCircuitSuccess,
  resetMobileCircuitBreakers,
} from './mobileCircuitBreaker';
import {
  CORE_HK_DIGITS,
  CORE_US_TICKERS,
  GLOBAL_ZH_NAMES,
  inferGlobalSector,
} from './globalZhNames';

const SPECS = {
  hk: { region: 'hongkong', exchanges: ['HKEX'], label: '港股', currency: 'HKD', tz: 'Asia/Hong_Kong' },
  us: { region: 'america', exchanges: ['NASDAQ', 'NYSE', 'AMEX'], label: '美股', currency: 'USD', tz: 'America/New_York' },
  jp: { region: 'japan', exchanges: ['TSE'], label: '日股', currency: 'JPY', tz: 'Asia/Tokyo' },
  kr: { region: 'korea', exchanges: ['KRX', 'KOSDAQ'], label: '韩股', currency: 'KRW', tz: 'Asia/Seoul' },
  eu: { region: 'global', exchanges: ['XETR', 'EURONEXT', 'LSE', 'SIX'], label: '欧股', currency: 'EUR', tz: 'Europe/Paris' },
} as const;

export const PUBLIC_STOCK_COLUMNS = [
  'name', 'description', 'close', 'change', 'volume', 'market_cap_basic', 'sector', 'industry',
  'sector.tr', 'industry.tr', 'exchange', 'currency', 'Value.Traded', 'price_earnings_ttm',
  'country', 'type', 'prev_close_price', 'change_abs',
];

const SUFFIX: Record<string, string> = {
  XETR: '.DE',
  LSE: '.L',
  SIX: '.SW',
  'EURONEXT:Netherlands': '.AS',
  'EURONEXT:France': '.PA',
  'EURONEXT:Belgium': '.BR',
  'EURONEXT:Portugal': '.LS',
  'EURONEXT:Ireland': '.IR',
  'EURONEXT:Italy': '.MI',
  'EURONEXT:Norway': '.OL',
};

const FX_URL = 'https://api.frankfurter.dev/v1/latest?base=EUR&symbols=GBP,CHF,DKK,SEK,NOK,PLN,CZK,HUF,USD';
const EASTMONEY_CLIST_HOSTS = [
  'https://72.push2.eastmoney.com',
  'https://push2.eastmoney.com',
  'https://17.push2.eastmoney.com',
  'https://29.push2.eastmoney.com',
];
const TTL = 30_000;
const MAX_SNAPSHOT_CHARS = 1_500_000;

interface FxReference { base: string; date: string; rates: Record<string, number> }
interface RawTvSnapshot { kind?: 'tv'; fetchedAt: number; raw: unknown[]; fx: unknown }
interface NormalizedMarketSnapshot {
  kind: 'normalized';
  fetchedAt: number;
  market: OuterMarketId;
  mobile_source: string;
  rows: GlobalStockRow[];
  warnings: string[];
}
type StoredMarketSnapshot = RawTvSnapshot | NormalizedMarketSnapshot;

const memory = new Map<OuterMarketId, StoredMarketSnapshot>();
const key = (market: OuterMarketId) => 'independent-global-v1:' + market;

const finite = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const numParse = (x: unknown): number | null => {
  if (typeof x === 'number') return Number.isFinite(x) ? x : null;
  if (typeof x !== 'string') return null;
  const t = x.replace(/[$,%]/g, '').trim();
  if (!t || t === '-' || t === '--') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};
const clean = (x: unknown): string => (typeof x === 'string' && x.length <= 180 && !hasUnsafeTextChar(x) ? x.trim() : '');
const positive = (x: unknown) => { const n = finite(x); return n !== null && n > 0 ? n : null; };
const nonnegative = (x: unknown) => { const n = finite(x); return n !== null && n >= 0 ? n : null; };
const sectorKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'other';

function canonical(market: OuterMarketId, raw: string, ex: string, country: string): string | null {
  if (!/^[A-Z0-9][A-Z0-9._ -]{0,19}$/.test(raw)) return null;
  if (market === 'hk') return /^\d{1,5}$/.test(raw) ? 'hk' + raw.padStart(5, '0') : null;
  if (market === 'kr') return /^\d{6}$/.test(raw) ? (ex === 'KOSDAQ' ? 'kq' : 'kr') + raw : null;
  if (market !== 'eu') return market + raw;
  const suffix = SUFFIX[ex + ':' + country] || SUFFIX[ex];
  return suffix ? 'eu' + raw.replace(/ /g, '-') + suffix : null;
}

function fxRates(raw: unknown, fetchedAt: number): FxReference | null {
  if (!raw || typeof raw !== 'object') return null;
  const x = raw as Partial<FxReference>;
  if (x.base !== 'EUR' || typeof x.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x.date) || !x.rates || typeof x.rates !== 'object') return null;
  const date = Date.parse(x.date + 'T00:00:00Z');
  if (!Number.isFinite(date) || date > fetchedAt + 86400000 || fetchedAt - date > 7 * 86400000) return null;
  const rates: Record<string, number> = { EUR: 1 };
  for (const [cur, n] of Object.entries(x.rates)) if (/^[A-Z]{3}$/.test(cur) && positive(n) !== null) rates[cur] = n;
  return { base: 'EUR', date: x.date, rates };
}

function decode(market: OuterMarketId, raw: unknown, rates: FxReference | null, aggregateRequired = true): GlobalStockRow | null {
  if (!raw || typeof raw !== 'object') return null;
  const x = raw as { s?: unknown; d?: unknown };
  if (!Array.isArray(x.d) || x.d.length !== PUBLIC_STOCK_COLUMNS.length) return null;
  const d = x.d;
  const name = clean(d[0]), desc = clean(d[1]), exchange = clean(d[10]), country = clean(d[14]);
  if (!(SPECS[market].exchanges as readonly string[]).includes(exchange) || !['stock', 'dr'].includes(String(d[15]))) return null;
  if (clean(x.s) !== exchange + ':' + name) return null;
  const symbol = canonical(market, name, exchange, country);
  const price = positive(d[2]), change = finite(d[3]), cap = positive(d[5]), rawTraded = nonnegative(d[12]), vol = nonnegative(d[4]);
  const currency = clean(d[11]);
  const priceCurrency = currency === 'GBp' || currency.toUpperCase() === 'GBX' ? 'GBX' : currency.toUpperCase();
  const valueCurrency = priceCurrency === 'GBX' ? 'GBP' : priceCurrency;
  const unitPrice = price !== null ? (priceCurrency === 'GBX' ? price * 0.01 : price) : null;
  const estAmount = unitPrice !== null && vol !== null && vol > 0 ? unitPrice * vol : null;
  const amount = rawTraded ?? estAmount;
  const amountNote = rawTraded !== null
    ? `Value.Traded 原币种(${valueCurrency})`
    : estAmount !== null
      ? `按成交量×现价估算(${valueCurrency})`
      : '';
  if (!symbol || !desc || price === null || change === null || Math.abs(change) > 25 || (aggregateRequired && (cap === null || amount === null))) return null;
  const rate = market === 'eu' ? (valueCurrency === 'EUR' ? 1 : rates?.rates[valueCurrency]) : valueCurrency === SPECS[market].currency ? 1 : undefined;
  if (!/^[A-Z]{3}$/.test(valueCurrency) || (aggregateRequired && !rate)) return null;
  const sectorEn = clean(d[6]), sector = clean(d[8]) || sectorEn || '其他', industry = clean(d[9]) || clean(d[7]) || sector;
  const changeAbs = finite(d[17]), prev = positive(d[16]) ?? (changeAbs !== null ? positive(price - changeAbs) : null);
  const marketCapBase = cap !== null && rate ? cap / rate : undefined, amountBase = amount !== null && rate ? amount / rate : undefined;
  if (aggregateRequired && (!Number.isFinite(marketCapBase) || !Number.isFinite(amountBase))) return null;
  const zhName = GLOBAL_ZH_NAMES[symbol] || desc;
  return {
    symbol, raw_code: name, tv_symbol: exchange + ':' + name, market, name: zhName, en_name: desc, exchange, country,
    currency: priceCurrency, value_currency: valueCurrency, volume_unit: 'share', currency_note: priceCurrency === 'GBX' ? '便士(GBX=0.01GBP)' : '',
    amount_note: amountNote,
    price, prev_close: prev, change_pct: change, volume: vol, market_cap: aggregateRequired ? cap : null, amount: aggregateRequired ? amount : null,
    market_cap_base: aggregateRequired ? marketCapBase : undefined, amount_base: aggregateRequired ? amountBase : undefined, pe_ttm: finite(d[13]), sector_key: sectorKey(sectorEn),
    sector, industry, source: 'tradingview_mobile',
  };
}

export function decodeIndependentStock(raw: unknown): GlobalStockRow | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = (raw as { d?: unknown }).d;
  if (!Array.isArray(d)) return null;
  const exchange = clean(d[10]);
  const market = (Object.keys(SPECS) as OuterMarketId[]).find(m => (SPECS[m].exchanges as readonly string[]).includes(exchange));
  return market ? decode(market, raw, null, false) : null;
}

function aggregate(rows: GlobalStockRow[], byIndustry = false): GlobalSectorRow[] {
  const groups = new Map<string, GlobalStockRow[]>();
  for (const r of rows) {
    const k = byIndustry ? r.industry : r.sector_key;
    const list = groups.get(k) ?? []; list.push(r); groups.set(k, list);
  }
  return [...groups.entries()].map(([code, items]): GlobalSectorRow => {
    const total = items.reduce((v, r) => v + (r.market_cap_base ?? r.market_cap ?? 0), 0);
    const amount = items.reduce((v, r) => v + (r.amount_base ?? r.amount ?? 0), 0);
    const leading = items.reduce((a, b) => (b.change_pct ?? -999) > (a.change_pct ?? -999) ? b : a);
    const changePct = total > 0
      ? items.reduce((v, r) => v + (r.change_pct ?? 0) * (r.market_cap_base ?? r.market_cap ?? 0), 0) / total
      : items.reduce((v, r) => v + (r.change_pct ?? 0), 0) / Math.max(1, items.length);
    return {
      board_code: code,
      name: byIndustry ? items[0].industry : items[0].sector,
      change_pct: changePct,
      change_method: total > 0 ? 'cap_weighted' : 'equal_weighted',
      total_market_cap: total,
      total_amount: amount,
      rise_count: items.filter(r => (r.change_pct ?? 0) > 0).length,
      fall_count: items.filter(r => (r.change_pct ?? 0) < 0).length,
      flat_count: items.filter(r => r.change_pct === 0).length,
      constituent_count: items.length,
      leading_stock_symbol: leading.symbol,
      leading_stock_name: leading.name,
      leading_stock_pct: leading.change_pct ?? 0,
    };
  }).sort((a, b) => b.total_market_cap - a.total_market_cap);
}

export function sortIndependentRows(rows: GlobalStockRow[], sort: GlobalSortBy): GlobalStockRow[] {
  const score = (r: GlobalStockRow) =>
    sort === 'change'
      ? (r.change_pct ?? -9999)
      : sort === 'change_asc'
        ? -(r.change_pct ?? 9999)
        : sort === 'amount'
          ? (r.amount_base ?? r.amount ?? 0)
          : (r.market_cap_base ?? r.market_cap ?? 0);
  return [...rows].sort((a, b) => score(b) - score(a));
}

function validTvSnapshot(value: unknown): value is RawTvSnapshot {
  if (!value || typeof value !== 'object') return false;
  const x = value as Partial<RawTvSnapshot>;
  return typeof x.fetchedAt === 'number' && Number.isFinite(x.fetchedAt) && x.fetchedAt > 0 && x.fetchedAt <= Date.now() &&
    Array.isArray(x.raw) && x.raw.length > 0 && x.raw.length <= 500;
}

function validNormalizedSnapshot(value: unknown, market: OuterMarketId): value is NormalizedMarketSnapshot {
  if (!value || typeof value !== 'object') return false;
  const x = value as Partial<NormalizedMarketSnapshot>;
  return x.kind === 'normalized'
    && x.market === market
    && typeof x.fetchedAt === 'number' && Number.isFinite(x.fetchedAt) && x.fetchedAt > 0 && x.fetchedAt <= Date.now()
    && typeof x.mobile_source === 'string' && x.mobile_source.length > 0
    && Array.isArray(x.rows) && x.rows.length > 0 && x.rows.length <= 500
    && x.rows.every((r) => Boolean(r && typeof r === 'object' && r.market === market && typeof r.symbol === 'string' && typeof r.price === 'number'));
}

function buildFromRows(
  market: OuterMarketId,
  rows: GlobalStockRow[],
  fetchedAt: number,
  mobileSource: string,
  extraWarnings: string[],
  sort: GlobalSortBy,
  limit: number,
  stale: boolean
): GlobalMarketOverviewResponse {
  const spec = SPECS[market];
  const normalizedRows = rows.map((r) => ({
    ...r,
    // Normalized fallback rows use market currency. Ignore legacy invented weights.
    market_cap: positive(r.market_cap),
    amount: nonnegative(r.amount),
    market_cap_base: positive(r.market_cap) ?? undefined,
    amount_base: nonnegative(r.amount) ?? undefined,
  }));
  const warnings = [
    (stale ? '手机本地快照' : '手机直连') + ' · 代表样本 · 非交易所全量 · 成交额保留原币种口径。',
    ...extraWarnings,
  ];
  warnings.push('备用行情样本，覆盖及行业分类可能与主数据源不同；缺失市值不参与市值加权。');
  if (stale) warnings.push('离线快照 · 非实时；保留原始获取时间。');
  return {
    market,
    market_label: spec.label,
    currency: spec.currency,
    status: 'OK',
    as_of_bj: new Date(fetchedAt).toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }),
    session: { state: 'DAILY', label: stale ? '离线快照' : '手机直连 · 备用行情样本', exchange_tz: spec.tz },
    summary: {
      total_count: normalizedRows.length,
      rise_count: normalizedRows.filter(r => (r.change_pct ?? 0) > 0).length,
      fall_count: normalizedRows.filter(r => (r.change_pct ?? 0) < 0).length,
      flat_count: normalizedRows.filter(r => r.change_pct === 0).length,
      total_amount: normalizedRows.reduce((v, r) => v + (r.amount_base ?? 0), 0),
      total_market_cap: normalizedRows.reduce((v, r) => v + (r.market_cap_base ?? 0), 0),
      index_anchors: [],
    },
    sectors: aggregate(normalizedRows),
    sub_industries: aggregate(normalizedRows, true).slice(0, 40),
    stocks: sortIndependentRows(normalizedRows, sort).slice(0, Math.max(1, Math.min(500, limit))),
    stale,
    warnings,
    research_only: true,
    execution_allowed: false,
    mobile_source: mobileSource,
  };
}

function build(market: OuterMarketId, snapshot: RawTvSnapshot, sort: GlobalSortBy, limit: number, stale: boolean): GlobalMarketOverviewResponse {
  const spec = SPECS[market];
  const rates = market === 'eu' ? fxRates(snapshot.fx, snapshot.fetchedAt) : null;
  const seen = new Map<string, GlobalStockRow>();
  let omitted = 0;
  for (const item of snapshot.raw) {
    const row = decode(market, item, rates);
    if (!row) { omitted++; continue; }
    if (!seen.has(row.symbol)) seen.set(row.symbol, row);
  }
  const rows = [...seen.values()];
  if (rows.length < 10) throw Error('外围行情有效样本不足');
  const warnings = [(stale ? '手机本地快照' : '手机直连') + ' · 代表样本 · 非交易所全量 · 成交额保留原币种口径，报价可能延迟。'];
  if (omitted) warnings.push('已排除 ' + omitted + ' 条无效、币种未覆盖或未核验大幅波动记录。');
  if (market === 'eu') warnings.push(rates ? '欧股按 ' + rates.date + ' 日度汇率折算 EUR，个股原始报价币种保留。' : '汇率暂不可得，欧股仅纳入 EUR 币种标的。');
  if (stale) warnings.push('离线快照 · 非实时；保留原始获取时间。');
  return {
    market, market_label: spec.label, currency: spec.currency, status: 'OK',
    as_of_bj: new Date(snapshot.fetchedAt).toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }),
    session: { state: 'DAILY', label: stale ? '离线快照' : '手机联网 · 可能延迟', exchange_tz: spec.tz },
    summary: {
      total_count: rows.length, rise_count: rows.filter(r => r.change_pct! > 0).length,
      fall_count: rows.filter(r => r.change_pct! < 0).length, flat_count: rows.filter(r => r.change_pct === 0).length,
      total_amount: rows.reduce((v, r) => v + r.amount_base!, 0), total_market_cap: rows.reduce((v, r) => v + r.market_cap_base!, 0), index_anchors: []
    },
    sectors: aggregate(rows), sub_industries: aggregate(rows, true).slice(0, 40),
    stocks: sortIndependentRows(rows, sort).slice(0, Math.max(1, Math.min(500, limit))), stale, warnings, research_only: true, execution_allowed: false,
    mobile_source: 'tradingview_mobile'
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  fetcher: typeof fetch,
  signal?: AbortSignal,
  timeoutMs = 10_000,
  encoding: 'utf-8' | 'gb18030' = 'utf-8'
): Promise<string> {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(onAbort, timeoutMs);
  try {
    const resp = await fetcher(url, { ...init, credentials: 'omit', redirect: 'error', signal: controller.signal });
    if (!resp.ok) throw Error('公共行情 HTTP ' + resp.status);
    if (encoding === 'gb18030') {
      const buf = await resp.arrayBuffer();
      if (buf.byteLength > MAX_SNAPSHOT_CHARS) throw Error('公共行情响应大小异常');
      return new TextDecoder('gb18030').decode(buf);
    }
    const body = await resp.text();
    if (!body || body.length > MAX_SNAPSHOT_CHARS) throw Error('公共行情响应大小异常');
    return body;
  } catch (err) {
    if (!signal?.aborted && controller.signal.aborted) throw Error('公开行情请求超时');
    throw err;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

async function json(url: string, init: RequestInit, fetcher: typeof fetch, signal?: AbortSignal): Promise<unknown> {
  const body = await fetchWithTimeout(url, init, fetcher, signal, 12_000, 'utf-8');
  return JSON.parse(body);
}

async function scan(market: OuterMarketId, sort: string, limit: number, fetcher: typeof fetch, signal?: AbortSignal): Promise<unknown[]> {
  const spec = SPECS[market];
  const body = {
    columns: PUBLIC_STOCK_COLUMNS, filter: [{ left: 'is_primary', operation: 'equal', right: true }, { left: 'exchange', operation: 'in_range', right: spec.exchanges }, { left: 'type', operation: 'in_range', right: ['stock', 'dr'] }],
    options: { lang: 'zh' }, sort: { sortBy: sort, sortOrder: 'desc' }, range: [0, limit]
  };
  const result = await json('https://scanner.tradingview.com/' + spec.region + '/scan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, fetcher, signal) as { data?: unknown };
  if (!Array.isArray(result?.data) || result.data.length === 0 || result.data.length > limit) throw Error('公共行情样本无效');
  return result.data;
}

async function fetchEastmoneyClistMarket(
  market: 'us' | 'hk',
  fetcher: typeof fetch,
  signal?: AbortSignal
): Promise<GlobalStockRow[]> {
  const circuitKey = market === 'us' ? 'eastmoney_us_clist' : 'eastmoney_hk_clist';
  if (fetcher === mobileCompatFetch && isMobileCircuitOpen(circuitKey)) {
    throw Error(`${circuitKey} 熔断冷却中`);
  }
  const fsParam = market === 'us' ? 'm:105,m:106,m:107' : 'm:128 t:3,m:128 t:4,m:128 t:1,m:128 t:2';
  const currency = market === 'us' ? 'USD' : 'HKD';
  const qs = new URLSearchParams({
    pn: '1',
    pz: '200',
    po: '1',
    np: '1',
    ut: 'bd1d9ddb04089700cf9c27f6f7426281',
    fltt: '2',
    invt: '2',
    fid: 'f20',
    fs: fsParam,
    fields: 'f2,f3,f4,f5,f6,f12,f13,f14,f18,f20,f100,f115',
  });

  let lastErr: unknown;
  for (const host of EASTMONEY_CLIST_HOSTS) {
    try {
      const payload = (await json(
        `${host}/api/qt/clist/get?${qs.toString()}`,
        { headers: { Referer: 'https://quote.eastmoney.com/' } },
        fetcher,
        signal
      )) as { data?: { diff?: Array<Record<string, unknown>> } };
      const diff = Array.isArray(payload?.data?.diff) ? payload.data.diff : [];
      const seen = new Map<string, GlobalStockRow>();
      for (const item of diff) {
        const rawCode = clean(item.f12);
        const price = numParse(item.f2);
        const changePct = numParse(item.f3);
        if (!rawCode || price === null || price <= 0 || changePct === null) continue;
        if (market === 'hk' && !/^\d{1,5}$/.test(rawCode)) continue;
        const rawUp = market === 'hk' ? rawCode.padStart(5, '0') : rawCode.replace(/_/g, '.').toUpperCase();
        const symbol = `${market}${rawUp}`;
        if (seen.has(symbol)) continue;
        const prevClose = numParse(item.f18);
        const volume = numParse(item.f5);
        const amount = numParse(item.f6);
        const marketCap = numParse(item.f20);
        const pe = numParse(item.f115);
        const emIndustry = clean(item.f100);
        const inferred = inferGlobalSector(market, rawUp);
        const sectorName = emIndustry || inferred.name;
        const sectorK = emIndustry ? `em:${emIndustry}` : inferred.key;
        const exchangeCode = Number(item.f13);
        const exchange = market === 'hk'
          ? 'HKEX'
          : exchangeCode === 105 ? 'NASDAQ' : exchangeCode === 107 ? 'AMEX' : 'NYSE';
        const displayName = GLOBAL_ZH_NAMES[symbol] || clean(item.f14) || rawUp;
        seen.set(symbol, {
          symbol,
          raw_code: rawUp,
          tv_symbol: `${exchange}:${rawUp}`,
          market,
          name: displayName,
          en_name: clean(item.f14) || rawUp,
          exchange,
          currency,
          value_currency: currency,
          volume_unit: 'share',
          amount_note: `成交额(${currency})`,
          price,
          prev_close: prevClose,
          change_pct: Math.round(changePct * 100) / 100,
          volume,
          market_cap: marketCap,
          amount,
          market_cap_base: marketCap ?? undefined,
          amount_base: amount ?? 0,
          pe_ttm: pe,
          sector_key: sectorK,
          sector: sectorName,
          industry: sectorName,
          source: 'eastmoney_mobile',
        });
      }
      const rows = [...seen.values()];
      if (rows.length >= 15) {
        if (fetcher === mobileCompatFetch) recordMobileCircuitSuccess(circuitKey);
        return rows;
      }
      throw Error('东财外盘样本不足');
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
      lastErr = err;
    }
  }
  if (fetcher === mobileCompatFetch) recordMobileCircuitFailure(circuitKey, lastErr);
  throw (lastErr instanceof Error ? lastErr : Error('东财外盘拉取失败'));
}

async function fetchTencentCoreMarket(
  market: 'us' | 'hk',
  fetcher: typeof fetch,
  signal?: AbortSignal
): Promise<GlobalStockRow[]> {
  const circuitKey = market === 'us' ? 'tencent_us_quotes' : 'tencent_hk_quotes';
  if (fetcher === mobileCompatFetch && isMobileCircuitOpen(circuitKey)) {
    throw Error(`${circuitKey} 熔断冷却中`);
  }
  const codes = market === 'us'
    ? CORE_US_TICKERS.map((t) => `us${t}`)
    : CORE_HK_DIGITS.map((d) => `hk${d}`);
  const chunks: string[][] = [];
  for (let i = 0; i < codes.length; i += 45) chunks.push(codes.slice(i, i + 45));

  try {
    const texts = await Promise.all(
      chunks.map((batch) =>
        fetchWithTimeout(
          `https://qt.gtimg.cn/q=${batch.join(',')}`,
          { headers: { Referer: 'https://gu.qq.com/' } },
          fetcher,
          signal,
          9000,
          'gb18030'
        )
      )
    );
    const seen = new Map<string, GlobalStockRow>();
    const currency = market === 'us' ? 'USD' : 'HKD';
    for (const text of texts) {
      for (const rawLine of text.split(';')) {
        const line = rawLine.trim();
        if (!line.startsWith('v_') || !line.includes('="')) continue;
        const eqIdx = line.indexOf('="');
        const varSym = line.slice(2, eqIdx).trim();
        const rhs = line.slice(eqIdx + 2).replace(/"$/, '');
        const fields = rhs.split('~');
        if (fields.length < 40) continue;
        const price = numParse(fields[3]);
        const prevClose = numParse(fields[4]);
        const changePct = numParse(fields[32]);
        if (price === null || price <= 0 || changePct === null) continue;
        const rawCode = market === 'hk'
          ? varSym.replace(/^hk/i, '').padStart(5, '0')
          : (fields[2] || varSym.replace(/^us/i, '')).split('.')[0].toUpperCase();
        const symbol = `${market}${rawCode}`;
        if (seen.has(symbol)) continue;
        const volume = numParse(fields[6]);
        const rawAmt = numParse(fields[37]);
        const amount = rawAmt !== null && rawAmt > 0 ? rawAmt : volume !== null ? price * volume : null;
        const pe = numParse(fields[39]);
        // Tencent field 45 stores total market cap in 100M currency units (亿元/亿港元/亿美元).
        const mcapYi = numParse(fields[45]);
        const marketCap = mcapYi !== null && mcapYi > 0 ? mcapYi * 1e8 : null;
        const inferred = inferGlobalSector(market, rawCode);
        const displayName = GLOBAL_ZH_NAMES[symbol] || clean(fields[1]) || rawCode;
        seen.set(symbol, {
          symbol,
          raw_code: rawCode,
          market,
          name: displayName,
          en_name: clean(fields[1]) || rawCode,
          exchange: market === 'hk' ? 'HKEX' : 'NASDAQ/NYSE',
          currency,
          value_currency: currency,
          volume_unit: 'share',
          amount_note: `腾讯直连(${currency})`,
          price,
          prev_close: prevClose,
          change_pct: Math.round(changePct * 100) / 100,
          volume,
          market_cap: marketCap,
          amount,
          market_cap_base: marketCap ?? undefined,
          amount_base: amount ?? 0,
          pe_ttm: pe,
          sector_key: inferred.key,
          sector: inferred.name,
          industry: inferred.name,
          source: 'tencent_mobile',
        });
      }
    }
    const rows = [...seen.values()];
    if (rows.length < 10) throw Error('腾讯外盘有效样本不足');
    if (fetcher === mobileCompatFetch) recordMobileCircuitSuccess(circuitKey);
    return rows;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    if (fetcher === mobileCompatFetch) recordMobileCircuitFailure(circuitKey, err);
    throw (err instanceof Error ? err : Error('腾讯外盘直连失败'));
  }
}

async function fetchSinaUsCoreMarket(fetcher: typeof fetch, signal?: AbortSignal): Promise<GlobalStockRow[]> {
  if (fetcher === mobileCompatFetch && isMobileCircuitOpen('sina_us_quotes')) {
    throw Error('sina_us_quotes 熔断冷却中');
  }
  const list = CORE_US_TICKERS.slice(0, 70).map((t) => `gb_${t.toLowerCase().replace('.', '$')}`);
  try {
    const text = await fetchWithTimeout(
      `https://hq.sinajs.cn/list=${list.join(',')}`,
      { headers: { Referer: 'https://finance.sina.com.cn/' } },
      fetcher,
      signal,
      9000,
      'gb18030'
    );
    const seen = new Map<string, GlobalStockRow>();
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line.startsWith('var hq_str_gb_') || !line.includes('="')) continue;
      const eqIdx = line.indexOf('="');
      const rawTag = line.slice('var hq_str_gb_'.length, eqIdx).replace('$', '.').toUpperCase();
      const parts = line.slice(eqIdx + 2).replace(/";?$/, '').split(',');
      if (parts.length < 15) continue;
      const price = numParse(parts[1]);
      const changePct = numParse(parts[2]);
      if (price === null || price <= 0 || changePct === null) continue;
      const symbol = `us${rawTag}`;
      if (seen.has(symbol)) continue;
      const prevClose = numParse(parts[26]) ?? (numParse(parts[4]) !== null ? price - numParse(parts[4])! : null);
      const volume = numParse(parts[10]);
      const marketCap = numParse(parts[12]);
      const amount = volume !== null ? price * volume : null;
      const pe = numParse(parts[13]);
      const inferred = inferGlobalSector('us', rawTag);
      seen.set(symbol, {
        symbol,
        raw_code: rawTag,
        market: 'us',
        name: GLOBAL_ZH_NAMES[symbol] || clean(parts[0]) || rawTag,
        en_name: clean(parts[0]) || rawTag,
        exchange: 'NASDAQ/NYSE',
        currency: 'USD',
        value_currency: 'USD',
        volume_unit: 'share',
        amount_note: '新浪直连估算(USD)',
        price,
        prev_close: prevClose,
        change_pct: Math.round(changePct * 100) / 100,
        volume,
        market_cap: marketCap,
        amount,
        market_cap_base: marketCap ?? undefined,
        amount_base: amount ?? 0,
        pe_ttm: pe,
        sector_key: inferred.key,
        sector: inferred.name,
        industry: inferred.name,
        source: 'sina_mobile',
      });
    }
    const rows = [...seen.values()];
    if (rows.length < 10) throw Error('新浪美股样本不足');
    if (fetcher === mobileCompatFetch) recordMobileCircuitSuccess('sina_us_quotes');
    return rows;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    if (fetcher === mobileCompatFetch) recordMobileCircuitFailure('sina_us_quotes', err);
    throw (err instanceof Error ? err : Error('新浪美股直连失败'));
  }
}

async function fetchNasdaqUsMarket(fetcher: typeof fetch, signal?: AbortSignal): Promise<GlobalStockRow[]> {
  if (fetcher === mobileCompatFetch && isMobileCircuitOpen('nasdaq_screener')) {
    throw Error('nasdaq_screener 熔断冷却中');
  }
  try {
    const payload = (await json(
      'https://api.nasdaq.com/api/screener/stocks?tableonly=true&limit=200&offset=0',
      { headers: { Accept: 'application/json', Referer: 'https://www.nasdaq.com/' } },
      fetcher,
      signal
    )) as { data?: { table?: { rows?: Array<Record<string, unknown>> } } };
    const rawRows = payload?.data?.table?.rows ?? [];
    const seen = new Map<string, GlobalStockRow>();
    for (const item of rawRows) {
      const rawSym = clean(item.symbol).toUpperCase();
      if (!rawSym || rawSym.includes('/') || rawSym.includes('^')) continue;
      const price = numParse(item.lastsale);
      const changePct = numParse(item.pctchange);
      if (price === null || price <= 0 || changePct === null) continue;
      const chgAbs = numParse(item.netchange);
      const prevClose = chgAbs !== null ? price - chgAbs : null;
      const marketCap = numParse(item.marketCap);
      const symbol = `us${rawSym}`;
      if (seen.has(symbol)) continue;
      const inferred = inferGlobalSector('us', rawSym);
      seen.set(symbol, {
        symbol,
        raw_code: rawSym,
        tv_symbol: `NASDAQ:${rawSym}`,
        market: 'us',
        name: GLOBAL_ZH_NAMES[symbol] || clean(item.name) || rawSym,
        en_name: clean(item.name) || rawSym,
        exchange: 'NASDAQ',
        currency: 'USD',
        value_currency: 'USD',
        volume_unit: 'share',
        price,
        prev_close: prevClose,
        change_pct: Math.round(changePct * 100) / 100,
        volume: null,
        market_cap: marketCap,
        amount: null,
        market_cap_base: marketCap ?? undefined,
        amount_base: 0,
        pe_ttm: null,
        sector_key: inferred.key,
        sector: inferred.name,
        industry: inferred.name,
        source: 'nasdaq_mobile',
      });
    }
    const rows = [...seen.values()];
    if (rows.length < 15) throw Error('Nasdaq 样本不足');
    if (fetcher === mobileCompatFetch) recordMobileCircuitSuccess('nasdaq_screener');
    return rows;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    if (fetcher === mobileCompatFetch) recordMobileCircuitFailure('nasdaq_screener', err);
    throw (err instanceof Error ? err : Error('Nasdaq 接口失败'));
  }
}

async function fetchNaverKoreaMarket(fetcher: typeof fetch, signal?: AbortSignal): Promise<GlobalStockRow[]> {
  if (fetcher === mobileCompatFetch && isMobileCircuitOpen('naver_kr')) {
    throw Error('naver_kr 熔断冷却中');
  }
  try {
    const [kospi, kosdaq] = await Promise.all([
      json('https://m.stock.naver.com/api/stocks/marketValue/KOSPI?page=1&pageSize=80', {}, fetcher, signal),
      json('https://m.stock.naver.com/api/stocks/marketValue/KOSDAQ?page=1&pageSize=40', {}, fetcher, signal),
    ]);
    const seen = new Map<string, GlobalStockRow>();
    const boards: Array<[unknown, 'kr' | 'kq', 'KRX' | 'KOSDAQ']> = [
      [kospi, 'kr', 'KRX'],
      [kosdaq, 'kq', 'KOSDAQ'],
    ];
    for (const [payload, prefix, exchange] of boards) {
      const stocks = (payload as { stocks?: Array<Record<string, unknown>> })?.stocks ?? [];
      for (const item of stocks) {
        const code = clean(item.itemCode);
        const price = numParse(item.closePrice);
        const changePct = numParse(item.fluctuationsRatio);
        if (!/^\d{6}$/.test(code) || price === null || price <= 0 || changePct === null) continue;
        const symbol = `${prefix}${code}`;
        if (seen.has(symbol)) continue;
        const mcap = (numParse(item.marketValue) ?? 0) * 1e8 || null;
        const amount = (numParse(item.accumulatedTradingValue) ?? 0) * 1e6 || null;
        const volume = numParse(item.accumulatedTradingVolume);
        const inferred = inferGlobalSector('kr', code);
        seen.set(symbol, {
          symbol,
          raw_code: code,
          tv_symbol: `${exchange}:${code}`,
          market: 'kr',
          name: GLOBAL_ZH_NAMES[symbol] || clean(item.stockName) || code,
          en_name: clean(item.stockName) || code,
          exchange,
          currency: 'KRW',
          value_currency: 'KRW',
          volume_unit: 'share',
          amount_note: '成交额(KRW)',
          price,
          prev_close: null,
          change_pct: Math.round(changePct * 100) / 100,
          volume,
          market_cap: mcap,
          amount,
          market_cap_base: mcap ?? undefined,
          amount_base: amount ?? 0,
          pe_ttm: null,
          sector_key: inferred.key,
          sector: inferred.name,
          industry: inferred.name,
          source: 'naver_mobile',
        });
      }
    }
    const rows = [...seen.values()];
    if (rows.length < 15) throw Error('Naver 韩股样本不足');
    if (fetcher === mobileCompatFetch) recordMobileCircuitSuccess('naver_kr');
    return rows;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    if (fetcher === mobileCompatFetch) recordMobileCircuitFailure('naver_kr', err);
    throw (err instanceof Error ? err : Error('韩股接口失败'));
  }
}

async function fetchTvMarketOverview(
  market: OuterMarketId,
  sort: GlobalSortBy,
  limit: number,
  fetcher: typeof fetch,
  signal?: AbortSignal
): Promise<{ snapshot: RawTvSnapshot; overview: GlobalMarketOverviewResponse }> {
  const circuitKey = `tradingview_${market}_scan`;
  if (fetcher === mobileCompatFetch && isMobileCircuitOpen(circuitKey)) {
    throw Error(`${circuitKey} 熔断冷却中`);
  }
  let byCap: unknown[], byAmount: unknown[], fx: unknown;
  try {
    [byCap, byAmount, fx] = await Promise.all([
      scan(market, 'market_cap_basic', 300, fetcher, signal),
      scan(market, 'Value.Traded', 150, fetcher, signal),
      market === 'eu' && !(fetcher === mobileCompatFetch && isMobileCircuitOpen('frankfurter'))
        ? json(FX_URL, {}, fetcher, signal)
            .then((res) => { if (fetcher === mobileCompatFetch) recordMobileCircuitSuccess('frankfurter'); return res; })
            .catch((err) => { if (fetcher === mobileCompatFetch) recordMobileCircuitFailure('frankfurter', err); return null; })
        : Promise.resolve(null),
    ]);
    if (fetcher === mobileCompatFetch) recordMobileCircuitSuccess(circuitKey);
  } catch (err) {
    if (fetcher === mobileCompatFetch && !(err instanceof Error && err.name === 'AbortError')) {
      recordMobileCircuitFailure(circuitKey, err);
    }
    throw err;
  }
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const snapshot: RawTvSnapshot = { kind: 'tv', fetchedAt: Date.now(), raw: [...byCap, ...byAmount], fx };
  const overview = build(market, snapshot, sort, limit, false);
  return { snapshot, overview };
}

function persistNormalizedSnapshot(market: OuterMarketId, mobileSource: string, rows: GlobalStockRow[], warnings: string[]): number {
  const fetchedAt = Date.now();
  const snap: NormalizedMarketSnapshot = {
    kind: 'normalized',
    fetchedAt,
    market,
    mobile_source: mobileSource,
    rows: rows.slice(0, 350),
    warnings,
  };
  memory.set(market, snap);
  try {
    const serialized = JSON.stringify(snap);
    if (serialized.length <= MAX_SNAPSHOT_CHARS) localStorage.setItem(key(market), serialized);
  } catch { /* public data persistence is optional */ }
  return fetchedAt;
}

export async function fetchIndependentGlobalOverview(
  market: OuterMarketId,
  sort: GlobalSortBy = 'market_cap',
  limit = 160,
  signal?: AbortSignal,
  force = false,
  fetcher: typeof fetch = mobileCompatFetch
): Promise<GlobalMarketOverviewResponse> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw Error('设备未联网');

  const current = memory.get(market);
  if (!force && current && Date.now() - current.fetchedAt < TTL) {
    if (validNormalizedSnapshot(current, market)) {
      return buildFromRows(market, current.rows, current.fetchedAt, current.mobile_source, current.warnings, sort, limit, false);
    }
    if (validTvSnapshot(current)) {
      return build(market, current, sort, limit, false);
    }
  }

  // A deliberate refresh must retry after the user changes Wi-Fi/VPN.
  if (force && fetcher === mobileCompatFetch) {
    resetMobileCircuitBreakers(`tradingview_${market}_scan`);
    if (market === 'eu') resetMobileCircuitBreakers('frankfurter');
    if (market === 'us' || market === 'hk') {
      resetMobileCircuitBreakers(`eastmoney_${market}_clist`);
      resetMobileCircuitBreakers(`tencent_${market}_quotes`);
    }
    if (market === 'us') { resetMobileCircuitBreakers('sina_us_quotes'); resetMobileCircuitBreakers('nasdaq_screener'); }
    if (market === 'kr') resetMobileCircuitBreakers('naver_kr');
  }
  let primaryError: unknown;
  try {
    const { snapshot, overview } = await fetchTvMarketOverview(market, sort, limit, fetcher, signal);
    memory.set(market, snapshot);
    try {
      const serialized = JSON.stringify(snapshot);
      if (serialized.length <= MAX_SNAPSHOT_CHARS) localStorage.setItem(key(market), serialized);
    } catch { /* public data persistence is optional */ }
    return overview;
  } catch (err) {
    if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) throw err;
    primaryError = err;
  }

  // Bounded fallback only; never replace a successful broad scan with a fixed pool.
  if (fetcher === mobileCompatFetch) {
    if (market === 'us') {
      const attempts: Array<{ name: string; mobileSource: string; warn: string[]; run: () => Promise<GlobalStockRow[]> }> = [
        { name: '东财美股', mobileSource: 'eastmoney_mobile', warn: ['数据源：东方财富美股实时行情（手机直连）。'], run: () => fetchEastmoneyClistMarket('us', fetcher, signal) },
        { name: '腾讯美股', mobileSource: 'tencent_mobile', warn: ['数据源：腾讯财经美股核心直连池（免代理）。'], run: () => fetchTencentCoreMarket('us', fetcher, signal) },
        { name: '新浪美股', mobileSource: 'sina_mobile', warn: ['数据源：新浪财经美股核心直连池（免代理）。'], run: () => fetchSinaUsCoreMarket(fetcher, signal) },
        { name: 'Nasdaq', mobileSource: 'nasdaq_mobile', warn: ['数据源：Nasdaq 公开行情列表。'], run: () => fetchNasdaqUsMarket(fetcher, signal) },
      ];
      for (const attempt of attempts) {
        try {
          const rows = await attempt.run();
          if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
          const fetchedAt = persistNormalizedSnapshot(market, attempt.mobileSource, rows, attempt.warn);
          return buildFromRows(market, rows, fetchedAt, attempt.mobileSource, attempt.warn, sort, limit, false);
        } catch (err) {
          if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) throw err;
        }
      }
    } else if (market === 'hk') {
      const attempts: Array<{ mobileSource: string; warn: string[]; run: () => Promise<GlobalStockRow[]> }> = [
        { mobileSource: 'eastmoney_mobile', warn: ['数据源：东方财富港股实时行情（手机直连）。'], run: () => fetchEastmoneyClistMarket('hk', fetcher, signal) },
        { mobileSource: 'tencent_mobile', warn: ['数据源：腾讯财经港股核心直连池（免代理）。'], run: () => fetchTencentCoreMarket('hk', fetcher, signal) },
      ];
      for (const attempt of attempts) {
        try {
          const rows = await attempt.run();
          if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
          const fetchedAt = persistNormalizedSnapshot(market, attempt.mobileSource, rows, attempt.warn);
          return buildFromRows(market, rows, fetchedAt, attempt.mobileSource, attempt.warn, sort, limit, false);
        } catch (err) {
          if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) throw err;
        }
      }
    } else if (market === 'kr') {
      try {
        const rows = await fetchNaverKoreaMarket(fetcher, signal);
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        const warn = ['数据源：Naver Finance 韩股榜单直连（已匹配中文简称）。'];
        const fetchedAt = persistNormalizedSnapshot(market, 'naver_mobile', rows, warn);
        return buildFromRows(market, rows, fetchedAt, 'naver_mobile', warn, sort, limit, false);
      } catch (err) {
        if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) throw err;
      }
    }
  }

  throw new Error(`手机公开行情暂不可用，请检查网络或系统代理后手动刷新：${primaryError instanceof Error ? primaryError.message : String(primaryError)}`);
}

export function readIndependentGlobalSnapshot(
  market: OuterMarketId,
  sort: GlobalSortBy,
  limit: number,
  fixtureOnly = false
): GlobalMarketOverviewResponse | null {
  void fixtureOnly;
  try {
    let raw: unknown = memory.get(market);
    if (!raw) {
      const text = localStorage.getItem(key(market));
      if (!text || text.length > MAX_SNAPSHOT_CHARS) return null;
      raw = JSON.parse(text);
    }
    if (validNormalizedSnapshot(raw, market)) {
      return buildFromRows(market, raw.rows, raw.fetchedAt, raw.mobile_source, raw.warnings, sort, limit, true);
    }
    if (!validTvSnapshot(raw)) return null;
    return build(market, raw, sort, limit, true);
  } catch {
    return null;
  }
}

export function independentBoardFromOverview(
  overview: GlobalMarketOverviewResponse,
  sectorKeyVal: string,
  limit: number
): GlobalBoardConstituentsResponse {
  const board = overview.sectors.find(s => s.board_code === sectorKeyVal);
  const items = overview.stocks.filter(s => s.sector_key === sectorKeyVal);
  if (!board || items.length !== board.constituent_count) throw Error('独立板块成分覆盖不完整');
  return {
    market: overview.market,
    sector_key: sectorKeyVal,
    sector_name: board.name,
    as_of_bj: overview.as_of_bj,
    session: overview.session,
    items: items.slice(0, Math.max(1, Math.min(500, limit))),
    total_count: items.length,
    stale: overview.stale,
    warnings: overview.warnings,
    research_only: true,
    execution_allowed: false,
  };
}

export function clearIndependentGlobalSnapshots(): void {
  memory.clear();
  for (const market of Object.keys(SPECS) as OuterMarketId[]) {
    try { localStorage.removeItem(key(market)); } catch { /* storage unavailable */ }
  }
}
