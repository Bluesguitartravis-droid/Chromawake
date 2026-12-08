// ISLANDS mode: a seeded chain of floating block islands leading away (+x) from home.
// Generation is deterministic per (seed, index), so any island can be rebuilt on demand and only a
// small window around the player is ever turned into geometry / collision.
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

export type IslandKind = 'home' | 'normal' | 'boss';

export interface IslandLink {
  /** x of the previous island's far edge and of this island's near edge. */
  fromX: number;
  toX: number;
  /** z lane that is solid ground on both sides (inside both islands' main blocks). */
  laneZ: number;
  fromTop: number;
  toTop: number;
  gap: number;
  /** Dash charge fraction needed at base stats to cross from LINK_RUNUP behind the edge. */
  baseCharge: number;
}

export interface IslandDef {
  index: number;
  /** Shape kind fixed at generation (island 0 is the starting home; every 10th is a boss arena). */
  shape: IslandKind;
  main: Block;
  blocks: Block[];
  top: number;
  center: { x: number; z: number };
  linkIn: IslandLink | null;
  /** Candidate enemy positions on the main block (away from the entry edge). */
  spawnSpots: { x: number; z: number }[];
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

export function chargeNeeded(gap: number): number {
  const need = gap + LINK_RUNUP + LINK_LANDING;
  return Math.max(0, (need - DASH_CONFIG.baseDistance) / (DASH_CONFIG.chargedDistance - DASH_CONFIG.baseDistance));
}

function mulberry32(a: number): () => number {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rngFor(seed: number, index: number): () => number {
  return mulberry32((Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(index + 1, 0x85ebca6b)) >>> 0);
}

export class IslandChain {
  private islands: IslandDef[] = [];

  constructor(public readonly seed: number) {}

  public get(i: number): IslandDef {
    while (this.islands.length <= i) this.islands.push(this.generate(this.islands.length));
    return this.islands[i];
  }

  /** Index of the island whose x-span (extended halfway into the gaps) contains x. */
  public indexAtX(x: number): number {
    if (x <= this.get(0).main.maxX) return 0;
    let i = 1;
    for (;;) {
      const next = this.get(i + 1);
      const isl = this.get(i);
      const split = (isl.main.maxX + next.main.minX) / 2;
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

  private generate(i: number): IslandDef {
    const r = rngFor(this.seed, i);
    const range = (lo: number, hi: number) => lo + (hi - lo) * r();
    const shape: IslandKind = i === 0 ? 'home' : i % BOSS_EVERY === 0 ? 'boss' : 'normal';
    const w = shape === 'home' ? 16 : shape === 'boss' ? 20 : Math.round(range(11, 16));
    const d = shape === 'home' ? 14 : shape === 'boss' ? 16 : Math.round(range(10, 14));

    let top = 0;
    let minX = -w / 2;
    let cz = 0;
    let link: IslandLink | null = null;
    if (i > 0) {
      const prev = this.get(i - 1);
      const roll = r();
      const delta = shape === 'boss' ? 0 : roll < 0.3 ? LEVEL : roll < 0.6 ? -LEVEL : 0;
      top = Math.max(-3 * LEVEL, Math.min(3 * LEVEL, prev.top + delta));
      const rise = top > prev.top + 1e-6;
      // Up-steps get shorter gaps (dash climbs one step at the far face; jump also reaches).
      const gap = Number((rise ? range(2.5, 5.5) : range(2.5, 7.0)).toFixed(2));
      minX = prev.main.maxX + gap;
      // Keep >= 5 units of z overlap with the previous main block so a straight +x crossing exists.
      const half = d / 2;
      cz = prev.center.z + range(-4, 4);
      const lo = prev.main.minZ + 5 - half;
      const hi = prev.main.maxZ - 5 + half;
      cz = Math.max(lo, Math.min(hi, cz));
      const ovMin = Math.max(prev.main.minZ, cz - half);
      const ovMax = Math.min(prev.main.maxZ, cz + half);
      link = {
        fromX: prev.main.maxX,
        toX: minX,
        laneZ: Number(((ovMin + ovMax) / 2).toFixed(2)),
        fromTop: prev.top,
        toTop: top,
        gap,
        baseCharge: chargeNeeded(gap),
      };
    }
    const main: Block = {
      name: `isl${i}_main`,
      minX,
      maxX: minX + w,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
      top,
    };
    const blocks: Block[] = [main];
    // Optional terrace off the +z or -z side (outside the combat floor and the crossing lane).
    if (shape === 'normal' && r() < 0.55) {
      const side = r() < 0.5 ? 1 : -1;
      const tw = Math.round(range(4, Math.max(4.5, w - 5)));
      const tx = minX + range(2, w - 2 - tw);
      const depth = range(3, 4.5);
      const tTop = top + (r() < 0.6 ? LEVEL : -LEVEL);
      blocks.push({
        name: `isl${i}_terrace`,
        minX: tx,
        maxX: tx + tw,
        minZ: side > 0 ? main.maxZ : main.minZ - depth,
        maxZ: side > 0 ? main.maxZ + depth : main.minZ,
        top: tTop,
      });
    }
    const spawnSpots: { x: number; z: number }[] = [];
    for (let k = 0; k < 10; k++) {
      spawnSpots.push({ x: main.minX + range(4, w - 1.5), z: main.minZ + range(1.5, d - 1.5) });
    }
    return {
      index: i,
      shape,
      main,
      blocks,
      top,
      center: { x: (main.minX + main.maxX) / 2, z: cz },
      linkIn: link,
      spawnSpots,
    };
  }
}
