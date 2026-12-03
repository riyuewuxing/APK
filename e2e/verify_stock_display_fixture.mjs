import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
const pkg='com.riyuewuxing.touzizhuanjia';
const adb=(...args)=>execFileSync('adb',args,{encoding:'utf8',timeout:30000}).trim();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const out='mobile_stock_fixture_evidence';
fs.mkdirSync(out,{recursive:true});
const report={fixtureOnly:true,native:false,workstationStarted:false,network:{},passed:false};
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
function fixtureEntries(){
  const symbol='sh600519',retrievedAt=Date.now()-120000;
  const quote={code:'600519',marketId:'1',name:'合成测试标的',price:100.25,prevClose:99.25,open:99.5,high:101,low:98.5,change:1,changePercent:1.007556675,volume:10000,amount:1000,pe:20,pb:2,turnoverRate:0.4,volumeRatio:1.1,circulatingMarketCap:100,totalMarketCap:200,bid:[],ask:[],time:'20261130150000',source:'fixture',timestamp:Date.UTC(2026,10,30,7)};
  const timeline={code:symbol,date:'2026-11-30',preClose:99.25,data:Array.from({length:30},(_,i)=>({time:'09:'+String(30+i).padStart(2,'0'),price:99.5+i*.03,avgPrice:99.5+i*.015,volume:100,amount:9950+i*3}))};
  const bars=Array.from({length:60},(_,i)=>{const date=new Date(Date.UTC(2026,8,1+i)).toISOString().slice(0,10),open=95+i*.07;return {code:'600519',date,open,high:open+.6,low:open-.2,close:open+.3,volume:10000+i,amount:1000000,amplitude:0.8,changePercent:0.1,change:0.1,turnoverRate:0.2};});
  const entries=[['quote','v1',quote],['timeline','v1',timeline],['history','daily:qfq',bars]].map(([kind,variant,data])=>['mobile-stock-display-v1:'+symbol+':'+kind+':'+variant,{version:1,symbol,kind,variant,retrievedAt,data}]);
  return {symbol,retrievedAt,entries};
}
const stateExpr="(()=>{const e=document.querySelector('[data-testid=stock-display-receipts]');return {quote:e?.dataset.quoteSource,timeline:e?.dataset.timelineSource,history:e?.dataset.historySource,text:e?.innerText,body:document.body.innerText.includes('合成测试标的'),canvases:[...document.querySelectorAll('canvas')].filter(c=>{if(c.width<50||c.height<50)return false;const ctx=c.getContext('2d');if(!ctx)return false;const d=ctx.getImageData(0,0,c.width,c.height).data;for(let i=3;i<d.length;i+=Math.max(4,Math.floor(d.length/5000/4)*4))if(d[i])return true;return false;}).length};})()";
try{
  adb('shell','cmd','connectivity','airplane-mode','enable');
  adb('shell','svc','wifi','disable');adb('shell','svc','data','disable');
  await connect();report.native=true;
  report.network.offline=await wait("navigator.onLine",x=>x===false,30000);
  const fixture=fixtureEntries();
  fixture.retrievedAt=await evaluate('Date.now()-120000');
  const board={rank:1,code:'hangye_FIXTURE',name:'合成行业板块',price:100,change:1,changePercent:1,amount:12345,totalMarketCap:null,turnoverRate:null,riseCount:null,fallCount:null,leadingStock:null,leadingStockChangePercent:null,source:'fixture',priceScale:'avg_price'};
  const boardEntry={version:1,kind:'industry',code:board.code,retrievedAt:fixture.retrievedAt,rows:[{rank:1,code:'600519',name:'合成成分股',price:100.25,changePercent:1,amount:1000,turnoverRate:0.2,pe:20}]};
  const boardFixtures=[['public-market-v1:/api/market/boards/industry',{retrievedAt:fixture.retrievedAt,rows:[board]}],['mobile-board-display-v1:industry:'+board.code,boardEntry]];
  await evaluate("(()=>{for(const [k,v] of "+JSON.stringify(boardFixtures)+")localStorage.setItem(k,JSON.stringify(v));return true})()");
  for(const [,entry] of fixture.entries) entry.retrievedAt=fixture.retrievedAt;
  const snapshotExpr="(()=>({origin:location.origin,href:location.href,now:Date.now(),online:navigator.onLine,native:window.Capacitor?.isNativePlatform?.(),entries:Object.keys(localStorage).filter(k=>k.startsWith('mobile-stock-display-v1:')).map(k=>({key:k,at:JSON.parse(localStorage.getItem(k)).retrievedAt})),sentinel:localStorage.getItem('fixture-private-research-sentinel')}))()";
  report.seeded={symbol:fixture.symbol,retrievedAt:fixture.retrievedAt,count:fixture.entries.length};
  await evaluate("(()=>{const items="+JSON.stringify(fixture.entries)+";for(const [k,v] of items)localStorage.setItem(k,JSON.stringify(v));localStorage.setItem('fixture-private-research-sentinel','keep');return true})()");
  report.beforeRestart=await evaluate(snapshotExpr);
  if(report.beforeRestart.entries.length!==3)throw Error('Fixture seed write missing');
  // WebView commits localStorage asynchronously. Verify persistence across reload before killing the process.
  await sleep(1500);
  await evaluate("location.reload();true").catch(()=>{});
  await sleep(1500);
  report.afterReload=await wait(snapshotExpr,x=>x?.entries?.length===3&&x.sentinel==='keep',15000);
  ws.close();ws=null;adb('shell','am','force-stop',pkg);
  await connect();
  await wait("navigator.onLine",x=>x===false,30000);
  report.afterRestart=await evaluate(snapshotExpr);
  if(report.afterRestart.entries.length!==3||report.afterRestart.sentinel!=='keep')throw Error('Fixture storage not preserved across force-stop');
  await evaluate("location.assign('/s/sh600519')");
  report.restored=await wait(stateExpr,x=>x?.quote==='snapshot'&&x.timeline==='snapshot'&&x.history==='snapshot'&&x.body&&x.canvases>=2&&x.text.includes('非实时'),90000);
  await sleep(800);report.screenshotSha256=shot('stock-offline-fixture');
  await evaluate("(()=>{const b=[...document.querySelectorAll('button')].find(e=>e.innerText.trim()==='周K');if(!b)throw Error('Weekly control absent');b.click();return true;})()");
  await wait(stateExpr,x=>x?.history==='unavailable'&&x.text.includes('当前周期尚无已核验读取'));
  await evaluate("(()=>{const b=[...document.querySelectorAll('button')].find(e=>e.innerText.trim()==='日K');if(!b)throw Error('Daily control absent');b.click();return true;})()");
  await wait(stateExpr,x=>x?.history==='snapshot'&&x.canvases>=2);
  report.periodIsolationPassed=true;
  await evaluate("(()=>{const c=[...document.querySelectorAll('canvas')].filter(c=>c.width>50&&c.height>50).at(-1);if(!c)throw Error('No chart');c.scrollIntoView({block:'center'});return true})()");
  await sleep(800);shot('stock-chart-offline-fixture');
  const kept=await evaluate("(()=>{const keys="+JSON.stringify(fixture.entries.map(([k])=>k))+";return keys.map(k=>JSON.parse(localStorage.getItem(k)).retrievedAt)})()");
  if(kept.some(t=>t!==fixture.retrievedAt))throw Error('Snapshot timestamp changed');
  report.originalTimestampsPreserved=true;
  await evaluate("location.assign('/boards/industry/hangye_FIXTURE')");
  report.boardRestored=await wait("(()=>({board:document.querySelector('[data-testid=board-detail-source]')?.innerText,source:document.querySelector('[data-testid=board-constituent-source]')?.dataset.source,label:document.querySelector('[data-testid=board-constituent-source]')?.innerText,body:document.body.innerText.includes('合成行业板块')&&document.body.innerText.includes('合成成分股'),banner:document.querySelector('[data-testid=market-workstation-status]')?.innerText||''}))()",x=>x?.body&&x.source==='snapshot'&&x.board.includes('非实时')&&x.label.includes('非实时')&&!x.banner.includes('实时行情照常刷新'),45000);
  await evaluate("document.querySelector('[data-testid=board-constituent-source]').scrollIntoView({block:'center'})");
  await sleep(700);shot('board-constituents-offline-fixture');
  const boardTimes=await evaluate("(()=>("+JSON.stringify(boardFixtures.map(([k])=>k))+").map(k=>JSON.parse(localStorage.getItem(k)).retrievedAt))()");
  if(boardTimes.some(t=>t!==fixture.retrievedAt))throw Error('Board time changed');
  report.boardCompactEmpty=await evaluate("(()=>{const e=[...document.querySelectorAll('*')].find(e=>e.childElementCount===0&&e.innerText==='暂无可用板块 K 线');return e?.getBoundingClientRect().height||0})()");
  await evaluate("location.assign('/heatmap')");
  await click('[data-testid=markets-selector-cn]');
  await click('[data-testid=markets-view-boards]');
  report.boardList=await wait("document.querySelector('[data-testid=board-list-receipt][data-kind=industry]')?.innerText||''",t=>t.includes('非实时'));
  await click('[data-testid=markets-view-rankings]');
  report.rankings=await wait("document.querySelector('[data-testid=board-list-receipt][data-kind=industry]')?.innerText||''",t=>t.includes('非实时'));
  await click('[data-testid=markets-view-heatmap]');
  await click('[data-testid=markets-selector-hk]');
  report.externalFallback=await wait("(()=>{const a=document.querySelector('[data-testid=external-heatmap-fallback]');return a?{href:a.href,rel:a.rel,referrerPolicy:a.referrerPolicy}:null})()",x=>x?.href==='https://www.tradingview.com/heatmap/stock/'&&x.rel.includes('noreferrer')&&x.referrerPolicy==='no-referrer',45000);
  report.outerUnavailableStatus=await wait("Array.from(document.querySelectorAll('span')).map(e=>e.innerText).find(t=>t.startsWith('港股 · ')&&t.includes('行情暂不可用'))||''",t=>t.includes('行情暂不可用')&&!t.includes('同步中'));
  await sleep(500);shot('outer-view-fallback');
  // Test the actual OS navigation while offline, without sending market requests.
  const handler=adb('shell','cmd','package','resolve-activity','--brief','-a','android.intent.action.VIEW','-d','https://www.tradingview.com/heatmap/stock/');
  report.externalBrowser={handler:handler.split('\n').at(-1),opened:false};
  if(!handler.includes('No activity found')&&handler.includes('/')){
    await evaluate("document.querySelector('[data-testid=external-heatmap-fallback]').click();true").catch(()=>{});
    for(let i=0;i<20;i++){
      const top=adb('shell','dumpsys','activity','activities').split('\n').filter(l=>/topResumedActivity|mResumedActivity|ResumedActivity:/.test(l)).join(' ');
      if(top&&!top.includes(pkg)&&/ActivityRecord/.test(top)){report.externalBrowser.opened=true;report.externalBrowser.top=top.trim().slice(0,500);break;}
      await sleep(500);
    }
    if(!report.externalBrowser.opened)throw Error('External browser/chooser did not become foreground');
    shot('external-browser-offline');
    ws.close();ws=null;await connect();
    if(await evaluate('location.origin')!=='https://localhost')throw Error('External URL replaced trusted app origin');
  }else{report.externalBrowser.note='No registered URL handler on emulator; actual navigation not verified';}
  await evaluate("location.assign('/settings?tab=mobile')");
  report.cacheBefore=await wait("document.querySelector('[data-testid=public-market-cache-settings]')?.innerText||''",t=>t.includes('个股报价及图表快照 3 项')&&t.includes('板块成分股快照 1 项')&&t.includes('A 股板块历史快照 1/2'));
  await evaluate("document.querySelector('[data-testid=public-market-cache-settings]').scrollIntoView({block:'center'})");await sleep(500);shot('stock-cache-settings');
  await evaluate("(()=>{const card=document.querySelector('[data-testid=public-market-cache-settings]');const b=[...card.querySelectorAll('button')].find(e=>e.innerText.includes('清空公共行情快照'));if(!b)throw Error('clear unavailable');b.click();return true;})()");
  report.cacheAfter=await wait("document.querySelector('[data-testid=public-market-cache-settings]')?.innerText||''",t=>t.includes('个股报价及图表快照 0 项')&&t.includes('板块成分股快照 0 项')&&t.includes('A 股板块历史快照 0/2'));
  report.researchSentinel=await evaluate("localStorage.getItem('fixture-private-research-sentinel')");
  if(report.researchSentinel!=='keep')throw Error('Research sentinel erased');
  const empty=await evaluate("Object.keys(localStorage).filter(k=>k.startsWith('mobile-stock-display-v1:')).length");
  if(empty!==0)throw Error('Stock display cache not cleared');
  if(await evaluate("Object.keys(localStorage).some(k=>k.startsWith('mobile-board-display-v1:')||k.startsWith('public-market-v1:/api/market/boards/'))"))throw Error('Board cache not cleared');
  // All market assertions above ran with no workstation. Only now start an
  // isolated loopback-only mock for the research-sync regression.
  const mockToken='fixture-native-sync-token-0001';
  const researchKeys=['/api/research/FIXTURE_ID?asset_type=stock','/api/research/FIXTURE_ID?asset_type=fund'];
  const outerKey='/api/market/global/overview?market=eu&sort_by=market_cap&limit=160';
  const outerAt='2026-12-02 16:00:00';
  const outerStocks=[{symbol:'FIXTURE:EU1',raw_code:'EU1',market:'eu',name:'合成欧股',en_name:'Synthetic EU',currency:'EUR',price:10,change_pct:1,volume:100,market_cap:1000,amount:100,sector_key:'fixture-sector',sector:'合成行业',industry:'合成行业'}];
  const outerSector={board_code:'fixture-sector',name:'合成行业',change_pct:1,change_method:'equal_weighted',total_market_cap:1000,total_amount:100,rise_count:1,fall_count:0,flat_count:0,constituent_count:1,leading_stock_symbol:'FIXTURE:EU1',leading_stock_name:'合成欧股',leading_stock_pct:1};
  const outerPayload={market:'eu',market_label:'欧股',currency:'EUR',status:'OK',as_of_bj:outerAt,session:{state:'CLOSED',label:'收盘',exchange_tz:'Europe/Berlin'},summary:{total_count:1,rise_count:1,fall_count:0,flat_count:0,total_amount:100,total_market_cap:1000,index_anchors:[]},sectors:[outerSector],sub_industries:[],stocks:outerStocks,stale:false,warnings:[],research_only:true,execution_allowed:false};
  const port=18502;
  let acceptedRequests=0;
  const bundleTime=Date.now()-3000;
  const server=createServer((req,res)=>{
    const path=new URL(req.url,'http://127.0.0.1').pathname;
    const headers={'Content-Type':'application/json','Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Authorization, Content-Type','Connection':'close'};
    if(req.method==='OPTIONS'){res.writeHead(204,headers);res.end();return;}
    const reply=(status,body)=>{res.writeHead(status,headers);res.end(JSON.stringify(body));};
    if(path==='/api/health'){reply(200,{status:'ok',research_only:true,execution_allowed:false});return;}
    if(path==='/api/mobile/offline-bundle'){
      if(req.headers.authorization!=='Bearer '+mockToken){reply(401,{detail:'synthetic authorization required'});return;}
      acceptedRequests++;
      const replay=acceptedRequests>1;
      reply(200,{bundle_version:1,generated_at:new Date(bundleTime-(replay?60000:0)).toISOString(),backend_commit:null,
        entry_count:3,skipped_count:0,research_only:true,execution_allowed:false,
        entries:{...Object.fromEntries(researchKeys.map((k,i)=>[k,{synthetic:true,kind:i===0?'stock':'fund',revision:replay?'older':'newer'}])),[outerKey]:outerPayload}});
      return;
    }
    reply(404,{detail:'not part of this synthetic test'});
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve)});
  try{
    adb('reverse','tcp:'+port,'tcp:'+port);
    // Establish a synthetic pairing, never use the real desktop or any private credential.
    // Drive the actual pairing UI rather than bypassing it with a stored config.
    const lanUrl='http://127.0.0.1:'+port;
    const first='http://127.0.0.1:'+(port+1);
    const code=Buffer.from(JSON.stringify({v:1,lan_url:first,lan_urls:[first,lanUrl],device_token:mockToken})).toString('base64');
    await wait("Boolean(document.querySelector('#mobile-pairing-input'))",Boolean,30000);
    await evaluate("(()=>{const input=document.querySelector('#mobile-pairing-input');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,"+JSON.stringify(code)+");input.dispatchEvent(new Event('input',{bubbles:true}));return true})()");
    await evaluate("(()=>{const b=[...document.querySelectorAll('button')].find(e=>e.innerText.trim()==='导入并连接');if(!b)throw Error('pairing control missing');b.click();return true})()");
    const config=await wait("JSON.parse(localStorage.getItem('tz.mobile.connection.v1')||'null')",x=>x?.lanUrl===first&&x.lanUrls?.includes(lanUrl)&&x.deviceToken===mockToken&&typeof x.cacheScope==='string',30000);
    await wait("document.body.innerText.includes('局域网直连已通')",Boolean,45000);
    report.pairingUi={selectedPort:port,unreachableCandidate:port+1,scopeGenerated:true,multiEndpointFallback:true};
    shot('native-pairing-ui');
    await wait("Boolean(document.querySelector('[data-testid=offline-sync-settings]'))",Boolean,30000);
    const rowsExpr="(async()=>{const db=await new Promise((ok,no)=>{const r=indexedDB.open('tz_offline_snapshots_v2',1);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});try{const rows=await new Promise((ok,no)=>{const r=db.transaction('snapshots','readonly').objectStore('snapshots').getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});return rows.filter(r=>"+JSON.stringify(researchKeys)+".includes(r.key)).map(r=>({key:r.key,scope:r.scope,kind:r.payload?.kind,synthetic:r.payload?.synthetic===true,fetchedAt:r.fetched_at,revision:r.payload?.revision}))}finally{db.close()}})()";
    const statsExpr="document.querySelector('[data-testid=offline-sync-stats]')?.innerText||''";
    await evaluate("(()=>{const c=document.querySelector('[data-testid=offline-sync-settings]');const b=[...c.querySelectorAll('button')].find(e=>e.innerText.trim()==='同步研究成果');if(!b)throw Error('sync control missing');b.click();return true})()");
    const saved=await wait(rowsExpr,x=>x?.length===2&&x.every(r=>r.synthetic&&r.scope===config.cacheScope),90000);
    if(acceptedRequests!==1)throw Error('Expected exactly one authorized bundle request');
    await wait(statsExpr,x=>x.includes('已持久化 3 项')&&!x.includes('最近全量同步 无'),15000);
    shot('research-sync-native');
    // Replay an older bundle through the real sync control, checking disk, not just memory.
    await evaluate("(()=>{const c=document.querySelector('[data-testid=offline-sync-settings]');const b=[...c.querySelectorAll('button')].find(e=>e.innerText.trim()==='同步研究成果');if(!b||b.disabled)throw Error('sync control not ready');b.click();return true})()");
    const staleRejected=await wait("(()=>{const c=document.querySelector('[data-testid=offline-sync-settings]');const b=[...c.querySelectorAll('button')].find(e=>e.innerText.trim()==='同步研究成果');return Boolean(b&&!b.disabled)})()",x=>acceptedRequests===2&&x,90000);
    const afterReplay=await evaluate(rowsExpr);
    if(!staleRejected||JSON.stringify(saved)!==JSON.stringify(afterReplay)||afterReplay.some(r=>r.revision!=='newer'))throw Error('Older research bundle replaced newer disk records');
    // Set typography using actual app controls before killing the process.
    await click('[data-testid=global-font-trigger]');
    await evaluate("(()=>{const c=document.querySelector('[data-testid=global-font-popover]');const b=[...c.querySelectorAll('button')].find(e=>e.innerText.includes('舒适'));if(!b)throw Error('font preset missing');b.click();return true})()");
    await wait("document.documentElement.style.getPropertyValue('--font-scale')",x=>x==='1.15',10000);
    await click('[data-testid=global-font-trigger]');
    // Remove the only reachable workstation before force-stop; no external market network.
    adb('reverse','--remove','tcp:'+port);
    ws.close();ws=null;adb('shell','am','force-stop',pkg);
    await connect();
    await wait("navigator.onLine",x=>x===false,30000);
    await evaluate("location.assign('/settings?tab=mobile')");
    await wait(statsExpr,x=>x.includes('已持久化 3 项'),30000);
    const restored=await wait(rowsExpr,x=>x?.length===2&&x.every(r=>r.synthetic&&r.scope===config.cacheScope),15000);
    if(JSON.stringify(restored)!==JSON.stringify(saved))throw Error('Research snapshot identity or timestamp changed after restart');
    const fontAfter=await wait("document.documentElement.style.getPropertyValue('--font-scale')",x=>x==='1.15',10000);
    shot('research-sync-native-restart');
    // Newly fixed mismatch: a 500-limit market request must recover the exact
    // 160-limit synchronized sample after the only workstation disappears.
    await evaluate("location.assign('/heatmap')");
    await click('[data-testid=markets-view-heatmap]');
    await click('[data-testid=markets-selector-eu]');
    const outerExpr="(()=>{const e=document.querySelector('[data-testid=outer-market-source]');const f=document.querySelector('[data-testid=market-chart-frame]');const c=f&&[...f.querySelectorAll('canvas')].find(c=>c.width>50&&c.height>50);let painted=false;if(c){const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;for(let i=3;i<d.length;i+=Math.max(4,Math.floor(d.length/5000/4)*4))if(d[i]){painted=true;break}}return {market:e?.dataset.market,stale:e?.dataset.stale,asOf:e?.dataset.asOf,label:e?.innerText,chart:f?.dataset.chartKey,painted}})()";
    report.nativeOuterSynced=await wait(outerExpr,x=>x?.market==='eu'&&x.stale==='true'&&x.asOf===outerAt&&x.label.includes('160')&&x.label.includes('非实时')&&x.chart==='eu'&&x.painted,45000);
    shot('outer-synced-offline-fixture');
    await evaluate("location.assign('/settings?tab=mobile')");
    await wait("Boolean(document.querySelector('[data-testid=offline-sync-settings]'))",Boolean,30000);
    // Clearing research must not touch an actual public cache fixture.
    await evaluate("localStorage.setItem("+JSON.stringify(boardFixtures[0][0])+","+JSON.stringify(JSON.stringify(boardFixtures[0][1]))+");true");
    await evaluate("(()=>{const c=document.querySelector('[data-testid=offline-sync-settings]');const b=[...c.querySelectorAll('button')].find(e=>e.innerText.trim()==='清除研究快照');if(!b)throw Error('clear control missing');b.click();return true})()");
    await wait(rowsExpr,x=>x?.length===0,15000);
    await wait(statsExpr,x=>x.includes('已持久化 0 项'),15000);
    if(!await evaluate("Boolean(localStorage.getItem("+JSON.stringify(boardFixtures[0][0])+"))"))throw Error('Research clear erased public board');
    report.nativeResearch={synthetic:true,authorizedRequests:acceptedRequests,saved,staleRejected,afterReplay,restored,fontAfter,cleared:true,publicBoardPreserved:true};
    shot('research-sync-native-cleared');
  }finally{
    try{adb('reverse','--remove','tcp:'+port)}catch{}
    server.closeAllConnections();server.close();
  }
  report.passed=true;
}catch(e){report.error=String(e?.stack??e);try{report.diagnostics=await evaluate("(()=>({origin:location.origin,href:location.href,now:Date.now(),online:navigator.onLine,native:window.Capacitor?.isNativePlatform?.(),keys:Object.keys(localStorage).filter(k=>k.startsWith('mobile-stock-display-v1:')),body:document.body.innerText.slice(0,1200)}))()")}catch{};throw e}
finally{try{shot('final')}catch{};fs.writeFileSync(out+'/result.json',JSON.stringify(report,null,2));console.log('NATIVE_STOCK_FIXTURE_REPORT',JSON.stringify(report));ws?.close();}
