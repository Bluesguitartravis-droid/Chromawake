// v0.3.0 homing paint missiles (WAYWARD COMET / PRISM SHARD procs). One instanced head + one instanced trail of
// shrinking paint puffs: 2 draws while any missile flies, 0 otherwise. Colour comes from the vibrance splash palette.
import * as THREE from 'three';

export interface MissileTarget {
  id: number;
  x: number;
  y: number;
  z: number;
  r: number;
}

interface Missile {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  target: number | null;
  life: number;
  damage: number;
  coef: number;
  depth: number;
  color: THREE.Color;
  trail: THREE.Vector3[];
  trailHead: number;
  trailTimer: number;
}

const CAP = 16;
const TRAIL = 8;
const SPEED = 13;
const TURN = 7;
const LIFE = 3.2;

export class Missiles {
  public readonly group = new THREE.Group();
  private head: THREE.InstancedMesh;
  private trail: THREE.InstancedMesh;
  private list: Missile[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  public launched = 0;
  public impacts = 0;

  constructor() {
    this.group.name = 'missiles';
    this.head = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.24, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), CAP);
    this.trail = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.16, 0), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), CAP * TRAIL);
    for (const im of [this.head, this.trail]) {
      im.count = 0;
      im.visible = false;
      im.frustumCulled = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.setColorAt(0, new THREE.Color(1, 1, 1));
      this.group.add(im);
    }
    this.head.name = 'missile_heads';
    this.trail.name = 'missile_trail';
  }

  public get active(): number {
    return this.list.length;
  }

  public get draws(): number {
    return this.list.length ? 2 : 0;
  }

  public launch(x: number, y: number, z: number, target: number | null, damage: number, coef: number, depth: number, color: number): boolean {
    if (this.list.length >= CAP) return false;
    const a = Math.random() * Math.PI * 2;
    const pos = new THREE.Vector3(x, y, z);
    const trail: THREE.Vector3[] = [];
    for (let k = 0; k < TRAIL; k++) trail.push(pos.clone());
    this.list.push({
      pos,
      vel: new THREE.Vector3(Math.cos(a) * 4, 7.5, Math.sin(a) * 4), // pops up and out, then curls in
      target,
      life: LIFE,
      damage,
      coef,
      depth,
      color: new THREE.Color(color),
      trail,
      trailHead: 0,
      trailTimer: 0,
    });
    this.launched++;
    return true;
  }

  public clear(): void {
    this.list = [];
    this.head.count = 0;
    this.trail.count = 0;
    this.head.visible = false;
    this.trail.visible = false;
  }

  /** Positions of missiles in flight (debug / evidence). */
  public snapshot(): { x: number; y: number; z: number; target: number | null }[] {
    return this.list.map((q) => ({ x: q.pos.x, y: q.pos.y, z: q.pos.z, target: q.target }));
  }

  public update(
    dt: number,
    find: (x: number, y: number, z: number, prefer: number | null) => MissileTarget | null,
    onImpact: (targetId: number, damage: number, coef: number, depth: number, x: number, y: number, z: number) => void
  ): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const q = this.list[i];
      q.life -= dt;
      const t = find(q.pos.x, q.pos.y, q.pos.z, q.target);
      q.target = t ? t.id : null;
      if (t) {
        this.tmp.set(t.x - q.pos.x, t.y - q.pos.y, t.z - q.pos.z);
        const d = this.tmp.length();
        if (d < 0.55 + t.r) {
          onImpact(t.id, q.damage, q.coef, q.depth, q.pos.x, q.pos.y, q.pos.z);
          this.impacts++;
          this.list.splice(i, 1);
          continue;
        }
        this.tmp.multiplyScalar(SPEED / Math.max(0.001, d));
        q.vel.lerp(this.tmp, Math.min(1, TURN * dt * (1 + (LIFE - q.life))));
      } else q.vel.y -= 6 * dt;
      q.pos.addScaledVector(q.vel, dt);
      q.trailTimer -= dt;
      if (q.trailTimer <= 0) {
        q.trailTimer = 0.03;
        q.trailHead = (q.trailHead + 1) % TRAIL;
        q.trail[q.trailHead].copy(q.pos);
      }
      if (q.life <= 0) this.list.splice(i, 1);
    }
    this.write();
  }

  private write(): void {
    const n = this.list.length;
    this.head.count = n;
    this.trail.count = n * TRAIL;
    this.head.visible = n > 0;
    this.trail.visible = n > 0;
    if (!n) return;
    this.q.identity();
    let k = 0;
    this.list.forEach((q, i) => {
      const pulse = 1 + 0.15 * Math.sin(q.life * 30);
      this.m.compose(q.pos, this.q, this.s.setScalar(pulse));
      this.head.setMatrixAt(i, this.m);
      this.head.setColorAt(i, q.color);
      for (let j = 0; j < TRAIL; j++) {
        const age = (q.trailHead - j + TRAIL) % TRAIL; // 0 = newest
        const p = q.trail[(q.trailHead - age + TRAIL) % TRAIL];
        this.m.compose(p, this.q, this.s.setScalar(Math.max(0.05, 1 - age / TRAIL) * 1.1));
        this.trail.setMatrixAt(k, this.m);
        this.trail.setColorAt(k, q.color);
        k++;
      }
    });
    this.head.instanceMatrix.needsUpdate = true;
    this.trail.instanceMatrix.needsUpdate = true;
    if (this.head.instanceColor) this.head.instanceColor.needsUpdate = true;
    if (this.trail.instanceColor) this.trail.instanceColor.needsUpdate = true;
  }
}
