# Pulse Runner

A game by Disaster Gamer Studio.

## The story

The seawall failed at dawn and Harborline is going under street by street. You
are a courier unit carrying a memory capsule — who lived here, who is owed
what, where everyone went. The archive tower flooded an hour ago; this is the
only copy left.

Behind you a **Reclaimer** is running the same streets. It is a salvage unit
with simple orders: recover city property before the water does. The capsule is
city property. It does not tire and it does not stop at the water.

Your best previous run returns beside you as a translucent ghost — the city
remembering your route while you try to beat it.

---

A one-thumb, three-lane endless runner through **Harborline**, a coastal market
and seawall district under storm pressure. You are a courier carrying a memory
capsule, and **a storm surge is chasing you the whole way** — the meter under
the HUD is your cushion in metres, and the water washing in at the bottom of
the screen is it arriving.

Two things keep a run going: capsules (laid along a line the game has proven is
runnable, so following them teaches the lane) and four power-ups found on the
track — magnet, shield, dash and double score. Nothing is purchasable.

*The City Remembers* is the other half: your best run returns as a translucent,
non-colliding ghost so you are always racing yourself as well as the storm.

Everything runs **offline**. No account, no network calls, no analytics, no ads,
no purchases. All progress lives in this device's local storage.

---

## Stack and why

There was no existing project or engine in this folder, so one was chosen:

| Choice | Reason |
| --- | --- |
| **Three.js (WebGL2)** | Real 3D on mid-range phones straight from the browser, no toolchain to install on a device, and it wraps cleanly in a WebView for store builds. |
| **Vite** | Instant dev server, one-command static build. |
| **One CC0 character model** | `RobotExpressive` by Tomás Laulhé (Quaternius), CC0 — a real rigged, animated character beats any amount of hand-built primitives. It ships in the repo, so the game still runs offline, and falls back to the procedural courier if it cannot load. See [ATTRIBUTION.md](ATTRIBUTION.md). |
| **Everything else generated in code** | Textures are drawn to canvases at runtime, props and buildings are engine primitives, audio is synthesised. Nothing else is downloaded. |
| **Post-processing + IBL** | Bloom, a cinematic grade and a sky-derived environment probe. Bevelled geometry and real reflections are most of the difference between "engine primitives" and a place. |
| **Plain DOM for UI** | Real text nodes honour OS text size and screen readers; safe-area insets are one CSS line. |

Shipping to **Android/iOS** from here is a Capacitor or WebView wrapper around
`dist/` — see *Packaging* below. That step has **not** been performed or tested.

## Run it

```bash
npm install
```

```bash
npm run dev
```

Then open <http://localhost:5173>. The dev server also binds to your LAN address
(printed on start), so you can open it on a real phone on the same Wi-Fi — this
is the recommended way to test the swipe controls.

Production build and local preview:

```bash
npm run build && npm run preview
```

To host the game together with its online score table (Node 18+, no other setup):

```bash
npm run build && npm start   # http://localhost:8080, or set PORT
```

Scores are kept in `server/data/scores.json`; set `SCORES_FILE` to keep them elsewhere.

`dist/` is a plain static folder with relative paths; it can be served from any
host or opened by a WebView.

## Tests

```bash
npm test
```

43 Node tests covering the segment validator, the seeded generator (stress: 40
seeds x 200 segments, plus every template-to-template seam), ghost
record/replay and its corruption handling, save migration and sanitising, goals
and cosmetic unlocks, and the chase/power-up balance (including that a passive
player is caught, a collecting player is not, and the cushion cannot be banked
past its cap).

### QA soak driver

```bash
open "http://localhost:5173/?autopilot&minutes=5"
```

Plays the game automatically through the real input queue and prints a JSON
report (`window.__autopilotReport`) with distance, crash causes, frame pacing,
heap growth and pool sizes. `?debug` enables verbose logging; the in-game
Settings screen has a performance meter.

## Controls

See [docs/CONTROLS.md](docs/CONTROLS.md).

## What is real and what is a placeholder

See [docs/QA_REPORT.md](docs/QA_REPORT.md) for the tested/untested breakdown.
The short version: **gameplay, generation, ghost, saves, UI and fallbacks are
implemented and tested in a desktop browser at a phone viewport. The courier and
all environment art are honest procedural placeholders, not production art, and
no build has been run on a physical phone.**

## Packaging (not done, documented only)

1. `npm run build`
2. `npx cap init runback com.example.runback && npx cap add android`
3. Point the Capacitor `webDir` at `dist`, `npx cap sync`, build in Android
   Studio / Xcode.
4. Lock orientation to portrait, keep the viewport `viewport-fit=cover` meta.

No store credentials, signing keys or paid services are referenced anywhere in
this project.

## Layout

```
src/
  core/        Config (all tunables), EventBus, seeded RNG, Pool, SaveStore, Log
  input/       InputManager — swipes, tap zones, keyboard, gamepad, buffering
  game/        Game (state machine), Runner, Track, Generator, validator,
               segments (authored content), Ghost, Goals, Cosmetics
  world/       Materials, WorldKit (modular Harborline kit), Courier, Environment
  audio/       AudioManager — synthesised sound effects, plays the songs in public/audio
  ui/          UI (screens + HUD), i18n, styles.css
  dev/         Autopilot (QA soak driver, loaded only with ?autopilot)
tests/         Node test suites
docs/          Controls, QA report, fallback matrix, architecture notes
```

## Music

The songs are original and generated by `node tools/make-music.mjs` (macOS, it uses `afconvert`). Edit the notes at the top of that file and run it again to rebuild `public/audio/`.
