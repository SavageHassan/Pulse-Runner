import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATES, RISK_TEMPLATES, FALLBACK_TEMPLATE, allTemplates, cellRequirement } from '../src/game/segments.js';
import { validateTemplate, solveRows, hasSafeEntry, movementBudget, SPEED_PROBES, validateSeam } from '../src/game/validator.js';

test('every authored template is solvable across the whole speed range', () => {
  for (const tpl of allTemplates()) {
    const res = validateTemplate(tpl);
    assert.equal(res.ok, true, `${tpl.id} rejected: ${res.reason}`);
  }
});

test('template ids are unique', () => {
  const ids = allTemplates().map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('every template declares at least one beat and band', () => {
  for (const t of allTemplates()) {
    assert.ok(t.beats.length > 0, `${t.id} has no beats`);
    assert.ok(t.bands.length > 0, `${t.id} has no bands`);
    assert.equal(t.rows.length, 8, `${t.id} has ${t.rows.length} rows, expected 8`);
  }
});

test('a fully blocked row is rejected', () => {
  const res = solveRows(['...', '...', '###', '...'], 15);
  assert.equal(res.ok, false);
});

test('forced jump immediately followed by forced slide is rejected at high speed', () => {
  // At max speed the jump arc still covers the next row, so the player cannot
  // be on the ground to start a slide. The validator must catch this.
  const bad = { id: 'bad', beats: ['market'], bands: [4], rows: ['...', '...', '___', '===', '...', '...', '...', '...'] };
  const res = validateTemplate(bad);
  assert.equal(res.ok, false);
});

test('no action-free lane in the first two rows is rejected', () => {
  assert.equal(hasSafeEntry(['___', '...']), false);
  assert.equal(hasSafeEntry(['._.', '...']), true);
});

test('movement budget shrinks lane freedom and grows air coverage with speed', () => {
  const slow = movementBudget(13.5);
  const fast = movementBudget(31);
  assert.ok(fast.airRows > slow.airRows);
  assert.ok(fast.maxLaneDelta <= slow.maxLaneDelta);
});

test('seam between any two authored templates is solvable at every probe speed', () => {
  const list = allTemplates();
  for (const a of list) {
    for (const b of list) {
      for (const s of SPEED_PROBES) {
        const res = validateSeam(a.rows, b.rows, s);
        assert.equal(res.ok, true, `seam ${a.id} -> ${b.id} @${s}: ${res.reason}`);
      }
    }
  }
});

test('cell requirements map to the documented obstacle language', () => {
  assert.equal(cellRequirement('#'), 'blocked');
  assert.equal(cellRequirement('_'), 'air');
  assert.equal(cellRequirement('~'), 'air');
  assert.equal(cellRequirement('='), 'slide');
  assert.equal(cellRequirement('.'), 'free');
  assert.equal(cellRequirement('*'), 'free');
});

test('fallback template demands nothing of the player', () => {
  for (const row of FALLBACK_TEMPLATE.rows) {
    for (const ch of row) assert.equal(cellRequirement(ch), 'free');
  }
  assert.ok(TEMPLATES.length >= 20);
  assert.ok(RISK_TEMPLATES.length >= 4);
});
