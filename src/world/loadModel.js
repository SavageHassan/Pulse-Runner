import { DefaultLoadingManager } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { log } from '../core/Log.js';

const STALLED = 20000;   // ms without a single new byte
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The file's bytes, however long a slow phone needs: only silence counts as failure, and then it asks again.
 * Null only when there is no such file, because a null here is a stand-in made of blocks on screen.
 */
export async function fetchModel(url, { tries = Infinity, wait = 1000 } = {}) {
  for (let n = 1; ; n++) {
    const stop = new AbortController();
    let timer;
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(), STALLED); };
    try {
      alive();
      const res = await fetch(url, { signal: stop.signal });
      // A dev server answers a missing path with its index page
      if (res.status === 404 || (res.ok && (res.headers.get('content-type') || '').includes('text/html'))) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (!res.body) return await res.arrayBuffer();
      const parts = [];
      for (const reader = res.body.getReader(); ;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        alive();
      }
      return await new Blob(parts).arrayBuffer();
    } catch (err) {
      log.warn('model download interrupted', url, err?.message || err);
      if (n >= tries || globalThis.location?.protocol === 'file:') return null;
    } finally { clearTimeout(timer); }
    await pause(Math.min(8000, wait * n));
  }
}

let draco = null;
export async function parseModel(buffer) {
  for (let n = 1; n <= 4; n++) {
    if (!draco) { draco = new DRACOLoader(); draco.setDecoderPath('./draco/'); }
    const loader = new GLTFLoader().setDRACOLoader(draco);
    let timer;
    try {
      return await Promise.race([
        loader.parseAsync(buffer, ''),
        new Promise((_, no) => { timer = setTimeout(() => no(new Error('too slow')), 30000 * n); })
      ]);
    } catch (err) {
      log.warn('model could not be opened', err?.message || err);
      draco = null;   // its decoder is a download too, and a failed one is remembered
    } finally { clearTimeout(timer); }
    await pause(500 * n);
  }
  return null;
}

/** A glTF that arrives, or null if it does not exist. */
export async function loadModel(url, opts) {
  DefaultLoadingManager.itemStart(url);   // the loading bar counts these
  try {
    const buffer = await fetchModel(url, opts);
    return buffer && await parseModel(buffer);
  } finally { DefaultLoadingManager.itemEnd(url); }
}
