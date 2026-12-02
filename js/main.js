import * as THREE from 'three';
import { FLOORS, FH, SLAB, W, D, ACTIVE, floorY, unitFor } from './config.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { makeMaterials } from './materials.js';
import { buildSurroundings, buildTower, addShrubs } from './tower.js';
import { buildInterior } from './interior.js';
import { startModelDownloads } from './models.js';
import { THEMES, createThemes } from './themes.js';

/* ------------------------------------------------------------------ *
 *  AURORA · Find your floor
 *  Real-time 3D version of the "pick a floor → fly in → rooms → back"
 *  flow. Everything (tower, rooms, camera moves) is procedural.
 * ------------------------------------------------------------------ */

const $ = id => document.getElementById(id);

// ---- renderer / scene ----
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.AgXToneMapping;      // more photographic highlight roll-off than ACES
RectAreaLightUniformsLib.init();
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x9fb2c4, 0.003);
const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 900);

const hemi = new THREE.HemisphereLight(0xcfe0f2, 0x3a3128, 0.5);
const SUN_TARGET = new THREE.Vector3(0, 37, 0);
const sun = new THREE.DirectionalLight(0xffd7a6, 3.0);
sun.position.set(108, 97, 84); sun.target.position.copy(SUN_TARGET);
sun.castShadow = true;
// options work as ?q=low / ?sharp or as #low / #sharp (artifact links only pass a plain #name)
const LOW = /[?&]q=low/.test(location.search) || location.hash === '#low';   // no AO / bloom, smaller shadows
sun.shadow.mapSize.set(LOW ? 2048 : 4096, LOW ? 2048 : 4096);
Object.assign(sun.shadow.camera, { left: -85, right: 85, top: 85, bottom: -85, near: 10, far: 330 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
const rim = new THREE.DirectionalLight(0x8fb4ff, 0.45);
rim.position.set(-80, 30, -60);
scene.add(hemi, sun, sun.target, rim);

// ---- build the world ----
const P = { sky: 0, models: 0, shrubs: 0 };           // loading progress, 0..1 each
const M = makeMaterials(null);
const cityMats = buildSurroundings(scene, M);
const { glow: floorGlow, beacon, glazing, litByFloor, clearPane } = buildTower(scene, M);
const { group: interior, lights: interiorLights, windowLights, ready: modelsReady } = buildInterior(M, f => { P.models = f; });
// the apartment and its lights stay in the scene the whole time (moved to whichever floor you pick):
// showing/hiding them would change the light count and force every shader in the scene to recompile.
interior.position.y = floorY(ACTIVE); scene.add(interior);
const shrubsReady = addShrubs(scene).catch(e => console.warn('shrubs', e)).then(() => { P.shrubs = 1; });
let modelsDone = false;
const roomsReady = modelsReady.then(() => { P.models = 1; return warmUp(); }).then(() => { modelsDone = true; });

// compile the apartment's shaders and upload its textures to the GPU ahead of time,
// a few at a time, so pressing "Enter" doesn't freeze while the browser does it all at once
async function warmUp() {
  try { if (renderer.compileAsync) await renderer.compileAsync(scene, camera); } catch (e) { console.warn('compileAsync', e); }
  const texs = new Set();
  interior.traverse(o => {
    if (!o.isMesh) return;
    (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => {
      for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap', 'emissiveMap']) if (m[k]) texs.add(m[k]);
    });
  });
  const list = [...texs];
  for (let i = 0; i < list.length; i += 4) {
    list.slice(i, i + 4).forEach(t => renderer.initTexture(t));
    await new Promise(r => setTimeout(r, 16));
  }
}

const themes = createThemes({ renderer, scene, hemi, sun, rim, cityMats, interiorLights, windowLights, target: SUN_TARGET,
  glowMat: M.warmGlow, bindLit: [M.lit1, M.lit2, M.lit3], onProgress: f => { P.sky = f; } });
const skyReady = themes.ready.catch(e => console.warn('sky', e));
let switching = false;
$('theme').addEventListener('click', async () => {
  if (switching) return; switching = true;
  const btn = $('theme'), label = btn.textContent; btn.textContent = '… loading sky';
  try { const k = await themes.next(); btn.textContent = THEMES[k].label; } catch (e) { btn.textContent = label; }
  switching = false;
});
// first screen needs only the current sky: then fetch furniture + shrubs, then the other skies
skyReady.then(() => { startModelDownloads(); modelsReady.then(() => themes.prefetch()); });

// ---- post-processing: ambient occlusion → bloom → tone mapping ----
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
let gtao = null, bloom = null;
if (!LOW) {
  gtao = new GTAOPass(scene, camera, innerWidth, innerHeight);
  gtao.updateGtaoMaterial({ radius: .55, distanceExponent: 1.4, thickness: 1.2, scale: 1.15, samples: 16, distanceFallOff: 1, screenSpaceRadius: false });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
  // glass, rails and glow volumes are transparent: keep them out of the AO depth/normal pass
  const hideGlass = gtao.overrideVisibility.bind(gtao);
  gtao.overrideVisibility = function () { hideGlass(); scene.traverse(o => { if (o.isMesh && o.material && o.material.transparent) o.visible = false; }); };
  composer.addPass(gtao);
  bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), .18, .5, 2.4);
  composer.addPass(bloom);
}
composer.addPass(new OutputPass());

// photographic finish: gentle contrast curve, a touch of saturation, lens vignette and fine film grain
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVig: { value: .32 }, uGrain: { value: .022 }, uContrast: { value: 1.13 }, uSat: { value: 1.1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime, uVig, uGrain, uContrast, uSat; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      c = (c - .5) * uContrast + .5;
      float l = dot(c, vec3(.2126, .7152, .0722)); c = mix(vec3(l), c, uSat);
      float v = smoothstep(.95, .3, length((vUv - .5) * vec2(1.15, 1.0)));
      c *= mix(1. - uVig, 1., v);
      c += (hash(vUv * vec2(1931., 1087.) + fract(uTime)) - .5) * uGrain;
      gl_FragColor = vec4(clamp(c, 0., 1.), 1.);
    }`,
});
composer.addPass(grade);

// ---- layout: desktop vs portrait/phone ----
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const TOWER_P = V(44, 44, 152), TOWER_T = V(20, 40, 0);
let fovK = 1;
function layout() {
  const portrait = innerWidth / innerHeight < .9 || innerWidth < 760;
  if (portrait) { TOWER_P.set(30, 46, 215); TOWER_T.set(0, 20, 0); fovK = 1.4; }
  else          { TOWER_P.set(44, 44, 152); TOWER_T.set(20, 40, 0); fovK = 1; }
}

// ---- camera poses ----
let POSES = [];
const PATH = {                      // pose indices, in the order the camera passes through them
  fly: [0, 1, 2], enter: [2, 3], bath: [3, 4, 5], bed: [3, 6, 7],
  backFrom: { esterno: [2, 1, 0], interno: [3, 2, 1, 0], bagno: [5, 4, 3, 2, 1, 0], letto: [7, 6, 3, 2, 1, 0] },
  livingFrom: { bagno: [5, 4, 3], letto: [7, 6, 3] },
};
function buildPoses(n) {
  const y0 = floorY(n), eye = y0 + SLAB + 1.6, f = v => Math.min(100, v * fovK);
  POSES = [
    { p: TOWER_P.clone(), t: TOWER_T.clone(), fov: 36 },                         // 0 tower
    { p: V(30, y0 + 15, 52), t: V(0, y0 + 2, 4), fov: f(42) },                   // 1 approach
    { p: V(2.5, eye, D / 2 + 3.4), t: V(0, eye - .2, -4), fov: f(58) },          // 2 balcony
    { p: V(-1.2, eye, 6.4), t: fovK > 1 ? V(4.5, eye - .35, -1.8) : V(1.8, eye - .35, -3.5), fov: f(66) },   // 3 living room (portrait: aim between both doors)
    { p: V(2.2, eye, -4.0), t: V(7.5, eye - .3, -5.2), fov: f(72) },             // 4 bathroom door
    { p: V(4.6, eye, -3.4), t: V(6.4, eye - .45, -8), fov: f(74) },              // 5 bathroom
    { p: V(1.6, eye, 3.0), t: V(7.5, eye - .45, 2.2), fov: f(72) },              // 6 bedroom door
    { p: V(4.2, eye, 5.4), t: V(5.8, eye - .55, -0.8), fov: f(76) },             // 7 bedroom
  ];
  return { y0, eye };
}

const look = TOWER_T.clone();
function applyCamera(p, t, fov) {
  camera.position.copy(p); look.copy(t); camera.lookAt(look);
  if (Math.abs(camera.fov - fov) > .01) { camera.fov = fov; camera.updateProjectionMatrix(); }
}

// move the camera through a list of poses as one smooth curve
function travel(path, dur, ease = 'power2.inOut') {
  const pts = path.map(i => POSES[i]);
  pts[0] = { p: camera.position.clone(), t: look.clone(), fov: camera.fov };    // start exactly where we are
  const cp = new THREE.CatmullRomCurve3(pts.map(q => q.p), false, 'centripetal');
  const ct = new THREE.CatmullRomCurve3(pts.map(q => q.t), false, 'centripetal');
  const fovs = pts.map(q => q.fov);
  const o = { u: 0 };
  return new Promise(resolve => {
    gsap.to(o, {
      u: 1, duration: dur, ease,
      onUpdate: () => {
        const k = o.u * (fovs.length - 1), i = Math.min(Math.floor(k), fovs.length - 2), f = k - i;
        applyCamera(cp.getPoint(o.u), ct.getPoint(o.u), fovs[i] + (fovs[i + 1] - fovs[i]) * f);
      },
      onComplete: resolve,
    });
  });
}

// ---- floor picking (mouse hover, arrow keys, or touch/drag) ----
const ray = new THREE.Raycaster(), ptr = new THREE.Vector2(9, 9);
let current = ACTIVE, hovered = null, state = 'loading', busy = false, touchMode = false;
let activeFloor = ACTIVE;

function pick(n) {
  if (n === current) return;
  current = n;
  const num = $('num');
  gsap.fromTo(num, { yPercent: 30, opacity: 0 }, { yPercent: 0, opacity: 1, duration: .35, ease: 'power2.out' });
  num.textContent = n;
  const u = unitFor(n);
  $('unit').textContent = u.unit; $('meta').textContent = u.meta;
  $('enter').disabled = false; $('enter').textContent = `Enter level ${n}`;
}
function fillPanel(n) {
  const u = unitFor(n);
  $('num').textContent = n; $('unit').textContent = u.unit; $('meta').textContent = u.meta;
  $('enter').textContent = `Enter level ${n}`;
}
fillPanel(ACTIVE);

function setPtr(e) { ptr.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); }
function updateHover() {
  ray.setFromCamera(ptr, camera);
  const hit = ray.intersectObjects(floorGlow, false)[0];
  hovered = hit ? hit.object.userData.n : null;
  if (hovered) pick(hovered);
}
canvas.addEventListener('pointerdown', e => { touchMode = e.pointerType === 'touch'; setPtr(e); if (state === 'tower') updateHover(); });
canvas.addEventListener('pointermove', e => { setPtr(e); });
canvas.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') ptr.set(9, 9); });
canvas.addEventListener('click', () => { if (state === 'tower' && hovered && !touchMode) { pick(hovered); fly(); } });
addEventListener('keydown', e => {
  if (state !== 'tower') return;
  if (e.key === 'ArrowUp')   { pick(Math.min(FLOORS, current + 1)); hovered = current; e.preventDefault(); }
  if (e.key === 'ArrowDown') { pick(Math.max(1, current - 1)); hovered = current; e.preventDefault(); }
  if (e.key === 'Enter') fly();
});

// ---- HUD helpers ----
function captions(id) {
  document.querySelectorAll('.caption, .spot').forEach(c => c.classList.remove('on'));
  if (id) $(id).classList.add('on');
}
const proj = v => { const p = v.clone().project(camera); return { x: (p.x * .5 + .5) * innerWidth, y: (-p.y * .5 + .5) * innerHeight, z: p.z }; };
let spotAnchor = {};      // spot id → world position, set when a floor is entered
function placeSpots() {
  for (const [id, w] of Object.entries(spotAnchor)) {
    const el = $(id); if (!el.classList.contains('on')) continue;
    const s = proj(w); el.style.left = s.x + 'px'; el.style.top = s.y + 'px';
  }
}
const toLiving = on => $('to-living').classList.toggle('on', on);

// the visited floor gets plain clear glass (no blinds in the way of the camera)
let clearedFloor = null;
function clearGlass(n) {
  if (clearedFloor) {
    const g = glazing[clearedFloor - 1]; g.material = g.userData.paneMat;
    if (clearedFloor !== ACTIVE) litByFloor[clearedFloor].forEach(p => { p.visible = true; });
    clearedFloor = null;
  }
  if (n) {
    const g = glazing[n - 1]; g.userData.paneMat = g.material; g.material = clearPane;
    litByFloor[n].forEach(p => { p.visible = false; });           // the glowing "someone's home" panels would sit inside the room
    clearedFloor = n;
  }
}

// ---- the flow ----
async function fly() {
  if (busy || state !== 'tower') return;
  busy = true; hovered = null;
  activeFloor = current;
  if (!modelsDone) {                              // rooms still downloading: wait here, with feedback
    const btn = $('enter'), label = btn.textContent; btn.textContent = 'Loading rooms…'; btn.disabled = true;
    await roomsReady; btn.textContent = label; btn.disabled = false;
  }
  const { y0, eye } = buildPoses(activeFloor);
  interior.position.y = y0;
  clearGlass(activeFloor);
  spotAnchor = { 'spot-in': V(0, eye - .3, 4.2), 'spot-bagno': V(2.9, eye - .3, -4.0), 'spot-letto': V(2.9, eye - .3, 3.0) };
  gsap.to('#panel', { opacity: 0, duration: .4, onComplete: () => { $('panel').style.pointerEvents = 'none'; } });
  $('ftag').classList.remove('on');
  floorGlow.forEach(g => g.material.opacity = 0);
  $('back').classList.add('on');
  document.querySelectorAll('.lvl').forEach(el => el.textContent = `Level ${activeFloor}`);
  state = 'flying';
  await travel(PATH.fly, 3.8);
  state = 'esterno'; busy = false; captions('cap-esterno'); $('spot-in').classList.add('on');
}
$('enter').addEventListener('click', () => fly());

$('spot-in').addEventListener('click', async () => {
  if (busy || state !== 'esterno') return;
  busy = true; captions(); state = 'moving';
  await travel(PATH.enter, 2.6);
  state = 'interno'; busy = false; captions('cap-interno');
  $('spot-bagno').classList.add('on'); $('spot-letto').classList.add('on');
});
$('spot-bagno').addEventListener('click', async () => {
  if (busy || state !== 'interno') return;
  busy = true; captions(); state = 'moving';
  await travel(PATH.bath, 2.8);
  state = 'bagno'; busy = false; captions('cap-bagno'); toLiving(true);
});
$('spot-letto').addEventListener('click', async () => {
  if (busy || state !== 'interno') return;
  busy = true; captions(); state = 'moving';
  await travel(PATH.bed, 2.8);
  state = 'letto'; busy = false; captions('cap-letto'); toLiving(true);
});
$('to-living').addEventListener('click', async () => {
  if (busy || !['bagno', 'letto'].includes(state)) return;
  const path = PATH.livingFrom[state];
  busy = true; captions(); toLiving(false); state = 'moving';
  await travel(path, 2.4);
  state = 'interno'; busy = false; captions('cap-interno');
  $('spot-bagno').classList.add('on'); $('spot-letto').classList.add('on');
});

$('back').addEventListener('click', async () => {
  if (busy || !['esterno', 'interno', 'bagno', 'letto'].includes(state)) return;
  const path = PATH.backFrom[state];
  busy = true; captions(); toLiving(false); state = 'moving';
  gsap.to('#brand', { opacity: 0, duration: .6 });
  const dur = 2.4 + (path.length - 1) * .9;
  gsap.delayedCall(dur * .45, () => finale(dur * .55));
  await travel(path, dur, 'sine.inOut');
  clearGlass(null);
  state = 'end'; busy = false;
  $('back').classList.remove('on'); $('restart').classList.add('on');
});

function finale(dur) {
  gsap.timeline()
    .fromTo('#finale-logo', { opacity: 0, y: 30, scale: .94, filter: 'blur(14px)' }, { opacity: 1, y: 0, scale: 1, filter: 'blur(0px)', duration: dur, ease: 'power2.out' })
    .fromTo('#finale-sub', { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: dur * .6, ease: 'power2.out' }, dur * .4);
}
$('restart').addEventListener('click', () => {
  if (state !== 'end') return;
  $('restart').classList.remove('on');
  gsap.to(['#finale-logo', '#finale-sub'], { opacity: 0, duration: .5, ease: 'power2.in', onComplete: () => {
    state = 'tower';
    $('panel').style.pointerEvents = '';
    fillPanel(current);
    gsap.to(['#panel', '#brand'], { opacity: 1, duration: .6 });
  } });
});
$('register').addEventListener('click', () => {
  $('toast').classList.add('on'); setTimeout(() => $('toast').classList.remove('on'), 2600);
});

// ---- resize + render loop ----
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  layout();
}
addEventListener('resize', resize); resize();

// ---- adaptive resolution: on a GPU that can't keep up, render fewer pixels instead of switching effects off.
// Lighting, shadows, reflections and AO all stay; the image just gets slightly softer while it's needed.
// On a capable machine the frame rate stays high and this never changes anything.
const PR_MAX = Math.min(devicePixelRatio, 2), PR_MIN = Math.max(.6, PR_MAX * .5);
let pr = PR_MAX, fpsAvg = 60, lastFrame = performance.now(), lastChange = 0;
function setPR(v) { pr = v; renderer.setPixelRatio(pr); composer.setPixelRatio(pr); composer.setSize(innerWidth, innerHeight); }
const FIXED_RES = /[?&]sharp/.test(location.search) || location.hash === '#sharp';   // always full resolution (screenshots, presentations)
function adapt(now) {
  if (FIXED_RES) return;
  const dt = now - lastFrame; lastFrame = now;
  if (dt <= 0 || dt > 500) return;                       // ignore tab switches and one-off stalls
  fpsAvg += (1000 / dt - fpsAvg) * .05;
  if (!revealed || now - lastChange < 2000) return;
  if (fpsAvg < 38 && pr > PR_MIN)      { setPR(Math.max(PR_MIN, pr * .85)); lastChange = now; }
  else if (fpsAvg > 56 && pr < PR_MAX) { setPR(Math.min(PR_MAX, pr / .85)); lastChange = now; }
}

const clock = new THREE.Clock();
const labelPt = V(W / 2 + .6, 0, D / 2);
function frame() {
  adapt(performance.now());
  const t = clock.getElapsedTime();
  beacon.material.color.setHex(Math.sin(t * 3) > 0 ? 0xff3b30 : 0x4a1410);
  if (state === 'tower' || state === 'loading') {
    // idle drift: slow orbit sway
    const a = Math.sin(t * .18) * .06;
    camera.position.set(TOWER_P.x * Math.cos(a) + TOWER_P.z * Math.sin(a), TOWER_P.y, TOWER_P.z * Math.cos(a) - TOWER_P.x * Math.sin(a));
    look.copy(TOWER_T); camera.lookAt(look);
    if (camera.fov !== 36) { camera.fov = 36; camera.updateProjectionMatrix(); }
  }
  if (state === 'tower') {
    if (Math.abs(ptr.x) <= 1 && Math.abs(ptr.y) <= 1) updateHover(); else if (!touchMode) hovered = null;
    const shown = hovered;
    floorGlow.forEach((g, i) => {
      const target = shown === i + 1 ? .34 : 0;
      g.material.opacity += (target - g.material.opacity) * .2;
    });
    const tag = $('ftag');
    if (shown) {
      labelPt.y = floorY(shown) + FH / 2;
      const s = proj(labelPt);
      tag.style.transform = `translate(${s.x}px, ${s.y - 14}px)`; $('ftag-n').textContent = shown; tag.classList.add('on');
    } else tag.classList.remove('on');
  }
  placeSpots();
  M.sea.normalMap.offset.set(t * .0035, t * .002);
  grade.uniforms.uTime.value = t;
  composer.render();
  pumpLoader();
  requestAnimationFrame(frame);
}

// ---- loader: real progress (sky images + furniture models), then lifts away and hands over the tower ----
state = 'loading';
const shown = { v: 0 }; let allLoaded = false, revealed = false; const t0 = performance.now();
skyReady.then(() => { allLoaded = true; });          // reveal as soon as the tower and its sky are ready
function pumpLoader() {
  if (revealed) return;
  // time-based easing, so a slow first frame never holds the loader back
  const now = performance.now(), dt = Math.min(.25, (now - (pumpLoader.last || now)) / 1000); pumpLoader.last = now;
  const target = allLoaded ? 100 : Math.min(99, P.sky * 100);
  shown.v += (target - shown.v) * Math.min(1, dt * 8);
  $('pct').textContent = Math.min(100, Math.round(shown.v));
  if (allLoaded && now - t0 > 600) {
    revealed = true; $('pct').textContent = 100;
    setTimeout(() => {
      $('loader').classList.add('out'); $('veil').style.opacity = 0;
      document.body.classList.add('reveal'); document.body.classList.remove('loading');
      state = 'tower';
      setTimeout(() => { document.body.classList.remove('reveal'); $('loader').remove(); $('veil').remove(); }, 1000);
    }, 350);
  }
}
requestAnimationFrame(frame);

window.__aurora = { camera, scene, themes, get state() { return state; } };

// ?export: save the scene and camera moves for the offline (Blender) render — see js/export.js
if (/[?&]export/.test(location.search) || location.hash === '#export') {
  roomsReady.then(() => shrubsReady).then(() => import('./export.js')).then(m => m.run({
    scene, themes, sun, sunTarget: SUN_TARGET, floorGlow, glazing, clearGlass, PATH,
    buildPoses: n => { buildPoses(n); return POSES; },
  }));
}
