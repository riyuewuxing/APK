import { useEffect,useRef,useState,useSyncExternalStore } from 'react';
import { Button } from '@/components/common';
import { ThsMarketError } from '@/services/thsMarketProvider';
import { disableThsDisplay,getThsDisplayStatus,subscribeThsDisplay,verifyAndEnableThsDisplay } from '@/services/thsMarketDisplay';
import { nativeThsFetch } from '@/services/thsNativeTransport';
import styles from './Settings.module.css';

const ERRORS:Record<string,string>={AUTH:'API Key 无效或已失效',ENTITLEMENT:'账号未开通所需行情权限',RATE_LIMIT:'请求频率已达限制',NETWORK:'手机无法连接官方接口',HTTP:'官方接口 HTTP 请求失败',SCHEMA:'官方数据结构或时间校验未通过',COVERAGE:'板块、成分或有效报价覆盖不足',INPUT:'API Key 或请求参数不符合要求',ABORTED:'已取消校验'};
export function ThsMarketSettings(){
  const state=useSyncExternalStore(subscribeThsDisplay,getThsDisplayStatus,getThsDisplayStatus);
  const [key,setKey]=useState(''),[consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>{pending.current?.abort();pending.current=null},[]);
  const start=async()=>{
    if(busy||state.active||!consent||!key.trim())return;
    const ctrl=new AbortController();pending.current=ctrl;
    const credential=key.trim();setKey('');setBusy(true);setError('');
    try{await verifyAndEnableThsDisplay(credential,nativeThsFetch,ctrl.signal)}
    catch(e){if(!ctrl.signal.aborted)setError(e instanceof ThsMarketError?ERRORS[e.kind]:'校验失败')}
    finally{if(pending.current===ctrl){pending.current=null;setBusy(false)}}
  };
  return <div className={styles.otaBox} data-testid="ths-market-settings">
    <div className={styles.settingInfo}>
      <span className={styles.settingLabel}>同花顺官方 A 股独立行情（候选通道）</span>
      <span className={styles.settingDesc}>A 股热力图的行业、概念及下钻成分股、板块日 K 由手机直接通过 HTTPS 查询；自选、个股详情及其他页面仍走原路线；不经过电脑，不自动购买额度。需自有 API Key 和相应展示权限。验证会请求两类板块目录、报价、一个板块成分及个股和板块日 K；启用后热力图前台每两分钟刷新，可能消耗账号额度。密钥仅在本次运行内存中使用；此通道数据不写入永久缓存、不进入研究系统。</span>
      <span className={styles.settingDesc} data-testid="ths-market-status" role="status">{state.active?('已验证并启用热力图 · 行业 '+state.industry?.valid+'/'+state.industry?.total+' · 概念 '+state.concept?.valid+'/'+state.concept?.total+' · 成分 '+state.checkedMembers+' 只 · 个股日K预检 '+state.checkedDailyBars+' 根'):'未启用；原行情路线不变'}</span>
    </div>
    {!state.active&&<>
      <input type="password" autoComplete="off" spellCheck={false} aria-label="同花顺金融数据 API Key" className={styles.mobileFullInput} value={key} disabled={busy} onChange={e=>setKey(e.target.value)} placeholder="仅在手机输入自己的 API Key"/>
      <label className={styles.settingDesc}><input type="checkbox" checked={consent} disabled={busy} onChange={e=>setConsent(e.target.checked)}/> 已确认账号额度与个人 APP 展示权限，允许本次手机直接请求。</label>
      <div className={styles.mobileActionRow}>
        <Button size="sm" variant="primary" disabled={!consent||!key.trim()||busy} onClick={()=>{void start()}}>{busy?'正在校验完整链路':'验证并启用（本次运行）'}</Button>
        {busy&&<Button size="sm" onClick={()=>{pending.current?.abort();pending.current=null;setBusy(false);setError('已取消校验')}}>取消</Button>}
      </div>
    </>}
    {state.active&&<Button size="sm" onClick={()=>{disableThsDisplay();setConsent(false);setError('')}}>停用并清除会话凭据</Button>}
    {error&&<span role="alert" className={styles.settingDesc}>{error}</span>}
  </div>;
}
