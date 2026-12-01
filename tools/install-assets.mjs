import { deflateSync } from 'node:zlib';

const tile = [24,25,24,255];
const white = [255,255,255,255];
const empty = [0,0,0,0];
const size = 512;
const cell = /^M(\d+) (\d+)H(\d+)V(\d+)H(\d+)V(\d+)Z$/;
const crcTable = Uint32Array.from({length:256},(_,n)=>{
  for(let i=0;i<8;i++)n=n&1?(n>>>1)^0xedb88320:n>>>1;
  return n;
});
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;};
function chunk(type,buffer) {
  const payload=Buffer.concat([Buffer.from(type),buffer]);
  let crc=0xffffffff;
  for(const byte of payload)crc=(crc>>>8)^crcTable[(crc^byte)&255];
  return Buffer.concat([u32(buffer.length),payload,u32((crc^0xffffffff)>>>0)]);
}

function pixels(mark,resolution){
  const points=new Set(mark.split('Z').slice(0,-1).map(part=>{
    const match=cell.exec(part+'Z'), coordinates=match?.slice(1).map(Number)??[];
    const [x,y,right,bottom,left,top]=coordinates;
    if(right!==x+10||bottom!==y+10||left!==x||top!==y||x%5||y%5)throw Error('Unexpected home mark segment');
    return x+':'+y;
  }));
  const inside=(x,y)=>{
    const mx=(x-32)/2.8,my=(y-32)/2.8;
    if(mx>=15&&mx<145&&my>=30&&my<130){
      const ix=Math.floor(mx/5)*5,iy=Math.floor(my/5)*5;
      if(points.has(ix+':'+iy)||points.has((ix-5)+':'+iy)||points.has(ix+':'+(iy-5))||points.has((ix-5)+':'+(iy-5)))return white;
    }
    if(x<16||x>=496||y<16||y>=496)return empty;
    const dx=Math.max(116-x,x-396,0),dy=Math.max(116-y,y-396,0);
    return dx*dx+dy*dy<=10000?tile:empty;
  };
  const stride=4*resolution+1,bytes=Buffer.alloc(resolution*stride),step=size/resolution;
  for(let y=0;y<resolution;y++)for(let x=0;x<resolution;x++){
    const sum=[0,0,0,0],offset=y*stride+1+4*x;
    for(const fy of [.125,.375,.625,.875])for(const fx of [.125,.375,.625,.875]){
      const sample=inside((x+fx)*step,(y+fy)*step);
      for(let c=0;c<4;c++)sum[c]+=sample[c];
    }
    for(let c=0;c<4;c++)bytes[offset+c]=Math.round(c===3?sum[c]/16:sum[3]?sum[c]*255/sum[3]:0);
  }
  return bytes;
}

function png(mark,resolution) {
  const header=Buffer.concat([u32(resolution),u32(resolution),Buffer.from([8,6,0,0,0])]);
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),
    chunk('IDAT',deflateSync(pixels(mark,resolution),{level:9})),chunk('IEND',Buffer.alloc(0))]);
}

// Generate both installed icon sizes from the exact home SVG, without a second brand master.
export function installIconAssets(markup) {
  const graphic=/<svg class="beam-masthead-mark"[^>]*viewBox="15 30 130 100"[^>]*>\s*<path d="([^"]+)"\s*\/>\s*<\/svg>/.exec(markup);
  if(!graphic)throw Error('Missing Beam home symbol for installed app');
  const mark=graphic[1], [r,g,b]=tile;
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect x="16" y="16" width="480" height="480" rx="100" fill="rgb('+[r,g,b]+')"/><path d="'+mark+'" transform="translate(32 32) scale(2.8)" fill="white"/></svg>\n';
  return [['assets/beam-app.svg',svg],...[192,512].map(n=>['assets/beam-app-'+n+'.png',png(mark,n)])];
}
