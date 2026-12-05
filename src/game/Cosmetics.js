/**
 * Cosmetic courier variants. Appearance only — no field here affects movement,
 * scoring or collision. Unlocks are local and earned by play.
 */
export const CHARACTER_META = {
  'harbor-standard': { role: 'Street Artist & Courier', modelStyle: 'rumi', price: 0 },
  'tram-works':      { role: 'Anarkali Parkour Runner', modelStyle: 'zara', price: 500 },
  'seaglass':        { role: 'Canal Road Skater',       modelStyle: 'bilal', price: 1200 },
  'storm-courier':   { role: 'Neon Edition',            modelStyle: 'rumi', price: 1800 },
  'terracotta':      { role: 'Walled City Edition',     modelStyle: 'zara', price: 2400 }
};

export function characterMeta(id) {
  return CHARACTER_META[id] || CHARACTER_META['harbor-standard'];
}

export const COSMETICS = [
  {
    id: 'harbor-standard', name: 'Rumi',
    blurb: 'Lahore street artist in an emerald hoodie, backwards cap, marigold scarf, and painted delivery pack.',
    jacket: 0x16806c, accent: 0xffb830, trousers: 0x252d3a, shoes: 0xf4f1ea, pack: 0xc9422e, capsule: 0xffd15c,
    unlock: { type: 'default' }
  },
  {
    id: 'tram-works', name: 'Zara',
    blurb: 'Swift bazaar runner with high ponytail, magenta-gold tunic jacket, flowing dupatta, and turquoise kicks.',
    jacket: 0xd9266d, accent: 0xffd43b, trousers: 0x1e2438, shoes: 0x22d3ee, pack: 0x0f766e, capsule: 0xffd43b,
    unlock: { type: 'distance', value: 900, label: '500 coins or reach 900 m' }
  },
  {
    id: 'seaglass', name: 'Bilal',
    blurb: 'Fearless Canal Road courier wearing shades, royal-blue varsity bomber, and crimson-gold pack.',
    jacket: 0x1d4ed8, accent: 0x22d3ee, trousers: 0x1f2937, shoes: 0xf97316, pack: 0xdc2626, capsule: 0x38d39f,
    unlock: { type: 'capsules', value: 400, label: '1,200 coins or 400 coins collected' }
  },
  {
    id: 'storm-courier', name: 'Rumi — Gulberg Night',
    blurb: 'Midnight indigo jacket with electric MM Alam cyan & amber piping.',
    jacket: 0x1a2238, accent: 0x22d3ee, trousers: 0x111522, shoes: 0x22d3ee, pack: 0xf97316, capsule: 0x22d3ee,
    unlock: { type: 'score', value: 12000, label: '1,800 coins or 12,000 score' }
  },
  {
    id: 'terracotta', name: 'Zara — Royal Heritage',
    blurb: 'Badshahi sandstone crimson tunic with royal gold embroidery.',
    jacket: 0xb83b2e, accent: 0xffcf56, trousers: 0x42302a, shoes: 0xffcf56, pack: 0x7c2d12, capsule: 0xffcf56,
    unlock: { type: 'runs', value: 25, label: '2,400 coins or 25 runs' }
  }
];

export function cosmeticById(id) {
  return COSMETICS.find((c) => c.id === id) || COSMETICS[0];
}

/** Returns the ids that the profile's stats have earned (excluding owned list). */
export function evaluateUnlocks(stats, bestRunStats = {}) {
  const earned = ['harbor-standard'];
  for (const c of COSMETICS) {
    const u = c.unlock;
    if (!u || u.type === 'default') continue;
    const ok =
      (u.type === 'distance' && Math.max(stats.farthest || 0, bestRunStats.distance || 0) >= u.value) ||
      (u.type === 'capsules' && (stats.capsules || 0) >= u.value) ||
      (u.type === 'score' && Math.max(stats.bestScore || 0, bestRunStats.score || 0) >= u.value) ||
      (u.type === 'runs' && (stats.runs || 0) >= u.value);
    if (ok) earned.push(c.id);
  }
  return earned;
}

export function unlockProgress(c, stats) {
  const u = c.unlock;
  if (!u || u.type === 'default') return { have: 1, need: 1 };
  const have =
    u.type === 'distance' ? stats.farthest || 0 :
    u.type === 'capsules' ? stats.capsules || 0 :
    u.type === 'score' ? stats.bestScore || 0 :
    u.type === 'runs' ? stats.runs || 0 : 0;
  return { have: Math.min(have, u.value), need: u.value };
}
