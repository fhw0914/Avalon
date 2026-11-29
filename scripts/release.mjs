// Reproducible ZIP of distributable source. The allowlist keeps local room data,
// runtime secrets and hosting credentials outside every archive.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';

const root = fileURLToPath(new URL('../', import.meta.url));
const files = ['.env.example',
  '.gitignore', '.openai/hosting.json', 'CONTRACT.md', 'LICENSE', 'package-lock.json', 'README.en.md',
  'README.md', 'package.json', 'wrangler.example.jsonc'];
const allowed = {
  '.github/workflows': ['.yml', '.yaml'],
  docs: ['.md', '.png', '.webp', '.jpg', '.jpeg', '.csv'], drizzle: ['.sql', '.json'],
  public: ['.html', '.js', '.css', '.svg', '.webp', '.png', '.jpg', '.woff2', '.woff', '.ttf', '.ico', '.pdf', '.docx'],
  scripts: ['.mjs'], server: ['.mjs'], test: ['.mjs', '.js', '.html', '.py', '.md', '.json', '.sh'],
};
const omitDirs = new Set(['node_modules', '__pycache__', 'dist', 'outputs', 'test-results', 'playwright-report','speech-engine']);

async function collect(directory, allowedExtensions) {
  const paths = [];
  for (const item of await readdir(join(root, directory), {withFileTypes: true})) {
    if (item.name.startsWith('.') || omitDirs.has(item.name)) continue;
    const relative = directory + '/' + item.name;
    if (item.isDirectory()) paths.push(...await collect(relative, allowedExtensions));
    else if (item.isFile() && allowedExtensions.includes(extname(item.name))) paths.push(relative);
  }
  return paths;
}

export async function sourceArchive() {
  const paths = [...files];
  for (const [directory, extensions] of Object.entries(allowed)) paths.push(...await collect(directory, extensions));
  const localRecords = [];
  const directoryRecords = [];
  let offset = 0;
  // ZIP 2.0, Deflate, UTF-8, fixed DOS time of 1980-01-01 00:00. The fixed
  // metadata and sorted paths make identical input bytes produce identical ZIPs.
  for (const path of paths.sort()) {
    const name = Buffer.from('avalon-online/' + path);
    const plain = await readFile(join(root, path));
    const packed = deflateRawSync(plain, {level: 6});
    const metadata = Buffer.alloc(24);
    metadata.writeUInt16LE(20, 0);                 // version needed
    metadata.writeUInt16LE(0x800, 2);              // UTF-8 path
    metadata.writeUInt16LE(8, 4);                  // compression method
    metadata.writeUInt16LE(0x21, 8);               // date: 1 January 1980
    metadata.writeUInt32LE(crc32(plain), 10);
    metadata.writeUInt32LE(packed.length, 14);
    metadata.writeUInt32LE(plain.length, 18);
    metadata.writeUInt16LE(name.length, 22);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    metadata.copy(local, 4);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);                  // version made by
    metadata.copy(central, 6);
    central.writeUInt32LE(offset, 42);
    localRecords.push(local, name, packed);
    directoryRecords.push(central, name);
    offset += local.length + name.length + packed.length;
  }
  const directory = Buffer.concat(directoryRecords);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(paths.length, 8);
  end.writeUInt16LE(paths.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localRecords, directory, end]);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const destination = resolve(process.argv[2] || join(root, '.data/releases/avalon-online.zip'));
  await mkdir(dirname(destination), {recursive: true});
  await writeFile(destination, await sourceArchive());
  console.log(destination);
}
