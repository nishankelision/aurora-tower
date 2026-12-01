import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { setEnvironment } from './materials.js';

/* Three looks. The sky is a real HDRI (Poly Haven, CC0) used for the background and for reflections;
   the sun's position is read from the brightest pixel of the HDRI so shadows match the sky. */
export const THEMES = {
  dusk: {
    label: '🌇 Dusk', hdr: 'evening_road_01_puresky', sunAz: .66,
    fogColor: 0xb3aebb, fogD: 0.0026, hemiSky: 0xcfe0f2, hemiGround: 0x3a3128, hemiI: .28, envMul: .3,
    sunColor: 0xffd7a6, sunI: 4.2, fallbackEl: .42, rimI: .35, exposure: .78, bgI: .9,
    cityE: .35, cityTint: 1, windowMul: 2.2, windowColor: 0xffd9b0, litMul: 1, interiorMul: 1, glowColor: 0xffc680,
  },
  day: {
    label: '☀️ Day', hdr: 'kloofendal_48d_partly_cloudy_puresky', sunAz: .71,
    fogColor: 0xbcd4e8, fogD: 0.0020, hemiSky: 0xe2eeff, hemiGround: 0x7a7266, hemiI: .45, envMul: .4,
    sunColor: 0xfff1dc, sunI: 3.6, fallbackEl: .85, rimI: .25, exposure: .9, bgI: 1,
    cityE: 0, cityTint: 1, windowMul: 4.5, windowColor: 0xeaf2ff, litMul: .08, interiorMul: .45, glowColor: 0x8d826f,
  },
  night: {
    label: '🌙 Night', hdr: 'dikhololo_night', sunAz: 2.25,
    fogColor: 0x0b1424, fogD: 0.0030, hemiSky: 0x28385c, hemiGround: 0x0a0c12, hemiI: .25, envMul: 1,
    sunColor: 0x9fb4ff, sunI: .7, fallbackEl: .65, fixedEl: .65, rimI: .2, exposure: 1.15, bgI: 1.4,
    cityE: 1.3, cityTint: .55, windowMul: .25, windowColor: 0x8ea6d6, litMul: 2.1, interiorMul: 1.5, glowColor: 0xffc680,
  },
};
export const ORDER = ['dusk', 'day', 'night'];

const C = h => new THREE.Color(h);
const sunVec = (t, el, az) => new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));

/** Claude-artifact build: the .hdr bytes arrive base64-wrapped in JSON (artifacts don't serve .hdr) */
async function loadEmbeddedHDR(url, onPct) {
  const res = await fetch(url); const { hdr } = await res.json(); if (onPct) onPct(.9);
  const bin = atob(hdr), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const d = new RGBELoader().parse(bytes.buffer);
  const tex = new THREE.DataTexture(d.data, d.width, d.height, THREE.RGBAFormat, d.type);
  tex.colorSpace = THREE.LinearSRGBColorSpace; tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false; tex.flipY = true; tex.needsUpdate = true;
  return tex;
}

/** direction (azimuth, elevation) of the brightest HDRI pixel */
function findSun(tex) {
  const { data, width, height } = tex.image, half = data instanceof Uint16Array;
  let best = 0, bi = 0;
  for (let i = 0; i < width * height; i++) {
    const k = i * 4;
    let r = data[k], g = data[k + 1], b = data[k + 2];
    if (half) { r = THREE.DataUtils.fromHalfFloat(r); g = THREE.DataUtils.fromHalfFloat(g); b = THREE.DataUtils.fromHalfFloat(b); }
    const l = r + g + b; if (l > best) { best = l; bi = i; }
  }
  const px = bi % width, py = Math.floor(bi / width);
  return { az: ((px + .5) / width - .5) * Math.PI * 2, el: Math.abs(Math.asin(1 - 2 * (py + .5) / height)), lum: best };
}

/**
 * ctx: { renderer, scene, hemi, sun, rim, cityMats, interiorLights, target:Vector3, onProgress(frac) }
 * Returns { set(name), next(), name, ready:Promise }.
 */
export function createThemes(ctx) {
  const { renderer, scene, hemi, sun, rim, cityMats, interiorLights, target } = ctx;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const loaded = {};                                    // name -> { bg, env, rot, vec }
  scene.background = C(0x0b1118);

  const flat = (t, name) => {
    const L = loaded[name], v = L ? L.vec : sunVec(t, t.fallbackEl, t.sunAz);
    return {
      fogColor: C(t.fogColor), hemiSky: C(t.hemiSky), hemiGround: C(t.hemiGround), sunColor: C(t.sunColor), glowColor: C(t.glowColor), windowColor: C(t.windowColor),
      n: { fogD: t.fogD, hemiI: t.hemiI, sunI: t.sunI, rimI: t.rimI, exposure: t.exposure, bgI: t.bgI, cityE: t.cityE, cityTint: t.cityTint,
           litMul: t.litMul, interiorMul: t.interiorMul, windowMul: t.windowMul, sx: v.x, sy: v.y, sz: v.z },
    };
  };

  // black overlay that hides the sky swap between two looks
  const fade = document.createElement('div');
  Object.assign(fade.style, { position: 'fixed', inset: 0, background: '#05080d', opacity: 0, pointerEvents: 'none', zIndex: 2 });
  document.body.appendChild(fade);

  const litBase = [];
  const state = { from: null, to: null, name: 'dusk' };
  const live = { fogColor: new THREE.Color(), hemiSky: new THREE.Color(), hemiGround: new THREE.Color(), sunColor: new THREE.Color(), glowColor: new THREE.Color(), windowColor: new THREE.Color(), n: {} };
  const mixN = (a, b, k) => a + (b - a) * k;

  function apply(k) {
    const { from, to } = state;
    for (const key of ['fogColor', 'hemiSky', 'hemiGround', 'sunColor', 'glowColor', 'windowColor']) live[key].copy(from[key]).lerp(to[key], k);
    for (const key of Object.keys(from.n)) live.n[key] = mixN(from.n[key], to.n[key], k);
    const n = live.n;
    scene.fog.color.copy(live.fogColor); scene.fog.density = n.fogD;
    hemi.color.copy(live.hemiSky); hemi.groundColor.copy(live.hemiGround); hemi.intensity = n.hemiI;
    sun.color.copy(live.sunColor); sun.intensity = n.sunI;
    sun.position.set(n.sx, n.sy, n.sz).normalize().multiplyScalar(150).add(target);
    rim.intensity = n.rimI;
    renderer.toneMappingExposure = n.exposure;
    scene.backgroundIntensity = n.bgI;
    cityMats.forEach(m => { m.emissiveIntensity = n.cityE; m.color.setScalar(n.cityTint); });
    litBase.forEach(({ m, o }) => { m.opacity = Math.min(.92, o * n.litMul); });
    ctx.glowMat.color.copy(live.glowColor);
    interiorLights.forEach(l => { l.intensity = l.userData.base * n.interiorMul; });
    (ctx.windowLights || []).forEach(l => { l.intensity = l.userData.base * n.windowMul; l.color.copy(live.windowColor); });
  }
  const showSky = name => {
    const L = loaded[name]; if (!L) return;
    scene.background = L.bg; scene.backgroundRotation.set(0, L.rot, 0);
    setEnvironment(L.env, L.rot, L.mul);
  };

  // ---- skies load on demand: the current one first, the others later in the background ----
  const pending = {};
  function loadSky(name, onPct) {
    if (!pending[name]) pending[name] = (async () => {
      const t = THEMES[name];
      const tex = window.AURORA_EMBEDDED ? await loadEmbeddedHDR(`assets/hdri/${t.hdr}.json`, onPct)
        : await new RGBELoader().loadAsync(`assets/hdri/${t.hdr}.hdr`, e => { if (onPct && e.total) onPct(e.loaded / e.total); });
      tex.mapping = THREE.EquirectangularReflectionMapping;
      const s = findSun(tex);
      const el = t.fixedEl ?? Math.max(.15, Math.min(1.2, s.el));
      // rotate the sky so its sun sits at the azimuth this look wants (in front of the tower's face)
      const rot = s.az - t.sunAz;
      loaded[name] = { mul: t.envMul, bg: tex, env: pmrem.fromEquirectangular(tex).texture, rot, vec: sunVec(t, el, t.sunAz) };
    })();
    return pending[name];
  }
  const report = f => ctx.onProgress && ctx.onProgress(f);
  const ready = loadSky(state.name, f => report(f * .95)).then(() => {
    state.from = state.to = flat(THEMES[state.name], state.name);
    showSky(state.name); apply(1); report(1);
  });

  // initial state before the skies arrive (so apply() can run if called early)
  state.from = state.to = flat(THEMES.dusk, 'dusk');
  const bindLit = mats => mats.forEach(m => litBase.push({ m, o: m.opacity }));
  ctx.bindLit && bindLit(ctx.bindLit);
  apply(1);

  const o = { k: 1 };
  function set(next, instant = false) {
    if (next === state.name) return Promise.resolve();
    if (!loaded[next]) return loadSky(next).then(() => set(next, instant));     // first visit to this look: fetch its sky
    state.from = { fogColor: live.fogColor.clone(), hemiSky: live.hemiSky.clone(), hemiGround: live.hemiGround.clone(),
                   sunColor: live.sunColor.clone(), glowColor: live.glowColor.clone(), windowColor: live.windowColor.clone(), n: { ...live.n } };
    state.to = flat(THEMES[next], next); state.name = next;
    if (instant) { showSky(next); apply(1); return Promise.resolve(); }
    o.k = 0; gsap.killTweensOf(o); gsap.killTweensOf(fade);
    gsap.to(fade, { opacity: .9, duration: .5, ease: 'power1.in', onComplete: () => { showSky(next); gsap.to(fade, { opacity: 0, duration: .7, ease: 'power1.out' }); } });
    gsap.to(o, { k: 1, duration: 1.4, ease: 'power2.inOut', onUpdate: () => apply(o.k), onComplete: () => apply(1) });
    return Promise.resolve();
  }
  /** move to the next look; resolves with its name once the transition has started */
  function next() { const nx = ORDER[(ORDER.indexOf(state.name) + 1) % ORDER.length]; return set(nx).then(() => nx); }
  /** fetch the other skies quietly so later switches are instant */
  const prefetch = () => ORDER.forEach(n => loadSky(n).catch(() => {}));
  return { set, next, prefetch, get name() { return state.name; }, ready };
}
