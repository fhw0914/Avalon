// The room token travels in the first encrypted frame and is never placed in a URL.
// Each state and signaling message reuses the HTTP API's current seat authorization.
const listeners = new Map();

export function roomChanged(code, revision, players) {
  for (const notify of listeners.get(code) || []) notify(revision,players);
}

export function attachRoomChannel(socket, code, readState, signal) {
  let authenticated = false, token = '', playerId, closed = false, seen = -1;
  let lastHint = -1, pending = 0, sequence = Promise.resolve();
  const send = data => { if (!closed) socket.send(JSON.stringify(data)); };
  const notify = (rev,players) => {
    if (!players.some(p=>p.id===playerId)) {try {close();} catch {stop();} return;}
    if (!authenticated || rev <= seen || rev <= lastHint) return;
    // Only revision hints use isolate-local fan-out. The client's periodic read
    // also covers peers on another Worker and timer-driven transitions.
    try { send({changed:rev}); lastHint=rev; } catch { /* separate Worker I/O context */ }
  };
  const stop = () => {
    if (closed) return;
    closed = true;
    clearTimeout(authTimeout);
    const group = listeners.get(code);
    group?.delete(notify);
    if (group?.size===0) listeners.delete(code);
    token='';
  };
  const close = () => { try { socket.close(1008,'Room session closed'); } finally { stop(); } };
  const authTimeout = setTimeout(() => {if (!authenticated) close();},7000);
  authTimeout.unref?.();
  async function process(raw) {
    if (closed) return;
    if (typeof raw!=='string'||raw.length>128*1024) return close();
    let msg;
    try { msg=JSON.parse(raw); } catch {return close();}
    if (!msg || !Number.isSafeInteger(msg.id) || msg.id<1) return close();
    try {
      if (!authenticated) {
        if(msg.op!=='open'||typeof msg.token!=='string'||!/^[a-f0-9]{64}$/.test(msg.token)) return close();
        token=msg.token;
        const state=await readState(token);
        if(closed)return;
        authenticated=true; playerId=state.playerId; seen=state.revision;clearTimeout(authTimeout);
        if(!listeners.has(code))listeners.set(code,new Set());
        listeners.get(code).add(notify);
        send({id:msg.id,result:state});
      } else if (msg.op==='state') {
        const state=await readState(token);
        seen=state.revision;
        send({id:msg.id,result:state});
      } else if(msg.op==='voice' && msg.body && typeof msg.body==='object' && !Array.isArray(msg.body)) {
        const result=await signal(token,msg.body);
        send({id:msg.id,result});
      } else close();
    } catch(error) {
      const quota=error.code?.startsWith('QUOTA_');
      try { send({id:msg.id,error:error.code||'UNAVAILABLE',...(quota?{resetAt:error.resetAt??null,reason:error.reason??error.code}:{})}); } catch { stop(); }
      if(!authenticated || error.code==='QUOTA_STOPPED' || error.code==='QUOTA_ROOM_DORMANT' || (msg.op==='state' && ['ACCESS','ROOM_NOT_FOUND'].includes(error.code))) close();
    }
  }
  socket.addEventListener('message',event=>{
    if(++pending>12) {close();return;}
    sequence=sequence.then(()=>process(event.data)).catch(stop).finally(()=>{pending--;});
  });
  socket.addEventListener('close',stop);
  socket.addEventListener('error',stop);
}
