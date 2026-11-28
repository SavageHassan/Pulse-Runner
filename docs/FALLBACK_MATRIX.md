# Fallback and failure matrix

Every row states the condition, the designed behaviour, where it is
implemented, and how it was verified. "Verified" means the case was actually
triggered — by a unit test, by editing stored data in the browser, or by a
device/browser action — not that the code looks right.

Legend — **How verified**: `unit` = Node test, `manual` = exercised in the
browser at a 375x812 viewport, `soak` = covered by the autopilot soak run,
`code-only` = implemented and reviewed but not triggered in this pass.

## Save data

| Case | Behaviour | Where | How verified |
| --- | --- | --- | --- |
| No save exists | Clean defaults, no message | `SaveStore.load` | unit + manual (first launch) |
| Corrupt JSON | Copy kept at `runback.profile.corrupt-backup`, profile reset, notice on home screen | `SaveStore.load` | manual (wrote junk into localStorage) |
| Older schema (v1, v2) | Migrated field by field, then sanitised | `SaveStore.MIGRATIONS` | unit |
| Future/unknown schema | File left untouched, defaults used this session, read-only mode | `SaveStore.load` (`readOnly`) | manual (set `version: 99`) |
| Garbage field values | Each field clamped/typed; unknown cosmetic ids dropped | `sanitizeProfile` | unit |
| localStorage blocked (private mode, kiosk) | Memory backend, game fully playable, notice shown | `pickBackend` | manual (storage disabled) |
| Quota exceeded on write | Falls back to memory backend and keeps playing | `SaveStore.saveNow` | code-only |
| Quota exceeded saving a ghost | Ghost trimmed to half length and retried, marked `truncated` | `SaveStore.saveGhost` | code-only |
| Interrupted save (tab closed mid-run) | Debounced writes flushed on `pagehide` and `visibilitychange` | `Game._wire` | manual |

## Ghost

| Case | Behaviour | Where | How verified |
| --- | --- | --- | --- |
| No ghost yet | Run proceeds, HUD ghost chip hidden, results explain | `GhostPlayer`, `Game.startRun` | manual |
| Ghost from an older version | Rejected on load, removed, run continues | `validateGhost` | unit |
| Truncated / too few samples | Rejected, `GHOST UNAVAILABLE` toast, run continues | `validateGhost` | unit |
| Non-finite or non-monotonic samples | Rejected with a reason in the dev log | `validateGhost` | unit |
| Ghost outlives the current run | Ghost simply disappears; HUD shows the final gap | `GhostPlayer.at` returns null | unit + soak |
| Player outlives the ghost | Same; delta measured against recorded distance | `Game._updateRun` | soak (`+561 m` observed) |
| Recording a very long run | Capped at ~12 min of samples, run continues unaffected | `GhostRecorder` | unit |
| Different device frame rate | Fixed 20 Hz sampling clock | `GhostRecorder.update` | unit (30 Hz vs 120 Hz) |

## Generation

| Case | Behaviour | Where | How verified |
| --- | --- | --- | --- |
| Authored template is impossible at the current speed | Rejected, next candidate tried | `Generator.next` + `validateTemplate` | unit |
| Seam between two segments is impossible | Rejected, next candidate tried | `validateSeam` | unit (every template pair x 4 speeds) |
| No candidate passes | Known-safe fallback template (no obstacles at all) | `FALLBACK_TEMPLATE` | unit (poisoned pool test) |
| Empty pool for a beat/band | Relaxes beat, then band, then uses the whole set | `Generator.candidates` | unit |
| Fork choice never made (player stays centre) | Treated as the safe route | `Game._updateRun` | manual |
| Segment pool exhaustion | Pools grow on demand and warn past 400 objects; recycling is driven by player position, not time | `Pool`, `Track.ensureAhead` | soak |

## Chase and power-ups

| Case | Behaviour | Where | How verified |
| --- | --- | --- | --- |
| Player does nothing | Caught by the Surge after ~50 s; run ends cleanly with `crash.surge` as the cause | `Chaser.update` | unit |
| Player collects well | Surge held off indefinitely at a realistic rate; cushion caps at 44 m so a perfect run cannot bank an unlosable lead | `Chaser.push` | unit |
| Gap would go negative | Clamped at 0; capture fires exactly once | `Chaser.update` | unit |
| Capture during a transition | Guarded by the same `runActive` flag as any other death, so rewards cannot double | `Game` surgeCaught handler | code-only |
| Power-up re-collected while active | Refreshes its timer rather than stacking, so the HUD countdown stays honest | `PowerupState.grant` | unit |
| Shield over-collected | Caps at two charges | `PowerupState.grant` | unit |
| Shield absorbs a fatal hit | Run continues, stumble cleared, one charge spent | `Runner._hit` | unit + manual |
| Dash vs a deck gap | Dash smashes solid hazards but **not** gaps — you still have to jump | `Runner._hit` | code-only |
| Restart with a power-up active | `PowerupState.reset` clears timers and shields | `Game.startRun` | unit |
| Low tier performance | Side wake and environment probe off, bloom at quarter res; if still slow, post-processing is switched off entirely with a notice | `Game._governor` | code-only |

## Lifecycle and platform

| Case | Behaviour | Where | How verified |
| --- | --- | --- | --- |
| Tab hidden / app backgrounded | Run pauses, audio suspends, save flushes | `visibilitychange` handler | manual |
| Window loses focus (screen lock, call) | Run pauses | `blur` handler | manual |
| Long stall on resume | Frame delta clamped to 50 ms so the runner cannot tunnel through a hazard | `Game.tick` | code-only |
| WebGL context lost | Rendering stops, run pauses, resumes on restore | canvas listeners | code-only |
| No WebGL at all | Readable message instead of a blank canvas | `main.js` | manual (forced) |
| Repeated frame errors | Loop stops after 120 errors with a message rather than spinning | `main.js` | code-only |
| Audio unavailable / blocked | Game runs silent; unlock is fire-and-forget so it can never stall a run | `AudioManager`, `Game.startRun` | manual (this was a real bug, found and fixed) |
| Haptics unsupported or refused | Skipped until the page has user activation; self-disables after three refusals so it cannot flood the console | `Game._haptic` | manual (this was a real bug: 400+ console errors per run, found and fixed) |
| No touch (desktop/editor) | Keyboard and gamepad paths | `InputManager` | manual |
| Duplicate/conflicting gestures in one frame | Dominant axis wins, 70 ms repeat lockout, one action per gesture | `InputManager` | manual |
| Rapid restart / repeated pause | `startRun` is idempotent: pools released, timers and state reset before anything spawns | `Game.startRun` | soak (runs restart back to back) |
| Death during a transition | Results are gated on a single `runActive` flag, so rewards cannot double | `Game.endRun` | soak |
| Portrait / landscape / notch | FOV switches by aspect; all UI padded by `env(safe-area-inset-*)` | `Game.resize`, `styles.css` | manual (375x812 and desktop) |
| Low frame rate | Governor steps quality down once after 4 s below 42 fps (auto mode only) | `Game._governor` | code-only |
| Offline launch | Nothing is fetched at runtime; no network code exists in the project | whole project | manual (verified no network requests) |

## Deliberately out of scope

Ads, in-app purchases, analytics, accounts, cloud saves and online leaderboards
are **not integrated**, so there is nothing to fail. No stub pretends otherwise
and no credential is referenced anywhere.
