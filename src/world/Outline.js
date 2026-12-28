import * as THREE from 'three';

/**
 * Inverted-hull ink outlines.
 *
 * Bold outlines are the single clearest marker of the stylised mobile-runner
 * look (Subway Surfers and its peers all use them): they turn flat untextured
 * facets into drawn shapes and make a silhouette readable at phone scale.
 *
 * This is geometry, not a screen-space effect. The screen-space route was
 * tried first and is a trap here: attaching a depth texture to EffectComposer's
 * ping-pong targets means sampling a texture that is also attached to the
 * bound framebuffer, which is a feedback loop — GL_INVALID_OPERATION and a
 * black screen.
 *
 * Outlines are applied only to the things the player must read — characters,
 * obstacles, pickups — and never to buildings or ground, which would double
 * the scene's draw calls for no gameplay benefit.
 */

const DEFAULT_COLOR = 0x171009;

/**
 * Average normals across vertices that share a position.
 *
 * A hard-surface model splits vertices at every crease so each face keeps its
 * own normal. Extruding along those split normals tears the hull apart at
 * every edge — the character came out wrapped in black spikes. Averaging per
 * position gives one continuous direction per corner, so the hull expands as a
 * single shell. Computed once per geometry and cached on it.
 */
function ensureSmoothNormals(geometry) {
  if (geometry.getAttribute('aOutlineNormal')) return true;
  const pos = geometry.getAttribute('position');
  const nor = geometry.getAttribute('normal');
  if (!pos || !nor) return false;

  const sums = new Map();
  // Fast integer-quantised numeric hash avoids allocating millions of strings
  const keyAt = (i) => {
    const qx = Math.round(pos.getX(i) * 500) & 0x1fffff;
    const qy = Math.round(pos.getY(i) * 500) & 0x1fffff;
    const qz = Math.round(pos.getZ(i) * 500) & 0x1fffff;
    return (qx * 73856093) ^ (qy * 19349663) ^ (qz * 83492791);
  };

  for (let i = 0; i < pos.count; i++) {
    const k = keyAt(i);
    let e = sums.get(k);
    if (!e) { e = [0, 0, 0]; sums.set(k, e); }
    e[0] += nor.getX(i);
    e[1] += nor.getY(i);
    e[2] += nor.getZ(i);
  }

  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const e = sums.get(keyAt(i));
    const len = Math.hypot(e[0], e[1], e[2]) || 1;
    out[i * 3] = e[0] / len;
    out[i * 3 + 1] = e[1] / len;
    out[i * 3 + 2] = e[2] / len;
  }
  geometry.setAttribute('aOutlineNormal', new THREE.BufferAttribute(out, 3));
  return true;
}

/** Outline materials are shared per (colour, thickness) pair. */
export const outlineMaterials = new Map();

function outlineMaterial(color, thickness) {
  const key = `${color}:${thickness}`;
  if (outlineMaterials.has(key)) return outlineMaterials.get(key);

  const mat = new THREE.MeshBasicMaterial({
    color,
    side: THREE.BackSide,
    fog: true
  });
  // Push each vertex out along its smoothed normal.
  //
  // `objectNormal` is not available here: MeshBasicMaterial only defines it
  // when something (an env map, say) asks for normals, so referencing it fails
  // to compile. We supply our own averaged attribute instead.
  //
  // The offset is applied at <begin_vertex>, before <skinning_vertex>, so on a
  // skinned mesh the expanded hull is deformed by the skeleton exactly like
  // the body it wraps.
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uThickness = { value: thickness };
    shader.vertexShader = `uniform float uThickness;
      attribute vec3 aOutlineNormal;
      ${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       transformed += aOutlineNormal * uThickness;`
    );
  };
  // Thickness is a uniform, so every outline can share one compiled program
  mat.customProgramCacheKey = () => 'outline';
  outlineMaterials.set(key, mat);
  return mat;
}

/**
 * Add outline hulls to every mesh under `root`.
 *
 * Thickness is a *ratio of each mesh's own radius*, not a world distance. The
 * hull is extruded in the mesh's local space, and local units vary wildly —
 * a glTF character's bind space is nothing like a hand-built box's — so a
 * fixed value swallowed the character in black while being invisible
 * elsewhere. A ratio self-scales for any mesh in any units.
 *
 * @param {THREE.Object3D} root
 * @param {{ratio?:number, color?:number}} opts
 * @returns {number} how many hulls were added
 */
export function addOutline(root, { ratio = 0.035, color = DEFAULT_COLOR } = {}) {
  const targets = [];
  root.traverse((o) => {
    if (!o.isMesh || o.userData.isOutline || o.userData.noOutline) return;
    if (!o.geometry?.attributes?.normal) return;    // nothing to extrude along
    if (!ensureSmoothNormals(o.geometry)) return;
    targets.push(o);
  });

  for (const mesh of targets) {
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    const radius = mesh.geometry.boundingSphere?.radius || 1;
    // Skip tiny fasteners/trim details so outlines stay bold and draw calls stay lean
    if (!mesh.isSkinnedMesh && radius < 0.08) continue;
    // Quantised so similarly sized meshes keep sharing one material.
    const thickness = Math.max(0.0005, Number((radius * ratio).toPrecision(2)));
    const mat = outlineMaterial(color, thickness);
    let hull;
    if (mesh.isSkinnedMesh) {
      hull = new THREE.SkinnedMesh(mesh.geometry, mat);
      hull.bind(mesh.skeleton, mesh.bindMatrix);
    } else {
      hull = new THREE.Mesh(mesh.geometry, mat);
    }
    hull.userData.isOutline = true;
    hull.castShadow = false;
    hull.receiveShadow = false;
    hull.frustumCulled = mesh.frustumCulled;
    hull.renderOrder = (mesh.renderOrder || 0) - 1;
    // Parented to the mesh with an identity transform, so it tracks every
    // move, pool reuse and animation without any per-frame bookkeeping.
    mesh.add(hull);
  }
  return targets.length;
}

export function disposeOutlines() {
  for (const m of outlineMaterials.values()) m.dispose();
  outlineMaterials.clear();
}
