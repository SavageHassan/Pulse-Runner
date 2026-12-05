import * as THREE from 'three';
import { ART_ASSETS } from './ArtAssets.js';

/**
 * Procedural 512x512 hand-painted texture studio for Pulse Runner: Lahore Streets.
 *
 * Gives buildings, rickshaws, bazaar signs, awnings, and roads vibrant,
 * Subway Surfers-style stylized detail instead of flat solid colours.
 */

function makeCanvas(w, h, draw, { repeat = [1, 1], srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = 4;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 1. Rich Mughal Haveli / Androon Lahore painted sandstone & arched-window facade */
function buildMughalFacadeTex(wallHex, trimHex, accentHex) {
  return makeCanvas(512, 512, (ctx, w, h) => {
    // Warm sunlit plaster/sandstone gradient
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, wallHex);
    g.addColorStop(1, trimHex);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Subtle hand-painted brick courses
    ctx.strokeStyle = 'rgba(70, 28, 12, 0.14)';
    ctx.lineWidth = 2;
    for (let y = 0; y < h; y += 24) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      const off = (y / 24) % 2 === 0 ? 0 : 28;
      for (let x = off; x < w; x += 56) {
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 24); ctx.stroke();
      }
    }

    // Ornamental Mughal horizontal frieze bands
    ctx.fillStyle = accentHex;
    ctx.fillRect(0, 22, w, 18);
    ctx.fillRect(0, 248, w, 14);
    ctx.fillStyle = '#fff3d6';
    for (let x = 16; x < w; x += 32) {
      ctx.beginPath(); ctx.arc(x, 31, 5, 0, Math.PI * 2); ctx.fill();
    }

    // Two rows of glowing scalloped Mughal arched windows
    const drawArchWindow = (cx, topY, ww, wh) => {
      // Carved stone outer frame
      ctx.fillStyle = '#fff0d4';
      ctx.beginPath();
      ctx.moveTo(cx - ww / 2 - 8, topY + wh);
      ctx.lineTo(cx - ww / 2 - 8, topY + 36);
      ctx.quadraticCurveTo(cx - ww / 2 - 8, topY + 8, cx, topY - 12);
      ctx.quadraticCurveTo(cx + ww / 2 + 8, topY + 8, cx + ww / 2 + 8, topY + 36);
      ctx.lineTo(cx + ww / 2 + 8, topY + wh);
      ctx.closePath();
      ctx.fill();

      // Warm glowing interior window
      const wg = ctx.createLinearGradient(0, topY, 0, topY + wh);
      wg.addColorStop(0, '#ffe89e');
      wg.addColorStop(0.6, '#ffaa44');
      wg.addColorStop(1, '#7a3518');
      ctx.fillStyle = wg;
      ctx.beginPath();
      ctx.moveTo(cx - ww / 2, topY + wh - 4);
      ctx.lineTo(cx - ww / 2, topY + 38);
      ctx.quadraticCurveTo(cx - ww / 2, topY + 14, cx, topY);
      ctx.quadraticCurveTo(cx + ww / 2, topY + 14, cx + ww / 2, topY + 38);
      ctx.lineTo(cx + ww / 2, topY + wh - 4);
      ctx.closePath();
      ctx.fill();

      // Carved wooden jali lattice bars
      ctx.strokeStyle = '#5c2c16';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(cx, topY + 4); ctx.lineTo(cx, topY + wh - 4);
      ctx.moveTo(cx - ww / 2, topY + wh * 0.55); ctx.lineTo(cx + ww / 2, topY + wh * 0.55);
      ctx.stroke();

      // Wooden sill
      ctx.fillStyle = '#4a2312';
      ctx.fillRect(cx - ww / 2 - 12, topY + wh - 4, ww + 24, 12);
    };

    for (const cx of [100, 256, 412]) {
      drawArchWindow(cx, 72, 92, 148);
      drawArchWindow(cx, 294, 98, 168);
    }
  });
}

/** 2. Authentic Pakistani Truck-Art painted panel texture (rickshaws, vans & stalls) */
function buildTruckArtTex() {
  return makeCanvas(512, 256, (ctx, w, h) => {
    // Rich emerald-green base (classic Lahore rickshaw / truck art)
    ctx.fillStyle = '#0f8a4b';
    ctx.fillRect(0, 0, w, h);

    // Top & bottom vibrant marigold + magenta scalloped borders
    ctx.fillStyle = '#ffc72c';
    ctx.fillRect(0, 0, w, 34);
    ctx.fillRect(0, h - 34, w, 34);
    ctx.fillStyle = '#e11d74';
    ctx.fillRect(0, 34, w, 16);
    ctx.fillRect(0, h - 50, w, 16);

    // Alternating geometric diamond & triangle border motifs
    for (let x = 16; x < w; x += 32) {
      ctx.fillStyle = '#0284c7';
      ctx.beginPath();
      ctx.moveTo(x, 4); ctx.lineTo(x + 12, 17); ctx.lineTo(x, 30); ctx.lineTo(x - 12, 17);
      ctx.closePath(); ctx.fill();

      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.moveTo(x, h - 30); ctx.lineTo(x + 12, h - 17); ctx.lineTo(x, h - 4); ctx.lineTo(x - 12, h - 17);
      ctx.closePath(); ctx.fill();
    }

    // Center ornamental truck-art rosettes & floral medallions
    const drawFlower = (cx, cy, r) => {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ctx.fillStyle = i % 2 === 0 ? '#ff3366' : '#ffbe0b';
        ctx.beginPath();
        ctx.ellipse(cx + Math.cos(a) * r * 0.65, cy + Math.sin(a) * r * 0.65, r * 0.42, r * 0.24, a, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.34, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.14, 0, Math.PI * 2); ctx.fill();
    };

    for (const cx of [74, 196, 316, 438]) {
      // Ornamental arch frame
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 5;
      ctx.strokeRect(cx - 46, 62, 92, 132);
      drawFlower(cx, 128, 34);
    }
  });
}

/** 3. Hand-painted Lahore Bazaar shop signboards */
function buildBazaarSignTex(title, sub, bgHex, borderHex) {
  return makeCanvas(512, 192, (ctx, w, h) => {
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, w, h);

    // Ornate double gold border
    ctx.strokeStyle = borderHex;
    ctx.lineWidth = 12;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.strokeStyle = '#fff7d6';
    ctx.lineWidth = 3;
    ctx.strokeRect(22, 22, w - 44, h - 44);

    // Corner stars
    ctx.fillStyle = borderHex;
    for (const [x, y] of [[42, 42], [w - 42, 42], [42, h - 42], [w - 42, h - 42]]) {
      ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill();
    }

    // Bold hand-painted shop title
    ctx.fillStyle = '#fff9e6';
    ctx.font = '900 46px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, w / 2, h * 0.44);

    ctx.fillStyle = borderHex;
    ctx.font = '800 24px system-ui, -apple-system, sans-serif';
    ctx.fillText(sub, w / 2, h * 0.74);
  });
}

/** 4. Vibrant Subway Surfers-style striped bazaar awning texture */
function buildAwningTex(colA, colB) {
  return makeCanvas(256, 256, (ctx, w, h) => {
    const stripes = 8;
    const sw = w / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? colA : colB;
      ctx.fillRect(i * sw, 0, sw + 1, h);
    }
    // Soft shadow near bottom edge + golden trim
    const g = ctx.createLinearGradient(0, h * 0.7, 0, h);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.22)');
    ctx.fillStyle = g;
    ctx.fillRect(0, h * 0.7, w, h * 0.3);
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(0, h - 18, w, 12);
  });
}

/** 5. High-res Lahore Boulevard asphalt texture with crisp lane paint & grain */
function buildLahoreRoadTex() {
  return makeCanvas(256, 512, (ctx, w, h) => {
    // Rich stylized dark slate-blue asphalt (reads way cleaner than muddy grey!)
    ctx.fillStyle = '#363b47';
    ctx.fillRect(0, 0, w, h);

    // Subtle sunlit center sheen
    const sheen = ctx.createLinearGradient(0, 0, w, 0);
    sheen.addColorStop(0, 'rgba(20,24,34,0.28)');
    sheen.addColorStop(0.5, 'rgba(255,238,200,0.09)');
    sheen.addColorStop(1, 'rgba(20,24,34,0.28)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, w, h);

    // Fine stylized asphalt speckles
    for (let i = 0; i < 1600; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(10,12,18,0.12)';
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 3);
    }

    // Crisp painted white/cream dashed lane markers down both lane edges
    ctx.fillStyle = '#fff3d1';
    ctx.fillRect(4, h * 0.14, 12, h * 0.34);
    ctx.fillRect(4, h * 0.64, 12, h * 0.30);
    ctx.fillRect(w - 16, h * 0.14, 12, h * 0.34);
    ctx.fillRect(w - 16, h * 0.64, 12, h * 0.30);

    // Subtle yellow road reflector studs
    ctx.fillStyle = '#ffc83d';
    ctx.fillRect(6, h * 0.54, 8, 12);
    ctx.fillRect(w - 14, h * 0.54, 8, 12);
  });
}

/** 6. Terracotta brick herringbone pavement texture for Lahore sidewalks */
function buildBrickSidewalkTex() {
  return makeCanvas(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#c4835a';
    ctx.fillRect(0, 0, w, h);
    const bw = 64, bh = 32;
    for (let row = 0; row < h / bh; row++) {
      const off = (row % 2) * (bw / 2);
      for (let col = -1; col <= w / bw; col++) {
        ctx.fillStyle = (row + col) % 3 === 0 ? '#b67149' : (row + col) % 3 === 1 ? '#d19268' : '#c48158';
        ctx.fillRect(col * bw + off + 2, row * bh + 2, bw - 4, bh - 4);
      }
    }
  }, { repeat: [1, 8] });
}

/** 7. Gulberg / MM Alam Night Strip modern neon café facade */
function buildNeonCafeTex(neonHex, title) {
  return makeCanvas(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#1d2438';
    ctx.fillRect(0, 0, w, h);

    // Warm glowing modern café windows
    const wg = ctx.createLinearGradient(0, 260, 0, 490);
    wg.addColorStop(0, '#ffe6a3');
    wg.addColorStop(0.5, '#ff9f43');
    wg.addColorStop(1, '#5e2c20');
    ctx.fillStyle = wg;
    ctx.fillRect(34, 270, w - 68, 210);

    // Modern window mullions
    ctx.strokeStyle = '#181e2e';
    ctx.lineWidth = 8;
    ctx.strokeRect(34, 270, w - 68, 210);
    ctx.beginPath();
    ctx.moveTo(w / 2, 270); ctx.lineTo(w / 2, 480);
    ctx.moveTo(34, 375); ctx.lineTo(w - 34, 375);
    ctx.stroke();

    // Upper floor warm lit glass
    ctx.fillStyle = '#2d3b59';
    ctx.fillRect(42, 48, w - 84, 130);
    ctx.fillStyle = 'rgba(255, 224, 140, 0.45)';
    ctx.fillRect(54, 60, 180, 106);
    ctx.fillRect(278, 60, 180, 106);

    // Bright neon banner strip
    ctx.fillStyle = '#111626';
    ctx.fillRect(24, 194, w - 48, 62);
    ctx.strokeStyle = neonHex;
    ctx.lineWidth = 6;
    ctx.strokeRect(26, 196, w - 52, 58);

    ctx.fillStyle = neonHex;
    ctx.font = '900 34px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, w / 2, 226);
  });
}

let cached = null;

export function getLahoreAssets() {
  if (cached) return cached;

  const facades = [
    new THREE.MeshStandardMaterial({ map: buildMughalFacadeTex('#df8b57', '#b55632', '#e8a838'), roughness: 0.72 }),
    new THREE.MeshStandardMaterial({ map: buildMughalFacadeTex('#e9b977', '#c58344', '#c9382b'), roughness: 0.72 }),
    new THREE.MeshStandardMaterial({ map: buildMughalFacadeTex('#d66a4a', '#9e3e29', '#f4c430'), roughness: 0.74 }),
    new THREE.MeshStandardMaterial({ map: buildMughalFacadeTex('#e8cfa2', '#bfa074', '#16806c'), roughness: 0.72 })
  ];

  const loader = new THREE.TextureLoader();
  const loadDataTex = (uri) => {
    const t = loader.load(uri);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  const haveliArtTex = ART_ASSETS.haveli ? loadDataTex(ART_ASSETS.haveli) : null;
  const truckArtTex = ART_ASSETS.truckArt ? loadDataTex(ART_ASSETS.truckArt) : buildTruckArtTex();
  const trainArtTex = ART_ASSETS.train ? loadDataTex(ART_ASSETS.train) : truckArtTex;
  const skylineArtTex = ART_ASSETS.skyline ? loadDataTex(ART_ASSETS.skyline) : null;
  const railTrackTex = ART_ASSETS.railTrack ? loadDataTex(ART_ASSETS.railTrack) : null;
  if (railTrackTex) { railTrackTex.wrapS = THREE.RepeatWrapping; railTrackTex.wrapT = THREE.RepeatWrapping; railTrackTex.repeat.set(1, 2); }
  const anarkaliArtTex = ART_ASSETS.anarkaliArt ? loadDataTex(ART_ASSETS.anarkaliArt) : null;
  const mallGpoArtTex = ART_ASSETS.mallGpoArt ? loadDataTex(ART_ASSETS.mallGpoArt) : null;
  const coinArtTex = ART_ASSETS.coinArt ? loadDataTex(ART_ASSETS.coinArt) : null;

  const railTrack = railTrackTex ? new THREE.MeshStandardMaterial({ map: railTrackTex, roughness: 0.72, metalness: 0.12 }) : null;
  const anarkaliArt = anarkaliArtTex ? new THREE.MeshStandardMaterial({ map: anarkaliArtTex, roughness: 0.62 }) : null;
  const mallGpoArt = mallGpoArtTex ? new THREE.MeshStandardMaterial({ map: mallGpoArtTex, roughness: 0.65 }) : null;
  const coinFace = coinArtTex ? new THREE.MeshStandardMaterial({ map: coinArtTex, emissive: 0xffb800, emissiveIntensity: 0.35, roughness: 0.25, metalness: 0.55 }) : null;

  const haveliArt = [0xffffff, 0xffe4cc, 0xffe8f0, 0xe8fff5].map((tint) =>
    new THREE.MeshStandardMaterial({ map: haveliArtTex, color: tint, roughness: 0.65, metalness: 0.05 })
  );
  const truckArt = new THREE.MeshStandardMaterial({
    map: truckArtTex, roughness: 0.36, metalness: 0.16
  });
  const trainArt = new THREE.MeshStandardMaterial({
    map: trainArtTex, roughness: 0.34, metalness: 0.22
  });
  const skylineArt = skylineArtTex
    ? new THREE.MeshBasicMaterial({ map: skylineArtTex, fog: false, side: THREE.BackSide, depthWrite: false })
    : null;

  const signs = [
    new THREE.MeshStandardMaterial({ map: buildBazaarSignTex('LAHORE CHAI', 'HOT SAMOSA & JALEBI', '#b91c1c', '#facc15'), roughness: 0.4, emissive: 0x331108, emissiveIntensity: 0.35 }),
    new THREE.MeshStandardMaterial({ map: buildBazaarSignTex('FOOD STREET', 'ANDROON LAHORE', '#0f766e', '#fde047'), roughness: 0.4, emissive: 0x062b28, emissiveIntensity: 0.35 }),
    new THREE.MeshStandardMaterial({ map: buildBazaarSignTex('ANARKALI', 'BAZAAR & KITES', '#9d174d', '#fbbf24'), roughness: 0.4, emissive: 0x2e0818, emissiveIntensity: 0.35 }),
    new THREE.MeshStandardMaterial({ map: buildBazaarSignTex('DESI SWEETS', 'LASSI & BARFI', '#1d4ed8', '#facc15'), roughness: 0.4, emissive: 0x0a1c4a, emissiveIntensity: 0.35 })
  ];

  const awnings = [
    new THREE.MeshStandardMaterial({ map: buildAwningTex('#e11d48', '#fff7e6'), roughness: 0.65, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ map: buildAwningTex('#0d9488', '#fef08a'), roughness: 0.65, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ map: buildAwningTex('#ea580c', '#fff3d6'), roughness: 0.65, side: THREE.DoubleSide })
  ];

  const neonCafes = [
    new THREE.MeshStandardMaterial({ map: buildNeonCafeTex('#22d3ee', 'MM ALAM CAFE'), roughness: 0.42, emissive: 0x103042, emissiveIntensity: 0.45 }),
    new THREE.MeshStandardMaterial({ map: buildNeonCafeTex('#f43f5e', 'LAHORE NIGHTS'), roughness: 0.42, emissive: 0x380c18, emissiveIntensity: 0.45 }),
    new THREE.MeshStandardMaterial({ map: buildNeonCafeTex('#fbbf24', 'GULBERG CHAI'), roughness: 0.42, emissive: 0x332208, emissiveIntensity: 0.45 })
  ];

  const _loadTileTex = (uri, rx, ry) => {
    const tex = new THREE.TextureLoader().load(uri);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(rx, ry);
    tex.anisotropy = 8;
    return tex;
  };

  const road = new THREE.MeshStandardMaterial({
    map: ART_ASSETS.realLahoreRoad ? _loadTileTex(ART_ASSETS.realLahoreRoad, 1, 1) : buildLahoreRoadTex(),
    roughness: 0.84, metalness: 0.04, envMapIntensity: 0.45
  });

  const sidewalk = new THREE.MeshStandardMaterial({
    map: ART_ASSETS.realLahoreBrick ? _loadTileTex(ART_ASSETS.realLahoreBrick, 1.5, 14) : buildBrickSidewalkTex(),
    roughness: 0.88, metalness: 0.02, envMapIntensity: 0.35
  });

  const goldCoin = new THREE.MeshStandardMaterial({
    color: 0xffd43b, emissive: 0xffa800, emissiveIntensity: 0.55, roughness: 0.22, metalness: 0.75
  });

  cached = { facades, haveliArt, truckArt, trainArt, skylineArt, railTrack, anarkaliArt, mallGpoArt, coinFace, signs, awnings, neonCafes, road, sidewalk, goldCoin };
  return cached;
}
