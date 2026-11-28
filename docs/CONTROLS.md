# Controls

## Touch (phone — the primary target)

| Gesture | Action |
| --- | --- |
| Swipe left / right | Change lane |
| Swipe up | Jump |
| Swipe down | Slide |
| Tap | Jump (discoverable one-thumb shortcut) |
| Pause button (top right) | Pause |
| **DASH button (bottom right)** | **Fire a banked Courier Dash** |

A swipe fires as soon as it passes the distance threshold — you do not have to
lift your finger. One gesture produces exactly one action, and extra fingers are
ignored, so a two-finger grab cannot double a lane change.

**Accessibility alternative:** Settings → *Tap zones instead of swipes* splits
the screen into regions — top third jumps, bottom band slides, left/right halves
change lane. Useful for limited mobility and for playing with the phone in a
mount.

**Swipe sensitivity** is adjustable in Settings (10 = twitchy, 90 = deliberate).

## Keyboard (desktop and editor testing)

| Key | Action |
| --- | --- |
| `←` / `A` | Lane left |
| `→` / `D` | Lane right |
| `↑` / `W` / `Space` | Jump (hold for a full-height jump, tap for a short hop) |
| `↓` / `S` / `Left Shift` | Slide |
| `E` / `Q` / `F` | Fire a banked Courier Dash |
| `P` / `Esc` | Pause |

## Gamepad

Left stick or D-pad for lanes and jump/slide; **A** jumps, **B** slides, **X**
or **RT** fires a banked Dash, **Start** pauses. Deadzone is 0.45.

## Obstacle language

The game teaches one idea at a time and only then combines taught ideas.

| You see | You do |
| --- | --- |
| Tall solid mass (crates, sandbags, works barrier) with black/amber chevrons | **Change lane** — never jumpable |
| Knee-height slab with a bright amber cap | **Jump** |
| Horizontal bar at head height with amber lamps | **Slide** |
| Missing deck with amber edge markers | **Jump** |
| Tram with flashing amber lamps, warned a row early | **Change lane** |
| Floating sea-glass capsule | Collect for score |

Hazards are distinguished by **shape first**; Settings → *High-contrast hazards*
additionally recolours them for colour-vision needs.

## The Surge — why you are running

A storm front is behind you from the first second of every run. It is shown two
ways: the **SURGE** meter under the HUD (full = comfortable cushion, empty =
about to be taken, with the gap in metres beside it), and in the world itself —
dark water washing forward across the road at the bottom of the screen, a
curling crest arcing in overhead, and debris overtaking you down both sides.

| What you do | What the Surge does |
| --- | --- |
| Collect a capsule | falls back 0.45 m |
| Clean near miss | falls back 0.8 m |
| Take the risk route at a fork | falls back 6 m |
| Grab a Courier Dash | falls back 16 m, and you outrun it while dashing |
| Stumble | **gains 6.5 m** |
| Nothing | gains 0.45 m/s at the start, up to 1.25 m/s past ~1,800 m |

Your cushion caps at 44 m, and it does not start closing for the first 3.5
seconds of a run. Running the capsule line well is almost enough to hold it
forever — near misses and risk routes are what actually buy you ground. If it
reaches you, the run ends.

## Power-ups

Four, found on the track only, never bought. Each is a distinct **shape** first
so they read apart at speed and for colour-vision needs.

| Shape | Name | Effect |
| --- | --- | --- |
| Ring | Capsule Magnet | Pulls capsules within 7.5 m to you, for 8 s |
| Shell (octahedron) | Storm Shield | Absorbs one hit that would end the run; stacks to two |
| Arrow (cone) | Courier Dash | **Banks a charge — it does not fire itself.** Press the DASH button (or `E`) to spend it: 4.5 s of extra speed, smashes through hazards, and pushes the Surge back 16 m. Hold up to 2. |
| Cluster | Double Capsule | Everything scores double for 11 s |

The Dash smashes lane blockers, barriers, bars and trams — but **not** a gap in
the deck. You still have to jump those.

### Why the Dash is banked

The other three apply themselves because their value does not depend on timing
— a magnet is a magnet whenever it lands. The Dash is the opposite: it is worth
most in a dense stretch or with the Reclaimer on your heels, and firing it
wherever the pickup happened to sit wastes it. Design writing on runners makes
the same point about invincibility-style power-ups — they are best saved for
dense or unpredictable sections — so holding it and choosing the moment turns
it from something that happens *to* you into a decision.

Two practical rules fall out of that: charges cap at **2**, so it stays scarce,
and a second press during an active Dash is **refused** rather than burning the
other charge on the same stretch of track.

## Capsules

Capsules are laid along a line the game knows is runnable: the same solver that
proves a segment is fair places the trail on that route, arcing it over
anything you have to jump. Following the capsules is therefore also the way to
learn the lane. Risk-route segments carry a second, denser trail.

## Forks

Every fifth segment is a fork gantry: **one calm chevron on the left = safe
route**, **three urgent chevrons on the right = risk route**. Whichever lane you
are in when you cross the line decides it — left or centre lane takes the safe
route, right lane takes the risk route. The risk route pays roughly 2x and runs
denser authored patterns for three segments.

## Forgiveness rules

- **Input buffer (160 ms):** an action that arrives slightly too early still
  fires when it becomes legal.
- **Coyote time (100 ms):** a jump just after leaving the deck still works.
- **Stumble, not death:** clipping a low barrier or an overhead bar costs speed
  and a short stumble. A second hit during that stumble, a lane blocker, a tram
  or a fall ends the run.
- **Slide cancel:** swiping up during a slide converts it into a jump
  immediately, and the slide clearance is dropped the same frame — responsive,
  never a free pass.
