import { useEffect,useState,useCallback,useSyncExternalStore } from 'react';
import { getThsDisplayStatus,subscribeThsDisplay,readThsBoardDisplay } from '@/services/thsMarketDisplay';
import type {ThsBoardKind} from '@/services/thsMarketProvider';
import {usePolling} from '@/hooks';

type Read=Awaited<ReturnType<typeof readThsBoardDisplay>>;
export function useThsHeatmap(dimension:string){
 const session=useSyncExternalStore(subscribeThsDisplay,getThsDisplayStatus,getThsDisplayStatus);
 const kind:ThsBoardKind|null=dimension==='industry'||dimension==='concept'?dimension:null;
 const enabled=session.active&&kind!==null;
 const [values,setValues]=useState<Partial<Record<ThsBoardKind,{generation:number;kind:ThsBoardKind;data?:Read;failed:boolean}>>>({});
 const refresh=useCallback(async()=>{
   if(!enabled||!kind)return;
   const generation=session.generation;
   try{const data=await readThsBoardDisplay(kind);if(getThsDisplayStatus().generation===generation)setValues(prev=>({...prev,[kind]:{generation,kind,data,failed:false}}));}
   catch{if(getThsDisplayStatus().generation===generation)setValues(prev=>({...prev,[kind]:{generation,kind,failed:true}}));}
 },[enabled,kind,session.generation]);
 useEffect(()=>{if(!session.active)setValues({})},[session.active]);
 usePolling(refresh,{enabled,interval:120000,pauseOnHidden:true,immediate:true,refreshKey:session.generation+':'+kind});
 const value=kind?values[kind]:undefined;
 const current=enabled&&value?.generation===session.generation&&value.kind===kind?value:null;
 return {enabled,generation:session.generation,rows:current?.data?.rows??[],loading:enabled&&!current,status:current?{failed:current.failed,receipt:current.data?.receipt}:undefined};
}
