// This summary is a projection: no warning or quantity is used as an input to inspection.
export function paintInspectionCount(node, count, expected, english) {
 node.hidden=count==null;
 if(node.hidden)return;
 const checked=count.toLocaleString();
 const planned=expected?.toLocaleString();
 const text=checked+(planned==null?'':' / '+planned)+' EA';
 if(node.textContent!==text)node.textContent=text;
 const label=planned==null
  ?(english?'Counted units: ':'실물 수량: ')+checked
  :(english?'Checked / expected: ':'정상 확인 / 예정: ')+text;
 if(node.getAttribute('aria-label')!==label)node.setAttribute('aria-label',label);
}
