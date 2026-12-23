// Composes and produces the game's music, then encodes it with macOS afconvert.
// Run: node tools/make-music.mjs   → public/audio/{run,chase,menu}.m4a
// Every sound is generated here, so the music is ours outright.
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SR = 44100, PAD = 0.25;      // seconds of overlap either side of the loop, see AudioManager
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 1073741823.5) - 1;
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
const line = (s) => s.trim().split(/\s+/).map((n) => (n === '.' ? 0 : +n));

// ---------------------------------------------------------------- the song
// A minor / C major: Am F C G, the hook on plucked strings, the answer on bansuri
const CHORDS = [[57, 60, 64, 69], [53, 60, 65, 69], [55, 60, 64, 72], [55, 59, 62, 71]];
const ROOTS = [33, 29, 36, 31];
const HOOK = line(`
  76 . . 74 . . 72 .  74 . 76 . 72 . 69 .
  72 . . 72 . . 69 .  72 . 74 . 72 . . .
  76 . . 74 . . 76 .  79 . 76 . 74 . 72 .
  74 . . 74 . . 71 .  74 . 76 . 74 . . .
  76 . . 74 . . 72 .  74 . 76 . 72 . 69 .
  72 . . 72 . . 69 .  72 . 74 . 77 . 76 .
  76 . . 74 . . 76 .  79 . 81 . 79 . 76 .
  74 . 76 . 79 . 81 .  79 . . . 76 . 74 .`);
const SONG = line(`
  81 . . . . . 79 .  76 . . . 79 . . .
  81 . . . . . 84 .  81 . . . 79 . 77 .
  79 . . . . . 76 .  79 . . . 76 . 74 .
  74 . . . . . 76 .  74 . 72 . 71 . . .
  81 . . . . . 79 .  76 . . . 79 . 81 .
  84 . . . . . 86 .  84 . 81 . 79 . 77 .
  79 . . . 84 . 83 .  84 . . . 79 . 76 .
  79 . . . 83 . . .  86 . . . . . . .`);
const BASS = line('1 . . 1 . . 1 .  . 1 . . 1 . 2 .');
const LOW = line('9 . . 5 . . 8 .  . . 7 . 9 . . .').map((v) => v / 10);        // dhol, bass head
const HIGH = line('. . 6 3 8 . 4 6  . 6 4 . 8 . 6 4').map((v) => v / 10);       // dhol, stick head
const RATTLE = line('9 3 6 8 4 9 5 7  9 4 8 5 9 7 9 9').map((v) => v / 10);

// ---------------------------------------------------------------- sound
class Bus {
  constructor(n) { this.n = n; this.L = new Float32Array(n); this.R = new Float32Array(n); }
  /** Tails past the end come back in at the start, so the loop has no seam. */
  add(i, l, r) { i = ((i % this.n) + this.n) % this.n; this.L[i] += l; this.R[i] += r; }
}
/** State-variable filter: call with a sample, read .lo .bp .hi */
class Svf {
  constructor(f, q = 0.7) { this.a = this.b = 0; this.set(f, q); }
  set(f, q = this.q) { this.q = q; this.g = Math.tan(Math.PI * Math.min(f, SR * 0.45) / SR); this.k = 1 / q; this.d = 1 / (1 + this.g * (this.g + this.k)); }
  run(x) {
    this.hi = (x - this.b * 1 - this.a * (this.g + this.k)) * this.d;
    this.bp = this.g * this.hi + this.a; this.a = this.g * this.hi + this.bp;
    this.lo = this.g * this.bp + this.b; this.b = this.g * this.bp + this.lo;
    return this.lo;
  }
}
const pan = (p) => [Math.cos((p + 1) * Math.PI / 4), Math.sin((p + 1) * Math.PI / 4)];
const saw = (ph, dt) => {   // band-limited enough not to whistle
  let v = 2 * ph - 1;
  if (ph < dt) { const t = ph / dt; v -= t + t - t * t - 1; } else if (ph > 1 - dt) { const t = (ph - 1) / dt; v -= t * t + t + t + 1; }
  return v;
};

function kick(b, t, g = 1) {
  let ph = 0; const n = SR * 0.34 | 0, s = t * SR | 0;
  for (let i = 0; i < n; i++) {
    const x = i / SR; ph += (47 + 170 * Math.exp(-x * 42) + 900 * Math.exp(-x * 420)) / SR;
    const v = Math.tanh(Math.sin(2 * Math.PI * ph) * 2.1 * Math.exp(-x * 9.5)) * Math.min(1, (n - i) / 400) * g * 0.82;
    b.add(s + i, v, v);
  }
}
function clap(b, t, g = 1) {
  const f = new Svf(1500, 1.1), h = new Svf(700, 0.7), n = SR * 0.24 | 0, s = t * SR | 0; let ph = 0;
  for (let i = 0; i < n; i++) {
    const x = i / SR, burst = [0, 0.010, 0.021].reduce((a, o) => a + (x >= o ? Math.exp(-(x - o) * (o > 0.02 ? 22 : 190)) : 0), 0);
    f.run(rnd()); h.run(f.bp); ph += (195 + 60 * Math.exp(-x * 60)) / SR;
    const body = Math.sin(2 * Math.PI * ph) * Math.exp(-x * 30) * 0.45, w = rnd() * 0.1 * burst;
    const v = (h.hi * burst * 1.5 + body) * g * 0.5; b.add(s + i, v + w * g, v - w * g);
  }
}
function hat(b, t, g, open) {
  const f = new Svf(8200, 0.8), d = open ? 13 : 62, n = SR * (open ? 0.26 : 0.07) | 0, s = t * SR | 0, [l, r] = pan(0.28);
  for (let i = 0; i < n; i++) {
    const x = i / SR; let m = rnd() * 0.8;
    for (const q of [3171, 4187, 5479, 6823]) m += (Math.sin(2 * Math.PI * q * x) > 0 ? 0.16 : -0.16);
    f.run(m); const v = f.hi * Math.exp(-x * d) * g * 0.42; b.add(s + i, v * l, v * r);
  }
}
/** Bells and shaker around the ankle. */
function shake(b, t, g) {
  const f = new Svf(6400, 2.2), n = SR * 0.09 | 0, s = t * SR | 0, [l, r] = pan(-0.45);
  for (let i = 0; i < n; i++) { const x = i / SR; f.run(rnd()); const v = f.bp * Math.sin(Math.PI * Math.min(1, x / 0.09)) ** 2 * g * 0.6; b.add(s + i, v * l, v * r); }
}
function dholLow(b, t, g) {
  let ph = 0, p2 = 0; const n = SR * 0.36 | 0, s = t * SR | 0, f = new Svf(420, 0.8), [l, r] = pan(-0.14);
  for (let i = 0; i < n; i++) {
    const x = i / SR, w = 78 + 34 * Math.exp(-((x - 0.07) ** 2) / 0.0016) + 80 * Math.exp(-x * 90);   // the palm pushes the pitch up
    ph += w / SR; p2 += w * 1.59 / SR; f.run(rnd());
    const v = Math.tanh((Math.sin(2 * Math.PI * ph) * Math.exp(-x * 11) + 0.35 * Math.sin(2 * Math.PI * p2) * Math.exp(-x * 19) + f.lo * Math.exp(-x * 80)) * 1.5) * g * 0.42;
    b.add(s + i, v * l, v * r);
  }
}
function dholHigh(b, t, g) {
  const modes = [[338, 1, 34], [521, 0.7, 42], [702, 0.5, 52], [935, 0.35, 66]], f = new Svf(3200, 1.2), n = SR * 0.15 | 0, s = t * SR | 0, [l, r] = pan(0.18);
  for (let i = 0; i < n; i++) {
    const x = i / SR; let v = 0;
    for (const [q, a, d] of modes) v += a * Math.sin(2 * Math.PI * q * x * (1 + 0.05 * Math.exp(-x * 80))) * Math.exp(-x * d);
    f.run(rnd()); v = (v * 0.5 + f.bp * Math.exp(-x * 130) * 1.6) * g * 0.36; b.add(s + i, v * l, v * r);
  }
}
/** Plucked string (Karplus-Strong) with a slight sitar buzz, doubled left and right. */
function pluck(b, t, m, dur, g, { buzz = 0.5, bright = 0.62 } = {}) {
  for (const [side, cents] of [[-0.42, -4], [0.42, 5]]) {
    const f = hz(m + cents / 100), len = SR / f, N = Math.floor(len - 0.5), frac = len - 0.5 - N, buf = new Float32Array(N + 1), s = (t + (side > 0 ? 0.007 : 0)) * SR | 0, [l, r] = pan(side);
    let lp = 0; for (let i = 0; i <= N; i++) { lp += bright * (rnd() - lp); buf[i] = lp; }
    const n = (dur + 0.35) * SR | 0, damp = 0.9965 - Math.max(0, m - 72) * 0.00012; let k = 0, last = 0, ap = 0, pre = 0;
    for (let i = 0; i < n; i++) {
      const x = i / SR, a = buf[k], nx = buf[(k + 1) % (N + 1)], y = a + (nx - a) * frac;
      let o = (y + last) * 0.5 * (x > dur ? 0.985 : damp); last = y;
      buf[k] = o; k = (k + 1) % (N + 1);
      ap += 0.35 * (y - ap);
      const v = (ap * (1 - buzz) + Math.tanh(y * 5) * 0.32 * buzz * Math.exp(-x * 5)) * g * 1.15 * Math.min(1, (n - i) / 600);
      pre = v; b.add(s + i, v * l, v * r);
    }
  }
}
/** Bansuri: nearly a sine, a chiff of breath at the front, slides in, then trembles. */
function flute(b, t, m, dur, g, from = 0) {
  const f1 = hz(m), f0 = from ? hz(from) : f1 * 0.95, n = (dur + 0.12) * SR | 0, s = t * SR | 0, br = new Svf(f1 * 2, 2.5); let ph = 0;
  for (let i = 0; i < n; i++) {
    const x = i / SR, slide = Math.exp(-x * (from ? 38 : 60)), vib = Math.sin(2 * Math.PI * 5.4 * x) * 0.0085 * Math.min(1, Math.max(0, x - 0.16) * 6);
    ph += (f1 + (f0 - f1) * slide) * (1 + vib) / SR;
    const env = Math.min(1, x / 0.035) * (x > dur ? Math.max(0, 1 - (x - dur) / 0.12) : 1) * (1 + vib * 9), w = 2 * Math.PI * ph; br.run(rnd());
    const v = (Math.sin(w) + 0.30 * Math.sin(2 * w + 0.4) + 0.13 * Math.sin(3 * w) + 0.05 * Math.sin(4 * w) + br.bp * (0.16 + 0.7 * Math.exp(-x * 40))) * env * g * 0.42;
    b.add(s + i, v * 0.95, v); 
  }
}
/** Wide stack of detuned saws under one opening filter. */
function chord(b, t, notes, dur, g, cut0, cut1) {
  const n = (dur + 0.09) * SR | 0, s = t * SR | 0, fl = [new Svf(cut0, 0.9), new Svf(cut0, 0.9)], v = [];
  for (const m of notes) for (const [c, p] of [[-15, -0.9], [-8, 0.6], [-3, -0.3], [4, 0.3], [9, -0.6], [14, 0.9]]) v.push({ ph: Math.abs(rnd()), dt: hz(m + c / 100) / SR, p: pan(p) });
  const k = g * 0.42 / Math.sqrt(v.length) / 1.6;
  for (let i = 0; i < n; i++) {
    let L = 0, R = 0; for (const o of v) { o.ph += o.dt; if (o.ph >= 1) o.ph -= 1; const y = saw(o.ph, o.dt); L += y * o.p[0]; R += y * o.p[1]; }
    if (i % 32 === 0) { const c = cut1 + (cut0 - cut1) * Math.exp(-(i / SR) * 7); fl[0].set(c); fl[1].set(c); }
    const env = Math.min(1, i / 180) * Math.min(1, (n - i) / (0.09 * SR)) * k; b.add(s + i, fl[0].run(L) * env, fl[1].run(R) * env);
  }
}
/** Soft electric piano for the quiet parts. */
function keys(b, t, notes, dur, g) {
  notes.forEach((m, j) => {
    const f = hz(m), n = (dur + 0.3) * SR | 0, s = (t + j * 0.012) * SR | 0, [l, r] = pan((j / notes.length - 0.4) * 0.9);
    for (let i = 0; i < n; i++) {
      const x = i / SR, w = 2 * Math.PI * f * x, trem = 1 + 0.12 * Math.sin(2 * Math.PI * 4.2 * x);
      const v = Math.sin(w + 1.1 * Math.exp(-x * 5) * Math.sin(w) + 0.35 * Math.exp(-x * 22) * Math.sin(14 * w)) * Math.exp(-x * 1.7) * Math.min(1, i / 90) * Math.min(1, (n - i) / 5000) * g * 0.2;
      b.add(s + i, v * l * trem, v * r * (2 - trem));
    }
  });
}
function bass(b, t, m, dur, g) {
  const f = hz(m), n = (dur + 0.03) * SR | 0, s = t * SR | 0, fl = new Svf(900, 1.3); let ph = 0, p2 = 0;
  for (let i = 0; i < n; i++) {
    const x = i / SR; ph += f / SR; p2 += f * 2 / SR; p2 %= 1; if (i % 16 === 0) fl.set(210 + 1500 * Math.exp(-x * 15));
    const v = Math.tanh((Math.sin(2 * Math.PI * ph) * 0.8 + fl.run(saw(p2, f * 2 / SR)) * 0.6) * 1.3) * Math.min(1, i / 120) * Math.min(1, (n - i) / 900) * g * 0.42;
    b.add(s + i, v, v);
  }
}
function sweep(b, t, dur, g, up = true) {
  const fl = [new Svf(400, 1.4), new Svf(400, 1.4)], n = dur * SR | 0, s = t * SR | 0;
  for (let i = 0; i < n; i++) {
    const k = i / n, c = up ? k : 1 - k; if (i % 32 === 0) fl.forEach((f) => f.set(350 * 24 ** c));
    fl[0].run(rnd()); fl[1].run(rnd()); const e = (up ? k ** 2 : (1 - k) ** 2.4) * g * 0.4 * Math.min(1, (n - i) / 300); b.add(s + i, fl[0].bp * e, fl[1].bp * e);
  }
}

// ---------------------------------------------------------------- room, echo, mastering
/** Run twice round the loop and keep the second lap, so echoes carry over the seam. */
const lap2 = (n, fn) => { for (let i = 0; i < 2 * n; i++) fn(i % n, i >= n); };

function room(src, out, wet, decay = 0.80) {
  const combs = [1557, 1617, 1491, 1422, 1277, 1356, 1188, 1116], n = src.n;
  for (const [ch, off] of [['L', 0], ['R', 23]]) {
    const c = combs.map((x) => ({ d: new Float32Array(x + off), i: 0, lp: 0 })), ap = [556, 441, 341].map((x) => ({ d: new Float32Array(x + off), i: 0 })), hp = new Svf(260, 0.7);
    lap2(n, (i, keep) => {
      hp.run((src.L[i] + src.R[i]) * 0.5); let y = 0;
      for (const o of c) { const v = o.d[o.i]; o.lp += 0.55 * (v - o.lp); o.d[o.i] = hp.hi + o.lp * decay; o.i = (o.i + 1) % o.d.length; y += v; }
      y *= 0.125;
      for (const o of ap) { const v = o.d[o.i]; o.d[o.i] = y + v * 0.5; y = v - y * 0.5; o.i = (o.i + 1) % o.d.length; }
      if (keep) out[ch][i] += y * wet;
    });
  }
}
function echo(src, out, time, fb, wet) {
  const d = time * SR | 0, a = new Float32Array(d), b = new Float32Array(d), f = new Svf(3400, 0.7); let k = 0;
  lap2(src.n, (i, keep) => { const l = a[k], r = b[k]; a[k] = f.run((src.L[i] + src.R[i]) * 0.5 + r * fb); b[k] = l; k = (k + 1) % d; if (keep) { out.L[i] += l * wet; out.R[i] += r * wet; } });
}
function master(mix, target) {
  const n = mix.n, hp = [new Svf(32, 0.7), new Svf(32, 0.7)], air = [new Svf(7000, 0.7), new Svf(7000, 0.7)], mud = [new Svf(300, 0.9), new Svf(300, 0.9)]; let env = 0;
  const out = new Bus(n);
  lap2(n, (i, keep) => {
    const v = [mix.L[i], mix.R[i]].map((x, c) => { hp[c].run(x); x = hp[c].hi; air[c].run(x); mud[c].run(x); return x + air[c].hi * 1.3 - mud[c].bp * 0.16; });
    const p = Math.max(Math.abs(v[0]), Math.abs(v[1])); env += (p > env ? 0.004 : 0.00012) * (p - env);
    const g = env > 0.35 ? (0.35 / env) ** 0.45 : 1; if (keep) { out.L[i] = v[0] * g; out.R[i] = v[1] * g; }
  });
  let e = 0; for (let i = 0; i < n; i++) e += out.L[i] ** 2 + out.R[i] ** 2;
  const g = target / Math.sqrt(e / n / 2);
  for (const c of ['L', 'R']) for (let i = 0; i < n; i++) { const x = out[c][i] * g; out[c][i] = Math.abs(x) < 0.6 ? x : Math.sign(x) * (0.6 + 0.36 * Math.tanh((Math.abs(x) - 0.6) / 0.36)); }
  return out;
}
function save(bus, name, kbps) {
  const pad = PAD * SR | 0, n = bus.n + 2 * pad, d = Buffer.alloc(44 + n * 4);
  d.write('RIFF'); d.writeUInt32LE(36 + n * 4, 4); d.write('WAVEfmt ', 8); d.writeUInt32LE(16, 16); d.writeUInt16LE(1, 20); d.writeUInt16LE(2, 22);
  d.writeUInt32LE(SR, 24); d.writeUInt32LE(SR * 4, 28); d.writeUInt16LE(4, 32); d.writeUInt16LE(16, 34); d.write('data', 36); d.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { const k = (i - pad + bus.n) % bus.n; d.writeInt16LE(bus.L[k] * 32767 | 0, 44 + i * 4); d.writeInt16LE(bus.R[k] * 32767 | 0, 46 + i * 4); }
  const dir = mkdtempSync(join(tmpdir(), 'pulse-')), wav = join(dir, 'a.wav');
  writeFileSync(wav, d);
  if (process.env.WAV) writeFileSync(join(process.env.WAV, `${name}.wav`), d);
  execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', `${kbps * 1000}`, '-q', '127', wav, new URL(`../public/audio/${name}.m4a`, import.meta.url).pathname]);
  rmSync(dir, { recursive: true });
  console.log(name, (bus.n / SR).toFixed(4), 's loop');
}
const hold = (p, i) => { let n = 1; while (n < 8 && !p[(i + n) % p.length]) n++; return n; };

// ---------------------------------------------------------------- arrangement
function runTrack() {
  const s = 60 / 126 / 4, bars = 32, N = Math.round(bars * 16 * s * SR), at = (st) => (st + (st % 2 ? 0.12 : 0)) * s;
  const drums = new Bus(N), low = new Bus(N), pads = new Bus(N), tune = new Bus(N), fx = new Bus(N), mix = new Bus(N), kicks = [];
  for (let bar = 0; bar < bars; bar++) for (let b = 0; b < 16; b++) {
    const st = bar * 16 + b, t = at(st), part = bar >> 3, c = bar & 3, eight = bar & 7, last = eight === 7, i8 = (eight << 4) + b;
    const verse = part === 0, song = part === 1, drop = part === 2, brk = part === 3, quiet = brk && eight < 4, stop = (song || brk) && last && b >= 12;
    if (b === 0 && eight === 0 && !brk) { sweep(fx, t, 1.6, 0.9, false); kick(fx, t, 0.6); }
    // Beat
    if (!quiet && !stop && (b % 4 === 0 || (c === 3 && b === 14))) { kick(drums, t, b % 4 ? 0.7 : 1); kicks.push(t); }
    if (quiet && (b === 0 || b === 10)) { kick(drums, t, 0.8); kicks.push(t); }
    if (!stop && (b === 4 || b === 12)) clap(drums, t, quiet ? 0.7 : 1);
    if (!stop && !quiet && b % 2 === 0) hat(drums, t, b % 4 === 2 ? 0.8 : 0.35, b % 4 === 2 && (drop || (song && b === 14)));
    if (drop && b % 2) hat(drums, t, 0.22, false);
    if (!stop && b % 2 === 0) shake(drums, t, b % 4 === 2 ? 0.55 : 0.3);
    const roll = last && b >= 8 ? RATTLE[b] : 0;
    if (LOW[b] && !stop) dholLow(drums, t, LOW[b] * (quiet ? 1.1 : 0.85));
    if (HIGH[b] || roll) dholHigh(drums, t + Math.abs(rnd()) * 0.004, Math.max(HIGH[b] * (0.85 + 0.15 * rnd()), roll) * (quiet ? 1.1 : 0.8));
    // Bass and chords
    if (BASS[b] && !quiet && !stop) bass(low, t, ROOTS[c] + (BASS[b] === 2 ? 12 : 0), s * (b === 0 ? 2.6 : 1.7), 1);
    if (quiet && b === 0) bass(low, t, ROOTS[c], s * 14, 0.7);
    if (drop || song) { if (b === 0 || b === 3 || b === 6 || (b === 9 && drop) || b === 12) if (!stop) chord(pads, t, CHORDS[c], s * (b === 12 ? 3.4 : 2.3), drop ? 1.25 : 0.8, drop ? 7800 : 3600, drop ? 2400 : 1000); }
    if ((verse || brk) && (b === 0 || b === 6)) keys(pads, t, CHORDS[c], s * 6, verse ? 0.95 : 1.2);
    if (brk && !quiet && b === 0) chord(pads, t, CHORDS[c], s * 15, 0.7, 700 + (eight - 4) * 900, 900 + (eight - 4) * 1100);
    // Tune
    const h = HOOK[i8], m = SONG[i8];
    if ((verse || drop || quiet) && h) pluck(tune, t, h, s * hold(HOOK, i8), drop ? 0.95 : 1.05);
    if (drop && h) flute(tune, t, h + 12, s * hold(HOOK, i8) * 0.9, 0.42);
    if ((song || (brk && !quiet)) && m && !stop) flute(tune, t, m, s * Math.min(8, hold(SONG, i8)) * 0.96, 0.85, m === 81 ? 79 : 0);
    if (song && b % 4 === 2) pluck(tune, t, CHORDS[c][1 + (b >> 2) % 3] + 12, s * 2, 0.4);
    if (last && b === 0 && !drop) sweep(fx, t, s * (song || brk ? 12 : 16), 0.85);
  }
  finish(N, { drums, low, pads, tune, fx, mix }, kicks, s, 0.17, 'run', 128);
  return s;
}

/** Four bars that lie on top of the run track when the pursuit is close. */
function chaseTrack(s) {
  const N = Math.round(64 * s * SR), drums = new Bus(N), low = new Bus(N), pads = new Bus(N), tune = new Bus(N), fx = new Bus(N), mix = new Bus(N);
  for (let st = 0; st < 64; st++) {
    const t = (st + (st % 2 ? 0.12 : 0)) * s, b = st & 15, c = st >> 4;
    dholHigh(drums, t, b % 4 === 0 ? 0.9 : 0.4);
    if (b % 8 === 0 || b % 8 === 3) dholLow(drums, t, 1.1);
    if (b % 2 === 0) chord(pads, t, [ROOTS[c] + 12, ROOTS[c] + 24], s * 1.1, 0.8, 2600, 500);
    if (b % 4 === 0) pluck(tune, t, b % 8 ? 88 : 81, s, 0.5);
  }
  finish(N, { drums, low, pads, tune, fx, mix }, [], s, 0.09, 'chase', 80);
}

/** The same song, sat down with a cup of chai. */
function menuTrack() {
  const s = 60 / 92 / 4, N = Math.round(16 * 16 * s * SR), drums = new Bus(N), low = new Bus(N), pads = new Bus(N), tune = new Bus(N), fx = new Bus(N), mix = new Bus(N), kicks = [];
  for (let st = 0; st < 256; st++) {
    const t = (st + (st % 2 ? 0.16 : 0)) * s, b = st & 15, bar = st >> 4, c = bar & 3, i8 = st & 127, second = bar >= 8;
    if (b === 0 || b === 7 || b === 10) { kick(drums, t, b ? 0.45 : 0.7); if (!b) kicks.push(t); }
    if (b === 4 || b === 12) clap(drums, t, 0.45);
    if (b % 2 === 0) shake(drums, t, b % 4 === 2 ? 0.6 : 0.3);
    if (HIGH[b] && b % 4) dholHigh(drums, t, HIGH[b] * 0.4);
    if (b === 0 || b === 6) keys(pads, t, CHORDS[c], s * 7, 1.3);
    if (b === 0 || b === 7 || b === 10) bass(low, t, ROOTS[c], s * (b ? 2.4 : 5), 0.75);
    if (b === 0) chord(pads, t, CHORDS[c], s * 15.5, 0.35, 900, 700);
    if (!second && HOOK[i8]) pluck(tune, t, HOOK[i8] - 12, s * hold(HOOK, i8), 0.95, { bright: 0.45, buzz: 0.35 });
    if (second && SONG[i8]) flute(tune, t, SONG[i8] - 12, s * hold(SONG, i8) * 0.95, 0.75);
    if (second && b % 4 === 2) pluck(tune, t, CHORDS[c][(b >> 2) % 4] + 12, s * 3, 0.4, { bright: 0.4 });
  }
  finish(N, { drums, low, pads, tune, fx, mix }, kicks, s, 0.13, 'menu', 96);
}

function finish(N, { drums, low, pads, tune, fx, mix }, kicks, s, target, name, kbps) {
  // Everything but the drums dips with the kick
  const duck = new Float32Array(N).fill(1);
  for (const k of kicks) for (let i = 0, n = 0.24 * SR | 0, a = k * SR | 0; i < n; i++) duck[(a + i) % N] = Math.min(duck[(a + i) % N], 0.28 + 0.72 * (i / n) ** 1.4);
  const send = new Bus(N);
  for (const c of ['L', 'R']) for (let i = 0; i < N; i++) {
    const p = pads[c][i] * duck[i], l = 0.82 * low[c][i] * (0.35 + 0.65 * duck[i]), t = tune[c][i] * (0.72 + 0.28 * duck[i]);
    mix[c][i] = drums[c][i] * 0.9 + l + p + t * 1.15 + fx[c][i];
    send[c][i] = drums[c][i] * 0.13 + p * 0.35 + t * 0.55 + fx[c][i] * 0.5;
  }
  room(send, mix, 0.55);
  echo(tune, mix, s * 3, 0.38, 0.20);
  save(master(mix, target), name, kbps);
}

const s = runTrack();
chaseTrack(s);
menuTrack();
