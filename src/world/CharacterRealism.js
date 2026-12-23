import * as THREE from 'three';

/**
 * Procedural PBR Texture & Material Realism Engine for Pulse-Runner Characters.
 *
 * Uses exact 3D-spatial triangle rasterization (bind-pose XYZ -> UV) to bake
 * high-resolution Desi embroidery, color-blocked street jackets, sleeves, cuffs,
 * and modest full-coverage garments accurately onto any Ready Player Me mesh.
 */

let _maps = null;

function makeCanvas(size = 256) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return c;
}

function createMicroBumpTexture(kind) {
  const c = makeCanvas(256);
  if (!c) return null;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(256, 256);
  const d = img.data;

  let seed = kind === 'skin' ? 1337 : 4242;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const i = (y * 256 + x) * 4;
      let v = 128;
      if (kind === 'skin') {
        const fine = (rand() - 0.5) * 28;
        const wave = Math.sin(x * 0.35) * Math.cos(y * 0.35) * 10;
        v = 128 + fine + wave;
      } else if (kind === 'cloth') {
        const warp = Math.sin((x + y) * 0.9) * 22;
        const weft = Math.sin((x - y) * 0.9) * 16;
        const thread = (rand() - 0.5) * 14;
        v = 128 + warp + weft + thread;
      } else if (kind === 'fur') {
        const strand = Math.sin(x * 1.4 + Math.sin(y * 0.18) * 3.0) * 24;
        v = 128 + strand + (rand() - 0.5) * 24;
      }
      const clamped = Math.max(0, Math.min(255, Math.round(v)));
      d[i] = clamped;
      d[i + 1] = clamped;
      d[i + 2] = clamped;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(kind === 'skin' ? 6 : 8, kind === 'skin' ? 6 : 8);
  tex.needsUpdate = true;
  return tex;
}

export function getRealismMaps() {
  if (_maps) return _maps;
  _maps = {
    skinBump: createMicroBumpTexture('skin'),
    clothBump: createMicroBumpTexture('cloth'),
    furBump: createMicroBumpTexture('fur')
  };
  return _maps;
}

/**
 * Procedural sci-fi brushed-titanium & carbon-weave armor panel textures for
 * Cyber-Bot X-7 (`robot`) and Tariq Cyber Night (`cyber_night`).
 */
function createCyberArmorTextures(variant = 'robot') {
  if (typeof document === 'undefined') return null;
  const key = `cyberArmor:${variant}`;
  if (_customTexCache.has(key)) return _customTexCache.get(key);

  const S = 512;
  const albedoC = document.createElement('canvas');
  albedoC.width = S; albedoC.height = S;
  const aCtx = albedoC.getContext('2d');

  const bumpC = document.createElement('canvas');
  bumpC.width = S; bumpC.height = S;
  const bCtx = bumpC.getContext('2d');

  const roughC = document.createElement('canvas');
  roughC.width = S; roughC.height = S;
  const rCtx = roughC.getContext('2d');

  const isNight = variant === 'cyber_night';
  const base = isNight ? '#111827' : '#96aec6';
  const panelAlt = isNight ? '#1b263b' : '#b2c6d9';
  const seam = isNight ? '#060a12' : '#4a6078';
  const accent = isNight ? '#22d3ee' : '#cfa14e';
  const glowLine = isNight ? '#38bdf8' : '#4df3ff';

  aCtx.fillStyle = base;
  aCtx.fillRect(0, 0, S, S);
  bCtx.fillStyle = '#909090';
  bCtx.fillRect(0, 0, S, S);
  rCtx.fillStyle = isNight ? '#585858' : '#444444';
  rCtx.fillRect(0, 0, S, S);

  // Subtle brushed metal grain (horizontal) + micro carbon weave on recessed bands
  for (let y = 0; y < S; y += 2) {
    const shade = (Math.sin(y * 0.73) * 0.5 + 0.5) * 0.08;
    aCtx.fillStyle = `rgba(255,255,255,${shade})`;
    aCtx.fillRect(0, y, S, 1);
    bCtx.fillStyle = shade > 0.04 ? '#9c9c9c' : '#848484';
    bCtx.fillRect(0, y, S, 1);
  }

  // Geometric layered armor plates
  const plates = [
    [16, 16, 224, 150],
    [264, 16, 232, 150],
    [16, 186, 148, 164],
    [182, 186, 148, 164],
    [348, 186, 148, 164],
    [16, 370, 224, 126],
    [264, 370, 232, 126]
  ];
  for (let i = 0; i < plates.length; i++) {
    const [x, y, w, h] = plates[i];
    const g = aCtx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, panelAlt);
    g.addColorStop(0.5, base);
    g.addColorStop(1, isNight ? '#0d1422' : '#7f99b3');
    aCtx.fillStyle = g;
    aCtx.fillRect(x, y, w, h);

    // Chamfered seam border
    aCtx.strokeStyle = seam;
    aCtx.lineWidth = 5;
    aCtx.strokeRect(x, y, w, h);
    aCtx.strokeStyle = isNight ? 'rgba(148,163,184,0.22)' : 'rgba(255,255,255,0.42)';
    aCtx.lineWidth = 2;
    aCtx.strokeRect(x + 4, y + 4, w - 8, h - 8);

    // Recessed bump groove
    bCtx.strokeStyle = '#383838';
    bCtx.lineWidth = 6;
    bCtx.strokeRect(x, y, w, h);
    bCtx.fillStyle = '#a8a8a8';
    bCtx.fillRect(x + 12, y + 12, w - 24, h - 24);

    // Roughness contrast: satin recessed frames vs glossy plate centers
    rCtx.fillStyle = isNight ? '#404040' : '#323232';
    rCtx.fillRect(x + 8, y + 8, w - 16, h - 16);

    // Subtle fastener rivets at corners
    const rivets = [[x + 14, y + 14], [x + w - 14, y + 14], [x + 14, y + h - 14], [x + w - 14, y + h - 14]];
    for (const [rx, ry] of rivets) {
      aCtx.fillStyle = accent;
      aCtx.beginPath(); aCtx.arc(rx, ry, 4, 0, Math.PI * 2); aCtx.fill();
      bCtx.fillStyle = '#d4d4d4';
      bCtx.beginPath(); bCtx.arc(rx, ry, 4.5, 0, Math.PI * 2); bCtx.fill();
    }
  }

  // Diagonal micro-vent louvers + subtle luminous tech trim strip
  aCtx.fillStyle = seam;
  for (let i = 0; i < 6; i++) {
    aCtx.fillRect(46, 224 + i * 16, 88, 6);
    aCtx.fillRect(378, 224 + i * 16, 88, 6);
  }
  aCtx.fillStyle = glowLine;
  aCtx.fillRect(198, 260, 116, 4);
  aCtx.fillRect(28, 392, 92, 3);
  aCtx.fillRect(392, 392, 92, 3);
  if (!isNight) {
    aCtx.fillStyle = accent;
    aCtx.fillRect(16, 173, 480, 5);
    aCtx.fillRect(16, 357, 480, 5);
  }

  const map = new THREE.CanvasTexture(albedoC);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 2);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bumpC);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 2);

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 2);

  const result = { map, bumpMap, roughnessMap };
  _customTexCache.set(key, result);
  return result;
}

function toPhysical(src) {
  if (!src) return src;
  if (src.isMeshPhysicalMaterial) return src;
  if (!src.isMeshStandardMaterial) return src;

  return new THREE.MeshPhysicalMaterial({
    name: src.name,
    color: src.color ? src.color.clone() : new THREE.Color(0xffffff),
    map: src.map || null,
    normalMap: src.normalMap || null,
    normalScale: src.normalScale ? src.normalScale.clone() : new THREE.Vector2(1, 1),
    roughnessMap: src.roughnessMap || null,
    metalnessMap: src.metalnessMap || null,
    aoMap: src.aoMap || null,
    aoMapIntensity: src.aoMapIntensity ?? 1,
    emissive: src.emissive ? src.emissive.clone() : new THREE.Color(0x000000),
    emissiveMap: src.emissiveMap || null,
    emissiveIntensity: src.emissiveIntensity ?? 1,
    bumpMap: src.bumpMap || null,
    bumpScale: src.bumpScale ?? 0.01,
    roughness: src.roughness ?? 0.6,
    metalness: src.metalness ?? 0.0,
    transparent: !!src.transparent,
    opacity: src.opacity ?? 1,
    alphaTest: src.alphaTest ?? 0,
    side: src.side ?? THREE.FrontSide,
    vertexColors: !!src.vertexColors,
    envMapIntensity: src.envMapIntensity ?? 1.0
  });
}

export const REALISTIC_STYLE_OVERRIDES = {
  rumi: {
    skinTint: 0xe8b490,
    topTint: 0x127b64,
    bottomTint: 0x1e293b,
    shoeTint: 0xf4f1ea,
    hairTint: 0x181310,
    topRoughness: 0.76,
    topSheen: 0.60,
    topSheenColor: 0xffb830
  },
  zara: {
    skinTint: 0xe6ad88,
    topTint: 0xf7efe0,
    bottomTint: 0x1c233a,
    shoeTint: 0x6e3b1f,
    hairTint: 0x1a120e,
    topRoughness: 0.76,
    topSheen: 0.78,
    topSheenColor: 0xfacc15
  },
  bilal: {
    skinTint: 0xe0a27a,
    topTint: 0xe4d5bc,
    bottomTint: 0x1f2937,
    shoeTint: 0xf97316,
    hairTint: 0x1c1917,
    topRoughness: 0.76,
    topSheen: 0.52,
    topSheenColor: 0x1d4ed8
  },
  mehak: {
    skinTint: 0xe7af8a,
    topTint: 0xf59e0b,
    bottomTint: 0xbe185d,
    shoeTint: 0xfacc15,
    hairTint: 0x241610,
    topRoughness: 0.76,
    topSheen: 0.88,
    topSheenColor: 0xfde047
  },
  areeba: {
    skinTint: 0xe5aa84,
    topTint: 0x06b6d4,
    bottomTint: 0x0f172a,
    shoeTint: 0x22d3ee,
    hairTint: 0x1b1512,
    topRoughness: 0.76,
    topSheen: 0.68,
    topSheenColor: 0xf43f5e
  },
  noor: {
    skinTint: 0xe5ac86,
    topTint: 0x047857,
    bottomTint: 0x881337,
    shoeTint: 0x78350f,
    hairTint: 0x1a110e,
    topRoughness: 0.76,
    topSheen: 0.82,
    topSheenColor: 0xfacc15
  },
  cricket: {
    skinTint: 0xe2a57c,
    topTint: 0x15803d,
    bottomTint: 0xf8fafc,
    shoeTint: 0x16a34a,
    hairTint: 0x181310,
    topRoughness: 0.76,
    topSheen: 0.45,
    topSheenColor: 0xfacc15
  },
  hira_punk: {
    skinTint: 0xdf9f78,
    topTint: 0xb83b2e,
    bottomTint: 0x1e293b,
    shoeTint: 0x18181b,
    hairTint: 0x1c1412,
    topRoughness: 0.76,
    topSheen: 0.55,
    topSheenColor: 0xfbbf24
  },
  dervish: {
    skinTint: 0xd99b72,
    topTint: 0x1e3a8a,
    bottomTint: 0x171b36,
    shoeTint: 0x78350f,
    hairTint: 0xf1f5f9,
    beardTint: 0xf1f5f9,
    headwearTint: 0x785233,
    topRoughness: 0.76,
    topSheen: 0.80,
    topSheenColor: 0xfacc15
  },
  ustad: {
    skinTint: 0xd6966e,
    topTint: 0x262423,
    bottomTint: 0x292524,
    shoeTint: 0x451a03,
    hairTint: 0xf1f5f9,
    beardTint: 0xf1f5f9,
    headwearTint: 0x27272a,
    topRoughness: 0.76,
    topSheen: 0.48,
    topSheenColor: 0x9f1239
  },
  warden: {
    skinTint: 0xd6966e,
    topTint: 0x193760,
    bottomTint: 0x0f172a,
    shoeTint: 0x111827,
    hairTint: 0x334155,
    topRoughness: 0.76,
    topSheen: 0.48,
    topSheenColor: 0xfacc15
  },
  patrol: {
    skinTint: 0xc98a62,
    topTint: 0x59603c,
    bottomTint: 0x23271c,
    shoeTint: 0x111114,
    hairTint: 0x14100d,
    topRoughness: 0.8,
    topSheen: 0.2,
    topSheenColor: 0x8a9160
  },
  warden_runner: {
    skinTint: 0xd6966e,
    topTint: 0x193760,
    bottomTint: 0x0f172a,
    shoeTint: 0x111827,
    hairTint: 0x334155,
    topRoughness: 0.76,
    topSheen: 0.48,
    topSheenColor: 0xfacc15
  },
  cyber_night: {
    skinTint: 0xdba07a,
    topTint: 0x111827,
    bottomTint: 0x0f172a,
    shoeTint: 0x0ea5e9,
    hairTint: 0x111827,
    topRoughness: 0.24,
    topMetalness: 0.78,
    topSheen: 0.45,
    topSheenColor: 0x22d3ee
  }
};

const _customTexCache = new Map();

function drawGoldDiamond(ctx, cx, cy, r, fill = '#facc15', stroke = '#be185d') {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r * 0.72, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r * 0.72, cy);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, r * 0.22);
  ctx.strokeStyle = stroke;
  ctx.stroke();
  ctx.restore();
}

export function createDupattaTexture(style = 'zara') {
  if (typeof document === 'undefined') return null;
  const key = `dupatta:${style}`;
  if (_customTexCache.has(key)) return _customTexCache.get(key);

  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d');

  if (style === 'mehak') {
    const grad = ctx.createLinearGradient(0, 0, 256, 512);
    grad.addColorStop(0, '#db2777');
    grad.addColorStop(0.5, '#ec4899');
    grad.addColorStop(1, '#be185d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 512);

    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(0, 0, 22, 512);
    ctx.fillRect(234, 0, 22, 512);
    ctx.fillStyle = '#fde047';
    ctx.fillRect(24, 0, 6, 512);
    ctx.fillRect(226, 0, 6, 512);

    for (let y = 24; y < 500; y += 44) {
      for (let x = 56; x <= 200; x += 48) {
        drawGoldDiamond(ctx, x, y + ((x % 96) ? 16 : 0), 9, '#fde047', '#f59e0b');
      }
    }
  } else if (style === 'noor') {
    // Noor Mughal crimson-and-gold paisley capelet/shawl
    const grad = ctx.createLinearGradient(0, 0, 256, 512);
    grad.addColorStop(0, '#881337');
    grad.addColorStop(0.5, '#9f1239');
    grad.addColorStop(1, '#7f1d1d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 512);

    ctx.fillStyle = '#d97706';
    ctx.fillRect(0, 0, 20, 512);
    ctx.fillRect(236, 0, 20, 512);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(22, 0, 5, 512);
    ctx.fillRect(229, 0, 5, 512);

    for (let y = 22; y < 500; y += 36) {
      for (let x = 52; x <= 204; x += 50) {
        drawGoldDiamond(ctx, x, y + ((x % 100) ? 14 : 0), 8, '#fde047', '#047857');
      }
    }
  } else if (style === 'areeba') {
    // Areeba sleek neon turquoise & rose athletic scarf
    const grad = ctx.createLinearGradient(0, 0, 256, 512);
    grad.addColorStop(0, '#0891b2');
    grad.addColorStop(0.5, '#06b6d4');
    grad.addColorStop(1, '#0e7490');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 512);
    ctx.fillStyle = '#f43f5e';
    ctx.fillRect(0, 0, 18, 512);
    ctx.fillRect(238, 0, 18, 512);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(20, 0, 5, 512);
    ctx.fillRect(231, 0, 5, 512);
    for (let y = 24; y < 500; y += 42) {
      for (let x = 60; x <= 196; x += 46) {
        drawGoldDiamond(ctx, x, y, 7, '#f8fafc', '#f43f5e');
      }
    }
  } else {
    // Zara: Crimson-magenta Anarkali dupatta with gold & ivory zari border
    const grad = ctx.createLinearGradient(0, 0, 256, 512);
    grad.addColorStop(0, '#be185d');
    grad.addColorStop(0.5, '#e11d74');
    grad.addColorStop(1, '#9d174d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 512);

    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 0, 18, 512);
    ctx.fillRect(238, 0, 18, 512);
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(20, 0, 5, 512);
    ctx.fillRect(231, 0, 5, 512);

    for (let y = 20; y < 500; y += 38) {
      drawGoldDiamond(ctx, 11, y, 5, '#fef08a', '#9d174d');
      drawGoldDiamond(ctx, 245, y, 5, '#fef08a', '#9d174d');
      for (let x = 58; x <= 198; x += 46) {
        drawGoldDiamond(ctx, x, y + ((x % 92) ? 14 : 0), 8, '#fde047', '#831843');
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  _customTexCache.set(key, tex);
  return tex;
}

// Fast spatial helper: repeating diamond embroidery motif in world coordinates
function motifWeight(u, v, cellU, cellV, r) {
  const mu = (((u / cellU) % 1) + 1) % 1 - 0.5;
  const mv = (((v / cellV) % 1) + 1) % 1 - 0.5;
  return (Math.abs(mu) + Math.abs(mv)) < r;
}

/**
 * The avatars are modelled with their arms hanging out at 45 degrees, while garment
 * designs read best along a straight sleeve. Returns a function that unrolls (x, y)
 * so |x| runs along the arm: cuffs then ring the wrist instead of slicing across it.
 */
function sleeveUnroller(geometry, slot) {
  const P = geometry?.attributes?.position;
  if (!P || (slot !== 'top' && slot !== 'body')) return null;
  let max = 0, sy = 0;
  for (let i = 0; i < P.count; i++) {
    const ax = Math.abs(P.getX(i));
    if (ax > max) max = ax;
    if (ax > 0.16 && ax < 0.2) sy = Math.max(sy, P.getY(i));
  }
  sy = slot === 'body' ? 1.36 : sy - 0.07;
  let tx = 0, ty = 0, n = 0;
  for (let i = 0; i < P.count; i++) {
    const ax = Math.abs(P.getX(i));
    if (ax > max - 0.05) { tx += ax; ty += P.getY(i); n++; }
  }
  const dx = tx / n - 0.165, dy = ty / n - sy, len = Math.hypot(dx, dy);
  if (!(max > 0.3) || !(len > 0.1)) return null;
  return (x, y, out) => {
    const ax = Math.abs(x) - 0.165;
    const along = (ax * dx + (y - sy) * dy) / len, across = ((y - sy) * dx - ax * dy) / len;
    out[0] = x; out[1] = y;
    if (ax < -0.01 || along <= 0 || Math.abs(across) > 0.095) return;
    const t = along / len;
    const ux = slot === 'body' ? 0.165 + t * 0.345 : (t < 0.9 ? 0.165 + (t / 0.9) * 0.225 : 0.44);
    out[0] = Math.sign(x) * ux;
    out[1] = 1.38 + across;
  };
}

/**
 * Evaluates exact [R, G, B] garment color from bind-pose 3D coordinates (x, y, z).
 * Returning `null` leaves the original GLB map pixel untouched (used for exposed skin on Wolf3D_Body).
 */
function sampleSpatialGarmentRgb(x, y, z, modelStyle, slot) {
  const ax = Math.abs(x);
  const w = 1;

  // ------------------------------------------------------------------ BODY ---
  if (slot === 'body') {
    if (modelStyle === 'mehak') {
      // Mehak (mehak_basant.glb): cover exposed forearms as marigold silk sleeves + stacked bangles,
      // and cover exposed lower legs as deep magenta churidar trousers!
      if (ax >= 0.25 && ax < 0.415 && y > 1.05) {
        // Long marigold sleeves extending down past elbows
        if (ax >= 0.400) return [219, 39, 119]; // Magenta cuff trim
        if (ax >= 0.392) return [250, 204, 21]; // Gold zari piping
        return [Math.round(245 * w), Math.round(158 * w), Math.round(11 * w)];
      }
      if (ax >= 0.415 && ax < 0.456 && y > 1.05) {
        // Stacked Basant pink & gold wrist bangles
        const band = Math.floor((ax - 0.415) / 0.008) % 2;
        return band === 0 ? [236, 72, 153] : [250, 204, 21];
      }
      if (ax < 0.22 && y > 1.02 && y <= 1.19) {
        return [Math.round(245 * w), Math.round(158 * w), Math.round(11 * w)];
      }
      if (y < 0.24 && ax < 0.24) {
        // Magenta churidar down to golden shoes
        if (y > 0.17 && y < 0.205) return [250, 204, 21];
        return [Math.round(190 * w), Math.round(24 * w), Math.round(93 * w)];
      }
      return null;
    }
    if (modelStyle === 'areeba') {
      // Sporty turquoise & hot-pink skater wristbands on wrists
      if (ax >= 0.415 && ax < 0.455 && y > 1.05) {
        return ax < 0.435 ? [34, 211, 238] : [244, 63, 94];
      }
      return null;
    }
    if (modelStyle === 'zara') {
      // Crisp athletic white wrist wraps just like Zara's portrait
      if (ax >= 0.405 && ax < 0.462 && y > 1.05) {
        const stripe = Math.floor((ax - 0.405) / 0.014) % 2;
        return stripe === 0 ? [242, 236, 224] : [224, 214, 198];
      }
      return null;
    }
    if (modelStyle === 'noor') {
      // Warm brown adventurer wrist-bracers / fingerless gloves
      if (ax >= 0.415 && ax < 0.478 && y > 1.05) {
        if (ax < 0.425) return [217, 119, 6]; // Gold edge trim
        return [109, 62, 34];
      }
      return null;
    }
    if (modelStyle === 'hira_punk') {
      // Dark leather street parkour gloves on forearms/wrists
      if (ax >= 0.412 && ax < 0.478 && y > 1.05) {
        if (ax < 0.422) return [184, 59, 46];
        return [32, 32, 38];
      }
      return null;
    }
    return null;
  }

  // --------------------------------------------------------------- HEADWEAR ---
  if (slot === 'headwear') {
    if (modelStyle === 'ustad') {
      // Charcoal-slate fedora with dark silk ribbon matching ustad-ji.jpg
      if (y < 1.765 && ax < 0.125) return [168, 164, 156]; // The hair is part of the hat mesh
      if (y > 1.792 && y < 1.812) return [22, 22, 26];
      return [Math.round(48 * w), Math.round(48 * w), Math.round(54 * w)];
    }
    return null;
  }

  // --------------------------------------------------------------- FOOTWEAR ---
  if (slot === 'footwear') {
    if (modelStyle === 'rumi') {
      if (y < 0.032) return [236, 232, 224];
      if (y > 0.045 && y < 0.088 && ax > 0.065) return [20, 130, 102];
      return [244, 241, 234];
    }
    if (modelStyle === 'bilal') {
      if (y < 0.032) return [245, 245, 245];
      if (y > 0.05 && y < 0.095) return [29, 78, 216];
      if (z > 0.08 && ax < 0.14 && y > 0.08) return [249, 115, 22];
      return [248, 250, 252];
    }
    if (modelStyle === 'zara') {
      if (y < 0.038) return [42, 24, 14];
      if (y > 0.30) return [168, 102, 52]; // Stitched top cuff
      return [Math.round(112 * w), Math.round(60 * w), Math.round(30 * w)];
    }
    if (modelStyle === 'mehak') {
      if (y < 0.025) return [157, 23, 77];
      if (z > 0.06 && y > 0.04) return [219, 39, 119];
      return [245, 158, 11];
    }
    if (modelStyle === 'areeba') {
      if (y < 0.038) return [34, 211, 238];
      if (y > 0.28 || (z > 0.05 && ax < 0.13)) return [244, 63, 94];
      return [18, 24, 42];
    }
    if (modelStyle === 'noor') {
      if (y < 0.038) return [48, 26, 12];
      if (y > 0.305 || (y > 0.16 && y < 0.185)) return [217, 119, 6];
      return [116, 62, 26];
    }
    if (modelStyle === 'hira_punk') {
      if (y < 0.038) return [217, 119, 6];
      if (y > 0.30) return [184, 59, 46];
      return [28, 28, 34];
    }
    if (modelStyle === 'cricket') {
      if (y < 0.03) return [226, 232, 240];
      if (ax > 0.08 && y > 0.04 && y < 0.09) return [21, 128, 61];
      return [248, 250, 252];
    }
    if (modelStyle === 'dervish' || modelStyle === 'ustad') {
      if (y < 0.025) return [38, 20, 8];
      return [Math.round(118 * w), Math.round(58 * w), Math.round(24 * w)];
    }
    if (/^(warden|patrol)/.test(modelStyle)) {
      // Polished black Punjab Police parade dress boots with crisp dark sole & toe highlight
      if (y < 0.032) return [10, 12, 16];
      if (z > 0.08 && y < 0.085) return [42, 48, 60];
      return [Math.round(20 * w), Math.round(24 * w), Math.round(32 * w)];
    }
    return null;
  }

  // ----------------------------------------------------------------- BOTTOM ---
  if (slot === 'bottom') {
    if (modelStyle === 'rumi') {
      return [Math.round(32 * w), Math.round(42 * w), Math.round(58 * w)];
    }
    if (modelStyle === 'bilal') {
      return [Math.round(31 * w), Math.round(41 * w), Math.round(55 * w)];
    }
    if (modelStyle === 'zara') {
      // Deep indigo Anarkali shalwar + fine gold zari ankle trim
      if (y < 0.355) return [250, 204, 21];
      if (y < 0.39) return [217, 38, 109];
      return [Math.round(28 * w), Math.round(35 * w), Math.round(58 * w)];
    }
    if (modelStyle === 'mehak') {
      // Seamless Anarkali kameez extension (y >= 0.68) transitioning into magenta churidar!
      if (y >= 0.77) {
        if (motifWeight(x, y, 0.09, 0.11, 0.16)) return [253, 224, 71];
        return [Math.round(245 * w), Math.round(158 * w), Math.round(11 * w)];
      }
      if (y >= 0.745) return [250, 204, 21]; // Gold zari line
      if (y >= 0.675) {
        return motifWeight(x, y, 0.06, 0.06, 0.22) ? [253, 224, 71] : [190, 24, 93];
      }
      if (y >= 0.655) return [250, 204, 21];
      if (y < 0.27) return [250, 204, 21];
      return [Math.round(190 * w), Math.round(24 * w), Math.round(93 * w)];
    }
    if (modelStyle === 'areeba') {
      // Full dark navy joggers with electric cyan + neon-rose side stripes
      if (ax > 0.148) {
        return y > 0.65 ? [34, 211, 238] : [244, 63, 94];
      }
      if (y > 0.99) return [244, 63, 94];
      return [Math.round(18 * w), Math.round(26 * w), Math.round(44 * w)];
    }
    if (modelStyle === 'noor') {
      // Deep crimson Mughal shalwar with gold cuff border
      if (y < 0.36) return [250, 204, 21];
      if (y < 0.39) return [4, 120, 87];
      return [Math.round(136 * w), Math.round(19 * w), Math.round(55 * w)];
    }
    if (modelStyle === 'hira_punk') {
      // Dark indigo-slate street trousers + belt & terracotta seam
      if (y > 1.005) return [124, 45, 18]; // Leather waist belt
      if (ax > 0.152) return [194, 65, 12];
      return [Math.round(30 * w), Math.round(38 * w), Math.round(52 * w)];
    }
    if (modelStyle === 'cricket') {
      if (ax > 0.13 && Math.abs(z + 0.012) < 0.012) return [21, 128, 61];
      if (y > 1.02) return [250, 204, 21];
      return [Math.round(242 * w), Math.round(246 * w), Math.round(250 * w)];
    }
    if (modelStyle === 'dervish') {
      return [Math.round(24 * w), Math.round(30 * w), Math.round(62 * w)];
    }
    if (modelStyle === 'ustad') {
      return [Math.round(42 * w), Math.round(38 * w), Math.round(36 * w)];
    }
    if (modelStyle === 'patrol') {
      // Combat trousers with a cargo pocket on each thigh
      const pocket = ax > 0.12 && y > 0.62 && y < 0.78;
      const k = pocket ? (y > 0.745 || y < 0.63 ? 0.78 : 1.12) : 1;
      return [Math.round(44 * w * k), Math.round(49 * w * k), Math.round(35 * w * k)];
    }
    if (/^warden/.test(modelStyle)) {
      if (ax > 0.13 && Math.abs(z + 0.012) < 0.009) return [120, 158, 206]; // Side stripe
      const crease = z > 0.06 && Math.abs(ax - 0.095) < 0.006 && y < 0.96 ? 1.5 : 1;
      return [Math.round(21 * w * crease), Math.round(28 * w * crease), Math.round(46 * w * crease)];
    }
    return null;
  }

  // -------------------------------------------------------------------- TOP ---
  if (slot === 'top') {
    if (modelStyle === 'rumi') {
      // Emerald green hoodie, forest cuffs/hem, gold drawstrings, street paint flecks
      if (y > 1.53) return [245, 158, 11]; // Hood inner marigold accent
      if (y < 0.945 || ax > 0.425) return [11, 83, 69]; // Forest ribbed hem & cuffs
      if (z > 0.05 && ax < 0.011 && y < 1.48) return [226, 232, 240]; // Zipper
      if (z > 0.05 && ax > 0.025 && ax < 0.048 && y > 1.25 && y < 1.50) return [251, 191, 36]; // Gold drawstrings
      if (z > 0.06 && ax < 0.135 && y > 0.96 && y < 1.08 && (ax > 0.122 || y > 1.068)) return [11, 83, 69]; // Pocket seam
      return [Math.round(18 * w), Math.round(124 * w), Math.round(101 * w)];
    }

    if (modelStyle === 'bilal') {
      // Sand-beige & cobalt color-blocked hoodie (matches seaglass.jpg!)
      if (ax > 0.425) return [29, 78, 216]; // Cobalt ribbed cuffs
      if (y >= 1.13 && y < 1.158 && ax < 0.23) return [248, 250, 252]; // Crisp white divider stripe
      if (y < 1.13 && ax < 0.23) return [Math.round(29 * w), Math.round(78 * w), Math.round(216 * w)]; // Cobalt lower torso
      if (ax >= 0.23 && ax <= 0.355) return [Math.round(29 * w), Math.round(78 * w), Math.round(216 * w)]; // Cobalt sleeve panel
      if (z > 0.05 && ax > 0.025 && ax < 0.048 && y > 1.25 && y < 1.50) return [248, 250, 252]; // White drawstrings
      return [Math.round(229 * w), Math.round(215 * w), Math.round(191 * w)]; // Warm sand upper & hood
    }

    if (modelStyle === 'zara') {
      // Warm cream-ivory Anarkali full kameez with magenta & gold embroidery (matches tram-works.jpg!)
      // High collar & neckline embroidered placket
      if (z > 0.02 && ax < 0.088 && y >= 1.21 && y <= 1.46) {
        if (ax > 0.072 || y < 1.225 || y > 1.445) return [245, 158, 11];
        return motifWeight(x, y, 0.042, 0.048, 0.24) ? [250, 204, 21] : [217, 38, 109];
      }
      // Subtle embroidered belt at waist
      if (y >= 1.02 && y <= 1.065 && ax < 0.20) {
        return y > 1.055 || y < 1.03 ? [250, 204, 21] : [190, 24, 93];
      }
      // Embroidered sleeve cuffs
      if (ax > 0.395) {
        if (ax < 0.408) return [250, 204, 21];
        return [217, 38, 109];
      }
      // Embroidered kameez bottom hem border & side slits (chaak)
      if (y < 0.765) {
        if (y > 0.748) return [250, 204, 21];
        return motifWeight(x, y, 0.055, 0.055, 0.22) ? [253, 224, 71] : [217, 38, 109];
      }
      if (ax > 0.175 && y < 0.90 && ax < 0.24) return [245, 158, 11];
      // Subtle golden vertical thread pin-stripes on cream fabric
      if (Math.abs(((x * 28) % 1 + 1) % 1 - 0.5) < 0.06 && ax < 0.20) {
        return [240, 224, 194];
      }
      return [Math.round(250 * w), Math.round(242 * w), Math.round(226 * w)];
    }

    if (modelStyle === 'mehak') {
      // Shimmering marigold-gold Basant silk top with magenta & gold gota yoke
      if (z > 0.02 && ax < 0.115 && y >= 1.22 && y <= 1.48) {
        if (ax > 0.098 || y < 1.235) return [250, 204, 21];
        return motifWeight(x, y, 0.045, 0.048, 0.24) ? [254, 240, 138] : [219, 39, 119];
      }
      if (y > 1.445) return [219, 39, 119];
      if (ax > 0.335) return [219, 39, 119];
      if (motifWeight(x, y, 0.085, 0.085, 0.15)) return [254, 240, 138];
      return [Math.round(245 * w), Math.round(158 * w), Math.round(11 * w)];
    }

    if (modelStyle === 'areeba') {
      // FULL-COVERAGE electric turquoise Desi skater kurti/hoodie + hot-pink & white stripes!
      // Neckline hoodie collar & drawstrings
      if (y > 1.43) return [244, 63, 94];
      if (z > 0.03 && ax > 0.022 && ax < 0.044 && y > 1.22 && y < 1.45) return [244, 63, 94]; // Pink drawstrings
      // Hot-pink chest skater emblem
      if (z > 0.03 && x > 0.05 && x < 0.115 && y > 1.24 && y < 1.33) {
        return motifWeight(x, y, 0.04, 0.04, 0.26) ? [248, 250, 252] : [244, 63, 94];
      }
      // Twin hot-pink & white athletic stripes along full arms / shoulders
      if (ax >= 0.18 && y > 1.24 && z > -0.025 && z < 0.045) {
        if (Math.abs(z - 0.01) < 0.014) return [244, 63, 94];
        if (Math.abs(z - 0.01) < 0.024) return [248, 250, 252];
      }
      // Ribbed sleeve cuffs
      if (ax > 0.405) return [244, 63, 94];
      // Waist athletic belt band & full kurti hem border
      if (y >= 1.02 && y <= 1.06 && ax < 0.20) return [15, 23, 42];
      if (y < 0.765) {
        if (y > 0.748) return [248, 250, 252];
        return motifWeight(x, y, 0.055, 0.055, 0.20) ? [34, 211, 238] : [244, 63, 94];
      }
      return [Math.round(8 * w), Math.round(166 * w), Math.round(196 * w)];
    }

    if (modelStyle === 'noor') {
      // Royal emerald Mughal full kameez with crimson-gold paisley central panel (matches noor-mughal.jpg!)
      if (y > 1.435) return [217, 119, 6]; // Gold mandarin collar
      if (z > 0.02 && ax < 0.085 && y >= 0.74 && y <= 1.45) {
        if (ax > 0.070) return [250, 204, 21];
        return motifWeight(x, y, 0.045, 0.055, 0.24) ? [250, 204, 21] : [159, 18, 57];
      }
      if (ax > 0.375) {
        if (ax < 0.392) return [250, 204, 21];
        return [159, 18, 57];
      }
      if (y < 0.77) {
        if (y > 0.752) return [250, 204, 21];
        return motifWeight(x, y, 0.055, 0.055, 0.22) ? [253, 224, 71] : [159, 18, 57];
      }
      // Leather waist belt over kameez
      if (y >= 1.005 && y <= 1.06 && ax < 0.20) {
        if (z > 0.04 && ax < 0.032) return [217, 119, 6]; // Brass belt buckle
        return [98, 56, 30];
      }
      if (motifWeight(x, y, 0.11, 0.11, 0.12)) return [217, 168, 58];
      return [Math.round(5 * w), Math.round(120 * w), Math.round(86 * w)];
    }

    if (modelStyle === 'hira_punk') {
      // Terracotta-red bomber street jacket worn over FULL charcoal kurti (ZERO midriff exposed!)
      // Center full charcoal kurti extending seamlessly down to full kurti hem y=0.66
      if ((z > 0.02 && ax < 0.088 && y < 1.42) || y < 0.88) {
        if (y < 0.88 && y >= 0.855) return [184, 59, 46]; // Jacket hem trim
        if (z > 0.02 && ax >= 0.074 && ax <= 0.092 && y >= 0.88 && y < 1.42) return [212, 212, 216]; // Silver zipper teeth
        if (y < 0.72) return [245, 158, 11]; // Amber kurti hem piping
        return [Math.round(32 * w), Math.round(34 * w), Math.round(40 * w)]; // Full charcoal kurti!
      }
      // Ribbed dark cuffs & bomber collar
      if (ax > 0.405 || y > 1.425) return [64, 24, 20];
      // Gold Walled City hexagonal chest & arm patches (matches terracotta.jpg!)
      if (z > 0.03 && x > 0.095 && x < 0.165 && y > 1.24 && y < 1.33) return [245, 158, 11];
      if (ax > 0.25 && ax < 0.34 && y > 1.28 && y < 1.36) return [251, 191, 36];
      return [Math.round(184 * w), Math.round(59 * w), Math.round(46 * w)];
    }

    if (modelStyle === 'cricket') {
      // Qaddafi Qalandar emerald & white cricket jersey (matches cricket-star.jpg!)
      if (y > 1.565) return [21, 128, 61]; // Collar
      if (z > 0.02 && y > 1.40 && ax < 0.016) return [21, 128, 61]; // Button placket
      if (ax > 0.165 || y > 1.46) {
        if (ax > 0.425 || (ax > 0.165 && ax < 0.172)) return [250, 204, 21]; // Gold piping & cuff trim
        return [Math.round(21 * w), Math.round(128 * w), Math.round(61 * w)]; // Emerald raglan sleeves
      }
      if (z > 0.04 && Math.hypot(x - 0.09, y - 1.30) < 0.026) return Math.hypot(x - 0.096, y - 1.303) < 0.015 ? [250, 204, 21] : [21, 128, 61]; // Qalandars chest crest
      return [Math.round(248 * w), Math.round(250 * w), Math.round(252 * w)];
    }

    if (modelStyle === 'dervish') {
      // Deep royal sapphire Sufi jubbah robe + cream inner kurta + gold arabesque lapels & hem!
      if (z > 0.02 && ax < 0.052 && y >= 1.07 && y <= 1.54) {
        if (ax > 0.042) return [217, 168, 52];
        return [Math.round(242 * w), Math.round(234 * w), Math.round(218 * w)]; // Warm cream inner tunic
      }
      // Woven colorful kamarband waist sash
      if (y >= 0.96 && y <= 1.07 && ax < 0.19) {
        return motifWeight(x, y, 0.048, 0.045, 0.24) ? [217, 119, 6] : [180, 83, 9];
      }
      // Wide antique-gold floral embroidered front coat lapels & borders
      if (z > 0.015 && ax >= 0.052 && ax < 0.105 && y >= 0.64 && y <= 1.50) {
        return motifWeight(x, y, 0.045, 0.052, 0.26) ? [250, 204, 21] : [30, 58, 138];
      }
      if (ax > 0.395) return [250, 204, 21]; // Gold sleeve cuffs
      if (y < 0.68) {
        return motifWeight(x, y, 0.06, 0.05, 0.25) ? [250, 204, 21] : [30, 58, 138];
      }
      return [Math.round(28 * w), Math.round(54 * w), Math.round(134 * w)];
    }

    if (modelStyle === 'ustad') {
      // Dark charcoal outer coat over burgundy velvet waistcoat & cream kurta (matches ustad-ji.jpg!)
      if (z > 0.02 && ax < 0.065 && y >= 1.34 && y <= 1.54) {
        return [Math.round(244 * w), Math.round(234 * w), Math.round(214 * w)]; // Cream kurta
      }
      if (z > 0.02 && ax < 0.090 && y >= 0.96 && y < 1.36) {
        if (Math.hypot(x, ((y % 0.09) + 0.09) % 0.09 - 0.045) < 0.007) return [214, 170, 60]; // Brass buttons
        return [Math.round(127 * w), Math.round(29 * w), Math.round(29 * w)]; // Burgundy waistcoat
      }
      return [Math.round(38 * w), Math.round(36 * w), Math.round(35 * w)]; // Tailored charcoal coat
    }

    if (/^(warden|patrol)/.test(modelStyle)) {
      // Pressed duty shirt; tie, pockets, tabs, belt and vest are modelled in FittedGear
      const [r, g, b] = modelStyle === 'patrol' ? [92, 99, 62] : [142, 170, 203];
      const seam = (z > 0.03 && Math.abs(ax - 0.016) < 0.0022 && y < 1.5) || Math.abs(ax - 0.168) < 0.002 || (ax > 0.405 && ax < 0.409) ? 0.74 : 1;
      return [Math.round(r * w * seam), Math.round(g * w * seam), Math.round(b * w * seam)];
    }
  }

  // --------------------------------------------------- VANGUARD (chacha_soldier.glb) ---
  // In chacha_soldier bind space: z = height [0..183 cm], y = front/back (+y = front), x = left/right
  if (slot === 'vanguard') {
    const fw = 0.96 + 0.04 * Math.sin(x * 0.6 + z * 0.5);
    // Boots (0..22 cm)
    if (z < 22) {
      if (z < 4.5) return [12, 14, 20];
      return [Math.round(20 * fw), Math.round(24 * fw), Math.round(34 * fw)];
    }
    // Navy tactical trousers (22..95 cm) + subtle sky-blue uniform trouser side stripe
    if (z < 95) {
      if (Math.abs(y) < 3.6 && Math.abs(ax - 15.5) < 3.5) return [36, 94, 178];
      return [Math.round(17 * fw), Math.round(26 * fw), Math.round(48 * fw)];
    }
    // Leather utility waist belt (95..106 cm) + gleaming brass buckle at front
    if (z < 106 && ax < 24) {
      if (y > 6 && ax < 5.0 && z >= 97 && z <= 104) return [248, 202, 30];
      return [38, 22, 14];
    }
    // White tactical gloves & Sillitoe blue/white cuff stripes along outstretched arms
    if (ax > 60 && z > 120) {
      if (ax > 68) return [Math.round(238 * fw), Math.round(242 * fw), Math.round(248 * fw)];
      const sq = (Math.floor(ax * 0.35) + Math.floor(z * 0.35)) % 2;
      return sq === 0 ? [242, 246, 252] : [22, 62, 128];
    }
    // Torso & sleeves (106..151 cm): Punjab Police navy tunic + Sam Browne diagonal cross-strap + pockets + badge
    if (z < 151) {
      // Crisper light-blue collar shirt V at throat
      if (z >= 145 && y > 3 && ax < 6.5) return [214, 232, 252];
      // Shoulder epaulettes with gold pip highlight
      if (z >= 142 && ax >= 11 && ax <= 24) {
        return ax > 17 ? [245, 198, 28] : [15, 23, 42];
      }
      // Diagonal Sam Browne leather belt front & back
      if ((y > 3.5 || y < -3.5) && ax < 21 && Math.abs((x * 0.85) + (z - 127)) < 3.6) {
        return [42, 24, 15];
      }
      // Gold crescent chest badge & brass buttons
      if (y > 5.5 && x >= 5 && x <= 12 && z >= 133 && z <= 140) return [250, 204, 21];
      if (y > 5.5 && z >= 118 && z <= 132 && Math.abs(ax - 8.5) < 4.2) {
        return [Math.round(32 * fw), Math.round(68 * fw), Math.round(132 * fw)];
      }
      return [Math.round(24 * fw), Math.round(52 * fw), Math.round(104 * fw)];
    }
    // Head / helmet shell (151..183 cm): White traffic-warden top shell above crisp dark brow/jaw
    if (z >= 172) return [Math.round(240 * fw), Math.round(244 * fw), Math.round(250 * fw)];
    if (y > 3.5 && z >= 153 && z <= 165) return [28, 32, 42];
    return [Math.round(20 * fw), Math.round(30 * fw), Math.round(52 * fw)];
  }

  return null;
}

function boxBlur(src, W, H, r) {
  const run = (from, n, m, step, jump) => {
    const to = new Float32Array(from.length);
    for (let j = 0; j < m; j++) {
      let sum = 0, cnt = 0;
      for (let i = 0; i < r && i < n; i++) { sum += from[j * jump + i * step]; cnt++; }
      for (let i = 0; i < n; i++) {
        if (i + r < n) { sum += from[j * jump + (i + r) * step]; cnt++; }
        if (i - r - 1 >= 0) { sum -= from[j * jump + (i - r - 1) * step]; cnt--; }
        to[j * jump + i * step] = sum / cnt;
      }
    }
    return to;
  };
  return run(run(src, W, H, 1, W), H, W, W, 1);
}

function paintSpatialOutfitTexture(geometry, origMap, modelStyle, slot) {
  if (typeof document === 'undefined') return null;
  const geoKey = geometry?.uuid || 'nogeo';
  const cacheKey = `${modelStyle}:${slot}:${geoKey}`;
  if (_customTexCache.has(cacheKey)) return _customTexCache.get(cacheKey);

  const W = slot === 'top' ? 1024 : 512, H = W;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  const flipY = origMap ? !!origMap.flipY : false;

  // Read original image RGB and normalized fold luminance
  let origRgb = null;
  let lum = null;
  const img = origMap?.image;
  if (img && (img.width || img.naturalWidth)) {
    try {
      ctx.drawImage(img, 0, 0, W, H);
      origRgb = ctx.getImageData(0, 0, W, H).data;
      lum = new Float32Array(W * H);
      let sum = 0;
      for (let i = 0; i < W * H; i++) {
        const l = (0.299 * origRgb[i * 4] + 0.587 * origRgb[i * 4 + 1] + 0.114 * origRgb[i * 4 + 2]) / 255;
        lum[i] = l;
        sum += l;
      }
      const avg = Math.max(0.18, sum / (W * H));
      for (let i = 0; i < W * H; i++) {
        lum[i] = Math.max(0.46, Math.min(1.18, (lum[i] / avg) * 0.94));
      }
    } catch {
      origRgb = null;
      lum = null;
    }
  }

  const out = ctx.createImageData(W, H);
  const dst = out.data;

  // Start with original map (important for Wolf3D_Body skin/face/palms!) or neutral base color
  if (origRgb) {
    dst.set(origRgb);
  } else {
    const defHex = REALISTIC_STYLE_OVERRIDES[modelStyle]?.[slot === 'bottom' ? 'bottomTint' : slot === 'footwear' ? 'shoeTint' : 'topTint'] ?? 0xffffff;
    const dr = (defHex >> 16) & 255, dg = (defHex >> 8) & 255, db = defHex & 255;
    for (let i = 0; i < W * H; i++) {
      dst[i * 4] = dr; dst[i * 4 + 1] = dg; dst[i * 4 + 2] = db; dst[i * 4 + 3] = 255;
    }
  }

  const unroll = sleeveUnroller(geometry, slot);
  const _u = [0, 0];
  const garment = (x, y, z) => {
    if (!unroll) return sampleSpatialGarmentRgb(x, y, z, modelStyle, slot);
    unroll(x, y, _u);
    return sampleSpatialGarmentRgb(_u[0], _u[1], z, modelStyle, slot);
  };
  const soft = lum && slot === 'top' && (modelStyle === 'rumi' || modelStyle === 'bilal') ? boxBlur(lum, W, H, 40) : null;

  const posAttr = geometry?.attributes?.position;
  const uvAttr = geometry?.attributes?.uv;

  if (posAttr && uvAttr) {
    const idxAttr = geometry.index;
    const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3);
    const painted = new Uint8Array(W * H);

    const toPxU = (u) => u * (W - 1);
    const toPxV = (v) => (flipY ? (1 - v) : v) * (H - 1);

    for (let t = 0; t < triCount; t++) {
      const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
      const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;

      const u0 = toPxU(uvAttr.getX(i0)), v0 = toPxV(uvAttr.getY(i0));
      const u1 = toPxU(uvAttr.getX(i1)), v1 = toPxV(uvAttr.getY(i1));
      const u2 = toPxU(uvAttr.getX(i2)), v2 = toPxV(uvAttr.getY(i2));

      const minX = Math.max(0, Math.floor(Math.min(u0, u1, u2)) - 1);
      const maxX = Math.min(W - 1, Math.ceil(Math.max(u0, u1, u2)) + 1);
      const minY = Math.max(0, Math.floor(Math.min(v0, v1, v2)) - 1);
      const maxY = Math.min(H - 1, Math.ceil(Math.max(v0, v1, v2)) + 1);

      const denom = (v1 - v2) * (u0 - u2) + (u2 - u1) * (v0 - v2);
      if (Math.abs(denom) < 1e-6) continue;
      const invD = 1 / denom;

      const x0 = posAttr.getX(i0), y0 = posAttr.getY(i0), z0 = posAttr.getZ(i0);
      const x1 = posAttr.getX(i1), y1 = posAttr.getY(i1), z1 = posAttr.getZ(i1);
      const x2 = posAttr.getX(i2), y2 = posAttr.getY(i2), z2 = posAttr.getZ(i2);

      for (let py = minY; py <= maxY; py++) {
        for (let px = minX; px <= maxX; px++) {
          const cx = px + 0.5, cy = py + 0.5;
          const b0 = ((v1 - v2) * (cx - u2) + (u2 - u1) * (cy - v2)) * invD;
          const b1 = ((v2 - v0) * (cx - u2) + (u0 - u2) * (cy - v2)) * invD;
          const b2 = 1 - b0 - b1;
          if (b0 < -0.05 || b1 < -0.05 || b2 < -0.05) continue;

          const wx = b0 * x0 + b1 * x1 + b2 * x2;
          const wy = b0 * y0 + b1 * y1 + b2 * y2;
          const wz = b0 * z0 + b1 * z1 + b2 * z2;

          let rgb = garment(wx, wy, wz);
          if (!rgb) continue;
          // Edges get eight more samples; flat areas stop after one probe
          const sx0 = (v1 - v2) * invD, sx1 = (v2 - v0) * invD, sy0 = (u2 - u1) * invD, sy1 = (u0 - u2) * invD;
          const at = (ox, oy) => {
            const d0 = sx0 * ox + sy0 * oy, d1 = sx1 * ox + sy1 * oy, d2 = -d0 - d1;
            return garment(wx + d0 * x0 + d1 * x1 + d2 * x2, wy + d0 * y0 + d1 * y1 + d2 * y2, wz + d0 * z0 + d1 * z1 + d2 * z2) || rgb;
          };
          const q = at(1, 1);
          if (Math.abs(q[0] - rgb[0]) + Math.abs(q[1] - rgb[1]) + Math.abs(q[2] - rgb[2]) > 12) {
            const sum = [0, 0, 0];
            for (let k = 0; k < 9; k++) {
              const e = at((k % 3 - 1) * 0.6, (Math.floor(k / 3) - 1) * 0.6);
              sum[0] += e[0] / 9; sum[1] += e[1] / 9; sum[2] += e[2] / 9;
            }
            rgb = sum;
          }

          const pIdx = py * W + px;
          // The hoodie's stock map has a logo printed down one side; keep its shading, lose the print
          const print = soft && wz > 0 && wx < 0.01 && wx > -0.2 && wy > 0.9 && wy < 1.36;
          const grain = 0.985 + ((px * 7 + py * 13 + px * py) % 11) * 0.003;
          const k = (print ? soft[pIdx] : lum ? lum[pIdx] : 1.0) * grain;
          dst[pIdx * 4] = Math.max(0, Math.min(255, Math.round(rgb[0] * k)));
          dst[pIdx * 4 + 1] = Math.max(0, Math.min(255, Math.round(rgb[1] * k)));
          dst[pIdx * 4 + 2] = Math.max(0, Math.min(255, Math.round(rgb[2] * k)));
          dst[pIdx * 4 + 3] = 255;
          painted[pIdx] = 1;
        }
      }
    }

    // 2px seam dilation so UV mipmap filtering never samples unpainted gutter pixels
    for (let pass = 0; pass < 2; pass++) {
      const nextPainted = new Uint8Array(painted);
      for (let py = 1; py < H - 1; py++) {
        for (let px = 1; px < W - 1; px++) {
          const pIdx = py * W + px;
          if (painted[pIdx]) continue;
          const nb = painted[pIdx - 1] ? pIdx - 1 :
            painted[pIdx + 1] ? pIdx + 1 :
            painted[pIdx - W] ? pIdx - W :
            painted[pIdx + W] ? pIdx + W : -1;
          if (nb >= 0) {
            dst[pIdx * 4] = dst[nb * 4];
            dst[pIdx * 4 + 1] = dst[nb * 4 + 1];
            dst[pIdx * 4 + 2] = dst[nb * 4 + 2];
            dst[pIdx * 4 + 3] = 255;
            nextPainted[pIdx] = 1;
          }
        }
      }
      painted.set(nextPainted);
    }
  }

  ctx.putImageData(out, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.flipY = flipY;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  _customTexCache.set(cacheKey, tex);
  return tex;
}

export function upgradeCharacterMaterials(root, { modelStyle = '', warden = false } = {}) {
  const maps = getRealismMaps();
  const seen = new Map();
  const styleCfg = REALISTIC_STYLE_OVERRIDES[modelStyle] || null;
  const paintedHeroStyles = new Set([
    'rumi', 'zara', 'bilal', 'mehak', 'areeba', 'noor', 'hira_punk',
    'cricket', 'dervish', 'ustad', 'warden', 'warden_runner', 'patrol'
  ]);

  root.traverse((node) => {
    if (!node.isMesh || !node.material || node.userData.sculpted) return;
    const meshName = (node.name || '').toLowerCase();

    const process = (orig) => {
      if (!orig) return orig;
      const matName = (orig.name || '').toLowerCase();
      // Do not share cached material instances across different garment geometries
      const cacheKey = `${orig.uuid}:${meshName}`;
      if (seen.has(cacheKey)) return seen.get(cacheKey);

      const m = toPhysical(orig);
      for (const tex of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.emissiveMap]) {
        if (!tex) continue;
        tex.anisotropy = Math.max(tex.anisotropy || 1, 8);
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
      }

      // 1. Eyes: wet glossy cornea catchlights
      if (/eye|iris|pupil/.test(matName) || /eyeleft|eyeright/.test(meshName)) {
        m.roughness = 0.04;
        m.metalness = 0.04;
        m.clearcoat = 1.0;
        m.clearcoatRoughness = 0.03;
        m.envMapIntensity = 1.48;
      }
      // 2. Teeth
      else if (/teeth/.test(matName) || /teeth/.test(meshName)) {
        m.roughness = 0.24;
        m.clearcoat = 0.42;
        m.envMapIntensity = 0.95;
      }
      // 3. Human Skin & Body (with modest sleeve/trouser painting on Wolf3D_Body where needed)
      else if (/skin|head|body/.test(matName) && !/vanguard|outfit|headwear/.test(matName)) {
        m.roughness = 0.58;
        m.metalness = 0.0;
        m.sheen = 0.28;
        m.sheenColor = new THREE.Color(0xf29f79);
        m.sheenRoughness = 0.72;
        m.ior = 1.38;
        m.envMapIntensity = 0.72;
        if (maps.skinBump && !m.normalMap) {
          m.bumpMap = maps.skinBump;
          m.bumpScale = 0.0028;
        }
        if (/wolf3d_body/.test(meshName) && ['mehak', 'zara', 'noor', 'hira_punk'].includes(modelStyle)) {
          const customBody = paintSpatialOutfitTexture(node.geometry, m.map, modelStyle, 'body');
          if (customBody) {
            m.map = customBody;
            m.color.setHex(0xffffff);
          }
        }
        if (styleCfg?.skinTint && /wolf3d_skin|skin/.test(matName)) {
          m.color.lerp(new THREE.Color(styleCfg.skinTint), 0.36);
        }
      }
      // 4. Hair & Beard: natural keratin sheen
      else if (/hair|beard|eyebrow/.test(matName)) {
        m.roughness = 0.56;
        m.metalness = 0;
        m.sheen = 0.58;
        m.sheenColor = new THREE.Color(/beard/.test(matName) && styleCfg?.beardTint ? styleCfg.beardTint : 0x5c4636);
        m.sheenRoughness = 0.38;
        m.envMapIntensity = 0.95;
        if (/beard/.test(matName) && styleCfg?.beardTint) {
          m.color.lerp(new THREE.Color(styleCfg.beardTint), 0.85);
        } else if (styleCfg?.hairTint) {
          const mix = (modelStyle === 'dervish' || modelStyle === 'ustad') ? 0.82 : 0.25;
          m.color.lerp(new THREE.Color(styleCfg.hairTint), mix);
        }
      }
      // 5. Glasses / Visor
      else if (/glass|visor/.test(matName) || /glass|visor/.test(meshName)) {
        m.roughness = 0.06;
        m.metalness = 0.90;
        m.clearcoat = 1.0;
        m.clearcoatRoughness = 0.04;
        m.envMapIntensity = 1.8;
        if (warden || modelStyle === 'warden_runner') {
          m.map = null;
          m.color.setHex(0x0b1528);
          m.emissive = new THREE.Color(warden ? 0x1e40af : 0xd97706);
          m.emissiveIntensity = 0.22;
        } else if (modelStyle === 'bilal') {
          m.map = null;
          m.color.setHex(0x05080f);
          m.roughness = 0.04;
          m.metalness = 0.92;
          m.clearcoat = 1.0;
          m.transparent = false;
          m.opacity = 1.0;
        }
      }
      // 6. Vanguard Punjab Police / Lahore Traffic Warden Uniform (chacha_soldier.glb fallback)
      else if (/vanguard/.test(matName)) {
        const wStyle = modelStyle || 'warden_runner';
        const customVanguard = paintSpatialOutfitTexture(node.geometry, m.map, wStyle, 'vanguard');
        if (customVanguard) {
          m.map = customVanguard;
          m.color.setHex(0xffffff);
        } else if (/body/.test(matName)) {
          m.color.lerp(new THREE.Color(0x1e3a6d), 0.72);
        }
        m.roughness = 0.44;
        m.metalness = 0.22;
        m.sheen = 0.46;
        m.sheenColor = new THREE.Color(0x60a5fa);
        m.clearcoat = 0.16;
        m.envMapIntensity = 1.15;
        if (maps.clothBump && !m.normalMap) {
          m.bumpMap = maps.clothBump;
          m.bumpScale = 0.010;
        }
      }
      // 6b. Tariq Cyber Night X-Bot (procedural obsidian carbon-weave armor plates + glowing cyan conduits)
      else if (modelStyle === 'cyber_night' && /beta_/.test(matName)) {
        const armor = createCyberArmorTextures('cyber_night');
        if (/joint/.test(matName)) {
          m.map = null;
          m.color.setHex(0x0b3a46);
          m.emissive = new THREE.Color(0x06b6d4);
          m.emissiveIntensity = 0.35;
          m.roughness = 0.18;
          m.metalness = 0.68;
          m.clearcoat = 0.6;
        } else {
          if (armor) {
            m.map = armor.map;
            m.bumpMap = armor.bumpMap;
            m.bumpScale = 0.018;
            m.roughnessMap = armor.roughnessMap;
          }
          m.color.setHex(0xffffff);
          m.roughness = 0.28;
          m.metalness = 0.80;
          m.clearcoat = 0.52;
          m.clearcoatRoughness = 0.16;
          m.envMapIntensity = 1.48;
        }
      }
      // 7. Footwear / Leather
      else if (/footwear|shoe|boot/.test(matName) || /feet/.test(meshName)) {
        m.roughness = 0.34;
        m.metalness = 0.08;
        m.clearcoat = 0.18;
        m.envMapIntensity = 1.1;
        if (paintedHeroStyles.has(modelStyle)) {
          const customTex = paintSpatialOutfitTexture(node.geometry, m.map, modelStyle, 'footwear');
          if (customTex) {
            m.map = customTex;
            m.color.setHex(0xffffff);
          }
        } else if (modelStyle === 'warden_runner') {
          m.map = null;
          m.color.setHex(styleCfg?.shoeTint ?? 0x111827);
          m.roughness = 0.24;
          m.metalness = 0.14;
          m.clearcoat = 0.32;
        } else if (styleCfg?.shoeTint) {
          m.color.lerp(new THREE.Color(styleCfg.shoeTint), 0.65);
        }
      }
      // 8. Clothing / Outfits / Headwear
      else if (/outfit|top|bottom|headwear|cloth|shirt|pant/.test(matName)) {
        m.roughness = 0.72;
        m.metalness = 0.02;
        m.sheen = 0.55;
        m.sheenRoughness = 0.68;
        m.envMapIntensity = 0.88;
        if (maps.clothBump && !m.normalMap) {
          m.bumpMap = maps.clothBump;
          m.bumpScale = 0.010;
        }
        if (styleCfg) {
          const slot = /headwear/.test(matName) ? 'headwear' : (/top/.test(matName) ? 'top' : (/bottom/.test(matName) ? 'bottom' : null));
          if (paintedHeroStyles.has(modelStyle) && (slot === 'top' || slot === 'bottom' || (slot === 'headwear' && modelStyle === 'ustad'))) {
            const customTex = paintSpatialOutfitTexture(node.geometry, m.map, modelStyle, slot);
            if (customTex) {
              m.map = customTex;
              m.color.setHex(0xffffff);
            }
            if (slot === 'top') {
              if (styleCfg.topRoughness != null) m.roughness = styleCfg.topRoughness;
              if (styleCfg.topMetalness != null) m.metalness = styleCfg.topMetalness;
              if (styleCfg.topSheen != null) m.sheen = styleCfg.topSheen;
              if (styleCfg.topSheenColor != null) m.sheenColor = new THREE.Color(styleCfg.topSheenColor);
            } else if (slot === 'bottom' && (/^(warden|patrol)/.test(modelStyle))) {
              m.roughness = 0.62;
              m.metalness = 0.04;
              m.sheen = 0.34;
              m.sheenColor = new THREE.Color(0x3b82f6);
            }
          } else if (slot === 'top' && styleCfg.topTint != null) {
            m.color.lerp(new THREE.Color(styleCfg.topTint), 0.72);
            if (styleCfg.topRoughness != null) m.roughness = styleCfg.topRoughness;
            if (styleCfg.topMetalness != null) m.metalness = styleCfg.topMetalness;
            if (styleCfg.topSheen != null) m.sheen = styleCfg.topSheen;
            if (styleCfg.topSheenColor != null) m.sheenColor = new THREE.Color(styleCfg.topSheenColor);
          } else if (slot === 'bottom' && styleCfg.bottomTint != null) {
            m.color.lerp(new THREE.Color(styleCfg.bottomTint), 0.72);
          } else if (slot === 'headwear' && styleCfg.headwearTint != null) {
            m.color.lerp(new THREE.Color(styleCfg.headwearTint), 0.75);
          }
        }
      }
      // 10. Cyber-Bot X-7 (procedural brushed titanium armor plating + warm brass-gold hydraulic joints)
      else if (modelStyle === 'robot') {
        const armor = createCyberArmorTextures('robot');
        if (/joint/.test(matName)) {
          m.map = null;
          m.color.setHex(0xd4a44a);
          m.metalness = 0.88;
          m.roughness = 0.24;
          m.clearcoat = 0.42;
          m.envMapIntensity = 1.55;
        } else if (/beta_|highlimbs|surface|main|grey/.test(matName)) {
          if (armor) {
            m.map = armor.map;
            m.bumpMap = armor.bumpMap;
            m.bumpScale = 0.016;
            m.roughnessMap = armor.roughnessMap;
          }
          m.color.setHex(0xffffff);
          m.metalness = 0.78;
          m.roughness = 0.28;
          m.clearcoat = 0.46;
          m.clearcoatRoughness = 0.16;
          m.envMapIntensity = 1.55;
        } else {
          m.metalness = 0.58;
          m.roughness = 0.30;
          m.envMapIntensity = 1.18;
        }
      }

      seen.set(cacheKey, m);
      return m;
    };

    node.material = Array.isArray(node.material)
      ? node.material.map(process)
      : process(node.material);
  });
}
