import * as THREE from 'three';

/* ---- real PBR textures (CC0, Poly Haven) from assets/tex ---- */
const texLoader = new THREE.TextureLoader();
export function pbr(name, { rx = 1, ry = 1, tile = 0, color = 0xffffff, rough = 1, metal = 0, normal = 1 } = {}) {
  const t = (suffix, srgb) => {
    const x = texLoader.load(`assets/tex/${name}_${suffix}.jpg`);
    x.wrapS = x.wrapT = THREE.RepeatWrapping; x.repeat.set(rx, ry); x.anisotropy = 8;
    if (srgb) x.colorSpace = THREE.SRGBColorSpace;
    return x;
  };
  const m = new THREE.MeshStandardMaterial({ map: t('diff', true), normalMap: t('nor'), roughnessMap: t('rough'), color, roughness: rough, metalness: metal });
  m.normalScale.set(normal, normal);
  m.userData.tile = tile;                         // metres per texture tile, used by boxUV for BoxGeometry
  return m;
}
/** rescale a BoxGeometry's UVs so one texture tile = `tile` metres on every face */
export function boxUV(geo, tile) {
  const { width: w, height: h, depth: d } = geo.parameters, uv = geo.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];            // px nx py ny pz nz
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
    const k = f * 4 + i; uv.setXY(k, uv.getX(k) * dims[f][0] / tile, uv.getY(k) * dims[f][1] / tile);
  }
  uv.needsUpdate = true;
}
/** tileable water normal map (sum of sines → sobel) */
export function waterNormal() {
  const N = 256, h = new Float32Array(N * N), r = rng(77);
  const waves = Array.from({ length: 9 }, () => ({ fx: Math.floor(1 + r() * 7), fy: Math.floor(1 + r() * 7), a: .3 + r() * .7, p: r() * 6.28 }));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let v = 0; for (const w of waves) v += w.a * Math.sin((x * w.fx + y * w.fy) / N * 6.2832 + w.p); h[y * N + x] = v; }
  const c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), im = g.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = h[y * N + (x + 1) % N] - h[y * N + (x + N - 1) % N], dy = h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x], k = (y * N + x) * 4;
    im.data[k] = 128 - dx * 22; im.data[k + 1] = 128 + dy * 22; im.data[k + 2] = 255; im.data[k + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(70, 70); return t;
}

/** fabric weave: normal + roughness only, tinted by the material colour */
export function textile(rx = 3, ry = 3) {
  const t = suffix => { const x = texLoader.load(`assets/tex/fabric_pattern_07_${suffix}.jpg`); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.repeat.set(rx, ry); x.anisotropy = 8; return x; };
  return { normalMap: t('nor'), roughnessMap: t('rough') };
}

/**
 * Curtain-wall facade for the skyline. Returns { map, lit }:
 *   map — glass panes that vary pane to pane, darker spandrel bands at each floor, mullion lines
 *   lit — emissive mask: a scatter of warm windows, used only after dark
 * One texture tile = 8 bays × 16 floors.
 */
export function facadeTex(seed) {
  const r = rng(seed), cols = 8, rows = 16, W = 256, H = 512, cw = W / cols, ch = H / rows;
  const base = [[150, 172, 190], [120, 140, 158], [168, 176, 182], [96, 116, 136], [140, 150, 160]][seed % 5];
  const map = document.createElement('canvas'); map.width = W; map.height = H;
  const lit = document.createElement('canvas'); lit.width = W; lit.height = H;
  const g = map.getContext('2d'), e = lit.getContext('2d');
  e.fillStyle = '#000'; e.fillRect(0, 0, W, H);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const v = .82 + r() * .3, x = i * cw, y = j * ch;
      g.fillStyle = `rgb(${base[0] * v | 0},${base[1] * v | 0},${base[2] * v | 0})`; g.fillRect(x, y, cw, ch);
      // gentle vertical gradient inside each pane (sky reflection falloff)
      const gr = g.createLinearGradient(0, y, 0, y + ch); gr.addColorStop(0, 'rgba(255,255,255,.08)'); gr.addColorStop(1, 'rgba(0,0,0,.08)');
      g.fillStyle = gr; g.fillRect(x, y, cw, ch);
      if (r() < .22) { g.fillStyle = 'rgba(225,215,195,.55)'; g.fillRect(x + 1, y + 3, cw - 2, ch * (.2 + r() * .5)); }   // blinds
      if (r() < .3) { e.fillStyle = `rgb(255,${190 + r() * 50 | 0},${120 + r() * 50 | 0})`; e.fillRect(x + 2, y + 4, cw - 4, ch - 8); }
    }
    g.fillStyle = 'rgba(30,34,40,.85)'; g.fillRect(0, j * ch + ch - 5, W, 5);           // spandrel band
  }
  g.fillStyle = 'rgba(40,42,46,.9)'; for (let i = 0; i <= cols; i++) g.fillRect(i * cw - 1, 0, 2, H);
  const mk = c => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t; };
  return { map: mk(map), lit: mk(lit) };
}

/**
 * Pane-by-pane variation for the tower's own glass, one row of 8 bays per floor.
 * Returns { map, alpha }: slightly different tints per pane, and blinds pulled down to different heights
 * (blinds are nearly opaque, clear glass stays see-through).
 */
export function glassPaneTex(seed, blinds = true) {
  const r = rng(seed), cols = 8, W = 512, H = 128, cw = W / cols;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const a = document.createElement('canvas'); a.width = W; a.height = H;
  const g = c.getContext('2d'), ga = a.getContext('2d');
  for (let i = 0; i < cols; i++) {
    const v = .9 + r() * .18, x = i * cw;
    g.fillStyle = `rgb(${172 * v | 0},${204 * v | 0},${222 * v | 0})`; g.fillRect(x, 0, cw, H);
    const al = 55 + r() * 25 | 0; ga.fillStyle = `rgb(${al},${al},${al})`; ga.fillRect(x, 0, cw, H);
    if (blinds && r() < .38) {                         // blind, from the top down
      const d = H * (.15 + r() * .65);
      g.fillStyle = r() < .5 ? '#ddd3c2' : '#c9c3b8'; g.fillRect(x + 2, 0, cw - 4, d);
      ga.fillStyle = 'rgb(225,225,225)'; ga.fillRect(x + 2, 0, cw - 4, d);
      g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x + 2, d - 3, cw - 4, 3);           // bottom rail of the blind
    }
  }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  const alpha = new THREE.CanvasTexture(a);
  return { map, alpha };
}

// small seeded RNG so every reload looks the same
export const rng = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

export function ctex(w, h, draw, rx = 1, ry = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry); t.anisotropy = 8;
  return t;
}

export const woodTex = (rx, ry) => ctex(512, 512, (g, w, h) => {
  const r = rng(11), planks = 6, pw = w / planks;
  for (let i = 0; i < planks; i++) {
    let y = -r() * 200;
    while (y < h) {
      const len = 220 + r() * 200, l = 40 + r() * 8, hue = 26 + r() * 6;
      g.fillStyle = `hsl(${hue} 38% ${l}%)`; g.fillRect(i * pw, y, pw, len);
      for (let k = 0; k < 14; k++) {                       // grain
        g.strokeStyle = `rgba(60,35,15,${.05 + r() * .09})`; g.lineWidth = .6 + r();
        const x = i * pw + r() * pw; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - .5) * 6, y + len); g.stroke();
      }
      g.fillStyle = 'rgba(30,18,8,.55)'; g.fillRect(i * pw, y, pw, 1.5);      // end joint
      y += len;
    }
    g.fillStyle = 'rgba(30,18,8,.5)'; g.fillRect(i * pw, 0, 1.5, h);          // plank gap
  }
}, rx, ry);

export const marbleTex = (rx = 1, ry = 1) => ctex(512, 512, (g, w, h) => {
  const r = rng(5);
  g.fillStyle = '#ecebe7'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 18; i++) {
    g.strokeStyle = `rgba(${95 + r() * 30},${100 + r() * 30},${110 + r() * 30},${.08 + r() * .22})`;
    g.lineWidth = .5 + r() * 2.2; g.beginPath();
    let x = r() * w, y = 0; g.moveTo(x, y);
    for (let s = 0; s < 5; s++) { const nx = x + (r() - .5) * 220, ny = y + h / 5; g.bezierCurveTo(x + (r() - .5) * 120, y + 30, nx + (r() - .5) * 120, ny - 30, nx, ny); x = nx; y = ny; }
    g.stroke();
  }
}, rx, ry);

export const tileTex = (rx, ry) => ctex(512, 512, (g, w, h) => {
  const r = rng(9), n = 4, s = w / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const l = 80 + r() * 6; g.fillStyle = `hsl(36 8% ${l}%)`; g.fillRect(i * s, j * s, s, s);
    for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(90,85,75,${r() * .05})`; g.fillRect(i * s + r() * s, j * s + r() * s, 18 + r() * 40, 2); }
  }
  g.strokeStyle = 'rgba(120,112,100,.9)'; g.lineWidth = 3;
  for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, h); g.stroke(); g.beginPath(); g.moveTo(0, i * s); g.lineTo(w, i * s); g.stroke(); }
}, rx, ry);

export const rugTex = () => ctex(512, 340, (g, w, h) => {
  g.fillStyle = '#d9cdb9'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#b5603a'; g.lineWidth = 14; g.strokeRect(24, 24, w - 48, h - 48);
  g.strokeStyle = '#3b3f46'; g.lineWidth = 4; g.strokeRect(52, 52, w - 104, h - 104);
  g.fillStyle = 'rgba(181,96,58,.55)';
  for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(80 + i * 44, 90); g.lineTo(102 + i * 44, 170); g.lineTo(58 + i * 44, 170); g.fill(); }
  g.fillStyle = 'rgba(59,63,70,.5)';
  for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(80 + i * 44, 250); g.lineTo(102 + i * 44, 170); g.lineTo(58 + i * 44, 170); g.fill(); }
});

export const windowsTex = seed => ctex(128, 256, (g, w, h) => {
  const r = rng(seed);
  g.fillStyle = '#313a45'; g.fillRect(0, 0, w, h);
  const cols = 8, rows = 18, cw = w / cols, ch = h / rows;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const lit = r() < .32;
    g.fillStyle = lit ? `rgb(${255},${200 + r() * 40},${140 + r() * 40})` : '#1b2530';
    g.fillRect(i * cw + 2, j * ch + 2, cw - 4, ch - 4);
  }
});

export const artTex = () => ctex(256, 320, (g, w, h) => {
  g.fillStyle = '#efe7da'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#b5603a'; g.beginPath(); g.arc(w * .5, h * .42, 70, 0, 7); g.fill();
  g.fillStyle = '#23344a'; g.fillRect(40, h * .66, w - 80, 36);
  g.fillStyle = '#d9a441'; g.fillRect(40, h * .66 + 46, (w - 80) * .6, 14);
});

export const blobTex = () => ctex(128, 128, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
  gr.addColorStop(0, 'rgba(0,0,0,.9)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
});

export const artFrameTex = artTex;

// equirect sky used for reflections (glass, sea, metals). eq = { stops: [[pos, css]...], sun: { u, y, core, mid, edge, r } }
export function skyEquirect(eq) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 512);
  eq.stops.forEach(([p, col]) => gr.addColorStop(p, col));
  g.fillStyle = gr; g.fillRect(0, 0, 1024, 512);
  const s = eq.sun, sx = 1024 * s.u, sy = s.y, sg = g.createRadialGradient(sx, sy, 2, sx, sy, s.r);
  sg.addColorStop(0, s.core); sg.addColorStop(.25, s.mid); sg.addColorStop(1, s.edge);
  g.fillStyle = sg; g.fillRect(0, 0, 1024, 512);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
}
