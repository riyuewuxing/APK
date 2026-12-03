import {describe,it,expect,vi} from 'vitest';
import {observeBoardDisplay,normalizeBoardDisplayRows,boardDisplayCacheStats,clearBoardDisplayCache} from './boardDisplaySnapshot';
function storage():Storage{const m=new Map<string,string>();return{get length(){return m.size},key:i=>[...m.keys()][i]??null,getItem:k=>m.get(k)??null,setItem:(k,v)=>{m.set(k,v)},removeItem:k=>{m.delete(k)},clear:()=>m.clear()}}
const row={code:'600519',name:'合成标的',price:100,changePercent:1,amount:1000,turnoverRate:0.2,pe:20,privateField:'do not save'};
describe('board display-only snapshots',()=>{
 it('persists public direct rows with original receipt, not the cache read time',async()=>{
 const s=storage(),at=Date.now()-1000,load=vi.fn(async()=>({rows:[row],receipt:{source:'mobile' as const,retrievedAt:at}}));
 await observeBoardDisplay('industry','hangye_ZA01',load,{storage:s,offline:false});
 const result=await observeBoardDisplay('industry','hangye_ZA01',load,{storage:s,offline:true});
 expect(result.receipt).toEqual({source:'snapshot',retrievedAt:at});expect(result.rows[0]).not.toHaveProperty('privateField');expect(load).toHaveBeenCalledTimes(1);
 expect(boardDisplayCacheStats(s).count).toBe(1);
 });
 it('does not promote workstation or unknown observations into independent cache',async()=>{
 const s=storage();await observeBoardDisplay('concept','gn_TEST',async()=>({rows:[row],receipt:{source:'workstation',retrievedAt:Date.now()}}),{storage:s,offline:false});
 expect(boardDisplayCacheStats(s).count).toBe(0);
 await expect(observeBoardDisplay('concept','gn_TEST',async()=>({rows:[row]}),{storage:s,offline:true})).rejects.toThrow('未保存');
 });
 it('preserves missing amounts and rejects duplicate identities or bad fields',()=>{
 expect(normalizeBoardDisplayRows([{...row,amount:null}])[0].amount).toBeNull();
 expect(()=>normalizeBoardDisplayRows([row,{...row,code:'sh600519'}])).toThrow('身份');
 expect(()=>normalizeBoardDisplayRows([{...row,price:-1}])).toThrow();
 expect(()=>normalizeBoardDisplayRows([{...row,name:'<x>'}])).toThrow();
 });
 it('isolates board identity, bounds entry count and clears only own namespace',async()=>{
 const s=storage();s.setItem('paired-research','keep');
 const load=async()=>({rows:[row],receipt:{source:'mobile' as const,retrievedAt:Date.now()}});
 for(let i=0;i<14;i++)await observeBoardDisplay('industry','hangye_TEST'+i,load,{storage:s,offline:false});
 expect(boardDisplayCacheStats(s).count).toBe(12);
 await expect(observeBoardDisplay('concept','hangye_TEST13',load,{storage:s,offline:true})).rejects.toThrow('身份');
 clearBoardDisplayCache(s);expect(s.getItem('paired-research')).toBe('keep');expect(boardDisplayCacheStats(s).count).toBe(0);
 });
});
