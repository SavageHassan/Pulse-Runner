# Architecture notes

## Responsibility split

```
main.js            bootstrap, WebGL capability check, frame loop, error containment
core/Config.js     every tunable: speeds, jump arc, lane timing, bands, quality tiers
core/SaveStore.js  versioned local save, migration, sanitising, ghost blob I/O
core/Pool.js       generic pool; nothing recurring is allocated during a run
core/Rng.js        mulberry32 — the same seed reproduces the same track
input/             gestures/keys/pad -> one action queue with a fairness buffer
game/Generator.js  picks authored templates by beat + band, schedules forks
game/validator.js  proves a pattern is solvable with the real movement constants
game/Track.js      streams and recycles segments, owns collision data
game/Runner.js     movement state machine and collision resolution
game/Ghost.js      record/replay of the personal-best route
game/Game.js       state machine, camera, scoring, lifecycle, perf governor
world/             materials, modular kit, courier, sky/weather/ocean
ui/                DOM screens + HUD, i18n table
```

Gameplay never imports UI; UI never imports gameplay. They meet on the
`EventBus` and through explicit calls in `Game`.

## The thing worth understanding: validation

The generator does not trust the authored content, and it does not trust
itself. `validator.js` runs a forward reachability search over a segment's
obstacle rows using the **actual** movement constants — jump airtime derived
from `jumpVelocity`/`gravity`, slide duration, and how many lanes can be
crossed in the time between two rows at the current speed.

Because the search uses the same numbers the `Runner` uses, "solvable" means
solvable by the player, not by eye. It is deliberately conservative (row
granularity, no mid-air slide cancels), so anything it accepts has margin.

Every candidate is validated **at the speed the player will actually be
travelling**, and the seam with the previous segment is validated too. Anything
that fails is dropped; if nothing passes, an obstacle-free fallback segment is
used. A unit test poisons the entire template pool with impossible patterns and
asserts that none of them ever reach the player.

This is also why collision uses the authored row grid rather than mesh
bounding boxes: what the validator proves and what the collision code checks
are the same data, so they cannot drift apart.

## Ghost determinism

Samples are taken on a fixed 20 Hz clock, not per frame, so a 30 Hz phone and a
120 Hz desktop record comparable data. Playback is time-indexed and
interpolated: at run time *t* the ghost is drawn where the best run was at the
same *t*, which makes the on-screen gap a direct read of "am I beating my
best". The ghost is never consulted for collision, score or generation, so any
problem with ghost data can only mean "no ghost this run".

## Performance approach

- One pool per recurring object kind; a long run allocates nothing steady-state.
- Obstacle variants per district live as hidden children of one pooled object,
  so a pooled blocker can serve any beat without rebuilding geometry.
- Geometry is cached by dimensions and shared; materials are built once.
- Weather is a single additive point cloud; the ocean is a 24x24 grid displaced
  on the CPU; the skyline is two scrolling rows reused forever.
- Three quality tiers (shadow map size, pixel-ratio cap, spray, prop density,
  fog distance), auto-selected from device signals and stepped down by a
  runtime governor if frame pacing stays below 42 fps for 4 seconds.

## Adding content

A new segment is one entry in `src/game/segments.js`: an id, the beats and
difficulty bands it belongs to, and eight rows of three characters. The test
suite will immediately check it is solvable at every speed and that it seams
cleanly with every other template. A new district is a beat entry in
`Config.js`, a mood in `Environment.setBeat`, and dressing in `Track._dress`.

## Replacing the placeholder art

`Courier` exposes `update(dt, state)` with named states (`run`, `air`, `slide`,
`stumble`, `crash`, `glance`, `pose`, `idle`). Swapping in a rigged GLTF model
means matching that contract and nothing else. Likewise `AudioManager.playSfx`
is the single call site for every effect, so moving from synthesised tones to
audio files touches one function.
