const headers = {
 'Cache-Control':'no-store',
 'Referrer-Policy':'no-referrer',
 'X-Content-Type-Options':'nosniff',
 'X-Frame-Options':'DENY',
};
const bodyLimit = 16_384;
const json = (value,status=200) => Response.json(value,{status,headers});
const failures = {
 400:'invalid_request', 401:'sign_in_required', 403:'access_denied', 404:'not_found',
 405:'method_not_allowed', 409:'conflict', 410:'invite_expired', 413:'request_too_large', 429:'too_many_requests',
};

function reject(status){throw Object.assign(new Error(failures[status]),{status});}
async function bodyOf(request){
 if ((request.headers.get('content-type')??'').split(';')[0].trim().toLowerCase() !== 'application/json' || !request.body) reject(400);
 if(Number(request.headers.get('content-length'))>bodyLimit)reject(413);
 const reader=request.body.getReader();
 let size=0, parts=[];
 for(;;){
  const {value,done}=await reader.read();
  if(done)break;
  size+=value.byteLength;
  if(size>bodyLimit){await reader.cancel();reject(413);}
  parts.push(value);
 }
 try{
  const body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts,size)));
  if(!body||Array.isArray(body)||typeof body!=='object')reject(400);
  return body;
 }catch{reject(400);}
}

export function createOrganizationRouter({origin,auth,store,loginAdmission}){
 return async (request,loginClient)=>{
  const url=new URL(request.url), path=url.pathname, method=request.method;
  if(url.origin!==origin)return null;
  if(path==='/auth/google/start'||path==='/auth/google/callback'){
   if(method!=='GET')return json({error:failures[405]},405);
   if(path.endsWith('/callback'))return auth.finish(request);
   if(loginAdmission){
    if(request.headers.get('sec-fetch-site')==='cross-site')return json({error:failures[403]},403);
    const client=loginClient?.();
    if(!client)return json({error:failures[400]},400);
    const retry=loginAdmission(client);
    if(retry)return Response.json({error:failures[429]},{
     status:429,headers:{...headers,'Retry-After':String(retry)},
    });
   }
   return auth.start(request);
  }
  if(!path.startsWith('/api/org/')&&!/^\/api\/orgs(?:\/|$)/.test(path))return null;
  try{
   if(method!=='GET'&&method!=='POST')reject(405);
   if(request.headers.get('sec-fetch-site')==='cross-site' || (method==='POST'&&request.headers.get('origin')!==origin))reject(403);
   const user=auth.user(request);
   if(path==='/api/org/session'&&method==='GET')return json({user});
   if(path==='/api/org/logout'&&method==='POST')return Response.json({}, {headers:{...headers,'Set-Cookie':auth.revoke(request)}});
   if(!user)reject(401);
   if(path==='/api/org/invites/accept'&&method==='POST')return json(store.accept(user,await bodyOf(request)));
   if(path==='/api/orgs')return method==='GET'?json(store.list(user)):json(store.create(user,await bodyOf(request)),201);
   const match=/^\/api\/orgs\/([A-Za-z0-9_-]{1,128})(?:\/(scopes|invites|folders|history))?$/.exec(path);
   if(!match)reject(404);
   const [,orgId,section]=match;
   if(!section&&method==='GET')return json(store.get(user,orgId));
   if(section==='history'&&method==='GET')return json(store.history(user,orgId,{scopeId:url.searchParams.get('scopeId')}));
   if(method!=='POST'||!section)reject(405);
   const body=await bodyOf(request);
   if(section==='history'){
    const {actorId, scopeId, eventId, log}=body;
    if(actorId!==user.id)reject(403);
    return json(store.record(user,orgId,{scopeId,eventId,log}));
   }
   const action={scopes:'scope',invites:'invite',folders:'folder'}[section];
   return json(store[action](user,orgId,body),section==='scopes'||section==='invites'?201:200);
  }catch(error){
   const status=Object.hasOwn(failures,error.status)?error.status:500;
   return json({error:failures[status]??'organization_unavailable'},status);
  }
 };
}
