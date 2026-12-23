import { MEDALS_BY_ID } from '../progression/ProgressionConfig.js';
// Individual, layered metallic SVG emblems for Pulse Runner Progression.
// Every rank emblem (8) and every medal (bronze/silver/gold/locked) has its own
// silhouette, multi-stop metallic gradients, bevels, shadows, specular sweeps, and
// Lahore-inspired motifs where specified — with zero emoji and zero baked text.

let _uidSeq = 0;
function uid(prefix = 'pa') {
  _uidSeq += 1;
  return `${prefix}_${_uidSeq}`;
}

// ---------- Material Palettes ----------

const MEDAL_MATERIALS = {
  locked: {
    rimLight: '#5c6678',
    rimMid: '#3a4250',
    rimDark: '#1b2029',
    faceLight: '#333b4a',
    faceMid: '#232936',
    faceDark: '#131720',
    symbolLight: '#6b7588',
    symbolDark: '#3f4756',
    ribbonA: '#2a303c',
    ribbonB: '#181c24',
    accent: '#4e586a',
    shine: 0.08,
    glow: 'none',
  },
  bronze: {
    rimLight: '#f0b67f',
    rimMid: '#b56e35',
    rimDark: '#4d2b12',
    faceLight: '#8c4f24',
    faceMid: '#593014',
    faceDark: '#2a1507',
    symbolLight: '#ffd9b0',
    symbolDark: '#b87236',
    ribbonA: '#8f3924',
    ribbonB: '#4f1e13',
    accent: '#e09658',
    shine: 0.24,
    glow: 'rgba(205, 127, 50, 0.28)',
  },
  silver: {
    rimLight: '#ffffff',
    rimMid: '#b6c4d6',
    rimDark: '#4b596e',
    faceLight: '#6c7c94',
    faceMid: '#3e4c60',
    faceDark: '#1d2533',
    symbolLight: '#ffffff',
    symbolDark: '#9fb0c7',
    ribbonA: '#28568a',
    ribbonB: '#152f4f',
    accent: '#dbeafe',
    shine: 0.32,
    glow: 'rgba(186, 214, 247, 0.34)',
  },
  gold: {
    rimLight: '#fff7c2',
    rimMid: '#eab308',
    rimDark: '#6b4305',
    faceLight: '#b3740c',
    faceMid: '#734406',
    faceDark: '#331c02',
    symbolLight: '#fff9d6',
    symbolDark: '#f5b82e',
    ribbonA: '#9e1c2e',
    ribbonB: '#540d18',
    accent: '#ffe26a',
    shine: 0.42,
    glow: 'rgba(255, 209, 71, 0.46)',
  },
};

function commonDefs(id, mat, isGold = false) {
  return `
    <defs>
      <linearGradient id="${id}_rim" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${mat.rimLight}"/>
        <stop offset="35%" stop-color="${mat.rimMid}"/>
        <stop offset="72%" stop-color="${mat.rimDark}"/>
        <stop offset="100%" stop-color="${mat.rimMid}"/>
      </linearGradient>
      <radialGradient id="${id}_face" cx="38%" cy="28%" r="72%">
        <stop offset="0%" stop-color="${mat.faceLight}"/>
        <stop offset="52%" stop-color="${mat.faceMid}"/>
        <stop offset="100%" stop-color="${mat.faceDark}"/>
      </radialGradient>
      <linearGradient id="${id}_sym" x1="0" y1="0" x2="0.4" y2="1">
        <stop offset="0%" stop-color="${mat.symbolLight}"/>
        <stop offset="100%" stop-color="${mat.symbolDark}"/>
      </linearGradient>
      <linearGradient id="${id}_rib" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${mat.ribbonA}"/>
        <stop offset="100%" stop-color="${mat.ribbonB}"/>
      </linearGradient>
      <linearGradient id="${id}_shine" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="${mat.shine}"/>
        <stop offset="42%" stop-color="#ffffff" stop-opacity="0"/>
        <stop offset="100%" stop-color="#ffffff" stop-opacity="${isGold ? 0.16 : 0.04}"/>
      </linearGradient>
      <filter id="${id}_sh" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="3" stdDeviation="2.5" flood-color="#04070d" flood-opacity="0.55"/>
      </filter>
    </defs>
  `;
}

// ---------- 8 Individual Rank Emblem SVGs ----------

export function renderRankEmblemSvg(rankId, size = 72, options = {}) {
  const id = uid('rk');
  const frameId = options.frameId || 'default';
  const cls = options.className ? ` ${options.className}` : '';

  const frameRing = (() => {
    if (frameId === 'frame_king_of_lahore') {
      return `
        <circle cx="50" cy="50" r="48" fill="none" stroke="url(#${id}_frameG)" stroke-width="2.6" stroke-dasharray="6 3"/>
        <circle cx="50" cy="50" r="45.2" fill="none" stroke="#fff0a8" stroke-opacity="0.45" stroke-width="0.9"/>
      `;
    }
    if (frameId === 'frame_grandmaster') {
      return `
        <circle cx="50" cy="50" r="47.5" fill="none" stroke="#ff4d63" stroke-opacity="0.7" stroke-width="2.2"/>
        <circle cx="50" cy="50" r="44.8" fill="none" stroke="#1e2430" stroke-width="1.2"/>
      `;
    }
    return '';
  })();

  let inner = '';

  switch (rankId) {
    case 'rookie':
      // Copper/bronze starter shield with charcoal inset & crisp runner footprint
      inner = `
        <defs>
          <linearGradient id="${id}_rim" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#f2bd8d"/><stop offset="45%" stop-color="#b87333"/><stop offset="100%" stop-color="#4e2e16"/>
          </linearGradient>
          <linearGradient id="${id}_bg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#3c2f2a"/><stop offset="100%" stop-color="#1a1718"/>
          </linearGradient>
          <linearGradient id="${id}_sym" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#ffe1c2"/><stop offset="100%" stop-color="#c9824f"/>
          </linearGradient>
          <linearGradient id="${id}_frameG" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fff0a8"/><stop offset="100%" stop-color="#d4a017"/>
          </linearGradient>
        </defs>
        ${frameRing}
        <path d="M50 8 L82 20 L78 56 C75 74 63 85 50 93 C37 85 25 74 22 56 L18 20 Z" fill="url(#${id}_rim)" stroke="#24160b" stroke-width="1.5"/>
        <path d="M50 14 L75 24 L72 55 C70 69 60 79 50 86 C40 79 30 69 28 55 L25 24 Z" fill="url(#${id}_bg)" stroke="#e2a773" stroke-opacity="0.45" stroke-width="1.2"/>
        <circle cx="31" cy="28" r="1.8" fill="#f2bd8d"/>
        <circle cx="69" cy="28" r="1.8" fill="#f2bd8d"/>
        <!-- Stylized runner footprint -->
        <ellipse cx="47" cy="59" rx="7.5" ry="10.5" transform="rotate(-12 47 59)" fill="url(#${id}_sym)"/>
        <ellipse cx="44" cy="40" rx="8.5" ry="11" transform="rotate(-10 44 40)" fill="url(#${id}_sym)"/>
        <path d="M40 49 L52 48 L51 54 L42 54 Z" fill="#1a1718"/>
        <circle cx="36" cy="27" r="2.6" fill="url(#${id}_sym)"/>
        <circle cx="42" cy="24.5" r="2.4" fill="url(#${id}_sym)"/>
        <circle cx="48" cy="25" r="2.1" fill="url(#${id}_sym)"/>
        <circle cx="53" cy="27.5" r="1.8" fill="url(#${id}_sym)"/>
        <path d="M22 22 L50 12 L50 40 L26 42 Z" fill="#ffffff" opacity="0.09"/>
      `;
      break;

    case 'street_runner':
      // Silver/graphite double-bordered speed shield with winged running shoe
      inner = `
        <defs>
          <linearGradient id="${id}_rim" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#ffffff"/><stop offset="42%" stop-color="#9fb0c4"/><stop offset="100%" stop-color="#344152"/>
          </linearGradient>
          <linearGradient id="${id}_bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#334155"/><stop offset="100%" stop-color="#0f172a"/>
          </linearGradient>
          <linearGradient id="${id}_sym" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#ffffff"/><stop offset="100%" stop-color="#94a3b8"/>
          </linearGradient>
          <linearGradient id="${id}_frameG" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fff0a8"/><stop offset="100%" stop-color="#d4a017"/>
          </linearGradient>
        </defs>
        ${frameRing}
        <polygon points="50,6 86,22 82,62 50,94 18,62 14,22" fill="url(#${id}_rim)" stroke="#1e293b" stroke-width="1.4"/>
        <polygon points="50,12 79,25 76,59 50,87 24,59 21,25" fill="url(#${id}_bg)" stroke="#e2e8f0" stroke-opacity="0.5" stroke-width="1"/>
        <polygon points="50,18 73,29 71,56 50,79 29,56 27,29" fill="none" stroke="#94a3b8" stroke-opacity="0.35" stroke-width="1.1"/>
        <!-- Speed cuts -->
        <path d="M18 39 L30 35 M18 46 L29 42 M70 35 L82 39 M71 42 L82 46" stroke="#cbd5e1" stroke-width="2" stroke-linecap="round"/>
        <!-- Running shoe silhouette -->
        <path d="M29 58 L41 37 L49 41 L55 50 L68 51 C73 51 75 55 74 59 L29 61 Z" fill="url(#${id}_sym)" stroke="#1e293b" stroke-width="1"/>
        <path d="M28 61 L74 59 L74 64 L28 66 Z" fill="#e2e8f0"/>
        <path d="M46 44 L54 45 M48 48 L56 49" stroke="#334155" stroke-width="1.6" stroke-linecap="round"/>
        <path d="M22 25 L50 12 L50 48 L24 52 Z" fill="#ffffff" opacity="0.1"/>
      `;
      break;

    case 'hustler':
      // Gold & dark bronze angular chevron badge with embossed lightning bolt
      inner = `
        <defs>
          <linearGradient id="${id}_rim" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fff0a6"/><stop offset="40%" stop-color="#d99616"/><stop offset="100%" stop-color="#543304"/>
          </linearGradient>
          <radialGradient id="${id}_bg" cx="50%" cy="35%" r="65%">
            <stop offset="0%" stop-color="#573a0a"/><stop offset="100%" stop-color="#1a1103"/>
          </radialGradient>
          <linearGradient id="${id}_sym" x1="0" y1="0" x2="0.6" y2="1">
            <stop offset="0%" stop-color="#fffbd6"/><stop offset="50%" stop-color="#ffd147"/><stop offset="100%" stop-color="#c47e0e"/>
          </linearGradient>
          <linearGradient id="${id}_frameG" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fff0a8"/><stop offset="100%" stop-color="#d4a017"/>
          </linearGradient>
        </defs>
        ${frameRing}
        <polygon points="50,5 88,20 79,66 50,95 21,66 12,20" fill="url(#${id}_rim)" stroke="#2b1902" stroke-width="1.6"/>
        <polygon points="50,12 80,25 72,62 50,87 28,62 20,25" fill="url(#${id}_bg)" stroke="#ffe680" stroke-opacity="0.55" stroke-width="1.2"/>
        <!-- Side chevrons -->
        <path d="M26 31 L34 39 L26 47 M74 31 L66 39 L74 47" fill="none" stroke="#f5b935" stroke-width="2.2" stroke-linecap="round"/>
        <!-- Embossed lightning bolt -->
        <polygon points="56,19 34,52 48,52 41,80 68,44 53,44" fill="url(#${id}_sym)" stroke="#4a2b04" stroke-width="1.4" stroke-linejoin="round"/>
        <polygon points="55,23 39,49 48,49" fill="#ffffff" opacity="0.45"/>
        <path d="M22 25 L50 12 L52 45 Z" fill="#ffffff" opacity="0.1"/>
      `;
      break;

    case 'road_warrior':
      // Platinum/steel layered plates with sweeping wings and crossed road shield
      inner = `
        <defs>
          <linearGradient id="${id}_rim" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#ffffff"/><stop offset="45%" stop-color="#9eb2c9"/><stop offset="100%" stop-color="#2e3b4d"/>
          </linearGradient>
          <linearGradient id="${id}_bg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#3b4d63"/><stop offset="100%" stop-color="#141c26"/>
          </linearGradient>
          <linearGradient id="${id}_accent" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#e0f2fe"/><stop offset="100%" stop-color="#64748b"/>
          </linearGradient>
          <linearGradient id="${id}_frameG" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fff0a8"/><stop offset="100%" stop-color="#d4a017"/>
          </linearGradient>
        </defs>
        ${frameRing}
        <!-- Sweeping layered wings -->
        <path d="M6 26 L30 34 L26 42 L10 38 Z M10 42 L30 45 L28 53 L15 51 Z M17 55 L32 55 L32 63 L23 63 Z" fill="url(#${id}_accent)" stroke="#1e293b" stroke-width="1"/>
        <path d="M94 26 L70 34 L74 42 L90 38 Z M90 42 L70 45 L72 53 L85 51 Z M83 55 L68 55 L68 63 L77 63 Z" fill="url(#${id}_accent)" stroke="#1e293b" stroke-width="1"/>
        <!-- Center platinum crest -->
        <path d="M50 10 L76 22 L73 60 L50 89 L27 60 L24 22 Z" fill="url(#${id}_rim)" stroke="#111827" stroke-width="1.5"/>
        <path d="M50 17 L69 26 L67 57 L50 81 L33 57 L31 26 Z" fill="url(#${id}_bg)"/>
        <!-- Crossed road bars -->
        <path d="M40 73 L47 26 L53 26 L60 73 Z" fill="#1e293b" stroke="#cbd5e1" stroke-width="1.4"/>
        <line x1="50" y1="30" x2="50" y2="39" stroke="#f8fafc" stroke-width="2" stroke-linecap="round"/>
        <line x1="50" y1="45" x2="50" y2="54" stroke="#f8fafc" stroke-width="2" stroke-linecap="round"/>
        <line x1="50" y1="60" x2="50" y2="69" stroke="#f8fafc" stroke-width="2" stroke-linecap="round"/>
        <polygon points="50,17 60,23 50,29 40,23" fill="#e0f2fe"/>
      `;
      break;

    case 'elite_runner':
      // Ice blue & silver faceted diamond emblem with crisp crystal reflections
      inner = `
        <defs>
          <linearGradient id="${id}_rim" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#f0f9ff"/><stop offset="45%" stop-color="#7dd3fc"/><stop offset="100%" stop-color="#0c4a6e"/>
          </linearGradient>
          <linearGradient id="${id}_f1" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#e0f2fe"/><stop offset="100%" stop-color="#38bdf8"/>
          </linearGradient>
          <linearGradient id="${id}_f2" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#0284c7"/><stop offset="100%" stop-color="#082f49"/>
          </linearGradient>
          <linearGradient id="${id}_frameG" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fff0a8"/><stop offset="100%" stop-color="#d4a017"/>
          </linearGradient>
        </defs>
        ${frameRing}
        <!-- Outer silver halo frame -->
        <polygon points="50,4 88,50 50,96 12,50" fill="url(#${id}_rim)" stroke="#082f49" stroke-width="1.6"/>
        <!-- Faceted diamond planes -->
        <polygon points="50,11 79,50 50,89 21,50" fill="url(#${id}_f2)"/>
        <polygon points="50,11 79,50 50,42" fill="url(#${id}_f1)" opacity="0.92"/>
        <polygon points="50,11 21,50 50,42" fill="#bae6fd" opacity="0.72"/>
        <polygon points="21,50 50,42 50,89" fill="#0369a1" opacity="0.88"/>
        <polygon points="79,50 50,42 50,89" fill="#38bdf8" opacity="0.75"/>
        <!-- Inner star diamond -->
        <polygon points="50,24 66,50 50,74 34,50" fill="#e0f2fe" fill-opacity="0.22" stroke="#f0f9ff" stroke-width="1.4"/>
        <polygon points="50,32 58,50 50,64 42,50" fill="#ffffff" opacity="0.85"/>
        <!-- Crisp glint -->
        <path d="M50 8 L50 18 M84 50 L92 50 M8 50 L16 50" stroke="#e0f2fe" stroke-width="1.6" stroke-linecap="round"/>
      `;
      break;

    case 'lahore_legend':
      // Purple & gold ornamental Mughal arch with Lahore minarets & dome silhouette
      inner = `
        <defs>
          <linearGradient id="${id}_gold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fff0a6"/><stop offset="48%" stop-color="#d4a017"/><stop offset="100%" stop-color="#6b4305"/>
          </linearGradient>
          <linearGradient id="${id}_purp" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#7c3aed"/><stop offset="55%" stop-color="#4c1d95"/><stop offset="100%" stop-color="#1e0a3c"/>
          </linearGradient>
          <linearGradient id="${id}_frameG" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fff0a8"/><stop offset="100%" stop-color="#d4a017"/>
          </linearGradient>
        </defs>
        ${frameRing}
        <!-- Outer ornamental octagon-arch -->
        <path d="M50 5 C65 16 83 22 86 42 L84 68 L50 94 L16 68 L14 42 C17 22 35 16 50 5 Z" fill="url(#${id}_gold)" stroke="#240b44" stroke-width="1.5"/>
        <!-- Inner Mughal pointed arch chamber -->
        <path d="M50 13 C62 23 76 28 78 44 L76 64 L50 86 L24 64 L22 44 C24 28 38 23 50 13 Z" fill="url(#${id}_purp)" stroke="#fde68a" stroke-opacity="0.55" stroke-width="1.1"/>
        <!-- Geometric border dots -->
        <circle cx="50" cy="9" r="2.2" fill="#fff0a6"/>
        <circle cx="19" cy="44" r="1.8" fill="#ffe680"/>
        <circle cx="81" cy="44" r="1.8" fill="#ffe680"/>
        <!-- Lahore architectural silhouette (central dome + twin minarets) -->
        <rect x="29" y="39" width="4.5" height="27" fill="url(#${id}_gold)"/>
        <polygon points="28,39 34.5,39 31.25,33" fill="#fff0a6"/>
        <rect x="66.5" y="39" width="4.5" height="27" fill="url(#${id}_gold)"/>
        <polygon points="65.5,39 72,39 68.75,33" fill="#fff0a6"/>
        <!-- Central onion dome -->
        <path d="M37 56 C37 43 44 37 50 32 C56 37 63 43 63 56 Z" fill="url(#${id}_gold)"/>
        <line x1="50" y1="26" x2="50" y2="33" stroke="#fff0a6" stroke-width="1.8"/>
        <circle cx="50" cy="25" r="2" fill="#fff0a6"/>
        <!-- Side domes -->
        <path d="M33 60 C33 52 36 48 39 46 C42 48 45 52 45 60 Z" fill="#e5b83b"/>
        <path d="M55 60 C55 52 58 48 61 46 C64 48 67 52 67 60 Z" fill="#e5b83b"/>
        <!-- Arch doorway -->
        <rect x="28" y="60" width="44" height="7" fill="url(#${id}_gold)"/>
        <path d="M45 67 L45 60 C45 56 50 53 50 53 C50 53 55 56 55 60 L55 67 Z" fill="#2e1065"/>
        <polygon points="50,72 56,77 50,82 44,77" fill="#fff0a6"/>
      `;
      break;

    case 'grandmaster':
      // Crimson & gunmetal deep-relief prestige crest with crown and wings
      inner = `
        <defs>
          <linearGradient id="${id}_metal" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#94a3b8"/><stop offset="48%" stop-color="#334155"/><stop offset="100%" stop-color="#0f172a"/>
          </linearGradient>
          <linearGradient id="${id}_crim" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#ff5c72"/><stop offset="50%" stop-color="#be123c"/><stop offset="100%" stop-color="#4c0519"/>
          </linearGradient>
          <linearGradient id="${id}_gold" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#fff0a6"/><stop offset="100%" stop-color="#d97706"/>
          </linearGradient>
          <linearGradient id="${id}_frameG" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fff0a8"/><stop offset="100%" stop-color="#d4a017"/>
          </linearGradient>
        </defs>
        ${frameRing}
        <!-- Sweeping gunmetal & crimson wings -->
        <path d="M4 24 L29 33 L24 44 L8 39 Z M9 44 L29 48 L26 57 L14 55 Z M17 60 L33 59 L33 67 L24 68 Z" fill="url(#${id}_metal)" stroke="#ff5c72" stroke-opacity="0.5" stroke-width="0.9"/>
        <path d="M96 24 L71 33 L76 44 L92 39 Z M91 44 L71 48 L74 57 L86 55 Z M83 60 L67 59 L67 67 L76 68 Z" fill="url(#${id}_metal)" stroke="#ff5c72" stroke-opacity="0.5" stroke-width="0.9"/>
        <!-- Deep relief crest -->
        <path d="M50 8 L78 20 L76 58 L50 93 L24 58 L22 20 Z" fill="url(#${id}_metal)" stroke="#090d14" stroke-width="1.6"/>
        <path d="M50 15 L71 25 L69 55 L50 84 L31 55 L29 25 Z" fill="url(#${id}_crim)" stroke="#fda4af" stroke-opacity="0.45" stroke-width="1"/>
        <!-- Crown centerpiece -->
        <path d="M34 55 L31 35 L42 44 L50 28 L58 44 L69 35 L66 55 Z" fill="url(#${id}_gold)" stroke="#3b0714" stroke-width="1.2" stroke-linejoin="round"/>
        <rect x="34" y="55" width="32" height="6" rx="1.5" fill="url(#${id}_gold)" stroke="#3b0714" stroke-width="1"/>
        <circle cx="50" cy="48" r="3" fill="#ff3b5c" stroke="#fff0a6" stroke-width="1"/>
        <circle cx="40" cy="50" r="1.8" fill="#fff0a6"/>
        <circle cx="60" cy="50" r="1.8" fill="#fff0a6"/>
        <polygon points="50,67 57,74 50,80 43,74" fill="url(#${id}_gold)"/>
      `;
      break;

    case 'king_of_lahore':
    default:
      // Obsidian black & rich gold sovereign crest with crown + Badshahi Mosque skyline
      inner = `
        <defs>
          <linearGradient id="${id}_gold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fff8cc"/><stop offset="35%" stop-color="#f5c542"/><stop offset="72%" stop-color="#9c6b0b"/><stop offset="100%" stop-color="#ffe680"/>
          </linearGradient>
          <radialGradient id="${id}_obs" cx="50%" cy="38%" r="65%">
            <stop offset="0%" stop-color="#2a2d36"/><stop offset="65%" stop-color="#111318"/><stop offset="100%" stop-color="#050608"/>
          </radialGradient>
          <linearGradient id="${id}_frameG" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fff6c2"/><stop offset="50%" stop-color="#f5c542"/><stop offset="100%" stop-color="#8a5a06"/>
          </linearGradient>
        </defs>
        ${frameRing}
        <!-- Sovereign sunburst rays (restrained) -->
        <circle cx="50" cy="50" r="46" fill="none" stroke="#ffd147" stroke-opacity="0.22" stroke-width="1"/>
        <!-- Elaborate royal laurel wings -->
        <path d="M8 50 C8 29 22 14 40 9 L36 18 C24 23 16 36 16 50 C16 66 26 80 43 87 L39 93 C19 85 8 69 8 50 Z" fill="url(#${id}_gold)"/>
        <path d="M92 50 C92 29 78 14 60 9 L64 18 C76 23 84 36 84 50 C84 66 74 80 57 87 L61 93 C81 85 92 69 92 50 Z" fill="url(#${id}_gold)"/>
        <!-- Central obsidian shield -->
        <path d="M50 12 L79 25 L76 62 L50 92 L24 62 L21 25 Z" fill="url(#${id}_gold)" stroke="#1a1203" stroke-width="1.5"/>
        <path d="M50 18 L73 29 L70 59 L50 85 L30 59 L27 29 Z" fill="url(#${id}_obs)" stroke="#ffe680" stroke-opacity="0.55" stroke-width="1.1"/>
        <!-- Royal Crown perched above skyline -->
        <path d="M35 37 L32 23 L42 30 L50 19 L58 30 L68 23 L65 37 Z" fill="url(#${id}_gold)" stroke="#1f1503" stroke-width="1" stroke-linejoin="round"/>
        <circle cx="50" cy="18" r="2.2" fill="#fff8cc"/>
        <circle cx="32" cy="22" r="1.6" fill="#fff8cc"/>
        <circle cx="68" cy="22" r="1.6" fill="#fff8cc"/>
        <rect x="35" y="37" width="30" height="4" rx="1" fill="url(#${id}_gold)"/>
        <!-- Badshahi Mosque triple dome & twin minarets silhouette -->
        <rect x="31" y="45" width="3.8" height="24" fill="url(#${id}_gold)"/>
        <polygon points="30.2,45 35.6,45 32.9,40" fill="#fff8cc"/>
        <rect x="65.2" y="45" width="3.8" height="24" fill="url(#${id}_gold)"/>
        <polygon points="64.4,45 69.8,45 67.1,40" fill="#fff8cc"/>
        <path d="M39 62 C39 52 45 47 50 43 C55 47 61 52 61 62 Z" fill="url(#${id}_gold)"/>
        <line x1="50" y1="39.5" x2="50" y2="44" stroke="#fff8cc" stroke-width="1.4"/>
        <path d="M34 65 C34 58 37 54 40 52 C43 54 46 58 46 65 Z" fill="#d4a017"/>
        <path d="M54 65 C54 58 57 54 60 52 C63 54 66 58 66 65 Z" fill="#d4a017"/>
        <rect x="30" y="64" width="40" height="6" fill="url(#${id}_gold)"/>
        <path d="M46 70 L46 64 C46 61 50 58 50 58 C50 58 54 61 54 64 L54 70 Z" fill="#111318"/>
        <polygon points="50,74 55,78.5 50,83 45,78.5" fill="#fff8cc"/>
      `;
      break;
  }

  return `<svg class="prog-emblem-svg${cls}" viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true">${inner}</svg>`;
}

// ---------- Individual Medal SVGs (bronze / silver / gold / locked) ----------

function medalCenterArtwork(medalId, id, mat, locked) {
  const s = `url(#${id}_sym)`;
  switch (medalId) {
    case 'first_steps':
      // Running shoe with motion trails
      return `
        <path d="M27 52 L37 50 M25 58 L35 56" stroke="${mat.accent}" stroke-width="2.2" stroke-linecap="round"/>
        <path d="M35 59 L45 40 L52 44 L57 52 L69 53 C73 53 75 56 74 60 L35 62 Z" fill="${s}" stroke="${mat.rimDark}" stroke-width="1"/>
        <path d="M34 62 L74 60 L74 64.5 L34 66.5 Z" fill="${mat.rimLight}"/>
      `;
    case '1k_club':
      // Distance marker pylon with bold chevron track bars
      return `
        <path d="M37 72 L43 32 L57 32 L63 72 Z" fill="${mat.faceDark}" stroke="${mat.rimLight}" stroke-width="1.5"/>
        <polygon points="44,44 50,38 56,44 56,49 50,43 44,49" fill="${s}"/>
        <polygon points="42.5,55 50,48 57.5,55 57.5,60 50,53 42.5,60" fill="${s}"/>
        <rect x="33" y="70" width="34" height="4.5" rx="1.5" fill="${s}"/>
      `;
    case 'distance_master':
      // Winged runner above distance markings
      return `
        <path d="M26 43 L44 48 L41 53 L28 50 Z M74 43 L56 48 L59 53 L72 50 Z" fill="${mat.accent}" opacity="0.9"/>
        <circle cx="52" cy="35" r="4.5" fill="${s}"/>
        <path d="M49 41 L55 44 L51 54 L60 63 L56 66 L47 57 L40 65 L36 62 L44 51 Z" fill="${s}"/>
        <line x1="34" y1="71" x2="66" y2="71" stroke="${mat.rimLight}" stroke-width="2" stroke-linecap="round" stroke-dasharray="6 4"/>
      `;
    case 'marathon_runner':
      // Laurel wreath & classic runner silhouette
      return `
        <path d="M32 64 C28 54 30 42 38 35 M68 64 C72 54 70 42 62 35" fill="none" stroke="${mat.accent}" stroke-width="2.6" stroke-linecap="round"/>
        <circle cx="53" cy="36" r="4.4" fill="${s}"/>
        <path d="M51 42 L45 48 L41 46 M51 42 L57 47 L62 43 M50 43 L48 54 L56 64 L52 67 L44 57 L39 65 L36 62 L43 52" fill="none" stroke="${s}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
      `;
    case 'untouchable':
      // Shield with lightning bolt
      return `
        <path d="M50 30 L68 38 L66 57 C64 65 57 71 50 75 C43 71 36 65 34 57 L32 38 Z" fill="${mat.faceDark}" stroke="${mat.rimLight}" stroke-width="1.8"/>
        <polygon points="54,35 41,53 49,53 45,69 60,49 52,49" fill="${s}" stroke="${mat.rimDark}" stroke-width="0.9"/>
      `;
    case 'survivor':
      // Shield surrounded by flame motif
      return `
        <path d="M50 26 C57 34 66 39 66 52 C66 64 59 71 50 75 C41 71 34 64 34 52 C34 39 43 34 50 26 Z" fill="${mat.accent}" opacity="0.88"/>
        <path d="M50 36 L62 41 L60 55 C59 62 55 66 50 69 C45 66 41 62 40 55 L38 41 Z" fill="${mat.faceDark}" stroke="${mat.rimLight}" stroke-width="1.6"/>
        <path d="M50 44 C53 49 56 51 56 56 C56 60 53 63 50 63 C47 63 44 60 44 56 C44 51 47 49 50 44 Z" fill="${s}"/>
      `;
    case 'perfect_run':
      // Flawless faceted diamond + runner figure
      return `
        <polygon points="50,29 70,52 50,74 30,52" fill="${mat.faceDark}" stroke="${mat.rimLight}" stroke-width="1.8"/>
        <polygon points="50,29 70,52 50,48" fill="${mat.accent}" opacity="0.28"/>
        <circle cx="52" cy="43" r="3.4" fill="${s}"/>
        <path d="M50 48 L46 57 L53 63 M49 49 L41 53 M49 49 L58 51 M46 57 L41 65" fill="none" stroke="${s}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
      `;
    case 'last_man_running':
      // Dark metallic tower shield with roaring flame
      return `
        <path d="M35 33 L65 33 L64 58 C62 66 56 71 50 75 C44 71 38 66 36 58 Z" fill="#171b24" stroke="${mat.rimLight}" stroke-width="1.8"/>
        <path d="M50 38 C55 45 60 49 60 57 C60 63 56 68 50 69 C44 68 40 63 40 57 C40 50 46 46 50 38 Z" fill="${s}"/>
        <path d="M50 49 C53 53 54 55 54 58 C54 61 52 63 50 63 C48 63 46 61 46 58 C46 55 47 53 50 49 Z" fill="${mat.faceMid}"/>
      `;
    case 'coin_collector':
      // Stack of three embossed coins
      return `
        <ellipse cx="50" cy="65" rx="17" ry="6.5" fill="${mat.symbolDark}" stroke="${mat.rimDark}" stroke-width="1"/>
        <ellipse cx="50" cy="61.5" rx="17" ry="6.5" fill="${s}" stroke="${mat.rimDark}" stroke-width="1"/>
        <ellipse cx="50" cy="54" rx="17" ry="6.5" fill="${mat.symbolDark}" stroke="${mat.rimDark}" stroke-width="1"/>
        <ellipse cx="50" cy="50.5" rx="17" ry="6.5" fill="${s}" stroke="${mat.rimDark}" stroke-width="1"/>
        <ellipse cx="50" cy="43" rx="17" ry="6.5" fill="${mat.symbolDark}" stroke="${mat.rimDark}" stroke-width="1"/>
        <ellipse cx="50" cy="39.5" rx="17" ry="6.5" fill="${s}" stroke="${mat.rimDark}" stroke-width="1"/>
        <ellipse cx="50" cy="39.5" rx="10" ry="3.6" fill="none" stroke="${mat.rimDark}" stroke-opacity="0.55" stroke-width="1.2"/>
      `;
    case 'treasure_hunter':
      // Treasure chest with glowing interior
      return `
        <!-- Light beams -->
        <polygon points="36,48 29,31 44,31" fill="${mat.accent}" opacity="0.4"/>
        <polygon points="64,48 56,31 71,31" fill="${mat.accent}" opacity="0.4"/>
        <!-- Open lid -->
        <path d="M32 45 C32 35 68 35 68 45 Z" fill="${mat.faceDark}" stroke="${mat.rimLight}" stroke-width="1.6"/>
        <!-- Glowing interior -->
        <rect x="33" y="45" width="34" height="6" fill="${mat.accent}"/>
        <!-- Chest base -->
        <rect x="32" y="49" width="36" height="20" rx="2" fill="${s}" stroke="${mat.rimDark}" stroke-width="1.4"/>
        <rect x="46" y="48" width="8" height="9" rx="1.5" fill="${mat.rimLight}" stroke="${mat.rimDark}" stroke-width="1"/>
        <circle cx="50" cy="53" r="1.6" fill="${mat.rimDark}"/>
      `;
    case 'gold_rush':
      // Radiant burst surrounded by coins
      return `
        <polygon points="50,27 55,40 69,36 60,48 73,55 58,58 60,72 50,62 40,72 42,58 27,55 40,48 31,36 45,40" fill="${mat.accent}" opacity="0.88"/>
        <circle cx="50" cy="51" r="11" fill="${s}" stroke="${mat.rimDark}" stroke-width="1.3"/>
        <circle cx="35" cy="60" r="6" fill="${s}" stroke="${mat.rimDark}" stroke-width="1"/>
        <circle cx="65" cy="60" r="6" fill="${s}" stroke="${mat.rimDark}" stroke-width="1"/>
        <circle cx="50" cy="51" r="6" fill="none" stroke="${mat.rimDark}" stroke-opacity="0.5" stroke-width="1.2"/>
      `;
    case 'speed_demon':
      // Lightning bolt with dual speed trails
      return `
        <path d="M24 44 L40 44 M21 52 L37 52 M26 60 L39 60" stroke="${mat.accent}" stroke-width="2.4" stroke-linecap="round"/>
        <polygon points="58,28 38,53 50,53 43,75 68,47 54,47" fill="${s}" stroke="${mat.rimDark}" stroke-width="1.3" stroke-linejoin="round"/>
      `;
    case 'quick_reflexes':
      // Crossed twin lightning bolts
      return `
        <polygon points="44,29 30,52 40,52 36,71 53,46 43,46" fill="${s}" stroke="${mat.rimDark}" stroke-width="1"/>
        <polygon points="56,29 47,54 57,54 52,71 70,46 58,46" fill="${mat.accent}" stroke="${mat.rimDark}" stroke-width="1"/>
      `;
    case 'power_player':
      // Glowing orbital energy core
      return `
        <ellipse cx="50" cy="52" rx="20" ry="8" transform="rotate(-32 50 52)" fill="none" stroke="${mat.accent}" stroke-width="2"/>
        <ellipse cx="50" cy="52" rx="20" ry="8" transform="rotate(32 50 52)" fill="none" stroke="${mat.accent}" stroke-width="2"/>
        <circle cx="50" cy="52" r="9.5" fill="${s}" stroke="${mat.rimLight}" stroke-width="1.6"/>
        <circle cx="50" cy="52" r="4.2" fill="#ffffff" opacity="0.88"/>
      `;
    case 'comeback_king':
      // Rising phoenix emblem
      return `
        <!-- Layered wings -->
        <path d="M23 41 C31 40 39 46 45 53 L31 54 C26 51 24 46 23 41 Z" fill="${s}"/>
        <path d="M77 41 C69 40 61 46 55 53 L69 54 C74 51 76 46 77 41 Z" fill="${s}"/>
        <path d="M27 54 C35 55 41 59 45 64 L35 64 C30 61 28 57 27 54 Z" fill="${mat.accent}"/>
        <path d="M73 54 C65 55 59 59 55 64 L65 64 C70 61 72 57 73 54 Z" fill="${mat.accent}"/>
        <!-- Center phoenix body & crest -->
        <path d="M50 28 C55 36 55 45 50 56 C45 45 45 36 50 28 Z" fill="${s}"/>
        <path d="M50 53 L56 71 L50 67 L44 71 Z" fill="${mat.accent}"/>
        <circle cx="50" cy="39" r="2.2" fill="${mat.faceDark}"/>
      `;
    default:
      return `<image href="./images/icons/${MEDALS_BY_ID[medalId]?.art}.webp" x="29" y="31" width="42" height="42"${locked ? ' style="filter:grayscale(1) brightness(.55)"' : ''}/>`;
  }
}

export function renderMedalSvg(medalId, tier = 'locked', size = 68, options = {}) {
  const safeTier = MEDAL_MATERIALS[tier] ? tier : 'locked';
  const mat = MEDAL_MATERIALS[safeTier];
  const id = uid('md');
  const isGold = safeTier === 'gold';
  const cls = options.className ? ` ${options.className}` : '';

  const inner = `
    ${commonDefs(id, mat, isGold)}
    <!-- Classic hanging ribbon -->
    <path d="M35 8 L50 22 L43 26 L27 12 Z" fill="url(#${id}_rib)" stroke="${mat.rimDark}" stroke-width="0.9"/>
    <path d="M65 8 L50 22 L57 26 L73 12 Z" fill="url(#${id}_rib)" stroke="${mat.rimDark}" stroke-width="0.9"/>
    <rect x="44" y="18" width="12" height="5.5" rx="2" fill="url(#${id}_rim)" stroke="${mat.rimDark}" stroke-width="0.8"/>

    <!-- Layered outer metallic medallion rim -->
    <g filter="url(#${id}_sh)">
      <circle cx="50" cy="52" r="34" fill="url(#${id}_rim)" stroke="${mat.rimDark}" stroke-width="1.4"/>
      <circle cx="50" cy="52" r="29.5" fill="none" stroke="${mat.rimLight}" stroke-opacity="0.55" stroke-width="1.1"/>
      <circle cx="50" cy="52" r="27" fill="url(#${id}_face)" stroke="${mat.rimDark}" stroke-width="1.2"/>
      ${safeTier !== 'locked' ? `<circle cx="50" cy="52" r="31.8" fill="none" stroke="${mat.accent}" stroke-opacity="0.5" stroke-width="0.9" stroke-dasharray="3 3"/>` : ''}
    </g>

    <!-- Unique central symbol artwork -->
    ${medalCenterArtwork(medalId, id, mat, safeTier === 'locked')}

    <!-- Specular sheen sweep -->
    <path d="M22 36 A32 32 0 0 1 78 36 L58 58 A18 18 0 0 0 32 52 Z" fill="url(#${id}_shine)" pointer-events="none"/>
  `;

  return `<svg class="prog-medal-svg tier-${safeTier}${cls}" viewBox="0 0 100 94" width="${size}" height="${size}" aria-hidden="true">${inner}</svg>`;
}

// ---------- Achievement Category Icon SVGs (no emoji) ----------

export function renderAchievementEmblemSvg(category, completed = false, size = 36) {
  const id = uid('ac');
  const rimA = completed ? '#fff0a6' : '#586274';
  const rimB = completed ? '#d99616' : '#2a313e';
  const bg = completed ? '#3b2406' : '#181e28';
  const sym = completed ? '#ffe680' : '#7b879c';

  let mark = '';
  switch (category) {
    case 'lahore':
      mark = `<path d="M12 29 L12 19 L14 19 L14 29 M26 29 L26 19 L28 19 L28 29 M15 26 C15 20 18 17 20 14 C22 17 25 20 25 26 Z" fill="${sym}"/><rect x="11" y="26" width="18" height="3" fill="${sym}"/>`;
      break;
    case 'distance':
      mark = `<path d="M12 28 L17 12 L23 12 L28 28 Z" fill="none" stroke="${sym}" stroke-width="2"/><line x1="20" y1="15" x2="20" y2="25" stroke="${sym}" stroke-width="2" stroke-dasharray="3 2"/>`;
      break;
    case 'skill':
      mark = `<polygon points="22,11 13,22 19,22 17,30 27,18 21,18" fill="${sym}"/>`;
      break;
    case 'collection':
      mark = `<circle cx="20" cy="20" r="8" fill="${sym}"/><circle cx="20" cy="20" r="4.5" fill="none" stroke="${bg}" stroke-width="1.5"/>`;
      break;
    case 'consistency':
      mark = `<rect x="12" y="13" width="16" height="15" rx="2" fill="none" stroke="${sym}" stroke-width="2"/><line x1="12" y1="18" x2="28" y2="18" stroke="${sym}" stroke-width="1.8"/><path d="M16 23 L19 25.5 L24 20.5" fill="none" stroke="${sym}" stroke-width="2" stroke-linecap="round"/>`;
      break;
    case 'special':
      mark = `<polygon points="20,10 23,17 30,17 24.5,21.5 26.5,29 20,24.5 13.5,29 15.5,21.5 10,17 17,17" fill="${sym}"/>`;
      break;
    case 'beginner':
    default:
      mark = `<path d="M14 25 L20 12 L26 25 Z" fill="none" stroke="${sym}" stroke-width="2.1" stroke-linejoin="round"/><circle cx="20" cy="21" r="2.2" fill="${sym}"/>`;
      break;
  }

  return `<svg class="prog-ach-svg${completed ? ' is-done' : ''}" viewBox="0 0 40 40" width="${size}" height="${size}" aria-hidden="true">
    <defs><linearGradient id="${id}_r" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${rimA}"/><stop offset="100%" stop-color="${rimB}"/></linearGradient></defs>
    <polygon points="20,2 36,11 36,29 20,38 4,29 4,11" fill="url(#${id}_r)"/>
    <polygon points="20,5 33,13 33,27 20,35 7,27 7,13" fill="${bg}"/>
    ${mark}
  </svg>`;
}
