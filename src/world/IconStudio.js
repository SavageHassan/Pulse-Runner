import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { offRoad } from './Hills.js';
import { buildGoody } from './Goodies.js';

/**
 * Photographs the models in Goodies.js for the menus. The game only loads the
 * finished files in public/images/icons, so run this again from the dev
 * server's console when a model changes:
 *   (await import('/src/world/IconStudio.js')).drawIcon('coin')
 */
const BIG = 720, EDGE = 13;
// Turn of each model for its picture: [x, y, z]
const TURN = {
  coin: [0.05, -0.42, 0.06], magnet: [0.1, -0.35, 0.42], jetpack: [0.1, 0, 0], sneakers: [0.18, -0.45, 0.12], double: [0.05, -0.25, 0.06], star: [0.05, -0.35, 0.1], shield: [0.05, -0.42, 0.05],
  boost: [0, -0.4, -0.08], bolt: [0.05, -0.35, 0.06], rush: [0, -0.3, 0], patang: [0, -0.3, 0.12], hyper: [0.38, 0.2, 0.1], rickshaw: [0.24, -0.62, 0], cycle: [0.08, -0.5, 0.05], skip: [0, -0.35, 0.08],
  chirag: [0.2, -0.22, 0.04], cap: [0.12, -0.45, -0.06],
  trophy: [0.18, -0.3, 0.04], map: [0.1, -0.2, 0.04], scroll: [0, -0.35, 0.1], boxtruck: [0.32, -0.52, 0], boxroyal: [0.32, -0.52, 0]
};
let studio = null;

function open() {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(BIG, BIG, false);
  renderer.toneMapping = THREE.NoToneMapping;   // pictures keep their full colour
  renderer.setClearColor(0, 0);
  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.03).texture;
  scene.environmentIntensity = 0.42;
  const lamp = (hex, power, ...at) => { const l = new THREE.DirectionalLight(hex, power); l.position.set(...at); scene.add(l); };
  lamp(0xffffff, 2.0, 1.6, 3, 3.2);
  lamp(0xffd9a0, 0.7, 3, 0.4, 1);
  lamp(0xb9a4ff, 1.1, -3, 0.5, -1.5);
  return { renderer, scene, camera: new THREE.PerspectiveCamera(16, 1, 0.1, 30) };
}

/** @param {number} lid how far a box is open, 0..1. @returns {string} a WebP data URL with a dark sticker edge. */
export function drawIcon(kind, { size = 192, lid = 0, face = false } = {}) {
  studio ||= open();
  const { renderer, scene, camera } = studio, g = buildGoody(kind), stand = new THREE.Group();
  if (lid) { g.userData.lid.rotation.x = -1.75 * lid; g.userData.loot.visible = true; }
  g.rotation.set(...(face ? [0, 0, 0] : TURN[kind]));
  stand.add(g);
  scene.add(stand);
  // Fill the frame whatever the shape; an open box keeps the scale of a shut one
  const fit = new THREE.Box3().setFromObject(g, true), mid = fit.getCenter(new THREE.Vector3()), span = fit.getSize(new THREE.Vector3());
  stand.position.copy(mid).negate();
  camera.position.set(0, 0, Math.max(span.x, span.y) * 0.5 * (face ? 1 : 1.12) / Math.tan(Math.PI * 8 / 180) + span.z / 2);
  camera.lookAt(0, 0, 0);
  offRoad(() => renderer.render(scene, camera));
  scene.remove(stand);

  const sheet = () => Object.assign(document.createElement('canvas'), { width: BIG, height: BIG });
  const edge = sheet(), e = edge.getContext('2d'), out = sheet(), o = out.getContext('2d');
  for (let i = 0; i < 40; i++) e.drawImage(renderer.domElement, Math.cos(i * Math.PI / 20) * EDGE, Math.sin(i * Math.PI / 20) * EDGE);
  e.globalCompositeOperation = 'source-in';
  e.fillStyle = '#35091f';
  e.fillRect(0, 0, BIG, BIG);
  if (!face) { o.drawImage(edge, 0, 6); o.drawImage(edge, 0, 0); }
  // Print finish: light falling from the top left, a warm shadow underneath
  const art = sheet(), a = art.getContext('2d');
  a.filter = 'saturate(1.18) contrast(1.05)';
  a.drawImage(renderer.domElement, 0, 0);
  a.filter = 'none';
  a.globalCompositeOperation = 'source-atop';
  const glow = a.createRadialGradient(BIG * 0.3, BIG * 0.2, 0, BIG * 0.3, BIG * 0.2, BIG * 0.62), dusk = a.createLinearGradient(0, BIG * 0.5, 0, BIG);
  glow.addColorStop(0, 'rgba(255,255,255,.2)'); glow.addColorStop(1, 'rgba(255,255,255,0)');
  dusk.addColorStop(0, 'rgba(90,10,50,0)'); dusk.addColorStop(1, 'rgba(90,10,50,.38)');
  for (const f of [glow, dusk]) { a.fillStyle = f; a.fillRect(0, 0, BIG, BIG); }
  o.drawImage(art, 0, 0);
  const small = Object.assign(document.createElement('canvas'), { width: size, height: size }), s = small.getContext('2d');
  s.imageSmoothingQuality = 'high';
  s.drawImage(out, 0, 0, size, size);
  return small.toDataURL('image/webp', 0.9);
}
