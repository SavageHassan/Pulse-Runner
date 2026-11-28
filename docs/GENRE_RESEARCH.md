# Genre research: what Subway Surfers does, and what RUNBACK took from it

Research pass on the genre benchmark, with each finding marked for what was
actually changed. Sources are listed at the bottom; most writing about this
game is blog or review material rather than developer documentation, so
anything presented as a number below is either from the game's own wiki or is
RUNBACK's own tuning, never an invented measurement of someone else's game.

## 1. Mechanics

| Benchmark behaviour | RUNBACK before | Status |
| --- | --- | --- |
| Three lanes — analyses call this the sweet spot: two gives no real choice, four or more is too much to read in a glance | Three lanes | Already matched |
| A **height layer**: train roofs form a second path above the ground | None — one ground plane | **Not done.** The biggest remaining mechanical gap; see below |
| **Air dive** — swipe down mid-air drops you instantly, introduced as a later-difficulty skill rather than taught up front | A weak downward nudge | **Done.** Swipe down in the air is now a real dive at 26 u/s |
| Moving hazards resolve their collision box **statically at the contact point** rather than being simulated | Collision already runs off the authored row grid | Already matched, for the same reason: predictability over simulation |
| Single-use crash protection you deploy before a risky stretch (hoverboard) | Shield power-up, automatic | Close enough; the banked Dash covers the "deploy before a dense stretch" decision |
| Revive after a crash by spending currency or watching an ad | None | **Deliberately not done** — there is no currency and no ads |

### The height layer, and why it is not in yet

Running on roofs is not a visual feature, it is a second axis in the level
format. It would need: a Y coordinate in the segment grid, ramps on and off,
the validator extended to prove routes across two heights, collision aware of
"standing on" versus "hitting", and the capsule-line solver taught to path over
it. That is a change to the data format, the generator and the validator
together — a focused piece of work, not a tweak.

## 2. Visual direction

The benchmark's look is described as cartoon-inspired, with **bold outlines**
and **bright, saturated colours**, and it rotates its setting every few weeks
to keep things fresh.

RUNBACK's original brief asked for the opposite — "warm sun-faded concrete,
storm slate", stylised realism — and that is a large part of why it read as
drab on a phone. Two changes followed:

- **Ink outlines** (`src/world/Outline.js`). Inverted-hull outlines on the
  characters, obstacles and pickups: the things the player has to read. Not on
  buildings or ground, which would double the scene's draw calls for no
  gameplay benefit.
- **Brighter, more saturated palette.** Sky moved from grey-green to a real
  blue, sun and hemisphere light raised, grade saturation 1.22 → 1.45,
  vignette 0.38 → 0.26, exposure 1.08 → 1.22.

Honest caveat: the sources for "bold outlines, saturated colour" are fan sites
and review blogs, not the developer's art documentation. The direction is well
supported by looking at the game; the specific palette values here are
RUNBACK's own.

## 3. Character

Reported character design practice is colour-coded, high-contrast leads with
their own palettes so each reads clearly. RUNBACK already uses a rigged,
animated CC0 character with per-cosmetic palettes, and now carries an ink
outline, which is what makes a silhouette read at phone scale.

What is still different: the benchmark's cast are human characters with
exaggerated, stylised proportions. RUNBACK's courier is a chunky robot, which
is a stand-in, not a designed lead. See the QA report's placeholder list.

## 4. Features

| Benchmark | RUNBACK |
| --- | --- |
| 5 power-ups: 2x multiplier, coin magnet, jetpack, pogo stick, super sneakers | 4: magnet, shield, **banked Dash**, double score |
| Power-ups upgradeable with coins, +5 s per upgrade | Not present — no currency |
| Missions, daily and weekly objectives | Daily (3) and weekly (2) local goals |
| Character and board unlocks | 5 cosmetic couriers, earned by play |
| A pursuer who appears at the start and after a stumble | **Done.** The Reclaimer is now on screen for the opening ~2.6 s of every run before falling back |

## 5. Game feel

Common guidance: impact shake of ~0.1–0.3 s, squash and stretch on
takeoff/landing, a brief freeze ("hit-stop") so an impact registers, a pop when
a collectible is taken, and above all that **everything returns to rest** —
a permanent exaggeration stops reading as feedback.

Added this pass, all short and decaying:

| Effect | Value |
| --- | --- |
| Hit-stop on crash / stumble | 0.13 s / 0.05 s |
| Landing squash, scaled by impact speed | up to 0.22, decays at 7/s |
| Capsule pickup pop | 0.16 s scale-up before it disappears |
| FOV kick across the speed range / while dashing | +7° / +5° more |
| Speed streaks | open up in the top third of the speed range only |

Camera shake was already in and already decaying; it was left alone.

## Sources

- [Subway Surfers — Wikipedia](https://en.wikipedia.org/wiki/Subway_Surfers)
- [Subway Surfers Wiki — Power-Ups](https://subwaysurf.fandom.com/wiki/Power-Ups)
- [Endless Runners: Procedural Map Generation And Difficulty Curves](https://www.orcunnisli.com/post/2015/11/22/endless-runners-procedural-map-generation-and-difficulty-curves) — air control, static contact boxes for moving hazards
- [How to Make a Game Like Subway Surfers](https://www.tyrbo.ai/blog/how-to-make-a-game-like-subway-surfers) — three-lane reasoning, the roof layer
- [Subway Surfers Graphics](https://subwaysurfer.org/subway-surfers-graphics/) — bold outlines, saturated colour
- [Characters in Subway Surfers](https://www.8ration.com/blogs/characters-in-subway-surfers/) — colour-coded leads
- [Making a Game Feel "Juicy" with Simple Effects](https://itch.io/blog/1059831/making-a-game-feel-juicy-with-simple-effects) and [How to Make a Game Feel Juicy?](https://sites.google.com/view/game-dev-guide/home/construct/game-juice) — shake duration, squash and stretch, hit-stop, return to rest
