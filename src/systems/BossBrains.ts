// v0.3.7 boss brains (THE PALETTE KNIFE, THE ROSE WINDOW, THE EASEL MATRON, SFUMATO) and the VARNISHER kite brain.
// Placeholder geometry: shared, single-material meshes that exist only while a v0.3.7 boss / VARNISHER needs them.
import * as THREE from 'three';
import type { Enemy3D } from '../entities/Enemy3D';
import { ARENA_HALF_D, ARENA_HALF_W } from '../constants';
import { BUFFER, type BossType } from './Routes';

export interface BrainCtx {
  fx: BossFx;
  /** Damage the player if within r of (x, z) and feet below maxY above ground; returns true on contact. */
  hit: (e: Enemy3D, x: number, z: number, r: number, maxY?: number) => boolean;
  summon: (e: Enemy3D, n: number) => void;
  addsAlive: (e: Enemy3D) => number;
  shake: (a: number, t: number) => void;
  log: (tag: string) => void;
  tempo: number;
}

type Rect = { minX: number; maxX: number; minZ: number; maxZ: number };
const boundsOf = (e: Enemy3D): Rect => e.confine ?? { minX: -ARENA_HALF_W + 1, maxX: ARENA_HALF_W - 1, minZ: -ARENA_HALF_D + 1, maxZ: ARENA_HALF_D - 1 };

export interface Ring { e: Enemy3D; x: number; z: number; y: number; r: number; gapA: number; gapW: number; n: number; speed: number; max: number; done: boolean }

/** Shared telegraph / projectile meshes. Each is one draw call and hidden when unused. */
export class BossFx {
  public strip: THREE.Mesh;
  public target: THREE.Mesh;
  public bubble: THREE.Mesh;
  public ringMesh: THREE.InstancedMesh;
  public tethers: THREE.LineSegments;
  public rings: Ring[] = [];
  private tmp = new THREE.Object3D();
  public readonly MAX_RING = 96;
  constructor(private scene: THREE.Scene) {
    const tel = (c: number, o: number) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    this.strip = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5), tel(0xff3b30, 0.5));
    this.target = new THREE.Mesh(new THREE.RingGeometry(0.75, 1.0, 32).rotateX(-Math.PI / 2), tel(0xff3b30, 0.85));
    this.bubble = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), tel(0x66e0ff, 0.28));
    this.ringMesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.32, 0), new THREE.MeshBasicMaterial({ color: 0xff5fd2, toneMapped: false }), this.MAX_RING);
    this.ringMesh.frustumCulled = false;
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(2 * 3 * 12), 3));
    this.tethers = new THREE.LineSegments(tg, new THREE.LineBasicMaterial({ color: 0x66e0ff, transparent: true, opacity: 0.9, toneMapped: false }));
    this.tethers.frustumCulled = false;
    for (const m of this.meshes()) {
      m.visible = false;
      m.castShadow = false;
      m.receiveShadow = false;
      m.name = 'v037fx';
      scene.add(m);
    }
  }
  public meshes(): THREE.Object3D[] {
    return [this.strip, this.target, this.bubble, this.ringMesh, this.tethers];
  }
  /** v0.4.2 boss swarm: each live boss gets its own strip / target / bubble (the first owner reuses the shared meshes; extra bosses
   *  get lazily-made clones that share geometry + shader). Hidden meshes cost no draw call. */
  private views = new Map<Enemy3D, { strip: THREE.Mesh; target: THREE.Mesh; bubble: THREE.Mesh; base: boolean }>();
  private spare: { strip: THREE.Mesh; target: THREE.Mesh; bubble: THREE.Mesh }[] = [];
  public of(e: Enemy3D): { strip: THREE.Mesh; target: THREE.Mesh; bubble: THREE.Mesh } {
    let v = this.views.get(e);
    if (v) return v;
    if (![...this.views.values()].some((q) => q.base)) v = { strip: this.strip, target: this.target, bubble: this.bubble, base: true };
    else {
      const s = this.spare.pop();
      if (s) v = { ...s, base: false };
      else {
        const mk = (src: THREE.Mesh) => {
          const m = new THREE.Mesh(src.geometry, (src.material as THREE.Material).clone());
          m.visible = false;
          m.castShadow = false;
          m.receiveShadow = false;
          m.name = 'v042fx';
          this.scene.add(m);
          return m;
        };
        v = { strip: mk(this.strip), target: mk(this.target), bubble: mk(this.bubble), base: false };
      }
    }
    this.views.set(e, v);
    return v;
  }
  /** Hide + release the telegraph views of bosses that died / despawned; a bubble only shows on a live untouchable boss. */
  public prune(live: readonly Enemy3D[]): void {
    for (const [e, v] of this.views) {
      if (e.alive && live.includes(e)) {
        if (!e.untouchable) v.bubble.visible = false;
        continue;
      }
      v.strip.visible = v.target.visible = v.bubble.visible = false;
      this.views.delete(e);
      if (!v.base) this.spare.push({ strip: v.strip, target: v.target, bubble: v.bubble });
    }
  }
  public get viewCount(): number {
    return this.views.size;
  }
  public reset(): void {
    this.rings = [];
    for (const m of this.meshes()) m.visible = false;
    for (const [, v] of this.views) {
      v.strip.visible = v.target.visible = v.bubble.visible = false;
      if (!v.base) this.spare.push({ strip: v.strip, target: v.target, bubble: v.bubble });
    }
    this.views.clear();
  }
  public dispose(): void {
    for (const m of this.meshes()) this.scene.remove(m);
    for (const s of this.spare) for (const m of [s.strip, s.target, s.bubble]) this.scene.remove(m);
    for (const [, v] of this.views) if (!v.base) for (const m of [v.strip, v.target, v.bubble]) this.scene.remove(m);
  }
  /** Advance rings; returns ring hits via ctx. */
  public update(dt: number, ctx: BrainCtx, px: number, pz: number): void {
    let n = 0;
    for (const g of this.rings) {
      g.r += g.speed * dt;
      if (g.r > g.max || !g.e.alive) g.done = true;
      if (g.done) continue;
      const dx = px - g.x;
      const dz = pz - g.z;
      const d = Math.hypot(dx, dz);
      if (Math.abs(d - g.r) < 0.55) {
        let a = Math.atan2(dz, dx) - g.gapA;
        a = ((a % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
        if (Math.abs(a) > g.gapW / 2 && ctx.hit(g.e, px, pz, 1, 1.0)) g.done = true;
      }
      for (let k = 0; k < g.n && n < this.MAX_RING; k++) {
        const a = g.gapA + g.gapW / 2 + ((Math.PI * 2 - g.gapW) * (k + 0.5)) / g.n;
        this.tmp.position.set(g.x + Math.cos(a) * g.r, g.y + 0.7, g.z + Math.sin(a) * g.r);
        this.tmp.rotation.y = a;
        this.tmp.updateMatrix();
        this.ringMesh.setMatrixAt(n++, this.tmp.matrix);
      }
    }
    this.rings = this.rings.filter((g) => !g.done);
    this.ringMesh.count = n;
    this.ringMesh.instanceMatrix.needsUpdate = true;
    this.ringMesh.visible = n > 0;
  }
  public setTethers(pairs: [Enemy3D, Enemy3D][]): void {
    const pos = this.tethers.geometry.attributes.position as THREE.BufferAttribute;
    let k = 0;
    for (const [a, b] of pairs.slice(0, 12)) {
      pos.setXYZ(k++, a.x, a.baseY + a.y + 1.4, a.z);
      pos.setXYZ(k++, b.x, b.baseY + b.y + 1.0, b.z);
    }
    this.tethers.geometry.setDrawRange(0, k);
    pos.needsUpdate = true;
    this.tethers.visible = k > 0;
  }
}

const near = (e: Enemy3D, px: number, pz: number) => Math.hypot(px - e.x, pz - e.z);

/** THE PALETTE KNIFE: telegraphed lunges (red strip) that slam into the island edge and stagger it (x1.5 damage taken for 1.6 s). */
function charger(ctx: BrainCtx): NonNullable<Enemy3D['brain']> {
  return (e, dt, _t, px, _py, pz) => {
    const m = e.mem;
    m.t = (m.t ?? 1.5) - dt;
    const fx = ctx.fx;
    const st = m.st ?? 0;
    if (st === 0) {
      e.phase = 'approach';
      const d = near(e, px, pz);
      e.facingAngle = Math.atan2(px - e.x, pz - e.z);
      e.vx = ((px - e.x) / Math.max(0.01, d)) * 2.0 * e.speedMult;
      e.vz = ((pz - e.z) / Math.max(0.01, d)) * 2.0 * e.speedMult;
      if (m.t <= 0) {
        m.st = 1;
        m.t = 0.95 / ctx.tempo;
        m.dx = (px - e.x) / Math.max(0.01, d);
        m.dz = (pz - e.z) / Math.max(0.01, d);
        e.facingAngle = Math.atan2(m.dx, m.dz);
        ctx.log('charger:telegraph');
      }
    } else if (st === 1) {
      e.phase = 'windup';
      e.vx = e.vz = 0;
      fx.of(e).strip.visible = true;
      fx.of(e).strip.position.set(e.x, e.baseY + 0.06, e.z);
      fx.of(e).strip.rotation.y = e.facingAngle;
      fx.of(e).strip.scale.set(e.radius * 1.6, 1, 14);
      (fx.of(e).strip.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.3 * Math.abs(Math.sin(m.t * 18));
      if (m.t <= 0) {
        m.st = 2;
        m.t = 1.3;
        m.hit = 0;
        fx.of(e).strip.visible = false;
        ctx.log('charger:lunge');
      }
    } else if (st === 2) {
      e.phase = 'attack';
      const sp = 15 * ctx.tempo;
      e.vx = m.dx * sp;
      e.vz = m.dz * sp;
      if (!m.hit && ctx.hit(e, e.x, e.z, e.radius + 0.4)) m.hit = 1;
      const b = boundsOf(e);
      const nx = e.x + e.vx * dt;
      const nz = e.z + e.vz * dt;
      const wall = nx < b.minX + e.radius || nx > b.maxX - e.radius || nz < b.minZ + e.radius || nz > b.maxZ - e.radius;
      if (wall) {
        m.st = 3;
        m.t = 1.6;
        e.vx = e.vz = 0;
        e.vulnMult = 1.5;
        e.glow = 0xffd166;
        ctx.shake(0.35, 0.4);
        ctx.log('charger:wallslam');
      } else if (m.t <= 0) {
        m.st = 4;
        m.t = 0.6;
      }
    } else if (st === 3) {
      e.phase = 'hurt';
      e.vx = e.vz = 0;
      if (m.t <= 0) {
        m.st = 0;
        m.t = 1.4 / ctx.tempo;
        e.vulnMult = 1;
        e.glow = null;
      }
    } else {
      e.phase = 'recover';
      e.vx *= 0.85;
      e.vz *= 0.85;
      if (m.t <= 0) {
        m.st = 0;
        m.t = 1.2 / ctx.tempo;
      }
    }
  };
}

/** THE ROSE WINDOW: keeps ~7 m away and fires expanding rings of shards with a dashable gap (pulse telegraph first). */
function ringer(ctx: BrainCtx): NonNullable<Enemy3D['brain']> {
  return (e, dt, t, px, _py, pz) => {
    const m = e.mem;
    m.t = (m.t ?? 1.6) - dt;
    const d = near(e, px, pz);
    const ux = (px - e.x) / Math.max(0.01, d);
    const uz = (pz - e.z) / Math.max(0.01, d);
    e.facingAngle = Math.atan2(ux, uz);
    const want = d > 8.5 ? 1 : d < 5.5 ? -1 : 0;
    e.vx = (ux * want * 2.6 - uz * 1.2) * e.speedMult;
    e.vz = (uz * want * 2.6 + ux * 1.2) * e.speedMult;
    if ((m.st ?? 0) === 0) {
      e.phase = 'approach';
      if (m.t <= 0) {
        m.st = 1;
        m.t = 0.8 / ctx.tempo;
        ctx.log('ringer:telegraph');
      }
    } else {
      e.phase = 'windup';
      e.vx = e.vz = 0;
      const fx = ctx.fx;
      fx.of(e).target.visible = true;
      fx.of(e).target.position.set(e.x, e.baseY + 0.07, e.z);
      fx.of(e).target.scale.setScalar(e.radius * (1.4 + (0.8 - m.t) * 2.5));
      if (m.t <= 0) {
        const n = Math.min(40, 22 + 4 * (ctx.tempo > 1 ? 2 : 0) + (m.fired ?? 0) % 3 * 2);
        const gapA = Math.atan2(pz - e.z, px - e.x) + (Math.sin(t * 1.7) * 1.2);
        fx.rings.push({ e, x: e.x, z: e.z, y: e.baseY, r: e.radius, gapA, gapW: 0.9, n, speed: 5.2 * ctx.tempo, max: 15, done: false });
        m.fired = (m.fired ?? 0) + 1;
        fx.of(e).target.visible = false;
        m.st = 0;
        m.t = 2.4 / ctx.tempo;
        ctx.log('ringer:ring');
      }
    }
  };
}

/** THE EASEL MATRON: summons ink adds; shielded (immune, cyan bubble) while any of them live; a slow ground swipe up close. */
function summoner(ctx: BrainCtx): NonNullable<Enemy3D['brain']> {
  return (e, dt, _t, px, _py, pz) => {
    const m = e.mem;
    m.t = (m.t ?? 0.6) - dt;
    m.sw = (m.sw ?? 2) - dt;
    const fx = ctx.fx;
    const adds = ctx.addsAlive(e);
    e.untouchable = adds > 0;
    fx.of(e).bubble.visible = e.untouchable;
    if (e.untouchable) {
      fx.of(e).bubble.position.set(e.x, e.baseY + e.radius * 1.1, e.z);
      fx.of(e).bubble.scale.setScalar(e.radius * 1.9);
    }
    const d = near(e, px, pz);
    e.facingAngle = Math.atan2(px - e.x, pz - e.z);
    const st = m.st ?? 0;
    if (st === 0) {
      e.phase = 'approach';
      const dir = d < 6 ? -1 : d > 9 ? 1 : 0;
      e.vx = ((px - e.x) / Math.max(0.01, d)) * 1.6 * dir * e.speedMult;
      e.vz = ((pz - e.z) / Math.max(0.01, d)) * 1.6 * dir * e.speedMult;
      if (m.t <= 0 && adds === 0) {
        m.st = 1;
        m.t = 1.0;
        ctx.log('summoner:telegraph');
      } else if (d < 3.6 && m.sw <= 0) {
        m.st = 2;
        m.t = 0.75 / ctx.tempo;
        ctx.log('summoner:swipe');
      }
    } else if (st === 1) {
      e.phase = 'windup';
      e.vx = e.vz = 0;
      fx.of(e).target.visible = true;
      fx.of(e).target.position.set(e.x, e.baseY + 0.07, e.z);
      fx.of(e).target.scale.setScalar(e.radius * 2.2);
      if (m.t <= 0) {
        fx.of(e).target.visible = false;
        ctx.summon(e, 2 + Math.min(2, Math.floor(ctx.tempo - 1 + 0.5)));
        m.st = 0;
        m.t = 6.5 / ctx.tempo;
        ctx.log('summoner:summon');
      }
    } else {
      e.phase = 'windup';
      e.vx = e.vz = 0;
      if (m.t <= 0) {
        ctx.hit(e, e.x, e.z, 3.2);
        m.st = 0;
        m.sw = 2.2;
      }
    }
  };
}

/** SFUMATO: hovers out of reach (immune) and swoops at a marked spot; hittable only while diving and while knocked down after the dive. */
function flier(ctx: BrainCtx): NonNullable<Enemy3D['brain']> {
  return (e, dt, t, px, _py, pz) => {
    const m = e.mem;
    m.t = (m.t ?? 2.2) - dt;
    const fx = ctx.fx;
    const st = m.st ?? 0;
    const HOVER = 4.6;
    if (st === 0) {
      e.phase = 'approach';
      e.untouchable = true;
      const a = t * 0.6;
      const tx = px + Math.cos(a) * 6;
      const tz = pz + Math.sin(a) * 6;
      e.vx = Math.max(-6, Math.min(6, (tx - e.x) * 1.6));
      e.vz = Math.max(-6, Math.min(6, (tz - e.z) * 1.6));
      e.vy = Math.max(-4, Math.min(4, (HOVER - e.y) * 2.5));
      e.facingAngle = Math.atan2(px - e.x, pz - e.z);
      if (m.t <= 0) {
        m.st = 1;
        m.t = 1.1 / ctx.tempo;
        m.tx = px;
        m.tz = pz;
        ctx.log('flier:telegraph');
      }
    } else if (st === 1) {
      e.phase = 'windup';
      e.vx = e.vz = 0;
      e.vy = (HOVER - e.y) * 2;
      fx.of(e).target.visible = true;
      fx.of(e).target.position.set(m.tx, e.baseY + 0.07, m.tz);
      fx.of(e).target.scale.setScalar(1.9);
      if (m.t <= 0) {
        m.st = 2;
        m.t = 1.2;
        m.hit = 0;
        e.untouchable = false;
        ctx.log('flier:dive');
      }
    } else if (st === 2) {
      e.phase = 'attack';
      const dx = m.tx - e.x;
      const dz = m.tz - e.z;
      const dd = Math.hypot(dx, dz, e.y);
      const sp = 17 * ctx.tempo;
      e.vx = (dx / Math.max(0.01, dd)) * sp;
      e.vz = (dz / Math.max(0.01, dd)) * sp;
      e.vy = (-e.y / Math.max(0.01, dd)) * sp;
      if (e.y < 1.6 && !m.hit && ctx.hit(e, e.x, e.z, 1.9)) m.hit = 1;
      if (e.y <= 0.7 || m.t <= 0) {
        fx.of(e).target.visible = false;
        m.st = 3;
        m.t = 2.2;
        e.y = 0.5;
        e.vx = e.vz = e.vy = 0;
        ctx.shake(0.2, 0.3);
        ctx.log('flier:grounded');
      }
    } else {
      e.phase = 'hurt';
      e.untouchable = false;
      e.vx = e.vz = 0;
      e.vy = 0;
      if (m.t <= 0) {
        m.st = 0;
        m.t = 2.6 / ctx.tempo;
      }
    }
  };
}

export function bossBrain(type: BossType, ctx: BrainCtx): NonNullable<Enemy3D['brain']> {
  return type === 'charger' ? charger(ctx) : type === 'ringer' ? ringer(ctx) : type === 'summoner' ? summoner(ctx) : flier(ctx);
}

/** VARNISHER: no attack; keeps as far from the hero as the bounds allow, but within a 12 m leash; re-targets when stuck. */
export function bufferBrain(): NonNullable<Enemy3D['brain']> {
  return (e, dt, _t, px, _py, pz) => {
    const m = e.mem;
    m.re = (m.re ?? 0) - dt;
    m.chk = (m.chk ?? 1) - dt;
    const b = boundsOf(e);
    const pad = 1.2;
    const clampX = (x: number) => Math.max(b.minX + pad, Math.min(b.maxX - pad, x));
    const clampZ = (z: number) => Math.max(b.minZ + pad, Math.min(b.maxZ - pad, z));
    if (m.re <= 0 || m.tx === undefined) {
      let best = -1e9;
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const cx = clampX(e.x + Math.cos(a) * 5);
        const cz = clampZ(e.z + Math.sin(a) * 5);
        const d = Math.hypot(cx - px, cz - pz);
        const score = Math.min(d, BUFFER.kiteLeash) - Math.max(0, d - BUFFER.kiteLeash) * 2 + (m.stuck ? Math.random() * 6 : 0);
        if (score > best) {
          best = score;
          m.tx = cx;
          m.tz = cz;
        }
      }
      // Cornered: also consider spots across the whole bounds (it runs past you rather than pinning itself in a corner).
      if (Math.hypot(e.x - px, e.z - pz) < 6) {
        for (let gx = 0; gx <= 4; gx++)
          for (let gz = 0; gz <= 4; gz++) {
            const cx = clampX(b.minX + ((b.maxX - b.minX) * gx) / 4);
            const cz = clampZ(b.minZ + ((b.maxZ - b.minZ) * gz) / 4);
            const d = Math.hypot(cx - px, cz - pz);
            const score = Math.min(d, BUFFER.kiteLeash) - Math.max(0, d - BUFFER.kiteLeash) * 2 - 0.15 * Math.hypot(cx - e.x, cz - e.z);
            if (score > best) {
              best = score;
              m.tx = cx;
              m.tz = cz;
            }
          }
      }
      m.stuck = 0;
      m.re = 0.5;
    }
    if (m.chk <= 0) {
      const moved = Math.hypot(e.x - (m.lx ?? e.x), e.z - (m.lz ?? e.z));
      const far = Math.hypot((m.tx ?? e.x) - e.x, (m.tz ?? e.z) - e.z);
      if (moved < 0.3 && far > 1 && near(e, px, pz) < 6) m.stuck = 1;
      m.lx = e.x;
      m.lz = e.z;
      m.chk = 1;
    }
    const dx = (m.tx ?? e.x) - e.x;
    const dz = (m.tz ?? e.z) - e.z;
    const d = Math.hypot(dx, dz);
    const sp = d > 0.3 ? BUFFER.speed * e.speedMult : 0;
    e.vx = d > 0.01 ? (dx / d) * sp : 0;
    e.vz = d > 0.01 ? (dz / d) * sp : 0;
    e.phase = 'approach';
    e.facingAngle = Math.atan2(px - e.x, pz - e.z);
  };
}
