# Third-party assets

## The courier and the animal are original

`src/world/Character3D.js` and `src/world/Animal3D.js` are modelled, rigged and
animated in code in this repository. They are original work, not derived from
any third-party asset, and they are what the game ships with.

The glTF below is no longer the player character. It remains in the repository
only as an optional override target; see
`public/models/characters/README.md`.

### Why the character is built rather than downloaded

Every CC0 character pack of the needed quality (KayKit, Quaternius) is behind a
click-through download that cannot be scripted. The rigged humans that *are*
directly fetchable — three.js's `Soldier.glb`, `Xbot.glb` and `Michelle.glb` —
are Mixamo assets, credited as such by three.js with no CC0 grant. Mixamo
licenses them to the downloading Adobe account, which is not the same as being
redistributable here, so they were fetched, inspected and deleted rather than
vendored.

## Stand-in model — `public/models/RobotExpressive.glb`

| | |
| --- | --- |
| **Model** | RobotExpressive |
| **Author** | Tomás Laulhé ([Quaternius](https://www.patreon.com/quaternius)) |
| **Modifications** | [Don McCurdy](https://donmccurdy.com/) — added three facial expression morph targets, converted with FBX2GLTF, removed duplicate materials, reduced material metalness |
| **Licence** | **CC0 1.0** (public domain dedication) — no attribution legally required; given here anyway |
| **Source** | three.js examples, fetched from `https://cdn.jsdelivr.net/gh/mrdoob/three.js@r169/examples/models/gltf/RobotExpressive/RobotExpressive.glb` |
| **Size** | 453 KB |
| **Used for** | The courier, the ghost (recoloured, translucent) and the Reclaimer (recoloured, scaled, angry morph) |

The upstream licence note is kept verbatim next to the file at
`public/models/RobotExpressive.LICENSE.md`.

The model ships **inside the repository**. It is not fetched at runtime, so the
game still launches and plays with no network. If the file is missing or fails
to load, the game falls back to the procedural courier in
`src/world/Courier.js` and keeps running.

## Software

| | |
| --- | --- |
| [three.js](https://threejs.org) 0.169.0 | MIT — runtime dependency |
| [Vite](https://vitejs.dev) 5.4.10 | MIT — build tooling only |

## Everything else

All other art and audio in this project is generated in code: textures are
drawn to canvases at runtime (`src/world/Materials.js`), every prop and
building is engine primitives (`src/world/WorldKit.js`), and every sound is
synthesised with WebAudio (`src/audio/AudioManager.js`). Nothing else is
downloaded, and no other third-party asset is included.
