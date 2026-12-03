// @ts-check

// Loaded only after the camera button is used. The build copies the locked ZXing bundle.
/** @type {Promise<any> | undefined} */
let loading;
const zxing=()=>Reflect.get(globalThis,'ZXing');
function library(){
 if(zxing()?.MultiFormatReader)return Promise.resolve(zxing());
 return loading??=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  const url=new URL('../vendor/camera-zxing.js',import.meta.url);url.search=new URL(import.meta.url).search;
  script.src=url.href;
  const timeout=setTimeout(unavailable,15_000);
  function unavailable(){
   clearTimeout(timeout);
   script.onload=script.onerror=null;
   script.remove();
   reject(new Error('Decoder unavailable'));
  }
  script.onload=()=>{
   const loaded=zxing();
   if(!loaded?.MultiFormatReader){unavailable();return;}
   clearTimeout(timeout);
   script.onload=script.onerror=null;
   resolve(loaded);
  };
  script.onerror=unavailable;
  document.head.append(script);
 }).catch(error=>{loading=undefined;throw error;});
}
/** @returns {Promise<import('./camera-session.js').CameraDecoder>} */
export async function createCameraDecoder(){
 const z=await library(),reader=new z.MultiFormatReader();
 const formats=['CODE_128','CODE_39','CODE_93','EAN_13','EAN_8','UPC_A','UPC_E','ITF','QR_CODE','DATA_MATRIX'];
 /** @type {Map<number, number[] | boolean>} */
 const hints=new Map();
 hints.set(z.DecodeHintType.POSSIBLE_FORMATS,formats.map(key=>z.BarcodeFormat[key]));
 hints.set(z.DecodeHintType.TRY_HARDER,true);
 reader.setHints(hints);
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
 if(!ctx)throw Error('Decoder unavailable');
 let luma=new Uint8ClampedArray(0);
 /** @param {HTMLVideoElement} video */
 const read=video=>{
  const vw=video.videoWidth,vh=video.videoHeight;
  if(!vw||!vh||video.readyState<2)return '';
  const w=Math.round(vw*.90),h=Math.round(vh*.62),width=Math.min(w,960),height=Math.max(1,Math.round(h*width/w));
  if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
  ctx.drawImage(video,(vw-w)/2,(vh-h)/2,w,h,0,0,width,height);
  const rgba=ctx.getImageData(0,0,width,height).data;
  if(luma.length!==width*height)luma=new Uint8ClampedArray(width*height);
  for(let i=0,j=0;i<luma.length;i++,j+=4)luma[i]=(rgba[j]*306+rgba[j+1]*601+rgba[j+2]*117)>>10;
  try{return reader.decodeWithState(new z.BinaryBitmap(new z.HybridBinarizer(new z.RGBLuminanceSource(luma,width,height)))).getText();}
  catch(error){if(error instanceof z.ReaderException||error instanceof z.NotFoundException||error instanceof z.FormatException||error instanceof z.ChecksumException)return '';throw error;}
  finally{reader.reset();}
 };
 return {read,dispose(){canvas.width=0;canvas.height=0;luma=new Uint8ClampedArray(0);}};
}
