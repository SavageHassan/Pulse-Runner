/**
 * Cosmetic courier variants. Appearance only — no field here affects movement,
 * scoring or collision. Unlocks are local and earned by play.
 */
export const COSMETICS = [
  {
    id: 'harbor-standard', name: 'Harbour Standard',
    blurb: 'Issued jacket, amber hood marker, salt-stained pack.',
    jacket: 0x2f6f6b, accent: 0xffb24d, trousers: 0x2b333d, shoes: 0x23282e, pack: 0x3a4149, capsule: 0x8fd3c7,
    unlock: { type: 'default' }
  },
  {
    id: 'tram-works', name: 'Tram Works',
    blurb: 'Maintenance crew colours — high-visibility over slate.',
    jacket: 0x3c4450, accent: 0xffd400, trousers: 0x23282e, shoes: 0x1a1d21, pack: 0x4a5664, capsule: 0xffd400,
    unlock: { type: 'distance', value: 900, label: 'Reach 900 m in one run' }
  },
  {
    id: 'seaglass', name: 'Sea Glass',
    blurb: 'Pale weatherproof shell, oxidised teal trim.',
    jacket: 0xcfe6df, accent: 0x2f6f6b, trousers: 0x5c6b70, shoes: 0x3b4347, pack: 0x8fd3c7, capsule: 0x2f6f6b,
    unlock: { type: 'capsules', value: 400, label: 'Collect 400 capsules in total' }
  },
  {
    id: 'storm-courier', name: 'Storm Courier',
    blurb: 'Surge-run blacks with a hot amber stripe.',
    jacket: 0x1b2630, accent: 0xff8f2e, trousers: 0x11181e, shoes: 0x0d1115, pack: 0x2b333d, capsule: 0xff8f2e,
    unlock: { type: 'score', value: 12000, label: 'Score 12,000 in one run' }
  },
  {
    id: 'terracotta', name: 'Terracotta',
    blurb: 'Market-district red, sun-faded and comfortable.',
    jacket: 0xb4603a, accent: 0xe7dcc4, trousers: 0x6b4a39, shoes: 0x2f2520, pack: 0x8a4529, capsule: 0xffb24d,
    unlock: { type: 'runs', value: 25, label: 'Finish 25 runs' }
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
