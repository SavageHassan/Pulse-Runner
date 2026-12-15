import * as THREE from 'three';

/**
 * Lightweight pooled 3D arcade particle VFX (coin starbursts, footstep dust,
 * landing puffs, power-up burst rings, and continuous active power-up trails)
 * for crisp Subway Surfers game feel.
 */
export class VFX {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);

    this.particles = [];
    const geo = new THREE.SphereGeometry(0.055, 7, 5);
    const max = 180;
    for (let i = 0; i < max; i++) {
      const m = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({
          color: 0xffd43b,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        })
      );
      m.userData.noOutline = true;
      m.visible = false;
      this.group.add(m);
      this.particles.push({ mesh: m, vx: 0, vy: 0, vz: 0, grav: 7.5, life: 0, maxLife: 0.4, sx: 1, sy: 1, sz: 1 });
    }
    this.cursor = 0;
  }

  _spawn(x, y, z, vx, vy, vz, color, life, sx = 1, sy = sx, sz = sx, grav = 7.5) {
    const p = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % this.particles.length;
    p.mesh.position.set(x, y, z);
    p.mesh.rotation.set(0, 0, 0);
    p.mesh.material.color.setHex(color);
    p.mesh.material.opacity = 0.95;
    p.mesh.scale.set(sx, sy, sz);
    p.mesh.visible = true;
    p.vx = vx; p.vy = vy; p.vz = vz; p.grav = grav;
    p.life = life; p.maxLife = life;
    p.sx = sx; p.sy = sy; p.sz = sz;
  }

  /** Golden starburst sparks when collecting a coin! */
  coinBurst(x, y, z) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.random() * 0.4;
      this._spawn(
        x, y, z,
        Math.cos(a) * (1.8 + Math.random() * 1.3),
        1.8 + Math.random() * 1.8,
        Math.sin(a) * 1.4,
        i % 2 === 0 ? 0xffd43b : 0xfff8cc,
        0.30,
        0.85, 0.85, 0.85, 6.5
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
        0.30,
        0.95, 0.65, 0.95, 4.5
      );
    }
  }

  /** Springy lime & cyan boost ring sparks for Super Sneakers jump/land! */
  sneakerBurst(x, y, z, count = 10) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      this._spawn(
        x + Math.cos(a) * 0.24,
        y + 0.08,
        z + Math.sin(a) * 0.24,
        Math.cos(a) * 3.4,
        0.8 + Math.random() * 2.2,
        Math.sin(a) * 3.0 - 1.2,
        i % 2 === 0 ? 0xa3e635 : 0x22d3ee,
        0.36,
        1.1, 0.7, 1.8, 5.5
      );
    }
  }

  /** Crisp radial spark burst on power-up or Lahore Rush activation! */
  powerBurst(x, y, z, color = 0x22d3ee) {
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      this._spawn(
        x, y + 0.9, z,
        Math.cos(a) * 4.4,
        1.4 + Math.random() * 2.8,
        Math.sin(a) * 3.4,
        i % 2 === 0 ? color : 0xfff3b0,
        0.44,
        1.2, 1.2, 1.6, 5.5
      );
    }
  }

  /** Continuous magnetic force-field motes swirling around the runner. */
  magnetFieldSpark(x, y, z) {
    const a = Math.random() * Math.PI * 2;
    const r = 0.75 + Math.random() * 0.45;
    const sx = x + Math.cos(a) * r;
    const sz = z + Math.sin(a) * r;
    const sy = y + (Math.random() - 0.35) * 0.8;
    // Spiral inward toward runner torso
    this._spawn(
      sx, sy, sz,
      -Math.cos(a) * 2.4 - Math.sin(a) * 1.4,
      (y + 0.1 - sy) * 2.5,
      -Math.sin(a) * 2.4 + Math.cos(a) * 1.4,
      Math.random() > 0.3 ? 0x22d3ee : 0x5eead4,
      0.28,
      0.9, 0.9, 0.9, 0
    );
  }

  /** Cyan-gold trailing wisps whipped behind coins pulled by the magnet! */
  magnetWisp(fromX, fromY, fromZ, toX, toY, toZ) {
    const dx = toX - fromX;
    const dy = toY - fromY;
    const dz = toZ - fromZ;
    const len = Math.hypot(dx, dy, dz) || 1;
    const spd = 6.0;
    this._spawn(
      fromX + (Math.random() - 0.5) * 0.15,
      fromY + (Math.random() - 0.5) * 0.15,
      fromZ + (Math.random() - 0.5) * 0.15,
      (dx / len) * spd,
      (dy / len) * spd,
      (dz / len) * spd,
      Math.random() > 0.4 ? 0x38bdf8 : 0xfde047,
      0.24,
      0.85, 0.85, 1.4, 0
    );
  }

  /** Buoyant golden star motes rising around the runner for 2x Multiplier! */
  doubleSparkle(x, y, z) {
    const a = Math.random() * Math.PI * 2;
    const r = 0.42 + Math.random() * 0.38;
    this._spawn(
      x + Math.cos(a) * r,
      y - 0.25 + Math.random() * 0.65,
      z + Math.sin(a) * r,
      (Math.random() - 0.5) * 0.7,
      1.6 + Math.random() * 1.4,
      (Math.random() - 0.5) * 0.7,
      Math.random() > 0.35 ? 0xffd400 : 0xfff8cc,
      0.40,
      0.95, 1.15, 0.95, -1.5
    );
  }

  /** Sheesh Mahal mirror-starlight magic sparks streaming beneath the Flying Carpet! */
  jetpackExhaust(x, y, z, yaw = 0) {
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    for (const side of [-0.34, 0, 0.34]) {
      const lx = side + (Math.random() - 0.5) * 0.14;
      const lz = -0.35 - Math.random() * 0.28;
      const wx = x + lx * cosY + lz * sinY;
      const wz = z - lx * sinY + lz * cosY;
      const pick = Math.random();
      const col = pick > 0.62 ? 0xfef08a : (pick > 0.28 ? 0x38bdf8 : 0xe879f9);
      this._spawn(
        wx,
        y - 0.46 + (Math.random() - 0.5) * 0.12,
        wz,
        (Math.random() - 0.5) * 1.4 - sinY * 2.6,
        -0.4 + Math.random() * 1.1,
        (Math.random() - 0.5) * 1.4 - cosY * 2.6,
        col,
        0.34,
        1.05, 1.05, 1.5, 0.6
      );
    }
  }

  /** Kinetic lime-cyan anti-gravity sparks beneath Super Sneakers! */
  sneakerTrail(x, y, z, inAir = false) {
    const sx = (Math.random() > 0.5 ? 0.14 : -0.14) + (Math.random() - 0.5) * 0.08;
    this._spawn(
      x + sx,
      y + (inAir ? 0.05 : 0.08),
      z - 0.1,
      (Math.random() - 0.5) * 1.1,
      inAir ? -0.8 - Math.random() * 0.9 : 0.7 + Math.random() * 0.9,
      -2.2 - Math.random() * 1.6,
      Math.random() > 0.45 ? 0xa3e635 : 0x22d3ee,
      0.26,
      0.95, 0.75, 1.6, inAir ? 1.8 : 3.2
    );
  }

  /** Blazing golden/amber supersonic speed-streaks for Lahore Express / Rush! */
  boostTrail(x, y, z, rush = false) {
    const a = Math.random() * Math.PI * 2;
    this._spawn(
      x + Math.cos(a) * 0.46,
      y + Math.sin(a) * 0.45,
      z - 0.2,
      Math.cos(a) * 1.1,
      Math.sin(a) * 0.8 + 0.4,
      -5.5 - Math.random() * 3.0,
      rush ? (Math.random() > 0.4 ? 0xfacc15 : 0xff5722) : (Math.random() > 0.4 ? 0xfbbf24 : 0xfff3b0),
      0.24,
      0.75, 0.75, 2.6, 0
    );
  }

  /** Twin exhaust fire sparks & street dust kicked up behind Turbo Auto-Rickshaw! */
  rickshawTrail(x, y, z, yaw = 0) {
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    for (const side of [-0.24, 0.24]) {
      const lz = -0.92;
      const wx = x + side * cosY + lz * sinY;
      const wz = z - side * sinY + lz * cosY;
      this._spawn(
        wx + (Math.random() - 0.5) * 0.08,
        y + 0.08,
        wz + (Math.random() - 0.5) * 0.08,
        (Math.random() - 0.5) * 1.1 - sinY * 2.2,
        0.5 + Math.random() * 1.2,
        (Math.random() - 0.5) * 1.1 - cosY * 2.2,
        Math.random() > 0.35 ? 0x22c55e : 0xfacc15,
        0.24,
        1.0, 0.8, 1.9, 2.0
      );
    }
  }

  /** Crimson-gold parkour sparks & tire dust behind Lahore Street Cycle! */
  cycleTrail(x, y, z, inAir = false) {
    this._spawn(
      x + (Math.random() - 0.5) * 0.18,
      y + 0.07,
      z - 0.52,
      (Math.random() - 0.5) * 1.3,
      inAir ? -0.4 + Math.random() * 0.8 : 0.6 + Math.random() * 0.9,
      -2.6 - Math.random() * 1.6,
      Math.random() > 0.4 ? 0xf43f5e : 0xfacc15,
      0.24,
      0.9, 0.7, 1.7, inAir ? 1.5 : 3.2
    );
  }

  /** Dramatic impact shatter burst when Rickshaw or Cycle absorbs a fatal crash (Hoverboard save)! */
  vehicleSmashBurst(x, y, z, color = 0x22c55e) {
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const spd = 3.2 + Math.random() * 3.8;
      this._spawn(
        x + Math.cos(a) * 0.3,
        y + 0.55 + Math.random() * 0.5,
        z + Math.sin(a) * 0.3,
        Math.cos(a) * spd,
        2.2 + Math.random() * 3.4,
        Math.sin(a) * spd,
        i % 3 === 0 ? 0xfacc15 : (i % 2 === 0 ? color : 0xfef08a),
        0.52,
        1.45, 1.15, 1.45, 7.5
      );
    }
  }

  /** Playful burst when snagging food/charkhi off a roadside Rerhi cart! */
  snatchBurst(x, y, z, color = 0xfbbf24) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      this._spawn(
        x, y + 0.95, z,
        Math.cos(a) * (2.2 + Math.random() * 1.4),
        1.8 + Math.random() * 2.4,
        Math.sin(a) * 1.8,
        i % 2 === 0 ? color : 0xfff3b0,
        0.38,
        1.05, 1.05, 1.05, 6.0
      );
    }
  }

  /** Crisp cyan-gold speed sparks when grazing/vaulting oncoming vehicles or hazards! */
  nearMissBurst(x, y, z, sideSign = 0) {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      this._spawn(
        x + sideSign * 0.25, y + 0.65 + Math.random() * 0.4, z,
        Math.cos(a) * 2.4 + sideSign * 2.2,
        1.2 + Math.random() * 1.8,
        -2.2 - Math.random() * 2.0,
        i % 2 === 0 ? 0x38bdf8 : 0xfef08a,
        0.28,
        0.95, 0.75, 1.75, 4.2
      );
    }
  }

  /** Punchy dust & ember impact sparks on stumble / side-bump! */
  stumbleBurst(x, y, z) {
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      this._spawn(
        x, y + 0.35, z,
        Math.cos(a) * (2.4 + Math.random() * 1.4),
        1.6 + Math.random() * 1.8,
        Math.sin(a) * 1.8,
        i % 3 === 0 ? 0xff6b35 : 0xe7d3b4,
        0.36,
        1.15, 0.85, 1.15, 6.5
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
      p.vy -= p.grav * dt;
      p.mesh.scale.set(p.sx * t, p.sy * t, p.sz * t);
      p.mesh.material.opacity = t * 0.9;
    }
  }

  dispose() {
    this.group.traverse((o) => {
      if (o.isMesh) { o.geometry?.dispose?.(); o.material?.dispose?.(); }
    });
    this.group.parent?.remove(this.group);
  }
}
