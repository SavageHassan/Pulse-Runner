import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chaser } from '../src/game/Chaser.js';
import { PowerupState, POWERUPS, POWERUP_IDS } from '../src/game/Powerups.js';
import { Rng } from '../src/core/Rng.js';
import { CONFIG } from '../src/core/Config.js';

const bus = { emit() {} };

function simulate(seconds, { capsulesPerSecond = 0, stumbleAt = [], speed = 18, dt = 1 / 60 } = {}) {
  const c = new Chaser(bus);
  let distance = 0;
  let t = 0;
  let capsuleDebt = 0;
  const stumbles = new Set(stumbleAt);
  const hit = new Set();
  while (t < seconds && !c.caught) {
    t += dt;
    distance += speed * dt;
    capsuleDebt += capsulesPerSecond * dt;
    while (capsuleDebt >= 1) { capsuleDebt -= 1; c.push(CONFIG.chaser.capsulePush); }
    for (const s of stumbles) {
      if (!hit.has(s) && t >= s) { hit.add(s); c.penalise(CONFIG.chaser.stumblePenalty); }
    }
    c.update(dt, { distance, alive: true });
  }
  return { chaser: c, t, distance };
}

test('the Surge gives the player a grace period at the start of a run', () => {
  const c = new Chaser(bus);
  const start = c.gap;
  for (let i = 0; i < 60 * 3; i++) c.update(1 / 60, { distance: 0 });
  assert.equal(c.gap, start, 'it must not close during the grace window');
  for (let i = 0; i < 60 * 2; i++) c.update(1 / 60, { distance: 0 });
  assert.ok(c.gap < start, 'it must start closing once grace expires');
});

test('doing nothing is eventually fatal — the chase has real pressure', () => {
  const { chaser, t } = simulate(240, { capsulesPerSecond: 0 });
  assert.equal(chaser.caught, true, 'a passive player should be caught');
  assert.ok(t > 20, `caught far too early (${t.toFixed(1)}s)`);
});

test('collecting at a realistic rate holds the Surge off for a long run', () => {
  // ~2.2 capsules/sec is what the authored capsule lines actually supply.
  const { chaser, distance } = simulate(180, { capsulesPerSecond: 2.2 });
  assert.equal(chaser.caught, false, `caught at ${Math.round(distance)} m while collecting well`);
  assert.ok(chaser.closest > 2, 'should never have been nearly taken');
});

test('pressure grows with distance, so collecting alone cannot hold forever', () => {
  const c = new Chaser(bus);
  assert.ok(c.pressure(2000) > c.pressure(0));
  assert.ok(c.pressure(1e6) <= CONFIG.chaser.maxPressure);
});

test('a stumble costs ground but is survivable', () => {
  const clean = simulate(60, { capsulesPerSecond: 2.2 });
  const messy = simulate(60, { capsulesPerSecond: 2.2, stumbleAt: [10, 20, 30] });
  // Compare the closest approach, not the final gap: a good player recovers to
  // the cushion cap either way, so only the scare shows the cost.
  assert.ok(messy.chaser.closest < clean.chaser.closest, 'stumbles must cost cushion');
  assert.equal(messy.chaser.caught, false, 'three stumbles alone should not end a run');
});

test('cushion is capped so a perfect run cannot bank an unlosable lead', () => {
  const c = new Chaser(bus);
  for (let i = 0; i < 500; i++) c.push(CONFIG.chaser.capsulePush);
  assert.equal(c.gap, CONFIG.chaser.maxGap);
});

test('being caught is reported once and the gap never goes negative', () => {
  let caughtEvents = 0;
  const c = new Chaser({ emit: (e) => { if (e === 'surgeCaught') caughtEvents++; } });
  c.grace = 0;
  for (let i = 0; i < 60 * 300; i++) c.update(1 / 60, { distance: 3000 });
  assert.equal(c.caught, true);
  assert.equal(caughtEvents, 1);
  assert.ok(c.gap >= 0);
});

test('boost pushes the Surge back instead of merely slowing it', () => {
  const c = new Chaser(bus);
  c.grace = 0;
  c.gap = 10;
  for (let i = 0; i < 60; i++) c.update(1 / 60, { distance: 500, boosting: true });
  assert.ok(c.gap > 10, 'boost should gain ground');
});

test('threat and meter stay inside 0..1 at every gap', () => {
  const c = new Chaser(bus);
  for (const gap of [-5, 0, 1, 8, 16, 30, 44, 999]) {
    c.gap = gap;
    const s = c.state;
    assert.ok(s.threat >= 0 && s.threat <= 1, `threat ${s.threat} at gap ${gap}`);
    assert.ok(s.meter >= 0 && s.meter <= 1, `meter ${s.meter} at gap ${gap}`);
  }
});

test('power-ups grant, expire and never stack beyond their cap', () => {
  const p = new PowerupState(bus);
  p.grant('magnet');
  assert.equal(p.magnet, true);
  p.grant('magnet');
  assert.ok(p.timers.magnet <= CONFIG.powerups.magnetSeconds, 'refresh, not stack');
  p.update(CONFIG.powerups.magnetSeconds + 0.1);
  assert.equal(p.magnet, false);

  p.grant('double');
  assert.equal(p.scoreMultiplier, 2);
  p.update(CONFIG.powerups.doubleSeconds + 0.1);
  assert.equal(p.scoreMultiplier, 1);

  for (let i = 0; i < 5; i++) p.grant('shield');
  assert.equal(p.shield, 2, 'shields cap at two');
  assert.equal(p.absorb(), true);
  assert.equal(p.absorb(), true);
  assert.equal(p.absorb(), false, 'cannot absorb without a charge');
});

test('every power-up id has a definition, a glyph and a distinct colour', () => {
  const colors = new Set();
  for (const id of POWERUP_IDS) {
    const d = POWERUPS[id];
    assert.ok(d.name && d.glyph && d.blurb, `${id} incomplete`);
    colors.add(d.color);
  }
  assert.equal(colors.size, POWERUP_IDS.length, 'power-up colours must be distinguishable');
});

test('every level of a carried power-up lets you hold one more', () => {
  const p = new PowerupState(bus);
  p.setUpgrades({ shield: 3, patang: 3 });
  for (let i = 0; i < 9; i++) { p.grant('shield'); p.grant('patang'); }
  assert.deepEqual([p.shield, p.patang], [4, 3]);
});

test('reset clears everything so a restart cannot inherit a shield or a Dash', () => {
  const p = new PowerupState(bus);
  p.grant('shield'); p.grant('boost');
  p.reset();
  assert.equal(p.shield, 0);
  assert.equal(p.dash, 0);
  assert.equal(p.boost, false);
  assert.equal(p.collected, 0);
  assert.equal(p.dashesFired, 0);
});

test('the Dash banks on pickup instead of firing itself', () => {
  const p = new PowerupState(bus);
  p.grant('boost');
  assert.equal(p.dash, 1, 'picking it up should arm a charge');
  assert.equal(p.boost, false, 'it must not start running on its own');
  assert.equal(p.dashReady, true);
});

test('firing a Dash spends one charge and starts the effect', () => {
  const p = new PowerupState(bus);
  p.grant('boost');
  assert.equal(p.fireDash(), true);
  assert.equal(p.dash, 0);
  assert.equal(p.boost, true);
  assert.ok(p.timers.boost > 0);
  assert.equal(p.dashesFired, 1);
});

test('firing with nothing banked does nothing', () => {
  const p = new PowerupState(bus);
  assert.equal(p.fireDash(), false);
  assert.equal(p.boost, false);
  assert.equal(p.dashesFired, 0);
});

test('a second tap cannot burn the other charge during a Dash', () => {
  const p = new PowerupState(bus);
  p.grant('boost'); p.grant('boost');
  assert.equal(p.dash, 2);
  assert.equal(p.fireDash(), true);
  assert.equal(p.fireDash(), false, 'refused while one is already running');
  assert.equal(p.dash, 1, 'the second charge must survive');
  assert.equal(p.dashReady, false);
  // once it expires the banked charge is usable again
  p.update(CONFIG.powerups.boostSeconds + 0.1);
  assert.equal(p.boost, false);
  assert.equal(p.dashReady, true);
  assert.equal(p.fireDash(), true);
});

test('banked Dash charges are capped', () => {
  const p = new PowerupState(bus);
  for (let i = 0; i < 8; i++) p.grant('boost');
  assert.equal(p.dash, CONFIG.powerups.dashCharges);
});

test('a fired Dash emits an event the game can hang feedback on', () => {
  let fired = 0;
  const p = new PowerupState({ emit: (e) => { if (e === 'dashFired') fired++; } });
  p.grant('boost');
  p.fireDash();
  p.fireDash();
  assert.equal(fired, 1);
});

test('Auto-Rickshaw and Lahore Cycle act as Hoverboard crash-savers', () => {
  const events = [];
  const p = new PowerupState({ emit: (e, d) => events.push([e, d]) });
  assert.ok(POWERUP_IDS.includes('cycle'), 'cycle must be registered in POWERUP_IDS');

  p.grant('rickshaw');
  assert.equal(p.rickshaw, true);
  assert.equal(p.crashSaveVehicle(), 'rickshaw', 'rickshaw saves once on impact');
  assert.equal(p.rickshaw, false, 'rickshaw shatters after saving');
  assert.equal(p.crashSaveVehicle(), null, 'second hit is not saved without another vehicle');

  p.grant('cycle');
  assert.equal(p.cycle, true);
  assert.equal(p.crashSaveVehicle(), 'cycle', 'cycle saves once on impact');
  assert.equal(p.cycle, false, 'cycle bails out after saving');

  const saves = events.filter(([e]) => e === 'vehicleCrashSave');
  assert.equal(saves.length, 2);
});


test('a road box never offers a power-up that would add nothing', () => {
  const p = new PowerupState();
  assert.ok(p.adds('patang') && p.adds('magnet'));
  p.grant('patang'); p.grant('magnet');
  assert.ok(!p.adds('patang') && !p.adds('magnet') && p.adds('double'));
});

test('the carpet flies without a magnet, and one already running waits for the landing', () => {
  const p = new PowerupState();
  p.grant('magnet');
  p.grant('jetpack');
  p.update(1);
  assert.ok(!p.magnet && !p.active.some((a) => a.id === 'magnet'));
  assert.equal(p.timers.magnet, CONFIG.powerups.magnetSeconds);
  p.timers.jetpack = 0;
  assert.ok(p.magnet);
});
