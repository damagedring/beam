import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { localModuleTarget, moduleReferences } from './module-graph.mjs';

export const archiveReaderModules=['archive-reader/start.js','archive-reader/reader.css'];
export async function buildArchiveReader({stage,readSource,jsSources,moduleRevision,styleRevision,releaseLabel}){
 const root='archive-reader/',entry=root+'start.js';
 const html=(await readSource(root+'index.html')).toString('utf8');
 const css=await readFile(join(stage,root+'reader.css'));
 const shell=['app.css',root+'reader.css','assets/beam-app.svg','assets/geist-variable.woff2',
  'assets/pretendard-variable.woff2','assets/source-code-pro.woff2',root+'index.html'];
 const worker=(await readSource(root+'offline-worker.js')).toString('utf8');
 const modules=new Set();
 function visit(name){
  if(modules.has(name))return;
  const source=jsSources.get(name);
  if(!source||name==='app.js'||name.startsWith('server/'))throw Error('Unbounded offline archive dependency: '+name);
  modules.add(name);
  for(const spec of moduleReferences(source.toString('utf8'),name))visit(localModuleTarget(name,spec.n));
 }
 visit(entry);
 if(modules.size>40)throw Error('Offline archive route must remain small');
 const build=createHash('sha256').update(moduleRevision).update(styleRevision).update(releaseLabel).update(html).update(css).update(worker).digest('hex').slice(0,24);
 const response=html.replaceAll('__ARCHIVE_BUILD__',build).replaceAll('__BEAM_LABEL__',releaseLabel).replaceAll('__MODULE_REVISION__',moduleRevision);
 await writeFile(join(stage,root+'index.html'),response);
 const assets=await Promise.all([...shell,...[...modules].map(name=>name+'?v='+moduleRevision)].map(async url=>{
  const bytes=await readFile(join(stage,url.split('?')[0]));
  if(bytes.length>3*1024*1024)throw Error('Offline reader asset too large');
  return [url,createHash('sha256').update(bytes).digest('hex'),bytes.length];
 }));
 if(assets.reduce((sum,asset)=>sum+asset[2],0)>8*1024*1024)throw Error('Offline reader dependency budget exceeded');
 await writeFile(join(stage,root+'offline-worker.js'),worker.replaceAll('__ARCHIVE_BUILD__',build)
  .replace('/*__ARCHIVE_ASSETS__*/[]',JSON.stringify(assets.map(([url,hash])=>[url,hash]))));
 return 2;
}
