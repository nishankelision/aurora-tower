import * as THREE from 'three';
import { pbr, rugTex, artTex, waterNormal, textile } from './textures.js';

/* Every material that reflects the sky registers here, so the day/dusk/night
   switch can swap the HDRI on all of them (including glTF furniture loaded later). */
export const envState = { tex: null, rot: 0, mul: 1 };
const registry = new Map();                      // material -> base env intensity
export function registerEnv(mat, intensity) {
  registry.set(mat, intensity);
  mat.envMap = envState.tex; mat.envMapIntensity = intensity * envState.mul;
  if ('envMapRotation' in mat) mat.envMapRotation.set(0, envState.rot, 0);
  mat.needsUpdate = true;
}
export function setEnvironment(tex, rot, mul = 1) {
  envState.tex = tex; envState.rot = rot; envState.mul = mul;
  registry.forEach((base, m) => {
    if (!m.envMap) m.needsUpdate = true;          // only the very first sky changes the shader; later swaps are just a texture
    m.envMap = tex; m.envMapIntensity = base * mul; if ('envMapRotation' in m) m.envMapRotation.set(0, rot, 0);
  });
}

export function makeMaterials(env) {
  envState.tex = env;
  const std = (o, envI = 0) => { const m = new THREE.MeshStandardMaterial(o); if (envI) registerEnv(m, envI); return m; };
  const phys = (o, envI) => { const m = new THREE.MeshPhysicalMaterial(o); registerEnv(m, envI); return m; };
  const withEnv = (m, envI) => { registerEnv(m, envI); return m; };

  return {
    // ---------- exterior ----------
    concrete: withEnv(pbr('concrete_wall_008', { tile: 3.5, color: 0xe6e2da, normal: 1.2 }), .25),
    bronze:   std({ color: 0x4a4036, roughness: .32, metalness: .85 }, 1.1),
    spandrel: std({ color: 0x1b2127, roughness: .2, metalness: .6 }, 1.3),
    dark:     std({ color: 0x2b2f35, roughness: .45, metalness: .55 }, 1),
    glass:    phys({ color: 0xb4d3e4, roughness: .02, metalness: .1, transparent: true, opacity: .22, depthWrite: false }, 1.8),
    rail:     phys({ color: 0xd2eaf5, roughness: .02, transparent: true, opacity: .18, depthWrite: false }, 1.3),
    warmGlow: new THREE.MeshBasicMaterial({ color: 0xffc680 }),
    lit1:     new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: .42, depthWrite: false }),
    lit2:     new THREE.MeshBasicMaterial({ color: 0xffe6c4, transparent: true, opacity: .3, depthWrite: false }),
    lit3:     new THREE.MeshBasicMaterial({ color: 0xcfe3ff, transparent: true, opacity: .26, depthWrite: false }),
    sea:      std({ color: 0x1d3b57, roughness: .08, metalness: .75, normalMap: waterNormal(), normalScale: new THREE.Vector2(.6, .6) }, 1.5),
    plaza:    withEnv(pbr('large_grey_tiles', { rx: 28, ry: 28, color: 0xb8b2a6, normal: 1 }), .2),
    asphalt:  std({ color: 0x25282c, roughness: .95 }),
    grass:    std({ color: 0x4a6e3a, roughness: 1 }),
    trunk:    std({ color: 0x5a4632, roughness: 1 }),
    leaf:     std({ color: 0x3f6b3a, roughness: .9 }),
    // ---------- interior (low env intensity: ambient fill, not skylight) ----------
    wood:     withEnv(pbr('laminate_floor_02', { rx: 8, ry: 8, normal: 1 }), .18),
    woodDark: withEnv(pbr('laminate_floor_02', { tile: 1.2, color: 0x6b4c36, rough: .9 }), .15),
    woodMid:  withEnv(pbr('laminate_floor_02', { tile: 1.2, color: 0xc49a74, rough: .9 }), .15),
    wall:     withEnv(pbr('white_plaster_02', { tile: 2.5, color: 0xf2eee6 }), .12),
    stone:    withEnv(pbr('large_grey_tiles', { rx: 4, ry: 5.6, color: 0xe4ded4 }), .2),
    stoneWall:withEnv(pbr('beige_wall_001', { tile: 2.5, color: 0xf0eadf }), .12),
    marble:   withEnv(pbr('marble_01', { tile: 1.6, rough: 1 }), .3),
    counter:  withEnv(pbr('marble_01', { tile: 2.2, color: 0xf4f2ee }), .3),
    fabric:   std({ color: 0x8e939a, roughness: 1, ...textile(4, 4) }),
    fabricLt: std({ color: 0xe0dbd2, roughness: 1, ...textile(5, 5) }),
    terracotta: std({ color: 0xa9583a, roughness: 1, ...textile(4, 4) }),
    navy:     std({ color: 0x2c3e55, roughness: 1, ...textile(4, 4) }),
    ochre:    std({ color: 0xc99a46, roughness: 1, ...textile(4, 4) }),
    white:    std({ color: 0xefede8, roughness: .35 }, .2),
    metal:    std({ color: 0xcfc9bd, roughness: .22, metalness: 1 }, .9),
    black:    std({ color: 0x17191c, roughness: .4 }),
    tv:       new THREE.MeshStandardMaterial({ color: 0x050607, roughness: .08, metalness: .3 }),
    rug:      std({ map: rugTex(), roughness: 1 }),
    art:      new THREE.MeshBasicMaterial({ map: artTex() }),
    plant:    std({ color: 0x2f6b3f, roughness: .8 }),
    plantLt:  std({ color: 0x4d8a4c, roughness: .8 }),
    pot:      std({ color: 0xe5dfd3, roughness: .6 }),
    water:    std({ color: 0x77b6c9, roughness: .05, metalness: .2 }, .6),
    curtain:  new THREE.MeshStandardMaterial({ color: 0xf5f1ea, roughness: 1, transparent: true, opacity: .5, side: THREE.DoubleSide, depthWrite: false }),
    shower:   new THREE.MeshPhysicalMaterial({ color: 0xcfe7f2, roughness: .03, transparent: true, opacity: .2, depthWrite: false, side: THREE.DoubleSide }),
    glow:     new THREE.MeshBasicMaterial({ color: 0xfff1d6 }),
    mirror:   new THREE.MeshBasicMaterial({ color: 0xdfeaf2 }),
    led:      new THREE.MeshBasicMaterial({ color: 0xffe2b0 }),
    flame:    new THREE.MeshBasicMaterial({ color: 0xffb25e }),
  };
}
