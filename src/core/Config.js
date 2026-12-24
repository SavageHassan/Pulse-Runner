/**
 * All tunables live here as data, not magic numbers in gameplay code.
 * Units: world units (1 u ~ 1 metre), seconds.
 */
export const LANE_X = [-2.3, 0, 2.3];
export const SEGMENT_LENGTH = 48;      // world units per authored segment
export const ROW_SPACING = 6;          // obstacle rows inside a segment sit on this grid
export const ROWS_PER_SEGMENT = SEGMENT_LENGTH / ROW_SPACING; // 8

export const CONFIG = {
  run: {
    startSpeed: 15.5,
    maxSpeed: 37,
    accelPerSecond: 0.42,     // brisk Subway Surfers speed curve
    speedPerDistance: 0.0062, // extra ramp tied to distance
    scorePerMetre: 0.45,      // ~7-15 pts/s base @ 1x before multipliers
    capsuleScore: 5,          // coins fund the shop + modest score kick
    nearMissScore: 10,
    riskRouteBonus: 1.35
  },
  move: {
    laneChangeTime: 0.10,      // snappy Subway Surfers lane flicks
    jumpVelocity: 13.6,
    gravity: -46,
    jumpCutGravity: -62,       // crisp, grounded hop (~0.58s full arc, clears cars cleanly)
    slideTime: 0.55,
    slideCooldown: 0.07,
    // Swipe down in the air is a real dive, not a nudge: an instant drop to
    // the deck. Genre analyses call this out as a skill the game teaches late,
    // and it is what makes a mistimed jump recoverable.
    airDiveSpeed: 32,
    airSlideDrop: 46,
    // Matched to the rendered courier (~1.56 m standing). The overhead bar's
    // underside sits at 1.10 m: above the slide, below the head.
    hitboxStand: { w: 0.6, h: 1.56, d: 0.6 },
    hitboxSlide: { w: 0.6, h: 0.72, d: 0.9 },
    stumbleTime: 0.68,
    recoverInvuln: 0.35
  },
  input: {
    swipeMinPx: 34,           // overridden by settings.sensitivity
    swipeMaxTime: 0.42,
    bufferWindow: 0.16,       // queued action still fires this long after the swipe
    coyoteTime: 0.10,         // jump still works this long after leaving the ground
    repeatLockout: 0.07,      // ignore duplicate gestures inside one frame burst
    deadzone: 0.45            // gamepad stick
  },
  track: {
    aheadSegments: 5,         // segments kept alive in front of the player (extends beyond fog)
    behindSegments: 1,
    forkEverySegments: 2,
    riskRouteSegments: 3,
    difficultyBands: [
      // distance (m) at which each band becomes eligible
      { from: 0,    band: 0 },
      { from: 60,   band: 1 },
      { from: 150,  band: 2 },
      { from: 300,  band: 3 },
      { from: 500,  band: 4 }
    ]
  },
  /**
   * The Surge — the thing you are running back from.
   *
   * It is a pressure system, not a racer: it closes at a rate that grows with
   * distance, and the player pushes it away by doing the things the game wants
   * to reward (collecting, taking risk routes, staying clean). Mistakes cost
   * metres, not an instant loss, so being chased is tension rather than a
   * second way to die at random.
   */
  chaser: {
    startGap: 30,          // metres behind at the start of a run
    maxGap: 44,            // you can never bank more cushion than this
    minVisibleGap: 16,     // under this the wall is on screen and the HUD warns
    // Balance note: the capsule lines supply roughly 2.2 capsules/second to a
    // player running them well, which is ~1.0 m/s of pushback. Max pressure is
    // set just above that, so flawless collecting nearly holds the Surge and
    // near misses and risk routes make up the difference. An earlier curve
    // peaked at 3.4 m/s and caught every player at ~1,100 m no matter how well
    // they played, which made skill irrelevant.
    basePressure: 0.50,    // metres per second it gains, at distance 0
    pressurePer100m: 0.050,// extra metres per second for every 100 m run
    maxPressure: 1.27,     // balanced tension without becoming impossible
    capsulePush: 0.45,     // metres of cushion per capsule
    nearMissPush: 0.8,
    blockPush: 3,          // getting past a police road block
    stumblePenalty: 8.5,
    boostPush: 16,
    graceSeconds: 3.5      // it does not start closing until the run has settled
  },

  powerups: {
    spawnEverySegments: 1,   // a chance window opens this often
    spawnChance: 0.36,
    minSegment: 2,           // skip early intro segments so power-ups don't pop right at start
    minCooldownSegments: 4,  // minimum randomized gap between power-up spawns
    magnetSeconds: 8,
    magnetRadius: 11.5,
    boostSeconds: 4.5,
    jetpackSeconds: 7.0,
    sneakersSeconds: 9.0,
    rickshawSeconds: 7.5,
    cycleSeconds: 8.5,
    boostSpeedBonus: 9,
    // The Dash is banked rather than fired on pickup: holding it and choosing
    // the moment (a dense stretch, or the Surge on your heels) is a decision,
    // where auto-firing is just a thing that happens to you.
    dashCharges: 2,
    doubleSeconds: 11
  },

  ghost: {
    sampleHz: 20,
    maxSamples: 20 * 60 * 12,  // ~12 minutes of run, then recording stops growing
    opacity: 0.34,
    laneLift: 0.0
  },
  camera: {
    fovPortrait: 62,
    fovLandscape: 56,
    // Pulled back from 7.4: with a real character model in frame the old
    // distance made the courier loom over the lanes and squeezed the read on
    // upcoming obstacles.
    offset: { x: 0, y: 3.45, z: 6.5 },
    lookAhead: 13.5,
    lagLane: 12.5,             // how fast camera follows lane changes
    shake: 0.5,
    fovKick: 7,          // degrees added across the speed range
    fovBoostKick: 5      // extra while dashing
  },

  /**
   * Game feel. Short, decaying, and always returning to rest — a permanent
   * exaggeration stops reading as feedback and just becomes the new normal.
   */
  juice: {
    hitStopCrash: 0.13,
    hitStopStumble: 0.05,
    landSquash: 0.22,
    squashDecay: 7,
    capsulePopTime: 0.16
  },
  quality: {
    high:   { crowdFar: 150, shadows: true,  shadowMap: 1024, pixelRatioCap: 1.5,  phoneRatioCap: 2,   msaa: 4, dof: 1, spray: true,  envMap: true,  propDensity: 1.0,  fogFar: 215, bloom: 0.24, smaa: false, fringe: 0.0012, bloomScale: 0.32, surgeDetail: 'full', outline: 0.9 },
    medium: { crowdFar: 125, shadows: true,  shadowMap: 512,  pixelRatioCap: 1.25, phoneRatioCap: 1.6, msaa: 2, dof: 1, spray: true,  envMap: true,  propDensity: 0.85, fogFar: 190, bloom: 0.16, smaa: false, fringe: 0.0008, bloomScale: 0.26, surgeDetail: 'full', outline: 0.85 },
    low:    { crowdFar: 100, shadows: false, shadowMap: 256,  pixelRatioCap: 1.0,  phoneRatioCap: 1.1, msaa: 0, dof: 0, spray: false, envMap: false, propDensity: 0.65, fogFar: 155, bloom: 0.0,  smaa: false, fringe: 0.0,    bloomScale: 0.20, surgeDetail: 'lite', outline: 0.8 }
  },
  perf: {
    lowFpsThreshold: 44,      // sustained below this -> step quality down once
    lowFpsSeconds: 2.5,
    poolWarnSize: 400
  }
};

/** Beats of the Harborline district, in route order. Distances in metres. */
export const BEATS = [
  { id: 'market',  name: 'Lahore Railway Yard',   from: 0,    bandCap: 2 },
  { id: 'flooded', name: 'Old Lahore & Anarkali', from: 220,  bandCap: 3 },
  { id: 'viaduct', name: 'Canal & Mall Road',     from: 480,  bandCap: 4 },
  { id: 'seawall', name: 'Metro Boulevard',       from: 760,  bandCap: 4 },
  { id: 'surge',   name: 'Food Street Night',     from: 1060, bandCap: 4 }
];

export function beatForDistance(m) {
  let b = BEATS[0];
  for (const x of BEATS) if (m >= x.from) b = x;
  // After the surge set piece the route loops back through the districts, but
  // keeps the raised service road dressing: cycle the later beats only.
  if (m >= 1900) {
    const cycle = ['viaduct', 'seawall', 'surge', 'flooded'];
    const i = Math.floor((m - 1900) / 420) % cycle.length;
    b = BEATS.find((x) => x.id === cycle[i]);
  }
  return b;
}

export function bandForDistance(m, beat) {
  let band = 0;
  for (const d of CONFIG.track.difficultyBands) if (m >= d.from) band = d.band;
  return Math.min(band, beat ? beat.bandCap : band);
}
