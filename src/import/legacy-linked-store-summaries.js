// A store-level link can serve multiple summary rows. Only a populated
// same-workbook link (possibly vertically merged) establishes sheet identity.
export async function readLinkedStoreSummaries(reader,sheets,file,helpers){
 const {value,headerText,normalize,pos,localLink,linkedRows,linkedError,safe,rowQty,rowBarcode,hasValue,limit,limitError,nodes}=helpers;
 const orderNames=['삭제예정ro#','삭제예정ro','ro#'];
 const reasonNames=['반품사유','반품등급','재등록등급','등급'];
 const find=(row,columns)=>{
  const keys=new Map();
  for(const [c,x] of row??[]){
   const header=normalize(headerText(x));
   for(const [key,aliases] of Object.entries(columns))if(aliases.includes(header)){
    if(keys.has(key))return null;
    keys.set(key,c);
   }
  }
  return keys.size===Object.keys(columns).length?keys:null;
 };
 const candidates=[];
 for(const e of sheets.filter(e=>e.links.length)){
  const rows=await linkedRows(reader,e.part,e.sheet);
  for(const [n,row] of rows)if(n<=35){
   const h=find(row,{store:['매장명','매장'],code:['매장코드'],id:orderNames,group:reasonNames,qty:['매장측전달수량'],link:['링크']});
   if(h)candidates.push({e,rows,n,h});
  }
 }
 if(!candidates.length)return null;
 if(candidates.length!==1)throw linkedError();
 const {e,rows,n,h}=candidates[0], byName=new Map(sheets.map(s=>[s.sheet,s])), groups=new Map(), links=new Map(), covered=new Set();
 const read=(row,c)=>value(row?.get(c));
 for(const node of e.links){
  const [col,r]=pos(node.getAttribute('ref'));
  if(col!==h.get('link')||r<=n||links.has(r))throw linkedError();
  const target=localLink(node);
  if(!byName.has(target.sheet)||byName.get(target.sheet)===e)throw linkedError();
  links.set(r,target);
 }
 const merges=new Map();
 for(const node of nodes(await reader.xml(e.part),'mergeCell')){
  const span=(node.getAttribute('ref')??'').split(':');
  if(span.length!==2)throw linkedError();
  const [[c,r],[end,last]]=span.map(pos);
  if(last<=n||r<=n)continue;
  if(c!==end||![h.get('store'),h.get('code'),h.get('link')].includes(c))continue;
  if(last-r>limit)throw limitError();
  for(let i=r;i<=last;i++){
   const k=c+':'+i;
   if(merges.has(k)||(i!==r&&(c===h.get('link')?links.has(i):read(rows.get(i),c))))throw linkedError();
   merges.set(k,r);
  }
 }
 const stores=new Map(), storeCodes=new Map(), storeSheets=new Map();
 for(const [r,row] of rows){
  if(r<=n)continue;
  const id=read(row,h.get('id')), group=read(row,h.get('group'));
  // A reported summary total only signals that a row is populated. The linked detail owns the comparison quantity.
  const reported=hasValue(row.get(h.get('qty')));
  const sr=merges.get(h.get('store')+':'+r)??r, cr=merges.get(h.get('code')+':'+r)??r;
  const store=read(rows.get(sr),h.get('store')), code=read(rows.get(cr),h.get('code'));
  const linkRow=merges.get(h.get('link')+':'+r)??r,target=links.get(linkRow);
  if(!id&&!group&&!reported&&!store&&!code)continue;
  if(!safe(store,512)||!safe(code,120)||!safe(group,120)||id&&!safe(id,120)||!target)throw linkedError();
  covered.add(linkRow);
  if((stores.has(store)&&stores.get(store)!==code)||(storeCodes.has(code)&&storeCodes.get(code)!==store))throw linkedError();
  if(storeSheets.has(store)&&storeSheets.get(store)!==target.sheet)throw linkedError();
  stores.set(store,code);storeCodes.set(code,store);storeSheets.set(store,target.sheet);
  const list=groups.get(target.sheet)??[];
  if(list.some(x=>x.store!==store||x.id&&x.id===id||!id&&!x.id&&normalize(x.group)===normalize(group)))throw linkedError();
  list.push({store,group,id,target,rows:[],codes:new Map(),skus:new Set()});
  groups.set(target.sheet,list);
 }
 if(!groups.size||covered.size!==links.size)throw linkedError();
 let total=0;
 for(const [sheet,list] of groups){
  const detail=byName.get(sheet);
  if(detail.links.length)throw linkedError();
  const detailRows=await linkedRows(reader,detail.part,detail.sheet);
  const headers=[...detailRows].filter(([r])=>r<=35).map(([r,row])=>[r,find(row,{id:orderNames,sku:['sku','상품코드'],qty:['수량','확인수량','검수수량','예정수량'],name:['제품명','상품명']})]).filter(([,h])=>h);
  if(headers.length!==1)throw linkedError();
  const [[header,schema]]=headers;
  // A store link targets the worksheet or its header, not an arbitrary late row.
  if(list.some(x=>x.target.row>header+1))throw linkedError();
  const cols=detailRows.get(header);
  for(const node of nodes(await reader.xml(detail.part),'mergeCell')){
   const span=(node.getAttribute('ref')??'').split(':');
   if(span.length!==2)throw linkedError();
   const [[c,r],[end,last]]=span.map(pos);
   if(last>header&&[...schema.values()].some(i=>c<=i&&i<=end))throw linkedError();
  }
  const reason=find(cols,{reason:reasonNames})?.get('reason'), barcode=find(cols,{code:['상품바코드','바코드','barcode']})?.get('code');
  for(const [r,row] of detailRows){
   if(r<=header)continue;
   const sku=read(row,schema.get('sku')), id=read(row,schema.get('id')), name=read(row,schema.get('name'));
   const cell=row.get(schema.get('qty'));
   if(!sku&&!id&&!name&&!cell?.formula&&!read(row,schema.get('qty')))continue;
   const group=reason?read(row,reason):'';
   const possible=list.filter(x=>x.id===id&&(!group||normalize(x.group)===normalize(group)));
   if(!id&&!group&&possible.length>1)
    throw Object.assign(Error('Multiple return reasons share an empty RO.'),{name:'LinkedStoreReasonAmbiguous',sheet,row:r});
   if(possible.length!==1||!safe(sku,160)||name&&!safe(name,512))throw linkedError();
   const job=possible[0],checked=rowQty(cell,r,sheet);
   if(job.skus.has(sku))throw linkedError();
   if(++total>limit)throw limitError();
   job.skus.add(sku);
   const code=barcode?rowBarcode(row.get(barcode),r,sheet):'';
   if(code&&(!safe(code,160)||job.codes.has(code)&&job.codes.get(code)!==sku))throw linkedError();
   if(code)job.codes.set(code,sku);
   job.rows.push({sku,...(name?{name}:{}),checked:checked===''?null:checked,source:sheet+'!'+(cell?.r??'행'+r)});
  }
 }
 return [...groups.values()].flat().map(({store,group,id,rows,codes,skus})=>{
  if(!rows.some(x=>x.checked!==null)||!Number.isSafeInteger(rows.reduce((n,x)=>n+(x.checked??0),0))||[...codes].some(([code,sku])=>code!==sku&&skus.has(code)))throw linkedError();
  return {store,grade:group,...(id?{orderId:id}:{}),reference:{file,rows},...(codes.size?{codes:[...codes]}:{})};
 });
}
