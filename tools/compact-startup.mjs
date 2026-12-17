import { build, version } from 'esbuild';
import { parse } from 'es-module-lexer/minimal';
import { posix } from 'node:path';
import { localModuleTarget, versionModule } from './module-graph.mjs';

export const startupCompilerVersion = version;

// Collapse only the already-eager entry graph. Lazy features keep their normal
// versioned paths, and relative assets keep the URL of their original module.
export async function compactStartup(sources, revision) {
  const versionedUrl = path => './'+path+'?v='+revision;
  function moduleUrls(source, path) {
    const meta = parse(source, path)[0].filter(reference => reference.d === -2);
    for(const {s,e} of meta.reverse()){
      if(source.slice(e,e+4)!=='.url')throw Error(path+': unsupported import.meta in compact startup');
      source=source.slice(0,s)+'new URL('+JSON.stringify(versionedUrl(path))+', import.meta.url).href'+source.slice(e+4);
    }
    return source;
  }
  const result=await build({
    entryPoints:['app.js'],write:false,bundle:true,platform:'browser',format:'esm',target:'es2022',
    minify:true,keepNames:true,legalComments:'inline',logLevel:'silent',metafile:true,
    plugins:[{name:'beam-allowlisted-startup',setup(api){
      api.onResolve({filter:/.*/}, args=>{
        if(args.kind==='entry-point')return {path:args.path,namespace:'beam-source'};
        const [specifier,query]=args.path.split('?');
        const path=localModuleTarget(args.importer,specifier);
        if(!sources.has(path)||query!=='v='+revision)throw Error('Unexpected compact startup import: '+args.path);
        return args.kind==='dynamic-import'?{path:versionedUrl(path),external:true}:{path,namespace:'beam-source'};
      });
      api.onLoad({filter:/.*/,namespace:'beam-source'},({path})=>({
        contents:moduleUrls(versionModule(path,sources.get(path).toString('utf8'),sources,revision),path),
        loader:'js',
      }));
    }}],
  });
  if(result.outputFiles.length!==1||Object.keys(result.metafile.inputs).some(name=>!sources.has(name.slice('beam-source:'.length)))){
    throw Error('Compact startup escaped its allowlisted graph');
  }
  const lazy=Object.values(result.metafile.outputs).flatMap(output=>output.imports);
  if(lazy.some(({path,kind,external})=>kind!=='dynamic-import'||!external||
    path!==versionedUrl(posix.normalize(path.slice(2).split('?')[0])))){
    throw Error('Compact startup introduced an unexpected runtime import');
  }
  return result.outputFiles[0].contents;
}
