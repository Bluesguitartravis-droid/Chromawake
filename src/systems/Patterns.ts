// v0.3.11 telegraphed area / bullet patterns for bosses, elites and late (Islands LV 20+ / TINTED / Arena wave 12+) regulars:
//   slam   - growing red ground circle, then impact damage inside it + an expanding ring of projectiles
//   shock  - three quick slams: staggered rings of projectiles (gaps rotate between rings)
//   spiral - pinwheel: two (three on TINTED) rotating arms of projectiles
//   burst  - radial burst + an aimed fan
//   beam   - a red line locks toward the hero, then the foe dashes along it
// Pools: 1 instanced mesh for every projectile, 1 for every ground circle, 1 for every line. Hidden (0 draws) when unused.
import * as THREE from 'three';
import type { Enemy3D } from '../entities/Enemy3D';
import { TINT, tintedCadence } from './Routes';

export type PatternKind = 'slam' | 'shock' | 'spiral' | 'burst' | 'beam';
export interface PatternPlan { kinds: PatternKind[]; every: number; shots: number; speed: number; tinted: number }
export interface PatternInput { boss: boolean; elite: boolean; kind: string; role: string | null; level: number; tinted: number; arenaWave: number; mode: string }

export const PATTERN_TUNE = { regularFromLevel: 20, regularFromWave: 12, eliteFromLevel: 6, eliteFromWave: 6, bossEvery: 5.5, eliteEvery: 7.5, regularEvery: 9.5, baseSpeed: 6.2 };

/** Which patterns a foe uses (null = none). Pure, so tests and the sim read the same table. */
export function patternPlanFor(o: PatternInput): PatternPlan | null {
  const t = Math.max(0, o.tinted);
  const late = o.mode === 'islands' ? o.level >= PATTERN_TUNE.regularFromLevel || t > 0 : o.mode === 'arena' && o.arenaWave >= PATTERN_TUNE.regularFromWave;
  const eliteOk = o.mode === 'islands' ? o.level >= PATTERN_TUNE.eliteFromLevel || t > 0 : o.mode === 'arena' && o.arenaWave >= PATTERN_TUNE.eliteFromWave;
  let kinds: PatternKind[] | null = null;
  let every = PATTERN_TUNE.regularEvery;
  if (o.boss) {
    kinds = o.role === 'charger' ? ['slam', 'beam'] : o.role === 'ringer' ? ['spiral', 'shock'] : o.role === 'summoner' ? ['burst', 'slam'] : o.role === 'flier' ? ['burst', 'shock'] : ['slam', 'shock'];
    every = PATTERN_TUNE.bossEvery;
  } else if (o.role === 'buffer') return null;
  else if (o.elite && eliteOk) {
    kinds = o.kind === 'dock_capstan' ? ['slam'] : o.kind === 'rope_wight' ? ['spiral'] : o.kind === 'gull_drone' ? ['beam'] : ['burst'];
    every = PATTERN_TUNE.eliteEvery;
  } else if (late) {
    kinds = o.kind === 'dock_capstan' ? ['slam'] : o.kind === 'rope_wight' ? ['spiral'] : o.kind === 'gull_drone' ? ['burst'] : t >= 2 ? ['burst'] : null;
  }
  if (!kinds) return null;
  return { kinds, every: every / tintedCadence(t), shots: TINT.extraShotsPer * t, speed: PATTERN_TUNE.baseSpeed * (1 + TINT.projSpeedPer * t), tinted: t };
}

interface Cast { e: Enemy3D; kind: PatternKind; t: number; x: number; z: number; y: number; ang: number; fired: number; plan: PatternPlan; hitDone: boolean; emitAcc: number }
interface Shot { x: number; y: number; z: number; vx: number; vz: number; life: number; e: Enemy3D }

export interface PatternCtx {
  hit: (e: Enemy3D, x: number, z: number) => boolean;
  shake: (a: number, t: number) => void;
}

const TELE: Record<PatternKind, number> = { slam: 0.9, shock: 0.75, spiral: 0.6, burst: 0.55, beam: 0.8 };
const SLAM_R = 3.2;

export class Patterns {
  public readonly shots: THREE.InstancedMesh;
  public readonly circles: THREE.InstancedMesh;
  public readonly lines: THREE.InstancedMesh;
  public readonly MAX_SHOTS = 220;
  public readonly MAX_CIRCLES = 24;
  public readonly MAX_LINES = 8;
  private live: Shot[] = [];
  private casts: Cast[] = [];
  private cd = new Map<number, number>();
  private tmp = new THREE.Object3D();
  public log = { casts: {} as Record<string, number>, telegraphFrames: 0, fired: 0, hits: 0, starved: 0, maxLive: 0, impacts: 0 };
  constructor(private scene: THREE.Scene) {
    const mat = (c: number, o: number) => new THREE.MeshBasicMaterial({ color: c, transparent: o < 1, opacity: o, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    this.shots = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.26, 0), new THREE.MeshBasicMaterial({ color: 0xff7a1a, toneMapped: false }), this.MAX_SHOTS);
    this.circles = new THREE.InstancedMesh(new THREE.RingGeometry(0.8, 1.0, 40).rotateX(-Math.PI / 2), mat(0xff2a2a, 0.85), this.MAX_CIRCLES);
    this.lines = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5), mat(0xff3b30, 0.5), this.MAX_LINES);
    for (const m of [this.shots, this.circles, this.lines]) {
      m.count = 0;
      m.visible = false;
      m.frustumCulled = false;
      m.castShadow = m.receiveShadow = false;
      m.renderOrder = 3;
      m.name = 'v0311_patterns';
      scene.add(m);
    }
  }

  public get alive(): number {
    return this.live.length;
  }
  public get casting(): number {
    return this.casts.length;
  }
  public draws(): number {
    return [this.shots, this.circles, this.lines].filter((m) => m.visible).length;
  }

  public reset(): void {
    this.live = [];
    this.casts = [];
    this.cd.clear();
    for (const m of [this.shots, this.circles, this.lines]) {
      m.count = 0;
      m.visible = false;
    }
  }

  /** Start a pattern now (also the test hook). */
  public cast(e: Enemy3D, kind: PatternKind, plan: PatternPlan, px: number, pz: number): void {
    if (this.casts.some((c) => c.e === e)) return;
    this.casts.push({ e, kind, t: 0, x: e.x, z: e.z, y: e.baseY, ang: Math.atan2(pz - e.z, px - e.x), fired: 0, plan, hitDone: false, emitAcc: 0 });
    this.log.casts[kind] = (this.log.casts[kind] ?? 0) + 1;
    e.mem.patHold = 1;
  }

  /** Per foe: tick its pattern cooldown and start the next one when the hero is in range. */
  public think(e: Enemy3D, plan: PatternPlan, dt: number, px: number, pz: number): void {
    let c = this.cd.get(e.id);
    if (c === undefined) c = plan.every * (0.45 + 0.3 * ((e.id * 0.618) % 1));
    if (!this.casts.some((q) => q.e === e)) c -= dt;
    if (c <= 0 && Math.hypot(px - e.x, pz - e.z) < 14) {
      const brainBusy = e.brain && (e.mem.st ?? 0) !== 0;
      if (!brainBusy) {
        const k = plan.kinds[(e.mem.patN ?? 0) % plan.kinds.length];
        e.mem.patN = (e.mem.patN ?? 0) + 1;
        this.cast(e, k, plan, px, pz);
        c = plan.every;
      }
    }
    this.cd.set(e.id, c);
  }

  private emit(c: Cast, n: number, a0: number, speed: number, spread = Math.PI * 2): void {
    for (let k = 0; k < n; k++) {
      if (this.live.length >= this.MAX_SHOTS) {
        this.log.starved++;
        return;
      }
      const a = spread >= Math.PI * 2 - 1e-6 ? a0 + (k / n) * Math.PI * 2 : a0 - spread / 2 + (spread * (k + 0.5)) / n;
      this.live.push({ x: c.e.x, y: c.y + 0.75, z: c.e.z, vx: Math.cos(a) * speed, vz: Math.sin(a) * speed, life: 2.6, e: c.e });
      this.log.fired++;
    }
  }

  public update(dt: number, ctx: PatternCtx, px: number, py: number, pz: number, t: number): void {
    let nc = 0;
    let nl = 0;
    const ring = (x: number, y: number, z: number, r: number) => {
      if (nc >= this.MAX_CIRCLES) return;
      this.tmp.position.set(x, y + 0.06, z);
      this.tmp.rotation.set(0, 0, 0);
      this.tmp.scale.setScalar(Math.max(0.05, r));
      this.tmp.updateMatrix();
      this.circles.setMatrixAt(nc++, this.tmp.matrix);
    };
    for (const c of this.casts) {
      const e = c.e;
      c.t += dt;
      const tele = TELE[c.kind];
      const p = c.plan;
      if (!e.alive) {
        c.t = 99;
        continue;
      }
      e.phase = 'windup';
      if (c.t < tele) this.log.telegraphFrames++;
      if (c.kind === 'slam' || c.kind === 'shock') {
        const slams = c.kind === 'slam' ? 1 : 3;
        const gap = 0.32;
        const R = c.kind === 'slam' ? SLAM_R : 2.2;
        if (c.t < tele) {
          ring(e.x, c.y, e.z, R * (0.35 + 0.65 * (c.t / tele)));
          ring(e.x, c.y, e.z, R); // the full edge stays visible: this is where it lands
        } else if (c.kind === 'shock' && c.fired < slams) ring(e.x, c.y, e.z, R * (0.8 + 0.2 * Math.sin(t * 30))); // more rings coming
        while (c.fired < slams && c.t >= tele + c.fired * gap) {
          const n = (c.kind === 'slam' ? 14 : 12) + p.shots;
          this.emit(c, n, c.ang + c.fired * (Math.PI / n), p.speed * (c.kind === 'slam' ? 1 : 0.85));
          if (c.fired === 0) {
            this.log.impacts++;
            ctx.shake(0.22, 0.25);
            if (c.kind === 'slam' && Math.hypot(px - e.x, pz - e.z) < R && py - c.y < 1.2) ctx.hit(e, e.x, e.z);
          }
          c.fired++;
        }
        if (c.fired >= slams && c.t > tele + slams * gap + 0.2) c.t = 99;
      } else if (c.kind === 'spiral') {
        if (c.t < tele) ring(e.x, c.y, e.z, 1.2 + 0.4 * Math.sin(t * 20));
        else {
          const arms = p.tinted > 0 ? 3 : 2;
          c.emitAcc += dt;
          while (c.emitAcc >= 0.09) {
            c.emitAcc -= 0.09;
            const a = c.ang + (c.t - tele) * 3.4;
            this.emit(c, arms, a, p.speed * 0.8);
            if (p.shots > 0 && c.fired % 3 === 0) this.emit(c, arms, -a, p.speed * 0.7);
            c.fired++;
          }
          if (c.t > tele + 1.6) c.t = 99;
        }
      } else if (c.kind === 'burst') {
        if (c.t < tele) ring(e.x, c.y, e.z, 0.9 + 0.9 * (c.t / tele));
        else {
          this.emit(c, 10 + p.shots, c.ang + Math.PI / 10, p.speed);
          this.emit(c, 3, Math.atan2(pz - e.z, px - e.x), p.speed * 1.25, 0.5);
          c.t = 99;
        }
      } else if (c.kind === 'beam') {
        const L = 11;
        if (c.t < tele) {
          if (nl < this.MAX_LINES) {
            this.tmp.position.set(e.x, c.y + 0.05, e.z);
            this.tmp.rotation.set(0, Math.PI / 2 - c.ang, 0);
            this.tmp.scale.set(1.3, 1, L);
            this.tmp.updateMatrix();
            this.lines.setMatrixAt(nl++, this.tmp.matrix);
          }
        } else if (c.t < tele + 0.38) {
          const sp = L / 0.38;
          const nx = e.x + Math.cos(c.ang) * sp * dt;
          const nz = e.z + Math.sin(c.ang) * sp * dt;
          const b = e.confine;
          e.x = b ? Math.max(b.minX + e.radius, Math.min(b.maxX - e.radius, nx)) : nx;
          e.z = b ? Math.max(b.minZ + e.radius, Math.min(b.maxZ - e.radius, nz)) : nz;
          c.x = e.x;
          c.z = e.z;
          if (!c.hitDone && Math.hypot(px - e.x, pz - e.z) < e.radius + 0.9 && py - c.y < 1.4 && ctx.hit(e, e.x, e.z)) c.hitDone = true;
        } else {
          this.emit(c, 6 + p.shots, c.ang, p.speed * 0.8);
          c.t = 99;
        }
      }
    }
    for (const c of this.casts) if (c.t >= 99) c.e.mem.patHold = 0;
    this.casts = this.casts.filter((c) => c.t < 99);
    // projectiles
    let n = 0;
    for (const s of this.live) {
      s.life -= dt;
      s.x += s.vx * dt;
      s.z += s.vz * dt;
      if (s.life > 0 && Math.hypot(px - s.x, pz - s.z) < 0.62 && Math.abs(py + 0.8 - s.y) < 1.3) {
        if (ctx.hit(s.e, s.x - s.vx * 0.05, s.z - s.vz * 0.05)) {
          this.log.hits++;
          s.life = 0;
        }
      }
      if (s.life <= 0) continue;
      this.tmp.position.set(s.x, s.y, s.z);
      this.tmp.rotation.set(0, t * 6, 0);
      this.tmp.scale.setScalar(1);
      this.tmp.updateMatrix();
      this.shots.setMatrixAt(n++, this.tmp.matrix);
    }
    this.live = this.live.filter((s) => s.life > 0);
    this.log.maxLive = Math.max(this.log.maxLive, this.live.length);
    this.shots.count = n;
    this.circles.count = nc;
    this.lines.count = nl;
    for (const m of [this.shots, this.circles, this.lines]) {
      m.visible = m.count > 0;
      if (m.visible) m.instanceMatrix.needsUpdate = true;
    }
  }
}
