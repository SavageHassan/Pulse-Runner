import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { ROW_SPACING } from '../core/Config.js';
import { getLahoreAssets } from './LahoreTextures.js';

/**
 * Textured Lahore Boulevard street deck + iconic yellow-black curbs & brick sidewalks.
 */

const TILE_W = 2.3;

function box(w, h, d, x = 0, y = 0, z = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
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
    kerbMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.06 });
  }
  return kerbMat;
}

let roadGeo = null;
export function buildStreetTile() {
  const assets = getLahoreAssets();
  if (!roadGeo) {
    roadGeo = new THREE.BoxGeometry(TILE_W + 0.04, 0.30, ROW_SPACING + 0.02);
    roadGeo.translate(0, -0.16, 0);
  }
  const mesh = new THREE.Mesh(roadGeo, assets.road);
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  mesh.userData.noOutline = true;
  return mesh;
}

/** Iconic Pakistani yellow-and-black painted kerb + textured terracotta-brick sidewalk. */
export function buildKerb(M, { length = 48 } = {}) {
  const g = new THREE.Group();
  const assets = getLahoreAssets();

  // Alternating Lahore marigold-yellow & dark-charcoal painted kerb stones
  const parts = [];
  const segLen = 2.0;
  const count = Math.ceil(length / segLen);
  for (let i = 0; i < count; i++) {
    const z = i * segLen + segLen / 2;
    const col = i % 2 === 0 ? 0xffc42e : 0x232730;
    parts.push(tint(box(0.36, 0.28, segLen - 0.02, 0, 0.12, z), col));
  }
  const kerbMesh = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(parts, false), getKerbMat());
  kerbMesh.receiveShadow = true;
  g.add(kerbMesh);

  // Textured terracotta herringbone brick pavement
  const pave = new THREE.Mesh(box(3.2, 0.24, length, 1.75, 0.10, length / 2), assets.sidewalk);
  pave.receiveShadow = true;
  g.add(pave);

  return g;
}

export const STREET = { buildStreetTile, buildKerb };
