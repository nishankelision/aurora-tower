import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { registerEnv } from './materials.js';

/* Poly Haven (CC0) models in assets/models, compressed to .glb (meshopt geometry + WebP textures) */
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map();
// downloads start only once the first screen is ready (main.js opens the gate)
let openGate; const gate = new Promise(r => { openGate = r; });
export const startModelDownloads = () => openGate();
export const loadModel = (id, onDone) => {
  // window.AURORA_EMBEDDED (set by the Claude-artifact build): models are JSON glTF with embedded data, since .glb isn't served there
  const url = window.AURORA_EMBEDDED ? `assets/models/${id}/${id}.json` : `assets/models/${id}/${id}.glb`;
  if (!cache.has(id)) cache.set(id, gate.then(() => loader.loadAsync(url)).then(g => g.scene));
  const p = cache.get(id); if (onDone) p.then(onDone, onDone); return p;
};

const seen = new WeakSet();
function prepare(obj, envI, cast = true) {
  obj.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = cast; o.receiveShadow = true;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach(m => { if (!seen.has(m)) { seen.add(m); if (m.isMeshStandardMaterial) registerEnv(m, envI); } });
  });
}

/**
 * Put a clone of `root` into `parent`, scaled so its height/width/depth equals h/w/d (metres),
 * standing on y, centred on (x, z) and turned by ry.
 */
export function place(parent, root, { x = 0, y = 0, z = 0, ry = 0, h, w, d, s, envI = .2, cast = true } = {}) {
  const obj = root.clone(true);
  const bb = new THREE.Box3().setFromObject(obj), size = bb.getSize(new THREE.Vector3());
  const k = s ?? (h ? h / size.y : w ? w / size.x : d ? d / size.z : 1);
  obj.scale.multiplyScalar(k);
  bb.setFromObject(obj);
  obj.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  const pivot = new THREE.Group(); pivot.position.set(x, y, z); pivot.rotation.y = ry; pivot.add(obj);
  prepare(obj, envI, cast); parent.add(pivot);
  return pivot;
}

/** many copies of a model as InstancedMesh (one per sub-mesh); `mats` are THREE.Matrix4 placements */
export function instance(parent, root, mats, { envI = .3 } = {}) {
  root.updateMatrixWorld(true);
  root.traverse(o => {
    if (!o.isMesh) return;
    const im = new THREE.InstancedMesh(o.geometry, o.material, mats.length);
    mats.forEach((m, i) => im.setMatrixAt(i, m.clone().multiply(o.matrixWorld)));
    im.castShadow = im.receiveShadow = true; parent.add(im);
    (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m.isMeshStandardMaterial) registerEnv(m, envI); });
  });
}
