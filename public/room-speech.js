// Captures only the consenting player's microphone. No remote streams enter this module.
export function canDictate(view, now = Date.now()) {
  const voice = view?.voice;
  return Boolean(
    view?.settings.botSpeech === 'interactive' && voice?.channel === 'public' &&
    voice.canSend && view.phase !== 'assassinate' &&
    (!voice.endsAt || now < voice.endsAt)
  );
}
function audible(view, message, now) {
  const voice = view?.voice;
  if (!voice || !message?.botSpeech || view.settings.botSpeech === 'text') return false;
  if (!['public', 'evil'].includes(voice.channel) || voice.channel !== (message.channel || 'public')) return false;
  if (message.phaseId && message.phaseId !== view.phaseId) return false;
  if (message.epoch && message.epoch !== voice.epoch) return false;
  if (voice.speakerId && (voice.speakerId !== message.playerId || now >= voice.endsAt)) return false;
  return true;
}
export function createRoomSpeech({getState, onChange, onResult, onError, win = window, doc = document}) {
  const recognitionType = () => win.SpeechRecognition || win.webkitSpeechRecognition;
  const synthesis = win.speechSynthesis;
  let recognition = null, buffer = '', recognitionKey = '', finishing = false;
  let seen = new Set(), sessionKey = '', contextKey = '', current = null, queue = [], deadline = null;
  const speechKey = v => [v.code, v.gameId, v.phaseId, v.voice?.epoch, v.me].join('/');
  const changed = () => onChange?.();
  const fresh = state => Boolean(state && !state.offline && (state.freshUntil ?? Infinity) > Date.now());

  function mutePlayback() {
    queue = [];
    if (!current) return;
    current.onend = current.onerror = null;
    current = null;
    synthesis?.cancel();
  }
  function stopInput(notify = true) {
    const r = recognition;
    recognition = null;
    recognitionKey = '';
    buffer = '';
    finishing = false;
    if (!r) return;
    r.onresult = r.onerror = r.onend = null;
    try { r.abort(); } catch { /* already stopped */ }
    if (notify) changed();
  }
  function refreshDeadline(v) {
    clearTimeout(deadline);
    const boundary = Math.min(v.voice?.endsAt || Infinity,getState()?.freshUntil || Infinity);
    if (!Number.isFinite(boundary) || boundary <= Date.now()) return;
    deadline = setTimeout(() => {
      if(fresh(getState()) && canDictate(getState()?.view) && getState()?.view?.voice?.endsAt !== boundary) return;
      stopInput(false);
      mutePlayback();
      changed();
    }, Math.min(boundary - Date.now() + 5, 24 * 3600 * 1000));
  }
  function pump() {
    if (current || !queue.length || !synthesis || !win.SpeechSynthesisUtterance) return;
    const state = getState();
    if (!fresh(state) || !state.read || doc.hidden || doc.documentElement?.dataset.speakerMuted === 'true' || recognition) {
      mutePlayback();
      return;
    }
    const now = Date.now();
    const m = queue.shift();
    if (state.muted?.includes(m.playerId) || !audible(state.view, m, now) || now - m.at > 22000) {
      if (queue.length) pump();
      return;
    }
    const utterance = new win.SpeechSynthesisUtterance(m.bilingual?.[state.lang] || m.text);
    const seat = state.view.players.find(p => p.id === m.playerId);
    const seed = (seat?.avatar ?? seat?.seat ?? 0) + 16;
    const locale = state.lang === 'en' ? 'en' : 'zh';
    const voices = synthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith(locale));
    if (voices.length) utterance.voice = voices[seed % voices.length];
    utterance.lang = utterance.voice?.lang || (locale === 'en' ? 'en-AU' : 'zh-CN');
    utterance.pitch = [0.89, 1.0, 1.08, 1.14][seed % 4];
    utterance.rate = [0.96, 1.04, 1.0][seed % 3];
    current = utterance;
    utterance.onend = () => { if (current === utterance) { current = null; pump(); } };
    utterance.onerror = event => {
      if (current !== utterance) return;
      current = null;
      queue = [];
      if (!['interrupted', 'canceled'].includes(event.error)) onError('ttsFailed');
    };
    try { synthesis.speak(utterance); } catch { current = null; onError('ttsFailed'); }
  }
  function update() {
    const state = getState();
    if (!state?.view) return;
    const v = state.view;
    const identity = [v.code, v.me, v.gameId].join('/');
    const key = speechKey(v);
    const currentIds = new Set(v.chat.map(m => m.id));
    if (identity !== sessionKey) {
      stopInput(false);
      mutePlayback();
      seen = currentIds; // Joining and refreshing never play an archived conversation.
      sessionKey = identity;
    }
    if (contextKey !== key || !fresh(state) || !state.read || doc.hidden || doc.documentElement?.dataset.speakerMuted === 'true') mutePlayback();
    if (recognition && (!fresh(state) || recognitionKey !== key || !canDictate(v) || doc.hidden)) stopInput(false);
    contextKey = key;
    for (const m of v.chat) {
      if (!seen.has(m.id) && fresh(state) && state.read && !doc.hidden && audible(v, m, Date.now()) && !state.muted?.includes(m.playerId)) {
        // Keep backlogs short; the complete transcript stays in the player's authorized chat.
        if (queue.length >= 2) queue.shift();
        queue.push(m);
      }
    }
    seen = currentIds;
    refreshDeadline(v);
    pump();
  }
  function start() {
    const state = getState();
    if (!fresh(state) || recognition || !canDictate(state.view) || doc.hidden) return false;
    const Recognizer = recognitionType();
    if (!Recognizer) { onError('dictUnavailable'); return false; }
    let r;
    try { r = new Recognizer(); } catch { onError('dictUnavailable'); return false; }
    mutePlayback();
    recognition = r;
    recognitionKey = speechKey(state.view);
    buffer = '';
    finishing = false;
    r.continuous = false;
    r.interimResults = false;
    r.maxAlternatives = 1;
    r.lang = state.lang === 'zh' ? 'zh-CN' : 'en-AU';
    r.onresult = event => {
      if (r !== recognition) return;
      const latest = getState();
      if (!fresh(latest) || doc.hidden || !canDictate(latest.view) || speechKey(latest.view) !== recognitionKey) {
        stopInput();
        return;
      }
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) buffer += (buffer ? ' ' : '') + event.results[i][0].transcript;
      }
    };
    r.onend = () => {
      if (r !== recognition) return;
      const text = buffer.trim(), key = recognitionKey;
      const v = getState()?.view;
      stopInput(false);
      if (text && v && fresh(getState()) && canDictate(v) && speechKey(v) === key && !doc.hidden) {
        onResult(Array.from(text).slice(0, 500).join(''), v.phaseId, v.voice.epoch);
      } else if (!text) {
        onError('dictNoSpeech');
      }
      changed();
    };
    r.onerror = event => {
      if (r !== recognition) return;
      stopInput(false);
      if (event.error !== 'aborted') onError(event.error === 'not-allowed' || event.error === 'service-not-allowed' ? 'dictDenied' : 'dictError');
      changed();
    };
    try { r.start(); changed(); return true; }
    catch { stopInput(false); onError('dictError'); changed(); return false; }
  }
  function finish() {
    if (!recognition || finishing) return;
    finishing = true;
    try { recognition.stop(); } catch { stopInput(); }
    changed();
  }
  const hidden = () => { if (doc.hidden) { stopInput(false); mutePlayback(); changed(); } };
  const offline = () => {stopInput(false); mutePlayback(); changed();};
  win.addEventListener('offline', offline);
  const speakers = event => { if (event.detail?.muted) mutePlayback(); };
  win.addEventListener('avalon:speakerMute', speakers);
  doc.addEventListener('visibilitychange', hidden);
  return {
    update, start, finish, stopInput, mutePlayback,
    get listening() { return Boolean(recognition); },
    get stopping() { return finishing; },
    get supportsRead() { return Boolean(synthesis && win.SpeechSynthesisUtterance); },
    get supportsDictation() { return Boolean(recognitionType()) && win.isSecureContext !== false; },
    destroy() {
      stopInput(false); mutePlayback(); clearTimeout(deadline);
      win.removeEventListener('avalon:speakerMute', speakers);
      win.removeEventListener('offline', offline);
      doc.removeEventListener('visibilitychange', hidden);
    }
  };
}
