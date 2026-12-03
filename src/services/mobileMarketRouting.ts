/**
 * Native public market data routing. No workstation credentials are accepted here.
 * Only explicitly reviewed board reads are eligible; research/AI/account routes
 * must continue to use the paired workstation transport.
 */
export function isIndependentBoardRead(path: string): boolean {
  return /^\/api\/market\/boards\/(?:industry|concept)(?:\/[A-Za-z0-9_%.-]+\/constituents)?$/.test(path);
}

export async function loadMobileMarketRows<T>(
  direct: () => Promise<T>,
  workstation: () => Promise<T>,
): Promise<T> {
  try {
    const result = await direct();
    if (Array.isArray(result) && result.length > 0) return result;
  } catch {
    // Provider failures do not disable the workstation fallback.
  }
  const result = await workstation();
  if (!Array.isArray(result) || result.length === 0) {
    throw new Error('行情暂不可用：手机数据源及电脑行情均未返回有效数据');
  }
  return result;
}
