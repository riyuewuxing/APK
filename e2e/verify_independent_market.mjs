import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const pkg='com.riyuewuxing.touzizhuanjia';
const adb=(...args)=>execFileSync('adb',args,{encoding:'utf8'}).trim();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
fs.mkdirSync('mobile_market_evidence',{recursive:true});
adb('shell','am','start','-W','-n',pkg+'/.MainActivity');
let target;
for(let i=0;i<60;i++){
  try{
    const pid=adb('shell','pidof',pkg).split(/\s+/)[0];
    if(pid && adb('shell','cat','/proc/net/unix').includes('webview_devtools_remote_'+pid)){
      adb('forward','tcp:9222','localabstract:webview_devtools_remote_'+pid);
      target=(await (await fetch('http://127.0.0.1:9222/json/list')).json()).find(x=>x.type==='page'&&x.webSocketDebuggerUrl);
      if(target)break;
    }
  }catch{}
  await sleep(1000);
}
if(!target)throw Error('No application WebView');
const ws=new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('CDP open timeout')),10000);ws.onopen=()=>{clearTimeout(t);resolve()};ws.onerror=reject;});
let id=0;
function evaluate(expression){
  return new Promise((resolve,reject)=>{
    const n=++id;
    const t=setTimeout(()=>{ws.removeEventListener('message',handler);reject(Error('CDP timeout'));},15000);
    function handler(e){
      const m=JSON.parse(e.data);
      if(m.id!==n)return;
      clearTimeout(t);ws.removeEventListener('message',handler);
      if(m.error||m.result?.exceptionDetails)reject(Error(JSON.stringify(m)));
      else resolve(m.result?.result?.value);
    }
    ws.addEventListener('message',handler);
    ws.send(JSON.stringify({id:n,method:'Runtime.evaluate',params:{expression,awaitPromise:true,returnByValue:true}}));
  });
}
async function wait(expression,check,timeout=60000){
  const end=Date.now()+timeout;let last;
  while(Date.now()<end){
    try{last=await evaluate(expression);if(check(last))return last;}catch(e){last=String(e);}
    await sleep(500);
  }
  throw Error('Assertion timeout: '+JSON.stringify(last));
}
const shot=name=>fs.writeFileSync('mobile_market_evidence/'+name+'.png',execFileSync('adb',['exec-out','screencap','-p']));
const receiptExpr="({label:document.querySelector('[data-testid=board-market-source]')?.innerText||'',canvas:!!document.querySelector('canvas'),body:document.body.innerText.slice(0,1500)})";
try{
  await wait("Boolean(window.Capacitor?.isNativePlatform?.())",Boolean);
  await wait("Boolean(document.querySelector('[aria-label=\"移动端主导航\"]'))",Boolean);
  await evaluate("location.assign('/heatmap')");
  let industry=await wait(receiptExpr,x=>x?.canvas&&x.label.includes('手机联网'));
  shot('01-industry');
  await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.innerText.trim()==='概念')?.click()");
  let concept=await wait(receiptExpr,x=>x?.canvas&&x.label.includes('手机联网')&&documentSafe(x));
  // Verify actual concept snapshot in storage, not just a previous industry receipt.
  const snapshots=await evaluate("Object.fromEntries(['industry','concept'].map(k=>{let x=JSON.parse(localStorage.getItem('public-market-v1:/api/market/boards/'+k)||'null');return [k,x?{count:x.rows.length,first:x.rows[0].name,retrievedAt:x.retrievedAt}:null]}))");
  if(!snapshots.industry||!snapshots.concept||snapshots.industry.count<10||snapshots.concept.count<10)throw Error('Missing real snapshot '+JSON.stringify(snapshots));
  shot('02-concept');
  fs.writeFileSync('mobile_market_evidence/result.json',JSON.stringify({native:true,workstationStarted:false,industry,concept,snapshots},null,2));
}finally{shot('final');ws.close();}
function documentSafe(x){return Boolean(x.label);}
