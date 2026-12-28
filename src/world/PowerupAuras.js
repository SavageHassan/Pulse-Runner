import * as THREE from 'three';
import { HILL_GLSL, flipUniform, hillUniform } from './Hills.js';

const RIM_VERT_UNIFORMS = `
uniform vec3 uAuraColor;
uniform vec3 uAuraColor2;
uniform float uAuraStrength;
uniform float uAuraTime;
`;

const RIM_EMISSIVE_INJECT = `
#include <emissivemap_fragment>
if (uAuraStrength > 0.001) {
  vec3 auraV = normalize(vViewPosition);
  float auraRim = pow(clamp(1.0 - abs(dot(normalize(normal), auraV)), 0.0, 1.0), 2.1);
  float auraWave = 0.76 + 0.24 * sin(uAuraTime * 8.5 + vViewPosition.y * 5.0);
  vec3 auraMix = mix(uAuraColor, uAuraColor2, 0.5 + 0.5 * sin(uAuraTime * 5.2 - vViewPosition.y * 4.2));
  totalEmissiveRadiance += auraMix * auraRim * auraWave * uAuraStrength;
}
`;

export function createCharacterRimUniforms() {
  return {
    uAuraColor: { value: new THREE.Color(0x000000) },
    uAuraColor2: { value: new THREE.Color(0x000000) },
    uAuraStrength: { value: 0 },
    uAuraTime: { value: 0 }
  };
}

export function attachCharacterRimAura(mat, uniforms) {
  if (!mat || mat.isMeshBasicMaterial || mat.userData._rimAttached) return;
  mat.userData._rimAttached = true;
  const prevCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);
    shader.uniforms.uAuraColor = uniforms.uAuraColor;
    shader.uniforms.uAuraColor2 = uniforms.uAuraColor2;
    shader.uniforms.uAuraStrength = uniforms.uAuraStrength;
    shader.uniforms.uAuraTime = uniforms.uAuraTime;
    shader.fragmentShader = `${RIM_VERT_UNIFORMS}\n${shader.fragmentShader}`.replace(
      '#include <emissivemap_fragment>',
      RIM_EMISSIVE_INJECT
    );
  };
  mat.customProgramCacheKey = () => 'rumi-power-rim-v1';
}

export function buildFresnelAuraMat({
  color = 0x38bdf8,
  color2 = 0x93c5fd,
  power = 2.3,
  opacity = 0.78,
  scanFreq = 22.0,
  fadeEnds = false,
  side = THREE.FrontSide
} = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uHills: hillUniform,
      uFlip: flipUniform,
      uColor: { value: new THREE.Color(color) },
      uColor2: { value: new THREE.Color(color2) },
      uTime: { value: 0 },
      uOpacity: { value: opacity },
      uPower: { value: power },
      uScanFreq: { value: scanFreq },
      uFadeEnds: { value: fadeEnds ? 1.0 : 0.0 }
    },
    vertexShader: `${HILL_GLSL}
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vNormalView = normalize(normalMatrix * normal);
        vec4 at = modelMatrix * vec4(position, 1.0);
        at.y = at.y * (1.0 - 2.0 * uFlip[0]) + hillY(at.z);
        vec4 mv = viewMatrix * at;
        vViewPos = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform vec3 uColor2;
      uniform float uTime;
      uniform float uOpacity;
      uniform float uPower;
      uniform float uScanFreq;
      uniform float uFadeEnds;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec2 vUv;
      void main() {
        vec3 V = normalize(vViewPos);
        vec3 N = normalize(vNormalView);
        float rim = pow(clamp(1.0 - abs(dot(N, V)), 0.0, 1.0), uPower);
        float scan = 0.74 + 0.26 * sin(vUv.y * uScanFreq - uTime * 9.0 + sin(vUv.x * 12.0 + uTime * 3.2) * 1.1);
        float endMask = mix(1.0, smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.72, vUv.y), uFadeEnds);
        vec3 col = mix(uColor, uColor2, 0.5 + 0.5 * sin(uTime * 4.5 + vUv.y * 6.0));
        float alpha = clamp((rim * 0.94 + 0.04) * scan * endMask * uOpacity, 0.0, 0.94);
        gl_FragColor = vec4(col * (1.05 + rim * 0.65), alpha);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side
  });
}

let cachedDoubleTex = null;
export function getDoubleBadgeTex() {
  if (cachedDoubleTex) return cachedDoubleTex;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const cx = 128;
  const cy = 128;

  // Soft outer golden starburst halo
  const glow = ctx.createRadialGradient(cx, cy, 18, cx, cy, 122);
  glow.addColorStop(0, 'rgba(255, 240, 140, 0.95)');
  glow.addColorStop(0.45, 'rgba(255, 200, 20, 0.52)');
  glow.addColorStop(0.8, 'rgba(245, 158, 11, 0.14)');
  glow.addColorStop(1, 'rgba(245, 158, 11, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 256, 256);

  // Medallion core disc
  ctx.beginPath();
  ctx.arc(cx, cy, 74, 0, Math.PI * 2);
  const disc = ctx.createLinearGradient(0, 44, 0, 212);
  disc.addColorStop(0, '#fef08a');
  disc.addColorStop(0.5, '#f59e0b');
  disc.addColorStop(1, '#b45309');
  ctx.fillStyle = disc;
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = '#fffbeb';
  ctx.stroke();

  // Crisp bold "×2" emblem
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 92px system-ui, -apple-system, sans-serif';
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#451a03';
  ctx.strokeText('×2', cx, cy + 4);
  ctx.fillStyle = '#fffbeb';
  ctx.fillText('×2', cx, cy + 4);

  cachedDoubleTex = new THREE.CanvasTexture(c);
  cachedDoubleTex.colorSpace = THREE.SRGBColorSpace;
  return cachedDoubleTex;
}

const markFX = (o) => {
  o.userData.noOutline = true;
  o.castShadow = false;
  o.receiveShadow = false;
  return o;
};

/** 1. Coin Magnet Pure Electromagnetic Force-Field Aura (no floating prop on character) */
export function buildMagnetFieldAura() {
  const group = new THREE.Group();

  // Translucent Fresnel cyan-teal body aura shell around the runner
  const shellMat = buildFresnelAuraMat({
    color: 0x22d3ee,
    color2: 0x2dd4bf,
    power: 2.8,
    opacity: 0.48,
    scanFreq: 22.0
  });
  const shell = markFX(new THREE.Mesh(new THREE.SphereGeometry(0.68, 22, 16), shellMat));
  shell.scale.set(0.90, 1.30, 0.90);
  shell.position.set(0, 0.92, 0);
  group.add(shell);

  // 3 staggered expanding electromagnetic pulse rings (classic Subway Surfers wave aura)
  const pulseRings = [];
  for (let i = 0; i < 3; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: i % 2 === 0 ? 0x22d3ee : 0x5eead4,
      transparent: true,
      opacity: 0.80,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const ring = markFX(new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.025, 8, 32), mat));
    ring.rotation.x = Math.PI / 2 - 0.24;
    ring.position.set(0, 0.96, 0);
    group.add(ring);
    pulseRings.push(ring);
  }

  // 3 orbiting magnetic flux arcs circling the runner
  const arcMatA = new THREE.MeshBasicMaterial({
    color: 0x38bdf8, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const arcMatB = new THREE.MeshBasicMaterial({
    color: 0xfde047, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const arcMatC = new THREE.MeshBasicMaterial({
    color: 0x2dd4bf, transparent: true, opacity: 0.82, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const orbitArcA = markFX(new THREE.Mesh(new THREE.TorusGeometry(0.70, 0.017, 8, 24, Math.PI * 0.85), arcMatA));
  orbitArcA.rotation.set(0.95, 0.2, 0);
  orbitArcA.position.set(0, 0.98, 0);
  const orbitArcB = markFX(new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.015, 8, 24, Math.PI * 0.85), arcMatB));
  orbitArcB.rotation.set(-0.85, -0.3, Math.PI);
  orbitArcB.position.set(0, 0.94, 0);
  const orbitArcC = markFX(new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.014, 8, 24, Math.PI * 0.72), arcMatC));
  orbitArcC.rotation.set(0.28, 1.15, Math.PI * 0.5);
  orbitArcC.position.set(0, 1.02, 0);
  group.add(orbitArcA, orbitArcB, orbitArcC);

  group.visible = false;
  return {
    group,
    update(now, dt) {
      shellMat.uniforms.uTime.value = now;
      for (let i = 0; i < pulseRings.length; i++) {
        const phase = (now * 1.45 + i / pulseRings.length) % 1;
        const sc = 0.48 + phase * 1.18;
        pulseRings[i].scale.setScalar(sc);
        pulseRings[i].position.y = 0.88 + phase * 0.16;
        pulseRings[i].material.opacity = (1 - phase) * (1 - phase) * 0.82;
      }
      orbitArcA.rotation.z += dt * 3.8;
      orbitArcB.rotation.z -= dt * 3.2;
      orbitArcC.rotation.z += dt * 2.6;
    }
  };
}

/** 2. 2x Multiplier Golden Aura + Floating "×2" Hologram Medallion */
export function buildDoubleMultiplierAura() {
  const group = new THREE.Group();

  // Golden Fresnel shimmer envelope
  const shellMat = buildFresnelAuraMat({
    color: 0xffd400,
    color2: 0xf59e0b,
    power: 3.1,
    opacity: 0.38,
    scanFreq: 18.0
  });
  const shell = markFX(new THREE.Mesh(new THREE.SphereGeometry(0.64, 20, 14), shellMat));
  shell.scale.set(0.88, 1.28, 0.88);
  shell.position.set(0, 0.92, 0);
  group.add(shell);

  // Floating "×2" Hologram Badge beside left shoulder (rotated PI on Y so chase camera reads "×2" upright, never mirrored!)
  const badgeGroup = new THREE.Group();
  badgeGroup.position.set(0.45, 1.54, 0.08);
  const badgeMat = new THREE.MeshBasicMaterial({
    map: getDoubleBadgeTex(),
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const badgePlane = markFX(new THREE.Mesh(new THREE.PlaneGeometry(0.48, 0.48), badgeMat));
  badgePlane.rotation.y = Math.PI;
  const badgeHaloMat = new THREE.MeshBasicMaterial({
    color: 0xffd400, transparent: true, opacity: 0.82, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const badgeHalo = markFX(new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.013, 8, 24), badgeHaloMat));
  badgeGroup.add(badgePlane, badgeHalo);
  group.add(badgeGroup);

  // 2 rising golden multiplier halo rings around runner
  const risingRings = [];
  for (let i = 0; i < 2; i++) {
    const rMat = new THREE.MeshBasicMaterial({
      color: 0xffd400, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false
    });
    const r = markFX(new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.019, 8, 28), rMat));
    r.rotation.x = Math.PI / 2;
    group.add(r);
    risingRings.push(r);
  }

  group.visible = false;
  return {
    group,
    update(now, dt) {
      shellMat.uniforms.uTime.value = now;
      badgeGroup.position.y = 1.54 + Math.sin(now * 4.4) * 0.06;
      badgePlane.rotation.y = Math.PI + Math.sin(now * 2.2) * 0.22;
      badgeHalo.rotation.z += dt * 3.0;
      badgeHalo.rotation.x = Math.sin(now * 2.6) * 0.35;
      for (let i = 0; i < risingRings.length; i++) {
        const phase = (now * 0.95 + i * 0.5) % 1;
        risingRings[i].position.y = 0.25 + phase * 1.45;
        const sc = 1.05 - phase * 0.28;
        risingRings[i].scale.setScalar(sc);
        risingRings[i].material.opacity = Math.sin(phase * Math.PI) * 0.78;
      }
    }
  };
}

/** 3. Super Sneakers Anti-Gravity Lime/Cyan Foot & Leg Spring Aura */
export function buildSneakerFieldAura() {
  const group = new THREE.Group();

  // Translucent kinetic lime-cyan aura around ankles/boots
  const footShellMat = buildFresnelAuraMat({
    color: 0xa3e635,
    color2: 0x22d3ee,
    power: 2.3,
    opacity: 0.56,
    scanFreq: 24.0
  });
  const footShell = markFX(new THREE.Mesh(new THREE.SphereGeometry(0.46, 18, 12), footShellMat));
  footShell.scale.set(0.95, 0.72, 0.95);
  footShell.position.set(0, 0.36, 0);
  group.add(footShell);

  const rings = [];
  for (let i = 0; i < 2; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: i === 0 ? 0xa3e635 : 0x22d3ee,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const r = markFX(new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.028, 8, 28), mat));
    r.rotation.x = Math.PI / 2;
    group.add(r);
    rings.push(r);
  }

  // Upward kinetic spring jump shockwave disc under feet
  const jumpWaveMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee, transparent: true, opacity: 0.82, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const jumpWave = markFX(new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.032, 8, 28), jumpWaveMat));
  jumpWave.rotation.x = Math.PI / 2;
  jumpWave.position.y = 0.08;
  group.add(jumpWave);

  group.visible = false;
  return {
    group,
    update(now, dt, { inAir = false, vy = 0 } = {}) {
      footShellMat.uniforms.uTime.value = now;
      const rate = inAir ? 2.1 : 1.25;
      for (let i = 0; i < rings.length; i++) {
        const phase = (now * rate + i * 0.5) % 1;
        rings[i].position.y = 0.10 + phase * (inAir ? 0.96 : 0.62);
        rings[i].scale.setScalar(0.85 + phase * 0.50);
        rings[i].material.opacity = (1 - phase) * (inAir ? 0.90 : 0.72);
      }
      if (inAir && vy > 0) {
        const jp = (now * 2.8) % 1;
        jumpWave.visible = true;
        jumpWave.scale.setScalar(0.55 + jp * 1.15);
        jumpWave.material.opacity = (1 - jp) * 0.88;
      } else {
        jumpWave.visible = false;
      }
    }
  };
}

/** 4. Sheesh Mahal Flying Carpet Iridescent Mirror-Magic Slipstream & Starlight Wake Rings */
export function buildJetpackFlightAura() {
  const group = new THREE.Group();

  const coneMat = buildFresnelAuraMat({
    color: 0xe879f9,
    color2: 0x38bdf8,
    power: 1.75,
    opacity: 0.56,
    scanFreq: 28.0,
    fadeEnds: true,
    side: THREE.DoubleSide
  });
  const slipCone = markFX(new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.88, 1.50, 22, 1, true), coneMat));
  slipCone.position.set(0, 0.88, 0.02);
  slipCone.rotation.x = 0.24;
  group.add(slipCone);

  const wakeRings = [];
  for (let i = 0; i < 3; i++) {
    const rMat = new THREE.MeshBasicMaterial({
      color: i === 0 ? 0xfacc15 : (i === 1 ? 0x38bdf8 : 0xe879f9),
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const r = markFX(new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.022, 8, 28), rMat));
    r.rotation.x = Math.PI / 2 + 0.14;
    group.add(r);
    wakeRings.push(r);
  }

  group.visible = false;
  return {
    group,
    update(now) {
      coneMat.uniforms.uTime.value = now * 1.5;
      for (let i = 0; i < wakeRings.length; i++) {
        const phase = (now * 2.1 + i / wakeRings.length) % 1;
        wakeRings[i].position.set(0, 0.22 - phase * 0.42, 0.05 - phase * 0.65);
        wakeRings[i].scale.setScalar(0.66 + phase * 0.85);
        wakeRings[i].material.opacity = Math.sin(phase * Math.PI) * 0.82;
      }
    }
  };
}

/** 5. Street Shield Vivid Fresnel Protective Barrier Dome */
export function buildShieldEnergyDome() {
  const group = new THREE.Group();

  const domeMat = buildFresnelAuraMat({
    color: 0x38bdf8,
    color2: 0x93c5fd,
    power: 2.0,
    opacity: 0.84,
    scanFreq: 28.0
  });
  const dome = markFX(new THREE.Mesh(new THREE.SphereGeometry(0.95, 26, 20), domeMat));
  group.add(dome);

  const ringMatA = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const ringMatB = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe, transparent: true, opacity: 0.68, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const ringA = markFX(new THREE.Mesh(new THREE.TorusGeometry(0.96, 0.020, 8, 36), ringMatA));
  ringA.rotation.x = Math.PI / 2.2;
  const ringB = markFX(new THREE.Mesh(new THREE.TorusGeometry(0.94, 0.016, 8, 36), ringMatB));
  ringB.rotation.set(-Math.PI / 3, 0.5, 0);
  const ringC = markFX(new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.014, 8, 36), ringMatA));
  ringC.rotation.set(Math.PI / 3, -0.6, 0);
  group.add(ringA, ringB, ringC);
  group.position.set(0, 0.90, 0);

  group.visible = false;
  return {
    group,
    update(now, dt) {
      domeMat.uniforms.uTime.value = now;
      ringA.rotation.z += dt * 3.0;
      ringB.rotation.z -= dt * 2.4;
      ringB.rotation.y += dt * 1.6;
      ringC.rotation.y -= dt * 2.2;
      const pulse = 1 + Math.sin(now * 5.0) * 0.025;
      group.scale.setScalar(pulse);
    }
  };
}

/** 6. Lahore Express / Rush Blazing Solar Speed-Cone Aura */
export function buildBoostSpeedAura() {
  const group = new THREE.Group();

  const coneMat = buildFresnelAuraMat({
    color: 0xfbbf24,
    color2: 0xff5722,
    power: 1.85,
    opacity: 0.55,
    scanFreq: 30.0,
    fadeEnds: true,
    side: THREE.DoubleSide
  });
  const speedCone = markFX(new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.86, 1.62, 22, 1, true), coneMat));
  speedCone.rotation.x = Math.PI / 2 - 0.14;
  speedCone.position.set(0, 0.95, 0.06);
  group.add(speedCone);

  const rings = [];
  for (let i = 0; i < 4; i++) {
    const rMat = new THREE.MeshBasicMaterial({
      color: i % 2 === 0 ? 0xfbbf24 : 0xff6b00,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const r = markFX(new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.020, 8, 28), rMat));
    r.position.set(0, 0.92, 0.35 - i * 0.25);
    group.add(r);
    rings.push(r);
  }

  group.visible = false;
  return {
    group,
    update(now, dt) {
      coneMat.uniforms.uTime.value = now * 1.8;
      for (let i = 0; i < rings.length; i++) {
        const phase = (now * 2.8 + i / rings.length) % 1;
        rings[i].position.z = 0.42 - phase * 1.25;
        rings[i].scale.setScalar(0.55 + phase * 0.72);
        rings[i].rotation.z += dt * (i % 2 === 0 ? 4.5 : -4.5);
        rings[i].material.opacity = Math.sin(phase * Math.PI) * 0.78;
      }
    }
  };
}

/** 7. Rickshaw Rush Emerald-Gold Turbo Ramming Bumper & Underglow */
export function buildRickshawRushAura() {
  const group = new THREE.Group();

  const bumperMat = new THREE.MeshBasicMaterial({
    color: 0x22c55e, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const bumperGoldMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false
  });
  // Curved forward ramming shockwave arc protecting the rickshaw nose
  const arcA = markFX(new THREE.Mesh(new THREE.TorusGeometry(0.60, 0.026, 8, 24, Math.PI * 0.92), bumperMat));
  arcA.rotation.set(Math.PI / 2, 0, Math.PI * 0.04);
  arcA.position.set(0, 0.34, 0.48);

  const arcB = markFX(new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.018, 8, 24, Math.PI * 0.88), bumperGoldMat));
  arcB.rotation.set(Math.PI / 2, 0, Math.PI * 0.06);
  arcB.position.set(0, 0.34, 0.54);

  // Subtle emerald street underglow ellipse beneath the wheels
  const underMat = new THREE.MeshBasicMaterial({
    color: 0x22c55e, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const under = markFX(new THREE.Mesh(new THREE.CircleGeometry(0.84, 24), underMat));
  under.rotation.x = -Math.PI / 2;
  under.scale.set(0.85, 1.38, 1);
  under.position.set(0, 0.04, 0.04);

  group.add(arcA, arcB, under);
  group.visible = false;
  return {
    group,
    update(now) {
      const p = 0.96 + Math.sin(now * 10) * 0.06;
      arcA.scale.setScalar(p);
      arcB.scale.setScalar(1.02 + Math.cos(now * 10) * 0.07);
      underMat.opacity = 0.28 + Math.sin(now * 8) * 0.08;
    }
  };
}

/** 8. Lahore Street Cycle Crimson-Gold Parkour Kinetic Ring & Slipstream Arcs */
export function buildCycleParkourAura() {
  const group = new THREE.Group();

  const arcMatA = new THREE.MeshBasicMaterial({
    color: 0xf43f5e, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const arcMatB = new THREE.MeshBasicMaterial({
    color: 0xfacc15, transparent: true, opacity: 0.74, blending: THREE.AdditiveBlending, depthWrite: false
  });

  // Expanding parkour hop wave ring under bicycle tires
  const hopRings = [];
  for (let i = 0; i < 2; i++) {
    const mat = i === 0 ? arcMatA.clone() : arcMatB.clone();
    const r = markFX(new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.022, 8, 28), mat));
    r.rotation.x = Math.PI / 2;
    r.position.set(0, 0.08, 0);
    group.add(r);
    hopRings.push(r);
  }

  // Twin swept aerodynamic side speed fins flanking the bicycle frame
  const finL = markFX(new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.015, 8, 22, Math.PI * 0.65), arcMatA));
  finL.rotation.set(0.18, Math.PI / 2, -0.35);
  finL.position.set(-0.22, 0.42, 0.02);
  const finR = markFX(new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.015, 8, 22, Math.PI * 0.65), arcMatB));
  finR.rotation.set(0.18, -Math.PI / 2, 0.35);
  finR.position.set(0.22, 0.42, 0.02);
  group.add(finL, finR);

  group.visible = false;
  return {
    group,
    update(now, dt, { inAir = false } = {}) {
      const rate = inAir ? 2.4 : 1.35;
      for (let i = 0; i < hopRings.length; i++) {
        const phase = (now * rate + i * 0.5) % 1;
        hopRings[i].scale.setScalar(0.65 + phase * 0.85);
        hopRings[i].position.y = 0.05 + phase * (inAir ? 0.55 : 0.22);
        hopRings[i].material.opacity = (1 - phase) * (inAir ? 0.86 : 0.55);
      }
      finL.rotation.x = 0.18 + Math.sin(now * 8) * 0.08;
      finR.rotation.x = 0.18 - Math.sin(now * 8) * 0.08;
    }
  };
}

