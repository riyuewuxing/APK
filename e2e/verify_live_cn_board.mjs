import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const pkg='com.riyuewuxing.touzizhuanjia';
const adb=(...args)=>execFileSync('adb',args,{encoding:'utf8',timeout:30000}).trim();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const out='mobile_live_board_evidence';
fs.mkdirSync(out,{recursive:true});
const report={fixtureOnly:false,native:false,workstationStarted:false,online:{},offline:{},network:{},passed:false};
let ws=null;
let nextId=0;
async function connect(){
  adb('shell','am','start','-W','-n',pkg+'/.MainActivity');
  let target;
  for(let i=0;i<60;i++){
    try{
      const pid=adb('shell','pidof',pkg).split(/\s+/)[0];
      if(pid&&adb('shell','cat','/proc/net/unix').includes('webview_devtools_remote_'+pid)){
        adb('forward','tcp:9222','localabstract:webview_devtools_remote_'+pid);
        target=(await(await fetch('http://127.0.0.1:9222/json/list',{signal:AbortSignal.timeout(5000)})).json()).find(x=>x.type==='page'&&x.webSocketDebuggerUrl);
        if(target)break;
      }
    }catch{}
    await sleep(1000);
  }
  if(!target)throw Error('No application WebView');
  ws=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{
    const t=setTimeout(()=>reject(Error('CDP open timeout')),10000);
    ws.onopen=()=>{clearTimeout(t);resolve();};ws.onerror=reject;
  });
  await wait("Boolean(window.Capacitor?.isNativePlatform?.())",Boolean);
  await wait("Boolean(document.querySelector('[aria-label=\"移动端主导航\"]'))",Boolean);
}
function evaluate(expression){
  return new Promise((resolve,reject)=>{
    const id=++nextId;
    const socket=ws;
    const t=setTimeout(()=>{socket.removeEventListener('message',handler);reject(Error('CDP timeout'));},15000);
    function handler(e){
      const m=JSON.parse(e.data);if(m.id!==id)return;
      clearTimeout(t);socket.removeEventListener('message',handler);
      if(m.error||m.result?.exceptionDetails)reject(Error(JSON.stringify(m)));
      else resolve(m.result?.result?.value);
    }
    socket.addEventListener('message',handler);
    socket.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,awaitPromise:true,returnByValue:true}}));
  });
}
async function wait(expression,check,timeout=75000){
  const end=Date.now()+timeout;let last;
  while(Date.now()<end){
    try{last=await evaluate(expression);if(check(last))return last;}catch(e){last=String(e);}
    await sleep(500);
  }
  throw Error('Assertion timeout: '+JSON.stringify(last));
}
async function click(selector){
  await wait("Boolean(document.querySelector("+JSON.stringify(selector)+"))",Boolean);
  if(!await evaluate("(()=>{const e=document.querySelector("+JSON.stringify(selector)+");if(!e)return false;e.click();return true;})()"))throw Error('No control '+selector);
}
// Only the existing A-share UI routes, no extra provider endpoints, no credentials,
// no live quotes, names, screenshots or response bodies uploaded to public Actions.
const chartExpr="(()=>{const f=document.querySelector('[data-testid=market-chart-frame]');const e=document.querySelector('[data-testid=board-market-source]');const c=f&&Array.from(f.querySelectorAll('canvas')).find(c=>c.width>50&&c.height>50&&c.getBoundingClientRect().width>50);let painted=false;if(c){const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;for(let i=3;i<d.length;i+=Math.max(4,Math.floor(d.length/10000/4)*4)){if(d[i]){painted=true;break}}}return {kind:e?.dataset.kind,source:e?.dataset.source,at:Number(e?.dataset.retrievedAt||0),key:f?.dataset.chartKey,count:Number(f?.dataset.chartCount||0),painted}})()";
const snapshotExpr="(()=>Object.fromEntries(['industry','concept'].map(k=>{const x=JSON.parse(localStorage.getItem('public-market-v1:/api/market/boards/'+k)||'null');return [k,x?{count:x.rows.length,at:x.retrievedAt,sourceOk:x.rows.every(r=>r.source==='sina_sector_spot')}:null]})))()";
async function navigate(){
 await evaluate("location.assign('/heatmap');true").catch(()=>{});
 await click('[data-testid=markets-selector-cn]');
 await click('[data-testid=markets-view-heatmap]');
}
async function visit(kind,source){
 const label=kind==='industry'?'行业':'概念';
 const expr="(()=>{const b=[...document.querySelectorAll('button')].find(e=>e.innerText.trim()==="+JSON.stringify(label)+");if(!b)return false;b.click();return true})()";
 await wait(expr,Boolean,30000);
 return wait(chartExpr,x=>x?.kind===kind&&x?.key===kind&&x?.source===source&&x?.at>0&&x?.count>=5&&x.painted,45000);
}
try{
 report.clearResult=adb('shell','pm','clear',pkg);
 if(report.clearResult!=='Success')throw Error('Failed to clear disposable test app');
 const cleanEpoch=Number(adb('shell','date','+%s'))*1000;
 if(!Number.isFinite(cleanEpoch)||cleanEpoch<=0)throw Error('Device clock unavailable');
 await connect();report.native=true;report.network.online=await evaluate('navigator.onLine');
 if(!report.network.online)throw Error('Device network unavailable');
 report.cleanStart=true;
 report.unpaired=await evaluate("(()=>{const x=JSON.parse(localStorage.getItem('tz.mobile.connection.v1')||'{}');return !x.lanUrl&&!x.remoteUrl&&!x.deviceToken})()");
 if(!report.unpaired)throw Error('Unexpected workstation pairing');
 await navigate();
 for(const kind of ['industry','concept'])report.online[kind]=await visit(kind,'mobile');
 report.saved=await evaluate(snapshotExpr);
 for(const kind of ['industry','concept']){
  const x=report.saved[kind];if(!x||!x.sourceOk||x.count<5||x.at<cleanEpoch||x.at!==report.online[kind].at)throw Error('Direct Sina snapshot missing or identity mismatch '+kind);
 }
 ws.close();ws=null;adb('shell','am','force-stop',pkg);
 adb('shell','cmd','connectivity','airplane-mode','enable');adb('shell','svc','wifi','disable');adb('shell','svc','data','disable');
 await connect();report.network.offline=await wait("navigator.onLine",x=>x===false,30000);await navigate();
 for(const kind of ['industry','concept']){
   const x=await visit(kind,'snapshot');if(x.at!==report.saved[kind].at)throw Error('Snapshot timestamp changed '+kind);
   report.offline[kind]=x;
 }
 report.after=await evaluate(snapshotExpr);
 if(JSON.stringify(report.saved)!==JSON.stringify(report.after))throw Error('Snapshot changed after restart');
 report.passed=true;
}catch(e){
 report.error=String(e?.message??e).slice(0,600);
 try{report.last=await evaluate(chartExpr)}catch{}
 throw Error(report.error);
}finally{
 fs.writeFileSync(out+'/result.json',JSON.stringify(report,null,2));console.log('NATIVE_LIVE_BOARD_REPORT',JSON.stringify(report));
 ws?.close();try{adb('shell','cmd','connectivity','airplane-mode','disable');adb('shell','svc','wifi','enable');adb('shell','svc','data','enable')}catch{}
}
