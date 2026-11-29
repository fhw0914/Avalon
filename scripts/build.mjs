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

// Bundle only the named local ESM dependencies reachable from the HTTP handler.
// Keep each source module in its own lexical scope in the standalone Worker.
async function bundleApi() {
  const bundled = new Map();
  const visiting = new Set();
  const variable = name => 'mod_' + name.replaceAll('-', '_');
  async function visit(name) {
    if (bundled.has(name)) return;
    if (visiting.has(name)) throw new Error('Circular Worker import: ' + name);
    visiting.add(name);
    const source = await readFile(join(root, 'server', name + '.mjs'), 'utf8');
    const dependencies = [];
    const symbols = [];
    const code = source
      .replace(/^import\s+\{([^{}]+)\}\s+from\s+['"]\.\/([a-z][a-z0-9-]*)\.mjs['"];?[ \t]*$/gm,
        (_, imported, dependency) => {
          dependencies.push(dependency);
          const bindings = imported.trim().replace(/\s+as\s+/g, ': ');
          return 'const {' + bindings + '} = ' + variable(dependency) + ';';
        })
      .replace(/^export (?=(?:async )?(?:function|const|class) (\w+))/gm, (_, symbol) => {
        symbols.push(symbol);
        return '';
      });
    if (/^\s*(import\s|export\s)/m.test(code)) throw new Error('Unsupported module declaration in ' + name);
    for (const dependency of dependencies) await visit(dependency);
    bundled.set(name, 'const ' + variable(name) + ' = (() => {\n' + code + '\nreturn {' + symbols.join(', ') + '};\n})();\n');
    visiting.delete(name);
  }
  await visit('api');
  return [...bundled.values()].join('\n') + '\nconst api = mod_api;\n';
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

const [api, assets, entry, source] = await Promise.all([
  bundleApi(), assetEntries(publicDir),
  readFile(join(root, 'server/site-worker.mjs'), 'utf8'), sourceArchive(),
]);
if (!assets.some(([key]) => key === '/index.html')) throw new Error('public/index.html is missing.');
assets.push(assetEntry('/download/avalon-online.zip', 'application/zip', source, 'avalon-online.zip'));
const worker = api + '\nconst assets = new Map(' + JSON.stringify(assets) + ');\n' + entry;
await mkdir(join(output, 'server'), { recursive: true });
await mkdir(join(output, '.openai'), { recursive: true });
await writeFile(join(output, 'server/index.js'), worker);
await writeFile(join(output, '.openai/hosting.json'), JSON.stringify(manifest, null, 2) + '\n');
await cp(join(root, 'drizzle'), join(output, '.openai/drizzle'), { recursive: true });
console.log('Built standalone Sites Worker with ' + assets.length + ' public assets.');
