// scripts/build.mjs supplies the compiled API module and a map of public files.
function assetResponse(request, pathname) {
  const security = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(self), geolocation=()',
  };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { ...security, Allow: 'GET, HEAD' } });
  }
  let key;
  try {
    key = decodeURIComponent(pathname);
  } catch {
    return new Response(null, { status: 400, headers: security });
  }
  const asset = assets.get(key === '/' ? '/index.html' : key);
  if (!asset) return new Response(null, { status: 404, headers: security });
  const headers = new Headers({
    ...security,
    'Content-Type': asset.type,
    'ETag': asset.etag,
    'Cache-Control': asset.binary ? 'public, max-age=3600, must-revalidate' : 'public, no-cache',
  });
  if (asset.filename) headers.set('Content-Disposition', 'attachment; filename="' + asset.filename + '"');
  if (asset.type.startsWith('text/html')) {
    headers.set('Content-Security-Policy', "object-src 'none'; base-uri 'self'; form-action 'self'");
  }
  const validators = (request.headers.get('If-None-Match') || '').split(',').map(tag => tag.trim().replace(/^W\//, ''));
  if (validators.includes('*') || validators.includes(asset.etag)) {
    return new Response(null, { status: 304, headers });
  }
  headers.set('Content-Length', String(asset.size));
  if (request.method === 'HEAD') return new Response(null, { headers });
  const body = asset.binary
    ? Uint8Array.from(atob(asset.body), byte => byte.charCodeAt(0))
    : asset.body;
  return new Response(body, { headers });
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if(path==='/api'||path.startsWith('/api/'))return api.handleApi(request,env);
    await api.accountWorkerAsset(env);
    return assetResponse(request,path);
  },
};
