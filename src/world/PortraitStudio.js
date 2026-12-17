import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { COSMETICS, characterMeta } from '../game/Cosmetics.js';
import { BAKED_RUNNER_PORTRAITS } from '../ui/BakedRunnerPortraits.js';
import { CharacterRig, loadCharacterGltfForCosmetic } from './CharacterRig.js';

const PORTRAIT_CACHE = new Map();
let studioRenderer = null;
let studioScene = null;
let studioCamera = null;
let batchPromise = null;

function getStudio() {
  if (typeof document === 'undefined') return null;
  if (!studioRenderer) {
    const canvas = document.createElement('canvas');
    canvas.width = 180;
    canvas.height = 180;
    studioRenderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance'
    });
    studioRenderer.setPixelRatio(1);
    studioRenderer.setSize(180, 180, false);
    studioRenderer.outputColorSpace = THREE.SRGBColorSpace;
    studioRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    studioRenderer.toneMappingExposure = 1.12;
    studioRenderer.setClearColor(0x000000, 0);

    studioScene = new THREE.Scene();
    try {
      const pmrem = new THREE.PMREMGenerator(studioRenderer);
      const envTex = pmrem.fromScene(new RoomEnvironment(studioRenderer), 0.04).texture;
      studioScene.environment = envTex;
      studioScene.environmentIntensity = 0.9;
      pmrem.dispose();
    } catch {}
    const hemi = new THREE.HemisphereLight(0xfff6e5, 0x22304a, 1.4);
    const key = new THREE.DirectionalLight(0xfff1d6, 2.15);
    key.position.set(2.2, 3.6, 3.2);
    const fill = new THREE.DirectionalLight(0x7dd3fc, 0.95);
    fill.position.set(-2.6, 2.0, 2.2);
    const rim = new THREE.DirectionalLight(0xfde047, 1.15);
    rim.position.set(-1.4, 2.8, -2.4);
    studioScene.add(hemi, key, fill, rim);

    studioCamera = new THREE.PerspectiveCamera(32, 1, 0.1, 30);
  }
  return { renderer: studioRenderer, scene: studioScene, camera: studioCamera };
}

function measureModelBox(root) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  let count = 0;
  root.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    try {
      o.computeBoundingBox();
      if (o.boundingBox) {
        box.union(o.boundingBox.clone().applyMatrix4(o.matrixWorld));
        count++;
      }
    } catch {}
  });
  if (count === 0 || !Number.isFinite(box.min.y) || box.max.y <= box.min.y) {
    box.setFromObject(root);
  }
  return box;
}

function resolvePortraitUrl(url) {
  if (url && typeof window !== 'undefined' && window.__INLINE_IMAGES__) {
    const clean = url.replace(/^\.\//, '');
    if (window.__INLINE_IMAGES__[clean]) return window.__INLINE_IMAGES__[clean];
  }
  return url;
}

export function getCachedPortrait(cosmeticId) {
  if (PORTRAIT_CACHE.has(cosmeticId)) return PORTRAIT_CACHE.get(cosmeticId);
  if (BAKED_RUNNER_PORTRAITS[cosmeticId]) return BAKED_RUNNER_PORTRAITS[cosmeticId];
  const meta = characterMeta(cosmeticId);
  return resolvePortraitUrl(meta?.portraitUrl || null);
}

export async function renderCharacterPortrait(cosmeticId, { skipStaticUrl = false } = {}) {
  if (PORTRAIT_CACHE.has(cosmeticId)) {
    const cached = PORTRAIT_CACHE.get(cosmeticId);
    if (!skipStaticUrl || (typeof cached === 'string' && cached.startsWith('data:'))) {
      return cached;
    }
  }
  if (!skipStaticUrl) {
    if (BAKED_RUNNER_PORTRAITS[cosmeticId]) {
      return BAKED_RUNNER_PORTRAITS[cosmeticId];
    }
    const metaPortrait = resolvePortraitUrl(characterMeta(cosmeticId)?.portraitUrl);
    if (metaPortrait) {
      return metaPortrait;
    }
  }
  const studio = getStudio();
  if (!studio) return null;

  const gltf = await loadCharacterGltfForCosmetic(cosmeticId);
  if (!gltf) return null;

  const rig = new CharacterRig(gltf, { cosmeticId });
  if (rig.blob) rig.blob.visible = false;
  // Use idle pose so arms rest naturally at sides with zero T-pose artifacts
  rig.setState('idle');
  rig.update(0.32, {
    mode: 'idle',
    speed: 0,
    dt: 0.32,
    lean: 0,
    y: 0,
    groundY: 0,
    vy: 0,
    squash: 0
  });

  const meta = characterMeta(cosmeticId);
  const yaw = meta?.modelStyle === 'dino' ? 0.56 : 0.32;
  rig.root.rotation.y = yaw;
  studio.scene.add(rig.root);

  try {
    const box = measureModelBox(rig.root);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const h = Math.max(0.8, size.y);
    const w = Math.max(0.5, size.x, size.z);
    const dist = meta?.modelStyle === 'dino' ? Math.max(h * 1.25, w * 1.30) : Math.max(h * 1.65, w * 1.85);
    const lookY = box.min.y + h * 0.53;

    studio.camera.position.set(center.x + dist * 0.08, lookY + h * 0.06, center.z + dist);
    studio.camera.lookAt(center.x, lookY, center.z);
    studio.camera.updateProjectionMatrix();

    studio.renderer.clear();
    studio.renderer.render(studio.scene, studio.camera);
    const url = studio.renderer.domElement.toDataURL('image/png');
    PORTRAIT_CACHE.set(cosmeticId, url);
    return url;
  } catch {
    return null;
  } finally {
    studio.scene.remove(rig.root);
    rig.dispose();
  }
}

export function generateCosmeticPortraits(onEachPortrait) {
  if (typeof document === 'undefined') return Promise.resolve();
  for (const [id, url] of PORTRAIT_CACHE.entries()) {
    onEachPortrait?.(id, url);
  }
  if (batchPromise) return batchPromise;

  batchPromise = (async () => {
    for (const c of COSMETICS) {
      if (!PORTRAIT_CACHE.has(c.id)) {
        const url = await renderCharacterPortrait(c.id);
        if (url) onEachPortrait?.(c.id, url);
        // Yield a frame between renders so menu UI scrolling stays smooth
        await new Promise((r) => requestAnimationFrame(r));
      } else {
        onEachPortrait?.(c.id, PORTRAIT_CACHE.get(c.id));
      }
    }
  })().finally(() => {
    batchPromise = null;
  });

  return batchPromise;
}
