// ISLANDS meta-progression: banked XP, shrine upgrades, home position/tier. Persisted in localStorage.
import { freshMeta, parseMeta, type MetaData } from './MetaSave';
import { PLAYER_CONFIG } from '../constants';
import type { Player3D } from '../entities/Player3D';
import type { RouteKind } from './Routes';

export type UpgradeId =
  | 'charge'
  | 'cooldown'
  | 'distance'
  | 'maxHp'
  | 'damage'
  | 'atkSpeed'
  | 'critChance'
  | 'critDamage'
  | 'magnet'
  | 'luck'
  | 'crimson_edge'
  | 'tidal_dash'
  | 'living_pigment'
  | 'resonant_hue'
  | 'gale_stride';
export type UpgradeLevels = Record<UpgradeId, number>;
/** Game modes that offer upgrades: Islands buys them at the shrine with banked XP, Arena offers 3 free picks after each wave. */
export type UpgradeMode = 'arena' | 'islands';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  desc: string;
  /** Cost of buying tier n+1 in Islands (index = current level). costs.length is the max level in BOTH modes. */
  costs: number[];
  /** Shrine menu page (0 = DASH & BODY, 1 = COMBAT & FORTUNE, 2 = STYLE & STRIDE). */
  page: 0 | 1 | 2;
  /** Arena offer weight (relative odds among the upgrades that still have a level left). */
  weight: number;
  /** Card colour in the Arena pick screen. */
  accentCss: string;
  /** v0.3.4: one shared pool. Only an upgrade that truly cannot work in a mode is restricted, with the reason. */
  only?: { mode: UpgradeMode; why: string };
  /** v0.3.9: an upgrade that only means something for one hero (the swordsman's charged dash). Hidden / never offered for the other. */
  hero?: 'swordsman';
}

export const UPGRADES: UpgradeDef[] = [
  { id: 'charge', name: 'SWIFT TIDE', desc: 'Dash charges faster', costs: [25, 60, 120, 220], page: 0, weight: 1, accentCss: '#2B7A78', hero: 'swordsman' },
  { id: 'cooldown', name: 'QUICK EBB', desc: 'Shorter dash cooldown', costs: [25, 60, 120, 220], page: 0, weight: 1, accentCss: '#00E5FF' },
  { id: 'distance', name: 'LONG REACH', desc: 'Longer charged dash (hard cap 11)', costs: [30, 70, 140, 250], page: 0, weight: 0.6, accentCss: '#F4A261', hero: 'swordsman' },
  { id: 'maxHp', name: 'DEEP HUE', desc: '+10 max HP', costs: [40, 90, 170, 300], page: 0, weight: 0.7, accentCss: '#E63946' },
  { id: 'magnet', name: 'WIDE PALETTE', desc: 'XP motes pull in from +0.9 m farther', costs: [20, 45, 90], page: 0, weight: 0, accentCss: '#8FD6C8', only: { mode: 'islands', why: 'the Arena has no XP motes to pull in' } },
  { id: 'damage', name: 'BOLD STROKES', desc: '+10% attack damage', costs: [35, 80, 150, 260], page: 1, weight: 1.2, accentCss: '#FF2A3A' },
  { id: 'atkSpeed', name: 'QUICK BRUSH', desc: '+12% attack speed', costs: [40, 90, 170, 280, 420, 600], page: 1, weight: 1.1, accentCss: '#FFD36B' },
  { id: 'critChance', name: 'KEEN EYE', desc: '+5% critical hit chance', costs: [30, 70, 140, 240], page: 1, weight: 1, accentCss: '#FFD84A' },
  { id: 'critDamage', name: 'DEEP PIGMENT', desc: '+25% critical damage', costs: [35, 85, 160], page: 1, weight: 0.8, accentCss: '#B07CFF' },
  { id: 'luck', name: "FORTUNE'S HUE", desc: 'Better chest, boss and elite drop odds', costs: [45, 100, 190], page: 1, weight: 0.5, accentCss: '#62E06A' },
  { id: 'crimson_edge', name: 'CRIMSON EDGE', desc: '+20% blade damage and a wider slash arc', costs: [60, 130, 240], page: 2, weight: 1, accentCss: '#FF2A3A' },
  { id: 'tidal_dash', name: 'TIDAL CLOAK', desc: 'Dashing slices through foes; faster dash recharge', costs: [70, 160], page: 2, weight: 0.8, accentCss: '#D90429', hero: 'swordsman' },
  { id: 'living_pigment', name: 'LIVING PIGMENT', desc: 'Colour Shield forms sooner (fewer hits needed)', costs: [40, 110], page: 2, weight: 0.8, accentCss: '#F4A261' },
  { id: 'resonant_hue', name: 'RESONANT HUE', desc: 'Combo holds longer; paint splashes burst nearby foes', costs: [50, 120], page: 2, weight: 0.8, accentCss: '#2B7A78' },
  { id: 'gale_stride', name: 'HARBOR GALE', desc: '+10% movement speed and a slightly higher leap', costs: [30, 70, 130], page: 2, weight: 1, accentCss: '#00E5FF' },
];
export const UPGRADE_PAGES = ['DASH & BODY', 'COMBAT & FORTUNE', 'STYLE & STRIDE'] as const;
export const upgradeDef = (id: string): UpgradeDef | undefined => UPGRADES.find((u) => u.id === id);
export const upgradeMax = (id: UpgradeId): number => upgradeDef(id)!.costs.length;
export const zeroLevels = (): UpgradeLevels => Object.fromEntries(UPGRADES.map((u) => [u.id, 0])) as UpgradeLevels;
/** True when the upgrade can be taken in this mode (shared pool; see UpgradeDef.only for the exceptions). */
export const upgradeInMode = (u: UpgradeDef, mode: UpgradeMode): boolean => !u.only || u.only.mode === mode;
/** v0.3.9: true when the upgrade does something for this hero. */
export const upgradeForHero = (u: UpgradeDef, hero: string): boolean => !u.hero || u.hero === hero;

/** Arena pick screen: up to n distinct upgrades with a level left, weighted by UpgradeDef.weight (no repeats within one offer). */
export function offerUpgrades(levels: UpgradeLevels, mode: UpgradeMode, rnd: () => number, n = 3, hero = 'swordsman'): UpgradeDef[] {
  const pool = UPGRADES.filter((u) => upgradeInMode(u, mode) && upgradeForHero(u, hero) && u.weight > 0 && levels[u.id] < u.costs.length);
  const out: UpgradeDef[] = [];
  while (out.length < n && pool.length) {
    const tot = pool.reduce((a, u) => a + u.weight, 0);
    let t = rnd() * tot;
    let k = 0;
    for (; k < pool.length - 1; k++) {
      t -= pool[k].weight;
      if (t < 0) break;
    }
    out.push(pool.splice(k, 1)[0]);
  }
  return out;
}

/** Per-level multipliers (level 0 = base). Charge time and cooldown keep the Player3D floors; distance keeps DASH_MAX_DISTANCE. */
export const CHARGE_RATE = [1, 1.15, 1.32, 1.52, 1.75];
export const COOLDOWN_MULT = [1, 0.88, 0.77, 0.67, 0.58];
export const DIST_MULT = [1, 1.04, 1.08, 1.12, 1.16];
export const DAMAGE_MULT = [1, 1.1, 1.2, 1.3, 1.4];
export const ATK_SPEED_MULT = [1, 1.12, 1.24, 1.36, 1.48, 1.6, 1.72];
/** Base crit: 5% chance, x1.75 damage. */
export const BASE_CRIT_CHANCE = 0.05;
export const BASE_CRIT_MULT = 1.75;
export const CRIT_CHANCE_ADD = [0, 0.05, 0.1, 0.15, 0.2];
export const CRIT_DAMAGE_ADD = [0, 0.25, 0.5, 0.75];
/** Base mote pickup radius 1.2 m (+ magnet). */
export const MAGNET_ADD = [0, 0.9, 1.8, 2.7];
/** v0.3.4 (the old Arena-only boons, now levelled): blade damage / slash reach, dash recharge, shield threshold, combo hold, move speed / leap. */
export const EDGE_DAMAGE = [1, 1.2, 1.4, 1.6];
export const EDGE_RANGE = [1, 1.1, 1.2, 1.3];
export const TIDAL_COOLDOWN = [1, 0.85, 0.72];
export const SHIELD_HITS_LESS = [0, 3, 4];
export const COMBO_HOLD_MULT = [1, 1.45, 1.8];
export const GALE_SPEED = [1, 1.1, 1.2, 1.3];
export const GALE_JUMP = [1, 1.05, 1.1, 1.15];

export interface IslandSaveData {
  /** v2 (v0.3.6): HP is numeric (10 per old heart). v1 saves are migrated on load. */
  v: 2;
  seed: number;
  banked: number;
  upgrades: UpgradeLevels;
  homeIndex: number;
  homeTier: number;
  /** Portal hook: a portal to the next level is planned after the 3rd boss (not built yet). */
  bossesDefeated: number;
  /** Ids of secret chests already opened (they stay open forever). */
  chests: string[];
  /** v0.2.8: bosses finished while AWAKENED (MASTERPIECE). */
  masterpieceCount: number;
  /** v0.2.8: home island indices left fully painted by a MASTERPIECE (their home stays at vibrance 1.0). */
  paintedHomes: number[];
  /** v0.3.0 run loot: item stacks (kept through banking, lost on death) and timed buffs (seconds left). */
  items: Record<string, number>;
  buffs: { id: string; t: number }[];
  /** v0.3.6: HP when last saved (numeric scale); null = full. */
  hp: number | null;
  /** v0.3.6 run stat: mid-air jumps (future achievements). */
  doubleJumps: number;
  /** v0.3.7: route chosen at each milestone boss (key = boss island index). */
  routes: Record<string, RouteKind>;
  /** v0.3.7 TINTED: current level (reset on death), highest ever reached (future achievements), boss islands whose elevator is lit / ridden. */
  tinted: number;
  tintedBest: number;
  litElevators: number[];
  riddenElevators: number[];
  /** v0.3.9: the hero this save was last played with (older saves migrate to the swordsman). */
  hero: 'swordsman' | 'gunslinger';
  /** v0.3.11: islands cleared this run (run tempo: +1.5% attack speed each). */
  runCleared?: number;
  /** v0.3.11 permanent meta: banked XP left over when a run ends (saved for permanent unlocks), runs started, deepest island. */
  metaXp?: number;
  runs?: number;
  bestIsland?: number;
  /** v0.4.1 permanent unlocks / traits / achievements / Index discoveries (kept across runs; wiped only by RESET ALL SAVE DATA). */
  meta?: MetaData;
}

export const ISLAND_SAVE_KEY = 'chromawake_islands_v1';
export const DEFAULT_SEED = 1337;

export function freshSave(seed = DEFAULT_SEED): IslandSaveData {
  return { v: 2, seed, banked: 0, upgrades: zeroLevels(), homeIndex: 0, homeTier: 0, bossesDefeated: 0, chests: [], masterpieceCount: 0, paintedHomes: [], items: {}, buffs: [], hp: null, doubleJumps: 0, routes: {}, tinted: 0, tintedBest: 0, litElevators: [], riddenElevators: [], hero: 'swordsman', runCleared: 0, metaXp: 0, runs: 0, bestIsland: 0, meta: freshMeta() };
}

/** Old heart-scale value -> numeric HP. */
export const HEARTS_TO_HP = 10;

export function loadIslandSave(): IslandSaveData {
  try {
    const raw = window.localStorage.getItem(ISLAND_SAVE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<IslandSaveData>;
      const f = freshSave(typeof p.seed === 'number' ? p.seed : DEFAULT_SEED);
      const up = (p.upgrades ?? {}) as Partial<Record<UpgradeId, number>>;
      for (const u of UPGRADES) f.upgrades[u.id] = Math.max(0, Math.min(u.costs.length, Math.floor(up[u.id] ?? 0)));
      f.banked = Math.max(0, Math.floor(p.banked ?? 0));
      f.homeIndex = Math.max(0, Math.floor(p.homeIndex ?? 0));
      f.homeTier = Math.max(0, Math.floor(p.homeTier ?? 0));
      f.bossesDefeated = Math.max(0, Math.floor(p.bossesDefeated ?? 0));
      f.chests = Array.isArray(p.chests) ? p.chests.filter((c): c is string => typeof c === 'string') : [];
      f.masterpieceCount = Math.max(0, Math.floor(p.masterpieceCount ?? 0));
      f.paintedHomes = Array.isArray(p.paintedHomes) ? [...new Set(p.paintedHomes.filter((c): c is number => Number.isInteger(c) && c >= 0))] : [];
      if (p.items && typeof p.items === 'object') for (const [k, v] of Object.entries(p.items)) if (typeof v === 'number' && v > 0) f.items[k] = Math.floor(v);
      // v0.3.6 migration: v1 stored heart values (hp, if present) -> x10; v2 is already numeric.
      const ver = typeof p.v === 'number' ? p.v : 1;
      const rawHp = (p as { hp?: unknown }).hp;
      if (typeof rawHp === 'number' && rawHp > 0) f.hp = Math.round(ver < 2 ? rawHp * HEARTS_TO_HP : rawHp);
      f.doubleJumps = Math.max(0, Math.floor((p as { doubleJumps?: number }).doubleJumps ?? 0));
      // v0.3.7 migration: older saves have no routes (bands behind home default to 'normal'; the fork is offered at home) and TINTED 0.
      const kinds = ['normal', 'cache', 'shrine', 'gilded', 'umber'];
      if (p.routes && typeof p.routes === 'object') for (const [k, v] of Object.entries(p.routes)) if (kinds.includes(v as string) && /^\d+$/.test(k)) f.routes[k] = v as RouteKind;
      f.tinted = Math.max(0, Math.floor((p as { tinted?: number }).tinted ?? 0));
      f.tintedBest = Math.max(f.tinted, Math.floor((p as { tintedBest?: number }).tintedBest ?? 0));
      const ints = (a: unknown): number[] => (Array.isArray(a) ? [...new Set(a.filter((c): c is number => Number.isInteger(c) && c > 0))] : []);
      f.litElevators = ints(p.litElevators);
      f.riddenElevators = ints(p.riddenElevators);
      // v0.3.9 migration: saves from before SPLATTER JACK have no hero -> the swordsman.
      f.hero = (p as { hero?: unknown }).hero === 'gunslinger' ? 'gunslinger' : 'swordsman';
      // v0.3.11 run tempo + permanent meta (older saves start at 0).
      const nn = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);
      f.runCleared = nn(p.runCleared);
      f.metaXp = nn(p.metaXp);
      f.runs = nn(p.runs);
      f.bestIsland = nn(p.bestIsland);
      // v0.4.1 migration: saves before meta progression get an empty meta block (metaXp / runs / bests / the run itself untouched).
      f.meta = parseMeta((p as { meta?: unknown }).meta);
      for (const k of Object.keys(f.items)) if (!f.meta.seenItems.includes(k)) f.meta.seenItems.push(k);
      if (Array.isArray(p.buffs)) f.buffs = p.buffs.filter((b) => b && typeof b.id === 'string' && typeof b.t === 'number' && b.t > 0).map((b) => ({ id: b.id, t: b.t }));
      return f;
    }
  } catch {
    // corrupt / unavailable storage: start fresh
  }
  return freshSave();
}

export function saveIslandSave(s: IslandSaveData): void {
  try {
    window.localStorage.setItem(ISLAND_SAVE_KEY, JSON.stringify(s));
  } catch {
    // storage unavailable (private mode); progress lives for this session only
  }
}

export function clearIslandSave(): void {
  try {
    window.localStorage.removeItem(ISLAND_SAVE_KEY);
  } catch {
    // ignore
  }
}

export function upgradeCost(s: IslandSaveData, id: UpgradeId): number | null {
  const def = UPGRADES.find((u) => u.id === id)!;
  const lvl = s.upgrades[id];
  return lvl >= def.costs.length ? null : def.costs[lvl];
}

/** Spend banked XP on the next tier. Returns false if maxed or unaffordable. */
export function buyUpgrade(s: IslandSaveData, id: UpgradeId): boolean {
  const cost = upgradeCost(s, id);
  if (cost === null || s.banked < cost) return false;
  s.banked -= cost;
  s.upgrades[id] += 1;
  return true;
}

/** Write upgrade levels onto the player (absolute, so calling it again is harmless). Move speed / leap are written by the game (items soft-cap them). */
export function applyUpgrades(player: Player3D, lv: UpgradeLevels, refillHp: boolean): void {
  const b = player.boons;
  b.chargeRateMult = CHARGE_RATE[lv.charge];
  b.dashCooldownMult = COOLDOWN_MULT[lv.cooldown] * TIDAL_COOLDOWN[lv.tidal_dash];
  b.chargedDistMult = DIST_MULT[lv.distance];
  b.dashDamages = lv.tidal_dash > 0;
  b.damageMult = EDGE_DAMAGE[lv.crimson_edge];
  b.slashRangeMult = EDGE_RANGE[lv.crimson_edge];
  b.shieldThreshold = Math.max(4, PLAYER_CONFIG.shieldComboThreshold - SHIELD_HITS_LESS[lv.living_pigment]);
  const newMax = PLAYER_CONFIG.maxHp + lv.maxHp * HEARTS_TO_HP + player.bonusMaxHp;
  const gained = newMax - player.maxHp;
  player.maxHp = newMax;
  player.hp = refillHp ? newMax : Math.min(newMax, player.hp + Math.max(0, gained));
}
