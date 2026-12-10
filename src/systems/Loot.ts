// v0.3.0 loot: Risk-of-Rain-style stacking items (rarity tiers, on-hit / on-kill procs with proc coefficients),
// timed buffs, chest rolls, and the stat aggregation that upgrades + items + buffs feed into. Pure data + maths;
// the game (Game3D) owns the proc execution, missiles and visuals.
import {
  ATK_SPEED_MULT,
  BASE_CRIT_CHANCE,
  BASE_CRIT_MULT,
  CRIT_CHANCE_ADD,
  CRIT_DAMAGE_ADD,
  DAMAGE_MULT,
  MAGNET_ADD,
  type IslandSaveData,
} from './IslandSave';

export type Rarity = 'common' | 'uncommon' | 'legendary';
export const RARITY_COLORS: Record<Rarity | 'buff', string> = { common: '#f4f1ea', uncommon: '#62e06a', legendary: '#ff4d4d', buff: '#ffd36b' };
export const RARITY_NAMES: Record<Rarity, string> = { common: 'COMMON', uncommon: 'UNCOMMON', legendary: 'LEGENDARY' };

export type ItemId =
  | 'glint_lens'
  | 'linseed_oil'
  | 'ochre_tonic'
  | 'splatter_brush'
  | 'patrons_coin'
  | 'sable_brush'
  | 'wayward_comet'
  | 'wet_on_wet'
  | 'prism_shard'
  | 'wake_of_colour'
  | 'undying_hue';
export type BuffId = 'frenzy_varnish' | 'gilt_rush';

export interface ItemDef {
  id: ItemId;
  name: string;
  rarity: Rarity;
  /** One-line pickup description. */
  desc: string;
  /** How a stack adds up (for the report / tooltips). */
  stacking: string;
  /** Two-letter glyph for the HUD chip until Tim's icons exist. */
  glyph: string;
}
export interface BuffDef {
  id: BuffId;
  name: string;
  desc: string;
  seconds: number;
  glyph: string;
}

export const ITEMS: ItemDef[] = [
  { id: 'glint_lens', name: 'GLINT LENS', rarity: 'common', desc: '+10% critical hit chance', stacking: 'linear +10% crit chance per stack', glyph: 'GL' },
  { id: 'linseed_oil', name: 'LINSEED OIL', rarity: 'common', desc: '+12% attack speed', stacking: 'linear +12% attack speed per stack', glyph: 'LO' },
  { id: 'ochre_tonic', name: 'OCHRE TONIC', rarity: 'common', desc: 'Kills may restore 1 heart', stacking: 'hyperbolic heal chance 1-1/(1+0.10n) on kill', glyph: 'OT' },
  { id: 'splatter_brush', name: 'SPLATTER BRUSH', rarity: 'common', desc: 'Hits may splash paint on nearby foes', stacking: '15% on hit; splash 50% dmg +50% per extra stack, 2.5 m (coef 0.3)', glyph: 'SB' },
  { id: 'patrons_coin', name: "PATRON'S COIN", rarity: 'common', desc: '+15% XP from kills', stacking: 'linear +15% kill XP per stack', glyph: 'PC' },
  { id: 'sable_brush', name: 'SABLE BRUSH', rarity: 'uncommon', desc: '+35% critical damage', stacking: 'linear +35% crit damage per stack', glyph: 'SA' },
  { id: 'wayward_comet', name: 'WAYWARD COMET', rarity: 'uncommon', desc: 'Kills may launch a homing paint missile', stacking: 'linear 5% per stack on kill (cap 100%); 300% dmg (coef 0.5)', glyph: 'WC' },
  { id: 'wet_on_wet', name: 'WET-ON-WET', rarity: 'uncommon', desc: 'Dashes leave a burning paint trail', stacking: 'trail 2 s; 60% dmg per tick per stack (coef 0.2)', glyph: 'WW' },
  { id: 'prism_shard', name: 'PRISM SHARD', rarity: 'uncommon', desc: 'Crits may fire a homing missile', stacking: 'hyperbolic 1-1/(1+0.25n) on crit; 200% dmg (coef 0.5)', glyph: 'PS' },
  { id: 'wake_of_colour', name: 'WAKE OF COLOUR', rarity: 'legendary', desc: 'Kills burst in a wave of colour', stacking: '3.5 m burst 150% dmg +100% per extra stack (coef 0.5)', glyph: 'WK' },
  { id: 'undying_hue', name: 'UNDYING HUE', rarity: 'legendary', desc: 'Cheat death once (consumed)', stacking: 'one revive per stack, consumed', glyph: 'UH' },
];
export const BUFFS: BuffDef[] = [
  { id: 'frenzy_varnish', name: 'FRENZY VARNISH', desc: 'Double attack speed for 20 s', seconds: 20, glyph: 'FV' },
  { id: 'gilt_rush', name: 'GILT RUSH', desc: '+50% XP for 30 s', seconds: 30, glyph: 'GR' },
];
export const itemDef = (id: string): ItemDef | undefined => ITEMS.find((d) => d.id === id);
export const buffDef = (id: string): BuffDef | undefined => BUFFS.find((d) => d.id === id);

/** Proc coefficients: chance-based effects triggered by a proc hit are multiplied by its coefficient (< 1: chains die out). */
export const PROC_COEF = { player: 1, missile: 0.5, splash: 0.3, trail: 0.2, wake: 0.5 } as const;
/** Hard cap on proc chain depth on top of the coefficients. */
export const MAX_PROC_DEPTH = 4;
export const MISSILE_DAMAGE = { comet: 3.0, prism: 2.0 } as const;

export const hyper = (n: number, k: number): number => (n <= 0 ? 0 : 1 - 1 / (1 + k * n));

export type ChestKind = 'small' | 'large' | 'free' | 'secret';
/** Rarity weights (common / uncommon / legendary) by chest kind and luck level (0..3). Base small: 79 / 20 / 1. */
export function rarityWeights(kind: ChestKind, luck: number): [number, number, number] {
  const L = Math.max(0, Math.min(3, luck));
  if (kind === 'large') return [0, 80 - 5 * L, 20 + 5 * L];
  return [79 - 8 * L, 20 + 6 * L, 1 + 2 * L];
}
export function rollRarity(kind: ChestKind, luck: number, rnd: () => number): Rarity {
  const w = rarityWeights(kind, luck);
  const t = rnd() * (w[0] + w[1] + w[2]);
  return t < w[0] ? 'common' : t < w[0] + w[1] ? 'uncommon' : 'legendary';
}
/** Draw one item from a rarity's pool (chests pre-roll their rarity at spawn; see presetRarity). */
export function itemFromRarity(rar: Rarity, rnd: () => number): ItemDef {
  const pool = ITEMS.filter((d) => d.rarity === rar);
  return pool[Math.floor(rnd() * pool.length) % pool.length];
}
/** Deterministic per (seed, chest id, luck) rarity roll, so a chest shows the same rarity model across reloads. */
export function presetRarity(kind: ChestKind, luck: number, seed: number, id: string): Rarity {
  let h = (seed | 0) ^ 0x2545f491;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  const u = (h >>> 0) / 4294967296;
  return rollRarity(kind, luck, () => u);
}
export function rollItem(kind: ChestKind, luck: number, rnd: () => number): ItemDef {
  const rar = rollRarity(kind, luck, rnd);
  const pool = ITEMS.filter((d) => d.rarity === rar);
  return pool[Math.floor(rnd() * pool.length) % pool.length];
}
/**
 * v0.3.0 Tim's item icons (assets/ui/icons/<family>_<rarity>.png, rim baked in, badge zone x>=86 y>=100 kept empty).
 * Items without an icon fall back to a placeholder chip with a rarity rim.
 */
export const ITEM_ICONS: Partial<Record<string, string>> = {
  glint_lens: 'crit_chance_common',
  linseed_oil: 'attack_speed_common',
  sable_brush: 'crit_damage_uncommon',
  wayward_comet: 'homing_missile_uncommon',
  // v0.3.1: Tim's remaining 9 icons (buffs use a round clock frame with transparent corners).
  ochre_tonic: 'ochre_tonic_common',
  splatter_brush: 'splatter_brush_common',
  patrons_coin: 'patrons_coin_common',
  wet_on_wet: 'wet_on_wet_uncommon',
  prism_shard: 'prism_shard_uncommon',
  wake_of_colour: 'wake_of_colour_legendary',
  undying_hue: 'undying_hue_legendary',
  frenzy_varnish: 'frenzy_varnish_buff',
  gilt_rush: 'gilt_rush_buff',
};
export const iconUrl = (name: string): string => `assets/ui/icons/${name}.png`;
/** Breaking a crate grants a random timed buff with this chance (rarer free pickup). */
export const crateBuffChance = (luck: number): number => 0.08 + 0.04 * Math.max(0, Math.min(3, luck));

export interface CombatStats {
  damageMult: number;
  atkSpeed: number;
  critChance: number;
  critMult: number;
  xpMult: number;
  magnet: number;
  luck: number;
}

/** Islands combat stats from shrine upgrades + item stacks + active buffs. */
export function combatStats(save: IslandSaveData): CombatStats {
  const n = (id: ItemId) => save.items[id] ?? 0;
  const u = save.upgrades;
  const buff = (id: BuffId) => save.buffs.some((b) => b.id === id && b.t > 0);
  return {
    damageMult: DAMAGE_MULT[u.damage] ?? 1,
    atkSpeed: (ATK_SPEED_MULT[u.atkSpeed] ?? 1) * (1 + 0.12 * n('linseed_oil')) * (buff('frenzy_varnish') ? 2 : 1),
    critChance: Math.min(1, BASE_CRIT_CHANCE + (CRIT_CHANCE_ADD[u.critChance] ?? 0) + 0.1 * n('glint_lens')),
    critMult: BASE_CRIT_MULT + (CRIT_DAMAGE_ADD[u.critDamage] ?? 0) + 0.35 * n('sable_brush'),
    xpMult: (1 + 0.15 * n('patrons_coin')) * (buff('gilt_rush') ? 1.5 : 1),
    magnet: MAGNET_ADD[u.magnet] ?? 0,
    luck: u.luck,
  };
}

/** Item drop odds per chest kind at a luck level, as percentages per item (for the report / tests). */
export function itemOdds(kind: ChestKind, luck: number): Record<string, number> {
  const w = rarityWeights(kind, luck);
  const tot = w[0] + w[1] + w[2];
  const out: Record<string, number> = {};
  const rw: Record<Rarity, number> = { common: w[0] / tot, uncommon: w[1] / tot, legendary: w[2] / tot };
  for (const r of ['common', 'uncommon', 'legendary'] as Rarity[]) {
    const pool = ITEMS.filter((d) => d.rarity === r);
    for (const d of pool) out[d.id] = Number(((rw[r] / pool.length) * 100).toFixed(2));
  }
  return out;
}
