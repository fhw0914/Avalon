// Each budget applies to an API origin and a particular set of operations.
export const freeWindowEnd = Date.UTC(2027, 0, 30);
const managedHost = 'avalon-round-table-online.surprisingharp8.chatgpt.site';
const scopeOrder = ['QUOTA_STOPPED','QUOTA_ADMISSION','QUOTA_CREATE','QUOTA_ROOMS','QUOTA_OPTIONAL'];
export const isQuotaError = code => scopeOrder.includes(code);

export function quotaScope(code, path, body) {
  if (code === 'QUOTA_STOPPED') return true;
  if (code === 'QUOTA_OPTIONAL') return path.endsWith('/voice');
  if (path === '/api/rooms') return ['QUOTA_ADMISSION','QUOTA_CREATE','QUOTA_ROOMS'].includes(code);
  return code === 'QUOTA_ADMISSION' && (path.endsWith('/join') || body?.action?.type === 'start');
}
export function quotaError(data) {
  return Object.assign(new Error(data.error),{resetAt:data.resetAt??null,reason:data.reason??''});
}
export function quotaCache(store, host, now = Date.now) {
  const key = 'quota.' + host;
  let memory={},lastStored;
  function load() {
    let value;
    try { value=store.get(key); } catch { return; }
    if(value===lastStored) return;
    lastStored=value;
    try {memory=JSON.parse(value)??{};} catch {memory={};}
  }
  function save(items) {
    memory=items;
    try {
      store.set(key,JSON.stringify(items));
      lastStored=store.get(key);
    } catch { /* In-memory protection survives disabled or full browser storage. */ }
  }
  function read() {
    load();
    const result={};
    for(const code of scopeOrder) {
      const item=memory[code];
      if(item && (item.resetAt===null || Number.isFinite(item.resetAt) && item.resetAt>now())) result[code]=item;
    }
    if(host===managedHost && now()>=freeWindowEnd) result.QUOTA_STOPPED={resetAt:null,reason:'sites-window-ended'};
    return result;
  }
  return {
    key,read,
    nextChange(items=read()) {
      const ends=Object.values(items).map(v=>v.resetAt).filter(Number.isFinite);
      if(host===managedHost && now()<freeWindowEnd) ends.push(freeWindowEnd);
      return ends.length?Math.min(...ends):null;
    },
    record(data) {
      if(!isQuotaError(data?.error)) return false;
      const items=read(),old=items[data.error],reason=data.reason||'';
      if(old?.reason==='sites-window-ended') return false;
      let end=null;
      if(Number.isFinite(data.resetAt)) end=data.resetAt>now()?data.resetAt:now()+5000;
      if(old && old.reason===reason && (old.resetAt===end || old.resetAt===null ||
          (end!==null && (old.resetAt>=end || data.resetAt<=now())))) return false;
      // A later in-flight response cannot lift an existing manual or longer stop.
      if(old) end=old.resetAt===null || end===null ? null : Math.max(end,old.resetAt);
      items[data.error]={resetAt:end,reason};
      save(items);return true;
    },
    forPath(path,body) {
      const items=read();return scopeOrder.find(code=>items[code] && quotaScope(code,path,body));
    },
    clearManual(code){
      const items=read();
      if(items[code]?.resetAt!==null || items[code].reason==='sites-window-ended')return false;
      delete items[code];save(items);return true;
    }
  };
}
