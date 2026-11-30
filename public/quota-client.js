// Errors with different scopes can coexist. A voice pause must never hide a room pause.
export const freeWindowEnd = Date.UTC(2027, 0, 30);
const managedHost = 'avalon-round-table-online.surprisingharp8.chatgpt.site';
const scopeOrder = ['QUOTA_STOPPED','QUOTA_ADMISSION','QUOTA_CREATE','QUOTA_OPTIONAL'];
export function quotaScope(code, path, body) {
  if (code === 'QUOTA_STOPPED') return true;
  if (code === 'QUOTA_OPTIONAL') return path.endsWith('/voice');
  if (path === '/api/rooms') return true;
  return code === 'QUOTA_ADMISSION' && (path.endsWith('/join') || body?.action?.type === 'start');
}
export function quotaCache(store, host, now = Date.now) {
  const key = 'quota.' + host;
  function read() {
    let raw={};
    try { raw=JSON.parse(store.get(key)) || {}; } catch { /* obsolete cache */ }
    const result={};
    for(const code of scopeOrder) {
      const item=raw[code];
      if(item && (item.resetAt===null || Number.isFinite(item.resetAt) && item.resetAt>now())) result[code]=item;
    }
    if(host===managedHost && now()>=freeWindowEnd) result.QUOTA_STOPPED={resetAt:null,reason:'sites-window-ended'};
    return result;
  }
  return {
    read,
    record(data) {
      if(!scopeOrder.includes(data.error)) return false;
      const items=read();
      items[data.error]={resetAt:Number.isFinite(data.resetAt)?Math.max(now()+5000,data.resetAt):null,reason:data.reason||''};
      store.set(key,JSON.stringify(items));return true;
    },
    forPath(path,body) {const items=read();return scopeOrder.find(code=>items[code] && quotaScope(code,path,body));},
    clearManual(){const items=read();for(const [code,item] of Object.entries(items))if(item.resetAt===null)delete items[code];store.set(key,JSON.stringify(items));}
  };
}
