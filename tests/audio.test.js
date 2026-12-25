import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioManager, SFX_NAMES, bumpSound } from '../src/audio/AudioManager.js';

test('a phone that refuses the sound once still gets it on the next tap', async (t) => {
  const param = () => ({ value: 0 });
  const node = () => ({ gain: param(), frequency: param(), threshold: param(), ratio: param(), connect: (to) => to });
  let refusals = 1;
  globalThis.AudioContext = class {
    state = 'suspended';
    async resume() { if (refusals-- > 0) throw new Error('NotAllowedError'); this.state = 'running'; }
    createDynamicsCompressor = node; createGain = node; createBiquadFilter = node;
  };
  t.after(() => delete globalThis.AudioContext);
  const audio = new AudioManager({});
  assert.equal(await audio.unlock(), false);
  assert.equal(await audio.unlock(), true);
});

test('every bump has a sound of its own', () => {
  const heard = [{ kind: 'low' }, { kind: 'over' }, { kind: 'blocker' }, { isFork: true }, undefined].map(bumpSound);
  assert.equal(new Set(heard).size, 5);
  for (const name of heard) assert.ok(SFX_NAMES.includes(name), name);
  assert.equal(bumpSound({ kind: 'tram' }), bumpSound({ kind: 'blocker' }));
});
