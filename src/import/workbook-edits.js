import {parseDelimited} from './delimited.js';

export function columnLetter(index) {
 if(!Number.isInteger(index)||index<0||index>16383)throw RangeError();
 let label='';
 for(let n=index+1;n;n=Math.floor((n-1)/26))label=String.fromCharCode(65+(n-1)%26)+label;
 return label;
}

// Replace only touched cells before the normal typed, role-specific decoding.
// Missing physical rows are interleaved in sheet order, including trailing additions.
export function overlayRows(visit, edits) {
 return (path,tag,accept,name,after)=>{
  const rows=edits?.get(name);
  if(!rows?.size)return visit(path,tag,accept,name,after);
  const pending=[...rows.keys()].sort((a,b)=>a-b);
  let cursor=0,previous=0;
  function emit(number,cells=[]){
   const patch=rows.get(number);
   if(patch){
    let next=0;
    const keyed=new Map();
    for(const cell of cells){
     const letters=cell.r.match(/^[A-Z]+/)?.[0];
     const col=letters?[...letters].reduce((n,l)=>n*26+l.charCodeAt(0)-64,0)-1:next;
     next=col+1;
     if(keyed.has(col))throw Error('Duplicate workbook cell');
     keyed.set(col,{...cell,r:columnLetter(col)+number});
    }
    for(const [col,value] of patch)keyed.set(col,{r:columnLetter(col)+number,type:'inlineStr',ts:[{value}]});
    cells=[...keyed].sort(([a],[b])=>a-b).map(([,cell])=>cell);
    cursor++;
   }
   cells.rowNumber=number;
   accept(cells);
  }
  return visit(path,tag,cells=>{
   const number=cells.rowNumber||previous+1;
   if(!Number.isInteger(number)||number>1048576||number<=previous)throw Error('Ambiguous worksheet row');
   while(pending[cursor]<number)emit(pending[cursor]);
   emit(number,cells);
   previous=number;
  },name,final=>{
   if(final)while(cursor<pending.length)emit(pending[cursor]);
   return after(final);
  });
 };
}

export function editRange(draft,sheet,row,col,input,original) {
 const values=typeof input==='string'?parseDelimited(input,'\t',true):input;
 const width=values.reduce((max,line)=>Math.max(max,line.length),0);
 if(!width)return;
 if(!Number.isInteger(row)||!Number.isInteger(col)||row<1||row+values.length-1>750000||col<0||col+width>16384||
    values.length*width>100000)throw RangeError();
 const rows=new Map(draft.get(sheet));
 for(const [i,line] of values.entries()){
  const cells=new Map(rows.get(row+i));
  for(const [j,value] of line.entries()){
   if(value.length>32767)throw RangeError();
   if(original(row+i,col+j)===value)cells.delete(col+j);
   else cells.set(col+j,value);
  }
  if(cells.size)rows.set(row+i,cells);else rows.delete(row+i);
 }
 const next=new Map(draft);
 if(rows.size)next.set(sheet,rows);else next.delete(sheet);
 checkBudget(next);
 draft.clear();
 for(const [name,tab] of next)draft.set(name,tab);
 return {row:row+values.length-1,col:col+width-1};
}

export function mergeEdits(base,draft){
 const next=new Map(base);
 for(const [name,tab] of draft){
  const rows=new Map(base.get(name));
  for(const [number,cells] of tab)rows.set(number,new Map([...rows.get(number)??[],...cells]));
  next.set(name,rows);
 }
 checkBudget(next);
 return next;
}

function checkBudget(next){
 let count=0,size=0;
 for(const rows of next.values())for(const cells of rows.values())for(const value of cells.values()){
  if(++count>100000||(size+=value.length)>8000000)throw RangeError();
 }
}
