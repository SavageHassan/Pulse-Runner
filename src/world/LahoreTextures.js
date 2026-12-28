import * as THREE from 'three';
import { buildWaterMat } from './Mirror.js';
import { surfaceDetail } from './SurfaceDetail.js';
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
  tex.anisotropy = 8;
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

/** 5. Rich weathered Lahore Urban Avenue asphalt texture with tire tracks & crisp reflective lane markings */
function buildLahoreRoadTex(crosswalk = false) {
  return makeCanvas(256, 512, (ctx, w, h) => {
    // Rich dark slate asphalt (crisp contrast with gold coins, cars & shadows)
    ctx.fillStyle = '#6d6a69';
    ctx.fillRect(0, 0, w, h);
    // Broad stains and repair patches, so the lane is not one flat tone
    for (let i = 0; i < 9; i++) {
      const px = (i * 97) % w;
      const py = (i * 211) % h;
      const pg = ctx.createRadialGradient(px, py, 4, px, py, 90);
      pg.addColorStop(0, i % 2 ? 'rgba(20,22,28,0.16)' : 'rgba(190,180,165,0.10)');
      pg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = pg;
      ctx.fillRect(0, 0, w, h);
    }

    // Subtle tonal depth + worn twin tire tracks running down each lane
    const sheen = ctx.createLinearGradient(0, 0, w, 0);
    sheen.addColorStop(0, 'rgba(12,16,24,0.28)');
    sheen.addColorStop(0.24, 'rgba(18,22,30,0.16)');
    sheen.addColorStop(0.5, 'rgba(255,255,255,0.045)');
    sheen.addColorStop(0.76, 'rgba(18,22,30,0.16)');
    sheen.addColorStop(1, 'rgba(12,16,24,0.28)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, w, h);

    // Tire wear strips
    ctx.fillStyle = 'rgba(14,18,24,0.15)';
    ctx.fillRect(w * 0.19, 0, w * 0.14, h);
    ctx.fillRect(w * 0.67, 0, w * 0.14, h);

    // Fine aggregate mineral grain
    for (let i = 0; i < 5200; i++) {
      ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(8,12,18,0.16)';
      const gx = Math.sin(i * 12.9898) * 43758.5453;
      const gy = Math.sin(i * 78.233) * 24634.6345;
      ctx.fillRect((gx - Math.floor(gx)) * w, (gy - Math.floor(gy)) * h, 1.5, 1.5);
    }

    // Subtle hairline weathered tar seam
    ctx.strokeStyle = 'rgba(15, 19, 26, 0.28)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 0);
    ctx.lineTo(w * 0.5 + 3, h * 0.45);
    ctx.lineTo(w * 0.5 - 2, h);
    ctx.stroke();

    if (crosswalk) {
      // Crisp white zebra pedestrian crossing bars with subtle edge wear
      ctx.fillStyle = 'rgba(248, 250, 252, 0.94)';
      for (let x = 22; x < w - 26; x += 48) {
        ctx.fillRect(x, h * 0.22, 26, h * 0.56);
      }
      ctx.fillStyle = 'rgba(45, 52, 64, 0.10)';
      ctx.fillRect(w * 0.19, h * 0.22, w * 0.14, h * 0.56);
      ctx.fillRect(w * 0.67, h * 0.22, w * 0.14, h * 0.56);
    }

    // Crisp reflective dashed lane markings along lane borders
    ctx.fillStyle = '#f8fafc';
    // Flush to the tile edge, so neighbouring lanes join into one line
    for (const lx of [0, w - 6]) ctx.fillRect(lx, h * 0.22, 6, h * 0.56);
    // Subtle amber cat-eye reflector stud hint between dashes
    ctx.fillStyle = 'rgba(251, 191, 36, 0.72)';
    ctx.fillRect(0, h * 0.06, 5, 9);
    ctx.fillRect(w - 5, h * 0.06, 5, 9);
  });
}

/** 6. Detailed architectural interlocking concrete paver sidewalk texture */
function buildBrickSidewalkTex() {
  return makeCanvas(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#a99d8a';
    ctx.fillRect(0, 0, w, h);
    const sz = 64;
    for (let row = 0; row < h / sz; row++) {
      const off = (row % 2) * (sz / 2);
      for (let col = -1; col < w / sz + 1; col++) {
        const px = col * sz + off;
        const py = row * sz;
        const shade = (row + col) % 2 === 0 ? '#c9bda8' : '#bbae98';
        ctx.fillStyle = shade;
        ctx.fillRect(px + 2, py + 2, sz - 4, sz - 4);
        // Subtle sunlit top/left bevel highlight & bottom/right joint AO
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        ctx.fillRect(px + 2, py + 2, sz - 4, 2);
        ctx.fillStyle = 'rgba(71,85,105,0.16)';
        ctx.fillRect(px + 2, py + sz - 4, sz - 4, 2);
      }
    }
    for (let i = 0; i < 420; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(51,65,85,0.06)';
      ctx.fillRect((i * 47) % w, (i * 97) % h, 2, 2);
    }
  }, { repeat: [2, 16] });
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

function buildFlyingCarpetTex() {
  return makeCanvas(512, 512, (ctx, w, h) => {
    // Rich Mughal Haveli deep crimson & royal sapphire woven carpet base
    ctx.fillStyle = '#881337';
    ctx.fillRect(0, 0, w, h);

    // Outer turquoise & gold Sheesh Mahal (Hall of Mirrors) filigree border
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 18;
    ctx.strokeRect(14, 14, w - 28, h - 28);
    ctx.fillStyle = '#0f766e';
    ctx.fillRect(34, 34, w - 68, h - 68);
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 8;
    ctx.strokeRect(52, 52, w - 104, h - 104);

    // Inner royal indigo sanctuary panel
    ctx.fillStyle = '#1e1b4b';
    ctx.fillRect(68, 68, w - 136, h - 136);

    // Repeating Mian Sultan's Haveli stucco-and-mirror geometric star-lattice (Ayina-kari)
    const drawMirrorDiamond = (cx, cy, r, fillHex) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(0, -r - 4); ctx.lineTo(r + 4, 0); ctx.lineTo(0, r + 4); ctx.lineTo(-r - 4, 0);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = fillHex;
      ctx.beginPath();
      ctx.moveTo(0, -r); ctx.lineTo(r, 0); ctx.lineTo(0, r); ctx.lineTo(-r, 0);
      ctx.closePath(); ctx.fill();
      // Mirror specular glint
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.moveTo(-r * 0.35, -r * 0.25); ctx.lineTo(0, -r * 0.65); ctx.lineTo(r * 0.2, -r * 0.15);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    };

    // Border mirror jewels along all 4 sides
    for (let i = 72; i <= w - 72; i += 46) {
      drawMirrorDiamond(i, 43, 8, '#bae6fd');
      drawMirrorDiamond(i, h - 43, 8, '#bae6fd');
      drawMirrorDiamond(43, i, 8, '#e0f2fe');
      drawMirrorDiamond(w - 43, i, 8, '#e0f2fe');
    }

    // Center Sheesh Mahal 8-point mirror medallion
    const cx = w / 2, cy = h / 2;
    ctx.fillStyle = '#9f1239';
    ctx.fillRect(108, 108, w - 216, h - 216);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 6;
    ctx.strokeRect(108, 108, w - 216, h - 216);

    for (let i = 0; i < 8; i++) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((i / 8) * Math.PI * 2);
      drawMirrorDiamond(0, -82, 22, i % 2 === 0 ? '#38bdf8' : '#fef08a');
      ctx.restore();
    }
    drawMirrorDiamond(cx, cy, 46, '#e0f2fe');
    drawMirrorDiamond(cx, cy, 24, '#f43f5e');
  }, { repeat: [1, 1] });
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
    t.anisotropy = 8;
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
  const coinArtTex = loadDataTex('./images/icons/coin-face.webp');

  const railTrack = railTrackTex ? new THREE.MeshStandardMaterial({ map: railTrackTex, roughness: 0.72, metalness: 0.12 }) : null;
  const anarkaliArt = anarkaliArtTex ? new THREE.MeshStandardMaterial({ map: anarkaliArtTex, roughness: 0.62 }) : null;
  const mallGpoArt = mallGpoArtTex ? new THREE.MeshStandardMaterial({ map: mallGpoArtTex, roughness: 0.65 }) : null;
  const coinFace = new THREE.MeshStandardMaterial({ map: coinArtTex, emissive: 0xffffff, emissiveMap: coinArtTex, emissiveIntensity: 0.6, roughness: 0.3, metalness: 0.3 });
  // A band of light runs across every coin face
  coinFace.userData.time = { value: 0 };
  coinFace.onBeforeCompile = (s) => {
    s.uniforms.coinTime = coinFace.userData.time;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float coinTime;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0, 0.93, 0.7) * 0.75 * smoothstep(0.16, 0.0, abs(vEmissiveMapUv.x + vEmissiveMapUv.y * 0.6 - fract(coinTime * 0.55) * 3.2 + 0.4));`);
  };

  const haveliArt = [0xffffff, 0xffe4cc, 0xffe8f0, 0xe8fff5].map((tint) =>
    new THREE.MeshStandardMaterial({ map: haveliArtTex, color: tint, roughness: 0.65, metalness: 0.05 })
  );
  const truckArt = new THREE.MeshStandardMaterial({
    map: truckArtTex, roughness: 0.36, metalness: 0.16
  });
  const trainArt = new THREE.MeshStandardMaterial({
    map: trainArtTex, roughness: 0.34, metalness: 0.22
  });
  const flyingCarpet = new THREE.MeshStandardMaterial({
    map: buildFlyingCarpetTex(),
    roughness: 0.36,
    metalness: 0.20,
    emissive: 0x3b0764,
    emissiveIntensity: 0.22,
    side: THREE.DoubleSide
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

  const road = surfaceDetail(new THREE.MeshStandardMaterial({ map: buildLahoreRoadTex(false), roughness: 0.82 }), 'road');

  const roadCrosswalk = surfaceDetail(new THREE.MeshStandardMaterial({ map: buildLahoreRoadTex(true), roughness: 0.82 }), 'road');

  const sidewalk = surfaceDetail(new THREE.MeshStandardMaterial({ map: buildBrickSidewalkTex(), roughness: 0.9 }), 'road');

  const goldCoin = new THREE.MeshStandardMaterial({
    color: 0xffd43b, emissive: 0xffa800, emissiveIntensity: 0.58, roughness: 0.18, metalness: 0.86, envMapIntensity: 1.45
  });

  // ---- Character cloth weave bump map (safe with any glTF UV layout) ----
  const clothBumpTex = makeCanvas(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 4) {
      for (let x = 0; x < w; x += 4) {
        const v = ((x + y) % 8 === 0) ? 156 : ((x - y + 256) % 8 === 0 ? 104 : 128);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(x, y, 3, 3);
      }
    }
  }, { repeat: [6, 6], srgb: false });

  // ---- Punjab Traffic Police blue-and-white Sillitoe chequered cap band ----
  const punjabBandTex = makeCanvas(256, 64, (ctx, w, h) => {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);
    const cols = 16;
    const cw = w / cols;
    const rows = 2;
    const rh = 18;
    const y0 = (h - rows * rh) / 2;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#0f172a';
        ctx.fillRect(c * cw, y0 + r * rh, cw + 0.5, rh + 0.5);
      }
    }
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 0, w, 5);
    ctx.fillRect(0, h - 5, w, 5);
  }, { repeat: [2, 1] });

  // ---- Crescent & Star Brass Police/Warden Emblem ----
  const pakBadgeTex = makeCanvas(128, 128, (ctx) => {
    ctx.fillStyle = '#0f172a';
    ctx.beginPath(); ctx.arc(64, 64, 60, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(64, 64, 54, 0, Math.PI * 2); ctx.stroke();
    // Golden Crescent
    ctx.fillStyle = '#fde047';
    ctx.beginPath(); ctx.arc(60, 64, 28, 0.35, Math.PI * 2 - 0.35); ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath(); ctx.arc(69, 64, 22, 0, Math.PI * 2); ctx.fill();
    // 5-Point Star
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? 11 : 4.5;
      const sx = 82 + Math.cos(a) * r;
      const sy = 56 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    }
    ctx.closePath(); ctx.fill();
  });

  // ---- Pakistani Ajrak / Phulkari Embroidered Border Texture ----
  const ajrakTex = makeCanvas(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#991b1b';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(0, 0, w, 40);
    ctx.fillRect(0, h - 40, w, 40);
    for (let y = 52; y < h - 52; y += 36) {
      for (let x = 18; x < w; x += 36) {
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.moveTo(x, y - 11); ctx.lineTo(x + 11, y); ctx.lineTo(x, y + 11); ctx.lineTo(x - 11, y);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 42, w - 8, h - 84);
  }, { repeat: [1, 2] });

  // ---- Authentic Bilingual Pakistani Shopfront Fascia Signboards (Urdu + English) ----
  const buildShopFasciaTex = (en, urdu, bg, border, accent) => makeCanvas(512, 128, (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = border;
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.fillStyle = accent;
    ctx.fillRect(14, 14, 18, h - 28);
    ctx.fillRect(w - 32, 14, 18, h - 28);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(en, w / 2, 46);
    ctx.fillStyle = accent;
    ctx.font = 'bold 28px "Noto Nastaliq Urdu", "Segoe UI", Tahoma, sans-serif';
    ctx.fillText(urdu, w / 2, 92);
  });

  const shopFascias = [
    new THREE.MeshStandardMaterial({ map: buildShopFasciaTex('LAHORE CHAI KHANA', 'لاہور چائے خانہ', '#0f5132', '#facc15', '#fde047'), roughness: 0.44 }),
    new THREE.MeshStandardMaterial({ map: buildShopFasciaTex('ANARKALI SILK HOUSE', 'انارکلی سلک ہاؤس', '#881337', '#fbbf24', '#fef08a'), roughness: 0.44 }),
    new THREE.MeshStandardMaterial({ map: buildShopFasciaTex('ANDROON SWEETS', 'اندرون مٹھائی و لسی', '#1e3a8a', '#facc15', '#fde047'), roughness: 0.44 }),
    new THREE.MeshStandardMaterial({ map: buildShopFasciaTex('SHAHI PATANG GHAR', 'شاہی پتنگ گھر', '#9a3412', '#fde047', '#fef08a'), roughness: 0.44 })
  ];

  // ---- Pakistani Green-and-White Highway Directional Signboard ----
  const buildPakRoadSignTex = (title, urdu, sub) => makeCanvas(512, 192, (ctx, w, h) => {
    ctx.fillStyle = '#065f46';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 42px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, w / 2, 58);
    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 30px "Noto Nastaliq Urdu", "Segoe UI", Tahoma, sans-serif';
    ctx.fillText(urdu, w / 2, 108);
    ctx.fillStyle = '#d1fae5';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText(sub, w / 2, 152);
  });

  const pakRoadSigns = [
    new THREE.MeshStandardMaterial({ map: buildPakRoadSignTex('MALL ROAD  →', 'مال روڈ  لاہور', 'GPO CHOWK  0.5 KM'), roughness: 0.38 }),
    new THREE.MeshStandardMaterial({ map: buildPakRoadSignTex('←  ANARKALI', 'انارکلی بازار', 'FOOD STREET  0.2 KM'), roughness: 0.38 }),
    new THREE.MeshStandardMaterial({ map: buildPakRoadSignTex('MINAR-E-PAKISTAN', 'مینارِ پاکستان', 'DELHI GATE  →'), roughness: 0.38 }),
    new THREE.MeshStandardMaterial({ map: buildPakRoadSignTex('CANAL VIEW  ↑', 'نہر کنارے سڑک', 'GULBERG  1.2 KM'), roughness: 0.38 })
  ];

  // Emissive maps: the lettering itself lights up at dusk (Environment turns `nightSigns` up)
  const nightSigns = [...signs, ...neonCafes, ...shopFascias, ...pakRoadSigns];
  for (const m of nightSigns) { m.emissiveMap = m.map; m.emissive.setHex(0xffffff); m.emissiveIntensity = 0; }
  const canalWater = buildWaterMat();

  const charDetail = { clothBumpTex, punjabBandTex, pakBadgeTex, ajrakTex };

  cached = {
    facades, haveliArt, truckArt, trainArt, flyingCarpet, skylineArt, railTrack,
    anarkaliArt, mallGpoArt, coinFace, signs, awnings, neonCafes, road, roadCrosswalk,
    sidewalk, goldCoin, shopFascias, pakRoadSigns, nightSigns, canalWater, charDetail
  };
  return cached;
}
