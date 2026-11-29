// Local practice deliberately has no fetch, WebSocket, signaling or cloud persistence.
// IDB readwrite transactions serialize actions from every open tab on this origin.
import {practiceTransition} from './practice-engine.js';

let opened;
function database() {
  if (!opened) opened=new Promise((resolve,reject)=>{
    const req=indexedDB.open('avalon-solo-practice',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('saves');
    req.onsuccess=()=>{
      const db=req.result;
      db.onversionchange=()=>{db.close();opened=null;};
      resolve(db);
    };
    req.onerror=()=>{opened=null;reject(Error('UNAVAILABLE'));};
  });
  return opened;
}

self.onmessage=async({data:{serial,command}})=>{
  try {
    const db=await database();
    const response=await new Promise((resolve,reject)=>{
      const tx=db.transaction('saves','readwrite');
      const store=tx.objectStore('saves'), req=store.get('current');
      let value, fault;
      req.onsuccess=()=>{
        try {
          // No asynchronous gaps inside the transaction. Errors never persist partially applied commands.
          const result=practiceTransition(req.result,command);
          value=result.value;
          if (result.save===null) store.delete('current');
          else if (result.save) store.put(result.save,'current');
        } catch(e) {fault=e;tx.abort();}
      };
      tx.oncomplete=()=>resolve(value);
      tx.onabort=()=>reject(fault || Error('UNAVAILABLE'));
      tx.onerror=()=>reject(fault || Error('UNAVAILABLE'));
    });
    self.postMessage({serial,response});
  } catch(error) {
    self.postMessage({serial,error:error.code || 'UNAVAILABLE'});
  }
};
