// A decorative layer only. Counts and scan controls remain owned by the inspection.
const salt = text => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261);
function random(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function tornMark(ctx, x, y, radius, rnd) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rnd() * Math.PI * 2);
  ctx.scale(1, .82 + rnd() * .34);
  const n = 16, r = Array.from({length:n}, () => radius * (.71 + rnd() * .28));
  const path = (scale, offset = 0) => {
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const a = i * Math.PI * 2 / n, d = r[i] * scale;
      ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * d, Math.sin(a) * d + offset);
    }
    ctx.closePath();
  };
  const shade = ctx.createRadialGradient(0,0,radius*.55,0,0,radius*1.25);
  shade.addColorStop(0,'rgba(20,17,15,.45)');shade.addColorStop(1,'rgba(20,17,15,0)');
  ctx.fillStyle = shade;ctx.fillRect(-radius*1.3,-radius*1.3,radius*2.6,radius*2.6);
  path(1.14, .8);ctx.fillStyle='rgba(226,219,209,.86)';ctx.fill();
  path(1);ctx.fillStyle='#302c29';ctx.fill();
  path(.82,-.4);ctx.fillStyle='#0c0b0b';ctx.fill();
  ctx.strokeStyle='rgba(246,239,222,.63)';ctx.lineWidth=.7;
  for (let i=0;i<3;i++) {
    const a=rnd()*Math.PI*2, d=radius*(.55+rnd()*.1);
    ctx.beginPath();ctx.moveTo(Math.cos(a)*d,Math.sin(a)*d);
    ctx.lineTo(Math.cos(a+.11)*radius*1.02,Math.sin(a+.11)*radius*1.02);ctx.stroke();
  }
  ctx.restore();
}

function flameFrame(ctx, w, h, t, count) {
  ctx.clearRect(0,0,w,h);
  ctx.globalCompositeOperation='source-over';
  const baseline=h-4, heat=Math.min(1,.53+Math.log2(count+1)*.11);
  const bed=ctx.createLinearGradient(0,baseline-11,0,baseline+3);
  bed.addColorStop(0,'rgba(236,54,2,0)');bed.addColorStop(.68,'rgba(244,69,10,.3)');bed.addColorStop(1,'rgba(255,145,30,0)');
  ctx.fillStyle=bed;ctx.fillRect(3,baseline-11,w-6,14);
  const rnd=random(51803), pieces=Math.max(17,Math.ceil(w/10));
  ctx.filter='blur(.65px)';
  for(let i=0;i<pieces;i++){
    const x=(i+.12+rnd()*.82)*w/pieces, width=3+rnd()*9, phase=(t*(.65+rnd()*.66)+rnd()*7)%1;
    const opacity=Math.sin(phase*Math.PI)**.7, envelope=Math.min(1,(x+2)/13,(w-x+2)/13);
    const height=(4+rnd()**1.35*44)*heat*opacity*envelope, lean=(rnd()-.5)*23;
    const bend=Math.sin(t*6+i*.8)*3+lean*phase, mid=bend*.35+Math.sin(i*.71-t*4.5)*7, y=baseline-height;
    const ink=ctx.createLinearGradient(x,y,x,baseline+1);
    ink.addColorStop(0,'rgba(189,31,1,0)');
    ink.addColorStop(.23,`rgba(239,59,4,${opacity*.66})`);
    ink.addColorStop(.67,`rgba(255,125,17,${opacity*.87})`);
    ink.addColorStop(1,`rgba(255,203,73,${opacity*.95})`);
    ctx.fillStyle=ink;
    ctx.beginPath();ctx.moveTo(x-width,baseline);
    ctx.bezierCurveTo(x-width*.54,baseline-4,x+mid-width*.6,baseline-height*.33,x+mid-width*.33,baseline-height*.52);
    ctx.bezierCurveTo(x+mid+width*.2,baseline-height*.70,x+bend+5,y+7,x+bend,y);
    ctx.bezierCurveTo(x+bend+width*.6,y+2,x+bend+width*.76,y+7,x+mid+width*.45,baseline-height*.49);
    ctx.bezierCurveTo(x+mid-width*.06,baseline-height*.21,x+width*.95,baseline-3,x+width,baseline);
    ctx.closePath();ctx.fill();
    if(i%3===0&&phase>.43){
      ctx.fillStyle=`rgba(246,109,21,${(1-phase)*.8})`;
      ctx.beginPath();ctx.ellipse(x+bend+phase*4,y-3-phase*12,.65,1.5,bend*.055,0,Math.PI*2);ctx.fill();
    }
  }
  ctx.filter='none';
}

export function createOverscanEffects(doc, root) {
  const win=doc.defaultView, field=root.querySelector('#cartonScan');
  const marks=doc.querySelector('#outboundMarks'), fire=doc.querySelector('#outboundFire');
  const markContext=marks.getContext('2d'), fireContext=fire.getContext('2d');
  const reduce=win.matchMedia('(prefers-reduced-motion: reduce)'), forced=win.matchMedia('(forced-colors: active)');
  let scope='', count=0, pending=0, pulse=0, fireSize=[0,0];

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
    const visible=count>0&&!forced.matches;
    marks.hidden=fire.hidden=!visible;
    if(!visible)return;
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
      const style=random(salt(scope+':'+i)), radius=3.5+style()**1.8*11;
      for(let tryNo=0;tryNo<42;tryNo++){
        const x=18+randomPosition()*Math.max(0,w-36), y=sticky+18+randomPosition()*Math.max(0,h-sticky-36);
        if(boxes.some(b=>intersects(x,y,radius+4,b))||circles.some(p=>Math.hypot(x-p.x,y-p.y)<radius+p.radius+3))continue;
        circles.push({x,y,radius});tornMark(markContext,x,y,radius,style);break;
      }
    }
    marks.dataset.visibleMarks=String(circles.length);
    const b=field.getBoundingClientRect(), fh=48, fw=Math.max(0,Math.round(b.width));
    fireSize=[fw,fh];
    fire.hidden=!fw||b.bottom<0||b.bottom-fh>h;
    fire.style.cssText=`left:${b.left}px;top:${b.bottom-fh+5}px;width:${fw}px;height:${fh}px`;
    if(fire.width!==Math.round(fw*dpr)||fire.height!==Math.round(fh*dpr)){fire.width=Math.round(fw*dpr);fire.height=Math.round(fh*dpr);}
    fireContext.setTransform(dpr,0,0,dpr,0,0);
    if(!fire.hidden)flameFrame(fireContext,fw,fh,2,count);
    if(!pulse&&!reduce.matches&&!fire.hidden&&!doc.hidden)pulse=win.requestAnimationFrame(animate);
  }
  function animate(now){
    pulse=0;
    if(!count||reduce.matches||fire.hidden||doc.hidden)return;
    flameFrame(fireContext,...fireSize,now/1000,count);
    pulse=win.requestAnimationFrame(animate);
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
      if(pulse)win.cancelAnimationFrame(pulse);
      pending=pulse=0;marks.hidden=fire.hidden=true;delete marks.dataset.visibleMarks;
      return;
    }
    doc.body.dataset.overscanLevel=String(next>=8?3:next>=3?2:1);
    schedule();
  };
}
