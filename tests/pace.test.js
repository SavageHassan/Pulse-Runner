import test from 'node:test';
import assert from 'node:assert/strict';
import { onBeat } from '../src/world/CharacterRig.js';

test('footsteps settle onto the beat and stay there as the song speeds up', () => {
  const length = 0.583, action = { time: 0.2, getClip: () => ({ duration: length }) }, beat = { at: 0.13, perSecond: 2.06 };
  let off;
  for (let i = 0; i < 600; i++) {
    const dt = 1 / 60;
    beat.perSecond = Math.min(2.4, beat.perSecond + dt * 0.04);
    beat.at += dt * beat.perSecond;
    off = beat.at * 4 - 2 * (action.time / length - 0.39);
    action.time = (action.time + dt * onBeat(action, 2.32, beat)) % length;
  }
  assert.ok(Math.abs(off - Math.round(off)) < 0.05);
});
