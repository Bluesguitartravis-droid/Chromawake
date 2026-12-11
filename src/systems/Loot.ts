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
  GALE_JUMP,
  GALE_SPEED,
  MAGNET_ADD,
  zeroLevels,
  type UpgradeLevels,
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
  | 'undying_hue'
  // v0.3.4
  | 'rigger_bristle'
  | 'turpentine_flask'
  | 'gesso_coat'
  | 'madder_stain'
  | 'drybrush_flurry'
  | 'masterstroke'
  // v0.3.6
  | 'topcoat_glaze'
  | 'underpainting'
  | 'turncoat_pigment'
  | 'updraft_quill'
  | 'still_life'
  | 'muse_familiar'
  // v0.3.6 swordsman attack upgrades (large chests / rare Arena pick only)
  | 'stormstroke'
  | 'impasto_slam'
  | 'crosshatch'
  | 'sweeping_stroke'
  | 'paint_vortex'
  // v0.3.9 SPLATTER JACK attack upgrades
  | 'shroud_roll'
  | 'carom_glaze'
  | 'pooling_rounds'
  | 'saturation_point'
  // v0.4.1 META pool items (bought with Meta XP) + ACHIEVEMENT reward items: locked out of every drop pool until unlocked
  | 'crimson_chain'
  | 'vampiric_pigment'
  | 'tremor_sole'
  | 'golden_easel'
  | 'quickdry_varnish'
  | 'cloud_brush'
  | 'slipstream_ink'
  | 'gilt_frame'
  | 'tint_well'
  | 'halo_varnish'
  | 'spectrum_core';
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
  /** v0.3.4: the total effect of n stacks, shown under the description in the pause inventory. */
  now?: (n: number) => string;
  /** v0.3.6: 'attack' = a hero core-move upgrade (never in the normal chest pools; large chests / rare Arena pick). */
  kind?: 'attack';
  /** v0.3.6: hero an attack upgrade belongs to (gunslinger hook: his roll upgrades slot in here once he exists). */
  hero?: HeroId;
}
/** v0.3.6 heroes; v0.3.9 builds the gunslinger, SPLATTER JACK. The game passes its current hero (CURRENT_HERO = default). */
export type HeroId = 'swordsman' | 'gunslinger';
export const CURRENT_HERO: HeroId = 'swordsman';
export const HEROES: Record<HeroId, { name: string; role: string; abilities: string[] }> = {
  swordsman: { name: 'THE HUEKEEPER', role: 'Swordsman: close-in blade, charged dash', abilities: ['X / RT  STRIKE: a sweeping slash', 'B  DASH: hold to charge a longer dash', 'Y  HUNTING STROKE: homing dash through 3 foes (5 s)'] },
  gunslinger: { name: 'SPLATTER JACK', role: 'Gunslinger: twin brush-pistols, aim with the right stick', abilities: ['R-STICK / RT  FIRE: alternating paint bolts', 'B  ROLL: 4 m dodge, invulnerable the whole roll', 'Y  RAPID FIRE: x1.6 fire rate for 5 s (7 s)'] },
};
export interface BuffDef {
  id: BuffId;
  name: string;
  desc: string;
  seconds: number;
  glyph: string;
}

/** v0.3.4 numbers (single source for the item text, the maths and the tests). */
export const RIGGER_ATK = 0.05;
export const TURPS_MOVE = 0.05;
export const FLURRY_MOVE = 0.25;
export const FLURRY_SECS = 3;
export const GESSO_SECS = 30;
export const STAIN_TICK = 0.2;
export const STAIN_SECS = 4;
export const STAIN_STEP = 0.5;
/** Movement speed: raw (upgrades x items x flurry) is linear up to x1.5, 40% efficient beyond, and never above x1.8. */
export const MOVE_SOFT = 1.5;
export const MOVE_HARD = 1.8;
/** Attack speed ceiling (all sources, FRENZY VARNISH included) so the swing animation and cooldown stay sane. */
/** v0.3.11: no hard cap. Up to x2 attack speed counts in full; past that it keeps growing with smooth log diminishing returns (never flat). */
export const ATK_SPEED_SOFT = 2;
export const softCapAtk = (raw: number): number => (raw <= ATK_SPEED_SOFT ? raw : ATK_SPEED_SOFT + ATK_SPEED_SOFT * Math.log(1 + (raw - ATK_SPEED_SOFT) / ATK_SPEED_SOFT));
/** Legacy name kept for tests/docs: the old x4 hard cap is gone. */
export const ATK_SPEED_CAP = Infinity;
export const softCapMove = (raw: number): number => (raw <= MOVE_SOFT ? raw : Math.min(MOVE_HARD, MOVE_SOFT + (raw - MOVE_SOFT) * 0.4));
export const gessoSeconds = (n: number): number => GESSO_SECS / (1 + 0.5 * Math.max(0, n - 1));
const ordinal = (k: number): string => `${k}${k === 2 ? 'nd' : k === 3 ? 'rd' : 'th'}`;
/** v0.3.6 numbers. HP: 1 old heart = 10 HP. */
export const HP_PER_HEART = 10;
export const GLAZE_FRAC = 0.2; // overshield cap: 20% of max HP per stack
export const GLAZE_DELAY = 4; // seconds without taking damage before it regenerates
export const GLAZE_REGEN = 0.25; // of the cap per second
export const UNDERPAINT_HP = 10;
export const TURNCOAT_SECS = 10;
export const turncoatChance = (n: number): number => (n <= 0 ? 0 : Math.min(0.3, 0.1 + 0.05 * (n - 1)));
export const QUILL_JUMP = 0.9; // mid-air jump velocity vs a ground jump
export const STILL_DELAY = 1.0;
export const STILL_HPS = 2; // HP per second per stack
export const STILL_TICK = 0.5;
export const FAMILIAR_DMG = 1.0; // x base hit per stack
export const FAMILIAR_CD = 0.4;
export const STORM_CHANCE = 0.5;
export const STORM_DMG = 0.8;
export const STORM_RANGE = 6;
export const STORM_JUMP = 4.5;
export const stormJumps = (n: number): number => 2 + 2 * n; // targets hit: 4 at 1 stack, +2 per stack
export const IMPASTO_DMG = 1.2;
export const IMPASTO_R = 3;
export const CROSS_MULT = 2;
export const CROSS_SECS = 3;
export const SWEEP_WINDOW = 0.35;
export const SWEEP_MULT = 1.5;
export const VORTEX_EVERY = 4;
export const VORTEX_SECS = 2;
export const VORTEX_R = 3;
export const VORTEX_PULL = 2.5;
export const VORTEX_TICK = 0.25; // x base hit per 0.5 s tick per stack
/** Chance a large-chest drop (or one Arena pick card from wave 3 on) is a hero attack upgrade instead. */
export const ATTACK_DROP_LARGE = 0.3;
export const ATTACK_ARENA_CHANCE = 0.12;
/** v0.3.6 alt ability (third face button). Long term unlocked by meta-progression; for now one flag equips it. */
export const ALT_ABILITY_EQUIPPED = true;
export const ALT_ABILITIES: Record<HeroId, { id: string; name: string; cooldown: number; built: boolean }> = {
  swordsman: { id: 'homing_dash', name: 'HUNTING STROKE', cooldown: 5, built: true },
  gunslinger: { id: 'rapid_fire', name: 'RAPID FIRE', cooldown: 7, built: true }, // v0.3.9: x1.6 fire rate for 5 s, 7 s cooldown
};
/** v0.4.1 alt cooldowns by alt id + PRISM PARRY / PIGMENT GRENADE numbers. */
export const ALT_CDS: Record<string, number> = { homing_dash: 5, rapid_fire: 7, prism_parry: 6, pigment_grenade: 6 };
export const PARRY_WINDOW = 0.45;
export const PARRY_INVULN = 1.0;
export const PARRY_DMG = 3.0;
export const PARRY_R = 4.5;
export const GRENADE_RANGE = 7;
export const GRENADE_FLIGHT = 0.55;
export const GRENADE_R = 3.2;
export const GRENADE_DMG = 2.5;
export const GRENADE_SLOW_SECS = 3.5;
export const HOMING_TARGETS = 3;
export const HOMING_RANGE = 9;
export const HOMING_CHAIN = 7;
export const HOMING_DMG = 1.5;
/** v0.3.9 SPLATTER JACK attack upgrade numbers. */
export const CAROM_RANGE = 6;
export const CAROM_DMG = 0.7;
export const POOL_CHANCE = 0.25;
export const POOL_R = 2;
export const POOL_SECS = 2.5;
export const POOL_SLOW = 0.45;
export const POOL_MAX = 6;
export const SAT_HITS = 3;
export const SAT_WINDOW = 2;
export const SAT_R = 2.5;
export const SAT_DMG = 1.0;
/** v0.4.1 meta / achievement item numbers. */
export const CHAIN_DMG = 0.6;
export const CHAIN_RANGE = 5;
export const VAMP_HP = 2;
export const TREMOR_R = 3;
export const TREMOR_DMG = 0.8;
export const HALO_SECS = 4;
export const masterstrokeEvery = (n: number): number => Math.max(2, 6 - n);

export const ITEMS: ItemDef[] = [
  { id: 'glint_lens', name: 'GLINT LENS', rarity: 'common', desc: '+10% critical hit chance', stacking: 'linear +10% crit chance per stack', glyph: 'GL', now: (n) => `+${10 * n}% crit chance` },
  { id: 'linseed_oil', name: 'LINSEED OIL', rarity: 'common', desc: '+12% attack speed', stacking: 'linear +12% attack speed per stack', glyph: 'LO', now: (n) => `+${12 * n}% attack speed` },
  { id: 'ochre_tonic', name: 'OCHRE TONIC', rarity: 'common', desc: 'Kills may restore 10 HP', stacking: 'hyperbolic heal chance 1-1/(1+0.10n) on kill', glyph: 'OT', now: (n) => `${Math.round(hyper(n, 0.1) * 100)}% heal chance on kill` },
  { id: 'splatter_brush', name: 'SPLATTER BRUSH', rarity: 'common', desc: 'Hits may splash paint on nearby foes', stacking: '15% on hit; splash 50% dmg +50% per extra stack, 2.5 m (coef 0.3)', glyph: 'SB', now: (n) => `15% on hit, splash ${50 * n}% damage` },
  { id: 'patrons_coin', name: "PATRON'S COIN", rarity: 'common', desc: '+15% XP from kills', stacking: 'linear +15% kill XP per stack', glyph: 'PC', now: (n) => `+${15 * n}% kill XP` },
  { id: 'sable_brush', name: 'SABLE BRUSH', rarity: 'uncommon', desc: '+35% critical damage', stacking: 'linear +35% crit damage per stack', glyph: 'SA', now: (n) => `+${35 * n}% crit damage` },
  { id: 'wayward_comet', name: 'WAYWARD COMET', rarity: 'uncommon', desc: 'Kills may launch a homing paint missile', stacking: 'linear 5% per stack on kill (cap 100%); 300% dmg (coef 0.5)', glyph: 'WC', now: (n) => `${Math.min(100, 5 * n)}% on kill, 300% damage` },
  { id: 'wet_on_wet', name: 'WET-ON-WET', rarity: 'uncommon', desc: 'Dashes leave a burning paint trail', stacking: 'trail 2 s; 60% dmg per tick per stack (coef 0.2)', glyph: 'WW', now: (n) => `trail ticks for ${60 * n}% damage` },
  { id: 'prism_shard', name: 'PRISM SHARD', rarity: 'uncommon', desc: 'Crits may fire a homing missile', stacking: 'hyperbolic 1-1/(1+0.25n) on crit; 200% dmg (coef 0.5)', glyph: 'PS', now: (n) => `${Math.round(hyper(n, 0.25) * 100)}% missile chance on crit` },
  { id: 'wake_of_colour', name: 'WAKE OF COLOUR', rarity: 'legendary', desc: 'Kills burst in a wave of colour', stacking: '3.5 m burst 150% dmg +100% per extra stack (coef 0.5)', glyph: 'WK', now: (n) => `burst ${150 + 100 * (n - 1)}% damage` },
  { id: 'undying_hue', name: 'UNDYING HUE', rarity: 'legendary', desc: 'Cheat death once (consumed)', stacking: 'one revive per stack, consumed', glyph: 'UH', now: (n) => `${n} revive${n > 1 ? 's' : ''} banked` },
  // ---- v0.3.4 ----
  { id: 'rigger_bristle', name: 'RIGGER BRISTLE', rarity: 'common', desc: '+5% attack speed', stacking: `linear +${RIGGER_ATK * 100}% attack speed per stack (adds to LINSEED OIL)`, glyph: 'RB', now: (n) => `+${Math.round(RIGGER_ATK * 100 * n)}% attack speed` },
  { id: 'turpentine_flask', name: 'TURPENTINE FLASK', rarity: 'common', desc: '+5% movement speed', stacking: `linear +${TURPS_MOVE * 100}% move speed per stack; total soft-capped at x${MOVE_SOFT}, hard cap x${MOVE_HARD}`, glyph: 'TF', now: (n) => `+${Math.round(TURPS_MOVE * 100 * n)}% movement speed (soft cap +${(MOVE_SOFT - 1) * 100}%)` },
  { id: 'gesso_coat', name: 'GESSO COAT', rarity: 'common', desc: 'Primes a free colour shield every 30 s when you have none', stacking: `shield recharge ${GESSO_SECS} s / (1 + 0.5 per extra stack)`, glyph: 'GC', now: (n) => `a shield every ${gessoSeconds(n).toFixed(0)} s` },
  { id: 'madder_stain', name: 'MADDER STAIN', rarity: 'uncommon', desc: 'Hits may stain a foe: it bleeds paint for 4 s', stacking: `20% per stack on hit (coef-scaled); ${STAIN_TICK * 100}% of a hit per 0.5 s tick per stack, re-stain refreshes`, glyph: 'MS', now: (n) => `${Math.min(100, 20 * n)}% stain chance, ${Math.round(STAIN_TICK * 100 * n * 8)}% damage over 4 s` },
  { id: 'drybrush_flurry', name: 'DRYBRUSH FLURRY', rarity: 'uncommon', desc: 'Kills grant +25% movement speed for 3 s', stacking: `linear +${FLURRY_MOVE * 100}% move speed per stack for ${FLURRY_SECS} s, refreshed per kill; inside the move-speed soft cap`, glyph: 'DF', now: (n) => `+${Math.round(FLURRY_MOVE * 100 * n)}% move speed for ${FLURRY_SECS} s after a kill` },
  { id: 'masterstroke', name: 'MASTERSTROKE', rarity: 'legendary', desc: 'Every 5th hit you land is a guaranteed critical', stacking: 'every (6 - stacks)th hit, minimum every 2nd', glyph: 'MA', now: (n) => `every ${ordinal(masterstrokeEvery(n))} hit crits` },
  // ---- v0.3.6 ----
  { id: 'topcoat_glaze', name: 'TOPCOAT GLAZE', rarity: 'uncommon', desc: `A glaze overshield (${GLAZE_FRAC * 100}% max HP) absorbs damage first; it regrows after ${GLAZE_DELAY} s unhurt or on any pickup`, stacking: `+${GLAZE_FRAC * 100}% of max HP overshield per stack; regen ${GLAZE_REGEN * 100}% of the cap per s after ${GLAZE_DELAY} s without damage; item / buff / heal pickups refill it`, glyph: 'TG', now: (n) => `overshield ${Math.round(GLAZE_FRAC * 100 * n)}% of max HP` },
  { id: 'underpainting', name: 'UNDERPAINTING', rarity: 'common', desc: `+${UNDERPAINT_HP} max HP`, stacking: `linear +${UNDERPAINT_HP} max HP per stack (healed on pickup)`, glyph: 'UP', now: (n) => `+${UNDERPAINT_HP * n} max HP` },
  { id: 'turncoat_pigment', name: 'TURNCOAT PIGMENT', rarity: 'uncommon', desc: `Slain foes may turn: ${TURNCOAT_SECS} s fighting for you`, stacking: `10% on kill, +5% per extra stack (cap 30%); ally lasts ${TURNCOAT_SECS} s, bosses never turn`, glyph: 'TC', now: (n) => `${Math.round(turncoatChance(n) * 100)}% of kills turn for ${TURNCOAT_SECS} s` },
  { id: 'updraft_quill', name: 'UPDRAFT QUILL', rarity: 'uncommon', desc: 'Jump again in mid-air', stacking: `+1 mid-air jump per stack (${QUILL_JUMP * 100}% of a ground jump)`, glyph: 'UQ', now: (n) => `${n} mid-air jump${n > 1 ? 's' : ''}` },
  { id: 'still_life', name: 'STILL LIFE', rarity: 'common', desc: `Stand still ${STILL_DELAY} s to heal`, stacking: `${STILL_HPS} HP/s per stack after ${STILL_DELAY} s without moving (swinging is fine)`, glyph: 'SL', now: (n) => `${STILL_HPS * n} HP/s while still` },
  { id: 'muse_familiar', name: 'MUSE FAMILIAR', rarity: 'legendary', desc: 'A paint familiar fires homing lasers whenever a heal would overflow your max HP', stacking: `laser ${FAMILIAR_DMG * 100}% damage per stack (coef 0.3), at most one per ${FAMILIAR_CD} s`, glyph: 'MF', now: (n) => `overflow heals fire ${Math.round(FAMILIAR_DMG * 100 * n)}% lasers` },
  // ---- v0.3.6 swordsman ATTACK UPGRADES ----
  { id: 'stormstroke', name: 'STORMSTROKE', rarity: 'uncommon', kind: 'attack', hero: 'swordsman', desc: `Dashes have a ${STORM_CHANCE * 100}% chance to cast chain lightning`, stacking: `${STORM_CHANCE * 100}% per dash; arcs ${STORM_RANGE} m then ${STORM_JUMP} m hops for ${STORM_DMG * 100}% damage; ${stormJumps(1)} targets +2 per extra stack`, glyph: 'ST', now: (n) => `${STORM_CHANCE * 100}% per dash, chains ${stormJumps(n)} foes` },
  { id: 'impasto_slam', name: 'IMPASTO SLAM', rarity: 'uncommon', kind: 'attack', hero: 'swordsman', desc: 'Charged dashes end in a thick paint splash', stacking: `dash charged 50%+: ${IMPASTO_R} m splash, ${IMPASTO_DMG * 100}% damage +60% per extra stack`, glyph: 'IS', now: (n) => `${Math.round((IMPASTO_DMG + 0.6 * (n - 1)) * 100)}% splash at dash end` },
  { id: 'crosshatch', name: 'CROSSHATCH', rarity: 'uncommon', kind: 'attack', hero: 'swordsman', desc: 'Dashing past foes marks them; your next strike on a mark deals double', stacking: `marks within 1.8 m for ${CROSS_SECS} s; x${CROSS_MULT} strike, +0.5x per extra stack`, glyph: 'CH', now: (n) => `marked strikes x${(CROSS_MULT + 0.5 * (n - 1)).toFixed(1)}` },
  { id: 'sweeping_stroke', name: 'SWEEPING STROKE', rarity: 'uncommon', kind: 'attack', hero: 'swordsman', desc: 'A strike right after a dash sweeps all around you', stacking: `strike within ${SWEEP_WINDOW} s of a dash ending: 360 deg arc, +${(SWEEP_MULT - 1) * 100}% damage (+25% per extra stack)`, glyph: 'SW', now: (n) => `dash-strike sweeps for +${Math.round((SWEEP_MULT - 1 + 0.25 * (n - 1)) * 100)}%` },
  { id: 'paint_vortex', name: 'PAINT VORTEX', rarity: 'legendary', kind: 'attack', hero: 'swordsman', desc: `Every ${VORTEX_EVERY}th strike leaves a vortex that drags foes in`, stacking: `${VORTEX_R} m vortex for ${VORTEX_SECS} s, pulls ${VORTEX_PULL} m/s, ${VORTEX_TICK * 100}% damage per 0.5 s tick per stack`, glyph: 'PV', now: (n) => `vortex ticks ${Math.round(VORTEX_TICK * 100 * n)}% for ${VORTEX_SECS} s` },
  // ---- v0.3.9 SPLATTER JACK ATTACK UPGRADES ----
  { id: 'shroud_roll', name: 'SHROUD ROLL', rarity: 'legendary', kind: 'attack', hero: 'gunslinger', desc: 'Rolling shrouds you: foes lose track of you for 3 s (invulnerable 1.5 s); roll cooldown 5 s, a kill while shrouded resets it', stacking: 'shroud 3 s (+0.5 s per extra stack), invulnerable 1.5 s; roll cooldown becomes 5 s while owned', glyph: 'SR', now: (n) => `shroud ${3 + 0.5 * (n - 1)} s per roll` },
  { id: 'carom_glaze', name: 'CAROM GLAZE', rarity: 'uncommon', kind: 'attack', hero: 'gunslinger', desc: 'Bolts ricochet once to a nearby foe', stacking: `bounce to the nearest foe within ${CAROM_RANGE} m for ${CAROM_DMG * 100}% damage (+15% per extra stack)`, glyph: 'CG', now: (n) => `ricochets for ${Math.round((CAROM_DMG + 0.15 * (n - 1)) * 100)}%` },
  { id: 'pooling_rounds', name: 'POOLING ROUNDS', rarity: 'uncommon', kind: 'attack', hero: 'gunslinger', desc: 'Bolts may leave a slowing paint puddle', stacking: `${POOL_CHANCE * 100}% per bolt (coef-scaled), +10% per extra stack; ${POOL_R} m puddle for ${POOL_SECS} s slows foes ${POOL_SLOW * 100}%`, glyph: 'PR', now: (n) => `${Math.round((POOL_CHANCE + 0.1 * (n - 1)) * 100)}% puddle chance` },
  { id: 'saturation_point', name: 'SATURATION POINT', rarity: 'uncommon', kind: 'attack', hero: 'gunslinger', desc: `Every ${SAT_HITS}rd bolt on the same foe pops a paint burst`, stacking: `${SAT_HITS} hits within ${SAT_WINDOW} s: ${SAT_R} m burst for ${SAT_DMG * 100}% damage (+50% per extra stack)`, glyph: 'SP', now: (n) => `bursts for ${Math.round((SAT_DMG + 0.5 * (n - 1)) * 100)}%` },
  // ---- v0.4.1 META POOL ITEMS (Meta XP unlocks) ----
  { id: 'crimson_chain', name: 'CRIMSON CHAIN', rarity: 'uncommon', desc: `Crits arc to a nearby foe for ${CHAIN_DMG * 100}% damage`, stacking: `+${CHAIN_DMG * 100}% of the crit per stack, nearest foe within ${CHAIN_RANGE} m (coef 0.4)`, glyph: 'CC', now: (n) => `crits arc for ${Math.round(CHAIN_DMG * n * 100)}%` },
  { id: 'vampiric_pigment', name: 'VAMPIRIC PIGMENT', rarity: 'uncommon', desc: `Every kill restores ${VAMP_HP} HP`, stacking: `linear +${VAMP_HP} HP per kill per stack`, glyph: 'VP', now: (n) => `+${VAMP_HP * n} HP per kill` },
  { id: 'tremor_sole', name: 'TREMOR SOLE', rarity: 'uncommon', desc: 'Dashes and rolls stamp a damaging shockwave', stacking: `${TREMOR_R} m ring, ${TREMOR_DMG * 100}% dmg +${TREMOR_DMG * 100}% per extra stack (coef 0.5)`, glyph: 'TS', now: (n) => `${Math.round(TREMOR_DMG * n * 100)}% shockwave` },
  { id: 'golden_easel', name: 'GOLDEN EASEL', rarity: 'common', desc: '+20% XP and a wider pickup magnet', stacking: 'linear +20% kill XP and +1.5 m magnet per stack', glyph: 'GE', now: (n) => `+${20 * n}% XP, +${(1.5 * n).toFixed(1)} m magnet` },
  // ---- v0.4.1 ACHIEVEMENT REWARD ITEMS ----
  { id: 'quickdry_varnish', name: 'QUICKDRY VARNISH', rarity: 'common', desc: '+6% attack speed and +6% movement speed', stacking: 'linear +6% attack and move speed per stack', glyph: 'QV', now: (n) => `+${6 * n}% attack / move speed` },
  { id: 'cloud_brush', name: 'CLOUD BRUSH', rarity: 'uncommon', desc: '+1 mid-air jump; hits while airborne deal +20%', stacking: '+1 mid-air jump and +20% airborne damage per stack', glyph: 'CB', now: (n) => `+${n} air jump${n > 1 ? 's' : ''}, +${20 * n}% airborne dmg` },
  { id: 'slipstream_ink', name: 'SLIPSTREAM INK', rarity: 'uncommon', desc: 'Bonus movement speed also boosts your damage', stacking: '+50% of your bonus move speed as damage per stack', glyph: 'SI', now: (n) => `${50 * n}% of bonus speed as damage` },
  { id: 'gilt_frame', name: 'GILT FRAME', rarity: 'legendary', desc: '+35% damage against bosses and GILDED elites', stacking: 'linear +35% vs bosses / elites per stack', glyph: 'GF', now: (n) => `+${35 * n}% vs bosses / elites` },
  { id: 'tint_well', name: 'TINT WELL', rarity: 'uncommon', desc: '+8% damage per TINTED level (at least +8%)', stacking: '+8% per TINTED level (min 1; Arena: per 5 waves) per stack', glyph: 'TW', now: (n) => `+${8 * n}% per TINTED level` },
  { id: 'halo_varnish', name: 'HALO VARNISH', rarity: 'legendary', desc: `Unhurt for ${HALO_SECS} s: +40% damage`, stacking: `+40% damage per stack while you have not been hurt for ${HALO_SECS} s`, glyph: 'HV', now: (n) => `+${40 * n}% when unhurt ${HALO_SECS} s` },
  { id: 'spectrum_core', name: 'SPECTRUM CORE', rarity: 'legendary', desc: 'Alt ability (Y) recharges 35% faster', stacking: 'cooldown / (1 + 0.35 per stack)', glyph: 'SC', now: (n) => `alt cooldown x${(1 / (1 + 0.35 * n)).toFixed(2)}` },
];
export const BUFFS: BuffDef[] = [
  { id: 'frenzy_varnish', name: 'FRENZY VARNISH', desc: 'Double attack speed for 20 s', seconds: 20, glyph: 'FV' },
  { id: 'gilt_rush', name: 'GILT RUSH', desc: '+50% XP for 30 s', seconds: 30, glyph: 'GR' },
];
export const itemDef = (id: string): ItemDef | undefined => ITEMS.find((d) => d.id === id);
export const buffDef = (id: string): BuffDef | undefined => BUFFS.find((d) => d.id === id);

/** Proc coefficients: chance-based effects triggered by a proc hit are multiplied by its coefficient (< 1: chains die out). */
export const PROC_COEF = { player: 1, missile: 0.5, splash: 0.3, trail: 0.2, wake: 0.5, bolt: 0.6 } as const;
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
/** v0.4.1: items locked out of every drop pool (Meta XP / achievement unlocks not yet earned). Game3D syncs this from the save. */
const POOL_LOCKED = new Set<string>();
export function setPoolLocked(ids: Iterable<string>): void {
  POOL_LOCKED.clear();
  for (const id of ids) POOL_LOCKED.add(id);
}
export const poolLocked = (id: string): boolean => POOL_LOCKED.has(id);
export const poolItems = (rar: Rarity): ItemDef[] => ITEMS.filter((d) => d.rarity === rar && d.kind !== 'attack' && !POOL_LOCKED.has(d.id));
/** v0.3.6 hero attack upgrades of a rarity (uncommon = the 'rare' tier); falls back to the hero's whole list. */
export function attackItems(hero: HeroId = CURRENT_HERO, rar?: Rarity): ItemDef[] {
  const all = ITEMS.filter((d) => d.kind === 'attack' && d.hero === hero);
  const p = rar ? all.filter((d) => d.rarity === rar) : all;
  return p.length ? p : all;
}
/**
 * v0.3.10: per-character pools. An item belongs to a hero when it is that hero's attack upgrade; everything else is shared.
 * Every offer / drop source (Arena picks, chests, secret caches, boss and elite drops, route chests) draws through these.
 */
export const itemForHero = (d: ItemDef, hero: HeroId): boolean => d.kind !== 'attack' || d.hero === hero;
/** If `it` is the other hero's attack upgrade, swap it for one of this hero's attack upgrades of the same rarity. */
export function heroItem(it: ItemDef, hero: HeroId, rnd: () => number): ItemDef {
  if (itemForHero(it, hero)) return it;
  const pool = attackItems(hero, it.rarity);
  return pool[Math.floor(rnd() * pool.length) % pool.length];
}
export function itemFromRarity(rar: Rarity, rnd: () => number): ItemDef {
  const pool = poolItems(rar);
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
  const pool = poolItems(rar);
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
  // v0.3.4 PLACEHOLDERS generated by tools/gen-placeholder-icons.py (painterly glyphs, same rim / badge zone); replace with Tim's art.
  rigger_bristle: 'rigger_bristle_common',
  turpentine_flask: 'turpentine_flask_common',
  gesso_coat: 'gesso_coat_common',
  madder_stain: 'madder_stain_uncommon',
  drybrush_flurry: 'drybrush_flurry_uncommon',
  masterstroke: 'masterstroke_legendary',
  // v0.3.6 PLACEHOLDERS (tools/gen-placeholder-icons.py); replace with Tim's art.
  topcoat_glaze: 'topcoat_glaze_uncommon',
  underpainting: 'underpainting_common',
  turncoat_pigment: 'turncoat_pigment_uncommon',
  updraft_quill: 'updraft_quill_uncommon',
  still_life: 'still_life_common',
  muse_familiar: 'muse_familiar_legendary',
  stormstroke: 'stormstroke_uncommon',
  impasto_slam: 'impasto_slam_uncommon',
  crosshatch: 'crosshatch_uncommon',
  sweeping_stroke: 'sweeping_stroke_uncommon',
  paint_vortex: 'paint_vortex_legendary',
};
/** Items whose icon is a generated placeholder until Tim provides art. */
export const PLACEHOLDER_ICON_ITEMS: ItemId[] = ['rigger_bristle', 'turpentine_flask', 'gesso_coat', 'madder_stain', 'drybrush_flurry', 'masterstroke',
  'topcoat_glaze', 'underpainting', 'turncoat_pigment', 'updraft_quill', 'still_life', 'muse_familiar', 'stormstroke', 'impasto_slam', 'crosshatch', 'sweeping_stroke', 'paint_vortex'];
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
  /** v0.3.4: final movement speed / leap multipliers (upgrades x TURPENTINE FLASK x DRYBRUSH FLURRY, soft-capped). */
  moveSpeed: number;
  jump: number;
}

/** What both modes feed in: upgrade levels (shrine purchases / Arena picks), item stacks, timed buffs. */
export interface LootSource {
  upgrades: UpgradeLevels;
  items: Record<string, number>;
  buffs: { id: string; t: number }[];
}
/** A mode's loot store: the Islands save, or the Arena run (v0.3.4: upgrade levels live here too). */
export type LootStore = LootSource;
export const emptyLoot = (): LootStore => ({ upgrades: zeroLevels(), items: {}, buffs: [] });
export interface CombatOpts {
  /** Crit chance before upgrades/items (Islands 5%, Arena 0). */
  baseCrit?: number;
  /** Extra move speed fraction from DRYBRUSH FLURRY while its timer runs. */
  moveBurst?: number;
  /** v0.3.11 run tempo: extra attack-speed fraction earned this run. */
  tempo?: number;
  /** v0.4.1 permanent meta trait: starting move speed multiplier (applied before the soft cap). */
  metaMove?: number;
}

/** Combat stats from upgrades + item stacks + active buffs: the same maths in Arena and Islands. */
export function combatStats(src: LootSource, opts: CombatOpts = {}): CombatStats {
  const n = (id: ItemId) => src.items[id] ?? 0;
  const u = src.upgrades;
  const buff = (id: BuffId) => src.buffs.some((b) => b.id === id && b.t > 0);
  const rawMove = (GALE_SPEED[u.gale_stride] ?? 1) * (1 + TURPS_MOVE * n('turpentine_flask') + 0.06 * n('quickdry_varnish') + (opts.moveBurst ?? 0)) * (opts.metaMove ?? 1);
  return {
    damageMult: DAMAGE_MULT[u.damage] ?? 1,
    atkSpeed: softCapAtk((ATK_SPEED_MULT[u.atkSpeed] ?? 1) * (1 + 0.12 * n('linseed_oil') + RIGGER_ATK * n('rigger_bristle') + 0.06 * n('quickdry_varnish') + (opts.tempo ?? 0)) * (buff('frenzy_varnish') ? 2 : 1)),
    critChance: Math.min(1, (opts.baseCrit ?? BASE_CRIT_CHANCE) + (CRIT_CHANCE_ADD[u.critChance] ?? 0) + 0.1 * n('glint_lens')),
    critMult: BASE_CRIT_MULT + (CRIT_DAMAGE_ADD[u.critDamage] ?? 0) + 0.35 * n('sable_brush'),
    xpMult: (1 + 0.15 * n('patrons_coin') + 0.2 * n('golden_easel')) * (buff('gilt_rush') ? 1.5 : 1),
    magnet: (MAGNET_ADD[u.magnet] ?? 0) + 1.5 * n('golden_easel'),
    luck: u.luck,
    moveSpeed: softCapMove(rawMove),
    jump: GALE_JUMP[u.gale_stride] ?? 1,
  };
}

/** v0.3.4 FORTUNE'S HUE for boss / elite drops: at luck 3 it moves 18% of the total odds off common (3/4 to uncommon, 1/4 to legendary), then 12% off uncommon to legendary. */
export function luckShift(w: [number, number, number], luck: number): [number, number, number] {
  const L = Math.max(0, Math.min(3, luck));
  const t = w[0] + w[1] + w[2];
  const a: [number, number, number] = [w[0], w[1], w[2]];
  const take = Math.min(a[0], 0.06 * L * t);
  a[0] -= take;
  a[1] += take * 0.75;
  a[2] += take * 0.25;
  const take2 = Math.min(a[1], 0.04 * L * t);
  a[1] -= take2;
  a[2] += take2;
  return a;
}

/** Item drop odds per chest kind at a luck level, as percentages per item (for the report / tests). */
export function itemOdds(kind: ChestKind, luck: number): Record<string, number> {
  const w = rarityWeights(kind, luck);
  const tot = w[0] + w[1] + w[2];
  const out: Record<string, number> = {};
  const rw: Record<Rarity, number> = { common: w[0] / tot, uncommon: w[1] / tot, legendary: w[2] / tot };
  for (const r of ['common', 'uncommon', 'legendary'] as Rarity[]) {
    const pool = poolItems(r);
    for (const d of pool) out[d.id] = Number(((rw[r] / pool.length) * 100).toFixed(2));
  }
  return out;
}
