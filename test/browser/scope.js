// Loaded before the original application, exclusively by the local QA player route.
(() => {
  const params = new URLSearchParams(location.search);
  const run = params.get('qaRun');
  const player = params.get('qaSeat');
  if (!/^[a-z0-9-]{8,70}$/i.test(run || '') || !/^[1-5]$/.test(player || '')) {
    throw Error('Open this player through the local test runner.');
  }
  const prefix = 'ui-test.' + run + '.' + player + '.';
  for (const key of ['localStorage', 'sessionStorage']) {
    const real = window[key];
    const keys = () => Object.keys(real).filter(k => k.startsWith(prefix));
    Object.defineProperty(window, key, { value: Object.freeze({
      getItem(k) { return real.getItem(prefix + k); },
      setItem(k,v) { real.setItem(prefix + k, v); },
      removeItem(k) { real.removeItem(prefix + k); },
      clear() { for (const k of keys()) real.removeItem(k); },
      key(i) { return keys()[i]?.slice(prefix.length) ?? null; },
      get length() { return keys().length; }
    }) });
  }
})();
