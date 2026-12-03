import { describe, expect, it, vi } from 'vitest';
import { isIndependentBoardRead, loadMobileMarketRows } from './mobileMarketRouting';

describe('independent mobile public market routing', () => {
  it('returns a nonempty direct result without contacting a workstation', async () => {
    const direct = vi.fn(async () => [{ code: 'BK0001' }]);
    const workstation = vi.fn(async () => { throw new Error('computer off'); });
    await expect(loadMobileMarketRows(direct, workstation)).resolves.toEqual([{ code: 'BK0001' }]);
    expect(workstation).not.toHaveBeenCalled();
  });
  it('falls back when the direct source throws or returns no rows', async () => {
    for (const direct of [async () => { throw new Error('network'); }, async () => []]) {
      const workstation = vi.fn(async () => [{ code: 'BK0002' }]);
      await expect(loadMobileMarketRows(direct, workstation)).resolves.toEqual([{ code: 'BK0002' }]);
      expect(workstation).toHaveBeenCalledOnce();
    }
  });
  it('does not present empty data as a successful response', async () => {
    await expect(loadMobileMarketRows(async () => [], async () => [])).rejects.toThrow('行情暂不可用');
    await expect(loadMobileMarketRows(async () => [], async () => { throw new Error('offline'); })).rejects.toThrow('offline');
  });
  it('admits only explicit board reads, never private or analysis routes', () => {
    for (const path of ['/api/market/boards/industry', '/api/market/boards/concept/BK0001/constituents']) {
      expect(isIndependentBoardRead(path)).toBe(true);
    }
    for (const path of ['/api/research/abc', '/api/workbench', '/api/market/boards/industry/BK0001/kline', '/api/market/boards/industry?private=1']) {
      expect(isIndependentBoardRead(path)).toBe(false);
    }
  });
});
