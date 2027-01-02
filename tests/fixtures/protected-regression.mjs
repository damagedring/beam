// No release build option. Exercise the historical paths in a disposable source copy.
import {cp,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../../',import.meta.url));
const cwd=await mkdtemp(join(tmpdir(),'beam-protected-regression-'));
const env={PATH:process.env.PATH,HOME:process.env.HOME,CI:'1',BEAM_TEST_PORT:process.env.BEAM_TEST_PORT??'4188'};
if(process.env.PLAYWRIGHT_BROWSERS_PATH)env.PLAYWRIGHT_BROWSERS_PATH=process.env.PLAYWRIGHT_BROWSERS_PATH;
const run=(...args)=>execFileSync(process.execPath,args,{cwd,env,stdio:'inherit'});
try{
  for(const name of ['LICENSE','src','landing','server','tests','tools','node_modules','package.json','package-lock.json','playwright.config.mjs']){
    await cp(join(root,name),join(cwd,name),{recursive:true,verbatimSymlinks:true});
  }
  const file=join(cwd,'src/inspection-archive/frame.js');
  const source=await readFile(file,'utf8');
  const policy='export const protectedArchives = false;';
  if(!source.includes(policy))throw Error('Unexpected release policy');
  await writeFile(file,source.replace(policy,'export const protectedArchives = true;'));
  run('--test','tests/inspection-archive-vault.test.mjs','tests/inspection-archive-local-mode.test.mjs',
    'tests/master-archive.test.mjs','tests/archive-collection.test.mjs');
  const browser='node_modules/@playwright/test/cli.js';
  run('tools/build.mjs');
  run(browser,'test','archive-.*flow.spec.mjs','master-archive.flow.spec.mjs','--grep',
    'encrypted|PRF|replacement keys|Encryption On|master encrypts|revision-consistent');
  env.BEAM_ORGANIZATION_DRIVE='1';
  run('tools/build.mjs');
  run(browser,'test','archive-collection.spec.mjs','--grep','encrypted configured');
}finally{
  await rm(cwd,{recursive:true,force:true});
}
