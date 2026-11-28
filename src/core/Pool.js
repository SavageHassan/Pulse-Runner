/**
 * Generic object pool. Every recurring mesh (obstacles, props, pickups, FX)
 * comes from here so a long run performs no steady-state allocation.
 */
export class Pool {
  constructor(factory, reset, { label = 'pool', warnAt = 400 } = {}) {
    this.factory = factory; this.reset = reset;
    this.free = []; this.live = new Set();
    this.label = label; this.warnAt = warnAt; this.created = 0; this.warned = false;
  }
  acquire(...args) {
    let obj = this.free.pop();
    if (!obj) {
      obj = this.factory(...args);
      this.created++;
      if (this.created > this.warnAt && !this.warned) {
        this.warned = true;
        console.warn(`[${this.label}] pool grew past ${this.warnAt} objects — check release paths`);
      }
    }
    this.live.add(obj);
    if (this.reset) this.reset(obj, ...args);
    return obj;
  }
  release(obj) {
    if (!this.live.delete(obj)) return false; // double-release is a no-op, not a crash
    this.free.push(obj);
    return true;
  }
  releaseAll() { for (const o of [...this.live]) this.release(o); }
  get stats() { return { created: this.created, live: this.live.size, free: this.free.length }; }
}
