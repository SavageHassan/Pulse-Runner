import * as THREE from 'three';

/**
 * Lightweight pooled 3D arcade particle VFX (coin starbursts, footstep dust,
 * landing puffs, and power-up burst rings) for crisp Subway Surfers game feel.
 */
export class VFX {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);

    this.particles = [];
    const geo = new THREE.OctahedronGeometry(0.14, 0);
    const max = 72;
    for (let i = 0; i < max; i++) {
      const m = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({ color: 0xffd43b, transparent: true, opacity: 0.95, depthWrite: false })
      );
      m.visible = false;
      this.group.add(m);
      this.particles.push({ mesh: m, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.4, scale0: 1 });
    }
    this.cursor = 0;
  }

  _spawn(x, y, z, vx, vy, vz, color, life, scale0) {
    const p = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % this.particles.length;
    p.mesh.position.set(x, y, z);
    p.mesh.material.color.setHex(color);
    p.mesh.material.opacity = 1;
    p.mesh.scale.setScalar(scale0);
    p.mesh.visible = true;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.life = life; p.maxLife = life; p.scale0 = scale0;
  }

  /** Golden starburst when collecting a coin! */
  coinBurst(x, y, z) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      this._spawn(
        x, y, z,
        Math.cos(a) * (1.8 + Math.random() * 1.4),
        1.6 + Math.random() * 2.2,
        Math.sin(a) * 1.4,
        i % 2 === 0 ? 0xffd43b : 0xfff8cc,
        0.34,
        0.85
      );
    }
  }

  /** Warm dust puff on jump/land/slide! */
  dustPuff(x, y, z, count = 5) {
    for (let i = 0; i < count; i++) {
      this._spawn(
        x + (Math.random() - 0.5) * 0.45,
        y + 0.12,
        z + (Math.random() - 0.5) * 0.3,
        (Math.random() - 0.5) * 2.2,
        0.9 + Math.random() * 1.4,
        -1.2 - Math.random() * 1.5,
        0xf4e3c8,
        0.32,
        0.75
      );
    }
  }

  /** Vibrant radial burst on power-up or Lahore Rush activation! */
  powerBurst(x, y, z, color = 0x22d3ee) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      this._spawn(
        x, y + 0.9, z,
        Math.cos(a) * 4.2,
        1.2 + Math.random() * 2.8,
        Math.sin(a) * 3.2,
        i % 2 === 0 ? color : 0xffd43b,
        0.52,
        1.25
      );
    }
  }

  update(dt) {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }
      const t = p.life / p.maxLife;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.vy -= 7.5 * dt;
      p.mesh.rotation.x += dt * 7;
      p.mesh.rotation.y += dt * 9;
      p.mesh.scale.setScalar(p.scale0 * t);
      p.mesh.material.opacity = t;
    }
  }

  dispose() {
    this.group.traverse((o) => {
      if (o.isMesh) { o.geometry?.dispose?.(); o.material?.dispose?.(); }
    });
    this.group.parent?.remove(this.group);
  }
}
