import * as THREE from 'three';

/**
 * Procedural PBR Texture & Material Realism Engine for Pulse-Runner Characters.
 *
 * Upgrades standard glTF MeshStandardMaterials into physically plausible
 * MeshPhysicalMaterials with realistic skin sheen, wet-cornea eye clearcoat,
 * woven textile micro-bump, anisotropic-style hair sheen, and brushed metals.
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

  // Deterministic pseudo-random for crisp repeatable micro-detail
  let seed = kind === 'skin' ? 1337 : kind === 'scales' ? 7331 : 4242;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const i = (y * 256 + x) * 4;
      let v = 128;
      if (kind === 'skin') {
        // Subtle organic skin pore & fine dermis grain
        const fine = (rand() - 0.5) * 28;
        const wave = Math.sin(x * 0.35) * Math.cos(y * 0.35) * 10;
        v = 128 + fine + wave;
      } else if (kind === 'cloth') {
        // Crisp woven twill textile pattern
        const warp = Math.sin((x + y) * 0.9) * 22;
        const weft = Math.sin((x - y) * 0.9) * 16;
        const thread = (rand() - 0.5) * 14;
        v = 128 + warp + weft + thread;
      } else if (kind === 'scales') {
        // Reptilian hexagonal-like scale pattern
        const sx = x * 0.22 + (Math.floor(y * 0.14) % 2) * 1.5;
        const sy = y * 0.22;
        const cell = Math.sin(sx * Math.PI) * Math.sin(sy * Math.PI);
        v = 128 + cell * 48 + (rand() - 0.5) * 16;
      } else if (kind === 'fur') {
        // Directional fur strand micro-noise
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
    scalesBump: createMicroBumpTexture('scales'),
    furBump: createMicroBumpTexture('fur')
  };
  return _maps;
}

/**
 * Converts a standard Three.js material into a MeshPhysicalMaterial preserving
 * all maps, vertexColors, skinning, transparency, and names.
 */
function toPhysical(src) {
  if (!src) return src;
  if (src.isMeshPhysicalMaterial) return src;
  if (!src.isMeshStandardMaterial) return src;

  const p = new THREE.MeshPhysicalMaterial({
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
  return p;
}

/**
 * Per-cosmetic realistic color & material profiles for the 5 upgraded
 * Ready Player Me characters so each has a distinct, authentic identity.
 */
export const REALISTIC_STYLE_OVERRIDES = {
  rumi: {
    // Rumi: Emerald street hoodie, dark charcoal joggers, crisp off-white sneakers
    skinTint: 0xe8b490,
    topTint: 0x0f766e,
    bottomTint: 0x1e293b,
    shoeTint: 0xf1f5f9,
    hairTint: 0x181310,
    topRoughness: 0.76,
    topSheen: 0.65
  },
  zara: {
    // Zara: Anarkali magenta-crimson kameez, deep indigo shalwar, cyan parkour boots
    skinTint: 0xe6ad88,
    topTint: 0xd9266d,
    bottomTint: 0x1e2438,
    shoeTint: 0x22d3ee,
    hairTint: 0x1a120e,
    topRoughness: 0.52,
    topSheen: 0.80,
    topSheenColor: 0xffd43b
  },
  bilal: {
    // Bilal: Canal Road Skater in sand/cobalt hoodie, dark cargo, neon orange skate shoes
    skinTint: 0xe0a27a,
    topTint: 0xd6c7a9,
    bottomTint: 0x1f2937,
    shoeTint: 0xf97316,
    hairTint: 0x1c1917,
    topRoughness: 0.72,
    topSheen: 0.55,
    topSheenColor: 0x1d4ed8
  },
  mehak: {
    // Mehak: Basant Queen in shimmering marigold-gold & magenta silk
    skinTint: 0xe7af8a,
    topTint: 0xf59e0b,
    bottomTint: 0xf43f5e,
    shoeTint: 0xfacc15,
    hairTint: 0x2c1a12,
    topRoughness: 0.38,
    topSheen: 0.90,
    topSheenColor: 0xec4899
  },
  areeba: {
    // Areeba: Neon Skater in turquoise cropped hoodie, neon rose shorts & dark ponytail
    skinTint: 0xe5aa84,
    topTint: 0x06b6d4,
    bottomTint: 0xf43f5e,
    shoeTint: 0x22d3ee,
    hairTint: 0x1b1512,
    topRoughness: 0.42,
    topSheen: 0.65,
    topSheenColor: 0x22d3ee
  },
  noor: {
    // Noor: Shahi Fort Explorer in royal emerald tunic & crimson/gold heritage
    skinTint: 0xe5ac86,
    topTint: 0x059669,
    bottomTint: 0x9f1239,
    shoeTint: 0xd97706,
    hairTint: 0x1a110e,
    rogueTint: 0x34d399,
    topRoughness: 0.42,
    topSheen: 0.85,
    topSheenColor: 0xfacc15
  },
  cricket: {
    // Sherry: Qaddafi Stadium Qalandar Striker in emerald green & white kit
    skinTint: 0xe2a57c,
    topTint: 0x15803d,
    bottomTint: 0xf8fafc,
    shoeTint: 0x16a34a,
    hairTint: 0x181310,
    topRoughness: 0.48,
    topSheen: 0.45,
    topSheenColor: 0x15803d
  },
  hira_punk: {
    // Hira: Walled City Street Rebel in terracotta-red jacket & dark jeans
    skinTint: 0xdf9f78,
    topTint: 0xc9422e,
    bottomTint: 0x1e293b,
    shoeTint: 0x18181b,
    hairTint: 0x1c1412,
    rogueTint: 0xf87171,
    topRoughness: 0.58,
    topSheen: 0.55,
    topSheenColor: 0xfbbf24
  },
  dervish: {
    // Sufi Dervish: Deep sapphire & antique gold mystic robe
    skinTint: 0xd99b72,
    topTint: 0x1e3a8a,
    bottomTint: 0x1e1b4b,
    shoeTint: 0x78350f,
    hairTint: 0xe2e8f0,
    headwearTint: 0x1e3a8a,
    mageTint: 0x60a5fa,
    topRoughness: 0.52,
    topSheen: 0.85,
    topSheenColor: 0xfacc15
  },
  ustad: {
    // Ustad Ji: Senior Kite Master in warm ochre/burgundy waistcoat & silver-white beard
    skinTint: 0xd6966e,
    topTint: 0x92400e,
    bottomTint: 0x292524,
    shoeTint: 0x78350f,
    hairTint: 0xe2e8f0,
    headwearTint: 0x7f1d1d,
    topRoughness: 0.62,
    topSheen: 0.55,
    topSheenColor: 0xfacc15
  },
  warden_runner: {
    // Inspector Chacha: Deep Punjab Warden navy & tactical gold
    skinTint: 0xd6966e,
    topTint: 0x193760,
    bottomTint: 0x0f172a,
    shoeTint: 0x111827,
    hairTint: 0x334155,
    topRoughness: 0.34,
    topMetalness: 0.55,
    topSheen: 0.45,
    topSheenColor: 0xfacc15
  },
  cyber_night: {
    // Tariq: Gulberg Cyber Night matte obsidian alloy plating & glowing electric cyan joints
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

/**
 * Upgrade all materials on a character rig for realistic PBR lighting & shading.
 */

const _customTexCache = new Map();

function hexToRgb(hex) {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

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

    // Gold zari side borders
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
  } else {
    // Zara: Crimson-magenta Anarkali dupatta with gold & ivory zari border
    const grad = ctx.createLinearGradient(0, 0, 256, 512);
    grad.addColorStop(0, '#be185d');
    grad.addColorStop(0.5, '#e11d74');
    grad.addColorStop(1, '#9d174d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 512);

    // Ornate gold & cream borders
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

function paintCustomOutfitTexture(origMap, modelStyle, slot) {
  if (typeof document === 'undefined') return null;
  const cacheKey = `${modelStyle}:${slot}`;
  if (_customTexCache.has(cacheKey)) return _customTexCache.get(cacheKey);

  const W = 512, H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');

  // Extract luminance shading from original RPM map so folds & seams stay realistic
  let lum = null;
  const img = origMap?.image;
  if (img && (img.width || img.naturalWidth)) {
    try {
      ctx.drawImage(img, 0, 0, W, H);
      const srcData = ctx.getImageData(0, 0, W, H).data;
      lum = new Float32Array(W * H);
      let sum = 0;
      for (let i = 0; i < W * H; i++) {
        const l = (0.299 * srcData[i * 4] + 0.587 * srcData[i * 4 + 1] + 0.114 * srcData[i * 4 + 2]) / 255;
        lum[i] = l;
        sum += l;
      }
      const avg = Math.max(0.18, sum / (W * H));
      for (let i = 0; i < W * H; i++) {
        // Normalize around 0.96 so dark navy original maps (like mehak_top) don't crush bright gold/magenta
        lum[i] = Math.max(0.45, Math.min(1.18, (lum[i] / avg) * 0.94));
      }
    } catch {
      lum = null;
    }
  }

  // Paint base & color-blocking design
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  if (slot === 'top') {
    if (modelStyle === 'rumi') {
      // Rumi: Emerald green hoodie with darker emerald cuffs/hem, gold drawstring tips & street-artist paint accents
      ctx.fillStyle = '#117a65';
      ctx.fillRect(0, 0, W, H);
      // Darker forest-emerald ribbed hem & sleeve cuffs
      ctx.fillStyle = '#0b5345';
      ctx.fillRect(0, H * 0.91, W, H * 0.09);
      ctx.fillRect(W * 0.35, H * 0.30, W * 0.65, H * 0.05);
      // Drawstring area (top-left of bilal_top UV)
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(W * 0.02, H * 0.25, W * 0.09, H * 0.24);
      // Subtle street-artist paint brushstrokes & flecks on sleeve & lower pocket
      const streaks = [
        [0.74, 0.20, 14, 3, -0.4, '#fbbf24'], [0.77, 0.23, 10, 2.5, -0.2, '#22d3ee'],
        [0.71, 0.24, 7, 2.5, 0.3, '#f43f5e'], [0.46, 0.84, 11, 2.5, -0.3, '#fbbf24'],
        [0.49, 0.87, 8, 2, 0.25, '#22d3ee']
      ];
      for (const [ux, uy, rw, rh, ang, col] of streaks) {
        ctx.save();
        ctx.translate(ux * W, uy * H);
        ctx.rotate(ang);
        ctx.fillStyle = col;
        ctx.fillRect(-rw * 0.5, -rh * 0.5, rw, rh);
        ctx.restore();
      }
    } else if (modelStyle === 'bilal') {
      // Bilal: Oversized sand-beige & royal cobalt-blue color-blocked hoodie (matching portrait!)
      ctx.fillStyle = '#e5d7bf';
      ctx.fillRect(0, 0, W, H);
      // Cobalt-blue lower torso & hem on front (x:0.33..0.88, y:0.68..1.0) & back (x:0..0.33, y:0.68..1.0)
      ctx.fillStyle = '#1d4ed8';
      ctx.fillRect(0, H * 0.68, W * 0.88, H * 0.32);
      // Crisp white color-block seam stripe
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, H * 0.67, W * 0.88, H * 0.022);
      // Cobalt sleeve cuffs (top-right sleeves in bilal_top UV)
      ctx.fillStyle = '#1d4ed8';
      ctx.fillRect(W * 0.35, H * 0.29, W * 0.65, H * 0.055);
      // Crisp white drawstrings
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(W * 0.02, H * 0.25, W * 0.09, H * 0.24);
    } else if (modelStyle === 'zara') {
      // Zara: Warm cream-ivory kameez with crimson-magenta & gold Anarkali embroidery
      ctx.fillStyle = '#faf3e6';
      ctx.fillRect(0, 0, W, H);
      // Neckline embroidered placket on front (x:0.14..0.30, y:0.03..0.24)
      ctx.fillStyle = '#d9266d';
      ctx.fillRect(W * 0.16, H * 0.03, W * 0.12, H * 0.21);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(W * 0.15, H * 0.03, W * 0.02, H * 0.21);
      ctx.fillRect(W * 0.27, H * 0.03, W * 0.02, H * 0.21);
      for (let y = H * 0.06; y < H * 0.22; y += 20) {
        drawGoldDiamond(ctx, W * 0.22, y, 6, '#fde047', '#9d174d');
      }
      // Embroidered waist belt/sash
      ctx.fillStyle = '#be185d';
      ctx.fillRect(0, H * 0.285, W * 0.95, H * 0.045);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(0, H * 0.285, W * 0.95, H * 0.01);
      ctx.fillRect(0, H * 0.32, W * 0.95, H * 0.01);
      // Lower kameez zari hem border (y:0.69..0.78)
      ctx.fillStyle = '#d9266d';
      ctx.fillRect(0, H * 0.69, W * 0.48, H * 0.07);
      ctx.fillRect(W * 0.52, H * 0.69, W * 0.48, H * 0.07);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(0, H * 0.685, W * 0.98, H * 0.014);
      for (let x = 20; x < W * 0.96; x += 28) {
        drawGoldDiamond(ctx, x, H * 0.725, 6, '#fde047', '#9d174d');
      }
      // Embroidered sleeve cuffs (bottom strip y:0.88..1.0)
      ctx.fillStyle = '#d9266d';
      ctx.fillRect(0, H * 0.92, W, H * 0.08);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(0, H * 0.91, W, H * 0.015);
    } else if (modelStyle === 'mehak') {
      // Mehak: Shimmering marigold-gold silk with magenta-rose & gold gotapati embroidery
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, '#fbbf24');
      g.addColorStop(0.5, '#f59e0b');
      g.addColorStop(1, '#d97706');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      // Magenta & gold embroidered yoke/collar (top-right front in mehak_top UV)
      ctx.fillStyle = '#db2777';
      ctx.fillRect(W * 0.50, H * 0.02, W * 0.46, H * 0.16);
      ctx.fillStyle = '#fde047';
      ctx.fillRect(W * 0.50, H * 0.17, W * 0.46, H * 0.022);
      // Center bodice gotapati panel
      ctx.fillStyle = '#be185d';
      ctx.fillRect(W * 0.64, H * 0.18, W * 0.18, H * 0.28);
      for (let y = H * 0.21; y < H * 0.44; y += 24) {
        drawGoldDiamond(ctx, W * 0.73, y, 8, '#fef08a', '#9d174d');
      }
      // Magenta & gold cuffs on sleeves (bottom-right)
      ctx.fillStyle = '#db2777';
      ctx.fillRect(W * 0.38, H * 0.91, W * 0.62, H * 0.09);
      ctx.fillStyle = '#fde047';
      ctx.fillRect(W * 0.38, H * 0.90, W * 0.62, H * 0.018);
    } else if (modelStyle === 'areeba') {
      // Areeba: Electric turquoise/cyan neon skater top with white & hot-pink racing stripes
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, '#0891b2');
      g.addColorStop(0.55, '#06b6d4');
      g.addColorStop(1, '#0e7490');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#f43f5e';
      ctx.fillRect(0, H * 0.42, W, H * 0.07);
      ctx.fillRect(0, H * 0.88, W, H * 0.12);
      ctx.fillStyle = '#f0fdfa';
      ctx.fillRect(0, H * 0.39, W, H * 0.03);
      ctx.fillRect(0, H * 0.49, W, H * 0.03);
      ctx.fillStyle = '#22d3ee';
      ctx.fillRect(W * 0.44, 0, W * 0.12, H * 0.38);
    } else if (modelStyle === 'noor') {
      // Noor: Royal emerald Mughal heritage tunic with antique gold diamond motifs & crimson hem
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#047857');
      g.addColorStop(1, '#065f46');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#9f1239';
      ctx.fillRect(0, H * 0.86, W, H * 0.14);
      ctx.fillRect(0, 0, W, H * 0.08);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(0, H * 0.84, W, H * 0.025);
      ctx.fillRect(0, H * 0.08, W, H * 0.02);
      for (let x = 32; x < W; x += 64) {
        drawGoldDiamond(ctx, x, H * 0.34, 10, '#fde047', '#9f1239');
        drawGoldDiamond(ctx, x + 32, H * 0.56, 12, '#facc15', '#7f1d1d');
      }
    } else if (modelStyle === 'hira_punk') {
      // Hira: Bold terracotta-red street rebel jacket with obsidian collar & amber seam stripes
      ctx.fillStyle = '#c2410c';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#18181b';
      ctx.fillRect(0, 0, W, H * 0.12);
      ctx.fillRect(0, H * 0.88, W, H * 0.12);
      ctx.fillRect(W * 0.46, 0, W * 0.08, H);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(W * 0.45, 0, W * 0.014, H);
      ctx.fillRect(W * 0.536, 0, W * 0.014, H);
      ctx.fillRect(0, H * 0.86, W, H * 0.022);
    } else if (modelStyle === 'cricket') {
      // Sherry: Qaddafi Stadium Qalandar emerald cricket jersey with crisp white collar & gold trim
      ctx.fillStyle = '#15803d';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, W, H * 0.11);
      ctx.fillRect(0, H * 0.44, W, H * 0.06);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(0, H * 0.50, W, H * 0.025);
      ctx.fillRect(0, H * 0.88, W, H * 0.04);
    } else if (modelStyle === 'warden_runner') {
      // Inspector Chacha: Deep Punjab Traffic Warden navy uniform with high-vis gold shoulder stripes
      ctx.fillStyle = '#172554';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, H * 0.84, W, H * 0.16);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(0, H * 0.16, W, H * 0.035);
      ctx.fillRect(0, H * 0.81, W, H * 0.03);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(W * 0.47, 0, W * 0.06, H * 0.80);
    } else if (modelStyle === 'cyber_night') {
      // Tariq: Matte obsidian Gulberg cyber jacket with electric cyan glowing seam stripes
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, H * 0.25, W, H * 0.20);
      ctx.fillStyle = '#22d3ee';
      ctx.fillRect(0, H * 0.24, W, H * 0.02);
      ctx.fillRect(0, H * 0.45, W, H * 0.02);
      ctx.fillRect(W * 0.48, 0, W * 0.04, H);
    }

  } else if (slot === 'bottom') {
    if (modelStyle === 'rumi') {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, 0, W, H);
    } else if (modelStyle === 'bilal') {
      ctx.fillStyle = '#1f2937';
      ctx.fillRect(0, 0, W, H);
    } else if (modelStyle === 'zara') {
      ctx.fillStyle = '#1e2438';
      ctx.fillRect(0, 0, W, H);
    } else if (modelStyle === 'mehak') {
      // Magenta festive trousers with gold zari ankle border
      ctx.fillStyle = '#be185d';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(0, H * 0.86, W, H * 0.06);
      ctx.fillStyle = '#fde047';
      ctx.fillRect(0, H * 0.84, W, H * 0.015);
    } else if (modelStyle === 'areeba') {
      ctx.fillStyle = '#f43f5e';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, H * 0.72, W, H * 0.28);
      ctx.fillStyle = '#22d3ee';
      ctx.fillRect(0, H * 0.70, W, H * 0.025);
    } else if (modelStyle === 'noor') {
      ctx.fillStyle = '#881337';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(0, H * 0.88, W, H * 0.04);
    } else if (modelStyle === 'hira_punk') {
      ctx.fillStyle = '#18181b';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#c2410c';
      ctx.fillRect(0, H * 0.48, W, H * 0.04);
    } else if (modelStyle === 'cricket') {
      ctx.fillStyle = '#f1f5f9';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#15803d';
      ctx.fillRect(0, H * 0.86, W, H * 0.14);
    } else if (modelStyle === 'warden_runner') {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(0, H * 0.12, W, H * 0.03);
    } else if (modelStyle === 'cyber_night') {
      ctx.fillStyle = '#020617';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#06b6d4';
      ctx.fillRect(0, H * 0.46, W, H * 0.03);
    }

  } else if (slot === 'footwear') {
    if (modelStyle === 'rumi') {
      ctx.fillStyle = '#f1f5f9';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#10b981';
      ctx.fillRect(0, H * 0.35, W, H * 0.25);
    } else if (modelStyle === 'bilal') {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#1d4ed8';
      ctx.fillRect(0, H * 0.35, W, H * 0.28);
    } else if (modelStyle === 'zara') {
      // Rich cognac-brown leather parkour boots
      ctx.fillStyle = '#6b3a1e';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#3b1f0e';
      ctx.fillRect(0, H * 0.78, W, H * 0.22);
    } else if (modelStyle === 'mehak') {
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#db2777';
      ctx.fillRect(0, H * 0.25, W, H * 0.22);
    }
  }

  // Multiply by original fabric luminance so 3D folds & shadows remain crisp
  if (lum) {
    const out = ctx.getImageData(0, 0, W, H);
    const d = out.data;
    for (let i = 0; i < W * H; i++) {
      const k = lum[i];
      d[i * 4] = Math.max(0, Math.min(255, Math.round(d[i * 4] * k)));
      d[i * 4 + 1] = Math.max(0, Math.min(255, Math.round(d[i * 4 + 1] * k)));
      d[i * 4 + 2] = Math.max(0, Math.min(255, Math.round(d[i * 4 + 2] * k)));
    }
    ctx.putImageData(out, 0, 0);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.flipY = origMap ? origMap.flipY : false;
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

  root.traverse((node) => {
    if (!node.isMesh || !node.material) return;
    const meshName = (node.name || '').toLowerCase();

    const process = (orig) => {
      if (!orig) return orig;
      if (seen.has(orig.uuid)) return seen.get(orig.uuid);

      const m = toPhysical(orig);
      const matName = (m.name || '').toLowerCase();
      // Crisp anisotropic filtering on all character maps so outfits & faces stay sharp at chase distance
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
        m.envMapIntensity = 1.85;
      }
      // 2. Teeth
      else if (/teeth/.test(matName) || /teeth/.test(meshName)) {
        m.roughness = 0.22;
        m.clearcoat = 0.5;
        m.envMapIntensity = 1.1;
      }
      // 3. Human Skin: warm subsurface-like sheen + micro-pore bump
      else if (/skin|head|body/.test(matName) && !/vanguard/.test(matName) && !/outfit/.test(matName)) {
        m.roughness = 0.50;
        m.metalness = 0.0;
        m.sheen = 0.34;
        m.sheenColor = new THREE.Color(0xff8a65);
        m.sheenRoughness = 0.65;
        m.ior = 1.42;
        m.envMapIntensity = 0.92;
        if (maps.skinBump && !m.normalMap) {
          m.bumpMap = maps.skinBump;
          m.bumpScale = 0.0035;
        }
        if (styleCfg?.skinTint && /wolf3d_skin|skin/.test(matName)) {
          // Subtle tint blend preserving baked facial shading
          m.color.lerp(new THREE.Color(styleCfg.skinTint), 0.35);
        }
      }
      // 4. Hair & Beard: natural keratin sheen
      else if (/hair|beard|eyebrow/.test(matName)) {
        m.roughness = 0.44;
        m.metalness = 0.04;
        m.sheen = 0.48;
        m.sheenColor = new THREE.Color(0x4b382c);
        m.sheenRoughness = 0.42;
        m.envMapIntensity = 1.05;
        if (styleCfg?.hairTint) {
          m.color.lerp(new THREE.Color(styleCfg.hairTint), 0.55);
        }
      }
      // 5. Glasses / Visor: sleek reflective lens
      else if (/glass|visor/.test(matName) || /glass|visor/.test(meshName)) {
        m.roughness = 0.08;
        m.metalness = 0.85;
        m.clearcoat = 1.0;
        m.clearcoatRoughness = 0.04;
        m.envMapIntensity = 1.7;
        if (warden) {
          m.color.setHex(0x0f172a);
          m.emissive = new THREE.Color(0x1e3a8a);
          m.emissiveIntensity = 0.25;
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
      // 6. Vanguard Tactical Warden Armor (chacha_soldier.glb)
      else if (/vanguard/.test(matName) || warden) {
        m.roughness = 0.34;
        m.metalness = 0.58;
        m.clearcoat = 0.22;
        m.envMapIntensity = 1.25;
        if ((warden || modelStyle === 'warden_runner') && /body/.test(matName)) {
          // Authentic Lahore Tactical Warden deep navy-steel tint
          m.color.lerp(new THREE.Color(warden ? 0x284775 : 0x193760), 0.62);
        }
      }
      // 6b. Tariq Cyber Night X-Bot (Beta_Joints_MAT + Beta_HighLimbsGeoSG2)
      else if (modelStyle === 'cyber_night' && /beta_/.test(matName)) {
        if (/joint/.test(matName)) {
          m.color.setHex(0x22d3ee);
          m.emissive = new THREE.Color(0x06b6d4);
          m.emissiveIntensity = 1.35;
          m.roughness = 0.20;
          m.metalness = 0.65;
        } else {
          m.color.setHex(0x111827);
          m.roughness = 0.22;
          m.metalness = 0.82;
          m.clearcoat = 0.45;
          m.envMapIntensity = 1.45;
        }
      }
      // 6c. KayKit Rogue / Mage textured characters (Noor, Hira, Sufi Dervish)
      else if (/rogue_texture|mage_texture/.test(matName)) {
        m.roughness = 0.56;
        m.metalness = 0.08;
        m.sheen = styleCfg?.topSheen ?? 0.65;
        if (styleCfg?.topSheenColor) m.sheenColor = new THREE.Color(styleCfg.topSheenColor);
        if (maps.clothBump && !m.normalMap) {
          m.bumpMap = maps.clothBump;
          m.bumpScale = 0.008;
        }
        if (styleCfg?.rogueTint) {
          m.color.lerp(new THREE.Color(styleCfg.rogueTint), 0.42);
        } else if (styleCfg?.mageTint) {
          m.color.lerp(new THREE.Color(styleCfg.mageTint), 0.38);
        }
      }
      // 6d. Areeba Skater (t-shirt, white top, short, belt)
      else if (modelStyle === 'areeba' && /t-shirt|short|belt|white/.test(matName)) {
        m.roughness = 0.42;
        m.sheen = 0.65;
        m.sheenColor = new THREE.Color(0x22d3ee);
        if (/t-shirt|white/.test(matName)) m.color.setHex(0x06b6d4);
        else if (/short/.test(matName)) m.color.setHex(0xf43f5e);
        else if (/belt/.test(matName)) m.color.setHex(0x22d3ee);
      }
      // 7. Footwear / Leather
      else if (/footwear|shoe|boot/.test(matName) || /feet/.test(meshName)) {
        m.roughness = 0.34;
        m.metalness = 0.08;
        m.clearcoat = 0.18;
        m.envMapIntensity = 1.1;
        if (['rumi', 'zara', 'bilal', 'mehak', 'areeba', 'noor', 'hira_punk', 'cricket', 'warden_runner', 'cyber_night'].includes(modelStyle)) {
          const customTex = paintCustomOutfitTexture(m.map, modelStyle, 'footwear');
          if (customTex) {
            m.map = customTex;
            m.color.setHex(0xffffff);
          }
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
          const paintedHeroStyles = new Set(['rumi', 'zara', 'bilal', 'mehak', 'areeba', 'noor', 'hira_punk', 'cricket', 'warden_runner', 'cyber_night']);
          if (paintedHeroStyles.has(modelStyle) && (/top/.test(matName) || /bottom/.test(matName))) {
            const slot = /top/.test(matName) ? 'top' : 'bottom';
            const customTex = paintCustomOutfitTexture(m.map, modelStyle, slot);
            if (customTex) {
              m.map = customTex;
              m.color.setHex(0xffffff);
            }
            if (slot === 'top') {
              if (styleCfg.topRoughness != null) m.roughness = styleCfg.topRoughness;
              if (styleCfg.topMetalness != null) m.metalness = styleCfg.topMetalness;
              if (styleCfg.topSheen != null) m.sheen = styleCfg.topSheen;
              if (styleCfg.topSheenColor != null) m.sheenColor = new THREE.Color(styleCfg.topSheenColor);
            }
          } else if (/top/.test(matName) && styleCfg.topTint != null) {
            m.color.lerp(new THREE.Color(styleCfg.topTint), 0.72);
            if (styleCfg.topRoughness != null) m.roughness = styleCfg.topRoughness;
            if (styleCfg.topMetalness != null) m.metalness = styleCfg.topMetalness;
            if (styleCfg.topSheen != null) m.sheen = styleCfg.topSheen;
            if (styleCfg.topSheenColor != null) m.sheenColor = new THREE.Color(styleCfg.topSheenColor);
          } else if (/bottom/.test(matName) && styleCfg.bottomTint != null) {
            m.color.lerp(new THREE.Color(styleCfg.bottomTint), 0.72);
          } else if (/headwear/.test(matName) && styleCfg.headwearTint != null) {
            m.color.lerp(new THREE.Color(styleCfg.headwearTint), 0.75);
          }
        }
      }
      // 9. T-Rex Mascot
      else if (modelStyle === 'dino') {
        m.roughness = 0.44;
        m.metalness = 0.04;
        m.clearcoat = 0.18;
        m.clearcoatRoughness = 0.45;
        m.envMapIntensity = 1.05;
        if (maps.scalesBump && /green/.test(matName)) {
          m.bumpMap = maps.scalesBump;
          m.bumpScale = 0.018;
        }
        if (/lightgreen/.test(matName)) m.color.lerp(new THREE.Color(0x4ade80), 0.75);
        else if (/green/.test(matName)) m.color.lerp(new THREE.Color(0x22c55e), 0.78);
        else if (/lightyellow|yellow/.test(matName)) m.color.lerp(new THREE.Color(0xfde047), 0.75);
        if (/black/.test(matName)) {
          m.roughness = 0.08;
          m.clearcoat = 0.9;
        }
      }
      // 10. Cyber-Bot X-7
      else if (modelStyle === 'robot') {
        if (/main|grey/.test(matName)) {
          m.metalness = 0.86;
          m.roughness = 0.22;
          m.clearcoat = 0.38;
          m.envMapIntensity = 1.45;
        } else {
          m.metalness = 0.45;
          m.roughness = 0.36;
          m.envMapIntensity = 1.1;
        }
      }

      seen.set(orig.uuid, m);
      return m;
    };

    node.material = Array.isArray(node.material)
      ? node.material.map(process)
      : process(node.material);
  });
}
