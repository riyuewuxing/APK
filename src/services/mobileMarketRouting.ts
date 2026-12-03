/**
 * Public market read routing. Only verified public market endpoints are cached
 * in this independent local store; research and workstation credentials never enter it.
 */
import type { FullQuote } from 'stock-sdk';
import { hasUnsafeTextChar } from '@/utils/textSanitize';

export function isIndependentBoardRead(path: string): boolean {
  return /^\/api\/market\/boards\/(?:industry|concept)(?:\/[A-Za-z0-9_%.-]+\/constituents)?$/.test(path);
}

export function isMobileDirectMarketRead(path: string): boolean {
  if (isIndependentBoardRead(path)) return true;
  if (/^\/api\/market\/fund-flow\/(?:market|stocks|sectors)(?:\?.*)?$/.test(path)) return true;
  if (/^\/api\/market\/stocks\/[A-Za-z0-9_%.-]+\/fund-flow(?:\?.*)?$/.test(path)) return true;
  if (/^\/api\/market\/northbound\/summary(?:\?.*)?$/.test(path)) return true;
  if (/^\/api\/market\/stocks\/[A-Za-z0-9_%.-]+\/northbound-individual(?:\?.*)?$/.test(path)) return true;
  if (/^\/api\/market\/events\/(?:zt-pool|changes)(?:\?.*)?$/.test(path)) return true;
  if (/^\/api\/market\/stocks\/large-order(?:\?.*)?$/.test(path)) return true;
  if (/^\/api\/market\/stocks\/[A-Za-z0-9_%.-]+\/dividends(?:\?.*)?$/.test(path)) return true;
  return false;
}

export interface MarketReceipt {
  source: 'mobile' | 'workstation' | 'snapshot';
  retrievedAt: number;
}

const receipts = new Map<string, MarketReceipt>();
const boardListPath = (path: string) => /^\/api\/market\/boards\/(?:industry|concept)$/.test(path);
const snapshotPath = (path: string) =>
  boardListPath(path)
  || /^\/api\/market\/fund-flow\/(?:market|stocks|sectors)(?:\?.*)?$/.test(path)
  || /^\/api\/market\/northbound\/summary(?:\?.*)?$/.test(path);

const cacheKey = (path: string) => 'public-market-v1:' + path;
const MAX_SNAPSHOT_CHARS = 512 * 1024;

export function getMobileMarketReadReceipt(path: string): MarketReceipt | undefined {
  return receipts.get(path);
}

function validBoardRows(rows: unknown): boolean {
  return Array.isArray(rows) && rows.length > 0 && rows.length <= 2000 && rows.every(r =>
    r && typeof r === 'object' && typeof r.code === 'string' &&
    /^(?:hangye_|gn_)[A-Za-z0-9_]{1,80}$/.test(r.code) &&
    typeof r.name === 'string' && !hasUnsafeTextChar(r.name) &&
    (r.leadingStock === null || (typeof r.leadingStock === 'string' && !hasUnsafeTextChar(r.leadingStock))) &&
    Number.isFinite(r.changePercent) && Number.isFinite(r.amount) && r.amount >= 0);
}

function validPublicRows(path: string, rows: unknown): boolean {
  if (boardListPath(path)) return validBoardRows(rows);
  return Array.isArray(rows) && rows.length > 0 && rows.length <= 2000
    && rows.every((r) => Boolean(r) && typeof r === 'object' && !Array.isArray(r));
}

function readPublicSnapshot<T>(path: string): T | undefined {
  if (!snapshotPath(path)) return undefined;
  try {
    const raw = localStorage.getItem(cacheKey(path));
    if (!raw || raw.length > MAX_SNAPSHOT_CHARS) return undefined;
    const value = JSON.parse(raw) as { retrievedAt?: unknown; rows?: unknown };
    if (
      typeof value.retrievedAt === 'number'
      && Number.isFinite(value.retrievedAt)
      && value.retrievedAt > 0
      && value.retrievedAt <= Date.now()
      && validPublicRows(path, value.rows)
    ) {
      receipts.set(path, { source: 'snapshot', retrievedAt: value.retrievedAt });
      return value.rows as T;
    }
  } catch { /* never return invalid cached data */ }
  return undefined;
}

export async function loadMobileMarketRows<T>(
  direct: () => Promise<T>,
  workstation: () => Promise<T>,
  path = '',
  options?: { allowEmpty?: boolean; disableWorkstationFallback?: boolean },
): Promise<T> {
  if (snapshotPath(path) && typeof navigator !== 'undefined' && navigator.onLine === false) {
    const cached = readPublicSnapshot<T>(path);
    if (cached !== undefined) return cached;
    throw new Error(boardListPath(path) ? '设备未联网，尚无可用板块快照' : '设备未联网，尚无可用公开行情快照');
  }
  let directError: unknown;
  try {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('设备未联网');
    const result = await direct();
    if (Array.isArray(result) && (result.length > 0 || options?.allowEmpty)) {
      const retrievedAt = Date.now();
      if (path) receipts.set(path, { source: 'mobile', retrievedAt });
      if (result.length > 0 && snapshotPath(path) && validPublicRows(path, result)) {
        try {
          const value = JSON.stringify({ retrievedAt, rows: result });
          if (value.length <= MAX_SNAPSHOT_CHARS) localStorage.setItem(cacheKey(path), value);
        } catch { /* storage unavailable: live result is still valid */ }
      }
      return result;
    }
  } catch (err) {
    directError = err;
  }
  if (!options?.disableWorkstationFallback) {
    let failure: unknown;
    try {
      const result = await workstation();
      if (Array.isArray(result) && (result.length > 0 || options?.allowEmpty)) {
        if (path) receipts.set(path, { source: 'workstation', retrievedAt: Date.now() });
        return result;
      }
    } catch (e) { failure = e; }
    const cached = readPublicSnapshot<T>(path);
    if (cached !== undefined) return cached;
    if (failure) throw failure;
    throw new Error('行情暂不可用：手机数据源及电脑行情均未返回有效数据');
  }
  const cached = readPublicSnapshot<T>(path);
  if (cached !== undefined) return cached;
  if (directError) throw directError;
  throw new Error('手机直连公开行情暂不可用，请检查手机网络后重试');
}

export function getMobileFundFlowCacheStats(): {
  count: number;
  approximateBytes: number;
  oldest: number | null;
  newest: number | null;
} {
  let count = 0;
  let approximateBytes = 0;
  let oldest: number | null = null;
  let newest: number | null = null;
  try {
    if (typeof localStorage === 'undefined') return { count, approximateBytes, oldest, newest };
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith('public-market-v1:/api/market/')) continue;
      if (k === cacheKey('/api/market/boards/industry') || k === cacheKey('/api/market/boards/concept')) continue;
      const raw = localStorage.getItem(k);
      if (!raw || raw.length > MAX_SNAPSHOT_CHARS) continue;
      try {
        const parsed = JSON.parse(raw) as { retrievedAt?: unknown; rows?: unknown };
        if (typeof parsed.retrievedAt === 'number' && Number.isFinite(parsed.retrievedAt) && Array.isArray(parsed.rows) && parsed.rows.length > 0) {
          count += 1;
          approximateBytes += raw.length * 2;
          oldest = oldest === null ? parsed.retrievedAt : Math.min(oldest, parsed.retrievedAt);
          newest = newest === null ? parsed.retrievedAt : Math.max(newest, parsed.retrievedAt);
        }
      } catch { /* ignore invalid cache entry */ }
    }
  } catch { /* storage unavailable */ }
  return { count, approximateBytes, oldest, newest };
}

export function clearIndependentBoardSnapshots(): void {
  receipts.clear();
  for (const kind of ['industry', 'concept']) {
    try { localStorage.removeItem(cacheKey('/api/market/boards/' + kind)); } catch { /* storage unavailable */ }
  }
}

export function clearMobileFundFlowSnapshots(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith('public-market-v1:/api/market/')) continue;
      if (k === cacheKey('/api/market/boards/industry') || k === cacheKey('/api/market/boards/concept')) continue;
      toRemove.push(k);
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
  } catch { /* storage unavailable */ }
}

const INDICES_SNAPSHOT_KEY = 'public-market-v1:indices-quotes';

export interface StoredIndicesSnapshot {
  retrievedAt: number;
  indices: FullQuote[];
  watchlist: FullQuote[];
}

export function saveMobileIndicesSnapshot(indices: FullQuote[], watchlist: FullQuote[]): void {
  if (!indices.length) return;
  try {
    if (typeof localStorage === 'undefined') return;
    const serialized = JSON.stringify({
      retrievedAt: Date.now(),
      indices: indices.slice(0, 20),
      watchlist: watchlist.slice(0, 50),
    });
    if (serialized.length <= 256 * 1024) {
      localStorage.setItem(INDICES_SNAPSHOT_KEY, serialized);
    }
  } catch { /* storage unavailable */ }
}

export function readMobileIndicesSnapshot(): StoredIndicesSnapshot | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(INDICES_SNAPSHOT_KEY);
    if (!raw || raw.length > 256 * 1024) return null;
    const parsed = JSON.parse(raw) as Partial<StoredIndicesSnapshot>;
    if (
      typeof parsed.retrievedAt !== 'number'
      || !Number.isFinite(parsed.retrievedAt)
      || parsed.retrievedAt <= 0
      || parsed.retrievedAt > Date.now()
      || !Array.isArray(parsed.indices)
      || parsed.indices.length === 0
    ) {
      return null;
    }
    return {
      retrievedAt: parsed.retrievedAt,
      indices: parsed.indices as FullQuote[],
      watchlist: Array.isArray(parsed.watchlist) ? (parsed.watchlist as FullQuote[]) : [],
    };
  } catch {
    return null;
  }
}

export function getMobileIndicesCacheStats(): { count: number; approximateBytes: number; retrievedAt: number | null } {
  try {
    if (typeof localStorage === 'undefined') return { count: 0, approximateBytes: 0, retrievedAt: null };
    const raw = localStorage.getItem(INDICES_SNAPSHOT_KEY);
    if (!raw || raw.length > 256 * 1024) return { count: 0, approximateBytes: 0, retrievedAt: null };
    const parsed = JSON.parse(raw) as Partial<StoredIndicesSnapshot>;
    if (typeof parsed.retrievedAt !== 'number' || !Array.isArray(parsed.indices) || !parsed.indices.length) {
      return { count: 0, approximateBytes: 0, retrievedAt: null };
    }
    return {
      count: parsed.indices.length + (Array.isArray(parsed.watchlist) ? parsed.watchlist.length : 0),
      approximateBytes: raw.length * 2,
      retrievedAt: parsed.retrievedAt,
    };
  } catch {
    return { count: 0, approximateBytes: 0, retrievedAt: null };
  }
}

export function clearMobileIndicesSnapshots(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(INDICES_SNAPSHOT_KEY);
    }
  } catch { /* storage unavailable */ }
}
