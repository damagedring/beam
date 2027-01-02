import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {protectedArchives} from '../src/inspection-archive/frame.js';
import { build } from 'esbuild';

export const archiveLibrary = 'inspection-archive/age-library.js';
export const archiveLicense = 'assets/LICENSE-inspection-archive.txt';
const archiveDependencies = new Set(['age-encryption','@noble/ciphers','@noble/curves','@noble/hashes',
 '@noble/post-quantum','@scure/base']);

export async function archiveBuildAssets(root){
  const bundle=await build({
    absWorkingDir:root,entryPoints:['src/'+archiveLibrary],write:false,metafile:true,
    platform:'browser',format:'esm',target:'es2022',bundle:true,minify:true,legalComments:'none',
  });
  if(bundle.outputFiles.length!==1||Object.values(bundle.metafile.outputs).some(output=>output.imports.length)){
    throw Error('Archive crypto must be one offline module');
  }
  const packages=new Map();
  for(const input of Object.keys(bundle.metafile.inputs)){
    const pieces=input.split('/'),index=pieces.lastIndexOf('node_modules');
    if(index===-1){
      if(input!=='src/'+archiveLibrary)throw Error('Unexpected archive crypto entry '+input);
      continue;
    }
    const name=pieces[index+1]?.startsWith('@')?pieces.slice(index+1,index+3).join('/'):pieces[index+1];
    if(!archiveDependencies.has(name))throw Error('Unexpected archive crypto dependency '+name);
    const directory=join(root,...pieces.slice(0,index+1),name);
    if(packages.has(directory))continue;
    const metadata=JSON.parse(await readFile(join(directory,'package.json'),'utf8'));
    if(metadata.name!==name||!/^\d+\.\d+\.\d+$/.test(metadata.version))throw Error('Invalid archive dependency metadata');
    packages.set(directory,{name,version:metadata.version});
  }
  if(new Set([...packages.values()].map(item=>item.name)).size!==archiveDependencies.size ||
     [...packages.values()].find(item=>item.name==='age-encryption')?.version!=='0.3.1'){
    throw Error('Archive crypto dependency set changed');
  }
  const notices = await Promise.all([...packages]
    .sort(([,a],[,b])=>a.name.localeCompare(b.name,'en')||a.version.localeCompare(b.version,'en'))
    .map(async([directory,{name,version}])=>{
      const license=await readFile(join(directory,'LICENSE'),'utf8');
      return name+' '+version+'\n\n'+license.trim()+'\n';
    }));
  return {
    vault:protectedArchives?null:Buffer.from("export function createArchivePasskeyVault(){throw Object.assign(Error('Archive locked'),{code:'locked'});}"),
    module:Buffer.from(protectedArchives?bundle.outputFiles[0].contents:`
      function locked(){throw Object.assign(Error('Archive locked'),{code:'locked'});}
      export {locked as Decrypter,locked as Encrypter,locked as generateHybridIdentity,locked as identityToRecipient};
    `),
    license:Buffer.from('Beam archive cryptography dependencies\n\n'+notices.join('\n')),
  };
}
