// Loaded only after the camera button is used. The build copies the locked ZXing bundle.
let loading;
function library(){
 if(globalThis.ZXing?.MultiFormatReader)return Promise.resolve(globalThis.ZXing);
 return loading??=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  const url=new URL('../vendor/camera-zxing.js',import.meta.url);url.search=new URL(import.meta.url).search;
  script.src=url.href;
  script.onload=()=>globalThis.ZXing?.MultiFormatReader?resolve(globalThis.ZXing):reject(new Error('Decoder unavailable'));
  script.onerror=()=>{script.remove();reject(new Error('Decoder unavailable'));};
  document.head.append(script);
 }).catch(error=>{loading=undefined;throw error;});
}
export async function createCameraDecoder(){
 const z=await library(),reader=new z.MultiFormatReader();
 const formats=['CODE_128','CODE_39','CODE_93','EAN_13','EAN_8','UPC_A','UPC_E','ITF','QR_CODE','DATA_MATRIX'];
 reader.setHints(new Map([[z.DecodeHintType.POSSIBLE_FORMATS,formats.map(key=>z.BarcodeFormat[key])],[z.DecodeHintType.TRY_HARDER,true]]));
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
 if(!ctx)throw Error('Decoder unavailable');
 return video=>{
  const vw=video.videoWidth,vh=video.videoHeight;
  if(!vw||!vh||video.readyState<2)return '';
  const w=Math.round(vw*.90),h=Math.round(vh*.62),width=Math.min(w,960),height=Math.max(1,Math.round(h*width/w));
  if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
  ctx.drawImage(video,(vw-w)/2,(vh-h)/2,w,h,0,0,width,height);
  const rgba=ctx.getImageData(0,0,width,height).data,luma=new Uint8ClampedArray(width*height);
  for(let i=0,j=0;i<luma.length;i++,j+=4)luma[i]=(rgba[j]*306+rgba[j+1]*601+rgba[j+2]*117)>>10;
  try{return reader.decodeWithState(new z.BinaryBitmap(new z.HybridBinarizer(new z.RGBLuminanceSource(luma,width,height)))).getText();}
  catch(error){if(error instanceof z.ReaderException||error instanceof z.NotFoundException||error instanceof z.FormatException||error instanceof z.ChecksumException)return '';throw error;}
  finally{reader.reset();}
 };
}
