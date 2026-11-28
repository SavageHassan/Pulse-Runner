import * as THREE from 'three';

/**
 * Harborline palette and shared materials.
 *
 * Everything is generated in code — no external art is fetched — but textures
 * are real procedural canvases rather than flat colours, so concrete, canvas,
 * tile and water read as materials instead of plastic. Materials are shared and
 * created once; obstacles and props only ever reference them.
 */
export const PALETTE = {
  concrete: 0xd3c0a4,
  concreteWarm: 0xc2a884,
  concreteDark: 0x8e7d68,
  tealMetal: 0x2f6f6b,
  tealDark: 0x1f4b49,
  terracotta: 0xb4603a,
  terracottaDark: 0x8a4529,
  seaGlass: 0x8fd3c7,
  slate: 0x2b333d,
  slateLight: 0x4a5664,
  amber: 0xffb24d,
  amberHot: 0xff8f2e,
  danger: 0xe0533d,
  water: 0x3f5e5c,
  ocean: 0x44635f,
  wood: 0x8a6a45,
  woodDark: 0x5c4630,
  canvasRed: 0xb5503f,
  canvasTeal: 0x3a7f7a,
  canvasCream: 0xe7dcc4,
  rubber: 0x23282e,
  steel: 0x9aa3ab,
  glass: 0xa9c8c6,
  skin: 0xb8865f
};

function canvasTex(size, draw, { repeat = [1, 1], srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  draw(ctx, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function noise(ctx, size, { base, specks = 2400, light = 'rgba(255,255,255,.07)', dark = 'rgba(0,0,0,.09)' }) {
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < specks; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? light : dark;
    const r = Math.random() * 2.2;
    ctx.fillRect(Math.random() * size, Math.random() * size, r, r);
  }
  // large soft blotches = sun fading and water staining
  for (let i = 0; i < 16; i++) {
    const g = ctx.createRadialGradient(Math.random() * size, Math.random() * size, 2, Math.random() * size, Math.random() * size, size * 0.25);
    g.addColorStop(0, 'rgba(0,0,0,.05)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
}

let cache = null;

export function buildMaterials({ highContrast = false } = {}) {
  if (cache) return cache;

  const concreteTex = canvasTex(256, (ctx, s) => noise(ctx, s, { base: '#d3c0a4', specks: 3000 }), { repeat: [3, 3] });
  const roadTex = canvasTex(256, (ctx, s) => {
    noise(ctx, s, { base: '#9a8e7c', specks: 3400, light: 'rgba(255,255,255,.1)', dark: 'rgba(0,0,0,.16)' });
    // worn tyre tracks and patch repairs give the deck something to read
    ctx.fillStyle = 'rgba(48,44,40,.18)';
    ctx.fillRect(s * 0.16, 0, s * 0.12, s);
    ctx.fillRect(s * 0.70, 0, s * 0.12, s);
    for (let i = 0; i < 7; i++) {
      ctx.fillStyle = `rgba(${60 + Math.random() * 40},${56 + Math.random() * 36},${50 + Math.random() * 30},.14)`;
      const w = 20 + Math.random() * 70, h = 14 + Math.random() * 50;
      ctx.fillRect(Math.random() * s, Math.random() * s, w, h);
    }
    // cracks
    ctx.strokeStyle = 'rgba(30,26,22,.3)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 9; i++) {
      ctx.beginPath();
      let x = Math.random() * s, y = Math.random() * s;
      ctx.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += (Math.random() - 0.5) * 40; y += (Math.random() - 0.5) * 40; ctx.lineTo(x, y); }
      ctx.stroke();
    }
  }, { repeat: [2, 6] });
  const tileTex = canvasTex(256, (ctx, s) => {
    noise(ctx, s, { base: '#b4603a', specks: 1400 });
    ctx.strokeStyle = 'rgba(0,0,0,.22)'; ctx.lineWidth = 2;
    for (let i = 0; i <= 8; i++) { const p = (i / 8) * s; ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, s); ctx.stroke(); }
    for (let i = 0; i <= 4; i++) { const p = (i / 4) * s; ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(s, p); ctx.stroke(); }
  }, { repeat: [2, 2] });
  const stripeTex = canvasTex(128, (ctx, s) => {
    const bands = ['#e7dcc4', '#b5503f'];
    for (let i = 0; i < 8; i++) { ctx.fillStyle = bands[i % 2]; ctx.fillRect((i / 8) * s, 0, s / 8, s); }
    ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.fillRect(0, s * 0.82, s, s * 0.18);
  }, { repeat: [1, 1] });
  const metalTex = canvasTex(256, (ctx, s) => {
    noise(ctx, s, { base: '#2f6f6b', specks: 2000, light: 'rgba(180,220,210,.12)', dark: 'rgba(20,40,38,.2)' });
    for (let i = 0; i < 40; i++) { // oxidised streaks
      ctx.fillStyle = 'rgba(140,90,50,.10)';
      ctx.fillRect(Math.random() * s, Math.random() * s, 1.5, Math.random() * s * 0.4);
    }
  }, { repeat: [1, 1] });
  // Lit window grid. One texture, reused on every building face — this is the
  // single cheapest thing that makes a row of boxes read as a city at dusk.
  const windowTex = canvasTex(128, (ctx, s) => {
    ctx.fillStyle = '#20242a';
    ctx.fillRect(0, 0, s, s);
    const cols = 6, rows = 8;
    const w = s / cols, h = s / rows;
    const lit = ['#ffd9a0', '#ffe8c4', '#cfe4ff', '#ffc98a'];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const on = Math.random() > 0.42;
        ctx.fillStyle = on ? lit[Math.floor(Math.random() * lit.length)] : '#2b3138';
        ctx.fillRect(x * w + w * 0.18, y * h + h * 0.2, w * 0.64, h * 0.52);
        if (on && Math.random() > 0.6) {   // a silhouette in the window
          ctx.fillStyle = 'rgba(40,30,20,.55)';
          ctx.fillRect(x * w + w * 0.3 + Math.random() * w * 0.2, y * h + h * 0.34, w * 0.14, h * 0.38);
        }
      }
    }
  }, { repeat: [1, 1] });

  const signTex = canvasTex(128, (ctx, s) => {
    ctx.fillStyle = '#12161a';
    ctx.fillRect(0, 0, s, s);
    // abstract shop sign marks — shapes, not letters, so nothing is baked text
    const cols = ['#ff8f2e', '#8fd3c7', '#e7dcc4', '#b5503f'];
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = cols[i % cols.length];
      const y = 18 + i * 20;
      ctx.fillRect(14, y, 20 + Math.random() * 70, 9);
    }
  }, { repeat: [1, 1] });

  // Ballast: crushed stone. Grain size matters — too fine and it reads as
  // sand, too coarse and it reads as rubble.
  const ballastTex = canvasTex(256, (ctx, s) => {
    ctx.fillStyle = '#6b6862';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 2600; i++) {
      const g = 70 + Math.random() * 90;
      ctx.fillStyle = `rgb(${g},${g - 4 + Math.random() * 8},${g - 10})`;
      const r = 1.5 + Math.random() * 3.5;
      ctx.beginPath();
      ctx.ellipse(Math.random() * s, Math.random() * s, r, r * 0.8, Math.random() * 3, 0, 6.3);
      ctx.fill();
    }
  }, { repeat: [2, 8] });

  const sleeperTex = canvasTex(64, (ctx, s) => {
    ctx.fillStyle = '#4e463c';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = `rgba(${20 + Math.random() * 40},${16 + Math.random() * 30},${12 + Math.random() * 20},.5)`;
      ctx.fillRect(0, Math.random() * s, s, 1 + Math.random() * 2);
    }
  }, { repeat: [1, 1] });

  const waterTex = canvasTex(256, (ctx, s) => {
    noise(ctx, s, { base: '#3f5e5c', specks: 1200, light: 'rgba(200,240,235,.12)', dark: 'rgba(10,25,25,.18)' });
  }, { repeat: [4, 10] });

  const std = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, ...opts });

  const m = {
    textures: { concreteTex, roadTex, tileTex, stripeTex, metalTex, waterTex },

    // A touch of metalness and a tighter roughness let the sky probe show up
    // as a faint sheen on the deck, which is what stops it reading as paper.
    road: std(0xa99a85, { map: roadTex, roughness: 0.74, metalness: 0.08, envMapIntensity: 0.6 }),
    sidewalk: std(PALETTE.concrete, { map: concreteTex, roughness: 0.88 }),
    concrete: std(PALETTE.concrete, { map: concreteTex, roughness: 0.85 }),
    concreteDark: std(PALETTE.concreteDark, { map: concreteTex, roughness: 0.9 }),
    tile: std(PALETTE.terracotta, { map: tileTex, roughness: 0.6 }),
    metal: std(PALETTE.tealMetal, { map: metalTex, roughness: 0.42, metalness: 0.65 }),
    metalDark: std(PALETTE.tealDark, { roughness: 0.5, metalness: 0.6 }),
    steel: std(PALETTE.steel, { roughness: 0.35, metalness: 0.8 }),
    wood: std(PALETTE.wood, { roughness: 0.8 }),
    woodDark: std(PALETTE.woodDark, { roughness: 0.85 }),
    canvasStripe: std(0xffffff, { map: stripeTex, roughness: 0.75, side: THREE.DoubleSide }),
    canvasTeal: std(PALETTE.canvasTeal, { roughness: 0.78, side: THREE.DoubleSide }),
    rubber: std(PALETTE.rubber, { roughness: 0.95 }),
    glass: new THREE.MeshStandardMaterial({ color: PALETTE.glass, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.45 }),
    water: new THREE.MeshStandardMaterial({ color: PALETTE.water, map: waterTex, roughness: 0.15, metalness: 0.35, transparent: true, opacity: 0.82 }),
    ocean: new THREE.MeshStandardMaterial({ color: PALETTE.ocean, roughness: 0.22, metalness: 0.3 }),
    amberLamp: new THREE.MeshStandardMaterial({ color: PALETTE.amber, emissive: PALETTE.amberHot, emissiveIntensity: 0.9, roughness: 0.4 }),
    seaGlass: std(PALETTE.seaGlass, { roughness: 0.3, metalness: 0.2, emissive: PALETTE.seaGlass, emissiveIntensity: 0.25 }),

    // Hazard materials: shape carries the meaning, colour reinforces it.
    hazBlock: std(highContrast ? 0xff4b2e : PALETTE.terracottaDark, { roughness: 0.7 }),
    hazLow: std(highContrast ? 0xffd400 : PALETTE.amber, { roughness: 0.6 }),
    hazOver: std(highContrast ? 0x00e0ff : PALETTE.seaGlass, { roughness: 0.5, metalness: 0.4 }),
    hazEdge: new THREE.MeshStandardMaterial({ color: highContrast ? 0xffffff : PALETTE.amber, emissive: highContrast ? 0xffffff : PALETTE.amberHot, emissiveIntensity: 0.9, roughness: 0.4 }),
    hazStripe: std(0x1a1a1a, { roughness: 0.75 }),
    tram: std(highContrast ? 0xff2e2e : PALETTE.canvasRed, { roughness: 0.45, metalness: 0.35 }),

    // Kept modest: with bloom on, a bright emissive capsule every few metres
    // turns the whole trail into one white smear.
    capsule: new THREE.MeshStandardMaterial({ color: PALETTE.seaGlass, emissive: PALETTE.seaGlass, emissiveIntensity: 0.5, roughness: 0.25, metalness: 0.2 }),
    // Ghost: front faces only and a low alpha, because a translucent figure made
    // of ~20 stacked boxes otherwise accumulates into an opaque white blob that
    // could hide a hazard behind it.
    ghost: new THREE.MeshBasicMaterial({ color: PALETTE.seaGlass, transparent: true, opacity: 0.19, depthWrite: false, side: THREE.FrontSide }),

    // Emissive so the windows read at dusk and the bloom pass picks them up.
    windows: new THREE.MeshStandardMaterial({
      map: windowTex, emissiveMap: windowTex, emissive: 0xffffff,
      emissiveIntensity: 0.85, roughness: 0.5, metalness: 0.1
    }),
    sign: new THREE.MeshStandardMaterial({
      map: signTex, emissiveMap: signTex, emissive: 0xffffff,
      emissiveIntensity: 0.7, roughness: 0.6, side: THREE.DoubleSide
    }),

    // ---- railway ----------------------------------------------------------
    ballast: std(0x7a766e, { map: ballastTex, roughness: 0.96, metalness: 0.02 }),
    sleeper: std(0x5c5247, { map: sleeperTex, roughness: 0.88 }),
    // Rail head is polished by use; the web and foot stay dull and rusty.
    railSteel: std(0xb9bec4, { roughness: 0.22, metalness: 0.92, envMapIntensity: 1.2 }),
    railRust: std(0x6e5243, { roughness: 0.85, metalness: 0.3 }),
    trainLivery: [
      std(0xe8533a, { roughness: 0.38, metalness: 0.28, envMapIntensity: 0.9 }),
      std(0x2f8fd0, { roughness: 0.38, metalness: 0.28, envMapIntensity: 0.9 }),
      std(0xf0b429, { roughness: 0.38, metalness: 0.28, envMapIntensity: 0.9 }),
      std(0x7ac74f, { roughness: 0.38, metalness: 0.28, envMapIntensity: 0.9 })
    ],
    trainShell: std(0xdfe4e8, { roughness: 0.34, metalness: 0.35, envMapIntensity: 1.0 }),
    trainSkirt: std(0x39414a, { roughness: 0.6, metalness: 0.4 }),
    trainGlass: new THREE.MeshStandardMaterial({
      color: 0x2a3b45, roughness: 0.08, metalness: 0.5, envMapIntensity: 1.4,
      transparent: true, opacity: 0.72
    }),
    headlight: new THREE.MeshStandardMaterial({
      color: 0xfff6dd, emissive: 0xfff0cc, emissiveIntensity: 2.6, roughness: 0.2
    }),
    taillight: new THREE.MeshStandardMaterial({
      color: 0xff5a44, emissive: 0xff2a14, emissiveIntensity: 2.2, roughness: 0.3
    }),
    cabinLight: new THREE.MeshStandardMaterial({
      color: 0xdff0ff, emissive: 0xcfe6ff, emissiveIntensity: 1.1, roughness: 0.5
    }),

    building: [
      std(0xcbb393, { map: concreteTex, roughness: 0.9 }),
      std(0xb9a284, { map: concreteTex, roughness: 0.9 }),
      std(0xa7906f, { map: concreteTex, roughness: 0.92 }),
      std(0xd6c3a6, { map: concreteTex, roughness: 0.88 })
    ],
    shopfront: [std(0x2f6f6b, { roughness: 0.6 }), std(0xb5503f, { roughness: 0.62 }), std(0x4a6b8a, { roughness: 0.6 }), std(0xc08a3e, { roughness: 0.6 })]
  };

  cache = m;
  return m;
}

export function setHighContrast(on) {
  if (!cache) return;
  cache.hazBlock.color.setHex(on ? 0xff4b2e : PALETTE.terracottaDark);
  cache.hazLow.color.setHex(on ? 0xffd400 : PALETTE.amber);
  cache.hazOver.color.setHex(on ? 0x00e0ff : PALETTE.seaGlass);
  cache.hazEdge.color.setHex(on ? 0xffffff : PALETTE.amber);
  cache.hazEdge.emissive.setHex(on ? 0xffffff : PALETTE.amberHot);
  cache.tram.color.setHex(on ? 0xff2e2e : PALETTE.canvasRed);
}

export function disposeMaterials() {
  if (!cache) return;
  const seen = new Set();
  const walk = (v) => {
    if (!v || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (v.isTexture) { v.dispose(); return; }
    if (v.isMaterial) { for (const k of Object.keys(v)) if (v[k]?.isTexture) v[k].dispose(); v.dispose(); return; }
    if (typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(cache);
  cache = null;
}
