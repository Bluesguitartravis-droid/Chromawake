// v0.3.5 platforming gauntlets: a chain of floating platforms from an island edge out to the side island that holds
// its chest. Generation is pure + deterministic (own RNG stream); every gauntlet is validated with a kinematic replay
// of the hero's real jump / dash physics (same constants and per-frame integration as Player3D) before it is kept.
import { PLAYER_CONFIG, DASH_CONFIG, ROLL_CONFIG, ROLL_SPEED } from '../constants';
import type { Block } from './World';

export const GT_LEVEL = 1.2;
export type GtKind = 'stone' | 'crumble' | 'move' | 'circle' | 'checkpoint' | 'goal';
export interface GtPlat {
  kind: GtKind;
  /** Live collision block (movers / crumblers are mutated at runtime). */
  block: Block;
  cx: number;
  cz: number;
  w: number;
  d: number;
  top: number;
  /** Movers: linear axis (unit) + amplitude, or circle radius; all movers of one gauntlet share `period`. */
  ax?: number;
  az?: number;
  amp?: number;
  phase?: number;
  /** Hop INTO this platform needs jump + dash (a dash gap). */
  dashGap?: boolean;
}
export interface GauntletDef {
  island: number;
  side: number;
  tier: number;
  large: boolean;
  period: number;
  /** Respawn spot at the start (on the island edge). */
  start: { x: number; y: number; z: number };
  /** Island-edge launch strip (static rect the first hop leaves from). */
  launch: { minX: number; maxX: number; minZ: number; maxZ: number; top: number };
  plats: GtPlat[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Index into plats of checkpoint platforms. */
  checkpoints: number[];
  /** Generation attempts used (1 = first layout passed). */
  attempts: number;
  fallback: boolean;
}

export const GT_REJECTS: Record<string, number> = {};
const rej = (k: string): null => { GT_REJECTS[k] = (GT_REJECTS[k] ?? 0) + 1; return null; };
export const CRUMBLE_SHAKE = 0.75;
export const CRUMBLE_GONE = 2.4;

/** Platform centre at gauntlet time t. */
export function platCenter(p: GtPlat, t: number, period: number): { x: number; z: number } {
  if (p.kind === 'move') {
    const s = Math.sin(((t / period) + (p.phase ?? 0)) * Math.PI * 2) * (p.amp ?? 0);
    return { x: p.cx + (p.ax ?? 0) * s, z: p.cz + (p.az ?? 0) * s };
  }
  if (p.kind === 'circle') {
    const a = ((t / period) + (p.phase ?? 0)) * Math.PI * 2;
    return { x: p.cx + Math.cos(a) * (p.amp ?? 0), z: p.cz + Math.sin(a) * (p.amp ?? 0) };
  }
  return { x: p.cx, z: p.cz };
}
const moving = (p: GtPlat) => p.kind === 'move' || p.kind === 'circle';

interface R { minX: number; maxX: number; minZ: number; maxZ: number; top: number }
function rectAt(p: GtPlat | R, t: number, period: number): R {
  if ('kind' in p) {
    const c = platCenter(p, t, period);
    return { minX: c.x - p.w / 2, maxX: c.x + p.w / 2, minZ: c.z - p.d / 2, maxZ: c.z + p.d / 2, top: p.top };
  }
  return p;
}

/** The stick is digital-direction (Player3D normalises it), so the only air control is letting go: `release` s after take-off. */
export interface HopOpt { release: number | null; dashAt: number | null; stand?: boolean }
/** v0.3.9: the mid-air move each hero has: the swordsman's tap dash, SPLATTER JACK's fixed roll (also an air-dash). */
export type HopHero = 'swordsman' | 'gunslinger';
export const HOP_DASH: Record<HopHero, { dist: number; speed: number }> = {
  swordsman: { dist: DASH_CONFIG.baseDistance, speed: DASH_CONFIG.baseSpeed },
  gunslinger: { dist: ROLL_CONFIG.distance, speed: ROLL_SPEED },
};
/** Heroes every kept gauntlet must be clearable by (base and top move speed). */
export const GT_HEROES: HopHero[] = ['swordsman', 'gunslinger'];
const OPTS: HopOpt[] = [
  { release: null, dashAt: null }, { release: 0.5, dashAt: null }, { release: 0.38, dashAt: null }, { release: 0.28, dashAt: null },
  { release: 0.2, dashAt: null }, { release: 0.12, dashAt: null }, { release: 0.05, dashAt: null }, { release: 0, dashAt: null },
  { release: null, dashAt: 0.12 }, { release: null, dashAt: 0.25 }, { release: null, dashAt: 0.37 }, { release: 0.45, dashAt: 0.2 }, { release: 0.4, dashAt: 0.3 },
  { release: null, dashAt: null, stand: true }, { release: 0.3, dashAt: null, stand: true }, { release: 0.18, dashAt: null, stand: true }, { release: 0.1, dashAt: null, stand: true },
];

/**
 * Replay one hop with the hero's physics at 60 Hz: run up from rest on the source, jump at the edge at time t0, steer
 * straight at the target, optionally tap-dash at `dashAt` s after take-off. Success = centre lands inside the target
 * (0.25 m margin) without clipping its side, then stops on it.
 */
export function simHop(src: GtPlat | R, dst: GtPlat | R, t0: number, period: number, speedMult: number, o: HopOpt, hero: HopHero = 'swordsman'): boolean {
  const DASH = HOP_DASH[hero];
  const DT = 1 / 60;
  const g = PLAYER_CONFIG.gravity;
  const vmax = PLAYER_CONFIG.moveSpeed * speedMult;
  const S = rectAt(src, t0, period);
  const air = o.dashAt === null ? 0.75 : hero === 'swordsman' ? 0.95 : 0.75 + DASH.dist / DASH.speed;
  const D0 = rectAt(dst, t0 + air, period);
  const scx = (S.minX + S.maxX) / 2;
  const scz = (S.minZ + S.maxZ) / 2;
  let dx = (D0.minX + D0.maxX) / 2 - scx;
  let dz = (D0.minZ + D0.maxZ) / 2 - scz;
  const L = Math.hypot(dx, dz) || 1;
  dx /= L;
  dz /= L;
  // Take-off: where the ray from the source centre leaves the source (0.15 m inside the edge).
  const tx = dx !== 0 ? ((dx > 0 ? S.maxX : S.minX) - scx) / dx : Infinity;
  const tz = dz !== 0 ? ((dz > 0 ? S.maxZ : S.minZ) - scz) / dz : Infinity;
  const tEdge = Math.min(Math.abs(tx), Math.abs(tz)) - 0.15;
  const runup = Math.max(0.3, Math.min(1.0, tEdge * 2 - 0.3));
  // Run-up from rest (same blend as Player3D: lerp toward target at min(1, dt*16) per frame).
  let v = 0;
  let run = 0;
  const blend = Math.min(1, DT * 16);
  while (!o.stand && run < runup) {
    v += (vmax - v) * blend;
    run += v * DT;
  }
  let x = scx + dx * tEdge;
  let z = scz + dz * tEdge;
  let y = S.top;
  let vx = dx * v;
  let vz = dz * v;
  let vy = PLAYER_CONFIG.jumpVelocity;
  let t = 0;
  let dashLeft = 0;
  let dashed = false;
  const floor = Math.min(S.top, rectAt(dst, t0, period).top) - 4;
  const rad = PLAYER_CONFIG.radius;
  while (t < 3) {
    const D = rectAt(dst, t0 + t, period);
    if (o.dashAt !== null && !dashed && t >= o.dashAt) {
      dashed = true;
      dashLeft = DASH.dist;
    }
    if (dashLeft > 0) {
      const step = Math.min(DASH.speed * DT, dashLeft);
      vx = (dx * step) / DT;
      vz = (dz * step) / DT;
      vy = 0;
      dashLeft -= step;
      if (dashLeft <= 1e-4) {
        dashLeft = 0;
        x += vx * DT;
        z += vz * DT;
        vx = dx * 5;
        vz = dz * 5;
        t += DT;
        continue;
      }
    } else {
      const held = o.release === null || t < o.release ? 1 : 0;
      vx += (dx * vmax * held - vx) * blend;
      vz += (dz * vmax * held - vz) * blend;
      vy -= g * DT;
    }
    const py = y;
    x += vx * DT;
    y += vy * DT;
    z += vz * DT;
    t += DT;
    // Side clip: below the target top and touching its rect = blocked.
    if (py < D.top - 0.05) {
      const cx = Math.max(D.minX, Math.min(x, D.maxX));
      const cz = Math.max(D.minZ, Math.min(z, D.maxZ));
      if (Math.hypot(x - cx, z - cz) < rad) return false;
    }
    const inside = x >= D.minX && x <= D.maxX && z >= D.minZ && z <= D.maxZ;
    if (inside && py >= D.top - 0.05 && y <= D.top) {
      const m = 0.25;
      if (!(x >= D.minX + m && x <= D.maxX - m && z >= D.minZ + m && z <= D.maxZ - m)) return false;
      // Stop on it (stick released, carried by the platform: check in its frame).
      let lx = x - (D.minX + D.maxX) / 2;
      let lz = z - (D.minZ + D.maxZ) / 2;
      for (let k = 0; k < 40; k++) {
        vx -= vx * blend;
        vz -= vz * blend;
        lx += vx * DT;
        lz += vz * DT;
      }
      const w = (D.maxX - D.minX) / 2 - 0.05;
      const d = (D.maxZ - D.minZ) / 2 - 0.05;
      return Math.abs(lx) <= w && Math.abs(lz) <= d;
    }
    if (y < floor) return false;
  }
  return false;
}

export interface HopReport { to: number; kind: GtKind; ok: boolean; window: number; jumpOnly: boolean; dash: boolean }
/** Longest contiguous take-off window (s) for one hop; static pairs give Infinity when any option works. */
export function hopWindow(src: GtPlat | R, dst: GtPlat | R, period: number, speedMult: number, hero: HopHero = 'swordsman'): { window: number; jumpOnly: boolean; dash: boolean } {
  const mov = ('kind' in src && moving(src)) || ('kind' in dst && moving(dst));
  const ts: number[] = [];
  if (mov) for (let t = 0; t < period - 1e-6; t += 0.05) ts.push(t);
  else ts.push(0);
  let jumpOnly = false;
  let dash = false;
  const okAt = ts.map((t0) => {
    for (const o of OPTS) {
      if (simHop(src, dst, t0, period, speedMult, o, hero)) {
        if (o.dashAt === null) jumpOnly = true;
        else dash = true;
        return true;
      }
    }
    return false;
  });
  if (!mov) return { window: okAt[0] ? Infinity : 0, jumpOnly, dash };
  if (okAt.every(Boolean)) return { window: period, jumpOnly, dash };
  let best = 0;
  let run = 0;
  for (let k = 0; k < okAt.length * 2; k++) {
    if (okAt[k % okAt.length]) best = Math.max(best, ++run);
    else run = 0;
  }
  return { window: Math.min(best, okAt.length) * 0.05, jumpOnly, dash };
}

export const MIN_WINDOW = 0.3;
export interface GauntletReport { ok: boolean; hops: HopReport[] }
export function gauntletReach(def: GauntletDef, speedMult = 1, hero: HopHero = 'swordsman'): GauntletReport {
  const hops: HopReport[] = [];
  let prev: GtPlat | R = def.launch;
  def.plats.forEach((p, k) => {
    const w = hopWindow(prev, p, def.period, speedMult, hero);
    // Leaving a crumbler you cannot wait: the next hop must work at once (static target).
    const okW = w.window >= MIN_WINDOW;
    hops.push({ to: k, kind: p.kind, ok: okW, window: Number.isFinite(w.window) ? Number(w.window.toFixed(2)) : -1, jumpOnly: w.jumpOnly, dash: w.dash && !w.jumpOnly });
    prev = p;
  });
  return { ok: hops.every((h) => h.ok), hops };
}

/** v0.3.9: a gauntlet is kept only if EVERY hero clears it at base and top (x1.8) move speed (swordsman tap dash, Jack's roll). */
export function clearableByAll(def: GauntletDef): boolean {
  return GT_HEROES.every((h) => gauntletReach(def, 1, h).ok && gauntletReach(def, 1.8, h).ok);
}

function mulberry(a: number): () => number {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface GauntletSpec {
  island: number;
  seed: number;
  side: number;
  /** Take-off x on the island edge, island top, edge z, allowed x span. */
  bx: number;
  top: number;
  edge: number;
  xMin: number;
  xMax: number;
  large: boolean;
}

/** Difficulty tier: grows every 3 islands from island 2, +1 for a large chest (0..6). */
export function gauntletTier(island: number, large: boolean): number {
  return Math.min(5, Math.max(0, Math.floor((island - 2) / 3))) + (large ? 1 : 0);
}

export function generateGauntlet(sp: GauntletSpec): GauntletDef {
  const tier = gauntletTier(sp.island, sp.large);
  const s = sp.side;
  const launch = { minX: sp.bx - 3, maxX: sp.bx + 3, minZ: s > 0 ? sp.edge - 3 : sp.edge, maxZ: s > 0 ? sp.edge : sp.edge + 3, top: sp.top };
  const start = { x: sp.bx, y: sp.top, z: sp.edge - s * 0.9 };
  for (let attempt = 1; attempt <= 8; attempt++) {
    const r = mulberry((Math.imul(sp.seed | 0, 0x2c1b3c6d) ^ Math.imul(sp.island + 11, 0x297a2d39) ^ Math.imul(attempt, 0x1b873593)) >>> 0);
    const t = attempt <= 5 ? tier : Math.max(0, tier - (attempt - 5)); // later attempts ease off
    const def = layout(sp, r, t, launch, start, attempt);
    if (def && clearableByAll(def)) return def;
    if (def) rej('reach:' + gauntletReach(def).hops.filter((h) => !h.ok).map((h) => h.kind + (def.plats[h.to].dashGap ? 'D' : '')).join('+'));
  }
  // Guaranteed fallback: four flat stepping stones with 2 m gaps.
  for (let k = 0; ; k++) {
    const def = layout(sp, mulberry((sp.seed ^ Math.imul(sp.island, 977)) + k), -1, launch, start, 9 + k);
    if (def && (k > 50 || clearableByAll(def))) {
      def.fallback = true;
      return def;
    }
  }
}

function layout(sp: GauntletSpec, r: () => number, tier: number, launch: GauntletDef['launch'], start: GauntletDef['start'], attempt: number): GauntletDef | null {
  const range = (lo: number, hi: number) => lo + (hi - lo) * r();
  const s = sp.side;
  const i = sp.island;
  const easy = tier < 0;
  const T = Math.max(0, tier);
  const nHops = easy ? 4 : Math.min(9, 3 + T + (sp.large ? 1 : 0));
  const gapLo = easy ? 2 : Math.min(3.4, 1.6 + 0.35 * T);
  const gapHi = easy ? 2 : Math.min(4.6, 2.8 + 0.4 * T);
  const size = easy ? 3 : Math.max(2.0, 3.0 - 0.18 * T);
  const period = Number(range(3.2, 4.2).toFixed(2));
  const plats: GtPlat[] = [];
  const checkpoints: number[] = [];
  let dashLeft = easy || i < 7 ? 0 : sp.large && i >= 12 ? 2 : 1;
  let cx = sp.bx;
  let cz = sp.edge;
  let pw = 0;
  let pd = 0;
  let top = sp.top;
  let prevKind: GtKind | 'launch' = 'launch';
  const swept = (p: GtPlat) => {
    const ex = p.kind === 'circle' ? (p.amp ?? 0) : p.kind === 'move' ? Math.abs(p.ax ?? 0) * (p.amp ?? 0) : 0;
    const ez = p.kind === 'circle' ? (p.amp ?? 0) : p.kind === 'move' ? Math.abs(p.az ?? 0) * (p.amp ?? 0) : 0;
    return { minX: p.cx - p.w / 2 - ex, maxX: p.cx + p.w / 2 + ex, minZ: p.cz - p.d / 2 - ez, maxZ: p.cz + p.d / 2 + ez };
  };
  const sweeps: ReturnType<typeof swept>[] = [];
  const zLimit = 24;
  const latDir = sp.bx - sp.xMin > sp.xMax - sp.bx ? -1 : 1;
  for (let k = 0; k <= nHops; k++) {
    const goal = k === nHops;
    const cpHere = !easy && nHops >= 6 && k === Math.floor(nHops / 2);
    let kind: GtKind = 'stone';
    if (goal) kind = 'goal';
    else if (cpHere) kind = 'checkpoint';
    else if (!easy && k > 0) {
      const roll = r();
      if (i >= 8 && prevKind !== 'crumble' && roll < 0.14 + 0.02 * T) kind = 'circle';
      else if (i >= 6 && prevKind !== 'crumble' && roll < 0.32 + 0.03 * T) kind = 'move';
      else if (i >= 4 && roll < 0.5 + 0.04 * T) kind = 'crumble';
    }
    const dashGap = kind === 'stone' && dashLeft > 0 && k >= 1 && prevKind !== 'crumble' && r() < 0.45;
    if (dashGap) dashLeft--;
    const w = kind === 'goal' ? range(6.5, 7.5) : kind === 'checkpoint' ? 3.6 : size + range(-0.2, 0.3);
    const d = kind === 'goal' ? range(5, 6) : kind === 'checkpoint' ? 3.6 : size + range(-0.2, 0.3);
    let dirX = 0;
    let dirZ = s;
    if (k > 0 && !goal) {
      // One lateral direction per gauntlet (never doubles back), toward the roomier side.
      if (r() < 0.55 && (latDir > 0 ? cx + 7 < sp.xMax : cx - 7 > sp.xMin)) [dirX, dirZ] = [latDir, 0];
    }
    if (!goal && Math.abs(cz - sp.edge) > zLimit - 6 && (latDir > 0 ? cx + 7 < sp.xMax : cx - 7 > sp.xMin)) [dirX, dirZ] = [latDir, 0];
    const gap = dashGap ? range(7.4, 8.4) : easy ? 2 : range(gapLo, gapHi);
    let dy = 0;
    if (!easy && !goal) {
      const h = r();
      if (h < 0.4 && !dashGap && top < sp.top + 2 * GT_LEVEL - 1e-6) dy = GT_LEVEL;
      else if (h < 0.6 && top > sp.top - GT_LEVEL + 1e-6) dy = -GT_LEVEL;
    }
    const halfPrev = k === 0 ? 0 : dirX !== 0 ? pw / 2 : pd / 2;
    const half = dirX !== 0 ? w / 2 : d / 2;
    const ncx = dirX !== 0 ? cx + dirX * (halfPrev + gap + half) : cx;
    const ncz = dirZ !== 0 ? cz + dirZ * (halfPrev + gap + half) : cz;
    const p: GtPlat = { kind, block: null as unknown as Block, cx: Number(ncx.toFixed(3)), cz: Number(ncz.toFixed(3)), w, d, top: top + dy };
    if (dashGap) p.dashGap = true;
    if (kind === 'move') {
      p.ax = dirX !== 0 ? 0 : 1;
      p.az = dirX !== 0 ? 1 : 0;
      p.amp = range(1.0, 1.6 + 0.15 * T);
      p.phase = r();
    } else if (kind === 'circle') {
      p.amp = range(1.0, 1.5);
      p.phase = r();
    }
    const sw = swept(p);
    if (sw.minX < sp.xMin || sw.maxX > sp.xMax) return rej('x');
    if (s > 0 ? sw.minZ < sp.edge + 1.2 : sw.maxZ > sp.edge - 1.2) return rej('island');
    for (const q of sweeps.slice(0, -1)) if (sw.minX < q.maxX + 1.0 && sw.maxX > q.minX - 1.0 && sw.minZ < q.maxZ + 1.0 && sw.maxZ > q.minZ - 1.0) return rej('overlap');
    sweeps.push(sw);
    plats.push(p);
    if (kind === 'checkpoint') checkpoints.push(plats.length - 1);
    cx = p.cx;
    cz = p.cz;
    pw = w;
    pd = d;
    top = p.top;
    prevKind = kind;
  }
  const b = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const q of sweeps) {
    b.minX = Math.min(b.minX, q.minX);
    b.maxX = Math.max(b.maxX, q.maxX);
    b.minZ = Math.min(b.minZ, q.minZ);
    b.maxZ = Math.max(b.maxZ, q.maxZ);
  }
  plats.forEach((p, k) => {
    p.block = { name: p.kind === 'goal' ? `isl${i}_branch` : `isl${i}_gt${k}_${p.kind}`, minX: p.cx - p.w / 2, maxX: p.cx + p.w / 2, minZ: p.cz - p.d / 2, maxZ: p.cz + p.d / 2, top: p.top };
  });
  return { island: i, side: s, tier: easy ? 0 : T, large: sp.large, period, start, launch, plats, bounds: b, checkpoints, attempts: attempt, fallback: false };
}
