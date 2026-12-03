/**
 * Lightweight Stale-While-Revalidate store for read-only API payloads.
 *
 * - Fresh window: return memory/disk value without any network request.
 * - Stale window: return the cached value immediately, revalidate in one shared flight.
 * - Cold: single-flight fetch, so five components mounting together make one request.
 *
 * The store is framework-agnostic; `useSwr` adapts it to React via
 * `useSyncExternalStore`, which keeps snapshots stable and avoids effect-setState loops.
 */

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { getMobileCacheScope } from '@/platform/runtime';

export type SwrStatus = 'idle' | 'loading' | 'fresh' | 'stale' | 'error';

export interface SwrRecord<T> {
  data: T | null;
  error: unknown;
  status: SwrStatus;
  updatedAt: number;
  cacheState: string;
}

export interface SwrOptions {
  freshTtlMs?: number;
  staleTtlMs?: number;
  persist?: boolean;
  force?: boolean;
}

export interface UseSwrOptions extends SwrOptions {
  /** Extra dependencies that should trigger a revalidation (key is always included). */
  deps?: readonly unknown[];
}

const DEFAULT_FRESH_TTL = 15_000;
const DEFAULT_STALE_TTL = 6 * 60 * 60 * 1000;
const EMPTY_RECORD: SwrRecord<never> = {
  data: null,
  error: null,
  status: 'idle',
  updatedAt: 0,
  cacheState: 'idle',
};

const records = new Map<string, SwrRecord<unknown>>();
const listeners = new Map<string, Set<() => void>>();
const inflight = new Map<string, Promise<unknown>>();

let generation = 0;
const scopedKey = (key: string) => `${getMobileCacheScope()}:${key}`;
const scopeOf = (key: string) => key.slice(0, key.indexOf(':'));
const logicalKey = (key: string) => key.slice(key.indexOf(':') + 1);
const validAge = (at: number, limit: number) => Number.isFinite(at) && Date.now() - at >= 0 && Date.now() - at <= limit;

function storageKey(key: string): string {
  return `tz.swr.v2.${key}`;
}

function emit(key: string): void {
  const subscribers = listeners.get(key);
  if (!subscribers) return;
  subscribers.forEach((fn) => fn());
}

function setRecord<T>(key: string, next: SwrRecord<T>): void {
  records.set(key, next);
  emit(key);
}

function readPersisted<T>(key: string, maxAgeMs: number): SwrRecord<T> | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(storageKey(key));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { updatedAt?: number; data?: T };
    if (!parsed || typeof parsed.updatedAt !== 'number') return null;
    if (!validAge(parsed.updatedAt, maxAgeMs)) return null;
    return {
      data: parsed.data ?? null,
      error: null,
      status: 'stale',
      updatedAt: parsed.updatedAt,
      cacheState: 'local-cache',
    };
  } catch {
    return null;
  }
}

function persistRecord<T>(key: string, record: SwrRecord<T>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      storageKey(key),
      JSON.stringify({ updatedAt: record.updatedAt, data: record.data })
    );
  } catch {
    // Quota or privacy mode: persistence is an optimisation only.
  }
}

/** Synchronous read for first render (hydrates from localStorage once). */
export function peekSwr<T>(key: string, hydrateMaxAgeMs = DEFAULT_STALE_TTL): T | null {
  key = scopedKey(key);
  const existing = records.get(key) as SwrRecord<T> | undefined;
  if (existing && validAge(existing.updatedAt, hydrateMaxAgeMs)) return existing.data;
  const hydrated = readPersisted<T>(key, hydrateMaxAgeMs);
  if (hydrated) {
    records.set(key, hydrated);
    return hydrated.data;
  }
  return null;
}

export function getSwrRecord<T>(key: string): SwrRecord<T> {
  return (records.get(scopedKey(key)) as SwrRecord<T> | undefined) ?? (EMPTY_RECORD as SwrRecord<T>);
}

export function subscribeSwr(key: string, listener: () => void): () => void {
  key = scopedKey(key);
  let subscribers = listeners.get(key);
  if (!subscribers) {
    subscribers = new Set();
    listeners.set(key, subscribers);
  }
  subscribers.add(listener);
  return () => {
    subscribers?.delete(listener);
    if (subscribers && subscribers.size === 0) {
      listeners.delete(key);
    }
  };
}

function revalidate<T>(
  key: string,
  fetcher: () => Promise<T>,
  persist: boolean
): Promise<T> {
  const current = records.get(key) as SwrRecord<T> | undefined;
  if (!current || current.data === null) {
    setRecord(key, {
      data: current?.data ?? null,
      error: null,
      status: 'loading',
      updatedAt: current?.updatedAt ?? 0,
      cacheState: 'loading',
    });
  }
  const epoch = generation;
  const currentScope = scopeOf(key);
  const active = () => epoch === generation && currentScope === getMobileCacheScope();
  const running: Promise<T> = Promise.resolve().then(async () => {
    try {
      if (!active()) throw new Error('Cache scope invalidated');
      const data = await fetcher();
      if (!active()) throw new Error('Cache scope invalidated');
      const record: SwrRecord<T> = {
        data,
        error: null,
        status: 'fresh',
        updatedAt: Date.now(),
        cacheState: 'network',
      };
      setRecord(key, record);
      if (persist) persistRecord(key, record);
      return data;
    } catch (error) {
      if (!active()) throw error;
      const denied = error instanceof Error && ['AuthError','PairingChangedError'].includes(error.name);
      setRecord(key, {
        data: denied || !current || !validAge(current.updatedAt, DEFAULT_STALE_TTL) ? null : current.data,
        error,
        status: 'error',
        updatedAt: current?.updatedAt ?? 0,
        cacheState: 'error',
      });
      throw error;
    } finally {
      if (inflight.get(key) === running) inflight.delete(key);
    }
  });
  inflight.set(key, running);
  return running;
}

/**
 * Resolve a value with SWR semantics. Repeated calls while a request is in flight
 * share the same promise (single-flight), which removes request waterfalls.
 */
export function loadSwr<T>(
  key: string,
  fetcher: () => Promise<T>,
  options: SwrOptions = {}
): Promise<T> {
  const {
    freshTtlMs = DEFAULT_FRESH_TTL,
    staleTtlMs = DEFAULT_STALE_TTL,
    persist = false,
    force = false,
  } = options;
  key = scopedKey(key);
  // Cold start may hydrate a persisted snapshot even if no component peeked yet.
  if (!records.has(key)) {
    const hydrated = readPersisted<T>(key, staleTtlMs);
    if (hydrated) records.set(key, hydrated);
  }
  const current = records.get(key) as SwrRecord<T> | undefined;
  const cached = current?.data;
  if (!force && cached !== null && cached !== undefined && current && validAge(current.updatedAt, staleTtlMs)) {
    const age = Date.now() - (current?.updatedAt ?? 0);
    if (age < freshTtlMs) {
      return Promise.resolve(cached);
    }
    // Stale: return instantly and refresh in the background (single-flight per key).
    if (!inflight.has(key)) {
      void revalidate(key, fetcher, persist).catch(() => undefined);
    }
    return Promise.resolve(cached);
  }
  const running = inflight.get(key);
  if (running) return running as Promise<T>;
  return revalidate(key, fetcher, persist);
}

export function mutateSwr<T>(key: string, updater: (prev: T | null) => T | null): void {
  key = scopedKey(key);
  const current = records.get(key) as SwrRecord<T> | undefined;
  const nextData = updater(current?.data ?? null);
  setRecord(key, {
    data: nextData,
    error: null,
    status: nextData === null ? 'idle' : 'fresh',
    updatedAt: Date.now(),
    cacheState: 'mutate',
  });
}

export function clearSwrCache(prefix?: string): void {
  ++generation;
  const keysToClear = Array.from(new Set([...records.keys(), ...inflight.keys()])).filter((k) => !prefix || logicalKey(k).startsWith(prefix));
  // All previous in-flight generations are invalid, even for a prefix clear.
  inflight.clear();
  keysToClear.forEach((k) => {
    records.delete(k);
    inflight.delete(k);
    emit(k);
  });
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const storageKeys: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const sk = window.localStorage.key(i);
        if (!sk) continue;
        if (sk.startsWith('tz.swr.v1.') || (sk.startsWith('tz.swr.v2.') && (!prefix || logicalKey(sk.slice('tz.swr.v2.'.length)).startsWith(prefix)))) storageKeys.push(sk);
      }
      storageKeys.forEach((sk) => window.localStorage.removeItem(sk));
    } catch {
      // ignore storage cleanup errors
    }
  }
}

/** React adapter: returns the stable record and revalidates on mount/key change. */
export function useSwr<T>(
  key: string,
  fetcher: () => Promise<T>,
  options: UseSwrOptions = {}
): SwrRecord<T> & { refresh: () => Promise<T> } {
  const { deps = [], freshTtlMs, staleTtlMs, persist, force } = options;
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const subscribe = useCallback(
    (listener: () => void) => subscribeSwr(key, listener),
    [key]
  );
  const snapshot = useCallback(() => getSwrRecord<T>(key), [key]);
  const record = useSyncExternalStore(subscribe, snapshot, snapshot);

  useEffect(() => {
    void loadSwr(key, () => fetcherRef.current(), {
      freshTtlMs,
      staleTtlMs,
      persist,
      force,
    }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ...deps]);

  const refresh = useCallback(
    () =>
      loadSwr(key, () => fetcherRef.current(), {
        freshTtlMs,
        staleTtlMs,
        persist,
        force: true,
      }),
    [key, freshTtlMs, staleTtlMs, persist]
  );

  return { ...record, refresh };
}
