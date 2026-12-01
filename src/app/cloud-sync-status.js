// The provider row is quiet until this connection acknowledges a history write.
export function renderLastSync(node, timestamp, label) {
 const date = new Date(timestamp);
 const text = Number.isFinite(timestamp) && Number.isFinite(date.getTime()) ? [
  [date.getFullYear(), date.getMonth()+1, date.getDate()],
  [date.getHours(), date.getMinutes(), date.getSeconds()],
 ].map((parts, index) => parts.map(number => String(number).padStart(2, '0')).join(index ? ':' : '-')).join(' ') : '';
 node.hidden=!text;
 node.dateTime=text ? date.toISOString() : '';
 node.dataset.ko=text ? '마지막 동기화 '+text : '';
 node.dataset.en=text ? 'Last synced '+text : '';
 node.textContent=label(node.dataset.ko,node.dataset.en);
}
