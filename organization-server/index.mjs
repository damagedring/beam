import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve, extname, sep } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createOrgAuth, normalizeOrganizationOrigin } from './auth.mjs';
import { createOrganizationRouter } from './router.mjs';
import { createLoginAdmission, createLoginClientResolver } from '../server/login-admission.mjs';
import { createOrganizationStore } from './store.mjs';
import { beamResponseHeaders } from '../server/http-response-policy.mjs';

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

export async function serveOrganizations(environment=process.env){
 const origin=normalizeOrganizationOrigin(environment.BEAM_ORG_ORIGIN);
 const port=Number(environment.PORT??8787), host=environment.BEAM_ORG_BIND??'127.0.0.1';
 if(!Number.isInteger(port)||port<1||port>65535)throw Error('Set a valid PORT');
 if(!environment.BEAM_ORG_DB_PATH)throw Error('Set BEAM_ORG_DB_PATH to a protected, persistent SQLite file path');
 const dbPath=resolve(environment.BEAM_ORG_DB_PATH);
 if(dbPath===resolve(dist)||dbPath.startsWith(resolve(dist)+sep))throw Error('Organization database cannot be inside dist');
 const markup=await readFile(resolve(dist,'index.html'),'utf8');
 if(!markup.includes('connect-src &#39;self&#39;')&&!markup.includes("connect-src 'self'"))throw Error('Build Beam with BEAM_ORGANIZATION_MODE=1 first');
 const loginClient=createLoginClientResolver(environment.BEAM_ORG_TRUSTED_PROXY);
 const auth=createOrgAuth({origin,clientId:environment.BEAM_ORG_GOOGLE_CLIENT_ID,clientSecret:environment.BEAM_ORG_GOOGLE_CLIENT_SECRET});
 const store=createOrganizationStore(dbPath);
 const route=createOrganizationRouter({origin,auth,store,loginAdmission:createLoginAdmission()});
 const server=createServer(async(req,res)=>{
  const method=req.method, url=address(req.url,origin);
  if(!url){res.writeHead(400).end();return;}
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  try{
   const hasBody=method!=='GET'&&method!=='HEAD';
   const incoming=new Request(url,{method,headers:req.headers,...(hasBody?{body:Readable.toWeb(req),duplex:'half'}:{})});
   const api=await route(incoming,()=>loginClient(req.socket.remoteAddress,req.headersDistinct['x-beam-client-ip']));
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
 return server.listen(port,host,()=>process.stdout.write('Beam organization server listening on port '+port+'\n'));
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 process.umask(0o077);
 serveOrganizations().catch(error=>{process.stderr.write(error.message+'\n');process.exitCode=1;});
}
