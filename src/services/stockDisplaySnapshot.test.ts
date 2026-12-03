import {describe,it,expect,vi} from 'vitest';
import {observeStockDisplay,validateDisplayData,getStockDisplayCacheStats,clearStockDisplayCache} from './stockDisplaySnapshot';
function storage():Storage{
 const data=new Map<string,string>();
 return {get length(){return data.size},key:i=>[...data.keys()][i]??null,getItem:k=>data.get(k)??null,setItem:(k,v)=>{data.set(k,v)},removeItem:k=>{data.delete(k)},clear:()=>data.clear()};
}
const q={code:'600519',name:'Fixture',price:100,change:1,changePercent:1,amount:300};
const bar={date:'2026-01-05',open:10,high:12,low:9,close:11,volume:100};
const timeline={code:'sh600519',date:'2026-01-05',data:[{time:'09:30',price:10,avgPrice:10,volume:100}]};
describe('single stock display snapshots',()=>{
 it('persists only local display reads and preserves retrieval time through offline restart',async()=>{
  const s=storage(),load=vi.fn(async()=>q);
  const a=await observeStockDisplay('sh600519','quote','v1',load,{native:true,offline:false,storage:s});
  const b=await observeStockDisplay('sh600519','quote','v1',load,{native:true,offline:true,storage:s});
  expect(b.data).toEqual(q);expect(b.receipt).toEqual({...a.receipt,source:'snapshot'});expect(load).toHaveBeenCalledTimes(1);
  expect(getStockDisplayCacheStats(s).count).toBe(1);
 });
 it('keeps symbols, periods and adjustment variants separate and never masks absence',async()=>{
  const s=storage();
  await observeStockDisplay('sh600519','history','daily:qfq',async()=>[bar],{native:true,offline:false,storage:s});
  for(const [symbol,variant] of [['sz000001','daily:qfq'],['sh600519','weekly:hfq'],['sh600519','daily:none']]){
   await expect(observeStockDisplay(symbol,'history',variant,async()=>[bar],{native:true,offline:true,storage:s})).rejects.toThrow('未保存');
  }
 });
 it('rejects mismatched quotes, impossible candles, duplicates and corrupted cached payloads',async()=>{
  const s=storage(),load=async()=>q;
  expect(validateDisplayData('quote','sz000001','v1',q)).toBe(false);
  expect(validateDisplayData('history','sh600519','daily:qfq',[{...bar,high:8}])).toBe(false);
  expect(validateDisplayData('history','sh600519','daily:qfq',[bar,bar])).toBe(false);
  expect(validateDisplayData('timeline','sh600519','v1',timeline)).toBe(true);
  await observeStockDisplay('sh600519','quote','v1',load,{native:true,storage:s,offline:false});
  const k=s.key(0)!;const entry=JSON.parse(s.getItem(k)!);entry.symbol='sz000001';s.setItem(k,JSON.stringify(entry));
  await expect(observeStockDisplay('sh600519','quote','v1',load,{native:true,offline:true,storage:s})).rejects.toThrow();
 });
 it('allows genuine negative forward-adjusted historical bars but not negative raw candles',()=>{
  const b={...bar,open:-11,high:-9,low:-13,close:-10};
  expect(validateDisplayData('history','sh600519','daily:qfq',[b])).toBe(true);
  expect(validateDisplayData('history','sh600519','daily:none',[b])).toBe(false);
 });
 it('does not store desktop reads; clears only its own namespace',async()=>{
  const s=storage();s.setItem('paired-research','keep');
  await observeStockDisplay('sh600519','quote','v1',async()=>q,{native:false,storage:s});
  expect(s.length).toBe(1);
  await observeStockDisplay('sh600519','quote','v1',async()=>q,{native:true,offline:false,storage:s});
  clearStockDisplayCache(s);expect(s.length).toBe(1);expect(s.getItem('paired-research')).toBe('keep');
 });
 it('keeps a bounded cache and cannot evict private records',async()=>{
  const s=storage();s.setItem('private-research','keep');
  for(let i=0;i<26;i++)await observeStockDisplay('sh600519','history','daily:qfq:'+i,async()=>[bar],{native:true,offline:false,storage:s});
  expect(getStockDisplayCacheStats(s).count).toBe(24);expect(s.getItem('private-research')).toBe('keep');
 });
});
