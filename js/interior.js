import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { FH, SLAB, W, D } from './config.js';
import { blobTex, boxUV } from './textures.js';
import { loadModel, place } from './models.js';

/**
 * Furnished apartment, built once in floor-local coordinates (y = 0 is the
 * underside of the slab) and moved to whichever floor you pick.
 *   front-left   living room (sofa, armchair, coffee table) + round dining
 *   back-left    kitchen with island
 *   back-right   bathroom block, door facing the living room
 *   front-right  bedroom block, door facing the living room
 * Furniture is real glTF (Poly Haven, CC0); architecture is built here.
 */
export function buildInterior(M, onProgress = () => {}) {
  const g = new THREE.Group();
  const base = SLAB, ceil = FH - .05, H = ceil - base;
  const lights = [];
  const blob = blobTex();

  const put = (mesh, x, y, z, ry = 0, cast = true) => {
    mesh.position.set(x, y, z); mesh.rotation.y = ry; mesh.castShadow = cast; mesh.receiveShadow = true; g.add(mesh); return mesh;
  };
  const box = (w, h, d, mat, x, y, z, ry, cast) => {
    const geo = new THREE.BoxGeometry(w, h, d); if (mat.userData.tile) boxUV(geo, mat.userData.tile);
    return put(new THREE.Mesh(geo, mat), x, y, z, ry, cast);
  };
  const rbox = (w, h, d, r, mat, x, y, z, ry) => put(new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2 - .001, h / 2 - .001, d / 2 - .001)), mat), x, y, z, ry);
  const cyl = (rt, rb, h, mat, x, y, z, seg = 24, cast = true) => put(new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat), x, y, z, 0, cast);
  const ball = (r, mat, x, y, z, cast = true) => put(new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), mat), x, y, z, 0, cast);
  const contact = (w, d, x, z, op = .5) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: blob, transparent: true, opacity: op, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, base + .02, z); g.add(m);
  };

  // ---------------- real furniture (async) ----------------
  const jobs = [];
  const model = (id, opts) => { const p = loadModel(id).then(root => place(g, root, { y: base, ...opts })); jobs.push(p); return p; };
  let done = 0; const total = () => jobs.length;
  const tick = () => { done++; onProgress(done / Math.max(1, total())); };

  // living room
  model('sofa_03',               { x: -3.4, z: -.2, w: 3.3, ry: 0 });
  model('mid_century_lounge_chair',{ x: -6.3, z: 3.3, h: .95, ry: 2.1 });
  model('modern_coffee_table_01',{ x: -3.3, z: 1.5, h: .42 });
  model('side_table_01',         { x: -.7,  z: -.3, h: .55 });
  // dining
  model('dining_table',          { x: .4, z: 2.4, w: 1.9, ry: 0 });
  for (const [dx, dz, ry] of [[-.5, -.72, 0], [.5, -.72, 0], [-.5, .72, Math.PI], [.5, .72, Math.PI]])
    model('dining_chair_02',     { x: .4 + dx, z: 2.4 + dz, h: .9, ry });
  model('modern_ceiling_lamp_01',{ x: .4, z: 2.4, y: ceil - .38, w: .5, cast: false });
  // plants
  model('potted_plant_02',       { x: -7.2, z: 5.9, h: 1.6, ry: 1.3 });
  model('potted_plant_02',       { x: -7.3, z: -2.2, h: 1.0 });
  model('potted_plant_02',       { x: 2.2,  z: 7.3, h: .9 });
  model('potted_plant_02',       { x: 7.3,  z: 7.2, h: 1.1 });
  model('potted_plant_02',       { x: 7.4,  z: -2.0, h: .85 });
  // bedroom
  model('side_table_01',         { x: 4.15, z: -.6, h: .5 });
  model('side_table_01',         { x: 7.05, z: -.6, h: .5 });
  model('desk_lamp_arm_01',      { x: 4.15, z: -.6, y: base + .5, h: .5 });
  model('desk_lamp_arm_01',      { x: 7.05, z: -.6, y: base + .5, h: .5 });
  model('Ottoman_01',            { x: 5.6, z: 1.95, h: .45 });
  model('modern_arm_chair_01',   { x: 6.5, z: 6.3, h: .85, ry: -.7 });
  jobs.forEach(p => p.then(tick, tick));

  // ---------------- architecture ----------------
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W - .3, D - .3), M.wood);
  floor.rotation.x = -Math.PI / 2; floor.position.y = base + .01; floor.receiveShadow = true; g.add(floor);
  // ceiling cove lights + recessed downlights
  box(W - 1, .05, .35, M.led, 0, ceil - .05, -D / 2 + .55, 0, false);
  box(.35, .05, D - 1, M.led, -W / 2 + .55, ceil - .05, 0, 0, false);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) cyl(.12, .12, .02, M.glow, -6 + i * 4, ceil - .01, -5.5 + j * 4, 16, false);

  // living: rug, media wall, curtains, art
  put(new THREE.Mesh(new THREE.PlaneGeometry(6.4, 4.3), M.rug), -3.4, base + .03, 1.6).rotation.x = -Math.PI / 2;
  contact(6.2, 4.2, -3.4, 1.6, .2);
  box(.12, H - .1, 5.6, M.woodDark, -W / 2 + .2, base + H / 2, 0);
  for (let i = 0; i < 18; i++) box(.06, H - .1, .08, M.woodMid, -W / 2 + .3, base + H / 2, -2.65 + i * .31, 0, false);
  box(.5, .45, 3.6, M.woodMid, -W / 2 + .55, base + .85, 0);
  box(.06, 1.05, 1.9, M.tv, -W / 2 + .36, base + 1.75, 0, 0, false);
  for (const x of [-7.4, 7.2]) { const c = new THREE.Mesh(new THREE.PlaneGeometry(1.5, H - .05), M.curtain); c.position.set(x, base + H / 2, D / 2 - .35); g.add(c); }
  const art = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.6), M.art); art.rotation.y = Math.PI / 2; art.position.set(-W / 2 + .17, base + 1.7, 5.4); g.add(art);
  box(.04, 1.7, 1.4, M.black, -W / 2 + .14, base + 1.7, 5.4, 0, false);
  cyl(.2, .22, .04, M.metal, -7.0, base + .02, 4.6, 24);                                  // arc floor lamp
  cyl(.018, .018, 1.9, M.metal, -7.0, base + 1.0, 4.6, 8, false);
  put(new THREE.Mesh(new THREE.TorusGeometry(.7, .018, 8, 24, Math.PI * .6), M.metal), -6.4, base + 1.95, 4.6, 0, false).rotation.z = 1.2;
  ball(.28, M.glow, -5.7, base + 2.1, 4.6, false);

  // kitchen along the back wall + island
  const kx = -3.0, kz = -D / 2 + .6;
  contact(10.4, 1.2, kx, kz + .2, .55);
  box(9.6, .88, .66, M.woodMid, kx, base + .44, kz);
  for (let i = 0; i < 12; i++) box(.02, .78, .01, M.woodDark, kx - 4.4 + i * .8, base + .45, kz + .34, 0, false);
  box(9.6, .05, .72, M.counter, kx, base + .905, kz);
  box(9.6, .6, .02, M.marble, kx, base + 1.25, -D / 2 + .31, 0, false);
  box(5.4, .9, .38, M.white, kx - 2.1, base + 2.1, -D / 2 + .5);
  box(1.4, .5, .6, M.metal, kx + 2.0, base + 2.25, -D / 2 + .55);
  cyl(.06, .06, .8, M.metal, kx + 2.0, base + 2.9, -D / 2 + .45, 8, false);
  box(.7, .03, .45, M.metal, kx - 1.2, base + .94, kz + .02, 0, false);
  cyl(.015, .015, .32, M.metal, kx - 1.2, base + 1.1, kz - .2, 8, false);
  for (const dx of [-.25, .25]) for (const dz of [-.2, .2]) cyl(.1, .1, .02, M.black, kx + 2.0 + dx, base + .94, kz + dz, 16, false);
  contact(4.4, 2.0, -2.4, -4.3, .55);
  box(3.8, .88, 1.1, M.white, -2.4, base + .44, -4.6);
  box(4.0, .06, 1.35, M.counter, -2.4, base + .91, -4.6);
  for (let i = 0; i < 3; i++) {
    const x = -3.4 + i * 1.0;
    cyl(.22, .22, .06, M.fabric, x, base + .66, -3.55, 20); cyl(.02, .02, .64, M.metal, x, base + .32, -3.55, 8, false);
    cyl(.18, .18, .02, M.metal, x, base + .02, -3.55, 16, false);
  }
  for (const x of [-3.2, -2.4, -1.6]) { ball(.17, M.glow, x, base + 2.1, -4.6, false); cyl(.008, .008, .7, M.black, x, base + 2.45, -4.6, 6, false); }
  for (let i = 0; i < 2; i++) cyl(.12, .09, .3, M.pot, -3.4 + i * 1.4, base + 1.1, -4.6, 16, false);

  // bathroom: x 3..8, z -8..-1, door gap on the left wall between z -5.2 and -2.8
  const wy = base + H / 2;
  box(.2, H, 2.8, M.stoneWall, 3, wy, -6.6);
  box(.2, H, 1.8, M.stoneWall, 3, wy, -1.9);
  box(.2, 1.2, 2.4, M.stoneWall, 3, base + H - .6, -4.0, 0, false);
  box(5, H, .2, M.stoneWall, 5.5, wy, -1);
  const bf = new THREE.Mesh(new THREE.PlaneGeometry(5, 7), M.stone); bf.rotation.x = -Math.PI / 2; bf.position.set(5.5, base + .025, -4.5); bf.receiveShadow = true; g.add(bf);
  box(5, .02, .5, M.led, 5.5, ceil - .04, -7.7, 0, false);
  box(2.8, .55, .55, M.woodMid, 5.2, base + .85, -7.55);
  box(2.9, .06, .6, M.counter, 5.2, base + 1.15, -7.55);
  for (const x of [4.6, 5.8]) {
    cyl(.28, .22, .14, M.white, x, base + 1.25, -7.55, 32);
    cyl(.02, .02, .3, M.metal, x, base + 1.4, -7.78, 8, false); box(.02, .02, .18, M.metal, x, base + 1.54, -7.7, 0, false);
  }
  box(2.2, 1.35, .02, M.led, 5.2, base + 2.05, -7.86, 0, false);
  box(2.0, 1.15, .03, M.mirror, 5.2, base + 2.05, -7.84, 0, false);
  box(.03, .03, .9, M.metal, 7.85, base + 1.4, -6.6, 0, false);
  box(.06, .55, .38, M.fabricLt, 7.8, base + 1.1, -6.78); box(.06, .5, .34, M.terracotta, 7.8, base + 1.12, -6.4);
  contact(1.8, 2.8, 7.0, -4.4, .5);
  rbox(.95, .62, 2.0, .3, M.white, 7.0, base + .33, -4.4);
  box(.78, .04, 1.8, M.water, 7.0, base + .56, -4.4, 0, false);
  cyl(.02, .02, .9, M.metal, 7.0, base + .5, -5.5, 8, false);
  box(.03, 2.3, 1.5, M.shower, 5.4, base + 1.15, -1.95, 0, false);
  box(.03, 2.3, .03, M.metal, 5.4, base + 1.15, -1.2, 0, false);
  cyl(.2, .2, .03, M.metal, 4.4, base + 2.5, -1.7, 20, false); cyl(.02, .02, .4, M.metal, 4.4, base + 2.7, -1.7, 8, false);
  cyl(.08, .08, .01, M.black, 4.4, base + .06, -1.7, 16, false);
  rbox(.42, .4, .7, .15, M.white, 3.85, base + .22, -7.35); rbox(.4, .5, .18, .05, M.white, 3.85, base + .5, -7.78);
  for (const z of [-3.6, -3.9, -4.2]) { cyl(.04, .04, .1, M.pot, 7.55, base + .66, z, 10, false); ball(.018, M.flame, 7.55, base + .75, z, false); }

  // bedroom: x 3..8, z -1..8, door on the left wall between z 1.9 and 4.1
  box(.2, H, 2.8, M.wall, 3, wy, .5);
  box(.2, H, 3.8, M.wall, 3, wy, 6.0);
  box(.2, 1.1, 2.2, M.wall, 3, base + H - .55, 3.0, 0, false);
  contact(3.6, 2.9, 5.7, 1.9, .3);
  put(new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2.6), M.rug), 5.7, base + .03, 2.1).rotation.x = -Math.PI / 2;
  contact(3.4, 3.2, 5.6, .5, .6);
  rbox(2.3, .26, 2.35, .05, M.woodDark, 5.6, base + .15, .3);
  rbox(2.1, .3, 2.15, .1, M.fabricLt, 5.6, base + .43, .3);
  rbox(2.12, .13, 1.45, .06, M.fabric, 5.6, base + .64, .75);
  rbox(2.14, .07, .55, .03, M.terracotta, 5.6, base + .7, 1.35);
  for (const x of [5.05, 6.15]) rbox(.82, .2, .46, .09, M.white, x, base + .66, -.45, x < 5.6 ? .06 : -.06);
  rbox(.5, .32, .14, .05, M.ochre, 5.6, base + .78, -.1, .2);
  rbox(3.0, 1.25, .12, .05, M.woodMid, 5.6, base + .85, -.82);
  box(2.4, .85, .02, M.fabricLt, 5.6, base + .95, -.74, 0, false);
  for (const x of [4.15, 7.05]) {
    cyl(.006, .006, 1.2, M.black, x, base + 2.4, -.6, 6, false); ball(.14, M.glow, x, base + 1.8, -.6, false);
  }
  box(.55, 2.4, 3.0, M.woodMid, 7.7, base + 1.2, 3.2);
  for (let i = 1; i < 4; i++) box(.02, 2.3, .015, M.woodDark, 7.42, base + 1.2, 1.7 + i * .75, 0, false);
  for (let i = 0; i < 3; i++) box(.03, .5, .03, M.metal, 7.41, base + 1.2, 2.075 + i * 1.5 - .1, 0, false);
  const art2 = new THREE.Mesh(new THREE.PlaneGeometry(.95, 1.2), M.art); art2.position.set(5.6, base + 2.2, -.88); g.add(art2);
  box(1.0, 1.25, .03, M.black, 5.6, base + 2.2, -.9, 0, false);
  box(4.8, .05, .3, M.led, 5.5, ceil - .04, -.65, 0, false);

  // ---------------- light ----------------
  const L = (c, i, d, x, y, z) => { const l = new THREE.PointLight(c, i, d, 2); l.position.set(x, y, z); l.userData.base = i; g.add(l); lights.push(l); };
  L(0xffd2a0, 55, 22, -2, base + 2.7, 1.5);
  L(0xffd8ae, 24, 10, .4, base + 2.2, 2.4);
  L(0xffd6a8, 30, 11, 5.6, base + 2.3, 1.8);
  L(0xffdcb8, 22, 10, -2.4, base + 2.2, -4.6);
  L(0xe9f2ff, 34, 12, 5.2, base + 2.6, -4.2);

  // daylight spilling in through the glass: soft area lights on the front and side glazing.
  // Their strength/colour follow the time of day (see themes.js → windowMul / windowColor).
  const windowLights = [];
  const WL = (w, h, px, py, pz) => {
    const l = new THREE.RectAreaLight(0xffffff, 1, w, h);
    l.position.set(px, py, pz); l.lookAt(0, py, 0);
    l.userData.base = 1; g.add(l); windowLights.push(l);
  };
  WL(W - 1, H - .2, 0, base + H / 2, D / 2 - .15);
  WL(D - 1, H - .2, W / 2 - .15, base + H / 2, 0);

  return { group: g, lights, windowLights, ready: Promise.allSettled(jobs), jobCount: jobs.length };
}
