// v0.4.3 island shapes (layouts) and material / hazard biomes. Pure data + picks (own RNG stream 6 in Islands.ts).
export type IslandLayout = 'classic' | 'ring' | 'cross' | 'split' | 'terraced' | 'lshape' | 'ushape' | 'platforms';
export type Biome = 'STONE' | 'ICE' | 'ACID' | 'SKY_PLATFORMS' | 'TREADMILL';
export const LAYOUTS: IslandLayout[] = ['ring', 'cross', 'split', 'terraced', 'lshape', 'ushape'];
export const HAZARDS: Biome[] = ['ICE', 'ACID', 'SKY_PLATFORMS', 'TREADMILL'];

export const BIOME_INFO: Record<Biome, { name: string; rule: string; color: string; tint: number }> = {
  STONE: { name: 'PAINTED STONE', rule: '', color: '#F4C95D', tint: 0xffffff },
  ICE: { name: 'GLACIAL GLAZE', rule: 'SLIPPERY ICE', color: '#9FDCFF', tint: 0xcfe9ff },
  ACID: { name: 'SOLVENT MARSH', rule: 'ACID FLOOR — STAND ON THE STONES', color: '#B8F02A', tint: 0x9aa58c },
  SKY_PLATFORMS: { name: 'DRIFTING CANVAS', rule: 'FLOATING PLATFORMS — FLYERS ONLY', color: '#C7B8FF', tint: 0xe9e4ff },
  TREADMILL: { name: 'TURPENTINE WORKS', rule: 'MOVING FLOOR — KEEP MOVING', color: '#FF9F43', tint: 0xb4b2ae },
};
export const LAYOUT_NAMES: Record<IslandLayout, string> = {
  classic: 'OPEN FIELD', ring: 'RING COURTYARD', cross: 'CROSSROADS', split: 'TWIN BRIDGES', terraced: 'TERRACES',
  lshape: 'L-BEND', ushape: 'HORSESHOE', platforms: 'SKY PADS',
};

/** Test / debug overrides: window.__cwForceBiome / window.__cwForceShape apply to every normal island >= 1. */
export function globalForce(): { biome?: Biome; layout?: IslandLayout } {
  const w = (typeof window !== 'undefined' ? window : {}) as { __cwForceBiome?: Biome; __cwForceShape?: IslandLayout };
  return { biome: w.__cwForceBiome, layout: w.__cwForceShape };
}

/** Island 1 stays a friendly classic field; shapes from island 2, hazards from island 3; boss / home islands stay classic stone. */
export function pickIsland(i: number, kind: 'home' | 'normal' | 'boss', r: () => number): { layout: IslandLayout; biome: Biome } {
  const a = r();
  const b = r();
  const c = r();
  const d = r();
  if (kind !== 'normal' || i < 2) return { layout: 'classic', biome: 'STONE' };
  let biome: Biome = 'STONE';
  if (i >= 3 && a < 0.42) biome = HAZARDS[Math.floor(b * HAZARDS.length) % HAZARDS.length];
  let layout: IslandLayout = c < 0.6 ? LAYOUTS[Math.floor(d * LAYOUTS.length) % LAYOUTS.length] : 'classic';
  if (biome === 'ACID' || biome === 'TREADMILL') layout = 'classic';
  if (biome === 'SKY_PLATFORMS') layout = 'platforms';
  return { layout, biome };
}
