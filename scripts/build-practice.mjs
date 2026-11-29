import {readFile, writeFile} from 'node:fs/promises';
import {bundleModules} from './bundle-modules.mjs';

const output=new URL('../public/practice-engine.js',import.meta.url);
const code='// Generated from the canonical offline practice, game and bot modules.\n'+
  '// Regenerate with node scripts/build-practice.mjs.\n'+await bundleModules('practice-runtime')+
  '\nexport const {practiceTransition}=entryModule;\n';
if(process.argv.includes('--check')) {
  if(await readFile(output,'utf8')!==code) throw Error('Regenerate public/practice-engine.js with node scripts/build-practice.mjs');
} else {
  await writeFile(output,code);
}
