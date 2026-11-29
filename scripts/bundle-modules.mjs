// Emit dependency-ordered ESM modules as lexical closures for buildless Worker targets.
// Only named local imports/exports are accepted: server bindings stay out of a
// browser artifact unless its explicitly selected entry imports them.
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

const servers=fileURLToPath(new URL('../server/',import.meta.url));
export async function bundleModules(entry, {directory=servers}={}) {
  const emitted=new Map(), visiting=new Set();
  const variable=name=>'mod_'+name.replaceAll('-','_');
  async function visit(name) {
    if (emitted.has(name)) return;
    if (!/^[a-z][a-z0-9-]*$/.test(name) || visiting.has(name)) throw Error('Invalid or circular module: '+name);
    visiting.add(name);
    const source=await readFile(join(directory,name+'.mjs'),'utf8');
    const dependencies=[], symbols=[];
    const code=source.replace(/^import\s+\{([^{}]+)\}\s+from\s+['"]\.\/([a-z][a-z0-9-]*)\.mjs['"];?[ \t]*$/gm,
      (_,imports,dep)=>{
        dependencies.push(dep);
        return 'const {'+imports.trim().replace(/\s+as\s+/g,': ')+'} = '+variable(dep)+';';
      }).replace(/^export (?=(?:async )?(?:function|const|class) (\w+))/gm,(_,symbol)=>{
        symbols.push(symbol);return '';
      });
    if (/^\s*(import\s|export\s)/m.test(code)) throw Error('Unsupported module declaration in '+name);
    for(const dep of dependencies) await visit(dep);
    emitted.set(name,'const '+variable(name)+' = (() => {\n'+code+'\nreturn {'+symbols.join(', ')+'};\n})();\n');
    visiting.delete(name);
  }
  await visit(entry);
  return [...emitted.values()].join('\n')+'\nconst entryModule = '+variable(entry)+';\n';
}
