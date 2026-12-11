// v0.3.7: branching routes after each milestone boss, the four band bosses, the shield-buffer (VARNISHER) and the TINTED route.
// Everything here is pure and deterministic per (seed, index) so tests and saves agree.
import type { ItemId } from './Loot';

export type RouteKind = 'normal' | 'cache' | 'shrine' | 'gilded' | 'umber';
export interface RouteDef { id: RouteKind; name: string; tag: string; color: string }
export const ROUTES: Record<Exclude<RouteKind, 'normal'>, RouteDef> = {
  cache: { id: 'cache', name: 'CACHE ISLES', tag: 'CHEST-HEAVY • +2 FREE CHESTS PER ISLAND', color: '#F4A261' },
  shrine: { id: 'shrine', name: 'SHRINE ISLES', tag: 'WAYSIDE SHRINES • FEWER FOES', color: '#8FD6C8' },
  gilded: { id: 'gilded', name: 'GILDED ISLES', tag: 'ELITE-HEAVY • BETTER DROPS', color: '#FFD84A' },
  umber: { id: 'umber', name: 'RAW UMBER ROAD', tag: 'HARDER (+2 LV) • GUARANTEED LEGENDARY', color: '#E63946' },
};
export const ROUTE_ORDER: Exclude<RouteKind, 'normal'>[] = ['cache', 'shrine', 'gilded', 'umber'];

function mulberry32(a: number): () => number {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const rngAt = (seed: number, index: number, stream: number): (() => number) =>
  mulberry32((Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(index + 1, 0x85ebca6b) ^ Math.imul(stream + 101, 0xc2b2ae35)) >>> 0);

/** The fork offered after the milestone boss on island `bossIndex`: 2 or 3 distinct route kinds, deterministic per seed. */
export function forkOptions(seed: number, bossIndex: number): RouteKind[] {
  const r = rngAt(seed, bossIndex, 1);
  const pool = [...ROUTE_ORDER];
  for (let k = pool.length - 1; k > 0; k--) {
    const j = Math.floor(r() * (k + 1));
    [pool[k], pool[j]] = [pool[j], pool[k]];
  }
  const n = r() < 0.65 ? 3 : 2;
  return pool.slice(0, n);
}

/** Which band (milestone boss island) an island belongs to: islands b+1..b+9 follow the route chosen at boss b. */
export const bandStart = (i: number, every: number): number => Math.floor((i - 1) / every) * every;

export interface RouteMods {
  /** Extra free sketch boxes on this island. */
  freeChests: number;
  /** A wayside shrine (banks XP, heals, opens upgrades) at the combat centre. */
  shrine: boolean;
  /** Enemy count multiplier. */
  countMult: number;
  /** Chance each foe is a GILDED elite (0 = normal rolls). */
  eliteChance: number;
  /** Elite drop chance multiplier. */
  eliteDropMult: number;
  /** Difficulty level shift (harder route). */
  levelShift: number;
  /** A free grand chest pre-rolled LEGENDARY. */
  legendaryChest: boolean;
}
export function routeMods(route: RouteKind, i: number, band: number): RouteMods {
  const k = i - band; // 1..9 inside the band
  const m: RouteMods = { freeChests: 0, shrine: false, countMult: 1, eliteChance: 0, eliteDropMult: 1, levelShift: 0, legendaryChest: false };
  if (route === 'cache') m.freeChests = 2;
  else if (route === 'shrine') {
    m.shrine = k === 1 || k === 5;
    m.countMult = 0.7;
  } else if (route === 'gilded') {
    m.eliteChance = 0.4;
    m.eliteDropMult = 2.5;
  } else if (route === 'umber') {
    m.levelShift = 2;
    m.countMult = 1.2;
    m.legendaryChest = k === 5;
  }
  return m;
}

// ---------------------------------------------------------------------------------------------------------- bosses
export type BossType = 'charger' | 'ringer' | 'summoner' | 'flier';
export interface BossDef { type: BossType; name: string; color: number; css: string; drop: ItemId; base: 'dock_capstan' | 'rope_wight' | 'gull_drone'; size: number; hp: number }
export const BOSSES: Record<BossType, BossDef> = {
  charger: { type: 'charger', name: 'THE PALETTE KNIFE', color: 0xc0392b, css: '#E63946', drop: 'impasto_slam', base: 'dock_capstan', size: 2.0, hp: 6 },
  ringer: { type: 'ringer', name: 'THE ROSE WINDOW', color: 0xd946ef, css: '#D946EF', drop: 'prism_shard', base: 'rope_wight', size: 2.3, hp: 10 },
  summoner: { type: 'summoner', name: 'THE EASEL MATRON', color: 0x2b7a78, css: '#2B7A78', drop: 'turncoat_pigment', base: 'dock_capstan', size: 1.7, hp: 5 },
  flier: { type: 'flier', name: 'SFUMATO', color: 0x5b6ee1, css: '#7C8CFF', drop: 'updraft_quill', base: 'gull_drone', size: 2.6, hp: 12 },
};
export const BOSS_ROTATION: BossType[] = ['charger', 'ringer', 'summoner', 'flier'];
/** Milestone boss on island b (b % every === 0): band 1 = charger, 2 = ringer, 3 = summoner, 4 = flier, then it cycles. */
export const bossTypeFor = (b: number, every: number): BossType => BOSS_ROTATION[(Math.max(1, Math.round(b / every)) - 1) % 4];
/** Depth scaling: each full rotation (+4 bands) = +35% HP and 15% faster attack timers. */
export const bossCycle = (b: number, every: number): number => Math.floor((Math.max(1, Math.round(b / every)) - 1) / 4);
export const bossHpScale = (b: number, every: number): number => 1 + 0.35 * bossCycle(b, every);
export const bossTempo = (b: number, every: number): number => 1 + 0.15 * bossCycle(b, every);

// ---------------------------------------------------------------------------------------------------------- VARNISHER
export const BUFFER = { name: 'VARNISHER', hpBase: 30, shieldRange: 7, maxShielded: 3, damageTaken: 0.4, kiteLeash: 12, islandFrom: 4, islandChance: 0.3, arenaFrom: 4, arenaChance: 0.35, speed: 4.2, xp: 10 };
/** Deterministic per seed: does island i get a VARNISHER (~30% from island 4, never on boss islands)? */
export const islandHasBuffer = (seed: number, i: number, every: number): boolean => i >= BUFFER.islandFrom && i % every !== 0 && rngAt(seed, i, 2)() < BUFFER.islandChance;
export const arenaHasBuffer = (wave: number, rnd: () => number): boolean => wave >= BUFFER.arenaFrom && rnd() < BUFFER.arenaChance;

// ---------------------------------------------------------------------------------------------------------- TINTED
// v0.3.11: TINTED is about danger, not sponge: +6% HP, +25% damage, +14% attack cadence, +7% projectile speed and +2 pattern
// projectiles per level; the hero gets +4% damage per level so time-to-kill stays near flat.
export const TINT = { hpPer: 0.06, dmgPer: 0.25, xpPer: 0.25, luckPer: 1, dropAddPer: 0.08, cadencePer: 0.14, projSpeedPer: 0.07, extraShotsPer: 2, heroDmgPer: 0.04 };
export const tintedCadence = (l: number): number => 1 + TINT.cadencePer * l;
export const tintedHeroDmg = (l: number): number => 1 + TINT.heroDmgPer * l;
export const tintedHpMult = (l: number): number => 1 + TINT.hpPer * l;
export const tintedDmgMult = (l: number): number => 1 + TINT.dmgPer * l;
export const tintedXpMult = (l: number): number => 1 + TINT.xpPer * l;
/** Hue rotation per Tinted level (radians): +1 = magenta shift, +2 = teal, ... cheap material colour, no shaders. */
export const tintedHue = (l: number): number => (l * 0.37) % 1;
