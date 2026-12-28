import * as THREE from 'three';
import { loadModel } from './loadModel.js';
import { log } from '../core/Log.js';

const SLOTS = {
  warden:         { url: './models/characters/sherry_hero.glb',    bakedKey: null,                   targetHeight: 1.78 },
  rickshaw:       { url: './models/props/rickshaw.glb',         bakedKey: null,                      targetHeight: 2.05 },
  thela:          { url: './models/props/thela.glb',            bakedKey: null,                      targetHeight: 2.35 },
  train:          { url: './models/props/train.glb',            bakedKey: null,                      targetHeight: 2.95 },
  haveli:         { url: './models/props/haveli.glb',           bakedKey: null,                      targetHeight: 8.80 },
  brickBuilding:  { url: './models/props/brick-building.glb',   bakedKey: 'brickBuilding',  targetHeight: 8.6 },
  cafeBuilding:   { url: './models/props/cafe-building.glb',    bakedKey: 'cafeBuilding',   targetHeight: 7.8 },
  cornerBuilding: { url: './models/props/corner-building.glb',  bakedKey: 'cornerBuilding', targetHeight: 9.2 },
  cart:           { url: './models/props/cart.glb',             bakedKey: 'cart',           targetHeight: 1.65 },
  wagonr:         { url: './models/props/wagonr.glb',           bakedKey: null,                      targetHeight: 1.66 },
  alto:           { url: './models/props/alto.glb',             bakedKey: null,                      targetHeight: 1.48 },
  civic:          { url: './models/props/civic.glb',            bakedKey: null,                      targetHeight: 1.42 },
  mehran:         { url: './models/props/mehran.glb',           bakedKey: null,                      targetHeight: 1.38 },
  honda:          { url: './models/props/honda.glb',            bakedKey: null,                      targetHeight: 1.44 },
  truck:          { url: './models/props/truck.glb',            bakedKey: null,                      targetHeight: 3.05 },
  monsterTruck:   { url: './models/props/monster-truck.glb',    bakedKey: null,                      targetHeight: 2.90 }
};

const loaded = new Map();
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

/**
 * The baked prop models, loaded once on demand.
 *
 * Dynamic so their base64 is a separate chunk rather than part of the main
 * bundle. Resolved lazily and cached; load order is unchanged.
 */
let bakedGlbsPromise = null;
function bakedGlbs() {
  if (!bakedGlbsPromise) {
    bakedGlbsPromise = import('./BakedGlbs.js').then((m) => m.BAKED_GLBS).catch(() => ({}));
  }
  return bakedGlbsPromise;
}

export async function preloadDropInModels() {
  await Promise.all(Object.entries(SLOTS).map(async ([key, cfg]) => {
    let gltf = null;
    const baked = cfg.bakedKey && (await bakedGlbs())[cfg.bakedKey];
    if (baked) gltf = await loadModel(baked);
    if (!gltf) gltf = await loadModel(cfg.url);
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
