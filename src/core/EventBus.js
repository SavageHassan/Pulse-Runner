/** Tiny synchronous event bus. Keeps systems decoupled without a framework. */
export class EventBus {
  constructor() { this.map = new Map(); }
  on(type, fn) {
    if (!this.map.has(type)) this.map.set(type, new Set());
    this.map.get(type).add(fn);
    return () => this.off(type, fn);
  }
  off(type, fn) { this.map.get(type)?.delete(fn); }
  emit(type, payload) {
    const set = this.map.get(type);
    if (!set) return;
    // Copy so handlers may unsubscribe during dispatch.
    for (const fn of [...set]) {
      try { fn(payload); } catch (err) { console.warn(`[bus] handler for "${type}" threw`, err); }
    }
  }
  clear() { this.map.clear(); }
}
export const bus = new EventBus();
