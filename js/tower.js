import * as THREE from 'three';
import { FLOORS, FH, SLAB, W, D, TOP, ACTIVE, floorY } from './config.js';
import { rng, boxUV, facadeTex, glassPaneTex } from './textures.js';
import { registerEnv } from './materials.js';
import { loadModel, instance } from './models.js';

const shade = (m, cast = true) => { m.castShadow = cast; m.receiveShadow = true; return m; };
const box = (w, h, d, mat, x, y, z, parent, cast = true) => {
  const geo = new THREE.BoxGeometry(w, h, d);
  if (mat.userData.tile) boxUV(geo, mat.userData.tile);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); shade(m, cast); parent.add(m); return m;
};

/** real shrub model, instanced around the lawn (async: resolves when placed) */
export function addShrubs(scene) {
  return loadModel('shrub_01').then(root => {
    const r = rng(21), mats = [], bb = new THREE.Box3().setFromObject(root), size = bb.getSize(new THREE.Vector3());
    const base = 1.7 / size.y, q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < 80; i++) {
      const a = r() * Math.PI * 2, rad = 15 + Math.sqrt(r()) * 32, x = Math.cos(a) * rad, z = Math.sin(a) * rad;
      if (Math.abs(x) < 5.5 && z > 0) continue;                        // keep the entrance path clear
      const k = base * (.7 + r() * 1.2);
      mats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, .45 - bb.min.y * k, z), q.setFromAxisAngle(up, r() * 6.28), new THREE.Vector3(k, k, k)));
    }
    instance(scene, root, mats, { envI: .25 });
  });
}

/** sea, plaza, trees, lamps and the skyline */
export function buildSurroundings(scene, M) {
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), M.sea);
  sea.rotation.x = -Math.PI / 2; sea.position.y = -0.5; sea.receiveShadow = true; scene.add(sea);

  const road = new THREE.Mesh(new THREE.CylinderGeometry(62, 64, .5, 72), M.asphalt); road.position.y = -.2; road.receiveShadow = true; scene.add(road);
  const plaza = new THREE.Mesh(new THREE.CylinderGeometry(50, 52, .9, 72), M.plaza); plaza.position.y = 0; plaza.receiveShadow = true; scene.add(plaza);
  const lawn = new THREE.Mesh(new THREE.CylinderGeometry(30, 31, .95, 64), M.grass);
  lawn.position.y = .02; lawn.receiveShadow = true; scene.add(lawn);
  const path = new THREE.Mesh(new THREE.BoxGeometry(7, .98, 40), M.plaza); path.position.set(0, .03, 28); path.receiveShadow = true; scene.add(path);

  // lamp posts
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2, x = Math.cos(a) * 47, z = Math.sin(a) * 47;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(.08, .1, 5, 8), M.dark); pole.position.set(x, 2.9, z); scene.add(pole);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(.3, 12, 8), M.warmGlow); bulb.position.set(x, 5.5, z); scene.add(bulb);
  }

  // skyline: reflective curtain-wall towers (they mirror the HDRI sky), with setbacks and roof plant.
  // Windows only glow after dark (emissive mask), never in daylight.
  const rn = rng(7), cityMats = [];
  const facades = Array.from({ length: 5 }, (_, i) => facadeTex(200 + i));
  const roofMat = M.concrete, plantMat = M.dark;
  const addBlock = (w, h, d, x, y, z, f, tint) => {
    const map = f.map.clone(), lit = f.lit.clone();
    for (const t of [map, lit]) { t.repeat.set(Math.max(1, w / 12), Math.max(.25, h / 56)); t.needsUpdate = true; }
    const mat = new THREE.MeshStandardMaterial({ map, emissiveMap: lit, emissive: 0xffd2a0, emissiveIntensity: 0, color: tint, roughness: .14, metalness: .6 });
    registerEnv(mat, 1.0); cityMats.push(mat);
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [mat, mat, roofMat, roofMat, mat, mat]);
    b.position.set(x, y + h / 2, z); b.receiveShadow = true; scene.add(b);
    return b;
  };
  for (let i = 0; i < 46; i++) {
    const a = rn() * Math.PI * 2, rad = 105 + rn() * 190;
    const w = 10 + rn() * 14, d = 10 + rn() * 14, h = 16 + rn() * rn() * 70;
    const x = Math.cos(a) * rad, z = Math.min(Math.sin(a) * rad - 40, -30 + rn() * 20);
    const f = facades[i % facades.length], tint = new THREE.Color().setHSL(.58 + rn() * .06, .08 + rn() * .1, .78 + rn() * .2);
    addBlock(w, h, d, x, 0, z, f, tint);
    let top = h;
    if (rn() < .45) {                                    // setback tower on top
      const k = .55 + rn() * .25, h2 = 8 + rn() * 30;
      addBlock(w * k, h2, d * k, x + (rn() - .5) * w * (1 - k) * .8, h, z + (rn() - .5) * d * (1 - k) * .8, f, tint);
      top += h2;
    }
    // roof plant: a couple of mechanical boxes
    for (let k = 0; k < 2; k++) {
      const pw = 2 + rn() * 3, ph = 1.2 + rn() * 2;
      const pb = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, pw * (.6 + rn())), plantMat);
      pb.position.set(x + (rn() - .5) * w * .3, top + ph / 2, z + (rn() - .5) * d * .3); scene.add(pb);
    }
  }
  return cityMats;
}

/** the tower itself. Returns the per-floor hover volumes. */
export function buildTower(scene, M) {
  const tower = new THREE.Group(); scene.add(tower);
  const glow = [], glazing = [], litByFloor = {};
  const r = rng(33);
  const paneMats = Array.from({ length: 4 }, (_, i) => {
    const { map, alpha } = glassPaneTex(400 + i);
    const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map, alphaMap: alpha, roughness: .03, metalness: .1, transparent: true, opacity: 1, depthWrite: false });
    registerEnv(m, 1.8); return m;
  });
  // same material type and maps as the panes (so no extra shader), just without blinds: used on the floor you visit
  const clearPane = (() => {
    const { map, alpha } = glassPaneTex(499, false);
    const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map, alphaMap: alpha, roughness: .03, metalness: .1, transparent: true, opacity: 1, depthWrite: false });
    registerEnv(m, 1.8); return m;
  })();

  // solid back and left walls so the rooms read as rooms
  box(W + .6, TOP, .4, M.concrete, 0, TOP / 2, -D / 2 - .1, tower);
  box(.4, TOP, D, M.concrete, -W / 2 - .1, TOP / 2, 0, tower);
  // corner columns
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(.55, TOP, .55, M.concrete, x * (W / 2 + .05), TOP / 2, z * (D / 2 + .05), tower);
  // vertical fins on the right face
  for (let z = -6; z <= 6; z += 3) box(.12, TOP, .7, M.bronze, W / 2 + .36, TOP / 2, z, tower);

  for (let n = 1; n <= FLOORS; n++) {
    const y0 = floorY(n), bodyH = FH - SLAB, cy = y0 + SLAB + bodyH / 2;
    box(W + .6, SLAB, D + .6, M.concrete, 0, y0 + SLAB / 2, 0, tower);                         // slab
    glazing.push(box(W, bodyH, D, paneMats[Math.floor(r() * paneMats.length)], 0, cy, 0, tower, false));   // glazing (pane variation + blinds)

    // dark spandrel band at the floor line, front and right
    box(W, .14, .08, M.spandrel, 0, y0 + SLAB + .07, D / 2, tower);
    box(.08, .14, D, M.spandrel, W / 2, y0 + SLAB + .07, 0, tower);
    // thin mullions
    for (let i = 1; i < 8; i++) box(.05, bodyH, .06, M.bronze, -W / 2 + (W / 8) * i, cy, D / 2, tower, false);
    for (let i = 1; i < 8; i++) box(.06, bodyH, .05, M.bronze, W / 2, cy, -D / 2 + (D / 8) * i, tower, false);
    box(W, .06, .1, M.bronze, 0, y0 + FH - .05, D / 2, tower, false);                           // head rail

    // front balcony: slab, glass guard, warm under-light
    box(W * .72, .22, 3.2, M.concrete, 0, y0 + .11, D / 2 + 1.9, tower);
    box(W * .72, 1.1, .05, M.rail, 0, y0 + .77, D / 2 + 3.5, tower, false);
    box(.05, 1.1, 3.2, M.rail, -W * .36, y0 + .77, D / 2 + 1.9, tower, false);
    box(.05, 1.1, 3.2, M.rail,  W * .36, y0 + .77, D / 2 + 1.9, tower, false);
    box(W * .72, .05, .05, M.metal, 0, y0 + 1.33, D / 2 + 3.5, tower, false);                   // handrail
    box(W * .68, .03, 2.9, M.warmGlow, 0, y0 - .005, D / 2 + 1.9, tower, false);               // under-light

    // lit rooms behind the glass (the chosen floor stays dark until you arrive)
    litByFloor[n] = [];
    {
      const bays = 2 + Math.floor(r() * 3);
      for (let j = 0; j < bays; j++) {
        const b = Math.floor(r() * 8), mat = [M.lit1, M.lit2, M.lit3][Math.floor(r() * 3)];
        const p = box(W / 8 - .35, bodyH - 1.2, .02, mat, -W / 2 + (W / 8) * (b + .5), y0 + SLAB + .95 + (bodyH - 1.2) / 2, D / 2 - .7, tower, false);
        p.visible = n !== ACTIVE; litByFloor[n].push(p);
      }
    }

    const g = new THREE.Mesh(
      new THREE.BoxGeometry(W + 1.4, FH, D + 1.4),
      new THREE.MeshBasicMaterial({ color: 0xffc35e, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    g.position.set(0, y0 + FH / 2, 0.2); g.userData.n = n; tower.add(g); glow.push(g);
  }

  // crown
  box(W + 1.6, 1.4, D + 1.6, M.concrete, 0, TOP + .7, 0, tower);
  box(W * .8, 2.6, D * .8, M.dark, 0, TOP + 2.7, 0, tower);
  box(W * .8 + .1, .22, D * .8 + .1, M.warmGlow, 0, TOP + 4.1, 0, tower, false);
  box(W * .5, 1.6, D * .5, M.dark, 0, TOP + 5.2, 0, tower);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(.08, .16, 20, 10), M.metal); mast.position.set(0, TOP + 15, 0); mast.castShadow = true; tower.add(mast);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(.35, 12, 8), new THREE.MeshBasicMaterial({ color: 0xff3b30 }));
  beacon.position.set(0, TOP + 25.2, 0); tower.add(beacon);

  // entrance canopy
  box(12, .3, 6.5, M.concrete, 0, 3.05, D / 2 + 3.4, tower);
  box(11.6, .04, 6.1, M.warmGlow, 0, 2.89, D / 2 + 3.4, tower, false);
  for (const x of [-5.6, 5.6]) box(.3, 3.0, .3, M.concrete, x, 1.5, D / 2 + 6.4, tower);
  box(3.4, 2.5, .12, M.lit1, 0, 1.3, D / 2 + .2, tower, false);                                  // lit lobby door

  return { glow, beacon, glazing, litByFloor, clearPane };
}
