import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { ROW_SPACING } from '../core/Config.js';

/**
 * City street surface.
 *
 * One lane x one obstacle row of road, merged into a single mesh with vertex
 * colours so the whole deck costs one draw call per tile. The deck is the most
 * instanced thing in the scene — 24 tiles a segment, several segments live —
 * so splitting it per material is the difference between a playable frame
 * budget and the quality governor switching effects off.
 *
 * Heights are budgeted against the running plane at y = 0:
 *   asphalt top   -0.02
 *   markings      -0.01   (painted on, barely proud of the surface)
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

let streetMaterial = null;
function streetMat() {
  if (!streetMaterial) {
    streetMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.78, metalness: 0.06, envMapIntensity: 0.8
    });
  }
  return streetMaterial;
}

/**
 * @param {object} M materials (unused: the deck is vertex-coloured)
 * @param {{seam?:boolean}} opts `seam` adds a tar repair line, for variety
 */
export function buildStreetTile(M, { variant = 0 } = {}) {
  const len = ROW_SPACING;
  const parts = [];

  // asphalt, very slightly crowned so the edges catch a different highlight
  parts.push(tint(box(TILE_W + 0.04, 0.30, len + 0.02, 0, -0.17, 0), 0x3b3d42));
  parts.push(tint(box(TILE_W - 0.3, 0.01, len + 0.02, 0, -0.018, 0), 0x44464c));

  // Dashed lane markings down both edges of the lane. These are what make
  // three lanes legible at speed on an otherwise featureless surface.
  const dash = len * 0.42;
  for (const side of [-1, 1]) {
    parts.push(tint(box(0.1, 0.012, dash, side * (TILE_W / 2 - 0.06), -0.012, 0), 0xd8d2c2));
  }

  // surface wear: a tar seam or a patch, alternating by tile so the road is
  // not a repeating stamp
  if (variant % 3 === 0) {
    parts.push(tint(box(TILE_W - 0.2, 0.013, 0.1, 0, -0.011, len * 0.18), 0x2e3034));
  } else if (variant % 3 === 1) {
    parts.push(tint(box(0.8, 0.013, 1.3, -0.4, -0.011, -len * 0.15), 0x46484e));
  }

  const geo = BufferGeometryUtils.mergeGeometries(parts, false);
  const mesh = new THREE.Mesh(geo, streetMat());
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  mesh.userData.noOutline = true;   // an outlined road grid reads as a net
  return mesh;
}

/** Kerb and pavement running alongside the carriageway. */
export function buildKerb(M, { length = 48 } = {}) {
  const g = new THREE.Group();
  const parts = [];
  parts.push(tint(box(0.3, 0.26, length, 0, 0.11, length / 2), 0xb9b3a6));   // kerb stone
  parts.push(tint(box(2.4, 0.22, length, 1.3, 0.09, length / 2), 0x97927f));  // pavement
  const mesh = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(parts, false), streetMat());
  mesh.receiveShadow = true;
  g.add(mesh);
  return g;
}

export const STREET = { buildStreetTile, buildKerb };
