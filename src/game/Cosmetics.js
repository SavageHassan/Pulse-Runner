/**
 * Cosmetic courier variants. Appearance metadata lives on COSMETICS;
 * model styling and character special powerup affinities live in CHARACTER_META.
 */
export const CHARACTER_META = {
  'harbor-standard': {
    role: 'Street Artist & Courier', modelStyle: 'rumi', modelUrl: './models/characters/bilal_hoodie.glb',
    animPack: 'rpm_m', targetHeight: 1.66, runCadence: 1.04, runTilt: 0.09, leanMul: 1.04, favorPowerup: 'jetpack',
    specialName: 'Shahi Gudda Surge', specialBlurb: 'Flying Carpet flight + Coin Magnet aura'
  },
  'tram-works': {
    role: 'Anarkali Parkour Runner', modelStyle: 'zara', modelUrl: './models/characters/zara_rpm.glb',
    animPack: 'rpm_f', targetHeight: 1.62, runCadence: 1.08, runTilt: 0.09, leanMul: 1.08, favorPowerup: 'sneakers',
    specialName: 'Bazaar Parkour', specialBlurb: 'Super Sneakers + 2X Multiplier combo'
  },
  'seaglass': {
    role: 'Canal Road Skater', modelStyle: 'bilal', modelUrl: './models/characters/bilal_hoodie.glb',
    animPack: 'rpm_m', targetHeight: 1.66, runCadence: 0.96, runTilt: 0.05, leanMul: 1.18, favorPowerup: 'cycle',
    specialName: 'Canal Blitz', specialBlurb: 'Lahore BMX Cycle + Coin Magnet combo'
  },
  'basant-queen': {
    role: 'Basant Kite Queen', modelStyle: 'mehak', modelUrl: './models/characters/mehak_basant.glb',
    animPack: 'rpm_f', targetHeight: 1.62, runCadence: 1.04, runTilt: 0.05, leanMul: 1.02, favorPowerup: 'double',
    specialName: 'Basant Goldrush', specialBlurb: 'Double 2X Score + Coin Magnet burst'
  },
  'neon-amina': {
    role: 'Liberty Neon Skater', modelStyle: 'areeba', modelUrl: './models/characters/zara_rpm.glb',
    animPack: 'rpm_f', targetHeight: 1.62, runCadence: 1.12, runTilt: 0.10, leanMul: 1.24, favorPowerup: 'boost',
    specialName: 'Turbo Rollers', specialBlurb: 'Super Sneakers + Banked Express Dash'
  },
  'noor-mughal': {
    role: 'Shahi Fort Explorer', modelStyle: 'noor', modelUrl: './models/characters/zara_rpm.glb',
    animPack: 'rpm_f', targetHeight: 1.63, runCadence: 1.02, runTilt: 0.06, leanMul: 1.06, favorPowerup: 'shield',
    specialName: 'Shahi Aegis', specialBlurb: 'Street Shield + 2X Score aura'
  },
  'cyber-bot': {
    role: 'Futuristic Cyber Android X-7', modelStyle: 'robot', modelUrl: './models/characters/tariq_xbot.glb',
    targetHeight: 1.66, runCadence: 1.08, runTilt: 0.08, leanMul: 1.06, favorPowerup: 'magnet',
    specialName: 'EMP Overdrive', specialBlurb: 'Android Core: Coin Magnet + 2X + Street Shield'
  },
  'trex-mascot': {
    role: 'Lahore Zoo Dino Mascot', modelStyle: 'dino', modelUrl: './models/characters/trex.glb',
    targetHeight: 1.85, runCadence: 0.86, runTilt: 0.04, leanMul: 0.85, favorPowerup: 'sneakers',
    specialName: 'Dino Stomp', specialBlurb: 'Jurassic Leap: Super Sneakers + Banked Dash + 2X'
  },
  'cricket-star': {
    role: 'Lahore Qalandar Striker', modelStyle: 'cricket', modelUrl: './models/characters/sherry_hero.glb',
    animPack: 'rpm_m', targetHeight: 1.66, runCadence: 1.06, runTilt: 0.10, leanMul: 1.05, favorPowerup: 'boost',
    specialName: 'Sixer Smash', specialBlurb: 'Powerplay: Banked Dash + Super Sneakers'
  },
  'sufi-dervish': {
    role: 'Androon Sufi Mystic', modelStyle: 'dervish', modelUrl: './models/characters/ustad_rpm.glb',
    animPack: 'rpm_m', targetHeight: 1.68, runCadence: 0.95, runTilt: 0.04, leanMul: 0.95, favorPowerup: 'jetpack',
    specialName: 'Mystic Flight', specialBlurb: 'Enchanted Carpet + Street Shield protection'
  },
  'ustad-ji': {
    role: 'Senior Kite Master', modelStyle: 'ustad', modelUrl: './models/characters/ustad_rpm.glb',
    animPack: 'rpm_m', targetHeight: 1.68, runCadence: 0.94, runTilt: 0.05, leanMul: 0.95, favorPowerup: 'rickshaw',
    specialName: 'Charkhi Turbo', specialBlurb: 'Auto-Rickshaw ride + 2X Multiplier'
  },
  'inspector-chacha': {
    role: 'Off-Duty Warden Runner', modelStyle: 'warden_runner', modelUrl: './models/characters/sherry_hero.glb', animPack: 'rpm_m', facingYaw: 0, targetHeight: 1.74, runCadence: 1.02, runTilt: 0.07, leanMul: 0.94, favorPowerup: 'rickshaw',
    specialName: 'Patrol Interceptor', specialBlurb: 'Auto-Rickshaw + Street Shield lockdown'
  },
  'storm-courier': {
    role: 'Gulberg Cyber Ninja', modelStyle: 'cyber_night', modelUrl: './models/characters/tariq_xbot.glb', targetHeight: 1.66, runCadence: 1.18, runTilt: 0.16, leanMul: 1.20, favorPowerup: 'boost',
    specialName: 'Midnight Express', specialBlurb: 'Banked Dash + Coin Magnet overdrive'
  },
  'terracotta': {
    role: 'Walled City Street Rebel', modelStyle: 'hira_punk', modelUrl: './models/characters/zara_rpm.glb',
    animPack: 'rpm_f', targetHeight: 1.62, runCadence: 1.10, runTilt: 0.09, leanMul: 1.12, favorPowerup: 'cycle',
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
    unlock: null
  },
  {
    id: 'tram-works', name: 'Zari',
    blurb: 'Anarkali parkour runner in cream embroidered kameez-shalwar, patterned dupatta scarf, and leather boots.',
    jacket: 0xd9266d, accent: 0xffd43b, trousers: 0x1e2438, shoes: 0x22d3ee, pack: 0x0f766e, capsule: 0xffd43b,
    unlock: { stat: 'jumps', value: 500, label: 'Jump over 500 obstacles' }
  },
  {
    id: 'seaglass', name: 'Bila',
    blurb: 'Canal Road street skater rocking an oversized sand hoodie, cargo trousers, shades, and crisp sneakers.',
    jacket: 0x1d4ed8, accent: 0x22d3ee, trousers: 0x1f2937, shoes: 0xf97316, pack: 0xdc2626, capsule: 0x38d39f,
    unlock: { stat: 'capsules', value: 15000, label: 'Collect 15,000 coins' }
  },
  {
    id: 'basant-queen', name: 'Mehki - Basant Queen',
    blurb: 'Basant festival icon in full marigold-gold embroidered kameez-churidar, magenta dupatta, and gold jewelry.',
    jacket: 0xf59e0b, accent: 0xec4899, trousers: 0xbe185d, shoes: 0xfbbf24, pack: 0xd97706, capsule: 0xfbbf24,
    unlock: { stat: 'traps', value: 20, label: 'Send 20 officers up with a Kite Trap' }
  },
  {
    id: 'neon-amina', name: 'Reebu - Neon Skater',
    blurb: 'Liberty Market freestyle skater in full-sleeve turquoise neon kurti, dark joggers, glowing headphones, and inline skates.',
    jacket: 0x06b6d4, accent: 0xf43f5e, trousers: 0x0f172a, shoes: 0x22d3ee, pack: 0xf43f5e, capsule: 0x22d3ee,
    unlock: { stat: 'nearMisses', value: 1500, label: 'Get 1,500 near misses' }
  },
  {
    id: 'noor-mughal', name: 'Noori - Royal Heritage',
    blurb: 'Shahi Fort explorer in embroidered emerald Mughal kameez-shalwar, crimson shoulder capelet, and rooftop boots.',
    jacket: 0x047857, accent: 0xfacc15, trousers: 0x881337, shoes: 0xfde047, pack: 0x9f1239, capsule: 0xfde047,
    unlock: { stat: 'mysteryBoxes', value: 120, label: 'Open 120 truck-art boxes' }
  },
  {
    id: 'cyber-bot', name: 'Cyber-Bot X-7',
    blurb: 'Articulated titanium android with glowing cyan optics and high-torque hydraulic sprint joints.',
    jacket: 0x64748b, accent: 0x22d3ee, trousers: 0x1e293b, shoes: 0x38bdf8, pack: 0x0284c7, capsule: 0x22d3ee,
    unlock: { stat: 'bestScore', value: 750000, label: 'Score 750,000 in one run' }
  },
  {
    id: 'trex-mascot', name: 'Rex - Dino Mascot',
    blurb: 'Full-sized prehistoric T-Rex bounding down Mall Road with thundering stride & sweeping tail.',
    jacket: 0x16a34a, accent: 0xfacc15, trousers: 0x14532d, shoes: 0xf59e0b, pack: 0x15803d, capsule: 0xfacc15,
    unlock: { stat: 'missions', value: 60, label: 'Finish 60 missions' }
  },
  {
    id: 'cricket-star', name: 'Sherry - Cricket Star',
    blurb: 'Qaddafi Stadium all-rounder in crisp emerald-white jersey kit, batting pads, trainers, and willow bat.',
    jacket: 0xf8fafc, accent: 0x15803d, trousers: 0xf1f5f9, shoes: 0x16a34a, pack: 0x15803d, capsule: 0x22c55e,
    unlock: { stat: 'bestClean', value: 4000, label: 'Run 4,000 m without a stumble' }
  },
  {
    id: 'sufi-dervish', name: 'Chacha Topii',
    blurb: 'Mystic Androon traveler in deep sapphire and gold embroidered jubbah robe, wool kulah cap, and tasbih beads.',
    jacket: 0x1e3a8a, accent: 0xfacc15, trousers: 0x171b36, shoes: 0x78350f, pack: 0x1e3a8a, capsule: 0xfde047,
    unlock: { stat: 'words', value: 40, label: 'Spell 40 words in the word hunt' }
  },
  {
    id: 'ustad-ji', name: 'Ustad Ji - Kite Master',
    blurb: 'Veteran Basant tactician in classic brimmed fedora, burgundy waistcoat, overcoat, and silver beard.',
    jacket: 0x92400e, accent: 0xfacc15, trousers: 0x292524, shoes: 0xfef08a, pack: 0x78350f, capsule: 0xfacc15,
    unlock: { stat: 'traps', value: 150, label: 'Send 150 officers up with a Kite Trap' }
  },
  {
    id: 'inspector-chacha', name: 'Inspector Chacha',
    blurb: 'Punjab Traffic Warden in navy tunic, white Sillitoe peaked cap, Sam Browne belt, and hardwood lathi baton.',
    jacket: 0x193760, accent: 0xfacc15, trousers: 0x0f172a, shoes: 0x111827, pack: 0x0f172a, capsule: 0xfacc15,
    unlock: { stat: 'blocks', value: 600, label: 'Get past 600 police road blocks' }
  },
  {
    id: 'storm-courier', name: 'Tarii - Cyber Night',
    blurb: 'High-tech Gulberg night runner in matte obsidian alloy plating and electric silver joints.',
    jacket: 0x1a2238, accent: 0x22d3ee, trousers: 0x111522, shoes: 0x22d3ee, pack: 0xf97316, capsule: 0x22d3ee,
    unlock: { stat: 'bestScore', value: 150000, label: 'Score 150,000 in one run' }
  },
  {
    id: 'terracotta', name: 'Hiruu - Street Rebel',
    blurb: 'Walled City parkour acrobat in terracotta-red street bomber jacket, full charcoal kurti, trousers, and bandana.',
    jacket: 0xb83b2e, accent: 0xffcf56, trousers: 0x1e293b, shoes: 0xffcf56, pack: 0x7c2d12, capsule: 0xffcf56,
    unlock: { stat: 'rolls', value: 1200, label: 'Roll under 1,200 barriers' }
  }
];

export function cosmeticById(id) {
  return COSMETICS.find((c) => c.id === id) || COSMETICS[0];
}

/** Ids of every runner whose mission these lifetime stats complete. */
export function evaluateUnlocks(stats) {
  return COSMETICS.filter((c) => !c.unlock || (stats[c.unlock.stat] || 0) >= c.unlock.value).map((c) => c.id);
}

/** Where and how the number behind an unlock goes up. */
export const UNLOCK_HOW = {
  jumps: 'Swipe up over barriers and gaps. Every run counts.',
  rolls: 'Swipe down under signs and barriers. Every run counts.',
  capsules: 'Pick them up on the road. Every run counts.',
  traps: 'Pick up a kite, then tap it when an officer blocks the road.',
  nearMisses: 'Swerve away from a car at the last moment, or just clear what you jump. Every run counts.',
  mysteryBoxes: 'Run into the painted trunks on the road. Every run counts.',
  bestScore: 'All in a single run. Missions raise your score multiplier.',
  bestClean: 'All in a single run, without hitting anything.',
  missions: 'Three are always open. See them under Missions on the home screen.',
  words: 'Pick up letters on the road to fill the word at the top.',
  blocks: 'Slide under, jump over or dodge officers who block the road.'
};

export function unlockProgress(c, stats) {
  if (!c.unlock) return { have: 1, need: 1 };
  return { have: Math.min(stats[c.unlock.stat] || 0, c.unlock.value), need: c.unlock.value };
}
