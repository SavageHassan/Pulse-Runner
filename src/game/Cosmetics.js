/**
 * Cosmetic courier variants. Appearance metadata lives on COSMETICS;
 * model styling, shop pricing, and character special powerup affinities live in CHARACTER_META.
 */
export const CHARACTER_META = {
  'harbor-standard': {
    portraitUrl: './images/runners/harbor-standard.jpg',
    role: 'Street Artist & Courier', modelStyle: 'rumi', modelUrl: './models/characters/bilal_hoodie.glb',
    animPack: 'rpm_m', targetHeight: 1.66, runCadence: 1.04, runTilt: 0.09, leanMul: 1.04, price: 0, favorPowerup: 'jetpack',
    specialName: 'Shahi Gudda Surge', specialBlurb: 'Flying Carpet flight + Coin Magnet aura'
  },
  'tram-works': {
    portraitUrl: './images/runners/tram-works.jpg',
    role: 'Anarkali Parkour Runner', modelStyle: 'zara', modelUrl: './models/characters/zara_rpm.glb',
    animPack: 'rpm_f', targetHeight: 1.62, runCadence: 1.08, runTilt: 0.09, leanMul: 1.08, price: 500, favorPowerup: 'sneakers',
    specialName: 'Bazaar Parkour', specialBlurb: 'Super Sneakers + 2X Multiplier combo'
  },
  'seaglass': {
    portraitUrl: './images/runners/seaglass.jpg',
    role: 'Canal Road Skater', modelStyle: 'bilal', modelUrl: './models/characters/bilal_hoodie.glb',
    animPack: 'rpm_m', targetHeight: 1.66, runCadence: 0.96, runTilt: 0.05, leanMul: 1.18, price: 1200, favorPowerup: 'cycle',
    specialName: 'Canal Blitz', specialBlurb: 'Lahore BMX Cycle + Coin Magnet combo'
  },
  'basant-queen': {
    portraitUrl: './images/runners/basant-queen.jpg',
    role: 'Basant Kite Queen', modelStyle: 'mehak', modelUrl: './models/characters/mehak_basant.glb',
    animPack: 'rpm_f', targetHeight: 1.62, runCadence: 1.04, runTilt: 0.05, leanMul: 1.02, price: 1800, favorPowerup: 'double',
    specialName: 'Basant Goldrush', specialBlurb: 'Double 2X Score + Coin Magnet burst'
  },
  'neon-amina': {
    portraitUrl: './images/runners/neon-amina.jpg',
    role: 'Liberty Neon Skater', modelStyle: 'areeba', modelUrl: './models/characters/zara_rpm.glb',
    animPack: 'rpm_f', targetHeight: 1.62, runCadence: 1.12, runTilt: 0.10, leanMul: 1.24, price: 2400, favorPowerup: 'boost',
    specialName: 'Turbo Rollers', specialBlurb: 'Super Sneakers + Banked Express Dash'
  },
  'noor-mughal': {
    portraitUrl: './images/runners/noor-mughal.jpg',
    role: 'Shahi Fort Explorer', modelStyle: 'noor', modelUrl: './models/characters/zara_rpm.glb',
    animPack: 'rpm_f', targetHeight: 1.63, runCadence: 1.02, runTilt: 0.06, leanMul: 1.06, price: 3000, favorPowerup: 'shield',
    specialName: 'Shahi Aegis', specialBlurb: 'Street Shield + 2X Score aura'
  },
  'cyber-bot': {
    portraitUrl: './images/runners/cyber-bot.jpg',
    role: 'Futuristic Cyber Android X-7', modelStyle: 'robot', modelUrl: './models/characters/tariq_xbot.glb',
    targetHeight: 1.66, runCadence: 1.08, runTilt: 0.08, leanMul: 1.06, price: 3500, favorPowerup: 'magnet',
    specialName: 'EMP Overdrive', specialBlurb: 'Android Core: Coin Magnet + 2X + Street Shield'
  },
  'trex-mascot': {
    portraitUrl: './images/runners/trex-mascot.jpg',
    role: 'Lahore Zoo Dino Mascot', modelStyle: 'dino', modelUrl: './models/characters/trex.glb',
    targetHeight: 1.85, runCadence: 0.86, runTilt: 0.04, leanMul: 0.85, price: 4500, favorPowerup: 'sneakers',
    specialName: 'Dino Stomp', specialBlurb: 'Jurassic Leap: Super Sneakers + Banked Dash + 2X'
  },
  'cricket-star': {
    portraitUrl: './images/runners/cricket-star.jpg',
    role: 'Lahore Qalandar Striker', modelStyle: 'cricket', modelUrl: './models/characters/sherry_hero.glb',
    animPack: 'rpm_m', targetHeight: 1.66, runCadence: 1.06, runTilt: 0.10, leanMul: 1.05, price: 5000, favorPowerup: 'boost',
    specialName: 'Sixer Smash', specialBlurb: 'Powerplay: Banked Dash + Super Sneakers'
  },
  'sufi-dervish': {
    portraitUrl: './images/runners/sufi-dervish.jpg',
    role: 'Androon Sufi Mystic', modelStyle: 'dervish', modelUrl: './models/characters/ustad_rpm.glb',
    animPack: 'rpm_m', targetHeight: 1.68, runCadence: 0.95, runTilt: 0.04, leanMul: 0.95, price: 6500, favorPowerup: 'jetpack',
    specialName: 'Mystic Flight', specialBlurb: 'Enchanted Carpet + Street Shield protection'
  },
  'ustad-ji': {
    portraitUrl: './images/runners/ustad-ji.jpg',
    role: 'Senior Kite Master', modelStyle: 'ustad', modelUrl: './models/characters/ustad_rpm.glb',
    animPack: 'rpm_m', targetHeight: 1.68, runCadence: 0.94, runTilt: 0.05, leanMul: 0.95, price: 8000, favorPowerup: 'rickshaw',
    specialName: 'Charkhi Turbo', specialBlurb: 'Auto-Rickshaw ride + 2X Multiplier'
  },
  'inspector-chacha': {
    portraitUrl: './images/runners/inspector-chacha.jpg',
    role: 'Off-Duty Warden Runner', modelStyle: 'warden_runner', modelUrl: './models/characters/ustad_rpm.glb', animPack: 'rpm_m', facingYaw: 0, targetHeight: 1.74, runCadence: 1.02, runTilt: 0.07, leanMul: 0.94, price: 10000, favorPowerup: 'rickshaw',
    specialName: 'Patrol Interceptor', specialBlurb: 'Auto-Rickshaw + Street Shield lockdown'
  },
  'storm-courier': {
    portraitUrl: './images/runners/storm-courier.jpg',
    role: 'Gulberg Cyber Ninja', modelStyle: 'cyber_night', modelUrl: './models/characters/tariq_xbot.glb', targetHeight: 1.66, runCadence: 1.18, runTilt: 0.16, leanMul: 1.20, price: 4000, favorPowerup: 'boost',
    specialName: 'Midnight Express', specialBlurb: 'Banked Dash + Coin Magnet overdrive'
  },
  'terracotta': {
    portraitUrl: './images/runners/terracotta.jpg',
    role: 'Walled City Street Rebel', modelStyle: 'hira_punk', modelUrl: './models/characters/zara_rpm.glb',
    animPack: 'rpm_f', targetHeight: 1.62, runCadence: 1.10, runTilt: 0.09, leanMul: 1.12, price: 5500, favorPowerup: 'cycle',
    specialName: 'Haveli Vault', specialBlurb: 'Lahore Cycle + Street Shield combo'
  }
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
    blurb: 'Anarkali parkour runner in cream embroidered kameez-shalwar, patterned dupatta scarf, and leather boots.',
    jacket: 0xd9266d, accent: 0xffd43b, trousers: 0x1e2438, shoes: 0x22d3ee, pack: 0x0f766e, capsule: 0xffd43b,
    unlock: { type: 'distance', value: 900, label: '500 coins or reach 900 m' }
  },
  {
    id: 'seaglass', name: 'Bilal',
    blurb: 'Canal Road street skater rocking an oversized sand hoodie, cargo trousers, shades, and crisp sneakers.',
    jacket: 0x1d4ed8, accent: 0x22d3ee, trousers: 0x1f2937, shoes: 0xf97316, pack: 0xdc2626, capsule: 0x38d39f,
    unlock: { type: 'capsules', value: 400, label: '1,200 coins or 400 coins collected' }
  },
  {
    id: 'basant-queen', name: 'Mehak - Basant Queen',
    blurb: 'Basant festival icon in full marigold-gold embroidered kameez-churidar, magenta dupatta, and gold jewelry.',
    jacket: 0xf59e0b, accent: 0xec4899, trousers: 0xbe185d, shoes: 0xfbbf24, pack: 0xd97706, capsule: 0xfbbf24,
    unlock: { type: 'distance', value: 1200, label: '1,800 coins or reach 1,200 m' }
  },
  {
    id: 'neon-amina', name: 'Areeba - Neon Skater',
    blurb: 'Liberty Market freestyle skater in full-sleeve turquoise neon kurti, dark joggers, glowing headphones, and inline skates.',
    jacket: 0x06b6d4, accent: 0xf43f5e, trousers: 0x0f172a, shoes: 0x22d3ee, pack: 0xf43f5e, capsule: 0x22d3ee,
    unlock: { type: 'score', value: 6500, label: '2,400 coins or 6,500 score' }
  },
  {
    id: 'noor-mughal', name: 'Noor - Royal Heritage',
    blurb: 'Shahi Fort explorer in embroidered emerald Mughal kameez-shalwar, crimson shoulder capelet, and rooftop boots.',
    jacket: 0x047857, accent: 0xfacc15, trousers: 0x881337, shoes: 0xfde047, pack: 0x9f1239, capsule: 0xfde047,
    unlock: { type: 'runs', value: 18, label: '3,000 coins or 18 runs' }
  },
  {
    id: 'cyber-bot', name: 'Cyber-Bot X-7',
    blurb: 'Articulated titanium android with glowing cyan optics and high-torque hydraulic sprint joints.',
    jacket: 0x64748b, accent: 0x22d3ee, trousers: 0x1e293b, shoes: 0x38bdf8, pack: 0x0284c7, capsule: 0x22d3ee,
    unlock: { type: 'score', value: 10000, label: '3,500 coins or 10,000 score' }
  },
  {
    id: 'trex-mascot', name: 'Rex - Dino Mascot',
    blurb: 'Full-sized prehistoric T-Rex bounding down Mall Road with thundering stride & sweeping tail.',
    jacket: 0x16a34a, accent: 0xfacc15, trousers: 0x14532d, shoes: 0xf59e0b, pack: 0x15803d, capsule: 0xfacc15,
    unlock: { type: 'runs', value: 30, label: '4,500 coins or 30 runs' }
  },
  {
    id: 'cricket-star', name: 'Sherry - Cricket Star',
    blurb: 'Qaddafi Stadium all-rounder in crisp emerald-white jersey kit, batting pads, trainers, and willow bat.',
    jacket: 0xf8fafc, accent: 0x15803d, trousers: 0xf1f5f9, shoes: 0x16a34a, pack: 0x15803d, capsule: 0x22c55e,
    unlock: { type: 'capsules', value: 750, label: '5,000 coins or 750 coins collected' }
  },
  {
    id: 'sufi-dervish', name: 'Sufi Dervish',
    blurb: 'Mystic Androon traveler in deep sapphire and gold embroidered jubbah robe, wool kulah cap, and tasbih beads.',
    jacket: 0x1e3a8a, accent: 0xfacc15, trousers: 0x171b36, shoes: 0x78350f, pack: 0x1e3a8a, capsule: 0xfde047,
    unlock: { type: 'distance', value: 2200, label: '6,500 coins or reach 2,200 m' }
  },
  {
    id: 'ustad-ji', name: 'Ustad Ji - Kite Master',
    blurb: 'Veteran Basant tactician in classic brimmed fedora, burgundy waistcoat, overcoat, and silver beard.',
    jacket: 0x92400e, accent: 0xfacc15, trousers: 0x292524, shoes: 0xfef08a, pack: 0x78350f, capsule: 0xfacc15,
    unlock: { type: 'score', value: 18000, label: '8,000 coins or 18,000 score' }
  },
  {
    id: 'inspector-chacha', name: 'Inspector Chacha',
    blurb: 'Punjab Traffic Warden in navy tunic, white Sillitoe peaked cap, Sam Browne belt, and hardwood lathi baton.',
    jacket: 0x193760, accent: 0xfacc15, trousers: 0x0f172a, shoes: 0x111827, pack: 0x0f172a, capsule: 0xfacc15,
    unlock: { type: 'runs', value: 60, label: '10,000 coins or 60 runs' }
  },
  {
    id: 'storm-courier', name: 'Tariq - Cyber Night',
    blurb: 'High-tech Gulberg night runner in matte obsidian alloy plating and electric silver joints.',
    jacket: 0x1a2238, accent: 0x22d3ee, trousers: 0x111522, shoes: 0x22d3ee, pack: 0xf97316, capsule: 0x22d3ee,
    unlock: { type: 'score', value: 5000, label: '4,000 coins or 5,000 score' }
  },
  {
    id: 'terracotta', name: 'Hira - Street Rebel',
    blurb: 'Walled City parkour acrobat in terracotta-red street bomber jacket, full charcoal kurti, trousers, and bandana.',
    jacket: 0xb83b2e, accent: 0xffcf56, trousers: 0x1e293b, shoes: 0xffcf56, pack: 0x7c2d12, capsule: 0xffcf56,
    unlock: { type: 'runs', value: 25, label: '5,500 coins or 25 runs' }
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
