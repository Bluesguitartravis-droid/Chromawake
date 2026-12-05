import { BoonDef, EnemyKind } from './types';

// 3D Stone Harbor Arena Dimensions (in meters)
export const ARENA_HALF_W = 14.5;
export const ARENA_HALF_D = 11.5;

export interface PillarObstacle {
  x: number;
  z: number;
  radius: number;
}

export interface BoxObstacle {
  x: number;
  z: number;
  halfW: number;
  halfD: number;
}

// 4 stone pillars framing the courtyard (center (0,0) kept completely clear for spawn sightline)
export const ARENA_PILLARS: PillarObstacle[] = [
  { x: -7.4, z: -5.4, radius: 0.96 },
  { x: 7.4, z: -5.4, radius: 0.96 },
  { x: -7.4, z: 5.4, radius: 0.96 },
  { x: 7.4, z: 5.4, radius: 0.96 },
];

// Cargo crates tucked near quay corners/edges for tactical cover & silhouette richness
export const ARENA_CRATES: BoxObstacle[] = [
  { x: -12.1, z: -8.6, halfW: 0.78, halfD: 0.78 },
  { x: -10.5, z: -9.2, halfW: 0.78, halfD: 0.78 },
  { x: 11.8, z: -8.7, halfW: 0.78, halfD: 0.78 },
  { x: -12.0, z: 8.5, halfW: 0.78, halfD: 0.78 },
  { x: 12.1, z: 8.4, halfW: 0.78, halfD: 0.78 },
  { x: 10.5, z: 9.0, halfW: 0.78, halfD: 0.78 },
];

export const PALETTE = {
  BONE: 0xe5e1d8,
  GREY: 0xc8c4bc,
  DARK: 0x4a463f,
  INK: 0x1c1a17,
  VERMILION: 0xff2a3a,
  CRIMSON: 0xd90429,
  GOLD: 0xf4a261,
  TEAL: 0x2b7a78,
  CYAN: 0x00e5ff,
  AMBER_TELEGRAPH: 0xff9f1c,
};

export const PLAYER_CONFIG = {
  maxHp: 5,
  radius: 0.56,
  moveSpeed: 8.6,
  jumpVelocity: 11.2,
  gravity: 30.0,
  dashSpeed: 21.5,
  dashDuration: 0.21,
  dashCooldown: 0.44,
  attackDuration: 0.26,
  attackCooldown: 0.22,
  slashReach: 3.35,
  baseDamage: 24,
  shieldComboThreshold: 8,
  comboDecayTime: 4.8,
  maxVibrancyCombo: 20,
};

/**
 * Charged dash. A tap (<= tapThreshold) is the classic short dash. Holding past the tap threshold charges distance
 * from baseDistance up to chargedDistance over chargeTime (seconds of hold, measured from press). Boons can speed up
 * the charge, shorten the cooldown, and extend the charged distance; nothing can exceed DASH_MAX_DISTANCE.
 * Previous dash: speed 21.5 u/s for 0.21 s = 4.5 u, so baseDistance keeps the old feel.
 */
export const DASH_CONFIG = {
  baseDistance: 4.5,
  chargedDistance: 9.5,
  chargeTime: 0.6,
  tapThreshold: 0.15,
  baseSpeed: 21.5,
  chargedSpeed: 27,
  chargeMoveSpeedMult: 0.4,
  chargedHitThreshold: 0.5, // charge fraction at which a dash damages enemies it passes through even without Tidal Cloak
  chargedHitDamageMult: 0.5,
  minChargeTime: 0.3, // floor for the full-charge time after "Rising Tide" stacks
  minCooldownMult: 0.4, // floor for the dash cooldown multiplier after all boons
};

/** Absolute hard cap on dash distance (units). No boon, charge or multiplier can exceed it. */
export const DASH_MAX_DISTANCE = 11;

export interface WaveSpawn {
  kind: EnemyKind;
  count: number;
}

export function getWaveSpawns(wave: number): { label: string; spawns: WaveSpawn[] } {
  if (wave === 1) {
    return {
      label: 'ASH TIDE',
      spawns: [
        { kind: 'ash_porter', count: 2 },
        { kind: 'gull_drone', count: 2 },
      ],
    };
  }
  if (wave === 2) {
    return {
      label: 'SNARED QUAY',
      spawns: [
        { kind: 'ash_porter', count: 2 },
        { kind: 'gull_drone', count: 2 },
        { kind: 'rope_wight', count: 2 },
      ],
    };
  }
  if (wave === 3) {
    return {
      label: 'CAPSTAN BREAK',
      spawns: [
        { kind: 'ash_porter', count: 2 },
        { kind: 'gull_drone', count: 3 },
        { kind: 'rope_wight', count: 2 },
        { kind: 'dock_capstan', count: 1 },
      ],
    };
  }
  const extra = wave - 3;
  return {
    label: wave % 3 === 0 ? 'VERMILION SURGE' : 'BLEACHED HORDE',
    spawns: [
      { kind: 'ash_porter', count: 2 + Math.floor(extra * 0.8) },
      { kind: 'gull_drone', count: 2 + Math.floor(extra * 0.9) },
      { kind: 'rope_wight', count: 2 + Math.floor(extra * 0.7) },
      { kind: 'dock_capstan', count: wave >= 5 ? 2 : 1 },
    ],
  };
}

export const BOON_POOL: BoonDef[] = [
  {
    id: 'crimson_edge',
    title: 'Crimson Edge',
    subtitle: '+35% blade damage and wider vermilion slash arc.',
    accent: PALETTE.VERMILION,
    accentCss: '#FF2A3A',
  },
  {
    id: 'tidal_dash',
    title: 'Tidal Cloak',
    subtitle: '30% faster dash recharge; dashing slices through foes.',
    accent: PALETTE.CRIMSON,
    accentCss: '#D90429',
  },
  {
    id: 'living_pigment',
    title: 'Living Pigment',
    subtitle: 'Color Shield forms at 5 combo and restores +1 Vitality.',
    accent: PALETTE.GOLD,
    accentCss: '#F4A261',
  },
  {
    id: 'resonant_hue',
    title: 'Resonant Hue',
    subtitle: 'Combo fades 45% slower and paint splashes deal burst damage.',
    accent: PALETTE.TEAL,
    accentCss: '#2B7A78',
  },
  {
    id: 'gale_stride',
    title: 'Harbor Gale',
    subtitle: '+18% movement speed and +10% higher leap.',
    accent: PALETTE.CYAN,
    accentCss: '#00E5FF',
  },
  {
    id: 'rising_tide',
    title: 'Rising Tide',
    subtitle: 'Dash charges faster. Stacks up to 3 times, with diminishing returns.',
    accent: PALETTE.TEAL,
    accentCss: '#2B7A78',
    maxStacks: 3,
  },
  {
    id: 'ebb_rhythm',
    title: 'Ebb Rhythm',
    subtitle: 'Shorter dash cooldown. Stacks up to 3 times, with diminishing returns.',
    accent: PALETTE.CYAN,
    accentCss: '#00E5FF',
    maxStacks: 3,
  },
  {
    id: 'far_shore',
    title: 'Far Shore',
    subtitle: 'Fully charged dash travels farther (still capped). Stacks twice.',
    accent: PALETTE.GOLD,
    accentCss: '#F4A261',
    maxStacks: 2,
  },
];
