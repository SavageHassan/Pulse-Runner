import * as THREE from 'three';
import { offRoad } from './Hills.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { characterMeta } from '../game/Cosmetics.js';
import { STANCE } from './Stances.js';
import { CharacterRig, loadCharacterGltfForCosmetic } from './CharacterRig.js';

/**
 * Draws the runner menu's full-body pictures from the real models. The game only
 * loads the finished files in public/images/runners, so run this again from the
 * dev server's console when a runner's look changes:
 *   (await import('/src/world/PortraitStudio.js')).drawRunner('harbor-standard')
 */
const W = 560, H = 840;
let studio = null;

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
