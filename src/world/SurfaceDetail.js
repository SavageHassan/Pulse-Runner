import * as THREE from 'three';

/**
 * Brick, plaster and worn asphalt for materials that only carry a flat colour.
 *
 * One tiling texture holds every pattern and is projected along the dominant
 * axis, so merged buildings need no UVs and no extra draw calls. Each pattern
 * also drives roughness and a small bump, which is what makes low sun pick out
 * the surface instead of leaving a clean plastic face.
 */
const SIZE = 512;
const TILE_M = 4;   // metres covered by one repeat

/** Added to road positions so the pattern stays put when the world is re-centred. */
export const surfaceOrigin = new THREE.Vector2();

/** 0 by day, 1 at night: how brightly occupied rooms shine. */
export const nightGlow = { value: 0 };

/** Red-channel offsets StaticBake adds to a pane's colour; the shader takes them off again. */
export const ROOM = { lit: 4, night: 8, curtain: 12 };

/** Makes glass baked with a ROOM offset light up as the sky darkens. */
function litRooms(shader) {
  shader.uniforms.uNight = nightGlow;
  shader.vertexShader = `varying float vRoom; varying vec3 vRoomPos;\n${shader.vertexShader}`
    .replace('#include <color_vertex>', `#include <color_vertex>
      vRoom = floor((vColor.r + 2.0) / 4.0);
      vColor.r -= vRoom * 4.0;`)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n vRoomPos = position;');
  shader.fragmentShader = `uniform float uNight; varying float vRoom; varying vec3 vRoomPos;\n${shader.fragmentShader}`
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      if (vRoom > 0.5) {
        // A curtain wall is many rooms: light it in 1.2 m bays with dark mullions between
        vec2 grid = vec2(vRoomPos.x + vRoomPos.z, vRoomPos.y) * vec2(0.83, 0.57), cell = floor(grid), f = abs(fract(grid) - 0.5);
        float h = fract(sin(dot(cell, vec2(12.98, 78.23))) * 43758.5);
        float on = vRoom < 2.5 ? 1.0 : step(0.60, h) * step(max(f.x, f.y), 0.43);
        totalEmissiveRadiance += mix(vec3(1.0, 0.46, 0.13), vec3(0.9, 0.62, 0.34), h) * (on * uNight * (0.28 + 0.34 * h));
      }`);
}

export function glassRooms(mat) {
  mat.onBeforeCompile = litRooms;
  mat.customProgramCacheKey = () => 'rooms';
  return mat;
}

function lattice(x, y, period, seed) {
  const s = Math.sin((x % period) * 127.1 + (y % period) * 311.7 + seed * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Tileable value noise, 0..1. `period` is lattice cells per tile. */
export function tileNoise(u, v, period, seed) {
  const x = u * period, y = v * period;
  const xi = Math.floor(x), yi = Math.floor(y);
  let fx = x - xi, fy = y - yi;
  fx *= fx * (3 - 2 * fx); fy *= fy * (3 - 2 * fy);
  const a = lattice(xi, yi, period, seed), b = lattice(xi + 1, yi, period, seed);
  const c = lattice(xi, yi + 1, period, seed), d = lattice(xi + 1, yi + 1, period, seed);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

let texture = null;
/** R plaster grain, G brick, B broad stains, A cracks. */
function detailTexture() {
  if (texture) return texture;
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let j = 0; j < SIZE; j++) {
    for (let i = 0; i < SIZE; i++) {
      const u = i / SIZE, v = j / SIZE;
      const broad = tileNoise(u, v, 4, 1) * 0.55 + tileNoise(u, v, 9, 2) * 0.3 + tileNoise(u, v, 23, 3) * 0.15;
      const fine = tileNoise(u, v, 64, 4) * 0.5 + tileNoise(u, v, 170, 5) * 0.5;
      const row = Math.floor(v * 40);
      const bx = u * 16 + (row % 2) * 0.5;
      const fu = bx - Math.floor(bx), fv = v * 40 - row;
      const inside = Math.min(Math.min(fu, 1 - fu) * 2.5, Math.min(fv, 1 - fv)) > 0.09;
      const brick = inside ? 0.55 + 0.35 * lattice(Math.floor(bx) % 16, row, 97, 6) + 0.10 * fine : 0.12 + 0.12 * fine;
      const ridge = Math.abs(tileNoise(u, v, 5, 7) * 0.7 + tileNoise(u, v, 17, 8) * 0.3 - 0.5);
      const k = (j * SIZE + i) * 4;
      data[k] = 255 * (0.65 * fine + 0.35 * broad);
      data[k + 1] = 255 * brick;
      data[k + 2] = 255 * broad;
      data[k + 3] = 255 * Math.max(0, 1 - ridge * 90);
    }
  }
  texture = new THREE.DataTexture(data, SIZE, SIZE);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

const WALL = /* glsl */`
  vec3 sdN = abs(vSdNormal);
  vec2 sdUv = sdN.y > 0.6 ? vSdPos.xz : (sdN.x > sdN.z ? vSdPos.zy : vSdPos.xy);
  vec4 sdT = texture2D(tSurface, sdUv / ${TILE_M.toFixed(1)});
  vec4 sdB = texture2D(tSurface, sdUv * vec2(0.09, 0.03) + 0.37);
  float sdWall = 1.0 - step(0.6, sdN.y);
  // Red-brown paint is brick; everything paler is plaster, and yellow or pink is a kite or a cart
  float sdBrick = sdWall * smoothstep(3.0, 3.5, diffuseColor.r / max(diffuseColor.b, 0.01)) * step(0.12, diffuseColor.r)
    * step(diffuseColor.g, diffuseColor.b * 2.8) * step(diffuseColor.b, diffuseColor.g * 1.15);
  diffuseColor.rgb *= mix(0.80 + 0.36 * sdT.r, 0.42 + 0.92 * sdT.g, sdBrick);
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.66, 0.62, 0.57), sdWall * smoothstep(0.50, 0.78, sdB.b));
  float sdHeight = mix(sdT.r * 0.006, sdT.g * 0.014, sdBrick);
  float sdRough = 1.06 - 0.16 * sdT.r;
`;

const ROAD = /* glsl */`
  vec2 sdUv = vSdPos.xz;
  vec4 sdT = texture2D(tSurface, sdUv / 1.7);
  vec4 sdB = texture2D(tSurface, sdUv * vec2(0.075, 0.032));
  float sdDamp = smoothstep(0.52, 0.66, sdB.b);
  diffuseColor.rgb *= (0.70 + 0.52 * sdT.r) * (1.0 - 0.38 * sdDamp);
  diffuseColor.rgb *= 1.0 - 0.35 * sdB.a * (1.0 - sdDamp);
  float sdHeight = sdT.r * 0.010 * (1.0 - 0.85 * sdDamp);
  float sdRough = mix(1.12, 0.46, sdDamp);
`;

export function surfaceDetail(mat, kind = 'wall') {
  const road = kind === 'road';
  mat.onBeforeCompile = (shader) => {
    if (!road) litRooms(shader);
    shader.uniforms.tSurface = { value: detailTexture() };
    shader.uniforms.uSdOrigin = { value: surfaceOrigin };
    shader.vertexShader = `uniform vec2 uSdOrigin; varying vec3 vSdPos; varying vec3 vSdNormal;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vSdNormal = normal;
        vSdPos = position;
        ${road ? `#ifdef USE_INSTANCING
          vSdPos = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
        #else
          vSdPos = (modelMatrix * vec4(position, 1.0)).xyz;
        #endif
        vSdPos.xz += uSdOrigin;` : ''}`);
    shader.fragmentShader = `uniform sampler2D tSurface; varying vec3 vSdPos; varying vec3 vSdNormal;\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>\n${road ? ROAD : WALL}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = clamp(roughnessFactor * sdRough, 0.05, 1.0);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1) * faceDirection;
          // Fades out before the bump gets smaller than a pixel and sparkles
          float amt = 1.0 - smoothstep(14.0, 42.0, length(vViewPosition));
          vec3 grad = sign(det) * (dFdx(sdHeight) * r1 + dFdy(sdHeight) * r2) * amt;
          normal = normalize(abs(det) * normal - grad);
        }`);
  };
  mat.customProgramCacheKey = () => `surface-${kind}`;
  return mat;
}
