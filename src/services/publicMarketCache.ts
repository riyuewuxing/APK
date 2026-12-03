import { clearIndependentBoardSnapshots } from './mobileMarketRouting';
import { clearIndependentGlobalSnapshots } from './independentGlobalMarket';
import { getStockDisplayCacheStats, clearStockDisplayCache } from './stockDisplaySnapshot';
import { boardDisplayCacheStats, clearBoardDisplayCache } from './boardDisplaySnapshot';

const keys = [
  'public-market-v1:/api/market/boards/industry',
  'public-market-v1:/api/market/boards/concept',
  ...['hk','us','jp','kr','eu'].map(m => 'independent-global-v1:' + m),
];
export function getPublicMarketCacheStats(): { count:number; approximateBytes:number; oldest:number|null; newest:number|null; quarantinedCount:number; stockCount:number; stockBytes:number; boardDetailCount:number; boardDetailBytes:number } {
  let count=0, quarantinedCount=0, approximateBytes=0, oldest:number|null=null, newest:number|null=null;
  try {
    for(const key of keys){
      const raw=localStorage.getItem(key);
      if(!raw || raw.length>1_500_000)continue;
      try{
        const x=JSON.parse(raw);
        const at=key.startsWith('public-market')?x.retrievedAt:x.fetchedAt;
        const rows=key.startsWith('public-market')?x.rows:x.raw;
        if(!Number.isFinite(at)||at<=0||at>Date.now()||!Array.isArray(rows)||rows.length===0)continue;
        if(key.startsWith('independent-global')){quarantinedCount++;continue;}
        count++;
        approximateBytes+=raw.length*2;
        oldest=oldest===null?at:Math.min(oldest,at);
        newest=newest===null?at:Math.max(newest,at);
      }catch{/* invalid entry is not reported as usable */}
    }
  }catch{/* storage unavailable */}
  const stock=getStockDisplayCacheStats();
  const boards=boardDisplayCacheStats();
  return {count,approximateBytes,oldest,newest,quarantinedCount,stockCount:stock.count,stockBytes:stock.approximateBytes,boardDetailCount:boards.count,boardDetailBytes:boards.bytes};
}
export function clearPublicMarketSnapshots(): void {
  clearIndependentBoardSnapshots();
  clearIndependentGlobalSnapshots();
  clearStockDisplayCache();
  clearBoardDisplayCache();
}
