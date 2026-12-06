import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve, extname, sep } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createDriveSessionRouter, createRuntimeWriters } from './drive-session.mjs';
import { beamResponseHeaders } from './http-response-policy.mjs';

const dist=fileURLToPath(new URL('../dist/',import.meta.url));
const mime={
 '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8',
 '.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8',
 '.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2',
 '.txt':'text/plain; charset=utf-8','.webmanifest':'application/manifest+json; charset=utf-8',
};
function address(url,origin){
 if(!url?.startsWith('/')||url.startsWith('//'))return null;
 const parsed=new URL(url,origin);
 return parsed.origin===origin?parsed:null;
}

export async function serveDriveSession(environment=process.env){
 const origin=environment.BEAM_DRIVE_SESSION_ORIGIN;
 const port=Number(environment.PORT??8788),host=environment.BEAM_DRIVE_SESSION_BIND??'127.0.0.1';
 if(!Number.isInteger(port)||port<1||port>65535)throw Error('Set a valid PORT');
 const markup=await readFile(resolve(dist,'index.html'),'utf8');
 if(!markup.includes('data-drive-session="1"'))throw Error('Build Beam with BEAM_DRIVE_SESSION=1 first');
 const route=createDriveSessionRouter({origin,clientId:environment.BEAM_DRIVE_SESSION_CLIENT_ID,clientSecret:environment.BEAM_DRIVE_SESSION_CLIENT_SECRET,
  stateSecret:environment.BEAM_DRIVE_SESSION_STATE_SECRET,writerFor:createRuntimeWriters()});
 const server=createServer(async(req,res)=>{
  const method=req.method, url=address(req.url,origin);
  if(!url){res.writeHead(400).end();return;}
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  try{
   const hasBody=method!=='GET'&&method!=='HEAD';
   const incoming=new Request(url,{method,headers:req.headers,...(hasBody?{body:Readable.toWeb(req),duplex:'half'}:{})});
   const api=await route(incoming);
   if(api){
    const out=Object.fromEntries(api.headers),cookies=api.headers.getSetCookie();
    if(cookies.length)out['set-cookie']=cookies;
    res.writeHead(api.status,out);
    res.end(api.body?Buffer.from(await api.arrayBuffer()):null);
    return;
   }
   if(method!=='GET'&&method!=='HEAD'){res.writeHead(405).end();return;}
   const pathname=decodeURIComponent(url.pathname);
   const requested=pathname.endsWith('/')?pathname+'index.html':pathname;
   const file=resolve(dist,'.'+requested);
   if(!file.startsWith(resolve(dist)+sep)||!Object.hasOwn(mime,extname(file))){res.writeHead(404).end();return;}
   const info=await stat(file).catch(()=>null);
   if(!info?.isFile()){res.writeHead(404).end();return;}
   const contentType=mime[extname(file)];
   res.writeHead(200,{...beamResponseHeaders(contentType),'Content-Type':contentType,'Content-Length':info.size,'Cache-Control':'no-cache'});
   if(method==='HEAD')res.end();
   else createReadStream(file).on('error',()=>res.destroy()).pipe(res);
  }catch{if(!res.headersSent)res.writeHead(500);res.end();}
 });
 server.requestTimeout=30_000;
 server.headersTimeout=15_000;
 return server.listen(port,host,()=>process.stdout.write('Beam Drive session server listening on port '+port+'\n'));
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 process.umask(0o077);
 serveDriveSession().catch(error=>{process.stderr.write(error.message+'\n');process.exitCode=1;});
}
