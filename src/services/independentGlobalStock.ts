/**
 * Independent read-only individual equity observations.
 * TradingView / Yahoo remain the primary sources; Tencent is a bounded
 * fallback for supported markets. No workstation credentials enter this layer.
 */
import type {
  GlobalChartBar,
  GlobalChartResponse,
  GlobalQuotesResponse,
  GlobalSearchResponse,
  GlobalStockRow,
  GlobalTimelinePoint,
  OuterMarketId,
} from './globalMarketsApi';
import { decodeIndependentStock, PUBLIC_STOCK_COLUMNS } from './independentGlobalMarket';
import { hasControlChar } from '@/utils/textSanitize';
import { mobileCompatFetch } from './mobileNativeHttp';
import {
  isMobileCircuitOpen,
  recordMobileCircuitFailure,
  recordMobileCircuitSuccess,
} from './mobileCircuitBreaker';
import { GLOBAL_ZH_NAMES } from './globalZhNames';

type Period = 'timeline' | 'daily' | 'weekly' | '5' | '15' | '30' | '60';
type Fetcher = typeof fetch;
interface SymbolSpec {
  canonical: string;
  market: OuterMarketId;
  yahoo: string;
  tv: string | null;
  raw: string;
}

const SUFFIX_EX: Record<string, string> = {
  DE: 'XETR',
  L: 'LSE',
  SW: 'SIX',
  AS: 'EURONEXT',
  PA: 'EURONEXT',
  BR: 'EURONEXT',
  LS: 'EURONEXT',
  IR: 'EURONEXT',
  MI: 'EURONEXT',
  OL: 'EURONEXT',
};
const EXCHANGES = ['NASDAQ', 'NYSE', 'AMEX', 'HKEX', 'TSE', 'KRX', 'KOSDAQ', 'XETR', 'EURONEXT', 'LSE', 'SIX'];
const CHART_PARAMS: Record<Period, [string, string]> = {
  timeline: ['1m', '1d'],
  daily: ['1d', '1y'],
  weekly: ['1wk', '5y'],
  '5': ['5m', '5d'],
  '15': ['15m', '5d'],
  '30': ['30m', '1mo'],
  '60': ['60m', '1mo'],
};

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const positive = (x: unknown): x is number => finite(x) && x > 0;
const numStr = (x: unknown): number | null => {
  if (typeof x === 'number') return Number.isFinite(x) ? x : null;
  if (typeof x !== 'string') return null;
  const n = Number(x.trim());
  return Number.isFinite(n) ? n : null;
};

export function parseIndependentSymbol(input: string): SymbolSpec | null {
  const m = /^(hk|us|jp|kr|kq|eu)([A-Za-z0-9][A-Za-z0-9.-]{0,22})$/i.exec(input.trim());
  if (!m) return null;
  const p = m[1].toLowerCase();
  const raw = m[2].toUpperCase();
  if (p === 'hk') {
    if (!/^\d{1,5}$/.test(raw) || Number(raw) <= 0) return null;
    const digits = String(Number(raw));
    return { canonical: 'hk' + digits.padStart(5, '0'), market: 'hk', yahoo: digits.padStart(4, '0') + '.HK', tv: 'HKEX:' + digits, raw: digits };
  }
  if (p === 'jp') {
    if (!/^[0-9]{3}[0-9A-Z]$/.test(raw)) return null;
    return { canonical: 'jp' + raw, market: 'jp', yahoo: raw + '.T', tv: 'TSE:' + raw, raw };
  }
  if (p === 'kr' || p === 'kq') {
    if (!/^\d{6}$/.test(raw)) return null;
    return { canonical: p + raw, market: 'kr', yahoo: raw + (p === 'kr' ? '.KS' : '.KQ'), tv: (p === 'kr' ? 'KRX:' : 'KOSDAQ:') + raw, raw };
  }
  if (p === 'us') {
    if (!/^[A-Z][A-Z0-9]{0,9}(?:[.-][A-Z0-9]{1,4})?$/.test(raw)) return null;
    const ticker = raw.replace('-', '.');
    return { canonical: 'us' + ticker, market: 'us', yahoo: ticker.replace('.', '-'), tv: null, raw: ticker };
  }
  const dot = raw.lastIndexOf('.');
  const name = raw.slice(0, dot);
  const suffix = raw.slice(dot + 1);
  const exchange = SUFFIX_EX[suffix];
  if (dot <= 0 || !exchange || !/^[A-Z0-9][A-Z0-9.-]{0,15}$/.test(name)) return null;
  return { canonical: 'eu' + raw, market: 'eu', yahoo: raw, tv: exchange + ':' + name, raw: name };
}

function abortCheck(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
}

async function fetchText(
  url: string,
  init: RequestInit,
  circuitKey: string,
  signal?: AbortSignal,
  fetcher: Fetcher = mobileCompatFetch,
  encoding: 'utf-8' | 'gb18030' = 'utf-8'
): Promise<string> {
  abortCheck(signal);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw Error('手机网络不可用');
  if (fetcher === mobileCompatFetch && isMobileCircuitOpen(circuitKey)) throw Error(`公共行情源(${circuitKey})熔断冷却中`);
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, 12000);
  try {
    const response = await fetcher(url, { ...init, credentials: 'omit', redirect: 'error', signal: controller.signal });
    if (!response.ok) throw Error('公开数据接口 HTTP ' + response.status);
    let body: string;
    if (encoding === 'gb18030') {
      const buf = await response.arrayBuffer();
      if (buf.byteLength > 2_000_000) throw Error('公开数据响应大小异常');
      body = new TextDecoder('gb18030').decode(buf);
    } else {
      body = await response.text();
      if (!body || body.length > 2_000_000) throw Error('公开数据响应大小异常');
    }
    abortCheck(signal);
    if (fetcher === mobileCompatFetch) recordMobileCircuitSuccess(circuitKey);
    return body;
  } catch (err) {
    if (fetcher === mobileCompatFetch && !(err instanceof Error && err.name === 'AbortError')) {
      recordMobileCircuitFailure(circuitKey, err);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

async function getJson(
  url: string,
  init: RequestInit,
  signal?: AbortSignal,
  fetcher: Fetcher = mobileCompatFetch,
  circuitKeyOverride?: string
): Promise<unknown> {
  const host = circuitKeyOverride ?? (url.includes('yahoo.com') ? 'yahoo_chart' : 'tradingview_quote_scan');
  const body = await fetchText(url, init, host, signal, fetcher, 'utf-8');
  return JSON.parse(body);
}

async function scan(
  region: 'global' | 'america',
  body: Record<string, unknown>,
  signal?: AbortSignal,
  fetcher?: Fetcher,
  circuitKey?: string
) {
  const value = await getJson(
    'https://scanner.tradingview.com/' + region + '/scan',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, columns: PUBLIC_STOCK_COLUMNS, options: { lang: 'zh' } }) },
    signal,
    fetcher,
    circuitKey
  );
  const rows = (value as { data?: unknown })?.data;
  if (!Array.isArray(rows) || rows.length > 200) throw Error('公开行情格式或数量异常');
  return rows.map(decodeIndependentStock).filter((r): r is GlobalStockRow => r !== null);
}

const quoteWarnings = ['手机直接获取公开报价，可能延迟；非交易所实时保证。'];

async function fetchTencentQuotesDirect(
  specs: SymbolSpec[],
  signal?: AbortSignal,
  fetcher: Fetcher = mobileCompatFetch
): Promise<GlobalStockRow[]> {
  const targets = specs.filter((s) => s.market === 'hk' || s.market === 'us');
  if (targets.length === 0) return [];
  const tencentCodes = targets.map((s) => (s.market === 'hk' ? s.canonical : `us${s.raw}`));
  const circuitKey = targets.every((s) => s.market === 'hk') ? 'tencent_hk_quotes' : 'tencent_us_quotes';
  const text = await fetchText(
    `https://qt.gtimg.cn/q=${tencentCodes.join(',')}`,
    { headers: { Referer: 'https://gu.qq.com/' } },
    circuitKey,
    signal,
    fetcher,
    'gb18030'
  );
  const out: GlobalStockRow[] = [];
  for (const rawLine of text.split(';')) {
    const line = rawLine.trim();
    if (!line.startsWith('v_') || !line.includes('="')) continue;
    const eqIdx = line.indexOf('="');
    const varSym = line.slice(2, eqIdx).trim();
    const fields = line.slice(eqIdx + 2).replace(/"$/, '').split('~');
    if (fields.length < 34) continue;
    const price = numStr(fields[3]);
    const prevClose = numStr(fields[4]);
    const changePct = numStr(fields[32]);
    if (price === null || price <= 0 || changePct === null) continue;
    const isHk = varSym.toLowerCase().startsWith('hk');
    const canonical = isHk
      ? `hk${varSym.slice(2).padStart(5, '0')}`
      : `us${(fields[2] || varSym.slice(2)).split('.')[0].toUpperCase()}`;
    const matched = targets.find((s) => s.canonical === canonical);
    if (!matched) continue;
    out.push({
      symbol: matched.canonical,
      raw_code: matched.raw,
      market: matched.market,
      name: GLOBAL_ZH_NAMES[matched.canonical] || fields[1]?.trim() || matched.raw,
      en_name: fields[1]?.trim() || matched.raw,
      exchange: matched.market === 'hk' ? 'HKEX' : 'NASDAQ/NYSE',
      currency: matched.market === 'hk' ? 'HKD' : 'USD',
      value_currency: matched.market === 'hk' ? 'HKD' : 'USD',
      volume_unit: 'share',
      price,
      prev_close: prevClose,
      change_pct: Math.round(changePct * 100) / 100,
      volume: numStr(fields[6]),
      market_cap: null,
      amount: null,
      pe_ttm: numStr(fields[39]),
      sector_key: 'other',
      sector: matched.market === 'hk' ? '港股' : '美股',
      industry: matched.market === 'hk' ? '港股' : '美股',
      source: 'tencent_mobile_quote',
    });
  }
  return out;
}

export async function fetchIndependentGlobalQuotes(
  symbols: string[],
  signal?: AbortSignal,
  fetcher?: Fetcher
): Promise<GlobalQuotesResponse> {
  abortCheck(signal);
  const unique = [...new Set(symbols.map(s => s.trim()).filter(Boolean))];
  if (unique.length > 100) throw Error('单次独立查询最多100个标的');
  const specs = unique.map(parseIndependentSymbol).filter((s): s is SymbolSpec => s !== null);
  if (!specs.length) {
    return { items: [], count: 0, warnings: unique.length ? ['未支持的标的代码'] : [], research_only: true, execution_allowed: false };
  }
  const bySymbol = new Map<string, GlobalStockRow>();
  const warnings = [...quoteWarnings];
  const isRuntimeTransport = !fetcher || fetcher === mobileCompatFetch;

  const chunks: SymbolSpec[][] = [];
  for (let i = 0; i < specs.length; i += 25) chunks.push(specs.slice(i, i + 25));
  for (const chunk of chunks) {
    const tv = chunk.filter(s => s.tv).map(s => s.tv!);
    const us = chunk.filter(s => s.market === 'us').map(s => s.raw);
    const requests: Promise<GlobalStockRow[]>[] = [];
    if (tv.length) requests.push(scan('global', { symbols: { tickers: [...new Set(tv)] } }, signal, fetcher, 'tradingview_quote_scan'));
    if (us.length) {
      requests.push(
        scan(
          'america',
          {
            filter: [
              { left: 'exchange', operation: 'in_range', right: ['NASDAQ', 'NYSE', 'AMEX'] },
              { left: 'name', operation: 'in_range', right: [...new Set(us)] },
              { left: 'type', operation: 'in_range', right: ['stock', 'dr'] },
            ],
            range: [0, 100],
          },
          signal,
          fetcher,
          'tradingview_quote_scan'
        )
      );
    }
    for (const result of await Promise.allSettled(requests)) {
      abortCheck(signal);
      if (result.status === 'rejected') { warnings.push('部分公开报价请求失败'); continue; }
      for (const row of result.value) {
        const requested = chunk.find(s => s.canonical === row.symbol && (!s.tv || s.tv === row.tv_symbol));
        if (!requested) continue;
        const old = bySymbol.get(row.symbol);
        if (old && old.tv_symbol !== row.tv_symbol) {
          bySymbol.delete(row.symbol);
          warnings.push('存在交易所身份冲突：' + row.symbol);
          continue;
        }
        bySymbol.set(row.symbol, { ...row, source: 'tradingview_mobile_quote' });
      }
    }
  }
  if (isRuntimeTransport) {
    const missing = specs.filter(s => (s.market === 'hk' || s.market === 'us') && !bySymbol.has(s.canonical));
    if (missing.length) {
      try {
        for (const row of await fetchTencentQuotesDirect(missing, signal, fetcher ?? mobileCompatFetch)) {
          if (!bySymbol.has(row.symbol)) bySymbol.set(row.symbol, row);
        }
      } catch (err) {
        if (signal?.aborted) throw err;
      }
    }
  }
  const items = [...new Set(specs.map(s => s.canonical))].flatMap(s => bySymbol.has(s) ? [bySymbol.get(s)!] : []);
  if (!items.length) throw Error('公开报价未返回任何已核验标的');
  if (items.length < unique.length) warnings.push('仅取得 ' + items.length + '/' + unique.length + ' 个标的；其余未返回或未通过身份核验。');
  return { items, count: items.length, warnings, research_only: true, execution_allowed: false };
}

function decodeUnicodeEscapes(raw: string): string {
  return raw.replace(/\\u([0-9a-fA-F]{4})/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
}

async function searchTencentSmartbox(
  q: string,
  limit: number,
  signal?: AbortSignal,
  fetcher: Fetcher = mobileCompatFetch
): Promise<GlobalSearchResponse['items']> {
  const url = `https://smartbox.gtimg.cn/s3/?v=2&t=all&q=${encodeURIComponent(q)}`;
  const text = await fetchText(url, { headers: { Referer: 'https://gu.qq.com/' } }, 'tencent_smartbox', signal, fetcher, 'utf-8');
  const match = /v_hint="([^"]*)"/.exec(text);
  const raw = match?.[1] ?? '';
  if (!raw || raw === 'N') return [];
  const items: GlobalSearchResponse['items'] = [];
  const seen = new Set<string>();
  for (const entry of raw.split('^')) {
    if (!entry) continue;
    const parts = entry.split('~');
    const marketCode = (parts[0] || '').toLowerCase();
    const rawSym = (parts[1] || '').trim();
    const name = decodeUnicodeEscapes(parts[2] || '').trim();
    const itemType = (parts[4] || '').toUpperCase();
    if (!rawSym || !['hk', 'us'].includes(marketCode)) continue;
    if (itemType && !itemType.startsWith('GP') && !itemType.includes('STOCK')) continue;
    const bare = rawSym.split('.')[0].toUpperCase();
    const symbol = marketCode === 'hk'
      ? (/^\d{1,5}$/.test(bare) ? 'hk' + bare.padStart(5, '0') : '')
      : `us${bare}`;
    if (!symbol || seen.has(symbol)) continue;
    seen.add(symbol);
    items.push({
      symbol,
      raw_code: bare,
      market: marketCode as OuterMarketId,
      name: GLOBAL_ZH_NAMES[symbol] || name || bare,
      en_name: name || bare,
      currency: marketCode === 'hk' ? 'HKD' : 'USD',
      sector: marketCode === 'hk' ? '港股' : '美股',
    });
    if (items.length >= limit) break;
  }
  return items;
}

export async function searchIndependentGlobalSymbols(
  query: string,
  limit = 12,
  signal?: AbortSignal,
  fetcher?: Fetcher
): Promise<GlobalSearchResponse> {
  abortCheck(signal);
  const q = query.trim();
  const n = Math.max(1, Math.min(30, Math.trunc(limit) || 12));
  if (!q) return { items: [], count: 0, research_only: true, execution_allowed: false };
  if (q.length > 80 || hasControlChar(q)) throw Error('搜索词无效');
  const spec = parseIndependentSymbol(q);
  if (spec) {
    const data = await fetchIndependentGlobalQuotes([spec.canonical], signal, fetcher);
    return { items: data.items, count: data.count, research_only: true, execution_allowed: false };
  }

  const isRuntimeTransport = !fetcher || fetcher === mobileCompatFetch;
  const filters = [{ left: 'exchange', operation: 'in_range', right: EXCHANGES }, { left: 'type', operation: 'in_range', right: ['stock', 'dr'] }];
  const requests = ['name', 'description'].map(col =>
    scan(
      'global',
      { filter: [...filters, { left: col, operation: 'match', right: q }], sort: { sortBy: 'market_cap_basic', sortOrder: 'desc' }, range: [0, n] },
      signal,
      fetcher,
      'tradingview_search_scan'
    )
  );
  const results = await Promise.allSettled(requests);
  abortCheck(signal);
  const allFailed = results.every(r => r.status === 'rejected');
  const found = new Map<string, GlobalStockRow>();
  const queryLower = q.toLowerCase();
  for (const result of results) {
    if (result.status === 'fulfilled') {
      for (const row of result.value) {
        if ([row.raw_code, row.name, row.en_name, row.symbol].some(v => v.toLowerCase().includes(queryLower)) && !found.has(row.symbol)) {
          found.set(row.symbol, row);
        }
      }
    }
  }
  const items = [...found.values()]
    .sort((a, b) => Number(b.raw_code.toLowerCase() === queryLower) - Number(a.raw_code.toLowerCase() === queryLower))
    .slice(0, n);
  if (isRuntimeTransport && items.length === 0) {
    try {
      const fallback = await searchTencentSmartbox(q, n, signal, fetcher ?? mobileCompatFetch);
      if (fallback.length) return { items: fallback, count: fallback.length, research_only: true, execution_allowed: false };
    } catch (err) { if (signal?.aborted) throw err; }
  }
  if (allFailed) throw Error('公开搜索请求失败，请检查手机网络或系统代理');
  return { items, count: items.length, research_only: true, execution_allowed: false };
}

type RawChart = { meta?: Record<string, unknown>; timestamp?: unknown[]; indicators?: { quote?: Array<Record<string, unknown[]>> } };
const round = (n: number) => Math.round(n * 1e6) / 1e6;
const ma = (values: number[], i: number, n: number) => (i + 1 < n ? null : round(values.slice(i + 1 - n, i + 1).reduce((s, v) => s + v, 0) / n));

export function decodeIndependentChart(spec: SymbolSpec, period: Period, raw: unknown): GlobalChartResponse {
  const x = raw as RawChart;
  const meta = x?.meta;
  if (!meta || typeof meta.symbol !== 'string' || meta.symbol.toUpperCase() !== spec.yahoo.toUpperCase()) {
    throw Error('图表标的身份不一致');
  }
  const currency = meta.currency === 'GBp' || meta.currency === 'GBX' ? 'GBX' : meta.currency;
  const tz = meta.exchangeTimezoneName;
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency) || typeof tz !== 'string' || tz.length > 64) {
    throw Error('图表币种或交易时区无效');
  }
  const fmt = new Intl.DateTimeFormat('sv-SE', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const timestamps = x.timestamp;
  const quote = x.indicators?.quote?.[0];
  if (!Array.isArray(timestamps) || timestamps.length > 20000 || !quote) throw Error('图表数据格式无效');
  const records: { date: string; time: string; price: number; open: unknown; high: unknown; low: unknown; volume: number }[] = [];
  let last = 0, skipped = 0;
  for (let i = 0; i < timestamps.length; i++) {
    const t = timestamps[i], price = quote.close?.[i], volume = quote.volume?.[i];
    if (!finite(t) || t <= last || t > Date.now() / 1000 + 86400 || !positive(price) || !finite(volume) || volume < 0) { skipped++; continue; }
    last = t;
    const datetime = fmt.format(new Date(t * 1000));
    records.push({ date: datetime.slice(0, 10), time: datetime.slice(11, 16), price, open: quote.open?.[i], high: quote.high?.[i], low: quote.low?.[i], volume });
  }
  if (!records.length) throw Error('图表未返回有效价格与成交量');
  const warnings = ['手机直接获取 Yahoo Finance 公开图表，可能延迟；原始报价币种及交易所时区。'];
  const base = { symbol: spec.canonical, market: spec.market, currency, exchange_tz: tz, period, source: 'yahoo_mobile_chart', stale: false, warnings, research_only: true, execution_allowed: false };
  if (period === 'timeline') {
    const date = records.at(-1)!.date;
    let pv = 0, v = 0;
    const data: GlobalTimelinePoint[] = records.filter(r => r.date === date).map(r => {
      pv += r.price * r.volume; v += r.volume;
      return { time: r.time, price: round(r.price), avgPrice: round(v > 0 ? pv / v : r.price), volume: r.volume };
    });
    const prevClose = positive(meta.chartPreviousClose) ? meta.chartPreviousClose : positive(meta.previousClose) ? meta.previousClose : null;
    if (skipped) warnings.push('已跳过 ' + skipped + ' 条无效记录。');
    warnings.push('分时均价按有效分钟成交量近似加权。');
    return { ...base, date, prevClose, data };
  }
  const bars: GlobalChartBar[] = [], closes: number[] = [];
  for (const r of records) {
    if (!positive(r.open) || !positive(r.high) || !positive(r.low) || r.high < Math.max(r.open, r.price, r.low) || r.low > Math.min(r.open, r.price)) { skipped++; continue; }
    closes.push(r.price);
    const i = closes.length - 1;
    const date = period === 'daily' || period === 'weekly' ? r.date : r.date + ' ' + r.time;
    bars.push({ date, time: date, open: round(r.open), close: round(r.price), high: round(r.high), low: round(r.low), volume: r.volume, ma: { ma5: ma(closes, i, 5), ma10: ma(closes, i, 10), ma20: ma(closes, i, 20) } });
  }
  if (!bars.length) throw Error('图表未返回有效 OHLC');
  if (skipped) warnings.push('已跳过 ' + skipped + ' 条无效记录。');
  return { ...base, bars };
}

function formatYmd(raw: string): string {
  const s = raw.trim();
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  return s;
}

async function fetchTencentGlobalChart(
  spec: SymbolSpec,
  period: Period,
  signal?: AbortSignal,
  fetcher: Fetcher = mobileCompatFetch
): Promise<GlobalChartResponse> {
  if (spec.market !== 'hk' && spec.market !== 'us') {
    throw Error('腾讯图表仅覆盖港美股');
  }
  const currency = spec.market === 'hk' ? 'HKD' : 'USD';
  const tz = spec.market === 'hk' ? 'Asia/Hong_Kong' : 'America/New_York';
  const candidates = spec.market === 'hk'
    ? [spec.canonical]
    : [`us${spec.raw}.OQ`, `us${spec.raw}.N`, `us${spec.raw}`];

  if (period === 'timeline') {
    let lastErr: unknown;
    for (const txCode of candidates) {
      try {
        const url = `https://web.ifzq.gtimg.cn/appstock/app/day/query?code=${encodeURIComponent(txCode)}`;
        const payload = (await getJson(url, { headers: { Referer: 'https://gu.qq.com/' } }, signal, fetcher, 'tencent_chart')) as {
          code?: number;
          data?: Record<string, { data?: Array<{ date?: string; prec?: string; data?: string[] }> }>;
        };
        const dayEntries = payload?.data?.[txCode]?.data;
        const latest = Array.isArray(dayEntries) ? dayEntries[dayEntries.length - 1] : undefined;
        const rawLines = latest?.data;
        if (!latest || !Array.isArray(rawLines) || rawLines.length === 0) continue;

        const data: GlobalTimelinePoint[] = [];
        let prevCumVol = 0;
        for (const row of rawLines) {
          const parts = String(row).trim().split(/\s+/);
          if (parts.length < 3) continue;
          const hhmm = parts[0];
          const price = numStr(parts[1]);
          const cumVol = numStr(parts[2]);
          const cumAmt = parts.length >= 4 ? numStr(parts[3]) : null;
          if (!/^\d{4}$/.test(hhmm) || price === null || price <= 0 || cumVol === null || cumVol < 0) continue;
          const deltaVol = Math.max(0, cumVol - prevCumVol);
          prevCumVol = Math.max(prevCumVol, cumVol);
          const avgPrice = cumAmt !== null && cumVol > 0 ? round(cumAmt / cumVol) : round(price);
          data.push({
            time: `${hhmm.slice(0, 2)}:${hhmm.slice(2, 4)}`,
            price: round(price),
            avgPrice,
            volume: deltaVol,
          });
        }
        if (data.length === 0) continue;
        const prevClose = numStr(latest.prec);
        return {
          symbol: spec.canonical,
          market: spec.market,
          currency,
          exchange_tz: tz,
          date: formatYmd(String(latest.date ?? '')),
          prevClose,
          period,
          data,
          source: 'tencent_mobile_chart',
          stale: false,
          warnings: ['手机直连腾讯港美分时行情（免代理）。'],
          research_only: true,
          execution_allowed: false,
        };
      } catch (err) {
        if (signal?.aborted) throw err;
        lastErr = err;
      }
    }
    throw (lastErr instanceof Error ? lastErr : Error('腾讯分时接口未返回有效数据'));
  }

  if (period !== 'daily' && period !== 'weekly') {
    throw Error('腾讯图表备源仅支持分时与日/周 K 线');
  }
  const tPeriod = period === 'daily' ? 'day' : 'week';
  const limit = period === 'daily' ? 260 : 160;
  const endpoint = spec.market === 'hk'
    ? 'https://proxy.finance.qq.com/ifzqgtimg/appstock/app/hkfqkline/get'
    : 'https://proxy.finance.qq.com/ifzqgtimg/appstock/app/newfqkline/get';

  let lastErr: unknown;
  for (const txCode of candidates) {
    try {
      const url = `${endpoint}?param=${encodeURIComponent(`${txCode},${tPeriod},,,${limit},qfq`)}`;
      const payload = (await getJson(url, { headers: { Referer: 'https://gu.qq.com/' } }, signal, fetcher, 'tencent_chart')) as {
        data?: Record<string, Record<string, unknown[]>>;
      };
      const node = payload?.data?.[txCode];
      const rawRows = (node?.[`qfq${tPeriod}`] ?? node?.[tPeriod]) as unknown[] | undefined;
      if (!Array.isArray(rawRows) || rawRows.length === 0) continue;
      const bars: GlobalChartBar[] = [];
      const closes: number[] = [];
      for (const row of rawRows) {
        if (!Array.isArray(row) || row.length < 5) continue;
        const dt = String(row[0] ?? '').slice(0, 10);
        const o = numStr(row[1]);
        const c = numStr(row[2]);
        const h = numStr(row[3]);
        const l = numStr(row[4]);
        const v = row.length > 5 ? (numStr(row[5]) ?? 0) : 0;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dt) || o === null || c === null || o <= 0 || c <= 0) continue;
        closes.push(c);
        const i = closes.length - 1;
        bars.push({
          date: dt,
          time: dt,
          open: round(o),
          close: round(c),
          high: round(h ?? Math.max(o, c)),
          low: round(l ?? Math.min(o, c)),
          volume: v,
          ma: {
            ma5: ma(closes, i, 5),
            ma10: ma(closes, i, 10),
            ma20: ma(closes, i, 20),
          },
        });
      }
      if (bars.length === 0) continue;
      return {
        symbol: spec.canonical,
        market: spec.market,
        currency,
        exchange_tz: tz,
        period,
        bars,
        source: 'tencent_mobile_chart',
        stale: false,
        warnings: ['手机直连腾讯港美前复权 K 线（免代理）。'],
        research_only: true,
        execution_allowed: false,
      };
    } catch (err) {
      if (signal?.aborted) throw err;
      lastErr = err;
    }
  }
  throw (lastErr instanceof Error ? lastErr : Error('腾讯 K 线接口未返回有效数据'));
}

async function fetchYahooChartDirect(
  spec: SymbolSpec,
  period: Period,
  signal?: AbortSignal,
  fetcher?: Fetcher
): Promise<GlobalChartResponse> {
  const [interval, range] = CHART_PARAMS[period];
  const url = 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(spec.yahoo) + '?' + new URLSearchParams({ interval, range });
  const value = (await getJson(url, {}, signal, fetcher, 'yahoo_chart')) as { chart?: { result?: unknown[]; error?: unknown } };
  if (value?.chart?.error || !value?.chart?.result?.length) throw Error('公开图表源未返回该标的');
  return decodeIndependentChart(spec, period, value.chart.result[0]);
}

export async function fetchIndependentGlobalChart(
  symbol: string,
  period: Period,
  signal?: AbortSignal,
  fetcher?: Fetcher
): Promise<GlobalChartResponse> {
  const spec = parseIndependentSymbol(symbol);
  if (!spec || !CHART_PARAMS[period]) throw Error('未支持的独立图表标的或周期');

  try {
    return await fetchYahooChartDirect(spec, period, signal, fetcher);
  } catch (yahooErr) {
    if (signal?.aborted) throw yahooErr;
    if ((spec.market === 'hk' || spec.market === 'us') && (period === 'timeline' || period === 'daily' || period === 'weekly')) {
      return fetchTencentGlobalChart(spec, period, signal, fetcher ?? mobileCompatFetch);
    }
    throw yahooErr;
  }
}
