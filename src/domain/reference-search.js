// Search projections only: never rewrite the value used to identify a scan.
export const referenceKey = value => String(value ?? '').normalize('NFKC').trim().toUpperCase();
export const referenceText = value => referenceKey(value).replace(/\s+/gu,' ');
export function addReferenceMatch(index,value,id) {
 const key=referenceKey(value);if(!key)return;
 const ids=index.get(key);
 if(ids)ids.add(id);else index.set(key,new Set([id]));
}
export function addReferenceText(index,value,id){
 const key=referenceText(value);if(!key)return;
 const ids=index.get(key);
 if(ids)ids.add(id);else index.set(key,new Set([id]));
}
export function* textReferenceMatches(index,value){
 const key=referenceText(value);if(!key)return;
 for(const [text,ids] of index)if(text.includes(key))yield* ids;
}
