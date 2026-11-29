import { handleApi } from './api.mjs';

export default {
  async fetch(request, env) {
    const {pathname} = new URL(request.url);
    if (pathname.startsWith('/api/')) return handleApi(request, env);
    return new Response('Avalon game API', { status: pathname === '/' ? 200 : 404 });
  }
};
