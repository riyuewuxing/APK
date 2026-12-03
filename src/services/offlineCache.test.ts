import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getMobileCacheScope } from '@/platform/runtime';
import { clearOfflineSnapshots, readOfflineSnapshotAsync, writeOfflineSnapshotsBatch, getOfflineCacheStats } from './offlineCache';

function memoryStorage() {
  const data = new Map<string,string>();
  return { get length() { return data.size; }, key: (i:number) => [...data.keys()][i] ?? null,
    getItem: (k:string) => data.get(k) ?? null, setItem: (k:string,v:string) => { data.set(k,String(v)); },
    removeItem: (k:string) => { data.delete(k); }, clear: () => data.clear() };
}
describe('paired offline research bundle', () => {
  beforeEach(async () => {
    vi.stubGlobal('localStorage', memoryStorage());
    vi.stubGlobal('indexedDB', undefined);
    clearOfflineSnapshots();
    await getOfflineCacheStats();
  });
  const meta = () => ({ scope: getMobileCacheScope(), sourceUrlBase: 'https://fixture.invalid', backendCommit: null, fetchedAt: '2025-01-01T00:00:00Z', markFullSync: true });
  it('stores the exact query, keeps asset types isolated and marks durable full sync', async () => {
    const key = '/api/research/TEST?asset_type=stock';
    expect(await writeOfflineSnapshotsBatch({ [key]: { test: true } }, meta())).toBe(1);
    expect(await readOfflineSnapshotAsync('/api/research/TEST?asset_type=fund')).toBeNull();
    expect(await readOfflineSnapshotAsync('/api/research/TEST')).toBeNull();
    expect(await readOfflineSnapshotAsync(key)).not.toBeNull();
    const stats = await getOfflineCacheStats();
    expect(stats.count).toBe(1);
    expect(stats.lastFullSyncAt).toBeTruthy();
    localStorage.setItem('public-market-test-sentinel', 'keep');
    clearOfflineSnapshots(getMobileCacheScope());
    expect(await readOfflineSnapshotAsync(key)).toBeNull();
    expect((await getOfflineCacheStats()).count).toBe(0);
    expect(localStorage.getItem('public-market-test-sentinel')).toBe('keep');
  });
  it('does not mark a partial sync as full', async () => {
    await writeOfflineSnapshotsBatch({ '/api/research/TEST?asset_type=fund': { test: true } }, { ...meta(), markFullSync: false });
    expect((await getOfflineCacheStats()).lastFullSyncAt).toBeNull();
  });
  it('rejects invalid timestamps and authorization changes', async () => {
    const entry = { '/api/research/TEST?asset_type=stock': { test: true } };
    await expect(writeOfflineSnapshotsBatch(entry, { ...meta(), fetchedAt: 'invalid' })).rejects.toThrow();
    await expect(writeOfflineSnapshotsBatch(entry, { ...meta(), assertCurrent: () => { throw new Error('revoked'); } })).rejects.toThrow();
    expect((await getOfflineCacheStats()).count).toBe(0);
  });
});
