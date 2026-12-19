/**
 * RPG-style Medal Tiers & Collectible Run Badges for Pulse Runner (Lahore Runner).
 *
 * Pure module with zero DOM dependencies so it stays fully testable in Node.
 * Computes tier, XP progress, run XP gain, rank-up state, and individual
 * badge levels (Bronze / Silver / Gold / Diamond) directly from player stats.
 */

export const MEDAL_TIERS = [
  {
    id: 'bronze',
    name: 'Bronze Runner',
    short: 'BRONZE',
    minXp: 0,
    color: '#cd7f32',
    colorLight: '#f6b26b',
    colorDark: '#6e3b10',
    glow: 'rgba(205, 127, 50, 0.35)'
  },
  {
    id: 'silver',
    name: 'Silver Sprint',
    short: 'SILVER',
    minXp: 600,
    color: '#cbd5e1',
    colorLight: '#f8fafc',
    colorDark: '#475569',
    glow: 'rgba(203, 213, 225, 0.38)'
  },
  {
    id: 'gold',
    name: 'Gold Patang',
    short: 'GOLD',
    minXp: 1800,
    color: '#fbbf24',
    colorLight: '#fef08a',
    colorDark: '#92400e',
    glow: 'rgba(251, 191, 36, 0.42)'
  },
  {
    id: 'platinum',
    name: 'Platinum Chaser',
    short: 'PLATINUM',
    minXp: 3800,
    color: '#67e8f9',
    colorLight: '#ecfeff',
    colorDark: '#0e7490',
    glow: 'rgba(103, 232, 249, 0.42)'
  },
  {
    id: 'diamond',
    name: 'Diamond Shah',
    short: 'DIAMOND',
    minXp: 7000,
    color: '#38bdf8',
    colorLight: '#e0f2fe',
    colorDark: '#1d4ed8',
    glow: 'rgba(56, 189, 248, 0.48)'
  },
  {
    id: 'legend',
    name: 'Lahore Legend',
    short: 'LEGEND',
    minXp: 12000,
    color: '#f472b6',
    colorLight: '#fde047',
    colorDark: '#701a75',
    glow: 'rgba(244, 114, 182, 0.50)'
  }
];

export const BADGE_DEFS = [
  { id: 'distance', label: 'Distance', icon: 'road',   stat: 'bestDistance',  levels: [300, 900, 2000, 4500], unit: 'm' },
  { id: 'coins',    label: 'Coins',    icon: 'coin',   stat: 'totalCapsules', levels: [50, 200, 600, 1500],   unit: '' },
  { id: 'score',    label: 'Score',    icon: 'star',   stat: 'bestScore',     levels: [1000, 4000, 12000, 30000], unit: '' },
  { id: 'runs',     label: 'Runs',     icon: 'runner', stat: 'runs',          levels: [3, 10, 25, 60],        unit: '' },
  { id: 'missions', label: 'Missions', icon: 'target', stat: 'goalsDone',     levels: [2, 8, 20, 50],         unit: '' }
];

const BADGE_TIER_NAMES = ['Locked', 'Bronze', 'Silver', 'Gold', 'Diamond'];
const BADGE_TIER_COLORS = ['#334155', '#cd7f32', '#cbd5e1', '#fbbf24', '#38bdf8'];

/** XP earned from a single run. */
export function computeRunXp({ score = 0, distance = 0, capsules = 0, goalsCompleted = 0 } = {}) {
  const s = Math.max(0, Math.floor(score));
  const d = Math.max(0, Math.floor(distance));
  const c = Math.max(0, Math.floor(capsules));
  const g = Math.max(0, Math.floor(goalsCompleted));
  return Math.max(35, 35 + Math.floor(d / 5) + Math.floor(s / 80) + c + g * 120);
}

/** Lifetime XP derived deterministically from saved profile stats. */
export function computeTotalXp(stats = {}) {
  const runs = Math.max(0, Math.floor(stats.runs || 0));
  const totalDist = Math.max(0, Math.floor(stats.totalDistance || stats.bestDistance || 0));
  const bestScore = Math.max(0, Math.floor(stats.bestScore || 0));
  const totalCaps = Math.max(0, Math.floor(stats.totalCapsules || 0));
  const goalsDone = Math.max(0, Math.floor(stats.goalsDone || 0));
  return runs * 35 + Math.floor(totalDist / 5) + Math.floor(bestScore / 10) + totalCaps + goalsDone * 120;
}

/** Resolve current RPG Medal Tier and progress toward the next tier. */
export function getMedalProgress(totalXp = 0) {
  const xp = Math.max(0, Math.floor(totalXp));
  let idx = 0;
  for (let i = MEDAL_TIERS.length - 1; i >= 0; i--) {
    if (xp >= MEDAL_TIERS[i].minXp) { idx = i; break; }
  }
  const tier = MEDAL_TIERS[idx];
  const next = MEDAL_TIERS[idx + 1] || null;
  if (!next) {
    return { xp, tier, next: null, pct: 100, intoXp: xp - tier.minXp, spanXp: 0, isMax: true };
  }
  const intoXp = xp - tier.minXp;
  const spanXp = Math.max(1, next.minXp - tier.minXp);
  const pct = Math.max(0, Math.min(100, Math.round((intoXp / spanXp) * 100)));
  return { xp, tier, next, pct, intoXp, spanXp, isMax: false };
}

/** Compute Bronze/Silver/Gold/Diamond level for each of the 5 run badges. */
export function getBadgeStatuses(stats = {}) {
  return BADGE_DEFS.map((b) => {
    const val = Math.max(0, Math.floor(stats[b.stat] || 0));
    let level = 0;
    for (let i = 0; i < b.levels.length; i++) {
      if (val >= b.levels[i]) level = i + 1;
    }
    const nextGoal = b.levels[level] ?? null;
    return {
      ...b,
      value: val,
      level,
      tierName: BADGE_TIER_NAMES[level],
      tierColor: BADGE_TIER_COLORS[level],
      nextGoal
    };
  });
}

/** Build compact inline SVG shield emblem for a given medal tier. */
export function medalShieldSvg(tier, size = 44) {
  const c = tier?.color || '#cd7f32';
  const cl = tier?.colorLight || '#f6b26b';
  const cd = tier?.colorDark || '#6e3b10';
  const gid = `msh_${tier?.id || 'bronze'}`;
  return `<svg width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true" class="medal-shield-svg">
    <defs>
      <linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${cl}"/>
        <stop offset="52%" stop-color="${c}"/>
        <stop offset="100%" stop-color="${cd}"/>
      </linearGradient>
    </defs>
    <path d="M24 3L41 10v13c0 11.2-7.2 19.6-17 22C14.2 42.6 7 34.2 7 23V10L24 3z" fill="url(#${gid})" stroke="#ffffff" stroke-width="2.6" stroke-linejoin="round"/>
    <path d="M24 7.5L37 13v10c0 8.8-5.4 15.6-13 17.8C16.4 38.6 11 31.8 11 23V13l13-5.5z" fill="none" stroke="${cd}" stroke-width="1.4" opacity="0.55"/>
    <path d="M24 14l2.9 6 6.6.9-4.8 4.6 1.2 6.5L24 28.9 18.1 32l1.2-6.5-4.8-4.6 6.6-.9z" fill="#ffffff" stroke="${cd}" stroke-width="1.3" stroke-linejoin="round"/>
  </svg>`;
}
