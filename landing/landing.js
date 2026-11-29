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
const SCROLL_IDLE_MS = 88;
const LANDING_MS = 120;
const FACE_SWITCH = .59;
const REST_DRIFT = .075;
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
  const faces = poses.map((_, step) => {
    const set = faceImages(step);
    return {
      indices: new Float32Array(set),
      right: new Float32Array(set.flatMap(i => poses[i][0])),
      up: new Float32Array(set.flatMap(i => poses[i][1])),
    };
  });
  let position = 0, target = 0, frameId = 0, lastDrawn = -1, lastStage = -1;
  function draw(t) {
    if (t === lastDrawn) return;
    const stageIndex = Math.min(Math.floor(t), poses.length - 1);
    const fraction = t - stageIndex;
    const pose = fraction ? poses[stageIndex].map(p => turn(p, axes[stageIndex], fraction * Math.PI / 2)) : poses[stageIndex];
    if (stageIndex !== lastStage) {
      // The atlas assignment changes only at a quarter-turn stop.
      const face = faces[stageIndex];
      gl.uniform3fv(right, face.right);
      gl.uniform3fv(up, face.up);
      gl.uniform1fv(index, face.indices);
      lastStage = stageIndex;
    }
    gl.uniformMatrix3fv(view, false, pose.flat());
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    lastDrawn = t;
  }
  function resize() {
    const size = Math.min(1000, Math.round(canvas.clientWidth * Math.min(2, devicePixelRatio)));
    if (!size) return;
    if (canvas.width !== size || canvas.height !== size) {
      canvas.width = size;
      canvas.height = size;
    }
    gl.viewport(0, 0, size, size);
    lastDrawn = -1;
    draw(position);
  }
  new ResizeObserver(resize).observe(canvas);
  resize();
  return (next, animateSettle) => {
    if (animateSettle && next === target && frameId) return;
    cancelAnimationFrame(frameId);
    frameId = 0;
    target = next;
    if (!animateSettle || Math.abs(position - target) < .004) {
      position = target;
      draw(position);
      return;
    }
    const from = position;
    const start = performance.now();
    function tick(now) {
      const elapsed = Math.max(0, Math.min(1, (now - start) / LANDING_MS));
      position = elapsed === 1 ? next : next + (from - next) * (1 - elapsed) ** 3;
      draw(position);
      frameId = elapsed < 1 ? requestAnimationFrame(tick) : 0;
    }
    frameId = requestAnimationFrame(tick);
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
    readScroll();
  }).catch(() => { /* The static portraits remain available without WebGL. */ });
  cubeCanvas.addEventListener('webglcontextlost', () => {
    renderCube = undefined;
    delete track.dataset.cube;
  });
}
let active = -1;
let pending = false, settled = true, idleTimer;
let restProgress = null;
let navigationIndex = null, navigationFrame = 0;

function markCard(index, current) {
  const card = cards[index];
  card.dataset.slot = current ? 'current' : 'away';
  card.toggleAttribute('inert', !current);
  if (current) card.removeAttribute('aria-hidden');
  else card.setAttribute('aria-hidden', 'true');
}
function select(index) {
  if (index === active) return;
  if (active === -1) cards.forEach((_, i) => markCard(i, i === index));
  else {
    markCard(active, false);
    markCard(index, true);
  }
  active = index;
  previous.disabled = index === 0;
  next.disabled = index === cards.length - 1;
  counter.value = String(index + 1).padStart(2, '0') + ' / ' + cards.length;
}
function readScroll() {
  pending = false;
  const { top } = track.getBoundingClientRect();
  const step = markers[0].offsetHeight || 1;
  const progress = Math.max(0, Math.min(cards.length - 1, -top / step));
  const navigating = navigationIndex !== null;
  if (navigating && Math.abs(progress - navigationIndex) < .01) {
    navigationIndex = null;
    settled = true;
  }
  // Small reversals around halfway must not alternate the selected face.
  const oldFace = active;
  const offset = progress - oldFace;
  const index = oldFace < 0 || navigating ? Math.round(progress)
    : offset > FACE_SWITCH ? Math.floor(progress + 1 - FACE_SWITCH)
    : offset < -FACE_SWITCH ? Math.ceil(progress - 1 + FACE_SWITCH)
    : oldFace;
  select(index);
  const nearRest = !navigating && restProgress !== null && index === oldFace
    && (Math.abs(progress - restProgress) < REST_DRIFT
      || Math.abs(offset) >= 1 - FACE_SWITCH && Math.abs(offset) <= FACE_SWITCH);
  if (!nearRest) restProgress = null;
  if (settled) restProgress ??= progress;
  const stop = Math.floor(progress);
  const turn = Math.max(0, Math.min(1, (progress-stop-.18)/.64));
  const resting = settled || nearRest || motion.matches;
  renderCube?.(resting ? active : stop + turn, resting && !motion.matches);
}
function requestRead() {
  if (!pending) {
    pending = true;
    requestAnimationFrame(readScroll);
  }
}
// Settle the artwork, not the scroll position: momentum and leaving the stage stay native.
function settle() {
  if (settled || navigationFrame) return;
  clearTimeout(idleTimer);
  settled = true;
  navigationIndex = null;
  requestRead();
}
function onScroll() {
  settled = false;
  clearTimeout(idleTimer);
  idleTimer = setTimeout(settle, SCROLL_IDLE_MS);
  requestRead();
}
function move(delta) {
  navigationIndex = Math.max(0, Math.min(cards.length - 1, (navigationIndex ?? active) + delta));
  if (navigationFrame) return;
  navigationFrame = requestAnimationFrame(() => {
    navigationFrame = 0;
    if (navigationIndex === null) return;
    // Move the document once; only the cube animates keyboard/button navigation.
    const top = scrollY + markers[navigationIndex].getBoundingClientRect().top;
    scrollTo({ top, behavior: 'instant' });
    requestRead();
  });
}
if (cards.length > 1) {
  markerList.hidden = false;
  controls.hidden = false;
  track.dataset.ready = '';
  previous.addEventListener('click', () => move(-1));
  next.addEventListener('click', () => move(1));
  addEventListener('keydown', (event) => {
    const delta = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key];
    if (!delta || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = event.target;
    if (target instanceof Element && target.closest('input, textarea, select, a, button, [contenteditable]') && !controls.contains(target)) return;
    const { top, bottom, height } = stage.getBoundingClientRect();
    if (top > 1 || bottom < Math.min(height, innerHeight) * .75) return;
    const destination = (navigationIndex ?? active) + delta;
    if (destination < 0 || destination >= cards.length) return;
    event.preventDefault();
    move(delta);
  });
  stage.addEventListener('touchstart', () => { navigationIndex = null; }, { passive: true });
  addEventListener('wheel', () => { navigationIndex = null; }, { passive: true });
  document.addEventListener('scrollend', settle);
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', requestRead);
  motion.addEventListener('change', requestRead);
  readScroll();
}
