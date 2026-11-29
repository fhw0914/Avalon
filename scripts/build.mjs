import { createHash } from 'node:crypto';
import { sourceArchive } from './release.mjs';
import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const publicDir = join(root, 'public');
const output = join(root, 'dist');
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon',
  '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
};

// Sites accepts a standalone ESM Worker. The game and API use named declarations
// and one relative named import, so no third-party bundler or runtime is needed.
async function scopeModule(sourceName, dependencies) {
  const filename = join(root, 'server', sourceName + '.mjs');
  const symbols = [];
  const code = (await readFile(filename, 'utf8'))
    .replace(/^import\s+\{([^{}]+)\}\s+from\s+['"]\.\/([a-z]+)\.mjs['"];?\s*$/gm,
      (_, imported, module) => {
        if (!dependencies.includes(module)) throw new Error('Unexpected import in ' + filename);
        return 'const {' + imported + '} = ' + module + ';\n';
      })
    .replace(/^export (?=(?:async )?(?:function|const) (\w+))/gm, (_, name) => {
      symbols.push(name);
      return '';
    });
  if (/^\s*(import\s|export\s)/m.test(code)) throw new Error('Unsupported export or import in ' + filename);
  return 'const ' + sourceName + ' = (() => {\n' + code + '\nreturn {' + symbols.join(', ') + '};\n})();\n';
}

function assetEntry(key, type, bytes, filename) {
  const binary = !type.includes('charset=utf-8');
  const body = bytes.toString(binary ? 'base64' : 'utf8');
  const etag = '"' + createHash('sha256').update(bytes).digest('hex').slice(0, 32) + '"';
  return [key, {type, binary, body, etag, size: bytes.length, filename}];
}

async function assetEntries(directory) {
  const entries = (await readdir(directory, { withFileTypes: true })).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const assets = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const file = join(directory, entry.name);
    if (entry.isDirectory()) {
      assets.push(...await assetEntries(file));
      continue;
    }
    if (!entry.isFile()) throw new Error('Unexpected public asset: ' + file);
    const key = '/' + relative(publicDir, file).split(sep).join('/');
    const type = types[extname(file).toLowerCase()];
    if (!type) throw new Error('Unknown asset content type: ' + key);
    assets.push(assetEntry(key, type, await readFile(file)));
  }
  return assets;
}

const manifest = JSON.parse(await readFile(join(root, '.openai/hosting.json'), 'utf8'));
if (!manifest.project_id || manifest.d1 !== 'DB' || manifest.static) {
  throw new Error('The Sites Worker requires project_id and the DB binding.');
}

const [game, api, assets, entry, source] = await Promise.all([
  scopeModule('game', []), scopeModule('api', ['game']), assetEntries(publicDir),
  readFile(join(root, 'server/site-worker.mjs'), 'utf8'), sourceArchive(),
]);
if (!assets.some(([key]) => key === '/index.html')) throw new Error('public/index.html is missing.');
assets.push(assetEntry('/download/avalon-online.zip', 'application/zip', source, 'avalon-online.zip'));
const worker = game + api + '\nconst assets = new Map(' + JSON.stringify(assets) + ');\n' + entry;
await mkdir(join(output, 'server'), { recursive: true });
await mkdir(join(output, '.openai'), { recursive: true });
await writeFile(join(output, 'server/index.js'), worker);
await writeFile(join(output, '.openai/hosting.json'), JSON.stringify(manifest, null, 2) + '\n');
await cp(join(root, 'drizzle'), join(output, '.openai/drizzle'), { recursive: true });
console.log('Built standalone Sites Worker with ' + assets.length + ' public assets.');
