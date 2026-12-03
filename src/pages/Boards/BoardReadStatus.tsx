import type { MarketReceipt } from '@/services/mobileMarketRouting';
import { isNativeApp } from '@/platform/runtime';

export function BoardReadStatus({status, kind}: {status?:{receipt?:MarketReceipt;failed:boolean};kind:'industry'|'concept'}) {
  if(!isNativeApp())return null;
  const receipt=status?.receipt;
  const label=receipt?.source==='snapshot'?'手机历史快照 · 非实时':receipt?.source==='mobile'?'手机读取 · 时效以数据源为准':receipt?.source==='workstation'?'电脑读取 · 时效以数据源为准':'尚无已核验行情来源';
  return <div role="status" data-testid="board-list-receipt" data-kind={kind} data-source={receipt?.source??'unknown'} style={{padding:'6px 10px',fontSize:12,lineHeight:1.5}}>
    {status?.failed&&receipt?'本次刷新失败 · 上次数据非实时':label}
    {receipt&&' · 读取时间 '+new Date(receipt.retrievedAt).toLocaleString('zh-CN')}
    {status?.failed&&!receipt?' · 本次读取失败':''}
  </div>;
}
