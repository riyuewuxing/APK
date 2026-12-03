import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
const pkg='com.riyuewuxing.touzizhuanjia';
const adb=(...args)=>execFileSync('adb',args,{encoding:'utf8',timeout:30000}).trim();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const out='mobile_market_evidence';
const markets=['hk','us','jp','kr','eu'];
fs.mkdirSync(out,{recursive:true});
const report={native:false,workstationStarted:false,online:{},offline:{},network:{}};
let ws=null;
let nextId=0;
const shotHashes=new Set();
function shot(name,unique=false){const bytes=execFileSync('adb',['exec-out','screencap','-p'],{timeout:15000});const hash=createHash('sha256').update(bytes).digest('hex');if(unique&&shotHashes.has(hash))throw Error('Duplicate screen capture '+name);if(unique)shotHashes.add(hash);fs.writeFileSync(out+'/'+name+'.png',bytes);return hash;}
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
const chart = "(()=>{const frame=document.querySelector('[data-testid=market-chart-frame]');if(!frame)return null;const canvases=[...frame.querySelectorAll('canvas')].filter(c=>c.width>50&&c.height>50&&c.getBoundingClientRect().width>50&&c.getBoundingClientRect().height>50);if(!canvases.length)return null;let hash=2166136261,opaque=0;for(const c of canvases){const ctx=c.getContext('2d');if(!ctx)continue;const d=ctx.getImageData(0,0,c.width,c.height).data;const step=Math.max(4,Math.floor(d.length/4096/4)*4);for(let i=0;i<d.length-3;i+=step){if(d[i+3])opaque++;hash=Math.imul(hash^d[i]^((d[i+1]<<8)|(d[i+2]<<16)|(d[i+3]<<24)),16777619);}}return {key:frame.dataset.chartKey,count:Number(frame.dataset.chartCount),hash:String(hash>>>0),opaque};})()";
const boardExpr="(()=>{const e=document.querySelector('[data-testid=board-market-source]');return {kind:e?.dataset.kind,source:e?.dataset.source,at:Number(e?.dataset.retrievedAt||0),label:e?.innerText,canvas:"+chart+"};})()";
const outerExpr="(()=>{const e=document.querySelector('[data-testid=outer-market-source]');return {market:e?.dataset.market,source:e?.dataset.source,stale:e?.dataset.stale,asOf:e?.dataset.asOf,label:e?.innerText,canvas:"+chart+"};})()";
const signatures={online:new Set(),offline:new Set()};
async function visit(kind,offline){
  const isBoard=kind==='industry'||kind==='concept';
  if(isBoard){
    await click('[data-testid=markets-selector-cn]');
    const label=kind==='industry'?'行业':'概念';
    await wait("Array.from(document.querySelectorAll('button')).some(b=>b.innerText.trim()==="+JSON.stringify(label)+")",Boolean);
    await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.innerText.trim()==="+JSON.stringify(label)+").click()");
  }else await click('[data-testid=markets-selector-'+kind+']');
  const expr=isBoard?boardExpr:outerExpr;
  const phase=offline?'offline':'online';
  const valid=x=>x?.canvas?.key===kind&&x.canvas.count>=5&&x.canvas.opaque>100&&
    !signatures[phase].has(x.canvas.hash)&&
    (isBoard?x.kind===kind&&x.source===(offline?'snapshot':'mobile')&&x.at>0:
      x.market===kind&&x.source==='tradingview_mobile'&&x.stale===String(offline)&&Boolean(x.asOf));
  let observed=await wait(expr,valid);
  // DOM receipt may appear before ECharts and the Android compositor finish painting.
  for(let i=0;i<12;i++){
    await sleep(550);
    const next=await evaluate(expr);
    if(valid(next)&&next.canvas.hash===observed.canvas.hash){
      await evaluate("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))");
      await sleep(250);
      const final=await evaluate(expr);
      if(valid(final)&&final.canvas.hash===next.canvas.hash){
        signatures[phase].add(final.canvas.hash);
        return final;
      }
    }
    if(valid(next))observed=next;
  }
  throw Error('Chart did not settle: '+kind+' '+JSON.stringify(observed));
}
async function navigate(){
  await evaluate("location.assign('/heatmap')");
  await wait("Boolean(document.querySelector('[data-testid=markets-selector-cn]'))",Boolean);
}
async function stored(){
  return evaluate("Object.fromEntries(['industry','concept','hk','us','jp','kr','eu'].map(k=>{const isBoard=k==='industry'||k==='concept';const x=JSON.parse(localStorage.getItem(isBoard?'public-market-v1:/api/market/boards/'+k:'independent-global-v1:'+k)||'null');return [k,x?{count:(isBoard?x.rows:x.raw).length,retrievedAt:isBoard?x.retrievedAt:x.fetchedAt}:null]}))");
}
function validateStored(x){
  for(const k of ['industry','concept',...markets])if(!x[k]||x[k].count<10||!(x[k].retrievedAt>0))throw Error('Missing snapshot '+k+': '+JSON.stringify(x[k]));
}
try{
  await connect();
  report.native=true;
  report.network.online=await evaluate("navigator.onLine");
  if(report.network.online!==true)throw Error('Device offline at start');
  await navigate();
  for(const k of ['industry','concept',...markets]){
    report.online[k]=await visit(k,false);
    report.online[k].screenshotSha256=shot('online-'+k,true);
    console.log('NATIVE_ONLINE',k,JSON.stringify(report.online[k]));
  }
  // Switch to rankings and a board matrix for the current market.
  await click('[data-testid=markets-view-rankings]');
  await wait("document.querySelectorAll('tbody tr').length",n=>n>5);
  shot('online-eu-rankings');
  await click('[data-testid=markets-view-boards]');
  await wait("document.querySelectorAll('tbody tr').length",n=>n>0);
  shot('online-eu-board');
  const before=await stored();validateStored(before);report.snapshotsBefore=before;
  ws.close();ws=null;
  adb('shell','am','force-stop',pkg);
  adb('shell','cmd','connectivity','airplane-mode','enable');
  adb('shell','svc','wifi','disable');
  adb('shell','svc','data','disable');
  await connect();
  report.network.offline=await wait("navigator.onLine",x=>x===false,30000);
  await navigate();
  for(const k of ['industry','concept',...markets]){
    report.offline[k]=await visit(k,true);
    report.offline[k].screenshotSha256=shot('offline-'+k,true);
    console.log('NATIVE_OFFLINE',k,JSON.stringify(report.offline[k]));
  }
  const after=await stored();validateStored(after);report.snapshotsAfter=after;
  for(const k of Object.keys(before)){
    if(after[k].retrievedAt!==before[k].retrievedAt||after[k].count!==before[k].count)throw Error('Snapshot changed after offline restart: '+k);
  }
  for(const k of ['industry','concept'])if(report.offline[k].at!==before[k].retrievedAt)throw Error('Board timestamp differs: '+k);
  for(const k of markets)if(report.offline[k].asOf!==report.online[k].asOf)throw Error('Market timestamp differs: '+k);
  // Dedicated cache UI: verify all seven groups and clear only on this disposable test emulator.
  await evaluate("location.assign('/settings?tab=mobile')");
  const stats=await wait("document.querySelector('[data-testid=public-market-cache-settings]')?.innerText||''",t=>t.includes('7/7'));
  await evaluate("document.querySelector('[data-testid=public-market-cache-settings]').scrollIntoView({block:'center'})");
  await sleep(700);
  shot('public-cache-settings');
  const cleared=await evaluate("(()=>{const card=document.querySelector('[data-testid=public-market-cache-settings]');const b=[...card.querySelectorAll('button')].find(e=>e.innerText.includes('清空公共行情快照'));if(!b)return false;b.click();return true;})()");
  if(!cleared)throw Error('Missing public cache clear control');
  await wait("document.querySelector('[data-testid=public-market-cache-settings]')?.innerText||''",t=>t.includes('0/7'));
  const empty=await stored();
  if(Object.values(empty).some(Boolean))throw Error('Public snapshots not cleared');
  report.cacheSettings={before:stats,after:empty};
  report.passed=true;
}catch(e){report.error=String(e?.stack??e);throw e;}
finally{
  try{shot('final');}catch{}
  fs.writeFileSync(out+'/result.json',JSON.stringify(report,null,2));
  console.log('NATIVE_ACCEPTANCE_REPORT',JSON.stringify(report));
  ws?.close();
  try{adb('shell','cmd','connectivity','airplane-mode','disable');adb('shell','svc','wifi','enable');adb('shell','svc','data','enable');}catch{}
}
