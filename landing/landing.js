const track = document.querySelector('[data-records]');
const stage = track.querySelector('.record-stage');
const markerList = track.querySelector('.record-markers');
const cards = [...track.querySelectorAll('.record')];
const markers = cards.map(() => document.createElement('i'));
markerList.append(...markers);
const controls = track.querySelector('.record-controls');
const previous = controls.querySelector('[data-step="-1"]');
const next = controls.querySelector('[data-step="1"]');
const counter = controls.querySelector('output');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
// One closed room, viewed from inside. Pixels stay attached to its six square faces.
function createPortraitCube(canvas, images) {
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false });
  if (!gl) return;
  const columns = 4;
  const rows = Math.ceil(images.length / columns);
  const unit = Math.min(320, Math.floor(gl.getParameter(gl.MAX_TEXTURE_SIZE) / Math.max(columns, rows)));
  const compile = (kind, source) => {
    const shader = gl.createShader(kind);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    return shader;
  };
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, `
    attribute vec2 point; varying vec2 frame;
    void main() { frame = point; gl_Position = vec4(point, 0.0, 1.0); }
  `));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, `
    precision highp float;
    varying vec2 frame;
    uniform mat3 view;
    uniform vec3 faceRight[6], faceUp[6];
    uniform float imageIndex[6];
    uniform sampler2D atlas;
    void main() {
      vec3 eye = view * vec3(0.0, 0.0, -0.39);
      vec3 ray = view * vec3(frame * 0.94, 1.0);
      vec3 direction = step(0.0, ray) * 2.0 - 1.0;
      vec3 distances = (vec3(0.5) - eye * direction) / max(abs(ray), vec3(0.000001));
      float depth = min(distances.x, min(distances.y, distances.z));
      vec3 hit = eye + ray * depth;
      int side;
      if (depth == distances.x) side = ray.x > 0.0 ? 1 : 4;
      else if (depth == distances.y) side = ray.y > 0.0 ? 2 : 5;
      else side = ray.z > 0.0 ? 0 : 3;
      for (int i = 0; i < 6; ++i) {
        if (i == side) {
          vec2 uv = vec2(dot(hit,faceRight[i]),-dot(hit,faceUp[i])) + 0.5;
          float index = imageIndex[i];
          vec2 texel = (vec2(mod(index, ${columns}.0), floor(index/${columns}.0))*${unit}.0 + clamp(uv,0.0,1.0)*${unit-2}.0 + 1.0) / vec2(${unit*columns}.0,${unit*rows}.0);
          vec3 photo = texture2D(atlas, texel).rgb;
          float edge = min(min(uv.x,1.0-uv.x), min(uv.y,1.0-uv.y));
          float lit = mix(0.47, 1.0, pow((side == 1 || side == 4 ? abs(normalize(ray).x) : side == 2 || side == 5 ? abs(normalize(ray).y) : abs(normalize(ray).z)), 0.85));
          gl_FragColor = vec4(photo * lit * mix(0.25,1.0,smoothstep(0.0,0.014,edge)), 1.0);
        }
      }
    }
  `));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
  const point = gl.getAttribLocation(program,'point');
  gl.enableVertexAttribArray(point);
  gl.vertexAttribPointer(point,2,gl.FLOAT,false,0,0);
  const sheet = document.createElement('canvas');
  sheet.width = unit * columns;
  sheet.height = unit * rows;
  const pixels = sheet.getContext('2d');
  images.forEach((img, i) => {
    const size = Math.min(img.naturalWidth, img.naturalHeight);
    const top = (img.naturalHeight-size) * .18;
    pixels.drawImage(img, (img.naturalWidth-size)/2, top, size, size, unit*(i%columns), unit*Math.floor(i/columns), unit, unit);
  });
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
  for (const [setting,value] of [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]]) {
    gl.texParameteri(gl.TEXTURE_2D,setting,value);
  }
  const loc = name => gl.getUniformLocation(program,name);
  const view = loc('view');
  const right = loc('faceRight[0]');
  const up = loc('faceUp[0]');
  const index = loc('imageIndex[0]');
  const sides = [[0,0,1],[1,0,0],[0,1,0],[0,0,-1],[-1,0,0],[0,-1,0]];
  const cross = ([a,b,c],[x,y,z]) => [b*z-c*y,c*x-a*z,a*y-b*x];
  const turn = (point, axis, angle) => {
    const c = Math.cos(angle), s = Math.sin(angle);
    const tangent = cross(axis,point);
    const dot = axis.reduce((sum,n,i) => sum+n*point[i],0);
    return point.map((n,i) => n*c + tangent[i]*s + axis[i]*dot*(1-c));
  };
  const poses = [[[1,0,0],[0,1,0],sides[0]]];
  const axes = [];
  for (let i=1;i<images.length;i++) {
    const previous = poses[i-1];
    const axis = cross(sides[(i-1)%6],sides[i%6]);
    axes.push(axis);
    poses.push(previous.map(p => turn(p,axis,Math.PI/2).map(Math.round)));
  }
  const faceImages = step => sides.map((_, side) => {
    let image = side;
    while (image + sides.length < images.length && step >= image + sides.length / 2) image += sides.length;
    return image;
  });
  let target = 0, position = 0, frameId = 0, lastTime = 0;
  function draw(t) {
    const stageIndex = Math.min(Math.floor(t),poses.length-1);
    const fraction = t-stageIndex;
    const pose = fraction ? poses[stageIndex].map(p => turn(p,axes[stageIndex],fraction*Math.PI/2)) : poses[stageIndex];
    // A photo changes only on the wall directly behind the camera at a quarter-turn stop.
    const faceSet = faceImages(stageIndex);
    const size = Math.min(1000,Math.round(canvas.clientWidth*Math.min(2,devicePixelRatio)));
    if (!size) return;
    if (canvas.width !== size || canvas.height !== size) { canvas.width=size; canvas.height=size; }
    gl.viewport(0,0,size,size);
    gl.uniformMatrix3fv(view,false,pose.flat());
    gl.uniform3fv(right,faceSet.flatMap(i => poses[i][0]));
    gl.uniform3fv(up,faceSet.flatMap(i => poses[i][1]));
    gl.uniform1fv(index,faceSet);
    gl.drawArrays(gl.TRIANGLES,0,3);
  }
  function tick(now) {
    frameId = 0;
    const elapsed = Math.min(34, now - lastTime);
    lastTime = now;
    const difference = target-position;
    position = Math.abs(difference)<.004 ? target : position + difference*(1-Math.exp(-elapsed/96));
    draw(position);
    if (position !== target) frameId = requestAnimationFrame(tick);
  }
  new ResizeObserver(() => draw(position)).observe(canvas);
  return (next, immediate) => {
    target = next;
    if (immediate) {
      cancelAnimationFrame(frameId); frameId = 0;
      position = target; draw(position);
    } else if (!frameId && position !== target) {
      lastTime = performance.now(); frameId = requestAnimationFrame(tick);
    }
  };
}

let renderCube;
const cubeCanvas = track.querySelector('.cube-viewport');
const images = cards.map(card => card.querySelector('.portrait img'));
if (cubeCanvas && images.length >= 6) {
  Promise.all(images.map(img => img.decode())).then(() => {
    renderCube = createPortraitCube(cubeCanvas, images);
    if (!renderCube) return;
    track.dataset.cube = '';
    renderCube(Math.max(0, active), true);
  }).catch(() => { /* The static portraits remain available without WebGL. */ });
  cubeCanvas.addEventListener('webglcontextlost', () => {
    renderCube = undefined;
    delete track.dataset.cube;
  });
}
let active = -1;
let pending = false, settled = true, touchActive = false, idleTimer;

function select(index) {
  if (index === active) return;
  active = index;
  cards.forEach((card, i) => {
    card.dataset.slot = i === index ? 'current' : 'away';
    card.toggleAttribute('inert', i !== index);
    if (i !== index) card.setAttribute('aria-hidden', 'true');
    else card.removeAttribute('aria-hidden');
  });
  previous.disabled = index === 0;
  next.disabled = index === cards.length - 1;
  counter.value = String(index + 1).padStart(2, '0') + ' / ' + cards.length;
}
function readScroll() {
  pending = false;
  const { top } = track.getBoundingClientRect();
  const step = markers[0].offsetHeight || 1;
  const progress = Math.max(0, Math.min(cards.length - 1, -top / step));
  select(Math.round(progress));
  const stop = Math.floor(progress);
  const turn = Math.max(0, Math.min(1, (progress-stop-.18)/.64));
  renderCube?.(settled || motion.matches ? active : stop+turn, motion.matches);
}
function requestRead() {
  if (!pending) {
    pending = true;
    requestAnimationFrame(readScroll);
  }
}
// Settle the artwork, not the scroll position: momentum and leaving the stage stay native.
function settle() {
  if (touchActive) return;
  clearTimeout(idleTimer);
  settled = true;
  requestRead();
}
function onScroll() {
  settled = false;
  clearTimeout(idleTimer);
  if (!touchActive) idleTimer = setTimeout(settle, 160);
  requestRead();
}
function finishTouch(event) {
  if (!touchActive || event.touches.length) return;
  touchActive = false;
  clearTimeout(idleTimer);
  idleTimer = setTimeout(settle, 160);
}
function move(delta) {
  const index = Math.max(0, Math.min(cards.length - 1, active + delta));
  markers[index].scrollIntoView({ block: 'start', behavior: motion.matches ? 'instant' : 'smooth' });
}
if (cards.length > 1) {
  markerList.hidden = false;
  controls.hidden = false;
  track.dataset.ready = '';
  previous.addEventListener('click', () => move(-1));
  next.addEventListener('click', () => move(1));
  stage.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const delta = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key];
    if (!delta || active + delta < 0 || active + delta >= cards.length) return;
    event.preventDefault();
    move(delta);
  });
  stage.addEventListener('touchstart', () => { touchActive = true; clearTimeout(idleTimer); }, { passive: true });
  addEventListener('touchend', finishTouch, { passive: true });
  addEventListener('touchcancel', finishTouch, { passive: true });
  document.addEventListener('scrollend', settle);
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', requestRead);
  motion.addEventListener('change', requestRead);
  readScroll();
}
