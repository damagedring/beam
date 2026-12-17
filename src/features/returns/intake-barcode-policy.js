// Keep this presentation policy dormant until intake-history work is ready.
export const requireIntakeForReceiptBarcode = false;

const placeholder='<span class="beam-ticket-code-placeholder" aria-hidden="true"></span>';
export function createIntakeBarcodePolicy({ enabled=requireIntakeForReceiptBarcode, render, notScannable, escape }){
 function ticket(value,{mode,search}){
  const gated=enabled&&search&&mode==='b2c'&&!!value;
  return {
   plate:value?(gated?placeholder:render(value,search)):'',
   attributes:gated?' data-intake-barcode="'+escape(value)+'" data-scannable="false"':'',
   label:gated?notScannable():'CODE 128',
  };
 }
 function paint(slot,confirmed){
  if(!enabled)return;
  const stub=slot.closest('.beam-paper-ticket')?.querySelector('[data-intake-barcode]');
  if(!stub||stub.dataset.scannable===String(confirmed))return;
  stub.querySelector('.beam-ticket-code-plate').innerHTML=confirmed?render(stub.dataset.intakeBarcode,true):placeholder;
  stub.querySelector('.beam-ticket-code-label').textContent=confirmed?'CODE 128':notScannable();
  stub.dataset.scannable=String(confirmed);
 }
 return {ticket,paint};
}
