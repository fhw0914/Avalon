// Materialize only the English and Mandarin browser assets from the locked package.
import {copyFile, mkdir, readFile, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = join(root, 'node_modules/@spelling-creator/spellophone');
const target = join(root, 'public/speech-engine');
const files = ['dist/browser.js','dist/core-w4y-vCu9.js','wasm/espeak-ng.js','wasm/espeak-ng.wasm',
  'espeak-ng-data/core.bin.gz','espeak-ng-data/en_dict.gz','espeak-ng-data/cmn_dict.gz'];
const info = JSON.parse(await readFile(join(source,'package.json'),'utf8'));
if (info.version !== '0.2.1') throw Error('Install the locked speech engine with npm ci.');
for (const file of files) {
  await mkdir(dirname(join(target,file)), {recursive:true});
  await copyFile(join(source,file),join(target,file));
}
const manifest = JSON.parse(await readFile(join(source,'espeak-ng-data/manifest.json'),'utf8'));
manifest.dictionaries = Object.fromEntries(Object.entries(manifest.dictionaries).filter(([key])=>['en','cmn'].includes(key)));
await writeFile(join(target,'espeak-ng-data/manifest.json'),JSON.stringify(manifest));
await copyFile(join(source,'LICENSE'),join(target,'LICENSE.txt'));
// npm's SLSA provenance for 0.2.1 names this exact release commit. That
// commit's vendor/espeak-ng.json pins eSpeak NG and its vendor/patches are
// part of the source required to reproduce the shipped WebAssembly binary.
const spellophone = 'https://github.com/Spelling-Creator/spellophone';
const spellRef = '6d51a872d54a773e4969d7130fdaed665b2d6d18';
const espeak = 'https://github.com/espeak-ng/espeak-ng';
const espeakRef = '4870adfa25b1a32b4361592f1be8a40337c58d6c';
await writeFile(join(target,'SOURCE.txt'),[
  'Source for the on-device speech engine distributed beside this notice',
  'Spellophone 0.2.1 / eSpeak NG 1.52.0. See LICENSE.txt for GPL-3.0-or-later.',
  '',
  'Complete upstream source archives, including the language source data:',
  spellophone+'/archive/'+spellRef+'.tar.gz',
  espeak+'/archive/'+espeakRef+'.tar.gz',
  '',
  'The published package is tied to the Spellophone commit by npm provenance:',
  'https://registry.npmjs.org/-/npm/v1/attestations/@spelling-creator%2fspellophone@0.2.1',
  spellophone+'/blob/'+spellRef+'/vendor/espeak-ng.json',
  spellophone+'/tree/'+spellRef+'/vendor/patches',
  spellophone+'/blob/'+spellRef+'/.github/workflows/release.yml',
  '',
  'To rebuild upstream, use a host C compiler and checkout the source:',
  '  git clone '+spellophone+'.git',
  '  cd spellophone',
  '  git checkout --detach '+spellRef,
  '  mise install',
  '  pnpm install --frozen-lockfile',
  '  pnpm build',
  'mise.toml selects Node 24, pnpm 12, Emscripten 6.0.12 and CMake. pnpm build',
  'fetches eSpeak NG 1.52.0, applies vendor/patches, and builds data, WASM and JS.',
  '',
  'Avalon redistributes unmodified JS/WASM and language files from this package:',
  'https://registry.npmjs.org/@spelling-creator/spellophone/-/spellophone-0.2.1.tgz',
  'Avalon filters only the dictionary manifest to English and Mandarin. The code',
  'that selects and prepares these files is scripts/prepare-speech.mjs in the',
  'Avalon source archive. No speech text is sent to the upstream publishers.',''
].join('\n'));
