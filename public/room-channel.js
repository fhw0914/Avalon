// Room mutations use retry-safe HTTP requests. The socket carries state and signaling.
export function openRoomChannel(origin,seat,onState,onChange,onServiceError=()=>{},allowed=()=>true) {
  let socket=null,ready=false,stopped=false,number=0,backoff=3000,retryTimer,openTimer;
  const requests=new Map();
  const endpoint=new URL((origin||'')+'/api/rooms/'+seat.code+'/events',location.origin);
  endpoint.protocol=endpoint.protocol==='https:'?'wss:':'ws:';
  function close(code='NETWORK') {
    stopped=true;ready=false;clearTimeout(retryTimer);clearTimeout(openTimer);
    const ws=socket;socket=null;
    for(const q of requests.values()){clearTimeout(q.timer);q.reject(new Error(code));}
    requests.clear();ws?.close();
  }
  function send(op,body) {
    if (!allowed(op)) return Promise.reject(new Error('QUOTA_STOPPED'));
    const ws=socket;
    if(stopped||!ws||ws.readyState!==WebSocket.OPEN)return Promise.reject(new Error('NETWORK'));
    const id=++number;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{
        requests.delete(id);reject(new Error('NETWORK'));ws.close();
      },7500);
      requests.set(id,{op,resolve,reject,timer});
      try{ws.send(JSON.stringify({id,op,...body}));}
      catch {clearTimeout(timer);requests.delete(id);reject(new Error('NETWORK'));}
    });
  }
  function open() {
    if(stopped||!allowed('open')||typeof WebSocket!=='function')return;
    let ws;
    try {ws=new WebSocket(endpoint);} catch {return;}
    socket=ws;
    let authenticated=false;
    openTimer=setTimeout(()=>ws.close(),8000);
    ws.onopen=async()=>{
      try {
        const data=await send('open',{token:seat.token,identity:seat.identity});
        if(stopped||socket!==ws)return;
        clearTimeout(openTimer);ready=true;authenticated=true;backoff=3000;onState(data);
      } catch { if(socket===ws)ws.close(); }
    };
    ws.onmessage=e=>{
      if(stopped||socket!==ws)return;
      let msg;try{msg=JSON.parse(e.data);}catch{return;}
      if(Number.isSafeInteger(msg.changed)){if(ready&&allowed('state'))onChange(msg.changed);return;}
      const q=requests.get(msg.id);if(!q)return;
      clearTimeout(q.timer);requests.delete(msg.id);
      if(!msg.error){q.resolve(msg.result);return;}
      const error=Object.assign(new Error(msg.error),{resetAt:msg.resetAt??null,reason:msg.reason});
      q.reject(error);
      onServiceError(msg,q.op);
      if(q.op==='open' || ['QUOTA_STOPPED','QUOTA_ROOM_DORMANT'].includes(msg.error) ||
          (q.op==='state'&&['ACCESS','REMOVED','ROOM_NOT_FOUND'].includes(msg.error))) close(msg.error);
    };
    ws.onclose=event=>{
      if(socket!==ws)return;
      clearTimeout(openTimer);ready=false;socket=null;
      for(const q of requests.values()){clearTimeout(q.timer);q.reject(new Error('NETWORK'));}
      requests.clear();
      if(event?.code===1008 && authenticated && !stopped){
        stopped=true;onServiceError({error:['ROOM_NOT_FOUND','REMOVED'].includes(event.reason)?event.reason:'ACCESS'},'state');return;
      }
      // An opaque failed upgrade can be a quota or access denial. Fall back to the
      // existing authenticated state request instead of retrying unadmitted handshakes.
      if(!stopped && authenticated && allowed('open')) {
        retryTimer=setTimeout(open,backoff);backoff=Math.min(backoff*2,120000);
      }
    };
  }
  open();
  return {get ready(){return ready;},read(op,body){return send(op,op==='voice'?{body}:{});},close};
}
