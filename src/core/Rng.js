/** Deterministic, seedable PRNG (mulberry32) so a run seed reproduces a track. */
export class Rng {
  constructor(seed = 1) { this.seed = seed >>> 0; this.state = this.seed || 1; }
  next() {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) { return a + (b - a) * this.next(); }
  int(a, b) { return Math.floor(this.range(a, b + 1)); }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)] ; }
  chance(p) { return this.next() < p; }
  /** Weighted pick: items need a numeric `weight` (missing = 1). */
  weighted(arr) {
    let total = 0;
    for (const it of arr) total += it.weight ?? 1;
    let r = this.next() * total;
    for (const it of arr) { r -= it.weight ?? 1; if (r <= 0) return it; }
    return arr[arr.length - 1];
  }
  fork(salt = 0) { return new Rng((this.state ^ (salt * 0x9e3779b9)) >>> 0); }
}
export function randomSeed() {
  if (globalThis.crypto?.getRandomValues) {
    return globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
  }
  return (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0;
}
