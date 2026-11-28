# Drop a character here

Put a rigged, animated glTF binary at:

```
public/models/characters/player.glb
```

The game picks it up automatically on the next page load. No code change is
needed — if the file is absent, the bundled stand-in
(`../RobotExpressive.glb`) is used instead, so the game always runs.

## What the file needs

- **Format:** `.glb` (glTF binary). A `.gltf` + separate textures will not be
  found by this path; export as GLB.
- **Rigged:** a skinned mesh with a skeleton. A static model will load but will
  not animate.
- **Animated:** at minimum an idle and a run clip. Jump, slide/crouch, fall and
  a death/hit clip are all used if present.

## Clip names do not need to match anything

Names are matched fuzzily, so Mixamo (`mixamorig|Running`), KayKit (`Run`,
`Idle_B`) and Quaternius naming all work. Patterns, in priority order:

| Game state | Matches any of |
| --- | --- |
| run | `run`, `jog`, `sprint` |
| walk | `walk`, `stroll` |
| idle | `idle`, `stand`, `breath` |
| jump | `jump`, `hop`, `leap` |
| fall | `fall`, `air` |
| slide | `slide`, `crouch`, `roll`, `slip`, `sit` |
| death | `death`, `die`, `defeat`, `hit`, `damage`, `stun` |
| pose | `cheer`, `victory`, `thumb`, `celebrat`, `wave`, `dance` |

Anything missing falls back to the nearest sensible clip. Load the game with
`?debug` and the console prints the clip list it found.

## Sizing

The rig measures the model and scales it to roughly 1.3 m so it sits inside the
2.3 m lane, and drops it so its feet rest on the rail head. If a new model
comes in noticeably too large or small, adjust `CHARACTER_SCALE` in
`src/world/CharacterRig.js` — the reasoning for why this is a calibrated
constant and not an auto-fit is written there.

## Where to get one (CC0, free, no attribution required)

- **KayKit Character Pack: Adventurers** — <https://kaylousberg.itch.io/kaykit-adventurers>
- **KayKit Character Animations** — <https://kaylousberg.itch.io/kaykit-character-animations>
- **Quaternius Universal Base Characters** — <https://quaternius.com/packs/universalbasecharacters.html>
- **Quaternius Universal Animation Library** — <https://quaternius.com/packs/universalanimationlibrary.html>

All of the above are CC0. Check the licence on the page before using anything
else, and record it in `ATTRIBUTION.md`.

**Do not** drop in a Mixamo export: Mixamo characters are licensed for use by
the downloading Adobe account, which is not the same as being redistributable
in this repository.
