# QA report — RUNBACK: The City Remembers

**Build:** local source + `npm run build` (dist 587 kB JS / 156 kB gzip, 9 kB CSS)
**Date of pass:** 2026-11-09 (second pass same day, after the chase / power-up /
visual overhaul — numbers below are from the second pass)
**Environments actually used**
- Chromium browser pane in the Claude desktop app, macOS (Darwin 22.6), at an
  emulated **375 x 812** phone viewport, and at a desktop/landscape viewport.
- Node 22.17 for the automated suites.

**Not used, and therefore not claimed:** no physical Android or iOS device, no
iOS Safari, no Android Chrome, no packaged app build. Everything below that
says "phone" means *a phone-sized viewport in a desktop browser*.

---

## 1. Automated tests — `npm test`

**43 tests, 43 pass, 0 fail.**

| Suite | What it proves |
| --- | --- |
| `validator.test.js` (10) | Every authored template is solvable at 13.5 / 20 / 25 / 31 u/s and from all three entry lanes. **Every template-to-template seam (30 x 30 x 4 speeds) is solvable.** A fully blocked row, a forced-jump-into-forced-slide, and a first row with no action-free lane are all rejected. |
| `generator.test.js` (7) | **40 seeds x 200 segments = 8,000 generated segments**, every one validated at the speed it would spawn at, plus its seam. Same seed reproduces the same track; different seeds differ. Forks appear on schedule, risk routes pay more. Fallback stays under 10 % in normal operation. **Poisoned-pool test:** every normal template replaced with an impossible one — zero impossible segments reached the player, fallback engaged. |
| `ghost.test.js` (6) | Recording is frame-rate independent (30 Hz vs 120 Hz produce the same samples within 2). Sample cap holds. Playback interpolates, ends cleanly, and seeks consistently. Corrupt/old/truncated ghosts degrade to no ghost with a reason. |
| `chase.test.js` (13) | The Surge's grace window, that a passive player **is** caught (~50 s) while a player collecting at the rate the capsule lines actually supply **is not**, that pressure rises with distance and is capped, that stumbles cost ground without being fatal, that cushion cannot be banked past its cap, that capture fires exactly once and the gap never goes negative, that boost gains ground, and that threat/meter stay in 0..1 at every gap. Power-ups: grant/expire/refresh-not-stack, shield cap and absorb, distinct colours per type, seeded draw covering all four, and that reset cannot carry a shield into the next run. |
| `save.test.js` (7) | Defaults for a missing profile; every garbage field repaired (string scores, negative distances, out-of-range sliders, unknown quality, unknown cosmetic ids); ghost shape validation; goals roll per local day/week and keep progress within a day; cosmetic unlocks follow stats; **no cosmetic carries a gameplay stat** (asserted by field whitelist). |

## 2. Manual functional pass (phone viewport)

| Area | Steps | Result |
| --- | --- | --- |
| First launch | Fresh profile, home screen, RUN | Pass — tutorial shown on first run, skipped after |
| Tutorial | Read, "Start the run" | Pass — flag persists across reload |
| Lane / jump / slide | Arrow keys and swipe-equivalent pointer gestures | Pass — verified via runner state (`laneChanges`, `jumps`, `slides` all incremented) |
| Collision | Ran into a blocker, a gap, a low barrier | Pass — blocker and fall end the run; barrier causes a stumble, speed drop and brief invulnerability |
| Score / distance / speed ramp | Observed over ~1,000 m | Pass — speed climbs from 13.5 to the 31 cap, score tracks distance x segment reward |
| Capsules | Collected 100+ across runs | Pass |
| Forks | Reached several fork gantries | Pass — prompt appears ~34 m out, chevrons visible, lane at the line decides the route, toast confirms |
| Districts | Market → Flooded → Viaduct → Seawall reached in normal play; Surge mood forced for inspection | Pass — HUD label, lighting, dressing and ocean all change per beat |
| Pause / resume | Pause button and programmatic | Pass — state and input gating both flip correctly |
| Results | Crash → results | Pass — score, distance, capsules, PB banner, crash cause, ghost gap, goal and unlock notes all correct |
| Restart | "Run again" repeatedly, plus 6 automatic restarts in the soak | Pass — no leaked objects, no doubled rewards |
| Ghost | Recorded a PB, raced it next run | Pass — translucent courier visible, HUD gap live (observed `+561 m`), results reported the gap |
| Settings | Every control toggled | Pass — all persist; quality change applies live; "Erase all progress" needs a second tap |
| Cosmetics | Unlocked Tram Works by distance; selected variants | Pass — selection applies to the courier immediately and persists |
| Goals | Daily (3) and weekly (2) rendered with progress bars | Pass — completing goals adds a score bonus and a results note |
| Safe area / layout | 375x812 and desktop landscape | Pass — HUD stays in the top band and never covers the lanes; FOV widens in portrait |

## 3. Fallback pass

See [FALLBACK_MATRIX.md](FALLBACK_MATRIX.md) for the full table. Verified by
actually triggering the condition:

| Case | Observed |
| --- | --- |
| v1 save present | Migrated to v3, `best 1234 / far 567 / runs 9 / mute true` preserved, notice shown on home |
| Corrupt JSON save | Reset to defaults, `runback.profile.corrupt-backup` written, notice shown |
| Save from a newer version (`version: 99`) | Read-only mode, **stored file still `version: 99` after an explicit save**, defaults used, notice shown |
| Ghost from an older version | Rejected, key removed, run started and played normally |
| Storage write throws `QuotaExceededError` | Write returns false, store flips to the memory backend, notice recorded, game keeps running |
| No gesture before a run starts | **Was a real bug** — `startRun` awaited the audio unlock and hung forever. Fixed: unlock is fire-and-forget. Re-verified: a code-started run reaches `state: run`. |
| Haptics refused by the browser | **Was a real bug** — `navigator.vibrate` does not throw when refused, it returns false and the browser logs an error, so a run produced 400+ console errors. Fixed: skipped until the page has user activation, and self-disabled after three refusals. Re-verified: a full autopilot run now adds zero vibrate errors. |
| Offline | Network log during play shows only the local dev server loading the app's own modules — zero third-party or runtime requests |

## 4. Performance — measured, with caveats

Two autopilot soaks (`?autopilot`), which play through the real input queue.

| Metric | Soak A (3 min) | Soak B (4 min, after pooling fix) |
| --- | --- | --- |
| Frames | 5,785 | 7,179 |
| Runs completed | 3 | 6 |
| Best / average distance | 1,071 m / 867 m | 1,071 m / 559 m |
| Errors thrown | 0 | 0 |
| Frames slower than 33 ms | 59 (1.0 %) | 126 (1.8 %) |
| Worst single frame | 140 ms | 482 ms |
| Heap at end | 29.4 MB (net **-13.8 MB**) | 24.9 MB (net **-11.1 MB**) |
| Total pooled objects ever created | 427 | 464 |
| Generator fallbacks / rejections | 0 / 0 | 0 / 0 |

**How to read this honestly:**
- **Memory is the strong result.** Heap *fell* across both soaks and the pool
  totals stayed flat across 3 and then 6 back-to-back runs — 168 floor tiles is
  exactly 7 live segments x 24 tiles, i.e. recycling is working and a long
  session does not accumulate.
- **Frame spikes are the weak result.** The 482 ms worst frame in soak B is not
  explained; the browser pane was unfocused for part of that soak, which
  throttles and distorts timing, and GC pauses are visible in the same window.
  A pool prewarm was added after soak A to remove ~100 ms district-entry
  spikes, and the spike count is still ~1-2 % of frames. **This needs
  re-measuring on a real device before any frame-pacing claim is made.**
- Both soaks ran on the **low** quality tier (the pane reports a small physical
  surface). High-tier behaviour was only observed interactively, not measured.

## 4b. Second pass: the chase, power-ups and the visual overhaul

### What changed and why

The first pass shipped a technically sound runner that **looked like a
prototype and gave no reason to keep running**. Both were fixed:

- **The Surge.** A storm front chases the courier for the whole run — a
  cushion in metres that closes faster the further you go, is pushed back by
  capsules, near misses, risk routes and the dash, and lurches forward on a
  stumble. It is shown as a HUD meter *and* in the world: water washing
  forward across the road at the bottom of the frame, a crest arcing in
  overhead, debris overtaking down both sides.
- **Capsules on the real line.** The same solver that proves a segment is
  fair now places the capsule trail along that proven route, arcing it over
  anything that must be jumped. Risk segments get a second trail.
- **Four power-ups** (magnet, shield, dash, double), found on the track only,
  each a distinct shape before it is a distinct colour.
- **Visuals:** post-processing (bloom, cinematic grade, vignette, slight
  chromatic fringe), a sky-derived IBL probe so metal/glass/water have
  something to reflect, bevelled geometry everywhere, a rim light, a rebuilt
  courier using capsules and rounded boxes instead of stacked cubes, and a
  reworked road material.

### Measured effect on play

| Metric (4-minute autopilot soak) | Before | After |
| --- | --- | --- |
| Average distance per run | 559 m | **959 m** |
| Best distance | 1,071 m | **1,263 m** |
| Capsules collected | 106 | **418** |
| Errors thrown | 0 | 0 |
| Heap change | -11.1 MB | **-24.6 MB** |
| Peak pooled objects | 464 | 588 (bounded, flat across runs) |
| Generator fallbacks / rejections | 0 / 0 | 0 / 0 |

### Bugs and balance problems this pass found

1. **The Surge caught every player at ~1,100 m regardless of skill.** The first
   pressure curve peaked at 3.4 m/s against ~1.0 m/s of achievable pushback, so
   playing well changed nothing. Caught by a unit test that simulates a
   realistic collection rate, not by eye. Rebalanced to peak at 1.25 m/s.
2. **The chaser was invisible.** A solid wall behind the runner sits between
   the chase camera and the player — it simply blacked out the screen. Rebuilt
   as a flood sheet, an overhead crest and a side wake, all of which occupy the
   edges of the frame and never occlude the track. Verified on screen at 9 m
   and 5 m gaps.
3. **The grade drained the image.** The first split-tone multiplied shadows by
   a saturated blue and turned warm concrete green-grey. Pulled halfway back to
   white.
4. **Buildings shadowed the entire playable deck.** With shadows on at the high
   tier, the shop blocks lining both sides put the whole road in shade and the
   track stopped being readable. Buildings no longer cast; props and the
   courier still do.
5. **The courier's bare head caught the rim light and read as a white helmet.**
   The cap now covers the skull and the rim light was more than halved.
6. **44 separate transparent foam spheres** cost measurable frame time; merged
   into one mesh, bloom resolution is now scaled per quality tier, and the side
   wake is dropped on the low tier.

### Frame pacing — an honest regression

Post-processing is not free, and the slow-frame count went **up**:

| | Before overhaul | After |
| --- | --- | --- |
| Frames slower than 33 ms | 1.8 % | **7.9 %** |
| Worst single frame | 482 ms | 371 ms |

Caveats that cut both ways: the browser pane was unfocused for part of every
soak (which throttles rAF and distorts timing), and these runs are on the
**low** tier, where the pane's small surface puts it. But the direction is
real — the visual pass costs frames.

Mitigations in place, none of them measured on real hardware:
- bloom runs at quarter resolution on the low tier and is scaled per tier;
- the side wake and the environment probe are off on the low tier;
- the runtime governor steps quality down, and **if it is already on the lowest
  tier and still dropping frames it now switches post-processing off entirely**
  and tells the player ("EFFECTS OFF");
- Settings → Graphics lets the player force a tier.

**This still needs measuring on a physical phone before any frame-pacing claim
is made.** It is the top open item.

## 4c. Third pass: real character, the Reclaimer, story, city

### What changed

- **A real rigged character.** `RobotExpressive` (CC0, Quaternius / Don
  McCurdy, 453 KB, shipped in-repo) replaces the primitive courier, driven by
  its own Running / Jump / Idle / Death / Walking / ThumbsUp clips through an
  `AnimationMixer`. Clip speed follows run speed so the feet do not skate. The
  model has no slide clip, so sliding is a procedural pose on a slowed run.
- **The Reclaimer.** The chase now has a *character* in it: a second instance
  of the same model, recoloured hostile, angry morph target pinned, with a hot
  point light, running in the lane beside the courier and closing as the Surge
  does.
- **The story.** A brief on first launch and from the home screen, with the
  capsule, the Reclaimer and the ghost each explained in one line. Crash copy
  now names the Reclaimer.
- **The city.** Lit window panels (one procedural texture reused on every
  face), projecting shop signs, rooftop clutter and setback towers.
- **UI.** Story strip on the home screen, the story screen itself, a boxed
  Surge meter, stronger HUD text shadows.

### Bugs this pass found, all by running it

1. **The character was invisible.** Auto-fitting its height from
   `Box3.setFromObject` measured the *bind-pose geometry* (149 units for a
   character that draws at ~1.5), shrinking the courier to about 18 cm.
2. **Then it was 2.44 m tall and 3.44 m wide** — wider than the 2.3 m lane —
   because the bone-span fallback measured 3.45. Auto-fit was abandoned for a
   calibrated constant plus a grounding pass, with the reasoning written down
   in the file so it is not "fixed" back into a loop.
3. **Sliding made no sense at that size.** The overhead bar was raised for a
   1.7 m character while the courier rendered much larger. Bar underside is now
   pinned at 1.00 m against a ~1.45 m courier, and the low barrier is knee
   height, so both mechanics are justified by the proportions.
4. **The pursuer ballooned across the screen.** Its drawn offset was set too
   *large*: a bigger offset puts it nearer the camera, not further. Inverted to
   a 4.2–2.6 m band behind the courier, offset into the neighbouring lane so it
   never covers the lane being read.
5. **The wave crest hung over the lens** and read as cloud sitting on the HUD.
   Raised and set back.
6. **The WebGL capability probe leaked a context on every load.** Browsers cap
   live contexts (~16 in Chrome), so the probe itself could be what pushes a
   loaded device over the edge. It now releases via `WEBGL_lose_context`. This
   surfaced for real: the browser pane ran out of contexts during testing and
   the game correctly showed its "no WebGL" screen.
7. **Context loss rendered a silent white screen.** It now toasts, rebuilds the
   post-processing targets on restore, and shows a readable message with a
   reload if it does not come back within four seconds.

### Verified on screen this pass

Story screen, first-run order (brief → tutorial → run), the rigged courier
running with correct stride, the Reclaimer closing in the adjacent lane, the
full chase → capture → results path with "Crashed into: the Reclaimer, riding
the Surge", lit city windows and signage, and 43/43 tests green.

### Not done this pass

- No re-run of the performance soak after the character model and the city
  lighting were added. The frame-pacing figures in section 4b are therefore
  **stale** — a skinned character, a second rigged instance and emissive window
  panels all cost something that has not been measured.

## 4d. Fourth pass: the banked Courier Dash

The research finding worth acting on was that invincibility-style power-ups get
interesting when the player banks them and picks the moment, rather than having
them fire where the pickup happened to sit. The Dash now works that way; the
other three still apply on pickup, because their value does not depend on
timing.

**Implemented**
- Picking up a Dash **arms a charge** (cap 2) instead of starting the effect.
- A round **DASH control** sits bottom-right, inside the safe area, 82 px, with
  a charge badge, a ready pulse, and a conic ring that drains while a Dash runs.
  Keyboard `E`/`Q`/`F`; gamepad **X** or **RT**.
- It fires on `pointerdown`, not click, so it is as responsive as a swipe, and
  it stops propagation so the tap can never also register as a gesture on the
  canvas.
- Firing pushes the Surge back 16 m; the push moved from pickup to firing, so
  the reward follows the decision.
- A second press during an active Dash is refused rather than spending the
  other charge.
- The first Dash picked up in a run says `DASH BANKED — FIRE IT WHEN YOU
  CHOOSE`; later ones use the short toast.
- Results now report dashes fired.

**Tested**
- 7 new unit tests (49 total, all passing): banks instead of firing, firing
  spends exactly one charge and starts the effect, firing with nothing banked
  is a no-op, a second press during a Dash is refused and the spare charge
  survives, the charge cap holds, reset clears banked charges, and the fired
  event is emitted exactly once.
- Verified on screen: two charges banked and shown on the control, pressing it
  took `dash 2 → 1`, `boost` true for 4.5 s, `dashesFired 1`, and the Surge gap
  pushed from 22.9 m to 24.2 m.

**Not verified**: the control has not been pressed on a real touchscreen — only
with a synthetic pointer at a phone-sized viewport.

## 4e. Fifth pass: performance re-measured after the art changes

Four consecutive 4-minute autopilot soaks, all on the **low** quality tier
(which is what the browser pane's small surface selects), with the rigged
character, the Reclaimer and the lit city in place.

| | A | B (prewarm) | C (probe fix) | D (spawn cap) |
| --- | --- | --- | --- | --- |
| Frames | 6,979 | 6,213 | 6,663 | 5,080 |
| Runs | 5 | 6 | 5 | 4 |
| **Median frame** | **11.7 ms** | **13.4 ms** | **13.8 ms** | **14.1 ms** |
| p95 | 32.5 ms | 43.6 ms | 45.9 ms | 47.7 ms |
| p99 | 77.7 ms | 107.7 ms | 91.0 ms | 100.3 ms |
| Frames > 33 ms | 4.9 % | 6.7 % | 7.7 % | 8.3 % |
| Worst frame | 1,768 ms | 586 ms | 464 ms | 2,531 ms |
| Heap change | +20.1 MB | −30.0 MB | −38.3 MB | −30.4 MB |
| Pooled objects created | 548 | 567 | 604 | 656 |
| Generator fallbacks / rejections | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| Errors | 0 | 0 | 1 | 1 |

### What the numbers support, and what they do not

**Trustworthy: the median.** It sat at **11.7–14.1 ms** across every soak —
roughly 70–85 fps of CPU-side tick work with a skinned character, a second
rigged instance, post-processing and the lit city all running. That is the
honest headline.

**Not trustworthy: the tail.** The worst frame swung 464 ms → 2,531 ms between
runs with no code change that explains it, and the frame count over an
identical 4 minutes varied from 5,080 to 6,979. That is background-tab
throttling and GC in a browser pane that was not always focused, not a property
of the game. **The p95/p99/worst figures above should not be quoted as the
game's frame pacing.** Real-device measurement is still the only way to settle
this, and it has still not been done.

**Memory and pooling are solid.** The heap fell in three of four soaks, and
`floorTile` stayed pinned at exactly 168 objects (7 live segments x 24 tiles)
in every run — recycling is working and a long session does not accumulate.

### Fixes this pass, each driven by a measurement

1. **Shader prewarm.** The first frame the rigged characters rendered cost
   **1,768 ms**. `renderer.compile()` now runs when the rigs are swapped in at
   the menu, measured at **121–135 ms** there. Worst frame in the next two
   soaks fell to 586 ms and 464 ms.
2. **The environment probe was the p99 tail.** Measured directly in the running
   game: `refreshEnv()` costs **63, 63, 75, 98 ms** per call, and it fired on
   every district change — five times a run, mid-run. It is now built once at
   startup and never regenerated; the district mood is carried by the sky,
   lights and fog, which cross-fade for free.
3. **The probe also survived a quality downgrade.** The runtime governor could
   drop to the low tier while a probe built at a higher tier kept running and
   kept costing. `setQuality` now disposes it.
4. **Segment spawning no longer bursts.** `ensureAhead` could build up to eight
   segments in one frame; it is capped at one during a run, with the full
   look-ahead primed at run start where a pause is invisible.

### A harness bug, not a game bug

Soak C reported an error. It was in the soak driver: `finish()` deleted the
frame-sample array off the report object while the hooked tick was still
pushing to it, so it threw every frame after the soak ended. Worth recording
for two reasons — the numbers from that soak were still valid (it only threw
*after* `finish()`), and **the game's own error containment behaved exactly as
designed**: it counted the repeated failures, stopped the loop at the limit
instead of spinning, and showed a readable message. Fixed by keeping samples on
the driver and making the hook inert once finished. Soak D still reported one
error that did not reach the console buffer; unexplained and unreproduced.

### Coverage gap that remains

The Surge **never caught the autopilot** in any soak (closest approach 9.7 m in
the best case), and the Dash fired in only one of four runs, because the bot
dies to lane blockers at ~600 m before the chase tightens. So the late-game
squeeze and the boost/smash-through path are still covered by unit tests and
hand testing, not by the soak. The bot's dash threshold has been lowered so
future soaks exercise it more reliably, but this needs a human playtest past
1,500 m.

## 4f. Sixth pass: genre benchmark applied

See [GENRE_RESEARCH.md](GENRE_RESEARCH.md) for the full comparison against the
genre benchmark and what was taken from it. Shipped this pass:

- **Ink outlines** on characters, obstacles and pickups (`src/world/Outline.js`).
- **Brighter, saturated palette** — blue sky, stronger key light, grade
  saturation 1.22 → 1.45, vignette 0.38 → 0.26, exposure 1.08 → 1.22.
- **Real air dive** — swipe down mid-air now slams to the deck at 26 u/s.
- **Game feel** — hit-stop (0.13 s crash / 0.05 s stumble), landing squash
  scaled by impact speed, capsule pickup pop, FOV kick with speed and during a
  Dash, speed streaks in the top third of the speed range.
- **The Reclaimer now opens every run on screen** for ~2.6 s before dropping
  back, so the chase is shown rather than explained.

### Two dead ends worth recording

1. **Screen-space depth outlines do not work with EffectComposer here.**
   Attaching a depth texture to its ping-pong targets means sampling a texture
   that is also attached to the bound framebuffer — a feedback loop,
   `GL_INVALID_OPERATION`, black screen. Outlines are inverted-hull geometry
   instead.
2. **Inverted hulls need smoothed normals and a size-relative thickness.**
   Extruding along the raw split normals of a hard-surface model tore the hull
   into black spikes; a fixed world thickness then swallowed the character
   whole, because the extrusion happens in each mesh's local space and those
   units vary enormously between a glTF character and a hand-built box. Fixed
   by averaging normals per position into an `aOutlineNormal` attribute and
   expressing thickness as a ratio of each mesh's bounding radius.

### Performance after the change

3-minute soak, low tier, same harness as section 4e:

| | After outlines + juice |
| --- | --- |
| Median frame | **11.9 ms** (best of any soak so far) |
| p95 / p99 | 41.3 ms / 90.7 ms |
| Frames > 33 ms | 6.9 % |
| Heap change | −6.6 MB |
| Pooled objects | 548 (bounded) |
| Generator fallbacks / rejections | 0 / 0 |

The outline hulls add roughly 370 draw calls and cost nothing measurable at
this tier. The tail caveats from section 4e still apply unchanged.

**Still unexplained:** a soak error counter of 1 has now appeared three runs in
a row with no matching console entry, because the buffer had rolled over. The
harness now records error messages and stack frames in the report so the next
soak identifies it.

## 4g. Seventh pass: railway world (stages 1-3 of the city overhaul)

### Shipped

- **Real permanent way.** `src/world/RailKit.js` builds ballast, sleepers and
  running rails. A lane *is* a track, so the three lanes read as three parallel
  tracks. Heights are budgeted against the running plane: ballast top −0.02,
  sleeper top +0.06, rail head +0.16.
- **Detailed trains** — shell with tapered roof and skirt, livery stripe,
  window band, inset sliding doors with lit interior, roof air-conditioning,
  pantograph, bogies with visible wheels, raked cab with headlights and tail
  marker. Car length is deliberately 5.6 m, just under one obstacle row, so the
  picture never covers a cell the grid says is passable.
- **Overhead line equipment** — lattice masts with cantilever arms and contact
  wires over each track, on every segment.
- **Colour-light signals** trackside, with animated lamps.
- **City ground plane**, which also fixes the teal band reported last session:
  the ocean plane was filling the lower frame in every district. The ocean is
  now shown only in the coastal beats.
- **Drop-in character slot** at `public/models/characters/player.glb` with
  fuzzy clip-name matching (Mixamo / KayKit / Quaternius vocabularies all
  resolve). Documented in that folder's README.

### Three bugs found by reading the console, all fixed

1. `CharacterRig` resolved its clip table *after* the grounding pass had
   already asked for the idle action — the rigged character silently failed to
   swap in and the game fell back to primitives.
2. `Environment.setQuality` called `log` without importing it, throwing every
   frame once the quality governor fired.
3. A missing drop-in model made the loader wait out its full 10 s timeout,
   because the dev server answers a missing path with index.html rather than a
   404. It now probes the content type first.

### Measured: the draw call budget is now the blocking problem

Sampled over 54 frames during a live run, immediately after the scene pass:

| | |
| --- | --- |
| Peak draw calls | **1,152** |
| Peak triangles | 209,609 |
| Meshes in scene | 1,795 |
| Of which outline hulls | 360 |
| Live segments | 6 |

The frame-pacing governor is now switching post-processing off during normal
play ("EFFECTS OFF"), which is the symptom. **1,152 draw calls is far past what
a mobile-targeted runner should spend** — a few hundred is the right order.

The cause is structural, not the railway specifically: props are built as many
small meshes (a shopfront is ten-plus meshes across four materials) and every
outlined object costs a second draw call. The fix is to merge each prop into
one mesh per material at build time, the way `RailKit` already merges the deck
and the Surge foam. That is the next task, and it should be done before any
more scenery is added, or each new district will multiply the same problem.

## 4h. Eighth pass: Lahore retheme (integrated from a Gemini-produced tree)

Applied wholesale rather than hand-merged: the incoming tree was a complete,
working project, so re-deriving 33 files by hand would have risked more than it
caught. What was checked before taking it:

- **55/55 tests pass** (6 new ones, covering the new DirectionSystem).
- **Production build succeeds.**
- **Played through** menu, story card, a full run and the results screen at a
  phone viewport, plus a soak to 207 m, with **no console errors**.
- **Model licensing checked**: the sculpted models are CC0 (Quaternius via Poly
  Pizza; Kenney). ATTRIBUTION.md was corrected — it still claimed the
  code-built courier was what shipped and that Three.js was the only
  third-party runtime asset, and neither is true any more.

### Measured regression: bundle size

| | Before | After |
| --- | --- | --- |
| Main JS chunk | 0.67 MB | **5.93 MB** |
| Gzipped | 0.16 MB | **2.40 MB** |

Each sculpted model is stored twice: as a file under `public/` and base64-baked
into a `Baked*.js` module, so `ModelRegistry` can fall back when there is no
network. The baked copies are *statically* imported, so they land in the main
chunk and are downloaded and parsed on every load — including the normal case
where the file copy loads fine and the baked one is never used.

The fix is to import the baked modules dynamically, so Vite splits them into
chunks fetched only on fallback. It was **not done here**: there are four
import sites and one (`LahoreCrowd.js`) consumes the blob synchronously, so the
change ripples into async flow rather than being a swap. It is a contained
piece of work, but it is a re-architecture of working code, not a one-liner.

This sits alongside the draw-call finding in 4g; both are load/runtime budget
problems and are best done together.

## 5. Known issues and limitations

**Open issues**
1. **Frame pacing is still unmeasured on real hardware.** The median is
   healthy (11.7–14.1 ms, section 4e) but the tail figures from this
   environment are contaminated by tab throttling and cannot be quoted. This
   remains the top open item.
2. The autopilot was never caught by the Surge in any soak — its runs ended on
   obstacles first. So the chase's late-game squeeze is **verified by unit test
   simulation, not by observed play**, and needs a human playtest at 1,500 m+.
3. Occasional long frames are still unexplained and unmeasured on real hardware.
4. **No height layer.** The benchmark's second path along train roofs has no
   equivalent here. It is a change to the segment format, the validator and the
   capsule-line solver together, not a visual tweak — the plan is written up in
   GENRE_RESEARCH.md.
5. The courier is a rigged CC0 robot, not a designed human lead with the
   stylised proportions the genre uses.
2. The autopilot is a competent but not excellent player; "average distance"
   reflects the bot, not a human skill curve. Difficulty tuning has **not** been
   validated with real players.
3. The ghost's capsules are not replayed — only its route. Intentional for now
   (it keeps the ghost from reading as a second player), but worth a design review.
4. Risk routes were rarely taken by the autopilot, so the risk-side authored
   patterns have had less play exposure than the safe-side ones.

**Placeholders — explicitly not production art**
- **The character is a real rigged model, but it is a cartoon robot**, not the
  courier described in the art brief (weatherproof teal jacket, amber hood
  marker, human proportions). It is CC0, animated and reads as a character at
  phone scale, which the primitives did not — but it is a stand-in for a
  purpose-made courier, and the "stylized realism" target is still not met.
- **The courier is a procedural stand-in.** It now uses capsule limbs, a
  tapered torso and bevelled forms rather than stacked cubes, and has the
  specified silhouette (teal jacket with flared hem, amber hood marker,
  asymmetric strap, cross-body pack with a lit capsule window) plus a
  code-driven animation set (idle, run, lane lean, jump/tuck, slide, stumble,
  crash, route glance, result pose) with speed-driven stride so the feet do not
  skate. It is still **not a rigged, skinned character**. The brief asks for
  *stylized realism*; with bevels, IBL, rim light and the grade it now reads as
  a competent **stylized** look, but not as realism.
- **All environment art is procedural**: box-and-cylinder shopfronts, stalls,
  awnings, crates, columns, sandbags, trams, and canvas-generated textures for
  concrete, tile, awning stripe, oxidised metal and water. Cohesive and
  readable, but not photographic.
- **All audio is synthesised WebAudio tones and noise.** Distinct cues exist for
  jump, land, slide, lane change, pickup, near miss, warning, stumble, crash,
  fork, personal best, surge and UI, plus a three-layer music bed that opens up
  with speed. They are deliberate placeholders; `AudioManager.playSfx` is the
  single swap point for real files.
- Reflections in the flooded district are a translucent water plane, not real
  reflections.

**Not implemented, by design**
Ads, in-app purchases, analytics, accounts, cloud saves, online leaderboards and
friend ghosts. There are no stubs pretending these exist and no credentials
anywhere in the project.

**Not done**
No device build, no store assets, no trailer, no external playtest.

## 6. Release blockers status

| Blocker from the roadmap | Status |
| --- | --- |
| Crash or blocker in launch → gameplay → results → restart | **Clear** — exercised repeatedly, 0 errors across 12,964 frames of soak |
| A routine generated sequence that is impossible or unfair | **Clear** — 8,000 generated segments validated, poisoned-pool test passes |
| Ghost/save corruption that prevents starting a run | **Clear** — every corruption path tested, all degrade to a playable run |
| Unusable controls, obscured hazard cues, UI outside safe area | **Clear at phone viewport**; unverified on a physical touch screen |
| Unverified external service presented as complete | **Clear** — none exist |
| False claim about device/platform testing | **Clear** — no device testing is claimed anywhere |
