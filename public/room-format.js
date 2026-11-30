const shapes = {
 more:'<circle cx="4" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="20" cy="12" r="1.5"/>',
 chevron:'<path d="m9 5 7 7-7 7"/>',back:'<path d="m15 5-7 7 7 7"/>',
 shield:'<path d="M12 2.5 20 6v6c0 4.7-4.5 7.8-8 9.5C8.5 19.8 4 16.7 4 12V6Z"/>',
 crown:'<path d="m3 7 4.5 3L12 4l4.5 6L21 7l-2 10H5zM6 20h12"/>',
 sword:'<path d="m15 3 6-1-1 6-10 10-4-4ZM4 12l8 8m-5-3-4 4m-2-2 4 4"/>',
 swords:'<path d="m3 2 5 1 12 13-3 3L4 7ZM2 16l6 6m-5-1 4-4m12-15-5 1-3 3m6 4 3-3 1-5m-5 20 6-6m-4 2 3 3M10 14l-4 4"/>',
 book:'<path d="M12 6c-2-2-6-2.5-10-1v14c4-1.5 8-1 10 1 2-2 6-2.5 10-1V5c-4-1.5-8-1-10 1Zm0 0v14"/>',
 user:'<circle cx="12" cy="7" r="3.7"/><path d="M4.5 21v-2a7.5 7.5 0 0 1 15 0v2"/>',
 users:'<circle cx="9" cy="8" r="3"/><path d="M2 20a7 7 0 0 1 14 0m1-15a3.5 3.5 0 0 1 0 7m1 3a6 6 0 0 1 4 5"/>',
 send:'<path d="m3 3 18 9-18 9 3-9Zm3 9h14"/>', copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V4H4v12h4"/>',
 link:'<path d="m10 8 2-2a4 4 0 0 1 6 6l-3 3m-1 1-2 2a4 4 0 0 1-6-6l3-3m0 6 6-6"/>',
 gear:'<path d="m9 4 1-2h4l1 2 3 2 2 0 2 4-2 2v2l1 2-2 3-3-1-2 2h-4l-2-2-3 1-2-3 1-3-1-3 2-4h2Z"/><circle cx="12" cy="11" r="3"/>',
 check:'<path d="m4 12 5 5L20 6"/>', cross:'<path d="m5 5 14 14m0-14L5 19"/>',
 eye:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
 chat:'<path d="M3 4h18v13H9l-6 4z"/>', notes:'<path d="M4 3h13v18H4zM7 8h6m-6 4h6m-6 4h4m9-11v13"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>', flag:'<path d="M4 21V4c5-5 10 4 16 0v11c-6 4-11-5-16 0"/>',
 chatHistory:'<path d="M4 8a9 9 0 1 1-1 8M2 3v6h6m4-3v6l4 2"/>',
 cup:'<path d="M6 3h12v6c0 5-4 6-6 6s-6-1-6-6ZM6 5H2v4l5 3m11-7h4v4l-5 3m-5 3v5m-5 1h10"/>',
 leave:'<path d="M12 4H4v16h8m-1-8h11m-4-4 4 4-4 4"/>',
 lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
 water:'<path d="M12 2s-7 7-7 12a7 7 0 0 0 14 0c0-5-7-12-7-12Z"/>',
 full:'<path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/>',
 sun:'<circle cx="12" cy="12" r="4"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2m0-16-2 2M6 18l-2 2"/>',
 star:'<path d="m12 2 2.6 6.6 7.1.5-5.5 4.7 1.8 7-6-3.9-6 3.9 1.8-7-5.5-4.7 7.1-.5Z"/>'
};
const icon=(name,size=18)=>'<svg class="rt-icon" aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">'+(shapes[name]||'')+'</svg>';
const esc=(s)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const count=(xs,predicate)=>xs.filter(predicate).length;
const btn=(action,label,i='',kind='secondary',disabled=false)=>'<button type="button" data-room-action="'+esc(action)+'" class="rt-btn rt-'+kind+'"'+(disabled?' disabled':'')+'>'+(i?icon(i):'')+esc(label)+'</button>';
const tag=(text,cls='')=>'<span class="rt-tag '+cls+'">'+esc(text)+'</span>';
const option=(id,name,picked)=>'<option value="'+esc(id)+'"'+(picked?' selected':'')+'>'+esc(name)+'</option>';
function playerName(s,id){
 if(!id)return '—';
 const current=s.v.players.find(p=>p.id===id);
 if(current)return s.t('seatAndName',{n:current.seat,name:current.name});
 const former=s.v.chat.findLast(m=>m.data?.playerId===id&&m.data.name)?.data;
 return former?.seat?s.t('seatAndName',{n:former.seat,name:former.name}):former?.name??'—';
}
function avatar(s,p){
  const initials=Array.from(p.name.trim())[0]||'?';
  if(p.isBot){
   const heralds=['shield','sword','crown','flag','water','star','sun','cup'];
   const n=Number.isInteger(p.avatar)?p.avatar:p.seat;
   return '<span class="rt-avatar rt-herald rt-tone-'+n%5+'" aria-hidden="true">'+icon(heralds[n%heralds.length],20)+'</span>';
 }
 return '<span class="rt-avatar rt-tone-'+(p.seat%5)+'" aria-hidden="true">'+esc(initials.toLocaleUpperCase())+'</span>';
}
function person(s,id){
  const p=s.v.players.find(x=>x.id===id);
  return p?'<span class="rt-chip">'+avatar(s,p)+esc(playerName(s,id))+'</span>':'';
}

export {icon,esc,count,btn,tag,option,playerName,avatar,person};
