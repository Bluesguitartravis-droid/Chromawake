// ISLANDS mode: a seeded chain of floating block islands leading away (+x) from home.
// Generation is deterministic per (seed, index): a cheap "skeleton" (size, height, z, gap) is chained first,
// then each island's detail (floors, terraces/stairs, inner gap, combat zone, side branch, pickups, decoration
// spots) is built from its own skeleton and its neighbours'. Only a small window is ever turned into geometry.
import { DASH_CONFIG } from '../constants';
import type { EnemyKind } from '../types';
import type { Block } from './World';

export const LEVEL = 1.2; // one step; a dash climbs exactly one (DASH_STEP_UP 1.25)
export const BOSS_EVERY = 10;
/** Falling below this is a pit fall (islands live between -3.6 and +3.6). */
export const ISLANDS_PIT_Y = -10;
/** Side faces of a floating island go this far below its top. */
export const ISLAND_DEPTH = 4.5;

/** How far behind the edge the traversal check (and the design budget) assumes you start, and how far past the far edge you must land. */
export const LINK_RUNUP = 0.6;
export const LINK_LANDING = 0.6;
/** Design rule: no main-path gap may need more than this dash charge at base stats. */
export const MAX_BASE_CHARGE = 0.85;
/** Side branches are deliberately harder: full-ish charge from right at the edge. */
export const BRANCH_RUNUP = 0.3;

export type IslandKind = 'home' | 'normal' | 'boss';

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface IslandLink {
  /** x of the take-off edge and of the landing edge (main chain runs +x). */
  fromX: number;
  toX: number;
  /** z lane that is solid ground on both sides. */
  laneZ: number;
  fromTop: number;
  toTop: number;
  gap: number;
  /** Dash charge fraction needed at base stats to cross from LINK_RUNUP behind the edge. */
  baseCharge: number;
}

export interface BranchDef {
  /** Take-off point on the island edge (BRANCH_RUNUP inside) and the dash direction (+/-z). */
  takeoff: { x: number; y: number; z: number };
  dir: { x: number; z: number };
  gap: number;
  baseCharge: number;
  block: Block;
}

export type PickupKind = 'chest' | 'crate' | 'mote';
export interface PickupDef {
  id: string;
  kind: PickupKind;
  x: number;
  y: number;
  z: number;
  /** XP before difficulty scaling. */
  baseXp: number;
  /** Chests only: where the secret is ('branch' = side island, 'high' = on top of a stair tower). */
  where?: 'branch' | 'high';
}

export interface DecorSpot {
  x: number;
  y: number;
  z: number;
  s: number; // scale
  r: number; // yaw
}

export interface IslandDecorSpec {
  palette: number;
  grass: DecorSpot[];
  bushes: DecorSpot[];
  trees: DecorSpot[];
  rocks: DecorSpot[];
  floaters: DecorSpot[];
  flock: { x: number; y: number; z: number; n: number } | null;
}

export interface IslandDef {
  index: number;
  shape: IslandKind;
  /** Entry floor slab (the one at the island's near edge). */
  main: Block;
  /** All walkable floor slabs at `top` (two when the island has an inner gap). */
  floors: Block[];
  blocks: Block[];
  top: number;
  /** Bounding rectangle of the floors. */
  footprint: Rect;
  center: { x: number; z: number };
  linkIn: IslandLink | null;
  /** Gaps inside the island along the main route (crossed like links). */
  innerLinks: IslandLink[];
  /** Flat corridor the main route uses (no terraces), and the rectangle enemies are confined to. */
  corridor: { minZ: number; maxZ: number };
  combat: Rect;
  spawnSpots: { x: number; z: number }[];
  branch: BranchDef | null;
  pickups: PickupDef[];
  /** Beacon spot for "the main chain continues here". */
  beacon: { x: number; y: number; z: number };
  decor: IslandDecorSpec;
}

export interface Difficulty {
  level: number;
  hpScale: number;
  damage: number;
  count: number;
  xpScale: number;
  kinds: EnemyKind[];
}

/** Difficulty is the island index itself: islands past a home at index 10 (tier 1) start at 11 = tier + 1. */
export function difficultyFor(index: number): Difficulty {
  const d = Math.max(1, index);
  const kinds: EnemyKind[] = ['ash_porter'];
  if (d >= 3) kinds.push('gull_drone');
  if (d >= 5) kinds.push('rope_wight');
  if (d >= 7) kinds.push('dock_capstan');
  return {
    level: d,
    hpScale: 1 + 0.12 * (d - 1),
    damage: 1 + Math.floor(d / 12),
    count: Math.min(6, 2 + Math.floor(d / 3)),
    xpScale: 1 + 0.2 * (d - 1),
    kinds,
  };
}

export const BASE_XP: Record<EnemyKind, number> = { ash_porter: 5, gull_drone: 6, rope_wight: 8, dock_capstan: 12 };
export const BOSS_XP = 120;
export const PICKUP_XP = { branchChest: 25, highChest: 12, crate: 2, mote: 1 };

export function chargeNeeded(gap: number, runup = LINK_RUNUP): number {
  const need = gap + runup + LINK_LANDING;
  return Math.max(0, (need - DASH_CONFIG.baseDistance) / (DASH_CONFIG.chargedDistance - DASH_CONFIG.baseDistance));
}

/** Number of palettes IslandDecor knows (index 0 = home classic). */
export const PALETTE_COUNT = 6;

function mulberry32(a: number): () => number {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rngFor(seed: number, index: number, stream = 0): () => number {
  return mulberry32((Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(index + 1, 0x85ebca6b) ^ Math.imul(stream + 7, 0xc2b2ae35)) >>> 0);
}

interface Skeleton {
  i: number;
  shape: IslandKind;
  w: number;
  d: number;
  top: number;
  minX: number;
  cz: number;
  gapIn: number;
}

const inRect = (r: Rect, x: number, z: number): boolean => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;

export class IslandChain {
  private skels: Skeleton[] = [];
  private islands = new Map<number, IslandDef>();

  constructor(public readonly seed: number) {}

  public get(i: number): IslandDef {
    let d = this.islands.get(i);
    if (!d) {
      d = this.build(i);
      this.islands.set(i, d);
    }
    return d;
  }

  /** Index of the island whose x-span (extended halfway into the gaps) contains x. */
  public indexAtX(x: number): number {
    const s0 = this.skel(0);
    if (x <= s0.minX + s0.w) return 0;
    let i = 1;
    for (;;) {
      const s = this.skel(i);
      const n = this.skel(i + 1);
      const split = (s.minX + s.w + n.minX) / 2;
      if (x < split) return i;
      i++;
      if (i > 5000) return i;
    }
  }

  public blocksInRange(a: number, b: number): Block[] {
    const out: Block[] = [];
    for (let i = Math.max(0, a); i <= b; i++) out.push(...this.get(i).blocks);
    return out;
  }

  private skel(i: number): Skeleton {
    while (this.skels.length <= i) this.skels.push(this.makeSkel(this.skels.length));
    return this.skels[i];
  }

  private makeSkel(i: number): Skeleton {
    const r = rngFor(this.seed, i);
    const range = (lo: number, hi: number) => lo + (hi - lo) * r();
    const shape: IslandKind = i === 0 ? 'home' : i % BOSS_EVERY === 0 ? 'boss' : 'normal';
    // ~2.5x the v0.2.5 footprint (was 11-16 x 10-14).
    const w = shape === 'home' ? 26 : shape === 'boss' ? 30 : Math.round(range(22, 30));
    const d = shape === 'home' ? 20 : shape === 'boss' ? 24 : Math.round(range(17, 23));
    if (i === 0) return { i, shape, w, d, top: 0, minX: -w / 2, cz: 0, gapIn: 0 };
    const prev = this.skel(i - 1);
    const roll = r();
    const delta = shape === 'boss' ? 0 : roll < 0.3 ? LEVEL : roll < 0.6 ? -LEVEL : 0;
    const top = Math.max(-3 * LEVEL, Math.min(3 * LEVEL, prev.top + delta));
    const rise = top > prev.top + 1e-6;
    const gapIn = Number((rise ? range(2.5, 5.5) : range(2.5, 7.0)).toFixed(2));
    const minX = prev.minX + prev.w + gapIn;
    // Keep >= 6 units of z overlap with the previous island so a straight +x crossing exists.
    let cz = prev.cz + range(-6, 6);
    cz = Math.max(prev.cz - prev.d / 2 + 6 - d / 2, Math.min(prev.cz + prev.d / 2 - 6 + d / 2, cz));
    return { i, shape, w, d, top, minX, cz: Number(cz.toFixed(2)), gapIn };
  }

  private static lane(a: Skeleton, b: Skeleton): number {
    const lo = Math.max(a.cz - a.d / 2, b.cz - b.d / 2);
    const hi = Math.min(a.cz + a.d / 2, b.cz + b.d / 2);
    return Number(((lo + hi) / 2).toFixed(2));
  }

  private build(i: number): IslandDef {
    const S = this.skel(i);
    const N = this.skel(i + 1);
    const P = i > 0 ? this.skel(i - 1) : null;
    const r = rngFor(this.seed, i, 1);
    const range = (lo: number, hi: number) => lo + (hi - lo) * r();
    const x0 = S.minX;
    const x1 = S.minX + S.w;
    const z0 = S.cz - S.d / 2;
    const z1 = S.cz + S.d / 2;
    const top = S.top;
    const laneIn = P ? IslandChain.lane(P, S) : S.cz;
    const laneOut = IslandChain.lane(S, N);
    const lanes = [laneIn, laneOut];
    if (S.shape !== 'normal') lanes.push(S.cz);
    let cMin = Math.max(z0 + 1, Math.min(...lanes) - 3.2);
    let cMax = Math.min(z1 - 1, Math.max(...lanes) + 3.2);
    if (S.shape === 'boss') {
      cMin = z0 + 2;
      cMax = z1 - 2;
    }

    // Floors (optionally split by a small inner gap on the main route).
    const floors: Block[] = [];
    const innerLinks: IslandLink[] = [];
    if (S.shape === 'normal' && S.w >= 24 && r() < 0.5) {
      const gx = Number((x0 + S.w * range(0.56, 0.66)).toFixed(2));
      const g = Number(range(2.0, 3.2).toFixed(2));
      floors.push({ name: `isl${i}_floorA`, minX: x0, maxX: gx, minZ: z0, maxZ: z1, top });
      floors.push({ name: `isl${i}_floorB`, minX: gx + g, maxX: x1, minZ: z0, maxZ: z1, top });
      innerLinks.push({ fromX: gx, toX: gx + g, laneZ: laneOut, fromTop: top, toTop: top, gap: g, baseCharge: chargeNeeded(g) });
    } else {
      floors.push({ name: `isl${i}_floor`, minX: x0, maxX: x1, minZ: z0, maxZ: z1, top });
    }
    const main = floors[0];
    const blocks: Block[] = [...floors];
    const pickups: PickupDef[] = [];

    // Terraces / stair towers in the side strips (outside the corridor, 1.5 u flat band kept at the edge).
    const EDGE = 1.5;
    const towers: Block[] = [];
    const terraces: Block[] = [];
    const strips: [number, number][] = [
      [cMax + 0.4, z1 - EDGE],
      [z0 + EDGE, cMin - 0.4],
    ];
    for (const [za, zb] of strips) {
      if (S.shape === 'boss') break;
      if (zb - za < 2.6) continue;
      let used = 0;
      for (const f of floors) {
        const fw = f.maxX - f.minX;
        if (fw < 8 || r() < 0.25 || used >= 2) continue;
        used++;
        const tw = range(5, Math.min(11, fw - 2));
        const tx = f.minX + range(1, fw - 1 - tw);
        const depth = Math.min(zb - za, range(2.6, 6));
        const tz = za + range(0, zb - za - depth);
        const t: Block = { name: `isl${i}_terrace${terraces.length}`, minX: tx, maxX: tx + tw, minZ: tz, maxZ: tz + depth, top: top + LEVEL };
        terraces.push(t);
        blocks.push(t);
        if (r() < 0.6 && tw >= 5.5 && depth >= 2.6) {
          // Stair: a second 1.2 step on one end of the terrace.
          const ow = Math.max(2.4, tw * range(0.35, 0.5));
          const left = r() < 0.5;
          const ox = left ? tx + 0.0 : tx + tw - ow;
          const od = Math.max(2.2, depth * range(0.55, 0.85));
          const oz = za === cMax + 0.4 ? tz + depth - od : tz;
          const tower: Block = { name: `isl${i}_tower${towers.length}`, minX: ox, maxX: ox + ow, minZ: oz, maxZ: oz + od, top: top + 2 * LEVEL };
          towers.push(tower);
          blocks.push(tower);
        }
      }
    }

    // Combat zone: flat corridor between the entry run-in and the far end of the entry floor.
    const cEndX = floors.length > 1 ? floors[0].maxX - 1.5 : x1 - 4;
    const combat: Rect = { minX: x0 + 5, maxX: Math.max(x0 + 11, cEndX), minZ: cMin + 0.3, maxZ: cMax - 0.3 };
    const spawnSpots: { x: number; z: number }[] = [];
    for (let k = 0; k < 10; k++) {
      spawnSpots.push({ x: range(combat.minX + 1, combat.maxX - 1), z: range(combat.minZ + 0.8, combat.maxZ - 0.8) });
    }

    // Side branch: a small island off one side, reachable only by a near-full charge from the edge (or jump + dash).
    let branch: BranchDef | null = null;
    if (S.shape === 'normal' && i >= 2 && r() < 0.45) {
      const s = r() < 0.5 ? 1 : -1;
      const f = floors[Math.floor(r() * floors.length)];
      const fw = f.maxX - f.minX;
      if (fw >= 9) {
        const bx = Number((f.minX + range(4.5, fw - 4.5)).toFixed(2));
        const gap = Number(range(8.0, 8.4).toFixed(2));
        const bw = range(7, 9);
        const bd = range(6, 8);
        const edge = s > 0 ? z1 : z0;
        const bz0 = s > 0 ? edge + gap : edge - gap - bd;
        const block: Block = { name: `isl${i}_branch`, minX: bx - bw / 2, maxX: bx + bw / 2, minZ: bz0, maxZ: bz0 + bd, top };
        blocks.push(block);
        branch = {
          takeoff: { x: bx, y: top, z: edge - s * BRANCH_RUNUP },
          dir: { x: 0, z: s },
          gap,
          baseCharge: chargeNeeded(gap, BRANCH_RUNUP),
          block,
        };
        pickups.push({ id: `${i}:chest:branch`, kind: 'chest', where: 'branch', x: bx, y: top, z: bz0 + bd / 2, baseXp: PICKUP_XP.branchChest });
        for (let k = 1; k <= 3; k++) {
          pickups.push({ id: `${i}:mote:b${k}`, kind: 'mote', x: bx, y: top + 0.9, z: edge + s * gap * (k / 4), baseXp: PICKUP_XP.mote });
        }
      }
    }
    // High cache on a stair tower (hidden behind/above terrain).
    if (towers.length > 0 && r() < 0.6) {
      const t = towers[Math.floor(r() * towers.length)];
      pickups.push({ id: `${i}:chest:high`, kind: 'chest', where: 'high', x: (t.minX + t.maxX) / 2, y: t.top, z: (t.minZ + t.maxZ) / 2, baseXp: PICKUP_XP.highChest });
    }
    // Motes over the inner gap and on terrace tops (tricky routes).
    for (const L of innerLinks) {
      const mx = (L.fromX + L.toX) / 2;
      pickups.push({ id: `${i}:mote:g1`, kind: 'mote', x: mx, y: top + 0.9, z: L.laneZ - 1.4, baseXp: PICKUP_XP.mote });
      pickups.push({ id: `${i}:mote:g2`, kind: 'mote', x: mx, y: top + 0.9, z: L.laneZ + 1.4, baseXp: PICKUP_XP.mote });
    }
    terraces.forEach((t, k) => {
      if (k > 1) return;
      pickups.push({ id: `${i}:mote:t${k}`, kind: 'mote', x: (t.minX + t.maxX) / 2 + 0.7, y: t.top + 0.9, z: (t.minZ + t.maxZ) / 2, baseXp: PICKUP_XP.mote });
    });
    // Breakable crates near the edges of the corridor.
    if (S.shape !== 'home') {
      const nCrates = 2 + Math.floor(r() * 3);
      for (let k = 0; k < nCrates; k++) {
        const f = floors[k % floors.length];
        const cx = range(f.minX + 2, f.maxX - 2);
        const cz = r() < 0.5 ? cMin + 0.8 : cMax - 0.8;
        pickups.push({ id: `${i}:crate:${k}`, kind: 'crate', x: cx, y: top, z: cz, baseXp: PICKUP_XP.crate });
      }
    }

    const footprint: Rect = { minX: x0, maxX: x1, minZ: z0, maxZ: z1 };
    const center = { x: (x0 + x1) / 2, z: S.cz };
    const beacon = { x: x0 + 2.2, y: top, z: laneIn };
    const decor = this.buildDecor(i, S, blocks, { minZ: cMin, maxZ: cMax }, center, branch, pickups);
    return {
      index: i,
      shape: S.shape,
      main,
      floors,
      blocks,
      top,
      footprint,
      center,
      linkIn: P
        ? { fromX: P.minX + P.w, toX: x0, laneZ: laneIn, fromTop: P.top, toTop: top, gap: S.gapIn, baseCharge: chargeNeeded(S.gapIn) }
        : null,
      innerLinks,
      corridor: { minZ: cMin, maxZ: cMax },
      combat,
      spawnSpots,
      branch,
      pickups,
      beacon,
      decor,
    };
  }

  /** Decoration spots use their own RNG stream, so density / art changes never move gameplay objects. */
  private buildDecor(
    i: number,
    S: Skeleton,
    blocks: Block[],
    corridor: { minZ: number; maxZ: number },
    center: { x: number; z: number },
    branch: BranchDef | null,
    pickups: PickupDef[]
  ): IslandDecorSpec {
    const r = rngFor(this.seed, i, 2);
    const range = (lo: number, hi: number) => lo + (hi - lo) * r();
    const topAt = (x: number, z: number): number | null => {
      let best: number | null = null;
      for (const b of blocks) if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && (best === null || b.top > best)) best = b.top;
      return best;
    };
    const area = S.w * S.d;
    const pick = (n: number, opts: { avoidCorridor: boolean; margin: number; s: [number, number]; clear: number }): DecorSpot[] => {
      const out: DecorSpot[] = [];
      for (let k = 0, tries = 0; k < n && tries < n * 6; tries++) {
        const b = blocks[Math.floor(r() * blocks.length)];
        const m = opts.margin;
        if (b.maxX - b.minX < 2 * m + 0.2 || b.maxZ - b.minZ < 2 * m + 0.2) continue;
        const x = range(b.minX + m, b.maxX - m);
        const z = range(b.minZ + m, b.maxZ - m);
        const y = topAt(x, z);
        if (y === null || y !== b.top) continue; // covered by a higher block
        if (opts.avoidCorridor && b.top === S.top && !(branch && b === branch.block) && z > corridor.minZ && z < corridor.maxZ) continue;
        if (S.shape === 'home' && Math.hypot(x - center.x, z - center.z) < 3.2) continue; // keep the shrine clear
        if (opts.clear > 0 && pickups.some((q) => q.kind !== 'mote' && Math.hypot(q.x - x, q.z - z) < opts.clear)) continue; // keep chests / crates readable
        out.push({ x, y, z, s: range(opts.s[0], opts.s[1]), r: range(0, Math.PI * 2) });
        k++;
      }
      return out;
    };
    const palette = S.shape === 'home' ? 0 : S.shape === 'boss' ? PALETTE_COUNT - 1 : 1 + Math.floor(r() * (PALETTE_COUNT - 2));
    const floaters: DecorSpot[] = [];
    for (let k = 0; k < 5; k++) {
      floaters.push({ x: range(S.minX + 2, S.minX + S.w - 2), y: S.top - ISLAND_DEPTH - range(1.5, 5), z: S.cz + range(-S.d / 2 + 2, S.d / 2 - 2), s: range(0.6, 1.6), r: range(0, Math.PI * 2) });
    }
    return {
      palette,
      grass: pick(Math.round(area / 2.4), { avoidCorridor: true, margin: 0.3, s: [1.0, 1.8], clear: 0.7 }),
      bushes: pick(Math.round(area / 45), { avoidCorridor: true, margin: 0.7, s: [0.7, 1.2], clear: 1.8 }),
      trees: pick(Math.round(area / 75), { avoidCorridor: true, margin: 1.0, s: [0.8, 1.3], clear: 2.6 }),
      rocks: pick(Math.round(area / 70), { avoidCorridor: true, margin: 0.6, s: [0.5, 1.1], clear: 1.4 }),
      floaters,
      flock: S.shape !== 'boss' && r() < 0.7 ? { x: center.x + range(-4, 4), y: S.top + range(5, 7.5), z: center.z + range(-3, 3), n: 4 + Math.floor(r() * 3) } : null,
    };
  }
}

/** Grid reachability check of one island's main route (entry lane -> exit lane) under base movement rules. */
export function routeReachable(isl: IslandDef, exitX: number, exitZ: number): boolean {
  const STEP = 0.5;
  const fp = isl.footprint;
  const nx = Math.ceil((fp.maxX - fp.minX) / STEP) + 1;
  const nz = Math.ceil((fp.maxZ - fp.minZ) / STEP) + 1;
  const h = (ix: number, iz: number): number | null => {
    const x = fp.minX + ix * STEP;
    const z = fp.minZ + iz * STEP;
    let best: number | null = null;
    for (const b of isl.blocks) if (inRect(b, x, z) && (best === null || b.top > best)) best = b.top;
    return best;
  };
  const H: (number | null)[] = [];
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) H.push(h(ix, iz));
  const at = (ix: number, iz: number) => (ix < 0 || iz < 0 || ix >= nx || iz >= nz ? null : H[iz * nx + ix]);
  const startX = Math.round((isl.main.minX + 0.6 - fp.minX) / STEP);
  const startZ = Math.round(((isl.linkIn ? isl.linkIn.laneZ : isl.center.z) - fp.minZ) / STEP);
  const goalX = Math.round((exitX - fp.minX) / STEP);
  const goalZ = Math.round((exitZ - fp.minZ) / STEP);
  const seen = new Uint8Array(nx * nz);
  const q: [number, number][] = [[startX, startZ]];
  seen[startZ * nx + startX] = 1;
  const maxGapCells = Math.floor(7.0 / STEP); // longest base-stat crossing used by the main chain
  while (q.length) {
    const [cx, cz] = q.shift()!;
    if (Math.abs(cx - goalX) <= 1 && Math.abs(cz - goalZ) <= 1) return true;
    const ch = at(cx, cz)!;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      for (let k = 1; k <= maxGapCells; k++) {
        const tx = cx + dx * k;
        const tz = cz + dz * k;
        const th = at(tx, tz);
        if (th === null) {
          if (tx < 0 || tz < 0 || tx >= nx || tz >= nz) break;
          continue; // over a gap: keep scanning (dash)
        }
        if (th <= ch + LEVEL + 1e-6 && !seen[tz * nx + tx]) {
          seen[tz * nx + tx] = 1;
          q.push([tx, tz]);
        }
        break;
      }
    }
  }
  return false;
}
