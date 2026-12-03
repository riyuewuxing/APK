/**
 * Lightweight A-share market breadth & Top-20 rankings for mobile Dashboard.
 * Fetches summary statistics + paginated Top-20 rankings in a few light HTTP requests
 * instead of pulling all ~5,000 A-share quotes on startup.
 */

import { nativeFetchJson, nativeFetchText } from './mobileNativeHttp';
import {
  isMobileCircuitOpen,
  recordMobileCircuitFailure,
  recordMobileCircuitSuccess,
} from './mobileCircuitBreaker';

export const CN_BREADTH_STORAGE_KEY = 'public-market-v1:cn-breadth';
const BREADTH_TTL_MS = 45_000;
const MAX_SNAPSHOT_CHARS = 256 * 1024;
const EM_FS = 'm:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23,m:0+t:81+s:2048';
const EM_HEADERS = { Referer: 'https://quote.eastmoney.com/', 'User-Agent': 'Mozilla/5.0' };
const SINA_HEADERS = { Referer: 'https://finance.sina.com.cn/', 'User-Agent': 'Mozilla/5.0' };

export interface MobileMarketBreadthSummary {
  riseCount: number | null;
  fallCount: number | null;
  flatCount: number | null;
  limitUpCount: number | null;
  limitDownCount: number | null;
  totalAmount: number | null; // 万元
  riseFallCovered: number;
  amountCovered: number;
  totalCount: number;
}

export interface MobileBreadthRankRow {
  code: string;
  name: string;
  price: number | null;
  change: number | null;
  changePercent: number;
  amount: number | null; // 万元
  turnoverRate: number | null;
}

export interface MobileMarketBreadthPayload {
  summary: MobileMarketBreadthSummary;
  rankings: {
    rise: MobileBreadthRankRow[];
    fall: MobileBreadthRankRow[];
    amount: MobileBreadthRankRow[];
    turnover: MobileBreadthRankRow[];
  };
  source: string;
  retrievedAt: number;
  asOfBj: string;
  stale: boolean;
}

function safeNum(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const trimmed = v.trim();
  if (!trimmed || trimmed === '-' || trimmed === '--') return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

function prefixedCode(rawCode: string, marketFlag?: unknown): string {
  const code = rawCode.trim();
  if (/^(sh|sz|bj)\d{6}$/i.test(code)) return code.toLowerCase();
  if (marketFlag === 1 || marketFlag === '1') return `sh${code}`;
  if (/^(4|8|92)/.test(code)) return `bj${code}`;
  if (/^6/.test(code)) return `sh${code}`;
  return `sz${code}`;
}

function getBjCompactDate(nowUtc: Date): string {
  const bj = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(nowUtc);
  return bj.replace(/-/g, '');
}

function formatBjTime(ms: number): string {
  return new Date(ms).toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' });
}

interface EmClistResponse {
  data?: {
    total?: number;
    diff?: Array<Record<string, unknown>>;
  };
}

function parseEmRankRows(data: EmClistResponse | undefined): { total: number | null; rows: MobileBreadthRankRow[] } {
  const diff = Array.isArray(data?.data?.diff) ? data.data.diff : [];
  const total = safeNum(data?.data?.total);
  const rows: MobileBreadthRankRow[] = [];
  for (const r of diff) {
    const rawCode = typeof r.f12 === 'string' ? r.f12.trim() : '';
    const name = typeof r.f14 === 'string' ? r.f14.trim() : '';
    const changePercent = safeNum(r.f3);
    if (!/^\d{6}$/.test(rawCode) || !name || changePercent === null) continue;
    const rawAmount = safeNum(r.f6);
    rows.push({
      code: prefixedCode(rawCode, r.f13),
      name,
      price: safeNum(r.f2),
      change: safeNum(r.f4),
      changePercent,
      amount: rawAmount !== null && rawAmount >= 0 ? rawAmount / 10000 : null,
      turnoverRate: safeNum(r.f8),
    });
  }
  return { total, rows };
}

async function fetchEmRankSafe(
  fid: 'f3' | 'f6' | 'f8',
  po: '1' | '0',
  signal?: AbortSignal,
  fetcher?: typeof fetch
): Promise<{ total: number | null; rows: MobileBreadthRankRow[] } | null> {
  const qs = new URLSearchParams({
    pn: '1',
    pz: '20',
    po,
    np: '1',
    ut: 'bd1d9ddb04089700cf9c27f6f7426281',
    fltt: '2',
    invt: '2',
    fid,
    fs: EM_FS,
    fields: 'f12,f13,f14,f2,f3,f4,f6,f8',
  });
  try {
    const { data } = await nativeFetchJson<EmClistResponse>(
      `https://push2.eastmoney.com/api/qt/clist/get?${qs.toString()}`,
      { headers: EM_HEADERS, timeoutMs: 8000, signal, fetcher }
    );
    return parseEmRankRows(data);
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    return null;
  }
}

async function fetchSinaRankSet(
  signal?: AbortSignal,
  fetcher?: typeof fetch
): Promise<{
  rankings: MobileMarketBreadthPayload['rankings'];
  totalCount: number | null;
} | null> {
  const base = 'https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/';
  const mkUrl = (sort: string, asc: '0' | '1') =>
    `${base}Market_Center.getHQNodeData?${new URLSearchParams({
      page: '1',
      num: '20',
      sort,
      asc,
      node: 'hs_a',
      _s_r_a: 'init',
    }).toString()}`;

  try {
    const [riseRes, fallRes, amtRes, turnRes, countRes] = await Promise.all([
      nativeFetchJson<unknown>(mkUrl('changepercent', '0'), { headers: SINA_HEADERS, timeoutMs: 8000, signal, fetcher }),
      nativeFetchJson<unknown>(mkUrl('changepercent', '1'), { headers: SINA_HEADERS, timeoutMs: 8000, signal, fetcher }),
      nativeFetchJson<unknown>(mkUrl('amount', '0'), { headers: SINA_HEADERS, timeoutMs: 8000, signal, fetcher }),
      nativeFetchJson<unknown>(mkUrl('turnoverratio', '0'), { headers: SINA_HEADERS, timeoutMs: 8000, signal, fetcher }),
      nativeFetchJson<unknown>(`${base}Market_Center.getHQNodeStockCount?node=hs_a`, {
        headers: SINA_HEADERS,
        timeoutMs: 6000,
        signal,
        fetcher,
      }).catch(() => ({ data: null })),
    ]);

    const riseRows = parseSinaRankRows(riseRes.data);
    if (riseRows.length === 0) return null;
    return {
      rankings: {
        rise: riseRows,
        fall: parseSinaRankRows(fallRes.data),
        amount: parseSinaRankRows(amtRes.data),
        turnover: parseSinaRankRows(turnRes.data),
      },
      totalCount: safeNum(countRes.data),
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    return null;
  }
}

async function fetchEmPoolCount(
  kind: 'zt' | 'dt',
  bjDate: string,
  signal?: AbortSignal,
  fetcher?: typeof fetch
): Promise<number | null> {
  const path = kind === 'zt' ? 'getTopicZTPool' : 'getTopicDTPool';
  const qs = new URLSearchParams({
    ut: '7eea3edcaed734bea9cbfc24409ed989',
    dpt: 'wz.ztzt',
    Pageindex: '0',
    pagesize: '1',
    sort: kind === 'zt' ? 'fbt:asc' : 'fund:asc',
    date: bjDate,
  });
  try {
    const { data } = await nativeFetchJson<{ data?: { tc?: number; pool?: unknown[] } | null }>(
      `https://push2ex.eastmoney.com/${path}?${qs.toString()}`,
      { headers: EM_HEADERS, timeoutMs: 6000, signal, fetcher }
    );
    const tc = safeNum(data?.data?.tc);
    if (tc !== null && tc >= 0) return tc;
    if (Array.isArray(data?.data?.pool)) return data.data.pool.length;
    return null;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    return null;
  }
}

async function fetchEastmoneyBreadth(
  nowUtc: Date,
  signal?: AbortSignal,
  fetcher?: typeof fetch
): Promise<MobileMarketBreadthPayload | null> {
  if (isMobileCircuitOpen('eastmoney')) return null;
  try {
    const indexStatsUrl =
      'https://push2.eastmoney.com/api/qt/ulist.np/get?' +
      new URLSearchParams({
        fltt: '2',
        invt: '2',
        fields: 'f12,f13,f14,f2,f6,f104,f105,f106',
        secids: '1.000001,0.399001,0.899050',
      }).toString();

    const bjDate = getBjCompactDate(nowUtc);
    const [statsRes, riseRes, fallRes, amountRes, turnoverRes, ztCount, dtCount] = await Promise.all([
      nativeFetchJson<{ data?: { diff?: Array<Record<string, unknown>> } }>(indexStatsUrl, {
        headers: EM_HEADERS,
        timeoutMs: 8000,
        signal,
        fetcher,
      }),
      fetchEmRankSafe('f3', '1', signal, fetcher),
      fetchEmRankSafe('f3', '0', signal, fetcher),
      fetchEmRankSafe('f6', '1', signal, fetcher),
      fetchEmRankSafe('f8', '1', signal, fetcher),
      fetchEmPoolCount('zt', bjDate, signal, fetcher),
      fetchEmPoolCount('dt', bjDate, signal, fetcher),
    ]);

    const diff = Array.isArray(statsRes.data?.data?.diff) ? statsRes.data.data.diff : [];
    let riseSum = 0;
    let fallSum = 0;
    let flatSum = 0;
    let amountYuanSum = 0;
    let hasBreadthCounts = false;
    let hasAmount = false;

    for (const item of diff) {
      const r = safeNum(item.f104);
      const f = safeNum(item.f105);
      const p = safeNum(item.f106);
      const amt = safeNum(item.f6);
      if (r !== null && f !== null) {
        riseSum += r;
        fallSum += f;
        flatSum += p ?? 0;
        hasBreadthCounts = true;
      }
      if (amt !== null && amt >= 0) {
        amountYuanSum += amt;
        hasAmount = true;
      }
    }

    const emRanksComplete = Boolean(
      riseRes?.rows.length && fallRes?.rows.length && amountRes?.rows.length && turnoverRes?.rows.length
    );
    if (!hasBreadthCounts && !emRanksComplete) {
      recordMobileCircuitFailure('eastmoney', new Error('empty eastmoney breadth'));
      return null;
    }

    let rankings: MobileMarketBreadthPayload['rankings'];
    let sinaCount: number | null = null;
    let usedSinaRanks = false;
    if (emRanksComplete && riseRes && fallRes && amountRes && turnoverRes) {
      rankings = {
        rise: riseRes.rows,
        fall: fallRes.rows,
        amount: amountRes.rows,
        turnover: turnoverRes.rows,
      };
    } else {
      const sinaFallback = await fetchSinaRankSet(signal, fetcher);
      if (!sinaFallback && !hasBreadthCounts) {
        recordMobileCircuitFailure('eastmoney', new Error('empty eastmoney and sina rankings'));
        return null;
      }
      usedSinaRanks = Boolean(sinaFallback);
      sinaCount = sinaFallback?.totalCount ?? null;
      rankings = sinaFallback?.rankings ?? {
        rise: riseRes?.rows ?? [],
        fall: fallRes?.rows ?? [],
        amount: amountRes?.rows ?? [],
        turnover: turnoverRes?.rows ?? [],
      };
    }

    recordMobileCircuitSuccess('eastmoney');
    const covered = hasBreadthCounts ? riseSum + fallSum + flatSum : 0;
    const totalCount = riseRes?.total ?? sinaCount ?? covered;
    const nowMs = nowUtc.getTime();

    return {
      summary: {
        riseCount: hasBreadthCounts ? riseSum : null,
        fallCount: hasBreadthCounts ? fallSum : null,
        flatCount: hasBreadthCounts ? flatSum : null,
        limitUpCount: ztCount,
        limitDownCount: dtCount,
        totalAmount: hasAmount ? amountYuanSum / 10000 : null,
        riseFallCovered: covered,
        amountCovered: hasAmount ? totalCount : 0,
        totalCount,
      },
      rankings,
      source: usedSinaRanks ? 'eastmoney_summary_sina_ranks' : 'eastmoney_light',
      retrievedAt: nowMs,
      asOfBj: formatBjTime(nowMs),
      stale: false,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    recordMobileCircuitFailure('eastmoney', err);
    return null;
  }
}

function parseSinaRankRows(raw: unknown): MobileBreadthRankRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: MobileBreadthRankRow[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const symbol = typeof r.symbol === 'string' ? r.symbol.trim() : '';
    const codeRaw = typeof r.code === 'string' ? r.code.trim() : '';
    const name = typeof r.name === 'string' ? r.name.trim() : '';
    const changePercent = safeNum(r.changepercent);
    if (!name || changePercent === null || (!/^(sh|sz|bj)\d{6}$/i.test(symbol) && !/^\d{6}$/.test(codeRaw))) {
      continue;
    }
    const amt = safeNum(r.amount);
    rows.push({
      code: /^(sh|sz|bj)\d{6}$/i.test(symbol) ? symbol.toLowerCase() : prefixedCode(codeRaw),
      name,
      price: safeNum(r.trade),
      change: safeNum(r.pricechange),
      changePercent,
      amount: amt !== null && amt >= 0 ? amt / 10000 : null,
      turnoverRate: safeNum(r.turnoverratio),
    });
  }
  return rows;
}

const CLS_HEADERS = { Referer: 'https://www.cls.cn/', 'User-Agent': 'Mozilla/5.0' };
const CLS_HOME_URL = 'https://x-quote.cls.cn/quote/index/home?app=CailianpressWeb&os=web&sv=7.7.5';

interface ClsBreadthCounts {
  riseCount: number;
  fallCount: number;
  flatCount: number;
  limitUpCount: number | null;
  limitDownCount: number | null;
}

async function fetchClsBreadthCounts(
  signal?: AbortSignal,
  fetcher?: typeof fetch
): Promise<ClsBreadthCounts | null> {
  try {
    const { data } = await nativeFetchJson<{
      code?: number;
      data?: { up_down_dis?: Record<string, unknown> };
    }>(CLS_HOME_URL, {
      headers: CLS_HEADERS,
      timeoutMs: 6000,
      signal,
      fetcher,
    });
    const dis = data?.data?.up_down_dis;
    if (!dis || typeof dis !== 'object') return null;
    const riseCount = safeNum(dis.rise_num);
    const fallCount = safeNum(dis.fall_num);
    if (riseCount === null || fallCount === null) return null;
    return {
      riseCount,
      fallCount,
      flatCount: safeNum(dis.flat_num) ?? 0,
      limitUpCount: safeNum(dis.up_num),
      limitDownCount: safeNum(dis.down_num),
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    return null;
  }
}

async function fetchSinaBreadthFallback(
  nowUtc: Date,
  signal?: AbortSignal,
  fetcher?: typeof fetch
): Promise<MobileMarketBreadthPayload | null> {
  if (isMobileCircuitOpen('sina')) return null;
  try {
    const bjDate = getBjCompactDate(nowUtc);
    const [rankSet, idxRes, clsCounts, ztCount, dtCount] = await Promise.all([
      fetchSinaRankSet(signal, fetcher),
      nativeFetchText('https://hq.sinajs.cn/list=s_sh000001,s_sz399001,s_bj899050', {
        headers: SINA_HEADERS,
        encoding: 'gb18030',
        timeoutMs: 6000,
        signal,
        fetcher,
      }),
      fetchClsBreadthCounts(signal, fetcher),
      fetchEmPoolCount('zt', bjDate, signal, fetcher),
      fetchEmPoolCount('dt', bjDate, signal, fetcher),
    ]);

    if (!rankSet) {
      recordMobileCircuitFailure('sina', new Error('empty sina rank'));
      return null;
    }

    let totalAmountWan = 0;
    let hasAmt = false;
    for (const line of idxRes.text.split(/\r?\n/)) {
      const m = /="([^"]*)"/.exec(line);
      if (!m) continue;
      const parts = m[1].split(',');
      const rawAmt = safeNum(parts[5]);
      // 新浪指数简报中沪深为万元，北证50 (s_bj899050) 为元
      const isBj = /\bhq_str_s_bj/i.test(line);
      const wan = rawAmt === null ? null : isBj ? rawAmt / 10000 : rawAmt;
      if (wan !== null && wan >= 0) {
        totalAmountWan += wan;
        hasAmt = true;
      }
    }

    recordMobileCircuitSuccess('sina');
    const riseCount = clsCounts?.riseCount ?? null;
    const fallCount = clsCounts?.fallCount ?? null;
    const flatCount = clsCounts?.flatCount ?? null;
    const riseFallCovered =
      riseCount !== null && fallCount !== null ? riseCount + fallCount + (flatCount ?? 0) : 0;
    const totalCount = rankSet.totalCount ?? (riseFallCovered > 0 ? riseFallCovered : rankSet.rankings.rise.length);
    const nowMs = nowUtc.getTime();
    return {
      summary: {
        riseCount,
        fallCount,
        flatCount,
        limitUpCount: ztCount ?? clsCounts?.limitUpCount ?? null,
        limitDownCount: dtCount ?? clsCounts?.limitDownCount ?? null,
        totalAmount: hasAmt ? totalAmountWan : null,
        riseFallCovered,
        amountCovered: hasAmt ? totalCount : 0,
        totalCount,
      },
      rankings: rankSet.rankings,
      source: clsCounts ? 'cls_sina_light' : 'sina_light',
      retrievedAt: nowMs,
      asOfBj: formatBjTime(nowMs),
      stale: false,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    recordMobileCircuitFailure('sina', err);
    return null;
  }
}

let memoryBreadth: MobileMarketBreadthPayload | null = null;

function validSnapshot(raw: unknown): raw is MobileMarketBreadthPayload {
  if (!raw || typeof raw !== 'object') return false;
  const x = raw as Partial<MobileMarketBreadthPayload>;
  return (
    typeof x.retrievedAt === 'number'
    && Number.isFinite(x.retrievedAt)
    && x.retrievedAt > 0
    && x.retrievedAt <= Date.now()
    && Boolean(x.summary)
    && Boolean(x.rankings)
    && Array.isArray(x.rankings?.rise)
  );
}

function readBreadthSnapshot(): MobileMarketBreadthPayload | null {
  if (memoryBreadth) return memoryBreadth;
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(CN_BREADTH_STORAGE_KEY);
    if (!raw || raw.length > MAX_SNAPSHOT_CHARS) return null;
    const parsed = JSON.parse(raw);
    if (!validSnapshot(parsed)) return null;
    memoryBreadth = parsed;
    return parsed;
  } catch {
    return null;
  }
}

function writeBreadthSnapshot(payload: MobileMarketBreadthPayload): void {
  memoryBreadth = payload;
  try {
    if (typeof localStorage === 'undefined') return;
    const serialized = JSON.stringify(payload);
    if (serialized.length <= MAX_SNAPSHOT_CHARS) {
      localStorage.setItem(CN_BREADTH_STORAGE_KEY, serialized);
    }
  } catch {
    // storage persistence is optional
  }
}

export function clearMobileBreadthCache(): void {
  memoryBreadth = null;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(CN_BREADTH_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getMobileBreadthSnapshotStats(): {
  count: number;
  approximateBytes: number;
  retrievedAt: number | null;
} {
  try {
    if (typeof localStorage === 'undefined') return { count: 0, approximateBytes: 0, retrievedAt: null };
    const raw = localStorage.getItem(CN_BREADTH_STORAGE_KEY);
    if (!raw || raw.length > MAX_SNAPSHOT_CHARS) return { count: 0, approximateBytes: 0, retrievedAt: null };
    const parsed = JSON.parse(raw);
    if (!validSnapshot(parsed)) return { count: 0, approximateBytes: 0, retrievedAt: null };
    return {
      count: parsed.rankings.rise.length,
      approximateBytes: raw.length * 2,
      retrievedAt: parsed.retrievedAt,
    };
  } catch {
    return { count: 0, approximateBytes: 0, retrievedAt: null };
  }
}

export async function fetchMobileMarketBreadth(
  options?: { force?: boolean; signal?: AbortSignal; fetcher?: typeof fetch; nowUtc?: Date }
): Promise<MobileMarketBreadthPayload> {
  const nowUtc = options?.nowUtc ?? new Date();
  const nowMs = nowUtc.getTime();
  const stored = readBreadthSnapshot();

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (stored) return { ...stored, stale: true };
    throw new Error('设备未联网，尚无 A 股市场广度快照');
  }

  if (!options?.force && stored && nowMs - stored.retrievedAt < BREADTH_TTL_MS) {
    return stored;
  }

  const primary = await fetchEastmoneyBreadth(nowUtc, options?.signal, options?.fetcher);
  if (primary) {
    writeBreadthSnapshot(primary);
    return primary;
  }

  const backup = await fetchSinaBreadthFallback(nowUtc, options?.signal, options?.fetcher);
  if (backup) {
    writeBreadthSnapshot(backup);
    return backup;
  }

  if (stored) {
    return { ...stored, stale: true };
  }
  throw new Error('手机直连 A 股市场广度数据源暂不可用');
}
