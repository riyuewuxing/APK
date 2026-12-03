import {useEffect,useState} from 'react';
import { Button } from '@/components/common';
import {readThsMemberDisplay,readThsBoardDaily,getThsDisplayStatus} from '@/services/thsMarketDisplay';
import {formatAmount,formatPercent} from '@/utils/format';
import {LazyEChart} from '@/components/charts/LazyEChart';
type Members=Awaited<ReturnType<typeof readThsMemberDisplay>>;
type Daily=Awaited<ReturnType<typeof readThsBoardDaily>>;
export function ThsBoardDrilldown({code,name,generation,onClose}:{code:string;name:string;generation:number;onClose:()=>void}){
 const [members,setMembers]=useState<Members|null>(null),[daily,setDaily]=useState<Daily|null>(null);
 const [memberError,setMemberError]=useState(false),[dailyError,setDailyError]=useState(false);
 useEffect(()=>{
   let live=true;
   const valid=()=>live&&getThsDisplayStatus().generation===generation;
   void readThsMemberDisplay(code).then(v=>{if(valid())setMembers(v)},()=>{if(valid())setMemberError(true)});
   void readThsBoardDaily(code).then(v=>{if(valid())setDaily(v)},()=>{if(valid())setDailyError(true)});
   return()=>{live=false};
 },[code,generation]);
 const price=(v:number|null)=>v===null?'—':v.toFixed(2);
 return <section data-testid="ths-board-drilldown" style={{padding:12,background:'var(--bg-secondary)',borderRadius:8}}>
   <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8}}><strong>{name} · 同花顺官方板块</strong><Button size="sm" onClick={onClose}>关闭</Button></div>
   <p style={{fontSize:12}}>手机直连 · 数据可能延迟 · 仅供展示，不进入研究链路</p>
   <strong>板块日 K</strong>
   {daily?<><div style={{height:220}}><LazyEChart option={{xAxis:{type:'category',data:daily.rows.map(x=>x.date)},yAxis:{scale:true},series:[{type:'candlestick',data:daily.rows.map(x=>[x.open,x.close,x.low,x.high])}]}} style={{height:'100%',width:'100%'}} notMerge /></div><small>读取时间 {new Date(daily.receipt.retrievedAt).toLocaleString()}</small></>:<p>{dailyError?'日 K 暂不可用（无替代数据）':'读取日 K…'}</p>}
   <h4>成分股 {members?members.rows.length+' / '+members.receipt.expectedCount:''}</h4>
   {members?<><small>读取时间 {new Date(members.receipt.retrievedAt).toLocaleString()}</small><div style={{maxHeight:340,overflow:'auto'}}><table style={{width:'100%',fontSize:12,textAlign:'right'}}><thead><tr><th style={{textAlign:'left'}}>股票</th><th>价格</th><th>涨跌幅</th><th>成交额</th></tr></thead><tbody>{members.rows.map(r=><tr key={r.code}><td style={{textAlign:'left'}}>{r.name}<br/>{r.code}</td><td>{price(r.price)}</td><td>{r.changePercent===null?'—':formatPercent(r.changePercent)}</td><td>{r.amount===null?'—':formatAmount(r.amount)}</td></tr>)}</tbody></table></div></>:<p>{memberError?'成分股暂不可用（无替代数据）':'读取成分股…'}</p>}
 </section>;
}
