import test from 'node:test';
import assert from 'node:assert/strict';

import {
  RANKS,
  MEDALS,
  ACHIEVEMENTS,
  SPEED_MILESTONES,
  QUICK_REFLEXES_WINDOW_SEC,
} from '../src/progression/ProgressionConfig.js';
import { COSMETICS, UNLOCK_HOW } from '../src/game/Cosmetics.js';
import { ProgressionManager } from '../src/progression/ProgressionManager.js';
import { getLocalDateKey, ProgressionStorage, sanitizeProgressionState } from '../src/progression/ProgressionStorage.js';
import { renderRankEmblemSvg, renderMedalSvg, renderAchievementEmblemSvg } from '../src/ui/ProgressionArt.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    _dump() { return Object.fromEntries(map.entries()); },
  };
}

test('All 8 ranks exist with their XP thresholds and descriptions', () => {
  assert.equal(RANKS.length, 8);
  assert.deepEqual(
    RANKS.map((r) => [r.title, r.minXp]),
    [
      ['Rookie', 0],
      ['Street Runner', 8000],
      ['Hustler', 26000],
      ['Road Warrior', 65000],
      ['Elite Runner', 140000],
      ['Lahore Legend', 270000],
      ['Grandmaster', 480000],
      ['King of Lahore', 800000],
    ]
  );
  for (const r of RANKS) {
    assert.ok(r.description.length > 10);
    assert.ok(r.rewardSummary.length > 5);
  }
});

test('All 40 medals exist with 3 distinct tiers (bronze, silver, gold)', () => {
  assert.equal(MEDALS.length, 40);
  for (const m of MEDALS) {
    assert.equal(m.tiers.length, 3, `${m.id} must have 3 tiers`);
    assert.deepEqual(m.tiers.map((t) => t.tier), ['bronze', 'silver', 'gold']);
    assert.ok(m.tiers[0].target < m.tiers[1].target && m.tiers[1].target < m.tiers[2].target, m.id);
    for (const t of m.tiers) if (t.target >= 1000) assert.ok(t.label.includes(t.target.toLocaleString('en-US')), t.label);
  }
});

test('every badge reads a number the game really keeps, and run counts fill it', () => {
  const pm = new ProgressionManager({ rawStorage: createMemoryStorage() });
  for (const m of MEDALS) for (const t of m.tiers) {
    const stat = t.stat || m.stat;
    assert.equal(typeof pm.state[stat], 'number', `${m.id} reads ${stat}`);
  }
  assert.equal(new Set(MEDALS.map((m) => m.id)).size, 40);
  for (const caps of [9, 6]) {
    pm.handleEvent('RUN_STARTED', {});
    pm.handleEvent('RUN_COMPLETED', { distance: 500, counts: { caps, blocks: 8 }, missions: 21 });
  }
  assert.deepEqual([pm.state.total_caps, pm.state.best_caps, pm.state.totalMissions], [15, 9, 21]);
  for (const id of ['cap_thief', 'jail_break', 'mission_master']) assert.equal(pm.medals.getHighestTier(pm.state, id), 'bronze', id);
  assert.equal(sanitizeProgressionState(JSON.parse(JSON.stringify(pm.state))).total_caps, 15);
});

test('All 33 achievements exist (26 core + 7 Lahore-themed)', () => {
  assert.equal(ACHIEVEMENTS.length, 33);
  const lahore = ACHIEVEMENTS.filter((a) => a.category === 'lahore');
  assert.equal(lahore.length, 7);
});

test('XP calculation, rank progress display, and duplicate prevention work', () => {
  const raw = createMemoryStorage();
  const pm = new ProgressionManager({ rawStorage: raw });

  pm.state.totalXP = 27000;
  const snap = pm.ranks.getProgressSnapshot(pm.state.totalXP);
  assert.equal(snap.current.title, 'Hustler');
  assert.equal(snap.next.title, 'Road Warrior');
  assert.equal(snap.remainingXP, 38000);

  // Duplicate award prevention
  const first = pm.xp.awardOnce(pm.state, 'medal:untouchable:bronze', 50);
  const second = pm.xp.awardOnce(pm.state, 'medal:untouchable:bronze', 50);
  assert.equal(first, 50);
  assert.equal(second, 0);
});

test('Multiple rank-ups in a single run are detected and unlock rewards', () => {
  const raw = createMemoryStorage();
  const pm = new ProgressionManager({ rawStorage: raw });

  pm.handleEvent('RUN_STARTED', { mapNode: 'badshahi', beatId: 'market' });
  pm.handleEvent('SPEED_UPDATED', { speed: SPEED_MILESTONES.gold });
  for (let i = 0; i < 40; i++) {
    pm.handleEvent('OBSTACLE_DODGED', { timeSec: i * 0.4 });
  }
  const res = pm.handleEvent('RUN_COMPLETED', {
    distance: 300000,
    coins: 550,
    dodges: 105,
    durationSec: 610,
    maxSpeed: SPEED_MILESTONES.gold,
    powerUps: 6,
    mapNode: 'badshahi',
    beatId: 'surge',
    specialMissionCompleted: true,
  });

  // Huge first run should jump multiple ranks past Rookie -> Street Runner -> Hustler+
  assert.ok(res.rankUps.length >= 2, `expected multi rank-up, got ${res.rankUps.length}`);
  assert.ok(res.newRewards.length >= 2);
  assert.ok(pm.state.unlockedRewards.includes('trail_hustler_gold'));
  assert.equal(pm.equipTrail('trail_hustler_gold'), true);
  assert.equal(pm.equipTrail('trail_king_royal'), false); // not unlocked yet
});

test('Speed Demon, Quick Reflexes window, and Comeback King work accurately', () => {
  const raw = createMemoryStorage();
  const pm = new ProgressionManager({ rawStorage: raw });

  // First run sets baseline bestDistance = 1000 (should NOT trigger Comeback King)
  pm.handleEvent('RUN_STARTED', { mapNode: 'junction', beatId: 'market' });
  pm.handleEvent('SPEED_UPDATED', { speed: SPEED_MILESTONES.bronze });
  for (let i = 0; i < 12; i++) {
    pm.handleEvent('OBSTACLE_DODGED', { timeSec: 5 + i * 1.0 });
  }
  pm.handleEvent('RUN_COMPLETED', { distance: 1000, coins: 20, durationSec: 70 });
  assert.equal(pm.medals.getHighestTier(pm.state, 'speed_demon'), 'bronze');
  assert.equal(pm.medals.getHighestTier(pm.state, 'quick_reflexes'), 'bronze');
  assert.equal(pm.medals.getHighestTier(pm.state, 'comeback_king'), 'locked');

  // Second run beats 1000m by +60% (1600m) -> unlocks Bronze, Silver, Gold Comeback King!
  pm.handleEvent('RUN_STARTED', { mapNode: 'junction', beatId: 'market' });
  pm.handleEvent('RUN_COMPLETED', { distance: 1600, coins: 10, durationSec: 80 });
  assert.equal(pm.medals.getHighestTier(pm.state, 'comeback_king'), 'gold');

  // Dodges spread far apart outside QUICK_REFLEXES_WINDOW_SEC do NOT advance window medal
  pm.handleEvent('RUN_STARTED', { mapNode: 'junction', beatId: 'market' });
  for (let i = 0; i < 25; i++) {
    pm.handleEvent('OBSTACLE_DODGED', { timeSec: i * (QUICK_REFLEXES_WINDOW_SEC + 5) });
  }
  pm.handleEvent('RUN_COMPLETED', { distance: 400, coins: 0, durationSec: 600 });
  assert.equal(pm.medals.getHighestTier(pm.state, 'quick_reflexes'), 'bronze');
});

test('A 5% better personal best unlocks Comeback King Bronze', () => {
  const raw = createMemoryStorage();
  const pm = new ProgressionManager({ rawStorage: raw });

  pm.handleEvent('RUN_STARTED');
  pm.handleEvent('RUN_COMPLETED', { distance: 1000, durationSec: 50 });
  pm.handleEvent('RUN_STARTED');
  pm.handleEvent('RUN_COMPLETED', { distance: 1050, durationSec: 50 });

  assert.equal(pm.medals.getHighestTier(pm.state, 'comeback_king'), 'bronze');
});

test('Daily challenges rotate by local date, persist across reload, and claim only once', () => {
  const raw = createMemoryStorage();
  const dateA = getLocalDateKey();   // claiming checks today's date, so a fixed one only passed that day
  const pm1 = new ProgressionManager({ rawStorage: raw });
  pm1.handleEvent('RUN_STARTED', { date: dateA });
  const views = pm1.challenges.getViews(pm1.state, dateA);
  assert.equal(views.length, 3);

  const distChallenge = views.find((v) => v.type === 'distance');
  pm1.handleEvent('DISTANCE_UPDATED', { distance: distChallenge.target, durationSec: 60 });
  pm1.handleEvent('RUN_COMPLETED', { distance: distChallenge.target, durationSec: 60 });

  // Simulate full restart / refresh
  const pm2 = new ProgressionManager({ rawStorage: raw });
  const claim1 = pm2.claimDailyChallenge(distChallenge.id);
  const claim2 = pm2.claimDailyChallenge(distChallenge.id);
  assert.ok(claim1 && claim1.xpAdded >= 100);
  assert.equal(claim2, null, 'daily challenge must not be claimable twice');
});

test('Malformed saved data recovers safely without crashing', () => {
  const storage = new ProgressionStorage({ storage: createMemoryStorage() });
  const raw = createMemoryStorage();
  raw.setItem('runback.progression.v1', '{not valid json!!!');
  const pm = new ProgressionManager({ rawStorage: raw });
  assert.equal(pm.state.currentRank, 'rookie');
  assert.equal(pm.state.totalXP, 0);

  const cleaned = sanitizeProgressionState({ totalXP: -50, currentRank: 'invalid_rank', medals: 'bad' });
  assert.equal(cleaned.totalXP, 0);
  assert.equal(cleaned.currentRank, 'rookie');
  assert.deepEqual(cleaned.medals, {});
  assert.ok(storage.save(cleaned));
});

test('Lahore-themed achievements use real node/beat triggers', () => {
  const raw = createMemoryStorage();
  const pm = new ProgressionManager({ rawStorage: raw });

  // Minar Master triggered by real mapNode='minar'
  pm.handleEvent('RUN_STARTED', { mapNode: 'minar', beatId: 'market' });
  pm.handleEvent('RUN_COMPLETED', { distance: 450, durationSec: 30, mapNode: 'minar', beatId: 'market' });
  assert.equal(pm.state.achievements.minar_master.completed, true);

  // Anarkali Hustler triggered by coins inside beatId='flooded'
  pm.handleEvent('RUN_STARTED', { mapNode: 'anarkali', beatId: 'flooded' });
  pm.handleEvent('COIN_COLLECTED', { count: 200 });
  pm.handleEvent('RUN_COMPLETED', { distance: 300, coins: 200, durationSec: 25, mapNode: 'anarkali', beatId: 'flooded' });
  assert.equal(pm.state.achievements.lahore_explorer.completed, true);
  assert.equal(pm.state.achievements.anarkali_hustler.completed, true);

  // Food Street Runner triggered by surviving 45s in beatId='surge'
  pm.handleEvent('RUN_STARTED', { mapNode: 'foodstreet', beatId: 'surge' });
  pm.handleEvent('DISTANCE_UPDATED', { distance: 600, durationSec: 50, dt: 50, beatId: 'surge' });
  pm.handleEvent('RUN_COMPLETED', { distance: 600, durationSec: 50, mapNode: 'foodstreet', beatId: 'surge' });
  assert.equal(pm.state.achievements.food_street_runner.completed, true);
  assert.equal(pm.state.achievements.badshahi_legend.completed, true);
});

test('All 8 rank SVGs and all medal SVGs (×4 tiers) render valid unique markup with zero text baked in', () => {
  for (const r of RANKS) {
    const svg = renderRankEmblemSvg(r.id, 72);
    assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'));
    assert.ok(!svg.includes('<text'), `rank ${r.id} SVG must not bake text`);
  }
  const seenIds = new Set();
  for (const m of MEDALS) {
    for (const tier of ['locked', 'bronze', 'silver', 'gold']) {
      const svg = renderMedalSvg(m.id, tier, 64);
      assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'));
      assert.ok(!svg.includes('<text'), `medal ${m.id}:${tier} SVG must not bake text`);
      const idMatch = svg.match(/id="(md_\d+)_rim"/);
      assert.ok(idMatch, `missing unique defs id for ${m.id}:${tier}`);
      assert.ok(!seenIds.has(idMatch[1]), `duplicate SVG id ${idMatch[1]}`);
      seenIds.add(idMatch[1]);
    }
  }
  for (const cat of ['beginner', 'distance', 'skill', 'collection', 'consistency', 'lahore', 'special']) {
    const svg = renderAchievementEmblemSvg(cat, true, 36);
    assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'));
  }
});

test('A badge pays once, lends its perk while worn, and both survive a reload', () => {
  const raw = createMemoryStorage();
  const pm = new ProgressionManager({ rawStorage: raw });
  assert.equal(pm.wearBadge('survivor'), false, 'a locked badge cannot be worn');
  pm.handleEvent('RUN_STARTED');
  pm.handleEvent('RUN_COMPLETED', { distance: 900, durationSec: 190 });

  assert.equal(pm.medals.claimable(pm.state, 'survivor'), 400, 'bronze and silver');
  assert.equal(pm.claimMedals('survivor'), 400);
  assert.equal(pm.claimMedals('survivor'), 0);
  assert.equal(pm.wearBadge('survivor'), true);

  const again = new ProgressionManager({ rawStorage: raw });
  assert.equal(again.getPerks().headStart, 6);
  assert.equal(again.getPerks().score, 0);
  assert.equal(again.claimMedals('survivor'), 0);
  again.wearBadge('survivor');
  assert.equal(again.getPerks().headStart, 0, 'tapping the worn badge takes it off');
});

test('Forged badge claims and worn badges are dropped on load', () => {
  const s = sanitizeProgressionState({ medalClaims: { 'survivor:gold': true, bad: true }, wornBadge: 'survivor' });
  assert.deepEqual(s.medalClaims, {});
  assert.equal(s.wornBadge, null);
});

test('Every rank purse is paid exactly once', () => {
  const pm = new ProgressionManager({ rawStorage: createMemoryStorage() });
  assert.deepEqual(pm.takeRankPurse(), { coins: 0, revives: 0 });
  pm.state.totalXP = 27000;   // two ranks at once
  assert.deepEqual(pm.takeRankPurse(), { coins: 800, revives: 1 });
  assert.deepEqual(pm.takeRankPurse(), { coins: 0, revives: 0 });
});

test('A revived run is counted once, and coins claimed in between stay claimed', () => {
  const pm = new ProgressionManager({ rawStorage: createMemoryStorage() });
  pm.handleEvent('RUN_STARTED');
  const point = pm.saveRunPoint();
  pm.handleEvent('RUN_COMPLETED', { distance: 1200, coins: 160, durationSec: 100 });
  const runs = pm.state.totalRuns, dist = pm.state.totalDistance;
  const paid = pm.claimMedals();
  assert.ok(paid > 0);
  pm.resumeRunPoint(point);
  pm.handleEvent('REVIVE_USED');
  pm.handleEvent('RUN_COMPLETED', { distance: 1300, coins: 170, durationSec: 110 });
  assert.equal(pm.state.totalRuns, runs);
  assert.equal(pm.state.totalDistance, dist + 100);
  assert.equal(pm.claimMedals('survivor'), 0, 'the same tier does not pay twice');
});

test('A single-run badge is announced the moment it is earned, once', () => {
  const toasts = [];
  const pm = new ProgressionManager({ rawStorage: createMemoryStorage(), onNotify: (t) => toasts.push(t) });
  pm.handleEvent('RUN_STARTED');
  for (const sec of [60, 91, 92]) pm.handleEvent('DISTANCE_UPDATED', { distance: sec * 5, durationSec: sec });
  assert.equal(toasts.filter((t) => t.kind === 'medal' && /Survivor/.test(t.message)).length, 1);
});

test('dearer ranks never take back one a player already held', () => {
  const s = sanitizeProgressionState({ version: 1, totalXP: 5200, currentRank: 'road_warrior' });
  assert.equal(new ProgressionManager({ rawStorage: createMemoryStorage() }).ranks.getRankForXP(s.totalXP).id, 'road_warrior');
  assert.equal(sanitizeProgressionState({ ...s, totalXP: 14100 }).totalXP, 14100);
});

test('every locked runner says how they are unlocked', () => {
  for (const c of COSMETICS) if (c.unlock) assert.ok(UNLOCK_HOW[c.unlock.stat] && /\d/.test(c.unlock.label), c.id);
});
