import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { FLOORS, FH, SLAB, W, D, ACTIVE, floorY } from './config.js';

/* ------------------------------------------------------------------ *
 *  ?export — saves the scene + camera moves for the offline (Blender)
 *  render. Only loaded when the page is opened with ?export.
 *  Output (POSTed to the local helper server):
 *    render/scene.glb   — tower, city, apartment, furniture, lights
 *    render/render.json — camera frames per clip, sun, sky, floor overlay
 * ------------------------------------------------------------------ */

const FPS = 24, OUT_W = 1600, OUT_H = 900;
const say = s => {
  document.title = 'EXPORT: ' + s; console.log('[export]', s);
  if (s === 'DONE' || s.startsWith('ERROR')) document.body.dataset.exportEnd = s;    // headless runs wait on this
};

async function save(name, body, type) {
  const r = await fetch('/save?name=' + encodeURIComponent(name), { method: 'POST', headers: { 'Content-Type': type }, body });
  if (!r.ok) throw new Error('save ' + name + ' → ' + r.status);
}

// blinds/tint live in a separate alphaMap, which glTF can't carry: bake it into the colour map's alpha
const baked = new Map();
function bakeAlpha(m) {
  if (!m.alphaMap || !m.map) return m;
  if (baked.has(m)) return baked.get(m);
  const ci = m.map.image, ai = m.alphaMap.image;
  const c = document.createElement('canvas'); c.width = ci.width; c.height = ci.height;
  const g = c.getContext('2d'); g.drawImage(ci, 0, 0);
  const a = document.createElement('canvas'); a.width = ci.width; a.height = ci.height;
  const ga = a.getContext('2d'); ga.drawImage(ai, 0, 0, ci.width, ci.height);
  const px = g.getImageData(0, 0, c.width, c.height), pa = ga.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < px.data.length; i += 4) px.data[i + 3] = pa.data[i];
  g.putImageData(px, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const n = m.clone(); n.map = t; n.alphaMap = null; n.name = (m.name || 'glass') + '_pane';
  baked.set(m, n); return n;
}

// a floor's glazing is a closed box; drop its top/bottom faces (they'd sit on the room's floor and ceiling)
function sidesOnly(mesh) {
  const g = mesh.geometry.clone(), per = 6;            // BoxGeometry: 6 faces × 6 indices, order +x −x +y −y +z −z
  g.clearGroups(); [0, 1, 4, 5].forEach(f => g.addGroup(f * per, per, 0));
  mesh.geometry = g;
  mesh.material = [bakeAlpha(Array.isArray(mesh.material) ? mesh.material[0] : mesh.material)];
}

export async function run(ctx) {
  const { scene, themes, sun, sunTarget, floorGlow, glazing, clearGlass, buildPoses, PATH } = ctx;
  try {
    say('sky'); await themes.set('day', true);
    const poses = buildPoses(ACTIVE);
    clearGlass(ACTIVE);

    // things the path tracer does for real, or that only exist for the live UI
    floorGlow.forEach(g => { g.visible = false; });
    scene.traverse(o => {
      if (!o.isMesh || Array.isArray(o.material)) return;
      const m = o.material;
      if (m.isMeshBasicMaterial && m.transparent) o.visible = false;   // fake contact shadows, lit-window cards
    });
    glazing.forEach(sidesOnly);

    // ---- camera frames for each clip (same curves and easing as the live site) ----
    const cam = new THREE.PerspectiveCamera(36, OUT_W / OUT_H, .1, 900);
    const ease = gsap.parseEase('power2.inOut');
    const pose = (p, t, fov) => { cam.position.copy(p); cam.fov = fov; cam.updateProjectionMatrix(); cam.lookAt(t); cam.updateMatrixWorld(true); return { m: cam.matrixWorld.toArray().map(v => +v.toFixed(6)), fov: +fov.toFixed(4) }; };
    function clip(path, dur) {
      const pts = path.map(i => poses[i]);
      const cp = new THREE.CatmullRomCurve3(pts.map(q => q.p), false, 'centripetal');
      const ct = new THREE.CatmullRomCurve3(pts.map(q => q.t), false, 'centripetal');
      const fovs = pts.map(q => q.fov), N = Math.round(dur * FPS) + 1, out = [];
      for (let i = 0; i < N; i++) {
        const u = ease(i / (N - 1)), k = u * (fovs.length - 1), j = Math.min(Math.floor(k), fovs.length - 2), f = k - j;
        out.push(pose(cp.getPoint(u), ct.getPoint(u), fovs[j] + (fovs[j + 1] - fovs[j]) * f));
      }
      return out;
    }
    const clips = { fly: clip(PATH.fly, 3.8), enter: clip(PATH.enter, 2.6), bath: clip(PATH.bath, 2.8), bed: clip(PATH.bed, 2.8) };
    const tower = pose(poses[0].p, poses[0].t, poses[0].fov);

    // ---- 2D overlay: where each floor sits in the tower still, and where the hotspots sit in each room ----
    const toPx = v => { const p = v.clone().project(cam); return [+((p.x * .5 + .5) * OUT_W).toFixed(1), +((-p.y * .5 + .5) * OUT_H).toFixed(1)]; };
    pose(poses[0].p, poses[0].t, poses[0].fov);
    const hull = pts => {                                   // monotone-chain convex hull
      pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
      const lo = [], up = [];
      for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
      for (const p of pts.slice().reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
      return lo.slice(0, -1).concat(up.slice(0, -1));
    };
    const floors = {};
    for (let n = 1; n <= FLOORS; n++) {
      const y0 = floorY(n), hw = (W + 1.4) / 2, hd = (D + 1.4) / 2, corners = [];
      for (const x of [-hw, hw]) for (const y of [y0, y0 + FH]) for (const z of [-hd + .2, hd + .2]) corners.push(toPx(new THREE.Vector3(x, y, z)));
      floors[n] = { poly: hull(corners), label: toPx(new THREE.Vector3(W / 2 + .6, y0 + FH / 2, D / 2)) };
    }
    const eye = floorY(ACTIVE) + SLAB + 1.6;
    const spotAt = (i, w) => { const q = poses[i]; pose(q.p, q.t, q.fov); return toPx(w); };
    const spots = {
      'spot-in': spotAt(2, new THREE.Vector3(0, eye - .3, 4.2)),
      'spot-bagno': spotAt(3, new THREE.Vector3(2.9, eye - .3, -4.0)),
      'spot-letto': spotAt(3, new THREE.Vector3(2.9, eye - .3, 3.0)),
    };

    const sunDir = sun.position.clone().sub(sunTarget).normalize();
    const meta = {
      fps: FPS, width: OUT_W, height: OUT_H, activeFloor: ACTIVE,
      sky: { hdr: 'kloofendal_48d_partly_cloudy_puresky', rotY: scene.backgroundRotation.y },
      sun: { dir: sunDir.toArray(), color: sun.color.toArray() },
      tower, clips, floors, spots,
    };
    say('json'); await save('render.json', JSON.stringify(meta), 'application/json');

    say('glb');
    const glb = await new GLTFExporter().parseAsync(scene, { binary: true, onlyVisible: true, maxTextureSize: 2048 });
    say('upload ' + (glb.byteLength / 1048576).toFixed(1) + ' MB');
    await save('scene.glb', glb, 'model/gltf-binary');
    say('DONE');
  } catch (e) {
    console.error(e); say('ERROR ' + (e && e.message));
  }
}
