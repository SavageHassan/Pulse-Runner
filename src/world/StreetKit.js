import * as THREE from 'three';
import { surfaceDetail } from './SurfaceDetail.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { ROW_SPACING } from '../core/Config.js';
import { getLahoreAssets } from './LahoreTextures.js';

/**
 * Textured Lahore Boulevard street deck + iconic yellow-black curbs & brick sidewalks.
 */

const TILE_W = 2.3;

function box(w, h, d, x = 0, y = 0, z = 0) {
  const g = new THREE.BoxGeometry(w, h, d, 1, 1, Math.ceil(d / 4));   // long pieces bend with the hills
  g.translate(x, y, z);
  return g;
}

function tint(geo, hex) {
  const c = new THREE.Color(hex);
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

let kerbMat = null;
function getKerbMat() {
  if (!kerbMat) {
    kerbMat = surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
  }
  return kerbMat;
}

/** The road deck as instances: [plain tiles, crosswalk tiles]. */
export function buildRoadField(max) {
  const assets = getLahoreAssets();
  const geo = new THREE.BoxGeometry(TILE_W + 0.04, 0.30, ROW_SPACING + 0.02, 1, 1, 2);
  geo.translate(0, -0.16, 0);
  return [assets.road, assets.roadCrosswalk || assets.road].map((mat) => {
    const m = new THREE.InstancedMesh(geo, mat, max);
    m.receiveShadow = true;
    m.frustumCulled = false;
    m.count = 0;
    return m;
  });
}

/** Clean City Set - Proto Series beveled light concrete curb & modular stone sidewalk. */
export function buildKerb(M, { length = 48 } = {}) {
  const g = new THREE.Group();
  const assets = getLahoreAssets();

  // Clean segmented light-concrete & mid-slate curb blocks (crisp urban street edge)
  const parts = [];
  const segLen = 3.0;
  const count = Math.ceil(length / segLen);
  for (let i = 0; i < count; i++) {
    const z = i * segLen + segLen / 2;
    const col = i % 2 === 0 ? 0xd8cdb9 : 0xb9ad99;
    parts.push(tint(box(0.38, 0.28, segLen - 0.03, 0, 0.12, z), col));
  }
  const kerbMesh = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(parts, false), getKerbMat());
  kerbMesh.receiveShadow = true;
  g.add(kerbMesh);

  // Clean wide modular light-concrete urban sidewalk
  const pave = new THREE.Mesh(box(4.6, 0.24, length, 2.45, 0.10, length / 2), assets.sidewalk);
  pave.receiveShadow = true;
  g.add(pave);

  return g;
}

export const STREET = { buildRoadField, buildKerb };
