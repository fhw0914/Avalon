import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Readable } from 'node:stream';
import { WebSocketServer } from 'ws';
import {LOCAL_DATABASE} from './resource-access.mjs';
import { handleApi, connectRoomChannel, admitSocket } from './api.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const mime = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.mjs':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8',
  '.json':'application/json', '.gz':'application/gzip', '.wasm':'application/wasm', '.txt':'text/plain; charset=utf-8', '.webp':'image/webp', '.jpg':'image/jpeg',
  '.jpeg':'image/jpeg', '.png':'image/png', '.svg':'image/svg+xml',
  '.woff2':'font/woff2', '.woff':'font/woff', '.ico':'image/x-icon',
  '.pdf':'application/pdf', '.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
};

export function openLocalDatabase(filename) {
  if (filename !== ':memory:') mkdirSync(path.dirname(filename), { recursive: true });
  const sqlite = new DatabaseSync(filename);
  sqlite.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  sqlite.exec('CREATE TABLE IF NOT EXISTS local_migrations(name TEXT PRIMARY KEY)');
  const directory = path.join(root, 'drizzle');
  for (const file of readdirSync(directory).filter(name => name.endsWith('.sql')).sort()) {
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      if (!sqlite.prepare('SELECT 1 FROM local_migrations WHERE name=?').get(file)) {
        sqlite.exec(readFileSync(path.join(directory, file), 'utf8'));
        sqlite.prepare('INSERT INTO local_migrations(name) VALUES (?)').run(file);
      }
      sqlite.exec('COMMIT');
    } catch (error) {
      sqlite.exec('ROLLBACK');
      sqlite.close();
      throw error;
    }
  }
  const pageCount=sqlite.prepare('PRAGMA page_count'),pageSize=sqlite.prepare('PRAGMA page_size');
  return {
    [LOCAL_DATABASE]:true,
    close() { sqlite.close(); },
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      return { bind(...args) {
        return {
          async first() { return statement.get(...args) ?? null; },
          async all() { return {results:statement.all(...args),meta:{size_after:pageCount.get().page_count*pageSize.get().page_size}}; },
          async run() { return { meta: { changes: statement.run(...args).changes } }; }
        };
      }};
    }
  };
}

async function serveFile(request, response, pathname, directory) {
  if (!['GET','HEAD'].includes(request.method)) {
    response.writeHead(405).end();
    return;
  }
  let filename;
  try {
    const relative = decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html';
    if (relative.split(/[\\/]/).some(segment => segment.startsWith('.'))) throw new Error();
    filename = await realpath(path.resolve(directory, relative));
    if (!filename.startsWith(directory + path.sep)) throw new Error();
    const data = await readFile(filename);
    response.writeHead(200, {
      'Content-Type': mime[path.extname(filename)] || 'application/octet-stream',
      'X-Content-Type-Options':'nosniff',
      'Cache-Control':'no-cache'
    }).end(request.method === 'HEAD' ? undefined : data);
  } catch {
    response.writeHead(404).end();
  }
}

export function createLocalServer({
  databasePath = process.env.AVALON_DB || path.join(root, '.data/avalon.sqlite'),
  publicPath = path.join(root, 'public'),
  browserQA = false,
  allowedOrigins = process.env.ALLOWED_ORIGINS || '',
  voiceEnv = {STUN_URLS:process.env.STUN_URLS, STUN_COST_MODE:process.env.STUN_COST_MODE, TURN_URLS:process.env.TURN_URLS, TURN_SHARED_SECRET:process.env.TURN_SHARED_SECRET, TURN_COST_MODE:process.env.TURN_COST_MODE},
  quotaEnv = {QUOTA_LIMITS:process.env.QUOTA_LIMITS, OWNER_ADMIN_TOKEN:process.env.OWNER_ADMIN_TOKEN}
} = {}) {
  const db = openLocalDatabase(databasePath);
  const env={...voiceEnv,...quotaEnv,DB:db,ALLOWED_ORIGINS:allowedOrigins};
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://' + req.headers.host);
      const localHost = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      if (browserQA && localHost && req.method === 'GET' && url.pathname.startsWith('/__test/')) {
        const files = { '/__test/runner': 'runner.html', '/__test/runner.js': 'runner.js', '/__test/scope.js': 'scope.js' };
        if (Object.hasOwn(files, url.pathname)) {
          return await serveFile(req, res, files[url.pathname], path.join(root, 'test/browser'));
        }
        if (url.pathname === '/__test/player') {
          const html = await readFile(path.join(publicPath, 'index.html'), 'utf8');
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(html.replace('<head>', '<head><base href="/"><script src="/__test/scope.js"></script>'));
          return;
        }
      }
      if (!url.pathname.startsWith('/api/')) {
        return await serveFile(req, res, url.pathname, path.resolve(publicPath));
      }
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (typeof value === 'string') headers.set(key, value);
      }
      headers.set('CF-Connecting-IP', req.socket.remoteAddress || 'localhost');
      const request = new Request(url, {
        headers, method: req.method, duplex: 'half',
        body: ['GET','HEAD','OPTIONS'].includes(req.method) ? undefined : Readable.toWeb(req)
      });
      const result = await handleApi(request, env);
      res.writeHead(result.status, Object.fromEntries(result.headers)).end(Buffer.from(await result.arrayBuffer()));
    } catch {
      if (!res.headersSent) res.writeHead(400);
      res.end();
    }
  });
  const events = new WebSocketServer({noServer:true,maxPayload:128*1024,perMessageDeflate:false});
  server.on('upgrade',async(req,socket,head)=>{
    const url=new URL(req.url,'http://'+req.headers.host);
    const match=/^\/api\/rooms\/(\d{6})\/events$/.exec(url.pathname);
    if(!match){socket.destroy();return;}
    const request=new Request(url,{headers:req.headers.origin?{Origin:req.headers.origin}:{}});
    try{
      await admitSocket(request,env);
      events.handleUpgrade(req,socket,head,channel=>{
        try{connectRoomChannel(channel,request,env,match[1]);}catch{channel.close();}
      });
    }catch{socket.destroy();}
  });
  server.on('close', () => db.close());
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const portFlag = process.argv.indexOf('--port');
  const port = Number(portFlag === -1 ? process.env.PORT || 8787 : process.argv[portFlag + 1]);
  const host = process.env.HOST || '0.0.0.0';
  const app = createLocalServer({ browserQA: process.argv.includes('--browser-qa') });
  app.listen(port, host, () => console.log('Avalon is listening at http://' + host + ':' + app.address().port));
}
