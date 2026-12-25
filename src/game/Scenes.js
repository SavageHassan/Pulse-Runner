/**
 * The three acted moments: the kite theft, the trip and the arrest.
 *
 * Pure timelines, so the runner, Chacha, Sheru and the camera all read the same
 * clock and cannot drift apart. A pose is in the character's own frame: x to
 * their left, y up from the road, z ahead. Angles are radians, + pitch is forward.
 */
const clamp01 = (v) => Math.max(0, Math.min(1, v));
/** 0 before a, 1 after b, eased between. */
export const ramp = (t, a, b) => { const k = clamp01((t - a) / (b - a)); return k * k * (3 - 2 * k); };
const mix = (a, b, k) => a + (b - a) * k;
const mix3 = (a, b, k) => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
const bump = (t, a, b) => (t <= a || t >= b ? 0 : Math.sin(((t - a) / (b - a)) * Math.PI));

/** Beats of the theft, in seconds. */
export const HEIST = { reach: 1.85, tug: 2.35, grab: 2.75, seen: 2.95, cop: 3.45, whistle: 3.95, cut: 4.65, go: 4.95, end: 6.9 };
/** Where things stand, in metres from the start line. */
export const STALL = { x: 3.15, z: 0.95, kite: [2.43, 1.24, 0.67], vendor: [1.02, 0.22, 0.30] };
const COP = [-0.5, -5.0], DOG = [-1.22, -4.45], THIEF = [1.95, 0.06];

export function heistRunner(t) {
  const H = HEIST, walk = clamp01(t / 1.5), run = ramp(t, H.go, H.go + 0.85);
  const back = ramp(t, H.seen + 0.1, H.cop);
  const x = mix(mix(0.95, THIEF[0], walk), 1.55, back) * (1 - run);
  const z = mix(mix(-1.60, THIEF[1], walk), -0.10, back) * (1 - run);
  const held = ramp(t, H.grab, H.grab + 0.22);
  const reach = ramp(t, H.reach, H.tug);
  const pull = t > H.tug && t < H.grab ? 0.05 + 0.05 * Math.sin((t - H.tug) * 30) : 0;
  // Checks the street, then the shopkeeper, before daring to touch it
  const street = bump(t, 0.35, 1.05) + bump(t, 1.35, 1.95);
  const shock = ramp(t, H.seen, H.seen + 0.12) * (1 - ramp(t, H.cop, H.cop + 0.1));
  const overShoulder = ramp(t, H.cop, H.cut) * (1 - ramp(t, H.go, H.go + 0.35));
  const away = 1 - ramp(t, H.go, H.go + 0.2);
  const pose = {
    crouch: 0.16 * (1 - ramp(t, H.grab, H.seen)) + 0.10 * overShoulder,
    lean: 0.02 * (1 - reach) * away + 0.16 * reach * (1 - held) - 0.14 * shock,
    chest: [0.12 * reach * (1 - held), 0.30 * reach * (1 - held) - 0.45 * overShoulder, 0],
    head: [-0.10, -0.95 * street + 0.35 * reach * (1 - held) + 0.75 * shock - 1.05 * overShoulder, 0],
    // Tiptoeing hands, until the left one goes for the kite
    R: { at: mix3([-0.17, 1.12, 0.30], [-0.42, 1.25, 0.22], shock), k: 0.9 * away * ramp(t, 0, 0.2) },
    L: t < H.grab
      ? (reach > 0 ? { at: [STALL.kite[0] - 0.03 - pull, STALL.kite[1] - 0.04, STALL.kite[2] - pull], world: true, k: Math.max(0.9 * (1 - reach), reach) } : { at: [0.17, 1.12, 0.30], k: 0.9 * ramp(t, 0, 0.2) })
      : { at: mix3(mix3([0.34, 1.32, 0.50], [0.40, 1.08, 0.28], held), [0.50, 1.10, 0.16], overShoulder), k: 1 - ramp(t, H.go + 0.45, H.go + 0.95) }
  };
  return {
    x, z, pose, held: t >= H.grab,
    inHand: 1 - ramp(t, H.go + 0.35, H.go + 0.95),
    mode: t < 1.5 ? 'walk' : t < H.go ? 'idle' : 'run',
    speed: t < 1.5 ? 1.35 : 0,
    yaw: t < 1.5 ? 0.54 - 0.34 * ramp(t, 1.15, 1.5) : 0.20 * (1 - ramp(t, H.grab, H.seen)) - 0.35 * bump(t, H.go, H.go + 0.8)
  };
}

export function heistCop(t) {
  const H = HEIST, turn = ramp(t, H.cop + 0.18, H.cop + 0.42), toMouth = ramp(t, H.cop + 0.30, H.whistle);
  const point = ramp(t, H.whistle + 0.18, H.whistle + 0.36), blow = bump(t, H.whistle, H.whistle + 0.42);
  return {
    x: COP[0], z: COP[1], dogX: DOG[0], dogZ: DOG[1],
    look: turn, alert: t > H.cop + 0.25,
    pose: {
      crouch: 0.10 * turn, lean: 0.05 * turn + 0.05 * point,
      chest: [-0.10 * blow, -0.18 * point, 0], head: [0.03 - 0.10 * blow, -0.10 * (1 - turn), 0],
      L: { at: [0.05, -0.10, 0.19], head: true, k: toMouth },
      R: { at: mix3([-0.30, 1.00, 0.20], [-0.46, 1.66, 0.42], point), k: turn }
    }
  };
}

/** Turned away minding the shop, then spins round with both arms up. */
export const vendorTurn = (t) => ramp(t, HEIST.seen, HEIST.seen + 0.28);

/** @returns {{eye: number[], look: number[], follow: number}} follow 0..1 hands over to the running camera. */
export function heistCamera(t) {
  const H = HEIST;
  if (t < H.cop) {
    const a = ramp(t, 0, 1.6), b = ramp(t, H.reach, H.grab + 0.1), c = ramp(t, H.seen, H.seen + 0.3);
    const eye = mix3(mix3([-1.75, 1.75, 0.55], [-1.35, 1.55, 1.95], a), [-0.10, 1.38, 1.95], b);
    const look = mix3(mix3([1.05, 1.0, -0.75], [2.15, 1.10, 0.35], a), [2.30, 1.16, 0.38], b);
    return { eye: mix3(eye, [-0.45, 1.45, 2.0], c), look: mix3(look, [2.75, 1.22, 0.55], c), follow: 0 };
  }
  if (t < H.cut) {
    const k = ramp(t, H.cop, H.cut);
    return { eye: mix3([0.62, 1.30, -2.35], [0.30, 1.42, -2.95], k), look: mix3([-0.72, 1.15, -5], [-0.58, 1.46, -5], k), follow: 0 };
  }
  return { follow: ramp(t, H.go + 0.1, H.end), eye: null, look: null };
}

/** Seconds a trip takes to act out; the slowdown itself is CONFIG.move.stumbleTime. */
/** Seconds a stolen thing is in the hand: taken, held up for the street to see, then over the shoulder into the bag. */
export const LOOT = { take: 0.13, up: 0.36, tuck: 0.95, end: 1.3 };
/** Where the hand is, in the runner's own frame, `s` +1 for the left; `k` how much of the arm it has. */
export function lootHand(t, s) {
  const lift = ramp(t, LOOT.take, LOOT.up), tuck = ramp(t, LOOT.tuck, LOOT.end - 0.08), wave = Math.sin((t - LOOT.up) * 11) * lift * (1 - tuck);
  const low = [s * 0.55, 0.95, 0.10], high = [s * (0.40 + 0.10 * wave), 2.02, 0.16], bag = [s * 0.17, 1.52, -0.26];
  return { at: low.map((v, i) => mix(mix(v, high[i], lift), bag[i], tuck)), k: ramp(t, 0, 0.07) * (1 - ramp(t, LOOT.end - 0.1, LOOT.end)), lift, tuck, wave };
}

export const KITE_FALL = 2.4;   // seconds a cut kite takes to come down into the runner's hand
/** Where it is, seen from the runner: metres ahead, to the left and up, swinging less the lower it gets. */
export function cutKiteFall(t) {
  const k = clamp01(t / KITE_FALL), left = 1 - k, swing = Math.sin(t * 4.2) * left;
  return { ahead: 0.5 + 15 * left, side: -0.35 + swing * 1.5, up: 1.7 + 7.5 * left ** 1.3, tilt: swing * 0.8 };
}

export const TRIP_TIME = 1.0;

/**
 * Toe caught, thrown forward, two long saving steps, then a look at who is behind.
 * @param {number} side +1 when shoved to the left, -1 to the right, for a shoulder hit
 */
export function tripPose(t, kind, side = 1) {
  const a = t < 0.13 ? t / 0.13 : Math.exp(-(t - 0.13) * 2.2) * (1 - ramp(t, TRIP_TIME - 0.25, TRIP_TIME));
  const w = t * 13, reel = Math.sin(w) * a, glance = bump(t, 0.55, 0.98);
  // Two long lunges, one per leg, each catching the fall a little higher
  const one = bump(t, 0.06, 0.44), two = bump(t, 0.36, 0.76) * 0.8;
  const mill = (s, ph) => ({ at: [s * (0.42 + 0.10 * a), 1.30 + 0.38 * Math.sin(w + ph), 0.22 + 0.36 * Math.cos(w + ph)], k: Math.min(1, a * 1.7) });
  if (kind === 'sidebump') {
    return {
      lean: 0.20 * a, roll: -side * 0.48 * (one - 0.5 * two), sway: side * 0.16 * one, crouch: 0.35 * a,
      chest: [0.12 * a, side * 0.45 * a, 0], head: [-0.05 * a, -side * 0.55 * a - 0.9 * glance, 0],
      L: side > 0 ? mill(1, 0) : { at: [0.30, 1.30, 0.28], k: Math.min(1, a * 1.5) },
      R: side > 0 ? { at: [-0.30, 1.30, 0.28], k: Math.min(1, a * 1.5) } : mill(-1, 0),
      legL: [side > 0 ? -0.35 * a : 0.1 * a, 0.35 * a], legR: [side > 0 ? 0.1 * a : -0.35 * a, 0.35 * a]
    };
  }
  return {
    lean: 0.60 * a, roll: 0.26 * (one - two), sway: 0.20 * (two - one), crouch: 0.42 * a, rise: 0.14 * bump(t, 0, 0.24),
    chest: [0.32 * a, 0.45 * (two - one), 0], head: [-0.62 * a, 0.95 * glance, 0],
    L: mill(1, 0), R: mill(-1, Math.PI),
legL: [-1.0 * one + 0.6 * two, 0.55 * one + 0.7 * two, 0.22 * one], legR: [0.6 * one - 0.95 * two, 0.9 * one + 0.5 * two, -0.22 * two]
  };
}

/** Beats of an arrest: `grab` depends on how far back Chacha is, so he runs the distance instead of appearing. */
export function arrestBeats(gap, fell) {
  const grab = Math.max(fell ? 1.0 : 0.42, Math.min(1.5, 0.22 + gap / 9.5));
  return { fell, grab, cuff: grab + 1.05, end: grab + 2.75 };
}

/** Time runs slow for the instant his hand closes on the collar. */
export const arrestPace = (t, b) => (t > b.grab - 0.03 && t < b.grab + 0.09 ? 0.32 : 1);

/**
 * @returns runner and warden placed around the stop point: `ahead`/`left` in metres,
 *   turned `yaw` from the running direction. `travel` runs 0..1 from where each began.
 */
export function arrestAt(t, b) {
  const { fell, grab, cuff } = b, since = Math.max(0, t - grab);
  const yank = t < grab ? 0 : Math.exp(-since * 5), spin = ramp(t, grab + 0.10, grab + 0.72);
  const land = ramp(t, 0, 0.42), sit = fell ? land * (1 - ramp(t, grab + 0.12, grab + 0.66)) : 0;
  const give = ramp(t, grab + 0.45, grab + 0.75), hold = ramp(t, cuff - 0.30, cuff - 0.04);
  const fight = Math.sin(since * 13) * bump(t, cuff + 0.15, cuff + 0.95), slump = ramp(t, cuff + 0.7, cuff + 1.3);
  const flail = t < grab ? 0 : 1 - give, up = [0.36, 1.52, 0.22], wrist = [0.055, 1.0, 0.31];
  const hand = (s) => {
    const free = fell && t < grab + 0.5
      ? [s * 0.34, 0.06, -0.26]                                         // propped on the road
      : [s * 0.40, 1.35 + 0.2 * yank, 0.15 + 0.45 * yank];              // thrown out as he is stopped dead
    const at = mix3(mix3(free, [s * up[0], up[1], up[2]], give), [s * wrist[0], wrist[1], wrist[2]], hold);
    return { at, ground: fell && t < grab + 0.5, k: fell ? Math.max(land, 0.01) : Math.min(1, flail * 1.2 + give) };
  };
  const face = Math.PI + 0.22, round = fell ? 0.45 : 0;
  // He arrives behind the runner and swings round him, turning him to the street
  const orbit = mix(Math.PI * (1 - round), 1.0, spin), out = 0.56 + 0.08 * spin, reachIn = ramp(t, grab - 0.28, grab);
  return {
    runner: {
      travel: fell ? land : ramp(t, grab, grab + 0.40),
      drift: fell ? 0 : 0.35 * ramp(t, 0, grab),
      hop: fell ? 0.28 * bump(t, 0, 0.40) : 0,
      yaw: fell ? face * ramp(t, 0.02, 0.44) : face * spin,
      speed: fell || t >= grab ? 0 : 9 * (1 - 0.45 * clamp01(t / grab)),
      pose: {
        sit, crouch: 0.35 * yank + 0.12 * slump,
        lean: -0.30 * yank * (fell ? 0.3 : 1) + 0.06 * slump + (fell ? 0 : 0.10 * (1 - clamp01(t / grab))),
        roll: fight * 0.08,
        chest: [-0.30 * yank - 0.16 * sit + 0.22 * slump, fight * 0.35 + (t < grab && !fell ? 0.4 * bump(t, 0.05, grab) : 0), 0],
        head: [-0.35 * yank + 0.42 * slump - 0.12 * sit, fight * -0.4 + (t < grab && !fell ? 0.9 * bump(t, 0, grab) : 0), 0],
        L: hand(1), R: hand(-1)
      }
    },
    warden: {
      travel: ramp(t, 0, grab) * 0.35 + clamp01(t / grab) * 0.65,
      ahead: Math.cos(orbit) * out, left: Math.sin(orbit) * out,
      faceStreet: ramp(t, grab + 0.35, cuff),
      reach: reachIn,
      pose: {
        crouch: 0.35 * sit * reachIn + 0.18 * yank, lean: 0.24 * reachIn * (1 - spin) + 0.10 * sit * reachIn,
        chest: [0.10 * yank, 0, 0], head: [0.10 * (1 - slump), 0.35 * hold * (1 - slump), 0],
        // Baton up over the shoulder once he has his man
        R: { at: mix3([-0.32, 1.05, 0.24], [-0.36, 1.62 + 0.06 * Math.sin(since * 9), 0.24], ramp(t, cuff + 0.1, cuff + 0.4) * (1 - ramp(t, cuff + 1.2, cuff + 1.6))), k: ramp(t, grab, grab + 0.3) }
      }
    },
    cuffed: t >= cuff, camera: ramp(t, 0.15, grab + 0.25), push: ramp(t, grab, cuff + 1.0)
  };
}
