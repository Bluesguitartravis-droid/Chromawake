// ISLANDS mode: a seeded chain of floating block islands leading away (+x) from home.
// Generation is deterministic per (seed, index): a cheap "skeleton" (size, height, z, gap) is chained first,
// then each island's detail (floors, terraces/stairs, inner gap, combat zone, side branch, pickups, decoration
// spots) is built from its own skeleton and its neighbours'. Only a small window is ever turned into geometry.
import { DASH_CONFIG } from '../constants';
import { islandThreat } from './Threat';
import type { EnemyKind } from '../types';
import type { Block } from './World';
import { generateGauntlet, type GauntletDef } from './Gauntlet';
import { globalForce, pickIsland, type Biome, type IslandLayout } from './Biomes';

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
  /** v0.3.5: the platforming gauntlet from the take-off out to `block` (its goal platform). */
  gauntlet: GauntletDef;
}

export type PickupKind = 'chest' | 'crate' | 'mote' | 'loot';
/** Loot chests: 'small' / 'large' cost carried XP to open (baseXp = base cost before difficulty scaling); 'free' is a small free sketch box. */
export type LootChestKind = 'small' | 'large' | 'free';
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
  /** Loot chests only. */
  loot?: LootChestKind;
  /** Loot chests: rarity pre-rolled when the chest enters the play window (the model shows it; opening draws from that pool). */
  rarity?: 'common' | 'uncommon' | 'legendary';
}

export type ElevationKind = 'plateau' | 'pillars' | 'bowl' | 'cliff';
export interface ElevationFeature {
  kind: ElevationKind;
  blocks: Block[];
  /** Best spot for a chest on this feature (top tier / ledge / bowl floor). */
  spot: { x: number; y: number; z: number };
  /** Highest walkable top of the feature relative to the island top, in LEVELs (bowl = -1). */
  levels: number;
}

/** Base cost (before difficulty scaling) of loot chests, in carried XP. */
/** Generator diagnostics: why candidate elevation features were rejected (cumulative). */
export const ELEV_REJECTS: Record<string, number> = {};

export const LOOT_CHEST_COST = { small: 10, large: 22, free: 0 } as const;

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
  /** Where you land (entry) and the take-off point toward the next island. */
  entry: { x: number; z: number };
  exit: { x: number; z: number };
  /** v0.3.0 elevation features (plateaus, pillar step chains, sunken bowls). */
  features: ElevationFeature[];
  /** v0.4.3 shape + material/hazard biome. */
  layout: IslandLayout;
  biome: Biome;
  hazard: IslandHazard;
}

export interface IslandHazard {
  /** ACID: rectangles of acid floor at `top` (raised blocks above them are safe). */
  acid: Rect[];
  /** TREADMILL: the moving belt (push along z at `speed` m/s, dirZ = +-1). */
  belt: { rect: Rect; dirZ: number; speed: number } | null;
  /** Raised safe stones (ACID) / floating pads (SKY_PLATFORMS): drawn with bright rims. */
  safe: Block[];
}
const NO_HAZARD = (): IslandHazard => ({ acid: [], belt: null, safe: [] });

export interface Difficulty {
  level: number;
  hpScale: number;
  damage: number;
  count: number;
  xpScale: number;
  kinds: EnemyKind[];
  /** v0.3.0: movement speed and attack-recovery multipliers (1 on islands 1-4). */
  speed: number;
  attackRate: number;
}

/** Difficulty is the island index itself: islands past a home at index 10 (tier 1) start at 11 = tier + 1. */
export function difficultyFor(index: number): Difficulty {
  const d = Math.max(1, index);
  const kinds: EnemyKind[] = ['ash_porter'];
  if (d >= 3) kinds.push('gull_drone');
  if (d >= 5) kinds.push('rope_wight');
  if (d >= 7) kinds.push('dock_capstan');
  // v0.3.0: islands 1-4 keep the friendly v0.2.x numbers; HP gets a gentle quadratic, damage +1 every 8 islands,
  // up to 8 enemies, and speed / attack rate creep up from island 5 (see systems/Threat.ts).
  const t = islandThreat(d);
  return {
    level: d,
    hpScale: t.hpScale,
    damage: t.damage,
    count: t.count,
    xpScale: 1 + 0.2 * (d - 1),
    kinds,
    speed: t.speed,
    attackRate: t.attackRate,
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

  /** v0.4.3 per-island test overrides (layout / biome). */
  public readonly overrides = new Map<number, { layout?: IslandLayout; biome?: Biome }>();
  constructor(public readonly seed: number) {}

  /** Drop a built island so the next get() rebuilds it (after changing overrides). Skeletons never change. */
  public rebuild(i: number): void {
    this.islands.delete(i);
  }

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
    // v0.4.3: shape + biome (own stream 6). Shaped / hazard islands get their own builder; classic stone / ice keep the old path.
    const pick = pickIsland(i, S.shape, rngFor(this.seed, i, 6));
    const gf = S.shape === 'normal' && i >= 1 ? globalForce() : {};
    const ov = this.overrides.get(i) ?? {};
    let biome: Biome = ov.biome ?? gf.biome ?? pick.biome;
    let layout: IslandLayout = ov.layout ?? gf.layout ?? (ov.biome || gf.biome ? 'classic' : pick.layout);
    if (S.shape !== 'normal') {
      biome = 'STONE';
      layout = 'classic';
    }
    if (biome === 'SKY_PLATFORMS') layout = 'platforms';
    else if (biome === 'ACID' || biome === 'TREADMILL') layout = 'classic';
    else if (layout === 'platforms') layout = 'classic';
    if (layout !== 'classic' || biome === 'ACID' || biome === 'TREADMILL' || biome === 'SKY_PLATFORMS') {
      const shaped = this.buildShaped(i, S, P, laneIn, laneOut, layout, biome);
      if (shaped) return shaped;
      layout = 'classic';
      if (biome === 'SKY_PLATFORMS') biome = 'STONE';
    }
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
        // (keep the old draws so stream 1 stays aligned for everything after the branch)
        range(8.0, 8.4);
        range(7, 9);
        range(6, 8);
        const edge = s > 0 ? z1 : z0;
        // v0.3.5: a platforming gauntlet (own stream 5) replaces the single long dash; the chest waits on its goal platform.
        const r5 = rngFor(this.seed, i, 5);
        const large = i >= 5 && r5() < 0.3;
        const gt = generateGauntlet({ island: i, seed: this.seed, side: s, bx, top, edge, xMin: x0 + 0.5, xMax: x1 - 0.5, large });
        const goal = gt.plats[gt.plats.length - 1];
        const block = goal.block;
        for (const p of gt.plats) blocks.push(p.block);
        const gap = Math.abs((s > 0 ? gt.plats[0].block.minZ : gt.plats[0].block.maxZ) - edge);
        branch = {
          takeoff: { x: gt.start.x, y: top, z: gt.start.z },
          dir: { x: 0, z: s },
          gap: Number(gap.toFixed(2)),
          baseCharge: chargeNeeded(gap, BRANCH_RUNUP),
          block,
          gauntlet: gt,
        };
        const gcx = (block.minX + block.maxX) / 2;
        const gcz = (block.minZ + block.maxZ) / 2;
        pickups.push({ id: `${i}:chest:branch`, kind: 'chest', where: 'branch', x: gcx - 0.5, y: block.top, z: gcz, baseXp: PICKUP_XP.branchChest });
        pickups.push({ id: `${i}:loot:gt`, kind: 'loot', loot: large ? 'large' : 'small', x: gcx + 2.0, y: block.top, z: gcz, baseXp: LOOT_CHEST_COST[large ? 'large' : 'small'] });
        let m = 0;
        gt.plats.forEach((p, k) => {
          if (p.kind === 'goal' || p.kind === 'move' || p.kind === 'circle' || k % 2 === 0) return;
          m++;
          pickups.push({ id: `${i}:mote:b${m}`, kind: 'mote', x: p.cx, y: p.top + 0.9, z: p.cz, baseXp: PICKUP_XP.mote });
        });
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
    const entry = i === 0 ? { x: center.x, z: center.z } : { x: x0 + 0.6, z: laneIn };
    const exit = { x: x1 - 0.6, z: laneOut };
    const features = this.buildElevation(i, S, floors, blocks, combat, pickups, branch, innerLinks, footprint, entry, exit);
    this.placeLoot(i, S, features, blocks, terraces, towers, strips, floors, pickups);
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
      entry,
      exit,
      features,
      spawnSpots,
      branch,
      pickups,
      beacon,
      decor,
      layout,
      biome,
      hazard: NO_HAZARD(),
    };
  }


  /**
   * v0.4.3 shaped / hazard islands (own RNG stream 7): ring courtyard, cross, twin bridges, terraces, L / U bends, plus the
   * ACID (raised safe stones), TREADMILL (belt between stone landing strips) and SKY_PLATFORMS (floating pads) biomes.
   * Entry (x0, laneIn) and exit (x1, laneOut) are always solid at `top` so the chain links never change. Every walkable cell
   * must pass the full reachability check (walk / one-step dash or jump / gaps <= 7 m), otherwise null (classic fallback).
   */
  private buildShaped(i: number, S: Skeleton, P: Skeleton | null, Li: number, Lo: number, layout: IslandLayout, biome: Biome): IslandDef | null {
    const r = rngFor(this.seed, i, 7);
    const range = (lo: number, hi: number) => lo + (hi - lo) * r();
    const x0 = S.minX, x1 = S.minX + S.w, z0 = S.cz - S.d / 2, z1 = S.cz + S.d / 2, top = S.top;
    const W = S.w, D = S.d, cx = (x0 + x1) / 2, cz = S.cz;
    const cl = (v: number) => Math.max(z0, Math.min(z1, v));
    const blocks: Block[] = [];
    const hazard = NO_HAZARD();
    let n = 0;
    const B = (minX: number, maxX: number, minZ: number, maxZ: number, t = top, tag = 'floor'): Block => {
      const b: Block = { name: 'isl' + i + '_' + tag + (n++), minX: Number(minX.toFixed(2)), maxX: Number(maxX.toFixed(2)), minZ: Number(minZ.toFixed(2)), maxZ: Number(maxZ.toFixed(2)), top: t };
      blocks.push(b);
      return b;
    };
    if (layout === 'ring') {
      const b = Math.max(5.5, Math.min(7, W * 0.26));
      const bz = Math.max(4.5, Math.min(6, D * 0.27));
      B(x0, x0 + b, z0, z1);
      B(x1 - b, x1, z0, z1);
      B(x0 + b - 0.01, x1 - b + 0.01, z0, z0 + bz);
      B(x0 + b - 0.01, x1 - b + 0.01, z1 - bz, z1);
      if (r() < 0.45) B(x0 + b, x1 - b, z0 + bz, z1 - bz, top + LEVEL, 'dais'); // raised centrepiece instead of the void pit
    } else if (layout === 'cross') {
      const hw = W * 0.2, hd = D * 0.22, ww = Math.min(4, W * 0.16);
      B(cx - hw, cx + hw, cz - hd, cz + hd, top, 'hub');
      B(x0, cx - hw + 0.01, cl(Math.min(Li, cz) - 3.2), cl(Math.max(Li, cz) + 3.2), top, 'wingW');
      B(cx + hw - 0.01, x1, cl(Math.min(Lo, cz) - 3.2), cl(Math.max(Lo, cz) + 3.2), top, 'wingE');
      B(cx - ww, cx + ww, z0, cz - hd + 0.01, top, 'wingN');
      B(cx - ww, cx + ww, cz + hd - 0.01, z1, top, 'wingS');
    } else if (layout === 'split') {
      const g = range(3.4, 4.6);
      const gx = x0 + W * range(0.44, 0.52);
      B(x0, gx, z0, z1, top, 'halfA');
      B(gx + g, x1, z0, z1, top, 'halfB');
      const zs = r() < 0.5 ? [z0 + 2.2, z1 - 2.2] : [z0 + 2.2, cz, z1 - 2.2];
      for (const bz of zs) B(gx - 0.02, gx + g + 0.02, bz - 1.2, bz + 1.2, top, 'bridge');
    } else if (layout === 'terraced') {
      B(x0, x1, z0, z1);
      const a = x0 + W * 0.3, b2 = x1 - W * 0.24;
      const t1z = cz + D * 0.08;
      B(a, b2, z0, t1z, top + LEVEL, 'tier1_');
      const a2 = x0 + W * 0.4, b3 = x1 - W * 0.34, t2z = cz - D * 0.2;
      B(a2, b3, z0, t2z, top + 2 * LEVEL, 'tier2_');
      // half-height step-ups in front of each tier (a hop instead of a full climb)
      const sx = (a + b2) / 2;
      B(sx - 1.4, sx + 1.4, t1z, t1z + 1.6, top + LEVEL / 2, 'step');
      const sx2 = (a2 + b3) / 2;
      B(sx2 - 1.2, sx2 + 1.2, t2z, t2z + 1.4, top + LEVEL * 1.5, 'step');
    } else if (layout === 'lshape') {
      const bw = Math.min(8.5, W * 0.34);
      B(x0, x0 + bw, z0, z1, top, 'leg');
      const lo = cl(Lo - 4.2), hi = cl(Lo + 4.2);
      B(x0 + bw - 0.01, x1, lo, hi, top, 'arm');
    } else if (layout === 'ushape') {
      const bw = Math.min(7.5, W * 0.3);
      const bz = Math.max(5, D * 0.32);
      B(x0, x0 + bw, z0, z1, top, 'legW');
      B(x1 - bw, x1, z0, z1, top, 'legE');
      if (r() < 0.5) B(x0 + bw - 0.01, x1 - bw + 0.01, z0, z0 + bz, top, 'base');
      else B(x0 + bw - 0.01, x1 - bw + 0.01, z1 - bz, z1, top, 'base');
    } else if (layout === 'platforms') {
      const g = range(1.8, 2.6);
      const pad = 5;
      B(x0, x0 + pad, cl(Li - 3.2), cl(Li + 3.2), top, 'padIn');
      B(x1 - pad, x1, cl(Lo - 3.2), cl(Lo + 3.2), top, 'padOut');
      const mx0 = x0 + pad + g, mx1 = x1 - pad - g;
      const M = mx1 - mx0;
      const cols = M >= 12 ? 2 : 1;
      const cw = (M - (cols - 1) * g) / cols;
      const g2 = range(1.8, 2.6);
      const rd = (D - g2) / 2;
      for (let c = 0; c < cols; c++) for (let k = 0; k < 2; k++) {
        const ax = mx0 + c * (cw + g);
        const az = z0 + k * (rd + g2);
        const lift = (c + k) % 2 === 1 && r() < 0.5 ? LEVEL / 2 : 0;
        B(ax, ax + cw, az, az + rd, top + lift, 'sky');
      }
      hazard.safe = blocks.slice();
    } else {
      B(x0, x1, z0, z1);
    }
    if (biome === 'ACID') {
      const ax0 = x0 + 3.2, ax1 = x1 - 3.2;
      hazard.acid.push({ minX: ax0, maxX: ax1, minZ: z0, maxZ: z1 });
      const pw = 3.4, pg = range(1.8, 2.4);
      const nc = Math.max(2, Math.floor((ax1 - ax0 - 1.0 + pg) / (pw + pg)));
      const pd = 3.2, nr = Math.max(2, Math.floor((D - 1.0 + pg) / (pd + pg)));
      const sx = ax0 + (ax1 - ax0 - (nc * pw + (nc - 1) * pg)) / 2;
      const sz = z0 + (D - (nr * pd + (nr - 1) * pg)) / 2;
      for (let c = 0; c < nc; c++) for (let k = 0; k < nr; k++) {
        const ox = (k % 2) * 0.8 - 0.4;
        const a = Math.max(ax0 + 0.3, sx + c * (pw + pg) + ox);
        hazard.safe.push(B(a, Math.min(ax1 - 0.3, a + pw), sz + k * (pd + pg), sz + k * (pd + pg) + pd, top + LEVEL / 2, 'safe'));
      }
    } else if (biome === 'TREADMILL') {
      hazard.belt = { rect: { minX: x0 + 3.2, maxX: x1 - 3.2, minZ: z0, maxZ: z1 }, dirZ: r() < 0.5 ? 1 : -1, speed: Number(range(2.9, 3.4).toFixed(2)) };
    }
    const fp: Rect = { minX: x0, maxX: x1, minZ: z0, maxZ: z1 };
    const entry = { x: x0 + 0.6, z: Li };
    const exit = { x: x1 - 0.6, z: Lo };
    const topAt = (x: number, z: number): number | null => {
      let best: number | null = null;
      for (const b of blocks) if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && (best === null || b.top > best)) best = b.top;
      return best;
    };
    const solid = (x: number, z: number, y: number, m: number) => [[0, 0], [m, 0], [-m, 0], [0, m], [0, -m]].every(([dx, dz]) => { const t = topAt(x + dx, z + dz); return t !== null && Math.abs(t - y) < 0.01; });
    if (topAt(entry.x, entry.z) !== top || topAt(exit.x, exit.z) !== top) return null;
    if (!islandReachability(blocks, fp, entry, exit).ok) return null;
    const combat: Rect = layout === 'platforms' ? { minX: x0 + 5, maxX: x1 - 5, minZ: z0 + 0.5, maxZ: z1 - 0.5 } : { minX: x0 + 4, maxX: x1 - 2.5, minZ: z0 + 0.8, maxZ: z1 - 0.8 };
    const spawnSpots: { x: number; z: number }[] = [];
    for (let t = 0; t < 300 && spawnSpots.length < 10; t++) {
      const x = range(combat.minX + 0.8, combat.maxX - 0.8);
      const z = range(combat.minZ + 0.8, combat.maxZ - 0.8);
      if (layout === 'platforms' ? topAt(x, z) !== null : solid(x, z, top, 0.9)) spawnSpots.push({ x: Number(x.toFixed(2)), z: Number(z.toFixed(2)) });
    }
    if (spawnSpots.length < 4) return null;
    // Safe, walkable centre (shrines / random bosses / route chests use it).
    let center = { x: cx, z: cz };
    if (!solid(cx, cz, top, 1.9)) {
      let bd = Infinity;
      for (let gx = x0 + 3; gx <= x1 - 3; gx += 0.5) for (let gz = z0 + 2; gz <= z1 - 2; gz += 0.5) {
        const d = Math.hypot(gx - cx, gz - cz);
        if (d < bd && solid(gx, gz, top, 1.9) && !hazard.acid.some((a) => gx > a.minX - 1.9 && gx < a.maxX + 1.9)) { bd = d; center = { x: gx, z: gz }; }
      }
    }
    // Pickups: loot on the highest / safest spots, crates and motes elsewhere (never on acid or the belt).
    const pickups: PickupDef[] = [];
    const onHazard = (x: number, z: number) => hazard.acid.some((a) => inRect(a, x, z) && topAt(x, z) === top) || (hazard.belt ? inRect(hazard.belt.rect, x, z) : false);
    const clearOf = (x: number, z: number) => pickups.every((q) => Math.hypot(q.x - x, q.z - z) > 2.4) && Math.hypot(x - entry.x, z - entry.z) > 3;
    const spot = (pref: (y: number) => boolean): { x: number; y: number; z: number } | null => {
      for (let t = 0; t < 200; t++) {
        const x = range(x0 + 1.5, x1 - 1.5), z = range(z0 + 1.2, z1 - 1.2);
        const y = topAt(x, z);
        if (y === null || !pref(y) || !solid(x, z, y, 0.9) || onHazard(x, z) || !clearOf(x, z)) continue;
        if (hazard.belt && Math.abs(z - (hazard.belt.dirZ > 0 ? z0 : z1)) > 3 && x > hazard.belt.rect.minX && x < hazard.belt.rect.maxX) continue;
        return { x: Number(x.toFixed(2)), y, z: Number(z.toFixed(2)) };
      }
      return null;
    };
    const nLoot = i <= 2 ? 1 : 1 + (r() < 0.6 ? 1 : 0);
    for (let k = 0; k < nLoot; k++) {
      const s = spot((y) => y > top + 0.01) ?? spot(() => true);
      if (!s) break;
      const large = i >= 5 && r() < 0.25;
      pickups.push({ id: i + ':loot:' + k, kind: 'loot', loot: large ? 'large' : 'small', x: s.x, y: s.y, z: s.z, baseXp: LOOT_CHEST_COST[large ? 'large' : 'small'] });
    }
    const nCrates = 2 + Math.floor(r() * 3);
    for (let k = 0; k < nCrates; k++) {
      const s = spot(() => true);
      if (s) pickups.push({ id: i + ':crate:' + k, kind: 'crate', x: s.x, y: s.y, z: s.z, baseXp: PICKUP_XP.crate });
    }
    for (let k = 0; k < 3; k++) {
      const s = spot(() => true);
      if (s) pickups.push({ id: i + ':mote:s' + k, kind: 'mote', x: s.x, y: s.y + 0.9, z: s.z, baseXp: PICKUP_XP.mote });
    }
    const cMin = Math.max(z0 + 1, Math.min(Li, Lo) - 3.2), cMax = Math.min(z1 - 1, Math.max(Li, Lo) + 3.2);
    const decor = this.buildDecor(i, S, biome === 'STONE' || biome === 'ICE' || biome === 'SKY_PLATFORMS' ? blocks : blocks.filter((b) => !/_safe/.test(b.name)), biome === 'STONE' || biome === 'ICE' ? { minZ: cMin, maxZ: cMax } : { minZ: z0 - 1, maxZ: z1 + 1 }, center, null, pickups);
    if (biome !== 'STONE') {
      // hazard islands keep the floor readable: no grass / bushes on the active surface
      decor.grass = decor.grass.filter((g) => !onHazard(g.x, g.z) && g.y > top + 0.01);
      decor.bushes = decor.bushes.filter((g) => !onHazard(g.x, g.z) && g.y > top + 0.01);
      decor.trees = biome === 'ICE' ? decor.trees : [];
      decor.rocks = decor.rocks.filter((g) => !onHazard(g.x, g.z));
    }
    const main = blocks.find((b) => entry.x >= b.minX && entry.x <= b.maxX && entry.z >= b.minZ && entry.z <= b.maxZ && b.top === top) ?? blocks[0];
    return {
      index: i, shape: S.shape, main, floors: blocks.filter((b) => b.top === top), blocks, top, footprint: fp, center,
      linkIn: P ? { fromX: P.minX + P.w, toX: x0, laneZ: Li, fromTop: P.top, toTop: top, gap: S.gapIn, baseCharge: chargeNeeded(S.gapIn) } : null,
      innerLinks: [], corridor: { minZ: cMin, maxZ: cMax }, combat, entry, exit, features: [], spawnSpots, branch: null, pickups,
      beacon: { x: x0 + 2.2, y: top, z: Li }, decor, layout, biome, hazard,
    };
  }

  /**
   * v0.3.0 elevation pass (own RNG stream 3, so older layouts / tests keep their floors, terraces, pickups):
   * multi-tier plateaus, pillar step chains ending on a high ledge, and sunken bowls, all in the side strips.
   * Every feature is validated with the full reachability check (walk / one-step dash / jump, gaps <= 7 m) and
   * dropped if it would strand any cell. Tall (3-level) features only go on the far (-z) strip so the camera
   * (+x,+z) never looks through them at the hero. Home and boss islands stay flat and readable.
   */
  private buildElevation(
    i: number,
    S: Skeleton,
    floors: Block[],
    blocks: Block[],
    combat: Rect,
    pickups: PickupDef[],
    branch: BranchDef | null,
    innerLinks: IslandLink[],
    fp: Rect,
    entry: { x: number; z: number },
    exit: { x: number; z: number }
  ): ElevationFeature[] {
    const out: ElevationFeature[] = [];
    if (S.shape !== 'normal') return out;
    const r = rngFor(this.seed, i, 3);
    const range = (lo: number, hi: number) => lo + (hi - lo) * r();
    const top = S.top;
    const x0 = S.minX;
    const x1 = S.minX + S.w;
    const overlaps = (a: Rect, b: Rect, pad: number) => a.minX < b.maxX + pad && a.maxX > b.minX - pad && a.minZ < b.maxZ + pad && a.maxZ > b.minZ - pad;
    const isFloor = (b: Block) => floors.includes(b) || /_floor/.test(b.name);
    const why = ELEV_REJECTS;
    const no = (k: string): null => {
      why[k] = (why[k] ?? 0) + 1;
      return null;
    };
    const free = (rc: Rect): Block | null => {
      if (rc.minX < x0 + 3 || rc.maxX > x1 - 2) return no('band'); // keep landing / take-off bands clear
      const f = floors.find((q) => rc.minX >= q.minX + 0.4 && rc.maxX <= q.maxX - 0.4 && rc.minZ >= q.minZ + 0.2 && rc.maxZ <= q.maxZ - 0.2);
      if (!f) return no('floor');
      for (const b of blocks) if (!isFloor(b) && overlaps(rc, b, 0.7)) return no('block');
      for (const q of pickups) if (q.kind !== 'mote' && q.x > rc.minX - 1.1 && q.x < rc.maxX + 1.1 && q.z > rc.minZ - 1.1 && q.z < rc.maxZ + 1.1) return no('pickup');
      if (branch && Math.abs(branch.takeoff.x - (rc.minX + rc.maxX) / 2) < (rc.maxX - rc.minX) / 2 + 3) return no('branch');
      for (const L of innerLinks) if (rc.maxX > L.fromX - 1.5 && rc.minX < L.toX + 1.5) return no('gap');
      return f;
    };
    const valid = () => islandReachability(blocks, fp, entry, exit).ok;
    const z0 = S.cz - S.d / 2;
    const z1 = S.cz + S.d / 2;
    // Cliff terraces: step chains rising outward off the island's z edges (overlapping 0.8 m of the edge band, so the
    // first step is a single 1.2 climb from the floor). Up to 3 tiers on the far (-z) side; one tier on the camera side.
    for (const side of [-1, 1]) {
      if (r() >= (side < 0 ? 0.8 : 0.4)) continue;
      const tiers = side < 0 ? (i >= 3 && r() < 0.55 ? 3 : 2) : 1;
      const w = range(6.5, Math.min(11, x1 - x0 - 6));
      const ax = range(x0 + 3, x1 - 2 - w);
      if (branch && branch.dir.z === side && ax < branch.gauntlet.bounds.maxX + 10 && ax + w > branch.gauntlet.bounds.minX - 2) continue; // never between the camera and a gauntlet
      const edge = side < 0 ? z0 : z1;
      const D = 1.8 + 1.7 * tiers;
      const added: Block[] = [];
      for (let k = 0; k < tiers; k++) {
        const inner = edge - side * (0.8 - 1.7 * k);
        const outer = edge + side * D;
        const ins = 1.1 * k;
        added.push({
          name: `isl${i}_cliff${out.length}_t${k}`,
          minX: ax + ins, maxX: ax + w - ins,
          minZ: Math.min(inner, outer), maxZ: Math.max(inner, outer),
          top: top + (k + 1) * LEVEL,
        });
      }
      const band: Rect = { minX: ax - 0.3, maxX: ax + w + 0.3, minZ: Math.min(edge, edge - side * 1.2), maxZ: Math.max(edge, edge - side * 1.2) };
      if (blocks.some((b) => !isFloor(b) && overlaps(band, b, 0.2))) continue;
      if (pickups.some((q) => q.kind !== 'mote' && q.x > band.minX - 1 && q.x < band.maxX + 1 && q.z > band.minZ - 1 && q.z < band.maxZ + 1)) continue;
      if (innerLinks.some((L) => band.maxX > L.fromX - 1 && band.minX < L.toX + 1)) continue;
      const fpSave = { ...fp };
      if (side < 0) fp.minZ = Math.min(fp.minZ, edge - D);
      else fp.maxZ = Math.max(fp.maxZ, edge + D);
      blocks.push(...added);
      if (!valid()) {
        blocks.splice(blocks.length - added.length, added.length);
        Object.assign(fp, fpSave);
        no('reach');
        continue;
      }
      const t = added[added.length - 1];
      out.push({ kind: 'cliff', blocks: added, spot: { x: (t.minX + t.maxX) / 2, y: t.top, z: (t.minZ + t.maxZ) / 2 }, levels: tiers });
    }
    const want = out.length + (i >= 3 ? 1 : 0) + (r() < 0.5 ? 1 : 0);
    let bowls = 0;
    for (let tries = 0; out.length < want && tries < 40; tries++) {
      const roll = r();
      const kind: ElevationKind = roll < 0.4 ? 'plateau' : roll < 0.75 ? 'pillars' : 'bowl';
      const added: Block[] = [];
      let spot = { x: 0, y: top, z: 0 };
      let levels = 0;
      // Random rect anywhere on the floors except the combat zone; the side facing the island centre is "inward".
      const place = (w: number, d: number): Rect | null => {
        if (x1 - 2 - w <= x0 + 3 || z1 - 0.3 - d <= z0 + 0.3) return null;
        const bx = range(x0 + 3, x1 - 2 - w);
        const bz = range(z0 + 0.3, z1 - 0.3 - d);
        const rc: Rect = { minX: bx, maxX: bx + w, minZ: bz, maxZ: bz + d };
        if (overlaps(rc, combat, 0.6)) return no('combat');
        return free(rc) ? rc : null;
      };
      if (kind === 'plateau') {
        const tiers = r() < 0.5 ? 3 : 2;
        const depth = range(2.6 + 1.4 * (tiers - 1), 3.6 + 1.4 * (tiers - 1));
        const w = range(Math.max(6.2, 2.6 + 3.0 * (tiers - 1)), 9.5);
        const base = place(w, depth);
        if (!base) continue;
        const tall = base.maxZ < combat.minZ; // 3-tier only on the side away from the camera
        const nt = tall ? tiers : 2;
        const inwardPlus = (base.minZ + base.maxZ) / 2 < S.cz; // centre of the island lies toward +z
        for (let k = 0; k < nt; k++) {
          const ins = 1.5 * k;
          const zin = 1.4 * k;
          const rc = inwardPlus ? { minX: base.minX + ins, maxX: base.maxX - ins, minZ: base.minZ, maxZ: base.maxZ - zin } : { minX: base.minX + ins, maxX: base.maxX - ins, minZ: base.minZ + zin, maxZ: base.maxZ };
          added.push({ name: `isl${i}_plateau${out.length}_t${k}`, ...rc, top: top + (k + 1) * LEVEL });
        }
        const t = added[added.length - 1];
        spot = { x: (t.minX + t.maxX) / 2, y: t.top, z: (t.minZ + t.maxZ) / 2 };
        levels = nt;
      } else if (kind === 'pillars') {
        const P = 2.4;
        const ledgeW = 3.0;
        const ledgeD = 3.0;
        const nMax = 2; // pillars before the ledge
        const gaps: number[] = [];
        for (let k = 0; k < nMax; k++) gaps.push(r() < 0.5 ? 0 : range(0.6, 1.0));
        const len = nMax * P + gaps.reduce((q, g) => q + g, 0) + ledgeW;
        const whole = place(len, ledgeD);
        if (!whole) continue;
        const n = whole.maxZ < combat.minZ ? nMax : 1;
        const dir = r() < 0.5 ? 1 : -1;
        const zc = (whole.minZ + whole.maxZ) / 2;
        let cx = dir > 0 ? whole.minX : whole.maxX;
        for (let k = 0; k < n; k++) {
          const a0 = dir > 0 ? cx : cx - P;
          added.push({ name: `isl${i}_pillar${out.length}_${k}`, minX: a0, maxX: a0 + P, minZ: zc - P / 2, maxZ: zc + P / 2, top: top + (k + 1) * LEVEL });
          cx += dir * (P + gaps[k]);
        }
        const a0 = dir > 0 ? cx : cx - ledgeW;
        const ledge: Block = { name: `isl${i}_ledge${out.length}`, minX: a0, maxX: a0 + ledgeW, minZ: zc - ledgeD / 2, maxZ: zc + ledgeD / 2, top: top + (n + 1) * LEVEL };
        added.push(ledge);
        spot = { x: (ledge.minX + ledge.maxX) / 2, y: ledge.top, z: zc };
        levels = n + 1;
      } else {
        if (bowls > 0) continue;
        const rc = place(range(4.6, 6.4), range(3.4, 5.0));
        if (!rc) continue;
        const f = free(rc)!;
        const fi = blocks.indexOf(f);
        if (fi < 0) continue;
        // 3x3 split around the hole (8 ground pieces), so every piece side is wholly a seam or wholly a bowl wall.
        const xsI: [number, number][] = [[f.minX, rc.minX], [rc.minX, rc.maxX], [rc.maxX, f.maxX]];
        const zsI: [number, number][] = [[f.minZ, rc.minZ], [rc.minZ, rc.maxZ], [rc.maxZ, f.maxZ]];
        const parts: Block[] = [];
        for (let a = 0; a < 3; a++) for (let c = 0; c < 3; c++) {
          if (a === 1 && c === 1) continue;
          const [ax, bx2] = xsI[a];
          const [az, bz2] = zsI[c];
          if (bx2 - ax > 0.05 && bz2 - az > 0.05) parts.push({ name: `${f.name}_b${a}${c}`, minX: ax, maxX: bx2, minZ: az, maxZ: bz2, top });
        }
        const bowl: Block = { name: `isl${i}_bowl`, ...rc, top: top - LEVEL };
        const saved = blocks.slice();
        blocks.splice(fi, 1, ...parts, bowl);
        if (!valid()) {
          blocks.length = 0;
          blocks.push(...saved);
          continue;
        }
        bowls++;
        out.push({ kind, blocks: [bowl], spot: { x: (rc.minX + rc.maxX) / 2, y: bowl.top, z: (rc.minZ + rc.maxZ) / 2 }, levels: -1 });
        continue;
      }
      blocks.push(...added);
      if (!valid()) {
        no('reach');
        blocks.splice(blocks.length - added.length, added.length);
        continue;
      }
      out.push({ kind, blocks: added, spot, levels });
    }
    return out;
  }

  /** Loot chests (own RNG stream 4): 0-2 per normal island scaling with depth, preferring high ledges; plus an occasional free sketch box. */
  private placeLoot(
    i: number,
    S: Skeleton,
    features: ElevationFeature[],
    blocks: Block[],
    terraces: Block[],
    towers: Block[],
    strips: [number, number][],
    floors: Block[],
    pickups: PickupDef[]
  ): void {
    if (S.shape !== 'normal') return;
    const r = rngFor(this.seed, i, 4);
    const range = (lo: number, hi: number) => lo + (hi - lo) * r();
    const n = i <= 2 ? (r() < 0.55 ? 1 : 0) : i <= 6 ? 1 + (r() < 0.4 ? 1 : 0) : 1 + (r() < 0.7 ? 1 : 0);
    const clearOf = (x: number, z: number) => pickups.every((q) => q.kind === 'mote' || Math.hypot(q.x - x, q.z - z) > 2.4);
    // A chest sits on whatever is highest at its spot (a stair tower can overlap the terrace it stands on).
    const topAt = (x: number, z: number, y: number) => {
      let best = -Infinity;
      for (const b of blocks) if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && b.top > best) best = b.top;
      return Number.isFinite(best) ? best : y;
    };
    const high = features.filter((f) => f.levels > 0).map((f) => f.spot);
    const mid = [...towers, ...terraces].map((t) => ({ x: (t.minX + t.maxX) / 2 - 0.9, y: t.top, z: (t.minZ + t.maxZ) / 2 }));
    const low: { x: number; y: number; z: number }[] = [];
    for (const [za, zb] of strips) {
      if (zb - za < 1.4) continue;
      for (const f of floors) for (let k = 0; k < 3; k++) {
        const x = range(f.minX + 3, f.maxX - 2);
        const z = range(za + 0.5, zb - 0.5);
        let best: number | null = null;
        for (const b of blocks) if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && (best === null || b.top > best)) best = b.top;
        if (best !== null && Math.abs(best - S.top) < 0.01) low.push({ x, y: S.top, z });
      }
    }
    const order = [...high, ...mid, ...low];
    let placed = 0;
    for (const s of order) {
      if (placed >= n) break;
      if (!clearOf(s.x, s.z)) continue;
      const large = i >= 5 && r() < 0.25;
      const kind: LootChestKind = large ? 'large' : 'small';
      pickups.push({ id: `${i}:loot:${placed}`, kind: 'loot', loot: kind, x: s.x, y: topAt(s.x, s.z, s.y), z: s.z, baseXp: LOOT_CHEST_COST[kind] });
      placed++;
    }
    if (i >= 2 && r() < 0.2) {
      const bowl = features.find((f) => f.kind === 'bowl');
      const spots = bowl ? [bowl.spot, ...high, ...mid] : [...high, ...mid];
      const s = spots.find((q) => clearOf(q.x, q.z));
      if (s) pickups.push({ id: `${i}:loot:free`, kind: 'loot', loot: 'free', x: s.x, y: topAt(s.x, s.z, s.y), z: s.z, baseXp: 0 });
    }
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
    const pick = (n: number, opts: { avoidCorridor: boolean; margin: number; s: [number, number]; clear: number; maxRise?: number }): DecorSpot[] => {
      const out: DecorSpot[] = [];
      for (let k = 0, tries = 0; k < n && tries < n * 6; tries++) {
        const b = blocks[Math.floor(r() * blocks.length)];
        if (/_gt\d/.test(b.name)) continue; // gauntlet platforms stay bare (movers / crumblers)
        const m = opts.margin;
        if (b.maxX - b.minX < 2 * m + 0.2 || b.maxZ - b.minZ < 2 * m + 0.2) continue;
        const x = range(b.minX + m, b.maxX - m);
        const z = range(b.minZ + m, b.maxZ - m);
        const y = topAt(x, z);
        if (y === null || y !== b.top) continue; // covered by a higher block
        if (opts.maxRise !== undefined && b.top > S.top + opts.maxRise + 1e-6) continue; // no tall trees on high tiers (camera)
        if (opts.avoidCorridor && b.top === S.top && !(branch && b === branch.block) && z > corridor.minZ && z < corridor.maxZ) continue;
        if (S.shape === 'home' && Math.hypot(x - center.x, z - center.z) < 3.2) continue; // keep the shrine clear
        if (opts.clear > 0 && pickups.some((q) => q.kind !== 'mote' && Math.hypot(q.x - x, q.z - z) < opts.clear)) continue; // keep chests / crates readable
        // v0.3.0 chests open their lids up and back (legendary ~1.5 m): keep the -Z side of every chest clear of props.
        if (pickups.some((q) => (q.kind === 'loot' || q.kind === 'chest') && Math.abs(q.x - x) < 0.9 + opts.margin && z < q.z + 0.1 && z > q.z - 1.9 - opts.margin)) continue;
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
      trees: pick(Math.round(area / 75), { avoidCorridor: true, margin: 1.0, s: [0.8, 1.3], clear: 2.6, maxRise: LEVEL }),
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

export interface ReachReport {
  ok: boolean;
  cells: number;
  forward: number;
  back: number;
  /** Cell centres that cannot be reached from the entry or cannot get back to the exit. */
  stranded: { x: number; z: number; y: number }[];
}

/**
 * Full reachability of an island under base movement rules: walking never climbs, a dash (or a jump: apex ~2.09 m)
 * climbs exactly one LEVEL step, drops are free, and gaps up to 7 m are crossed by a dash. Every walkable cell of the
 * footprint must be reachable from the entry AND able to get back to the exit (branch islands sit outside the footprint
 * and are deliberately harder).
 */
export function islandReachability(blocks: readonly Block[], fp: Rect, entry: { x: number; z: number }, exit: { x: number; z: number }): ReachReport {
  const STEP = 0.5;
  const nx = Math.ceil((fp.maxX - fp.minX) / STEP) + 1;
  const nz = Math.ceil((fp.maxZ - fp.minZ) / STEP) + 1;
  const H = new Float64Array(nx * nz).fill(NaN);
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const x = fp.minX + ix * STEP;
    const z = fp.minZ + iz * STEP;
    let best = NaN;
    for (const b of blocks) if (inRect(b, x, z) && (Number.isNaN(best) || b.top > best)) best = b.top;
    H[iz * nx + ix] = best;
  }
  const cell = (x: number, z: number) => [Math.max(0, Math.min(nx - 1, Math.round((x - fp.minX) / STEP))), Math.max(0, Math.min(nz - 1, Math.round((z - fp.minZ) / STEP)))];
  const maxGap = Math.floor(7.0 / STEP);
  // Edges: a -> b when b is a 4-neighbour (or the first solid cell across a gap) and h(b) <= h(a) + LEVEL.
  const bfs = (sx: number, sz: number, reverse: boolean): Uint8Array => {
    const seen = new Uint8Array(nx * nz);
    if (Number.isNaN(H[sz * nx + sx])) return seen;
    const q: number[] = [sz * nx + sx];
    seen[q[0]] = 1;
    for (let qi = 0; qi < q.length; qi++) {
      const c = q[qi];
      const cx = c % nx;
      const cz = (c / nx) | 0;
      const ch = H[c];
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        for (let k = 1; k <= maxGap; k++) {
          const tx = cx + dx * k;
          const tz = cz + dz * k;
          if (tx < 0 || tz < 0 || tx >= nx || tz >= nz) break;
          const t = tz * nx + tx;
          const th = H[t];
          if (Number.isNaN(th)) continue;
          const okEdge = reverse ? ch <= th + LEVEL + 1e-6 : th <= ch + LEVEL + 1e-6;
          if (okEdge && !seen[t]) {
            seen[t] = 1;
            q.push(t);
          }
          break;
        }
      }
    }
    return seen;
  };
  const [ex, ez] = cell(entry.x, entry.z);
  const [gx, gz] = cell(exit.x, exit.z);
  const fwd = bfs(ex, ez, false);
  const back = bfs(gx, gz, true);
  let cells = 0;
  let nf = 0;
  let nb = 0;
  const stranded: { x: number; z: number; y: number }[] = [];
  for (let c = 0; c < nx * nz; c++) {
    if (Number.isNaN(H[c])) continue;
    cells++;
    if (fwd[c]) nf++;
    if (back[c]) nb++;
    if (!fwd[c] || !back[c]) if (stranded.length < 20) stranded.push({ x: fp.minX + (c % nx) * STEP, z: fp.minZ + ((c / nx) | 0) * STEP, y: H[c] });
  }
  return { ok: cells > 0 && nf === cells && nb === cells, cells, forward: nf, back: nb, stranded };
}
