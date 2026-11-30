export const DEFAULT_LIFECYCLE = Object.freeze({
  emptyMinutes:10, idleMinutes:30, gameIdleMinutes:60, lobbyMaxMinutes:120,
  maxMinutes:720, maxStoredRooms:128
});

export function validatedLifecycle(previous,patch) {
  const bad=()=>{throw Object.assign(new Error('BAD_INPUT'),{code:'BAD_INPUT'});};
  if(!patch||typeof patch!=='object'||Array.isArray(patch))bad();
  const next={...DEFAULT_LIFECYCLE,...previous};
  for(const [key,value] of Object.entries(patch)){
    const max=key==='maxStoredRooms'?128:720;
    if(!Object.hasOwn(DEFAULT_LIFECYCLE,key)||!Number.isInteger(value)||value<1||value>max)bad();
    next[key]=value;
  }
  // The active-game warning must precede its idle closure. Shortening the
  // absolute lifetime may intentionally supersede any of the idle deadlines.
  if(next.gameIdleMinutes<next.idleMinutes)bad();
  return next;
}
