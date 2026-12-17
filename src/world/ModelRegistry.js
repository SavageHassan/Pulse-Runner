import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BAKED_GLBS } from './BakedGlbs.js';
import { log } from '../core/Log.js';

const SLOTS = {
  warden:         { url: './models/characters/chacha_soldier.glb', baked: null,                   targetHeight: 1.78 },
  rickshaw:       { url: './models/props/rickshaw.glb',         baked: null,                      targetHeight: 2.05 },
  thela:          { url: './models/props/thela.glb',            baked: null,                      targetHeight: 2.35 },
  train:          { url: './models/props/train.glb',            baked: null,                      targetHeight: 2.95 },
  haveli:         { url: './models/props/haveli.glb',           baked: null,                      targetHeight: 8.80 },
  brickBuilding:  { url: './models/props/brick-building.glb',   baked: BAKED_GLBS.brickBuilding,  targetHeight: 8.6 },
  cafeBuilding:   { url: './models/props/cafe-building.glb',    baked: BAKED_GLBS.cafeBuilding,   targetHeight: 7.8 },
  cornerBuilding: { url: './models/props/corner-building.glb',  baked: BAKED_GLBS.cornerBuilding, targetHeight: 9.2 },
  cart:           { url: './models/props/cart.glb',             baked: BAKED_GLBS.cart,           targetHeight: 1.65 },
  wagonr:         { url: './models/props/wagonr.glb',           baked: null,                      targetHeight: 1.66 },
  gypsy:          { url: './models/props/gypsy.glb',            baked: null,                      targetHeight: 1.72 },
  kizashi:        { url: './models/props/kizashi.glb',          baked: null,                      targetHeight: 1.42 },
  mehran:         { url: './models/props/mehran.glb',           baked: null,                      targetHeight: 1.38 },
  honda:          { url: './models/props/honda.glb',            baked: null,                      targetHeight: 1.44 },
  truck:          { url: './models/props/truck.glb',            baked: null,                      targetHeight: 3.05 },
  monsterTruck:   { url: './models/props/monster-truck.glb',    baked: null,                      targetHeight: 2.90 }
};

const loaded = new Map();
const loader = new GLTFLoader();

function loadOne(url) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 10000);
    try {
      loader.load(url, (gltf) => { clearTimeout(timer); resolve(gltf); }, undefined, () => { clearTimeout(timer); resolve(null); });
    } catch { clearTimeout(timer); resolve(null); }
  });
}

function normalizeProp(scene, targetHeight) {
  const root = new THREE.Group();
  const clone = scene.clone(true);
  clone.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(clone);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  const scale = size.y > 0.001 ? targetHeight / size.y : 1;
  clone.scale.setScalar(scale);
  clone.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
  root.add(clone);
  return root;
}

export async function preloadDropInModels() {
  await Promise.all(Object.entries(SLOTS).map(async ([key, cfg]) => {
    let gltf = null;
    if (cfg.baked) gltf = await loadOne(cfg.baked);
    if (!gltf && cfg.url) {
      try {
        const res = await fetch(cfg.url, { method: 'HEAD' });
        if (res.ok && !(res.headers.get('content-type') || '').includes('text/html')) {
          gltf = await loadOne(cfg.url);
        }
      } catch {}
    }
    if (!gltf) return;
    loaded.set(key, { gltf, targetHeight: cfg.targetHeight });
    log.info(`loaded baked sculpted GLB: ${key}`);
  }));
  return loaded;
}

export function cloneDropInProp(key) {
  const entry = loaded.get(key);
  if (!entry) return null;
  return normalizeProp(entry.gltf.scene, entry.targetHeight);
}

export function getDropInGltf(key) {
  return loaded.get(key)?.gltf || null;
}
