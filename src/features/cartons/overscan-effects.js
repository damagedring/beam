// A decorative layer only. Counts and scan controls remain owned by the inspection.
const salt = text => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261);
function random(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function tornMark(ctx, decal, x, y, radius, rnd) {
  ctx.save();
  ctx.translate(x,y);
  ctx.rotate(rnd()*Math.PI*2);
  ctx.scale(1,.82+rnd()*.18);
  ctx.drawImage(decal,-radius,-radius,radius*2,radius*2);
  ctx.restore();
}

export function createOverscanEffects(doc, root) {
  const win=doc.defaultView, field=root.querySelector('#cartonScan');
  const marks=doc.querySelector('#outboundMarks'), fire=doc.querySelector('#outboundFire');
  const markContext=marks.getContext('2d');
  const reduce=win.matchMedia('(prefers-reduced-motion: reduce)'), forced=win.matchMedia('(forced-colors: active)');
  let scope='', count=0, pending=0, art, decal, artworkRequest;
  function loadArt(){
    artworkRequest??=import('./overscan-art.js').then(async palette=>{
      const image=new win.Image();image.src=palette.mark;
      await image.decode();decal=image;art=palette;schedule();
    }).catch(()=>{artworkRequest=null;});
  }

  const intersects=(x,y,r,b)=>x+r>b.left&&x-r<b.right&&y+r>b.top&&y-r<b.bottom;
  function obstacles(){
    const parts=[doc.querySelector('body > header'),root];
    const selectors='button,input,select,textarea,label,progress,summary,[role=alert],[role=status]';
    const boxes=[];
    const add=b=>{if(b.width&&b.height&&b.bottom>=0&&b.top<=win.innerHeight)boxes.push(b);};
    for(const part of parts){
      for(const el of part.querySelectorAll(selectors))add(el.getBoundingClientRect());
      const walk=doc.createTreeWalker(part,win.NodeFilter.SHOW_TEXT);
      const range=doc.createRange();
      while(walk.nextNode()){
        const node=walk.currentNode;
        if(!node.textContent.trim()||node.parentElement.closest(selectors))continue;
        range.selectNodeContents(node);
        for(const b of range.getClientRects())add(b);
      }
    }
    return boxes;
  }

  function paint(){
    pending=0;
    const visible=count>0&&!!art&&!forced.matches&&!doc.hidden;
    marks.hidden=fire.hidden=!visible;
    if(!visible){fire.removeAttribute('src');return;}
    const w=win.innerWidth,h=win.innerHeight, dpr=Math.min(2,win.devicePixelRatio||1);
    if(marks.width!==Math.round(w*dpr)||marks.height!==Math.round(h*dpr)){
      marks.width=Math.round(w*dpr);marks.height=Math.round(h*dpr);
    }
    markContext.setTransform(dpr,0,0,dpr,0,0);markContext.clearRect(0,0,w,h);
    const boxes=obstacles(), sticky=doc.querySelector('#beamNoticeSlot').getBoundingClientRect().bottom;
    const randomPosition=random(salt(scope)), circles=[];
    // Closed surfaces have a finite number of readable marks; exact units stay in the readout.
    const limit=Math.min(384,count);
    for(let i=0;i<limit;i++){
      const style=random(salt(scope+':'+i)), radius=6.5+style()**1.45*14.5;
      for(let tryNo=0;tryNo<42;tryNo++){
        const x=18+randomPosition()*Math.max(0,w-36), y=sticky+18+randomPosition()*Math.max(0,h-sticky-36);
        if(boxes.some(b=>intersects(x,y,radius+4,b))||circles.some(p=>Math.hypot(x-p.x,y-p.y)<radius+p.radius+3))continue;
        circles.push({x,y,radius});tornMark(markContext,decal,x,y,radius,style);break;
      }
    }
    marks.dataset.visibleMarks=String(circles.length);
    const b=field.getBoundingClientRect(), fw=Math.max(0,Math.round(b.width)), fh=24;
    fire.hidden=!fw||b.bottom<0||b.bottom-fh>h;
    if(!fire.hidden){
      fire.style.cssText=`left:${b.left}px;top:${b.bottom-fh+2}px;width:${fw}px;height:${fh}px`;
      const src=reduce.matches?art.still:art.loop;
      if(fire.getAttribute('src')!==src)fire.src=src;
    }else fire.removeAttribute('src');
  }
  function schedule(){if(!pending&&count)pending=win.requestAnimationFrame(paint);}
  win.addEventListener('resize',schedule);
  win.addEventListener('scroll',schedule,{passive:true,capture:true});
  doc.addEventListener('visibilitychange',schedule);
  for(const preference of [reduce,forced])preference.addEventListener('change',schedule);
  new win.ResizeObserver(schedule).observe(field);
  marks.hidden=fire.hidden=true;
  return (key,next)=>{
    if(scope===key&&count===next)return;
    scope=key;count=next;
    if(!count){
      delete doc.body.dataset.overscanLevel;
      if(pending)win.cancelAnimationFrame(pending);
      pending=0;marks.hidden=fire.hidden=true;fire.removeAttribute('src');delete marks.dataset.visibleMarks;
      return;
    }
    doc.body.dataset.overscanLevel=String(next>=8?3:next>=3?2:1);
    if(!art)loadArt();
    schedule();
  };
}
