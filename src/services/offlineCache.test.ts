import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getMobileCacheScope } from '@/platform/runtime';
import { clearOfflineSnapshots, readOfflineSnapshotAsync, writeOfflineSnapshot, writeOfflineSnapshotsBatch, getOfflineCacheStats } from './offlineCache';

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

  it('does not replace newer persisted data with an older bundle or single response', async () => {
    const key='/api/research/MONOTONIC_TEST?asset_type=stock';
    const scope=getMobileCacheScope();
    const older='2025-01-01T00:00:00Z', newer='2025-02-01T00:00:00Z';
    await writeOfflineSnapshotsBatch({[key]:{version:'newer'}},{...meta(),fetchedAt:newer});
    await expect(writeOfflineSnapshotsBatch({[key]:{version:'older'}},{...meta(),fetchedAt:older})).rejects.toThrow('拒绝较旧');
    writeOfflineSnapshot(key,{version:'older'},{scope,sourceUrl:meta().sourceUrlBase+key,fetchedAt:older});
    const raw=localStorage.getItem('tz.offline_snapshot.v1:'+scope+':'+key);
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw!).payload.version).toBe('newer');
    expect((await readOfflineSnapshotAsync<{version:string}>(key))?.payload.version).toBe('newer');
    expect((await getOfflineCacheStats(scope)).lastFullSyncAt).toBe(newer);
  });
});
