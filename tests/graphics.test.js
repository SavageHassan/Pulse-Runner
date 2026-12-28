import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { bakeStatic } from '../src/world/StaticBake.js';
import { flip, hillY, rollHills } from '../src/world/Hills.js';
import '../src/world/Mist.js';

test('a merged prop keeps the roughness and metalness of each of its parts, also when baked again', () => {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.9 })));
  g.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 })));
  for (let pass = 0; pass < 2; pass++) {
    bakeStatic(g, { smooth: true });
    assert.equal(g.children.length, 1);
    const look = g.children[0].geometry.attributes.aPbr, n = look.count - 1;
    assert.deepEqual([look.getX(0), look.getY(0), look.getX(n), look.getY(n)].map((v) => +v.toFixed(3)), [0.3, 0.9, 0.9, 0]);
  }
});

test('while the city is drawn upside down for reflections, things are culled where their reflection is', () => {
  rollHills(0);
  assert.equal(hillY(10), 0);
  const cam = new THREE.OrthographicCamera(-5, 5, -1, -9, 0.1, 50);   // sees only what is below the road
  cam.lookAt(0, 0, 1); cam.updateMatrixWorld();
  const view = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  const roof = () => new THREE.Sphere(new THREE.Vector3(0, 5, 10), 1);
  assert.equal(view.intersectsSphere(roof()), false);
  flip[0] = 1;
  try { assert.equal(view.intersectsSphere(roof()), true); } finally { flip[0] = 0; }
});

test('every fogged three.js material gets the volumetric fog', () => {
  for (const k of ['standard', 'basic', 'sprite', 'points']) assert.ok(THREE.ShaderLib[k].uniforms.uMist, k);
  assert.match(THREE.ShaderChunk.fog_fragment, /mistAlong/);
});
