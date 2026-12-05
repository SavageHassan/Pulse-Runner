import * as THREE from 'three';

/**
 * Subway Surfers-style GLSL Curved-World Shader System.
 *
 * Bends distant geometry gently downward over the horizon and subtly banks left
 * and right as the player runs — turning a rigid flat 3D corridor into a lively,
 * miniature-planet mobile runner perspective without altering physics or collision!
 */

export const CURVE_UNIFORMS = {
  uCurvePlayerZ: { value: 0 },
  uCurveX: { value: 0.00055 },   // gentle horizontal bend (oscillates smoothly as you run)
  uCurveY: { value: -0.00048 }   // classic Subway Surfers horizon drop-off
};

const patched = new WeakSet();

/**
 * Inject the GLSL world-curvature vertex displacement into any Three.js material.
 * Safe to call repeatedly; each material is patched at most once.
 */
export function applyWorldCurve(mat) {
  if (!mat || patched.has(mat)) return mat;
  if (Array.isArray(mat)) { mat.forEach(applyWorldCurve); return mat; }
  if (!mat.isMaterial || mat.isShaderMaterial) return mat;
  patched.add(mat);

  const prevCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);
    shader.uniforms.uCurvePlayerZ = CURVE_UNIFORMS.uCurvePlayerZ;
    shader.uniforms.uCurveX = CURVE_UNIFORMS.uCurveX;
    shader.uniforms.uCurveY = CURVE_UNIFORMS.uCurveY;

    shader.vertexShader =
      `uniform float uCurvePlayerZ;\nuniform float uCurveX;\nuniform float uCurveY;\n` +
      shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `
      vec4 mvPosition = vec4( transformed, 1.0 );
      #ifdef USE_BATCHING
        mvPosition = batchingMatrix * mvPosition;
      #endif
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
      #endif
      vec4 worldPos = modelMatrix * mvPosition;
      float dzCurve = max(0.0, worldPos.z - uCurvePlayerZ);
      float dz2 = dzCurve * dzCurve;
      worldPos.x += dz2 * uCurveX;
      worldPos.y += dz2 * uCurveY;
      mvPosition = viewMatrix * worldPos;
      gl_Position = projectionMatrix * mvPosition;
      `
    );
  };
  mat.customProgramCacheKey = () => 'lahore_curved_world_v1';
  mat.needsUpdate = true;
  return mat;
}

/** Traverse any Object3D and apply curved-world GLSL to all its meshes. */
export function curveObject(obj) {
  if (!obj) return obj;
  obj.traverse((child) => {
    if (child.isMesh && child.material) applyWorldCurve(child.material);
  });
  return obj;
}

/** Smoothly oscillate gentle road turns as the player runs through Lahore. */
export function updateWorldCurve(playerZ, time) {
  CURVE_UNIFORMS.uCurvePlayerZ.value = playerZ;
  // Gentle winding Lahore avenue bend that never breaks lane readability
  CURVE_UNIFORMS.uCurveX.value = Math.sin(playerZ * 0.0065 + time * 0.08) * 0.00085;
}
