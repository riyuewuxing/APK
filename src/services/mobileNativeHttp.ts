/**
 * Native HTTP wrapper for Capacitor Android/iOS mobile app.
 * Uses CapacitorHttp.request when running natively so Forbidden Headers
 * (Referer, User-Agent) are honored without WebView CORS/header stripping.
 * Falls back to standard fetch in desktop browsers and unit tests.
 */

import { CapacitorHttp, type HttpOptions, type HttpResponse } from '@capacitor/core';
import { isNativeApp } from '@/platform/runtime';

export type TextEncoding = 'utf-8' | 'gbk' | 'gb18030';

export interface NativeFetchBaseOptions {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
  maxBytes?: number;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
}

export interface NativeFetchTextOptions extends NativeFetchBaseOptions {
  encoding?: TextEncoding;
}

export const DEFAULT_NATIVE_TIMEOUT_MS = 10_000;
export const DEFAULT_NATIVE_MAX_BYTES = 3 * 1024 * 1024;

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
}

function decodeBase64ToBytes(base64: string): Uint8Array {
  const cleaned = base64.replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function extractRawBytes(data: unknown): Uint8Array | null {
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (typeof data === 'string') {
    if (data.length === 0) return new Uint8Array(0);
    return decodeBase64ToBytes(data);
  }
  return null;
}

function withTimeoutAndAbort<T>(
  promiseFactory: () => Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<T> {
  assertNotAborted(signal);
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      const err = new Error(`请求超时（${Math.ceil(timeoutMs / 1000)}s）`);
      err.name = 'TimeoutError';
      reject(err);
    }, timeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });

    promiseFactory().then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

async function runWebFetch(
  url: string,
  options: NativeFetchBaseOptions,
  fetcher: typeof fetch
): Promise<{ status: number; bytes: Uint8Array }> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_NATIVE_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_NATIVE_MAX_BYTES;
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  assertNotAborted(options.signal);
  options.signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const method = options.method ?? 'GET';
    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    let body: BodyInit | undefined;
    if (method === 'POST' && options.body !== undefined) {
      if (typeof options.body === 'string') {
        body = options.body;
      } else {
        body = JSON.stringify(options.body);
        if (!headers['Content-Type'] && !headers['content-type']) {
          headers['Content-Type'] = 'application/json';
        }
      }
    }

    const resp = await fetcher(url, {
      method,
      headers,
      body,
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const buffer = await resp.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      throw new Error(`响应体积超限 (${buffer.byteLength} bytes)`);
    }
    assertNotAborted(options.signal);
    return { status: resp.status, bytes: new Uint8Array(buffer) };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

async function runCapacitorRequest(
  url: string,
  options: NativeFetchBaseOptions,
  responseType: HttpOptions['responseType']
): Promise<HttpResponse> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_NATIVE_TIMEOUT_MS;
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  const data: unknown = options.body;
  if (method === 'POST' && data !== undefined && typeof data === 'object' && !headers['Content-Type'] && !headers['content-type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (!headers['Referer'] && !headers['referer']) {
    const defRef = defaultRefererForUrl(url);
    if (defRef.Referer) headers['Referer'] = defRef.Referer;
  }

  const resp = await withTimeoutAndAbort(
    () =>
      CapacitorHttp.request({
        url,
        method,
        headers,
        data,
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
        disableRedirects: false,
        responseType,
      }),
    timeoutMs + 1000,
    options.signal
  );

  if (resp.status < 200 || resp.status >= 300) {
    throw new Error(`HTTP ${resp.status}`);
  }
  return resp;
}

export async function nativeFetchText(
  url: string,
  options: NativeFetchTextOptions = {}
): Promise<{ status: number; text: string }> {
  const encoding: TextEncoding = options.encoding ?? 'utf-8';
  const maxBytes = options.maxBytes ?? DEFAULT_NATIVE_MAX_BYTES;
  const useCapacitor = isNativeApp() && !options.fetcher;

  if (!useCapacitor) {
    const fetcher = options.fetcher ?? globalThis.fetch;
    const { status, bytes } = await runWebFetch(url, options, fetcher);
    const text = new TextDecoder(encoding).decode(bytes);
    return { status, text };
  }

  if (encoding === 'gbk' || encoding === 'gb18030') {
    const resp = await runCapacitorRequest(url, options, 'arraybuffer');
    const bytes = extractRawBytes(resp.data);
    if (!bytes) {
      throw new Error('原生 HTTP 未返回有效二进制数据');
    }
    if (bytes.byteLength > maxBytes) {
      throw new Error(`响应体积超限 (${bytes.byteLength} bytes)`);
    }
    return { status: resp.status, text: new TextDecoder(encoding).decode(bytes) };
  }

  const resp = await runCapacitorRequest(url, options, 'text');
  const text =
    typeof resp.data === 'string'
      ? resp.data
      : resp.data !== undefined && resp.data !== null
        ? JSON.stringify(resp.data)
        : '';
  if (text.length * 2 > maxBytes) {
    throw new Error('响应体积超限');
  }
  return { status: resp.status, text };
}

export async function nativeFetchJson<T>(
  url: string,
  options: NativeFetchBaseOptions = {}
): Promise<{ status: number; data: T }> {
  const maxBytes = options.maxBytes ?? DEFAULT_NATIVE_MAX_BYTES;
  const useCapacitor = isNativeApp() && !options.fetcher;

  if (!useCapacitor) {
    const fetcher = options.fetcher ?? globalThis.fetch;
    const { status, bytes } = await runWebFetch(url, options, fetcher);
    const text = new TextDecoder('utf-8').decode(bytes);
    if (!text) throw new Error('JSON 响应为空');
    return { status, data: JSON.parse(text) as T };
  }

  const resp = await runCapacitorRequest(url, options, 'json');
  if (typeof resp.data === 'string') {
    if (resp.data.length * 2 > maxBytes) {
      throw new Error('JSON 响应体积超限');
    }
    return { status: resp.status, data: JSON.parse(resp.data) as T };
  }
  if (resp.data === undefined || resp.data === null) {
    throw new Error('JSON 响应为空');
  }
  return { status: resp.status, data: resp.data as T };
}

function defaultRefererForUrl(url: string): Record<string, string> {
  if (/\.sinajs\.cn|\.sina\.com\.cn/i.test(url)) {
    return { Referer: 'https://finance.sina.com.cn/', 'User-Agent': 'Mozilla/5.0' };
  }
  if (/search-api-web\.eastmoney\.com|so\.eastmoney\.com/i.test(url)) {
    return { Referer: 'https://so.eastmoney.com/', 'User-Agent': 'Mozilla/5.0' };
  }
  if (/eastmoney\.com/i.test(url)) {
    return { Referer: 'https://quote.eastmoney.com/', 'User-Agent': 'Mozilla/5.0' };
  }
  if (/gtimg\.cn|finance\.qq\.com/i.test(url)) {
    return { Referer: 'https://gu.qq.com/', 'User-Agent': 'Mozilla/5.0' };
  }
  if (/cninfo\.com\.cn/i.test(url)) {
    return { Referer: 'http://www.cninfo.com.cn/new/commonUrl/pageOfSearch?url=disclosure/list/search', 'User-Agent': 'Mozilla/5.0' };
  }
  if (/naver\.com/i.test(url)) {
    return { Referer: 'https://m.stock.naver.com/', 'User-Agent': 'Mozilla/5.0' };
  }
  if (/nasdaq\.com/i.test(url)) {
    return { Referer: 'https://www.nasdaq.com/', 'User-Agent': 'Mozilla/5.0' };
  }
  return {};
}

/**
 * Fetch-compatible adapter backed by CapacitorHttp on native platforms.
 * Falls back transparently to globalThis.fetch on desktop/web/unit tests.
 */
export const mobileCompatFetch: typeof fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  if (!isNativeApp()) {
    return globalThis.fetch(input, init);
  }

  const method = (init?.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = { ...defaultRefererForUrl(url) };
  if (init?.headers) {
    const h = new Headers(init.headers);
    h.forEach((value, key) => {
      headers[key] = value;
    });
  }

  const body =
    typeof init?.body === 'string'
      ? init.body
      : init?.body !== undefined && init?.body !== null
        ? String(init.body)
        : undefined;

  const resp = await runCapacitorRequest(
    url,
    {
      method: method === 'POST' ? 'POST' : 'GET',
      headers,
      body,
      signal: init?.signal ?? undefined,
    },
    'arraybuffer'
  );

  // HttpRequestHandler returns parsed JSON object if Content-Type is application/json,
  // or Base64 string when responseType is arraybuffer.
  let payload: BodyInit;
  if (typeof resp.data === 'string') {
    const bytes = decodeBase64ToBytes(resp.data);
    payload = new Uint8Array(bytes).buffer;
  } else if (resp.data instanceof ArrayBuffer || ArrayBuffer.isView(resp.data)) {
    const bytes = extractRawBytes(resp.data) ?? new Uint8Array(0);
    payload = new Uint8Array(bytes).buffer;
  } else {
    payload = JSON.stringify(resp.data ?? null);
  }

  const responseHeaders = new Headers();
  for (const [k, v] of Object.entries(resp.headers ?? {})) {
    if (typeof v === 'string') {
      try {
        responseHeaders.set(k, v);
      } catch {
        // ignore invalid header names from upstream
      }
    }
  }

  return new Response(payload, {
    status: resp.status,
    headers: responseHeaders,
  });
};
