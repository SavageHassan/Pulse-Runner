// Central configuration for the Pulse Runner Progression System.
// All thresholds, XP values, medal tiers, achievements, daily challenges,
// speed milestones, and rewards live here so balancing never requires UI edits.

export const PROGRESSION_VERSION = 4;

export const XP_RULES = {
  distanceBlockMeters: 100,
  xpPerDistanceBlock: 10,
  coinBlockCount: 50,
  xpPerCoinBlock: 15,
  xpPerDailyChallenge: 100,
  xpPerMedalTier: 50,
  xpPersonalBest: 75,
  xpSpecialMission: 150,
};

// Matches real speeds from src/core/Config.js (startSpeed: 15.5, maxSpeed: 34)
export const SPEED_MILESTONES = {
  bronze: 25,
  silver: 30,
  gold: 33.5,
  maxIntended: 34,
};

export const QUICK_REFLEXES_WINDOW_SEC = 20;
export const LAHORE_SUCCESSFUL_RUN_MIN_M = 400;
export const NO_LOOKING_BACK_MIN_M = 500;
export const BADSHAHI_LONG_RUN_MIN_M = 500;
export const ANARKALI_COIN_TARGET = 200;
export const FOOD_STREET_SURVIVE_SEC = 45;

export const SPECIAL_COLLECTIBLE_TYPES = ['mystery_box', 'word_letter', 'stall_snatch'];

export const RANKS = [
  {
    id: 'rookie',
    order: 1,
    title: 'Rookie',
    minXp: 0,
    accent: '#c9824f',
    palette: ['#e2a773', '#b87333', '#52341c'],
    description: 'Every legend starts somewhere. Begin your journey through the streets of Lahore.',
    rewardIds: ['outfit_default'],
    rewardSummary: 'Default character appearance',
  },
  {
    id: 'street_runner',
    order: 2,
    title: 'Street Runner',
    minXp: 8000,
    accent: '#cbd5e1',
    palette: ['#f1f5f9', '#94a3b8', '#334155'],
    description: 'You are finding your rhythm and learning to survive the streets.',
    rewardIds: ['outfit_street_runner'],
    rewardSummary: '300 coins + 1 revive',
  },
  {
    id: 'hustler',
    order: 3,
    title: 'Hustler',
    minXp: 26000,
    accent: '#f5b935',
    palette: ['#ffe680', '#d99616', '#5a3806'],
    description: 'You are becoming faster, sharper and more determined.',
    rewardIds: ['trail_hustler_gold'],
    rewardSummary: '500 coins + gold running trail',
  },
  {
    id: 'road_warrior',
    order: 4,
    title: 'Road Warrior',
    minXp: 65000,
    accent: '#d8e4f2',
    palette: ['#f8fafc', '#9eb2c9', '#3b495c'],
    description: 'The streets are no longer unfamiliar. You know how to survive.',
    rewardIds: ['trail_warrior_sparks'],
    rewardSummary: '750 coins + 1 revive + spark trail',
  },
  {
    id: 'elite_runner',
    order: 5,
    title: 'Elite Runner',
    minXp: 140000,
    accent: '#5cc8ff',
    palette: ['#d6f3ff', '#38a6e8', '#14446b'],
    description: 'Your skills separate you from ordinary runners.',
    rewardIds: ['outfit_elite_runner'],
    rewardSummary: '1,500 coins + 2 revives',
  },
  {
    id: 'lahore_legend',
    order: 6,
    title: 'Lahore Legend',
    minXp: 270000,
    accent: '#b77dff',
    palette: ['#f2c94c', '#8b5cf6', '#331559'],
    description: 'You are becoming a legend across the streets of Lahore.',
    rewardIds: ['outfit_lahore_legend'],
    rewardSummary: '2,500 coins + 2 revives',
  },
  {
    id: 'grandmaster',
    order: 7,
    title: 'Grandmaster',
    minXp: 480000,
    accent: '#ff4d63',
    palette: ['#ff8a95', '#be123c', '#262933'],
    description: 'Only the most dedicated runners reach this level.',
    rewardIds: ['trail_grandmaster', 'frame_grandmaster'],
    rewardSummary: '4,000 coins + 3 revives + crimson trail & frame',
  },
  {
    id: 'king_of_lahore',
    order: 8,
    title: 'King of Lahore',
    minXp: 800000,
    accent: '#ffd147',
    palette: ['#fff0a8', '#d4a017', '#111318'],
    description: 'The ultimate title. You have conquered the streets and become the King of Lahore.',
    rewardIds: [
      'outfit_king_of_lahore',
      'trail_king_royal',
      'frame_king_of_lahore',
      'rankfx_king_of_lahore',
    ],
    rewardSummary: '10,000 coins + 5 revives + royal trail & frame',
  },
];

export const MEDAL_CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'distance', label: 'Distance' },
  { id: 'survival', label: 'Survival' },
  { id: 'collection', label: 'Collection' },
  { id: 'skill', label: 'Skill' },
];

export const MEDAL_TIER_KEYS = ['bronze', 'silver', 'gold'];

// Coins waiting on each badge tier, claimed by tapping the badge
export const MEDAL_COINS = { bronze: 100, silver: 300, gold: 800 };

// What wearing a badge does, by category, at bronze / silver / gold
export const BADGE_PERKS = {
  distance: { key: 'score', values: [0.04, 0.08, 0.12], text: (v) => `+${Math.round(v * 100)}% distance score` },
  survival: { key: 'headStart', values: [3, 6, 9], text: (v) => `Chacha starts ${v} m further back` },
  collection: { key: 'coins', values: [0.05, 0.10, 0.15], text: (v) => `+${Math.round(v * 100)}% coins banked` },
  skill: { key: 'power', values: [0.05, 0.10, 0.15], text: (v) => `Power-ups last ${Math.round(v * 100)}% longer` },
};

// Paid once, on reaching the rank
export const RANK_PURSE = {
  street_runner: { coins: 300, revives: 1 },
  hustler: { coins: 500, revives: 0 },
  road_warrior: { coins: 750, revives: 1 },
  elite_runner: { coins: 1500, revives: 2 },
  lahore_legend: { coins: 2500, revives: 2 },
  grandmaster: { coins: 4000, revives: 3 },
  king_of_lahore: { coins: 10000, revives: 5 },
};

// Counted in every run and kept as total_<name> and best_<name>
export const RUN_COUNTS = ['jumps', 'rolls', 'blocks', 'traps', 'nearMisses', 'mysteryBoxes', 'snatches', 'letters', 'words', 'caps', 'legs', 'misses', 'smashes'];

/** A badge drawn from one of the game's own pictures. `label` holds {v} for the number. */
const badge = (id, title, category, art, stat, unit, targets, label, description) => ({
  id, title, category, art, stat, unit, description, mode: stat.startsWith('best') ? 'best_run' : 'lifetime',
  tiers: MEDAL_TIER_KEYS.map((tier, i) => ({ tier, target: targets[i], label: label.replace('{v}', targets[i].toLocaleString('en-US')) })),
});

// 40 medals × 3 tiers (Bronze, Silver, Gold)
export const MEDALS = [
  // A. Distance
  {
    id: 'first_steps',
    title: 'First Steps',
    category: 'distance',
    description: 'Build your habit on the streets of Lahore by completing runs.',
    unit: 'runs',
    stat: 'totalRuns',
    mode: 'lifetime',
    tiers: [
      { tier: 'bronze', target: 15, label: 'Complete 15 runs' },
      { tier: 'silver', target: 120, label: 'Complete 120 runs' },
      { tier: 'gold', target: 500, label: 'Complete 500 runs' },
    ],
  },
  {
    id: '1k_club',
    title: '1K Club',
    category: 'distance',
    description: 'Cover serious ground in a single uninterrupted dash.',
    unit: 'm',
    stat: 'bestDistance',
    mode: 'best_run',
    tiers: [
      { tier: 'bronze', target: 2000, label: '2,000 m in one run' },
      { tier: 'silver', target: 4500, label: '4,500 m in one run' },
      { tier: 'gold', target: 8000, label: '8,000 m in one run' },
    ],
  },
  {
    id: 'distance_master',
    title: 'Distance Master',
    category: 'distance',
    description: 'Push beyond the city gates in a single epic run.',
    unit: 'm',
    stat: 'bestDistance',
    mode: 'best_run',
    tiers: [
      { tier: 'bronze', target: 7500, label: '7,500 m in one run' },
      { tier: 'silver', target: 11000, label: '11,000 m in one run' },
      { tier: 'gold', target: 16000, label: '16,000 m in one run' },
    ],
  },
  {
    id: 'marathon_runner',
    title: 'Marathon Runner',
    category: 'distance',
    description: 'Accumulate lifetime kilometres across all your runs.',
    unit: 'm',
    stat: 'totalDistance',
    mode: 'lifetime',
    tiers: [
      { tier: 'bronze', target: 60000, label: '60,000 m total' },
      { tier: 'silver', target: 300000, label: '300,000 m total' },
      { tier: 'gold', target: 1000000, label: '1,000,000 m total' },
    ],
  },
  // B. Survival
  {
    id: 'untouchable',
    title: 'Untouchable',
    category: 'survival',
    description: 'Weave cleanly past traffic, carts, and barriers in a single run.',
    unit: 'dodges',
    stat: 'bestDodgesInRun',
    mode: 'best_run',
    tiers: [
      { tier: 'bronze', target: 90, label: 'Dodge 90 obstacles in one run' },
      { tier: 'silver', target: 200, label: 'Dodge 200 obstacles in one run' },
      { tier: 'gold', target: 350, label: 'Dodge 350 obstacles in one run' },
    ],
  },
  {
    id: 'survivor',
    title: 'Survivor',
    category: 'survival',
    description: 'Stay ahead of Chacha and Sheru without getting caught.',
    unit: 's',
    stat: 'longestRunSec',
    mode: 'best_run',
    tiers: [
      { tier: 'bronze', target: 90, label: 'Survive 1½ minutes in one run' },
      { tier: 'silver', target: 180, label: 'Survive 3 minutes in one run' },
      { tier: 'gold', target: 360, label: 'Survive 6 minutes in one run' },
    ],
  },
  {
    id: 'perfect_run',
    title: 'Perfect Run',
    category: 'survival',
    description: 'Sprint cleanly without stumbling, crashing, or using a revive.',
    unit: 'm',
    stat: 'bestCleanDistance',
    mode: 'best_run',
    tiers: [
      { tier: 'bronze', target: 1200, label: '1,200 m without crash or stumble' },
      { tier: 'silver', target: 3000, label: '3,000 m without crash or stumble' },
      { tier: 'gold', target: 6000, label: '6,000 m without crash or stumble' },
    ],
  },
  {
    id: 'last_man_running',
    title: 'Last Man Running',
    category: 'survival',
    description: 'Prove your endurance by finishing multiple long runs.',
    unit: 'runs',
    stat: 'lastManProgress',
    mode: 'custom',
    tiers: [
      { tier: 'bronze', target: 15, label: '15 runs over 1 min', stat: 'runsOver1Min' },
      { tier: 'silver', target: 30, label: '30 runs over 2 min', stat: 'runsOver2Min' },
      { tier: 'gold', target: 75, label: '75 runs over 2 min', stat: 'runsOver2Min' },
    ],
  },
  // C. Collection
  {
    id: 'coin_collector',
    title: 'Coin Collector',
    category: 'collection',
    description: 'Scoop up coins scattered along every lane of Lahore.',
    unit: 'coins',
    stat: 'totalCoinsCollected',
    mode: 'lifetime',
    tiers: [
      { tier: 'bronze', target: 4000, label: '4,000 coins total' },
      { tier: 'silver', target: 25000, label: '25,000 coins total' },
      { tier: 'gold', target: 100000, label: '100,000 coins total' },
    ],
  },
  {
    id: 'treasure_hunter',
    title: 'Treasure Hunter',
    category: 'collection',
    description: 'Claim Truck-Art Mystery Boxes, Word Hunt letters, and Bazaar Stall Snatches.',
    unit: 'specials',
    stat: 'totalSpecialCollectibles',
    mode: 'lifetime',
    tiers: [
      { tier: 'bronze', target: 40, label: '40 special collectibles' },
      { tier: 'silver', target: 200, label: '200 special collectibles' },
      { tier: 'gold', target: 800, label: '800 special collectibles' },
    ],
  },
  {
    id: 'gold_rush',
    title: 'Gold Rush',
    category: 'collection',
    description: 'Bank a massive haul of coins inside a single run.',
    unit: 'coins',
    stat: 'bestCoinsInRun',
    mode: 'best_run',
    tiers: [
      { tier: 'bronze', target: 300, label: '300 coins in one run' },
      { tier: 'silver', target: 700, label: '700 coins in one run' },
      { tier: 'gold', target: 1400, label: '1,400 coins in one run' },
    ],
  },
  // D. Skill
  {
    id: 'speed_demon',
    title: 'Speed Demon',
    category: 'skill',
    description: 'Hit real street-sprint velocity milestones measured by the game engine.',
    unit: 'm/s',
    stat: 'topSpeedReached',
    mode: 'best_run',
    tiers: [
      { tier: 'bronze', target: SPEED_MILESTONES.bronze, label: `Reach ${SPEED_MILESTONES.bronze} m/s` },
      { tier: 'silver', target: SPEED_MILESTONES.silver, label: `Reach ${SPEED_MILESTONES.silver} m/s` },
      { tier: 'gold', target: SPEED_MILESTONES.gold, label: `Reach ${SPEED_MILESTONES.gold} m/s` },
    ],
  },
  {
    id: 'quick_reflexes',
    title: 'Quick Reflexes',
    category: 'skill',
    description: `Dodge dense obstacle clusters inside a ${QUICK_REFLEXES_WINDOW_SEC}-second burst window.`,
    unit: 'dodges',
    stat: 'bestWindowDodges',
    mode: 'best_run',
    tiers: [
      { tier: 'bronze', target: 10, label: `Dodge 10 in ${QUICK_REFLEXES_WINDOW_SEC}s` },
      { tier: 'silver', target: 20, label: `Dodge 20 in ${QUICK_REFLEXES_WINDOW_SEC}s` },
      { tier: 'gold', target: 30, label: `Dodge 30 in ${QUICK_REFLEXES_WINDOW_SEC}s` },
    ],
  },
  {
    id: 'power_player',
    title: 'Power Player',
    category: 'skill',
    description: 'Activate magnets, shields, boots, flying carpets, and boosts across your runs.',
    unit: 'uses',
    stat: 'totalPowerUpsUsed',
    mode: 'lifetime',
    tiers: [
      { tier: 'bronze', target: 60, label: 'Use 60 power-ups' },
      { tier: 'silver', target: 300, label: 'Use 300 power-ups' },
      { tier: 'gold', target: 1200, label: 'Use 1,200 power-ups' },
    ],
  },
  {
    id: 'comeback_king',
    title: 'Comeback King',
    category: 'skill',
    description: 'Smash your previous personal best distance in one triumphant run.',
    unit: '%',
    stat: 'bestComebackPct',
    mode: 'custom',
    tiers: [
      { tier: 'bronze', target: 5, label: 'Beat previous best by +5%' },
      { tier: 'silver', target: 25, label: 'Beat previous best by +25%' },
      { tier: 'gold', target: 60, label: 'Beat previous best by +60%' },
    ],
  },
  // E. One for every trick of the street
  badge('long_hauler', 'Long Hauler', 'distance', 'map', 'successfulRuns', 'runs', [50, 300, 1200], 'Finish {v} runs of 400 m or more', 'Go out, go far, and do it again tomorrow.'),
  badge('record_breaker', 'Record Breaker', 'distance', 'trophy', 'timesBeatRecord', 'records', [5, 15, 35], 'Beat your own record {v} times', 'The only runner worth beating is you.'),
  badge('second_wind', 'No Second Chances', 'distance', 'star', 'noReviveQualifyingRuns', 'runs', [40, 250, 1000], '{v} runs over 500 m without a revive', 'Long runs on one heart.'),
  badge('barricade_breaker', 'Barricade Breaker', 'survival', 'shield', 'total_blocks', 'blocks', [60, 500, 2500], 'Get past {v} road blocks', 'No road in Lahore stays closed to you.'),
  badge('jail_break', 'Jail Break', 'survival', 'rush', 'best_blocks', 'blocks', [8, 18, 35], 'Get past {v} road blocks in one run', 'The whole police force in a single night.'),
  badge('steady_legs', 'Steady Legs', 'survival', 'coin-face', 'bestConsecutiveDodges', 'dodges', [80, 180, 350], 'Dodge {v} in a row without a stumble', 'Not one wrong step.'),
  badge('close_call', 'Close Call', 'survival', 'bolt', 'total_nearMisses', 'near misses', [500, 4000, 20000], '{v} near misses in total', 'A coat of paint between you and the bumper.'),
  badge('traffic_tease', 'Traffic Tease', 'survival', 'rickshaw', 'best_nearMisses', 'near misses', [40, 90, 180], '{v} near misses in one run', 'Every horn on Mall Road is for you.'),
  badge('box_opener', 'Truck-Art Fan', 'collection', 'boxtruck', 'total_mysteryBoxes', 'boxes', [40, 300, 1500], 'Open {v} truck-art boxes', 'What is inside this one?'),
  badge('box_feast', 'Box Feast', 'collection', 'boxroyal-open', 'best_mysteryBoxes', 'boxes', [4, 9, 16], 'Open {v} boxes in one run', 'Loaded like an Eid truck.'),
  badge('snack_thief', 'Snack Thief', 'collection', 'magnet', 'total_snatches', 'snacks', [50, 400, 2000], 'Snatch {v} snacks from stalls', 'The samosa man knows your face.'),
  badge('street_feast', 'Street Feast', 'collection', 'coin', 'best_snatches', 'snacks', [6, 14, 28], 'Snatch {v} snacks in one run', 'Dinner, without stopping.'),
  badge('letter_hunter', 'Letter Hunter', 'collection', 'scroll', 'total_letters', 'letters', [80, 600, 3000], 'Find {v} word letters', 'A, B, C, run.'),
  badge('wordsmith', 'Wordsmith', 'collection', 'scroll', 'total_words', 'words', [10, 80, 400], 'Spell {v} words', 'You could write a book about this city.'),
  badge('word_storm', 'Word Storm', 'collection', 'double', 'best_words', 'words', [2, 4, 7], 'Spell {v} words in one run', 'Reading at full speed.'),
  badge('high_jumper', 'High Jumper', 'skill', 'sneakers', 'total_jumps', 'jumps', [500, 4000, 20000], 'Jump over {v} obstacles', 'The ground is only a suggestion.'),
  badge('spring_heels', 'Spring Heels', 'skill', 'jetpack', 'best_jumps', 'jumps', [40, 100, 200], 'Jump over {v} obstacles in one run', 'Up, and up, and up again.'),
  badge('low_rider', 'Low Rider', 'skill', 'cycle', 'total_rolls', 'rolls', [400, 3000, 15000], 'Roll under {v} barriers', 'Your clothes will never be clean again.'),
  badge('floor_sweeper', 'Floor Sweeper', 'skill', 'skip', 'best_rolls', 'rolls', [30, 80, 160], 'Roll under {v} barriers in one run', 'The cleanest road in the city.'),
  badge('cap_thief', 'Cap Thief', 'skill', 'cap', 'total_caps', 'caps', [15, 100, 500], 'Steal {v} police caps', 'Leapfrog the officer and keep the hat.'),
  badge('leg_slider', 'Through the Legs', 'skill', 'cap', 'total_legs', 'slides', [15, 100, 500], 'Slide through the legs of {v} officers', 'The shortest way is under.'),
  badge('matador', 'Matador', 'skill', 'boost', 'total_misses', 'dives', [10, 70, 300], 'Make {v} officers dive and miss', 'Olé!'),
  badge('kite_master', 'Kite Master', 'skill', 'patang', 'total_traps', 'officers', [15, 120, 600], 'Send {v} officers up with a Kite Trap', 'Basant comes early for the police.'),
  badge('bulldozer', 'Bulldozer', 'skill', 'hyper', 'total_smashes', 'officers', [10, 80, 400], 'Bowl over {v} officers', 'Dash first, say sorry later.'),
  badge('mission_master', 'Mission Master', 'skill', 'star', 'totalMissions', 'missions', [20, 80, 200], 'Finish {v} missions', 'Two hundred jobs, one runner.'),
];

export const ACHIEVEMENT_CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'beginner', label: 'Beginner' },
  { id: 'distance', label: 'Distance' },
  { id: 'skill', label: 'Skill' },
  { id: 'collection', label: 'Collection' },
  { id: 'consistency', label: 'Consistency' },
  { id: 'lahore', label: 'Lahore' },
  { id: 'special', label: 'Special' },
];

// 26 core achievements + 7 Lahore-themed achievements = 33 total
export const ACHIEVEMENTS = [
  // Beginner (5)
  { id: 'first_run', category: 'beginner', title: 'First Run', description: 'Complete your first run through Lahore.', target: 1, unit: 'run', xpReward: 50, metric: 'totalRuns' },
  { id: 'first_500', category: 'beginner', title: 'First 500', description: 'Reach 500 metres in a single run.', target: 500, unit: 'm', xpReward: 50, metric: 'bestDistance' },
  { id: 'coin_beginner', category: 'beginner', title: 'Coin Beginner', description: 'Collect your first 150 coins.', target: 150, unit: 'coins', xpReward: 40, metric: 'totalCoinsCollected' },
  { id: 'powered_up', category: 'beginner', title: 'Powered Up', description: 'Use your very first power-up.', target: 1, unit: 'use', xpReward: 40, metric: 'totalPowerUpsUsed' },
  { id: 'getting_started', category: 'beginner', title: 'Getting Started', description: 'Complete ten runs.', target: 10, unit: 'runs', xpReward: 75, metric: 'totalRuns' },

  // Distance (5)
  { id: 'the_long_road', category: 'distance', title: 'The Long Road', description: 'Reach 2,000 metres in one run.', target: 2000, unit: 'm', xpReward: 100, metric: 'bestDistance' },
  { id: 'going_further', category: 'distance', title: 'Going Further', description: 'Reach 5,000 metres in one run.', target: 5000, unit: 'm', xpReward: 150, metric: 'bestDistance' },
  { id: 'beyond_limits', category: 'distance', title: 'Beyond Limits', description: 'Reach 10,000 metres in one run.', target: 10000, unit: 'm', xpReward: 250, metric: 'bestDistance' },
  { id: 'distance_addict', category: 'distance', title: 'Distance Addict', description: 'Travel 60,000 metres in total.', target: 60000, unit: 'm', xpReward: 150, metric: 'totalDistance' },
  { id: 'city_marathon', category: 'distance', title: 'City Marathon', description: 'Travel 250,000 metres in total.', target: 250000, unit: 'm', xpReward: 300, metric: 'totalDistance' },

  // Skill (5)
  { id: 'narrow_escape', category: 'skill', title: 'Narrow Escape', description: 'Dodge 30 consecutive obstacles without a stumble.', target: 30, unit: 'dodges', xpReward: 75, metric: 'bestConsecutiveDodges' },
  { id: 'obstacle_master', category: 'skill', title: 'Obstacle Master', description: 'Dodge 750 obstacles in total.', target: 750, unit: 'dodges', xpReward: 100, metric: 'totalObstaclesDodged' },
  { id: 'lightning_reflexes', category: 'skill', title: 'Lightning Reflexes', description: 'Dodge 75 obstacles in a single run.', target: 75, unit: 'dodges', xpReward: 100, metric: 'bestDodgesInRun' },
  { id: 'no_looking_back', category: 'skill', title: 'No Looking Back', description: `Complete a ${NO_LOOKING_BACK_MIN_M}m+ run without using a revive.`, target: 1, unit: 'run', xpReward: 100, metric: 'noReviveQualifyingRuns' },
  { id: 'power_user', category: 'skill', title: 'Power User', description: 'Activate 8 power-ups in a single run.', target: 8, unit: 'uses', xpReward: 120, metric: 'bestPowerUpsInRun' },

  // Collection (3)
  { id: 'coin_hunter', category: 'collection', title: 'Coin Hunter', description: 'Collect 3,000 coins in total.', target: 3000, unit: 'coins', xpReward: 120, metric: 'totalCoinsCollected' },
  { id: 'coin_millionaire', category: 'collection', title: 'Coin Millionaire', description: 'Collect 25,000 coins in total.', target: 25000, unit: 'coins', xpReward: 300, metric: 'totalCoinsCollected' },
  { id: 'treasure_seeker', category: 'collection', title: 'Treasure Seeker', description: 'Collect every special type (Mystery Box, Word Letter, Stall Snatch).', target: SPECIAL_COLLECTIBLE_TYPES.length, unit: 'types', xpReward: 150, metric: 'specialTypesCount' },

  // Consistency (4)
  { id: 'dedicated_runner', category: 'consistency', title: 'Dedicated Runner', description: 'Play on 5 different calendar days.', target: 5, unit: 'days', xpReward: 100, metric: 'daysPlayedCount' },
  { id: 'weekly_warrior', category: 'consistency', title: 'Weekly Warrior', description: 'Complete 40 runs.', target: 40, unit: 'runs', xpReward: 150, metric: 'totalRuns' },
  { id: 'the_grinder', category: 'consistency', title: 'The Grinder', description: 'Complete 250 runs.', target: 250, unit: 'runs', xpReward: 300, metric: 'totalRuns' },
  { id: 'loyal_runner', category: 'consistency', title: 'Loyal Runner', description: 'Play on 14 different calendar days.', target: 14, unit: 'days', xpReward: 200, metric: 'daysPlayedCount' },

  // Lahore-Themed (7 — tied to real existing BEATS & LAHORE_NODES triggers)
  {
    id: 'lahore_explorer',
    category: 'lahore',
    title: 'Lahore Explorer',
    description: 'Reach the Walled City / Old Lahore section (Anarkali beat or Bhati/Delhi Gate).',
    target: 1,
    unit: 'visit',
    xpReward: 100,
    metric: 'visitedWalledCity',
    lahoreKey: 'walled_city',
  },
  {
    id: 'minar_master',
    category: 'lahore',
    title: 'Minar Master',
    description: 'Reach the Minar-e-Pakistan section (start a run from Minar-e-Pakistan on the City Map).',
    target: 1,
    unit: 'visit',
    xpReward: 120,
    metric: 'visitedMinar',
    lahoreKey: 'minar',
  },
  {
    id: 'badshahi_legend',
    category: 'lahore',
    title: 'Badshahi Legend',
    description: `Complete a ${BADSHAHI_LONG_RUN_MIN_M}m+ run starting at Badshahi Mosque or reaching Food Street Night.`,
    target: BADSHAHI_LONG_RUN_MIN_M,
    unit: 'm',
    xpReward: 150,
    metric: 'badshahiBestDistance',
    lahoreKey: 'badshahi',
  },
  {
    id: 'anarkali_hustler',
    category: 'lahore',
    title: 'Anarkali Hustler',
    description: `Collect ${ANARKALI_COIN_TARGET} coins in the Old Lahore & Anarkali section.`,
    target: ANARKALI_COIN_TARGET,
    unit: 'coins',
    xpReward: 120,
    metric: 'anarkaliCoins',
    lahoreKey: 'anarkali',
  },
  {
    id: 'food_street_runner',
    category: 'lahore',
    title: 'Food Street Runner',
    description: `Survive ${FOOD_STREET_SURVIVE_SEC} seconds in the Food Street section.`,
    target: FOOD_STREET_SURVIVE_SEC,
    unit: 's',
    xpReward: 150,
    metric: 'foodStreetBestSec',
    lahoreKey: 'food_street',
  },
  {
    id: 'lahore_da_sher',
    category: 'lahore',
    title: 'Lahore Da Sher',
    description: `Complete 25 successful runs (${LAHORE_SUCCESSFUL_RUN_MIN_M}m+ each).`,
    target: 25,
    unit: 'runs',
    xpReward: 200,
    metric: 'successfulRuns',
    lahoreKey: 'sher',
  },
  {
    id: 'city_conqueror',
    category: 'lahore',
    title: 'City Conqueror',
    description: 'Complete every other Lahore-themed challenge.',
    target: 6,
    unit: 'challenges',
    xpReward: 300,
    metric: 'lahoreChallengesCompleted',
    lahoreKey: 'conqueror',
  },

  // Special (4)
  { id: 'personal_best', category: 'special', title: 'Personal Best', description: 'Beat your previous highest distance record.', target: 1, unit: 'record', xpReward: 75, metric: 'timesBeatRecord' },
  { id: 'comeback', category: 'special', title: 'Comeback', description: 'Beat your distance record after at least 5 unsuccessful runs.', target: 1, unit: 'comeback', xpReward: 150, metric: 'comebackAchieved' },
  { id: 'golden_collection', category: 'special', title: 'Golden Collection', description: 'Unlock 10 Gold-tier medals.', target: 10, unit: 'gold', xpReward: 250, metric: 'goldMedalsCount' },
  { id: 'perfectionist', category: 'special', title: 'Perfectionist', description: 'Complete all other available achievements.', target: 32, unit: 'achievements', xpReward: 500, metric: 'otherAchievementsCount' },
];

// Daily challenge pool — deterministically rotates 3 per local calendar date
export const DAILY_CHALLENGE_POOL = {
  distance: [
    { id: 'daily_dist_1500', title: 'Evening Jog', description: 'Travel 2,500 metres today.', type: 'distance', target: 2500, xpReward: 100, unit: 'm' },
    { id: 'daily_dist_2000', title: 'Canal Cruise', description: 'Travel 3,500 metres today.', type: 'distance', target: 3500, xpReward: 100, unit: 'm' },
    { id: 'daily_dist_3000', title: 'Mall Road Marathon', description: 'Travel 5,000 metres today.', type: 'distance', target: 5000, xpReward: 150, unit: 'm' },
  ],
  coins: [
    { id: 'daily_coins_100', title: 'Pocket Change', description: 'Collect 250 coins today.', type: 'coins', target: 250, xpReward: 100, unit: 'coins' },
    { id: 'daily_coins_150', title: 'Bazaar Haul', description: 'Collect 400 coins today.', type: 'coins', target: 400, xpReward: 100, unit: 'coins' },
    { id: 'daily_coins_250', title: 'Golden Pockets', description: 'Collect 600 coins today.', type: 'coins', target: 600, xpReward: 150, unit: 'coins' },
  ],
  obstacles: [
    { id: 'daily_dodge_30', title: 'Quick Feet', description: 'Dodge 75 obstacles today.', type: 'obstacles', target: 75, xpReward: 100, unit: 'dodges' },
    { id: 'daily_dodge_40', title: 'Traffic Weaver', description: 'Dodge 110 obstacles today.', type: 'obstacles', target: 110, xpReward: 150, unit: 'dodges' },
    { id: 'daily_dodge_60', title: 'Untouchable Day', description: 'Dodge 150 obstacles today.', type: 'obstacles', target: 150, xpReward: 150, unit: 'dodges' },
  ],
};

// Tangible cosmetic rewards connected to runner cosmetics, trails, profile frames, and rank-up effects
export const REWARDS = [
  { id: 'outfit_default', type: 'outfit', rankId: 'rookie', title: 'Classic Lahore Runner', description: 'Default character appearance ready for the streets.' },
  { id: 'outfit_street_runner', type: 'outfit', rankId: 'street_runner', title: 'Street Runner Purse', description: '300 coins and a revive.' },
  { id: 'trail_hustler_gold', type: 'trail', rankId: 'hustler', title: 'Hustler Gold Trail', description: 'Leaves a shimmering gold dust trail as you sprint.', trailColor: 0xf5b935, trailAccent: 0xffe680 },
  { id: 'trail_warrior_sparks', type: 'trail', rankId: 'road_warrior', title: 'Road Warrior Sparks', description: 'Platinum velocity sparks burst behind your stride.', trailColor: 0xd8e4f2, trailAccent: 0x67e8f9 },
  { id: 'outfit_elite_runner', type: 'outfit', rankId: 'elite_runner', title: 'Elite Runner Purse', description: '1,500 coins and two revives.' },
  { id: 'outfit_lahore_legend', type: 'outfit', rankId: 'lahore_legend', title: 'Lahore Legend Purse', description: '2,500 coins and two revives.' },
  { id: 'trail_grandmaster', type: 'trail', rankId: 'grandmaster', title: 'Grandmaster Crimson Trail', description: 'Fiery crimson-and-gold embers follow every lane switch.', trailColor: 0xff3b5c, trailAccent: 0xffd166 },
  { id: 'frame_grandmaster', type: 'frame', rankId: 'grandmaster', title: 'Grandmaster Profile Frame', description: 'Crimson gunmetal heraldic frame around your rank emblem.' },
  { id: 'outfit_king_of_lahore', type: 'outfit', rankId: 'king_of_lahore', title: 'King of Lahore Purse', description: '10,000 coins and five revives.' },
  { id: 'trail_king_royal', type: 'trail', rankId: 'king_of_lahore', title: 'Royal Gold Trail', description: 'Opulent gold-and-ivory starlight trail reserved for the King.', trailColor: 0xffd147, trailAccent: 0xfff8dc },
  { id: 'frame_king_of_lahore', type: 'frame', rankId: 'king_of_lahore', title: 'King of Lahore Frame', description: 'Black-and-gold ornate frame with Badshahi crest aura.' },
  { id: 'rankfx_king_of_lahore', type: 'rankfx', rankId: 'king_of_lahore', title: 'Royal Rank-Up Burst', description: 'Expanded golden shimmer burst on your profile and progression screen.' },
];

export const TRAIL_OPTIONS = [
  { id: 'default', title: 'Default', description: 'Clean natural run trail', rankId: 'rookie', color: null },
  { id: 'trail_hustler_gold', title: 'Gold Dust', description: 'Hustler reward', rankId: 'hustler', color: '#f5b935' },
  { id: 'trail_warrior_sparks', title: 'Platinum Sparks', description: 'Road Warrior reward', rankId: 'road_warrior', color: '#9be7ff' },
  { id: 'trail_grandmaster', title: 'Crimson Embers', description: 'Grandmaster reward', rankId: 'grandmaster', color: '#ff4d63' },
  { id: 'trail_king_royal', title: 'Royal Gold', description: 'King of Lahore reward', rankId: 'king_of_lahore', color: '#ffd147' },
];

export const FRAME_OPTIONS = [
  { id: 'default', title: 'Standard', description: 'Default emblem rim', rankId: 'rookie' },
  { id: 'frame_grandmaster', title: 'Grandmaster', description: 'Crimson & gunmetal frame', rankId: 'grandmaster' },
  { id: 'frame_king_of_lahore', title: 'King of Lahore', description: 'Black & gold royal frame', rankId: 'king_of_lahore' },
];

export const RANKS_BY_ID = Object.fromEntries(RANKS.map((r) => [r.id, r]));
export const MEDALS_BY_ID = Object.fromEntries(MEDALS.map((m) => [m.id, m]));
export const ACHIEVEMENTS_BY_ID = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a]));
export const REWARDS_BY_ID = Object.fromEntries(REWARDS.map((r) => [r.id, r]));
