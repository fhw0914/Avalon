// A per-seat socket carries only state and signaling for the authenticated room.
// Mutation acknowledgments keep their retry-safe HTTP request IDs.
export function openRoomChannel(origin,seat,onState,onChange,onServiceError=()=>{}) {
  let socket=null,ready=false,stopped=false,number=0,backoff=3000,retryTimer,openTimer;
  const requests=new Map();
  const endpoint=new URL((origin||'')+'/api/rooms/'+seat.code+'/events',location.origin);
  endpoint.protocol=endpoint.protocol==='https:'?'wss:':'ws:';
  function send(op,body) {
    if(!socket||socket.readyState!==WebSocket.OPEN)return Promise.reject(new Error('NETWORK'));
    const id=++number;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{
        requests.delete(id);reject(new Error('NETWORK'));socket?.close();
      },7500);
      requests.set(id,{resolve,reject,timer});
      try{socket.send(JSON.stringify({id,op,...body}));}
      catch {clearTimeout(timer);requests.delete(id);reject(new Error('NETWORK'));}
    });
  }
  function open() {
    if(stopped||typeof WebSocket!=='function')return;
    let ws;
    try {ws=new WebSocket(endpoint);} catch {return;}
    socket=ws;
    openTimer=setTimeout(()=>ws.close(),8000);
    ws.onopen=async()=>{
      try {
        const data=await send('open',{token:seat.token});
        if(stopped||socket!==ws)return;
        clearTimeout(openTimer);ready=true;backoff=3000;onState(data);
      } catch { ws.close(); }
    };
    ws.onmessage=e=>{
      if(stopped||socket!==ws)return;
      let msg;try{msg=JSON.parse(e.data);}catch{return;}
      if(Number.isSafeInteger(msg.changed)){if(ready)onChange(msg.changed);return;}
      const q=requests.get(msg.id);if(!q)return;
      clearTimeout(q.timer);requests.delete(msg.id);
      if(msg.error){q.reject(new Error(msg.error));onServiceError(msg);}else q.resolve(msg.result);
    };
    ws.onclose=()=>{
      if(socket!==ws)return;
      clearTimeout(openTimer);ready=false;socket=null;
      for(const q of requests.values()){clearTimeout(q.timer);q.reject(new Error('NETWORK'));}
      requests.clear();
      if(!stopped) {retryTimer=setTimeout(open,backoff);backoff=Math.min(backoff*2,120000);}
    };
  }
  open();
  return {
    get ready(){return ready;},
    read(op,body){return send(op,op==='voice'?{body}:{});},
    close(){stopped=true;ready=false;clearTimeout(retryTimer);clearTimeout(openTimer);socket?.close();}
  };
}
