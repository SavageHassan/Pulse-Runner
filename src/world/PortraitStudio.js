import * as THREE from 'three';
import { offRoad } from './Hills.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { characterMeta } from '../game/Cosmetics.js';
import { CharacterRig, loadCharacterGltfForCosmetic } from './CharacterRig.js';

/**
 * Draws the runner menu's full-body pictures from the real models. The game only
 * loads the finished files in public/images/runners, so run this again from the
 * dev server's console when a runner's look changes:
 *   (await import('/src/world/PortraitStudio.js')).drawRunner('harbor-standard')
 */
const W = 560, H = 840;
let studio = null;

/** How each of them likes to stand. Hands are in metres from the feet: x to their left, y up, z forward. */
const hip = (s) => ({ at: [s * 0.21, 0.97, 0.05], k: 1 });
const STANCE = {
  'harbor-standard': { yaw: 0.30, x: -0.2, kiteHand: 1, pose: { L: { at: [0.34, 1.08, 0.26], k: 1 }, R: hip(-1), chest: [0, -0.1, 0.04], head: [-0.04, 0.12, -0.05], legL: [-0.12, 0.16, 0.10], legR: [0.04, 0, -0.08] } },
  'tram-works': { yaw: -0.30, pose: { L: hip(1), R: hip(-1), chest: [0, 0.12, -0.05], head: [-0.03, 0.1, 0.10], legR: [-0.18, 0.26, -0.10] } },
  seaglass: { yaw: 0.22, pose: { L: { at: [-0.10, 1.14, 0.23], k: 1 }, R: { at: [0.13, 1.19, 0.19], k: 1 }, chest: [-0.06, 0, 0], head: [-0.05, -0.1, 0.05], legL: [0, 0, 0.12], legR: [0, 0, -0.12] } },
  'basant-queen': { yaw: -0.25, pose: { R: { at: [-0.34, 1.78, 0.10], k: 1 }, L: hip(1), chest: [-0.04, 0.05, 0.07], head: [-0.08, 0, -0.08], legL: [-0.14, 0.22, 0.04] } },
  'neon-amina': { yaw: 0.35, pose: { R: { at: [-0.20, 1.50, 0.24], k: 1 }, L: { at: [0.42, 0.98, 0.06], k: 1 }, chest: [0.02, -0.12, -0.08], head: [0, 0.06, 0.14], legR: [-0.10, 0.18, -0.16], legL: [0.05, 0, 0.10] } },
  'noor-mughal': { yaw: -0.28, pose: { L: { at: [-0.02, 1.05, 0.24], k: 1 }, R: { at: [0.03, 1.02, 0.24], k: 1 }, chest: [-0.05, 0.1, 0], head: [-0.06, 0.1, 0] } },
  'cyber-bot': { yaw: 0.30, pose: { L: { at: [0.34, 0.86, 0.10], k: 1 }, R: { at: [-0.34, 0.86, 0.10], k: 1 }, chest: [-0.05, 0, 0], legL: [0, 0, 0.16], legR: [0, 0, -0.16] } },
  'trex-mascot': { yaw: 0.62, scale: 0.72, x: -0.1 },
  'cricket-star': { yaw: -0.26, pose: { R: { at: [-0.30, 1.86, 0.08], k: 1 }, L: hip(1), chest: [-0.06, 0, 0.06], head: [-0.10, 0, 0], legL: [0, 0, 0.12], legR: [0, 0, -0.10] } },
  'sufi-dervish': { yaw: 0.25, pose: { R: { at: [-0.42, 1.62, 0.10], k: 1 }, L: { at: [0.46, 1.02, 0.12], k: 1 }, chest: [0, 0, -0.08], head: [-0.05, 0, 0.16] } },
  'ustad-ji': { yaw: -0.30, pose: { L: hip(1), R: { at: [-0.10, 1.44, 0.22], k: 1 }, chest: [0, 0.08, 0], head: [0.05, 0, -0.06], legR: [-0.10, 0.14, -0.08] } },
  'inspector-chacha': { yaw: 0.25, pose: { R: { at: [-0.13, 1.63, 0.15], k: 1 }, L: { at: [0.24, 0.88, 0.02], k: 1 }, chest: [-0.06, 0, 0] } },
  'storm-courier': { yaw: -0.35, pose: { L: { at: [0.20, 1.16, 0.34], k: 1 }, R: { at: [-0.32, 0.95, 0.02], k: 1 }, chest: [0.08, 0.18, 0], head: [-0.04, -0.12, 0], crouch: 0.16, legL: [-0.16, 0.10, 0.12], legR: [0.12, 0.04, -0.14] } },
  terracotta: { yaw: 0.32, pose: { L: { at: [0.32, 1.80, 0.08], k: 1 }, R: hip(-1), chest: [-0.05, 0, -0.07], head: [-0.05, 0, 0.10], legR: [-0.16, 0.24, -0.08] } }
};

function openStudio() {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.45;
  const light = (hex, power, ...at) => { const l = new THREE.DirectionalLight(hex, power); l.position.set(...at); scene.add(l); };
  scene.add(new THREE.HemisphereLight(0xfff6e5, 0x54406a, 0.8));
  light(0xfff1d6, 2.5, 2.2, 3.6, 3.2);
  light(0x9fd8ff, 0.6, -2.6, 2.0, 2.2);
  light(0xffe2a0, 1.8, -1.6, 2.8, -2.4);
  return { renderer, scene, camera: new THREE.PerspectiveCamera(18, W / H, 0.1, 30) };
}

/** A full-length picture on a clear background, feet always on the same line. Resolves to a WebP data URL. */
export async function drawRunner(id) {
  studio ||= openStudio();
  const gltf = await loadCharacterGltfForCosmetic(id), { yaw, x = 0, scale = 1, pose, kiteHand } = STANCE[id];
  const rig = new CharacterRig(gltf, { cosmeticId: id });
  if (rig.blob) rig.blob.visible = false;
  rig.setState('idle');
  for (let i = 0; i < 4; i++) rig.update(0.1, { mode: 'idle', speed: 0, y: 0, groundY: 0, pose, kiteHand, noKite: !kiteHand });
  const tall = (characterMeta(id).targetHeight || 1.64) * scale;
  rig.root.position.set(x, 0, 0);
  rig.root.rotation.set(0, yaw, 0);
  rig.root.scale.multiplyScalar(scale);
  studio.scene.add(rig.root);
  const mid = Math.max(1.02, tall * 0.55);
  studio.camera.position.set(0, mid + 0.22, 6.9);
  studio.camera.lookAt(0, mid, 0);
  offRoad(() => studio.renderer.render(studio.scene, studio.camera));
  studio.scene.remove(rig.root);
  rig.dispose();
  return studio.renderer.domElement.toDataURL('image/webp', 0.9);
}
