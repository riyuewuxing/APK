/**
 * Display-only workstation snapshots. The same IndexedDB database/key format
 * as the mobile workstation is retained. No public market cache is touched.
 * Exact query identity, pairing scope, and durable purge epochs are mandatory.
 */
import { getMobileCacheScope, registerCachePurgeListener } from '@/platform/runtime';

export interface OfflineSnapshotEntry<T = unknown> {
  key: string;
  scope?: string;
  payload: T;
  fetched_at: string;
  backend_commit: string | null;
  source_url: string;
  cache_epoch?: string;
}
export interface OfflineCacheStats {
  count: number;
  latestFetchedAt: string | null;
  lastFullSyncAt: string | null;
  approxBytes: number;
  volatileCount: number;
}
type StoredRecord = OfflineSnapshotEntry & { storageKey: string; scope: string };
const SNAPSHOT_PREFIX = 'tz.offline_snapshot.v1:';
const LAST_SYNC_PREFIX = 'tz.offline_full_sync_at.v1:';
const EPOCH_PREFIX = 'tz.offline_purge_epoch.v1:';
const IDB_NAME = 'tz_offline_snapshots_v2';
const IDB_STORE = 'snapshots';
const CACHEABLE = [
  '/api/workbench','/api/radar','/api/research/','/api/v1/research/',
  '/api/research-observations/','/api/audit','/api/quantstats/tearsheet',
  '/api/market/global-pulse','/api/market/global/overview','/api/market/session-research',
  '/api/portfolio/xray','/api/paper-book/alipay','/api/eod/regime','/api/eod/journal','/api/scheduler/status',
];
const memory = new Map<string, OfflineSnapshotEntry>();
const durable = new Set<string>();
const hydrated = new Map<string, Promise<void>>();
let dbPromise: Promise<IDBDatabase | null> | null = null;
let mutationTail: Promise<void> = Promise.resolve();
let revision = 0;
let markerStorage: Storage | null = null;
const volatileMarkers = new Map<string,string>();
let markerSequence = 0;

function storage(): Storage | null {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}
function markerMap(s: Storage | null) {
  if (s !== markerStorage) { markerStorage = s; volatileMarkers.clear(); }
  return volatileMarkers;
}
function marker(key: string): string {
  const s = storage(), m = markerMap(s);
  try { return m.get(key) ?? s?.getItem(key) ?? ''; } catch { return m.get(key) ?? ''; }
}
function epoch(scope: string): string {
  const g=marker(EPOCH_PREFIX+'global'), p=marker(EPOCH_PREFIX+'scope:'+scope);
  return g || p ? g+'|'+p : '';
}
function invalidate(scope?: string) {
  const s=storage(), m=markerMap(s), key=EPOCH_PREFIX+(scope ? 'scope:'+scope : 'global');
  const token=Date.now().toString(36)+'-'+(++markerSequence)+'-'+Math.random().toString(36).slice(2);
  m.set(key,token);
  try { s?.setItem(key,token); } catch { /* still invalid in current process */ }
}
function canonicalKey(key:string):string {
  // Backend accepts case-insensitive asset types; no query removal or
  // fallback across types, sort orders, limits, or live-stock identities.
  return /^\/api\/(?:v1\/)?research\//.test(key)
    ? key.replace(/([?&]asset_type=)([A-Za-z_]+)(?=&|$)/g,(_,p,v)=>p+v.toLowerCase())
    : key;
}
export function isCacheableExpertEndpoint(path:string):boolean {
  const [clean,query='']=path.split('?');
  const q=new URLSearchParams(query);
  if (q.getAll('asset_type').length>1 || q.get('live_stock')?.toLowerCase()==='true') return false;
  if (clean==='/api/quantstats/tearsheet' && q.get('format')?.toLowerCase()==='html') return false;
  if (/\/intraday-t-(?:context|scenario)$/.test(clean)) return false;
  return CACHEABLE.some(prefix=>prefix.endsWith('/')?clean.startsWith(prefix):clean===prefix);
}
function keyFor(key:string,scope:string) { return SNAPSHOT_PREFIX+scope+':'+key; }
function valid(x:unknown,scope:string):x is OfflineSnapshotEntry {
  if (!x || typeof x!=='object') return false;
  const e=x as Partial<OfflineSnapshotEntry>;
  const at=typeof e.fetched_at==='string'?Date.parse(e.fetched_at):NaN;
  return typeof e.key==='string' && isCacheableExpertEndpoint(e.key) && 'payload' in e &&
    e.scope===scope && Number.isFinite(at) && at<=Date.now() && (e.cache_epoch??'')===epoch(scope);
}
function normalized<T>(e:OfflineSnapshotEntry,scope:string):OfflineSnapshotEntry<T> {
  return {key:canonicalKey(e.key),scope,payload:e.payload as T,fetched_at:e.fetched_at,
    backend_commit:typeof e.backend_commit==='string'?e.backend_commit:null,
    source_url:typeof e.source_url==='string'?e.source_url:'',
    cache_epoch:e.cache_epoch??''};
}
function remember(e:OfflineSnapshotEntry,scope:string,isDurable:boolean) {
  const n=normalized(e,scope), k=keyFor(n.key,scope), old=memory.get(k);
  if (!old || !valid(old,scope) || Date.parse(n.fetched_at)>=Date.parse(old.fetched_at)) {
    memory.set(k,n); if(isDurable)durable.add(k);else durable.delete(k);
  }
}
function enqueue<T>(fn:()=>Promise<T>):Promise<T> {
  const next=mutationTail.then(fn,fn);
  mutationTail=next.then(()=>{},()=>{});
  return next;
}
function openDb():Promise<IDBDatabase|null> {
  try {
    if(!globalThis.indexedDB)return Promise.resolve(null);
    if(dbPromise)return dbPromise;
    dbPromise=new Promise<IDBDatabase|null>(resolve=>{
      let settled=false;
      const finish=(db:IDBDatabase|null)=>{
        if(settled){db?.close();return}
        settled=true;clearTimeout(timer);resolve(db);
      };
      const timer=setTimeout(()=>finish(null),4000);
      try {
        const req=indexedDB.open(IDB_NAME,1);
        req.onupgradeneeded=()=>{
          if(!req.result.objectStoreNames.contains(IDB_STORE)){
            req.result.createObjectStore(IDB_STORE,{keyPath:'storageKey'}).createIndex('scope','scope',{unique:false});
          }
        };
        req.onsuccess=()=>{
          const db=req.result;
          db.onversionchange=()=>{db.close();dbPromise=null};
          finish(db);
        };
        req.onerror=()=>finish(null);req.onblocked=()=>finish(null);
      }catch{finish(null)}
    });
    const p=dbPromise;
    void p.then(db=>{if(!db&&dbPromise===p)dbPromise=null});
    return p;
  }catch{return Promise.resolve(null)}
}
async function transact(mode:IDBTransactionMode,action:(store:IDBObjectStore)=>void):Promise<boolean>{
  const db=await openDb();if(!db)return false;
  return new Promise(resolve=>{
    try{
      const tx=db.transaction(IDB_STORE,mode);
      tx.oncomplete=()=>resolve(true);tx.onerror=()=>resolve(false);tx.onabort=()=>resolve(false);
      try { action(tx.objectStore(IDB_STORE)); } catch { try { tx.abort(); } catch { resolve(false); } }
    }catch{resolve(false)}
  });
}
function newerStored(raw:unknown,rec:StoredRecord):raw is StoredRecord {
  return valid(raw,rec.scope) && (raw as StoredRecord).storageKey===rec.storageKey &&
    canonicalKey(raw.key)===rec.key && Date.parse(raw.fetched_at)>Date.parse(rec.fetched_at);
}
function newerLocal(s:Storage,rec:StoredRecord):StoredRecord|null {
  try { const raw=s.getItem(rec.storageKey); const old=raw?JSON.parse(raw):null;
    return newerStored(old,rec)?old:null;
  } catch { return null; }
}
async function persist(records:StoredRecord[],rev:number,guard?:()=>void):Promise<number>{
  if(!records.length)return 0;
  if(rev!==revision)throw Error('缓存作用域已变更');
  guard?.();
  // A late/older response must never overwrite newer durable records, even
  // when the in-memory cache was not hydrated before the write.
  let stale=false;
  const ok=await transact('readwrite',store=>{
    guard?.();if(rev!==revision)throw Error('缓存已清除');
    for(const rec of records){
      const req=store.get(rec.storageKey);
      req.onsuccess=()=>{
        try{
          guard?.();if(rev!==revision)throw Error('缓存已清除');
          if(newerStored(req.result,rec)){stale=true;store.transaction.abort();return}
          store.put(rec);
        }catch{try{store.transaction.abort()}catch{/* already aborted */}}
      };
    }
  });
  if(stale)throw Error('拒绝较旧的研究快照覆盖已保存数据');
  if(rev!==revision)throw Error('缓存作用域已变更');
  guard?.();
  if(ok)return records.length;
  const s=storage();let count=0;
  if(s&&records.some(rec=>newerLocal(s,rec)))throw Error('拒绝较旧的研究快照覆盖已保存数据');
  if(s)for(const rec of records){
    try{const raw=JSON.stringify(rec);s.setItem(rec.storageKey,raw);if(s.getItem(rec.storageKey)===raw)count++}catch{/* quota or storage denial */}
  }
  return count;
}
function hydrateLegacy(scope:string){
  const s=storage(),prefix=SNAPSHOT_PREFIX+scope+':';if(!s)return;
  for(let i=0;i<s.length;i++){
    const k=s.key(i);if(!k?.startsWith(prefix))continue;
    try{const raw=s.getItem(k);if(!raw)continue;const row=JSON.parse(raw);if(valid(row,scope)&&keyFor(row.key,scope)===k)remember(row,scope,true)}catch{/* invalid */}
  }
}
export function ensureOfflineCacheHydrated(scope=getMobileCacheScope()):Promise<void>{
  const old=hydrated.get(scope);if(old)return old;
  const rev=revision;
  const job=(async()=>{
    await mutationTail;
    if(rev!==revision)return;
    hydrateLegacy(scope);
    const db=await openDb();if(!db||rev!==revision)return;
    await new Promise<void>(resolve=>{
      try{
        const tx=db.transaction(IDB_STORE,'readonly');
        const req=tx.objectStore(IDB_STORE).index('scope').getAll(IDBKeyRange.only(scope));
        req.onsuccess=()=>{
          if(rev===revision)for(const row of req.result as StoredRecord[]){
            if(valid(row,scope)&&row.storageKey===keyFor(row.key,scope))remember(row,scope,true);
          }
          resolve();
        };
        req.onerror=()=>resolve();tx.onabort=()=>resolve();
      }catch{resolve()}
    });
  })();
  hydrated.set(scope,job);return job;
}
export function hydrateOfflineCache(scope=getMobileCacheScope()){return ensureOfflineCacheHydrated(scope)}
function makeRecord(key:string,payload:unknown,scope:string,fetchedAt:string,sourceUrl:string,backendCommit?:string|null):StoredRecord{
  const k=canonicalKey(key);
  return {key:k,scope,payload,fetched_at:fetchedAt,backend_commit:backendCommit??null,source_url:sourceUrl,
    cache_epoch:epoch(scope),storageKey:keyFor(k,scope)};
}
export function writeOfflineSnapshot<T>(key:string,payload:T,meta:{sourceUrl:string;backendCommit?:string|null;fetchedAt?:string;scope?:string}):OfflineSnapshotEntry<T>{
  const scope=meta.scope??getMobileCacheScope(),rev=revision;
  const rec=makeRecord(key,payload,scope,meta.fetchedAt??new Date().toISOString(),meta.sourceUrl,meta.backendCommit);
  if(valid(rec,scope)){
    remember(rec,scope,false);
    // Preserve synchronous localStorage behavior on non-IDB devices/tests.
    if(!globalThis.indexedDB){
      const s=storage();try{
        const old=s?newerLocal(s,rec):null;
        if(old){remember(old,scope,true)}
        else {
          const raw=JSON.stringify(rec);s?.setItem(rec.storageKey,raw);
          if(s?.getItem(rec.storageKey)===raw&&memory.get(rec.storageKey)?.fetched_at===rec.fetched_at)durable.add(rec.storageKey);
        }
      }catch{/* memory only */}
    }else{
      void enqueue(async()=>{if(await persist([rec],rev)===1&&rev===revision&&memory.get(rec.storageKey)?.fetched_at===rec.fetched_at)durable.add(rec.storageKey)}).catch(()=>{});
    }
  }
  return normalized<T>(rec,scope);
}
export async function writeOfflineSnapshotsBatch(entries:Record<string,unknown>,meta:{
  sourceUrlBase:string;backendCommit?:string|null;fetchedAt?:string;scope?:string;markFullSync?:boolean;assertCurrent?:()=>void
}):Promise<number>{
  const scope=meta.scope??getMobileCacheScope(),rev=revision;
  const fetchedAt=meta.fetchedAt??new Date().toISOString();
  if(!Number.isFinite(Date.parse(fetchedAt))||Date.parse(fetchedAt)>Date.now())throw Error('离线数据时间无效');
  const records=new Map<string,StoredRecord>();
  for(const [key,payload] of Object.entries(entries)){
    if(!isCacheableExpertEndpoint(key))continue;
    const rec=makeRecord(key,payload,scope,fetchedAt,meta.sourceUrlBase+key,meta.backendCommit);
    if(records.has(rec.storageKey))throw Error('离线数据包含重复的请求身份');
    records.set(rec.storageKey,rec);
  }
  const rows=Array.from(records.values());
  const guard=()=>{meta.assertCurrent?.();if(scope!==getMobileCacheScope()||rev!==revision)throw Error('配对或缓存作用域已变更')};
  return enqueue(async()=>{
    guard();
    const written=await persist(rows,rev,guard);
    guard();
    if(written!==rows.length){
      hydrated.delete(scope);
      throw Error('离线数据未全部持久化：'+written+'/'+rows.length);
    }
    for(const row of rows)remember(row,scope,true);
    if(rows.length>0&&rows.length===Object.keys(entries).length&&meta.markFullSync!==false){
      const s=storage(),stamp=JSON.stringify({at:fetchedAt,cache_epoch:epoch(scope)});
      try{const previous=getLastFullSyncTime(scope);
        if(!previous||Date.parse(fetchedAt)>=Date.parse(previous))s?.setItem(LAST_SYNC_PREFIX+scope,stamp);
      }catch{/* durable records remain, no false full-sync timestamp */}
    }
    return written;
  });
}
export function readOfflineSnapshot<T>(key:string,scope=getMobileCacheScope()):OfflineSnapshotEntry<T>|null{
  const normalizedKey=canonicalKey(key),k=keyFor(normalizedKey,scope),m=memory.get(k);
  if(m&&valid(m,scope)&&m.key===normalizedKey)return normalized<T>(m,scope);
  const s=storage();if(!s)return null;
  for(const rawKey of new Set([normalizedKey,key])){
    try{
      const raw=s.getItem(keyFor(rawKey,scope));if(!raw)continue;const row=JSON.parse(raw);
      if(valid(row,scope)&&row.key===rawKey&&canonicalKey(row.key)===normalizedKey){remember(row,scope,true);return normalized<T>(row,scope)}
    }catch{/* invalid */}
  }
  return null;
}
export async function readOfflineSnapshotAsync<T>(key:string,scope=getMobileCacheScope()){
  await ensureOfflineCacheHydrated(scope);return readOfflineSnapshot<T>(key,scope);
}
export function getLastFullSyncTime(scope=getMobileCacheScope()):string|null{
  try{
    const raw=storage()?.getItem(LAST_SYNC_PREFIX+scope);if(!raw)return null;
    let at:string;
    try{const r=JSON.parse(raw);if(!r||r.cache_epoch!==epoch(scope))return null;at=r.at}catch{if(epoch(scope))return null;at=raw}
    return Number.isFinite(Date.parse(at))&&Date.parse(at)<=Date.now()?at:null;
  }catch{return null}
}
export function getLatestOfflineSnapshotTime(scope=getMobileCacheScope()):string|null{
  hydrateLegacy(scope);let latest:string|null=null;
  for(const e of memory.values())if(valid(e,scope)&&(!latest||Date.parse(e.fetched_at)>Date.parse(latest)))latest=e.fetched_at;
  return latest;
}
export async function getOfflineCacheStats(scope=getMobileCacheScope()):Promise<OfflineCacheStats>{
  await mutationTail;await ensureOfflineCacheHydrated(scope);
  let count=0,volatileCount=0,approxBytes=0,latestFetchedAt:string|null=null;
  for(const [k,e] of memory)if(valid(e,scope)){
    if(!durable.has(k)){volatileCount++;continue}
    count++;if(!latestFetchedAt||Date.parse(e.fetched_at)>Date.parse(latestFetchedAt))latestFetchedAt=e.fetched_at;
    try{approxBytes+=JSON.stringify(e.payload).length*2}catch{/* no size */}
  }
  return {count,latestFetchedAt,lastFullSyncAt:getLastFullSyncTime(scope),approxBytes,volatileCount};
}
export function clearOfflineSnapshots(scope?:string):void{
  revision++;hydrated.clear();
  const prefix=scope?SNAPSHOT_PREFIX+scope+':':SNAPSHOT_PREFIX;
  for(const k of Array.from(memory.keys()))if(k.startsWith(prefix)){memory.delete(k);durable.delete(k)}
  const s=storage();
  if(s){
    const keys:string[]=[];
    for(let i=0;i<s.length;i++){const k=s.key(i);if(k&&(k.startsWith(prefix)||(scope?k===LAST_SYNC_PREFIX+scope:k.startsWith(LAST_SYNC_PREFIX))))keys.push(k)}
    for(const k of keys)try{s.removeItem(k)}catch{/* epoch also blocks old records */}
  }
  invalidate(scope);
  void enqueue(async()=>{
    await transact('readwrite',store=>{
      if(!scope){store.clear();return}
      const req=store.index('scope').openCursor(IDBKeyRange.only(scope));
      req.onsuccess=()=>{const c=req.result;if(c){c.delete();c.continue()}};
    });
  });
}
registerCachePurgeListener(()=>clearOfflineSnapshots());
