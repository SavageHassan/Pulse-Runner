import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Generator } from '../src/game/Generator.js';
import { findCarWall } from '../src/game/carWalls.js';
import { districtAt, pieceAt } from '../src/game/SetPieces.js';
import { isJunction } from '../src/game/turns.js';

test('cars never fill all three lanes, across segments too, and the street stays busy', () => {
  let cars = 0, falls = 0, streets = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const g = new Generator(seed * 7919);
    let prev = null;
    for (let i = 0; i < 80; i++) {
      const { rows, usedFallback } = g.next({ distance: i * 48, speed: 16 + i * 0.15 });
      assert.equal(findCarWall([...(prev || []), ...rows]), null, `seed ${seed} segment ${i}: ${rows}`);
      prev = rows;
      falls += usedFallback;
      if (isJunction(i * 48) || isJunction(i * 48 + 48) || pieceAt(i * 48)) continue;   // kept clear on purpose
      streets++;
      cars += rows.join('').replace(/[^T#]/g, '').length;
    }
  }
  assert.ok(cars / streets > 1.3, `only ${cars / streets} cars a segment`);
  assert.ok(falls / 4800 < 0.03, `${falls} empty segments`);
  assert.ok(findCarWall(['#..', '.#.', '..#']) && !findCarWall(['#.#', '...', '#..']));
});

test('districts change through a run, differ between runs, and start where the map says', () => {
  const tour = (seed) => Array.from({ length: 12 }, (_, i) => districtAt(i * 288 + 5, seed, 'surge'));
  const a = tour(5);
  assert.equal(a[0], 'surge');
  for (let i = 1; i < a.length; i++) assert.notEqual(a[i], a[i - 1]);
  assert.ok(new Set([1, 2, 3, 4, 5, 6].map((s) => tour(s).join())).size >= 5);
  assert.equal(new Set([1, 2, 3, 4, 5, 6, 7, 8].flatMap(tour)).size, 5);
});
