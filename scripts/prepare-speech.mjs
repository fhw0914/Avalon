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
await writeFile(join(target,'SOURCE.txt'),[
  'Spellophone 0.2.1 (GPL-3.0-or-later) and eSpeak NG, compiled by the Spellophone project.',
  'Unmodified JS/WASM and two language dictionaries from the pinned npm distribution:',
  'https://registry.npmjs.org/@spelling-creator/spellophone/-/spellophone-0.2.1.tgz',
  'Corresponding source, build scripts and upstream submodule:',
  'https://github.com/Spelling-Creator/spellophone',
  'https://github.com/espeak-ng/espeak-ng',
  'The original dictionary index is restricted to the distributed English and Mandarin files.',
  'This separate speech worker runs on the device. No speech text is sent to these publishers.',''
].join('\n'));
