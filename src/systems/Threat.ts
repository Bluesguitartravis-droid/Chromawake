/**
 * v0.3.0 difficulty: per-wave (arena) / per-island scaling, combo-tier threat, GILDED elites and random bosses.
 * Pure functions + tables so the headless suite and the scripted-bot sim can read the exact curves.
 */
import type { Rarity } from './Loot';

export interface WaveThreat {
  /** enemy HP multiplier */
  hp: number;
  /** hearts per hit */
  damage: number;
  /** movement speed multiplier */
  speed: number;
  /** attack-recovery multiplier (cooldowns tick this much faster) */
  attackRate: number;
  /** max enemies alive at once */
  maxAlive: number;
  /** seconds between queued spawns */
  spawnGap: number;
  /** extra hits needed to charge the shield (fewer free blocks later) */
  shieldExtra: number;
}

/** Arena curve. Old v0.2.x: HP 1 + 0.14(w-1), damage 1, speed / attack 1, 6 alive, shield threshold fixed. */
/** Debug / sim only: legacy=true restores the v0.2.x arena curve (for before/after bot numbers). */
export const THREAT_OPTS = { legacy: false };

export function arenaThreat(wave: number): WaveThreat {
  const w = Math.max(1, wave) - 1;
  if (THREAT_OPTS.legacy) return { hp: 1 + 0.14 * w, damage: 1, speed: 1, attackRate: 1, maxAlive: 6, spawnGap: Math.max(0.95, 2.0 - wave * 0.12), shieldExtra: 0 };
  const r = Math.max(0, wave - 4); // waves 1-4 stay at v0.2.x speed / attack / crowd
  return {
    hp: 1 + 0.16 * w + 0.006 * w * w,
    damage: 1 + (wave >= 10 ? 1 : 0) + (wave >= 20 ? 1 : 0),
    speed: Math.min(1.4, 1 + 0.02 * r),
    attackRate: Math.min(1.7, 1 + 0.04 * r),
    maxAlive: Math.min(10, 6 + Math.floor(r / 4)),
    spawnGap: Math.max(0.6, 2.0 - wave * 0.12),
    shieldExtra: Math.floor(r / 5),
  };
}

/** Islands curve: islands 1-4 keep the v0.2.x numbers (friendly start); it steepens from island 5. */
export function islandThreat(index: number): { hpScale: number; damage: number; count: number; speed: number; attackRate: number } {
  const d = Math.max(1, index);
  const over = Math.max(0, d - 4);
  return {
    hpScale: 1 + 0.12 * (d - 1) + 0.006 * over * over,
    damage: 1 + Math.floor(d / 8),
    count: Math.min(8, 2 + Math.floor(d / 3)),
    speed: Math.min(1.35, 1 + 0.02 * over),
    attackRate: Math.min(1.5, 1 + 0.03 * over),
  };
}

/** Combo / vibrance tier threat (tier 0 BLEACHED .. 4 AWAKENED): a hot streak makes the world push back. */
export const TIER_THREAT = {
  speed: [1, 1.02, 1.04, 1.07, 1.1],
  attackRate: [1, 1.03, 1.06, 1.1, 1.15],
  /** extra arena spawns as a fraction of the wave queue, added when the wave starts */
  spawnExtra: [0, 0, 0.1, 0.15, 0.25],
};

/** Elite chance per roll by tier (~5% BLEACHED to ~35% AWAKENED). */
export const ELITE_CHANCE = [0.05, 0.1, 0.17, 0.26, 0.35];
/** Random-boss chance per wave / island by tier (0% BLEACHED to 5% AWAKENED). */
export const RANDOM_BOSS_CHANCE = [0, 0.005, 0.015, 0.03, 0.05];
export const RANDOM_BOSS_MIN_WAVE = 6;
export const RANDOM_BOSS_MIN_ISLAND = 4;
/** Waves / islands between any two bosses (milestone bosses count too). */
export const BOSS_COOLDOWN = 4;
/** Arena: guaranteed GILDED elite on these waves (and every 4th after 8). */
export const guaranteedEliteWave = (w: number): boolean => w === 5 || (w >= 8 && (w - 8) % 4 === 0);
/** Arena: elite rolls per wave (more slots later). */
export const eliteRolls = (w: number): number => (w < 3 ? 0 : 1 + Math.floor(w / 8));
/** Islands: elite rolls per island (none on islands 1-2). */
export const islandEliteRolls = (d: number): number => (d < 3 ? 0 : d < 10 ? 1 : 2);

export const clampTier = (t: number): number => Math.max(0, Math.min(4, Math.round(t)));

/** Arena random boss allowed this wave? lastBoss = wave of the previous boss (or -99). */
export function arenaBossAllowed(wave: number, lastBoss: number): boolean {
  return wave >= RANDOM_BOSS_MIN_WAVE && wave - lastBoss >= BOSS_COOLDOWN;
}
/** Island random boss allowed? Never on a milestone island or within BOSS_COOLDOWN of one or of the last random boss. */
export function islandBossAllowed(index: number, lastBoss: number, every: number): boolean {
  if (index < RANDOM_BOSS_MIN_ISLAND) return false;
  const m = index % every;
  if (m === 0 || m < BOSS_COOLDOWN || every - m < BOSS_COOLDOWN) return false;
  return Math.abs(index - lastBoss) >= BOSS_COOLDOWN;
}

/** Boss drop: always an item, uncommon or better, ~30% legendary. */
export const BOSS_DROP_WEIGHTS: [number, number, number] = [0, 70, 30];
/** Elite drop: 18% chance, weighted to uncommon. */
export const ELITE_DROP_CHANCE = 0.18;
export const ELITE_DROP_WEIGHTS: [number, number, number] = [35, 55, 10];

export function rollWeighted(w: [number, number, number], rnd: () => number): Rarity {
  const sum = w[0] + w[1] + w[2];
  let r = rnd() * sum;
  if ((r -= w[0]) < 0) return 'common';
  if ((r -= w[1]) < 0) return 'uncommon';
  return 'legendary';
}

/**
 * v0.3.11 hero power on Islands: the hero's hits scale with the island level so enemies do not turn into sponges. The enemy HP
 * curve divided by this stays at 1 + 0.009 per level (x1.6 at LV 68) - upgrades and items carry the rest.
 */
export const heroPower = (level: number): number => islandThreat(level).hpScale / (1 + 0.009 * (Math.max(1, level) - 1));
/** v0.3.11 run tempo: +1.5% attack speed per island cleared / arena wave survived this run (resets with the run). */
export const RUN_TEMPO_PER = 0.015;
/** v0.3.11 colour shield: after a shield breaks (or forms) it cannot form again for this long (+0.4 s per TINTED level). */
export const SHIELD_RECHARGE = 3.0;
/** v0.4.1 balance: the melee Huekeeper recharges his colour shield faster (he has to stand in the fight). */
export const SWORD_SHIELD_RECHARGE = 2.0;
/** Bolt hits charge the colour shield at half rate (Jack lands ~2x the hits). */
export const SHIELD_BOLT_CHARGE = 0.5;
