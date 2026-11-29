const hint='avalon.local-practice';
let thread, serial=0;
const pending=new Map();
function mark(active) {
  try {
    if (active) localStorage.setItem(hint,'1');
    else localStorage.removeItem(hint);
  } catch { /* IndexedDB remains the save authority if localStorage is unavailable. */ }
}
export function hasPractice() {
  try { return localStorage.getItem(hint)==='1'; } catch { return false; }
}
export function closePractice() {
  if(thread) thread.terminate();
  thread=null;
  for(const promise of pending.values()) promise.reject(Error('UNAVAILABLE'));
  pending.clear();
}
function call(command) {
  if (!thread) {
    thread=new Worker(new URL('./practice-worker.js',import.meta.url),{type:'module',name:'avalon-solo'});
    thread.onerror=()=>closePractice();
    thread.onmessageerror=()=>closePractice();
    thread.onmessage=({data})=>{
      const work=pending.get(data.serial);
      if (!work) return;
      pending.delete(data.serial);
      if (data.error) work.reject(Error(data.error));
      else work.resolve(data.response);
    };
  }
  return new Promise((resolve,reject)=>{
    const id=++serial;
    pending.set(id,{resolve,reject});
    try {thread.postMessage({serial:id,command});}
    catch {pending.delete(id);reject(Error('UNAVAILABLE'));}
  });
}
export async function startPractice({name,settings={}}) {
  const data=await call({type:'start',name,settings});
  mark(true);
  return data;
}
export async function restorePractice() {
  const data=await call({type:'restore'});
  mark(Boolean(data));
  return data;
}
export async function practiceRequest(path,{method='GET',body,token}={}) {
  if (method==='GET' && path==='/api/rooms/practice/state') {
    return call({type:'state',token});
  }
  if (method==='POST' && path==='/api/rooms/practice/action' && body) {
    const data=await call({type:'action',token,action:body.action,requestId:body.requestId});
    if (!data.state) mark(false);
    return data;
  }
  throw Error('ACCESS');
}
