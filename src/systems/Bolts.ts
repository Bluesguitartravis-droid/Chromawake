// v0.3.9 SPLATTER JACK's paint bolts: a fixed pool drawn by ONE InstancedMesh (a single draw call however many are in
// flight, so heavy firing never adds draw calls on low). Pure motion + hit test; the game applies damage / procs.
import * as THREE from 'three';
import { GUN_CONFIG } from '../constants';

export interface Bolt {
  alive: boolean;
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
  life: number;
  dmgMult: number;
  /** CAROM GLAZE: bounces left; enemy id the bolt must not hit again. */
  bounces: number;
  skipId: number;
  color: THREE.Color;
}

export interface BoltTarget {
  id: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  alive: boolean;
}

export class Bolts {
  public mesh: THREE.InstancedMesh;
  public pool: Bolt[] = [];
  public fired = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);
  private dir = new THREE.Vector3();
  private sc = new THREE.Vector3(1, 1, 1);
  private pos = new THREE.Vector3();

  constructor() {
    const geo = new THREE.CapsuleGeometry(0.11, 0.5, 2, 6);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.mesh = new THREE.InstancedMesh(geo, mat, GUN_CONFIG.pool);
    this.mesh.name = 'jack_bolts';
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    for (let i = 0; i < GUN_CONFIG.pool; i++) {
      this.pool.push({ alive: false, x: 0, y: 0, z: 0, dx: 0, dz: 1, life: 0, dmgMult: 1, bounces: 0, skipId: -1, color: new THREE.Color() });
      this.mesh.setColorAt(i, new THREE.Color(0x2ee6c8));
    }
  }

  public get alive(): number {
    let n = 0;
    for (const b of this.pool) if (b.alive) n++;
    return n;
  }

  /** Spawn a bolt; reuses the oldest one when the pool is full. */
  public fire(x: number, y: number, z: number, dx: number, dz: number, range: number, color: number, bounces: number): Bolt {
    let b = this.pool.find((q) => !q.alive);
    if (!b) b = this.pool.reduce((a, q) => (q.life < a.life ? q : a));
    const l = Math.max(1e-4, Math.hypot(dx, dz));
    b.alive = true;
    b.x = x;
    b.y = y;
    b.z = z;
    b.dx = dx / l;
    b.dz = dz / l;
    b.life = range / GUN_CONFIG.bulletSpeed;
    b.dmgMult = 1;
    b.bounces = bounces;
    b.skipId = -1;
    b.color.setHex(color);
    this.fired++;
    return b;
  }

  /** Move every bolt (sub-stepped so a fast bolt never tunnels through a small foe); onHit returns true to consume it. */
  public update(dt: number, targets: readonly BoltTarget[], solid: (x: number, z: number, y: number) => boolean, onHit: (b: Bolt, t: BoltTarget) => void): void {
    const steps = Math.max(1, Math.ceil((GUN_CONFIG.bulletSpeed * dt) / 0.35));
    const h = dt / steps;
    for (const b of this.pool) {
      if (!b.alive) continue;
      for (let s = 0; s < steps && b.alive; s++) {
        b.x += b.dx * GUN_CONFIG.bulletSpeed * h;
        b.z += b.dz * GUN_CONFIG.bulletSpeed * h;
        b.life -= h;
        if (b.life <= 0 || solid(b.x, b.z, b.y)) {
          b.alive = false;
          break;
        }
        for (const t of targets) {
          if (!t.alive || (b.skipId >= 0 && t.id === b.skipId)) continue; // v0.3.10: skipId -1 = none (negative ids are chests / crates)
          if (Math.abs(t.y - b.y) > 2.2) continue;
          if (Math.hypot(t.x - b.x, t.z - b.z) <= t.radius + GUN_CONFIG.bulletRadius) {
            b.alive = false;
            onHit(b, t);
            break;
          }
        }
      }
    }
    this.sync();
  }

  public clear(): void {
    for (const b of this.pool) b.alive = false;
    this.sync();
  }

  private sync(): void {
    let n = 0;
    for (const b of this.pool) {
      if (!b.alive) continue;
      this.dir.set(b.dx, 0, b.dz);
      this.q.setFromUnitVectors(this.up, this.dir);
      this.pos.set(b.x, b.y, b.z);
      this.m.compose(this.pos, this.q, this.sc);
      this.mesh.setMatrixAt(n, this.m);
      this.mesh.setColorAt(n, b.color);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.visible = n > 0;
  }
}
