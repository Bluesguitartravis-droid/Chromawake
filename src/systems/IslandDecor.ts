// Island "life": instanced, shadowless decoration and pickups for the streamed island window.
// Every prop type is ONE InstancedMesh (or Points) with a shared material, so the whole layer costs a fixed
// ~13 draw calls no matter how many islands are loaded. Prop geometry comes from the asset registry when a
// GLB is staged, else from the procedural placeholders below.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AssetRegistryLoader, PropId } from '../assets/registry';
import type { DecorSpot, IslandDef, PickupDef } from './Islands';
import { PALETTE_COUNT } from './Islands';
import { applyVibranceTree } from './Vibrance';
import { DITHER_GLSL } from './Graphics';

export type DecorQuality = 'high' | 'low' | 'off';
export const DECOR_DENSITY: Record<DecorQuality, number> = { high: 1, low: 0.45, off: 0 };
const DECOR_KEY = 'chromawake_decor';

export function loadDecorQuality(): DecorQuality {
  try {
    const v = localStorage.getItem(DECOR_KEY);
    if (v === 'high' || v === 'low' || v === 'off') return v;
  } catch {
    // ignore
  }
  return 'high';
}
export function saveDecorQuality(q: DecorQuality): void {
  try {
    localStorage.setItem(DECOR_KEY, q);
  } catch {
    // ignore
  }
}

export interface IslandPalette {
  name: string;
  /** Multiplier on block tops/sides. */
  tint: number;
  grass: number;
  leaf: number;
  rock: number;
}
export const PALETTES: IslandPalette[] = [
  { name: 'classic', tint: 0xffffff, grass: 0x8fbf5a, leaf: 0x6fa84a, rock: 0xb8b2a6 },
  { name: 'moss', tint: 0xeef7e4, grass: 0x6fb85a, leaf: 0x4f9a4c, rock: 0x9fa894 },
  { name: 'dune', tint: 0xfff1dc, grass: 0xc9c06a, leaf: 0xa7b45a, rock: 0xc8b496 },
  { name: 'frost', tint: 0xedf0f7, grass: 0xadc4a4, leaf: 0x92ab8c, rock: 0xb8bcc6 }, // kept off the bible's cyan band (hue 160-205)
  { name: 'blossom', tint: 0xfff0f4, grass: 0x9fc76a, leaf: 0xe59ab6, rock: 0xc4b4b8 },
  { name: 'ember', tint: 0xffe4d6, grass: 0xb98a4a, leaf: 0xc0643c, rock: 0x8e7f78 },
];
if (PALETTES.length !== PALETTE_COUNT) throw new Error('palette count mismatch');

export interface PickupState {
  def: PickupDef;
  island: number;
  /** Index into its InstancedMesh. */
  slot: number;
  done: boolean;
  /** Chest lid opening 0..1. */
  anim: number;
  /** v0.3.0 loot chests: Tim's model variant (free box / rarity); undefined = secret cache (xp_cache model). */
  variant?: ChestVariant;
}

/** Tim's loot chests (assets/models/loot/chests): free sketch box + one per rarity. */
export type ChestVariant = 'free' | 'common' | 'uncommon' | 'legendary';
export const CHEST_VARIANTS: readonly ChestVariant[] = ['free', 'common', 'uncommon', 'legendary'];
/** Lid hinge (origin of each _lid file) in chest space, from Tim's registry_chests.proposed.json; lids open to -1.95 rad about X. */
export const CHEST_HINGE: Record<ChestVariant, [number, number, number]> = {
  free: [0, 0.33, -0.18],
  common: [0, 0.55, -0.3],
  uncommon: [0, 0.6, -0.32],
  legendary: [0, 0.72, -0.41],
};
export const CHEST_OPEN_ANGLE = -1.95;
export function chestVariant(d: PickupDef): ChestVariant | undefined {
  if (d.kind !== 'loot') return undefined;
  if (d.loot === 'free') return 'free';
  return d.rarity ?? (d.loot === 'large' ? 'uncommon' : 'common');
}
/** Instanced-mesh slot group of a pickup: 'chest' (secret caches), 'chest_<variant>', 'crate' or 'mote'. */
const slotKey = (d: PickupDef): string => {
  if (d.kind === 'chest') return 'chest';
  if (d.kind === 'loot') return `chest_${chestVariant(d)}`;
  return d.kind;
};
const slotMeshes = (key: string): PropId[] => {
  if (key === 'chest') return ['chest_body', 'chest_lid'];
  if (key.startsWith('chest_')) {
    const v = key.slice(6);
    return [`chest_body_${v}`, `chest_lid_${v}`, `chest_glow_${v}`] as PropId[];
  }
  return [key as PropId];
};

interface Bird {
  flock: number;
  slot: number;
  ang: number;
  rad: number;
  h: number;
  speed: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
}
interface Flock {
  island: number;
  cx: number;
  cy: number;
  cz: number;
  scatter: number; // seconds left of scatter
  scatters: number;
}

// ---------- procedural placeholders (origin at base centre, +Y up, metres) ----------
function colored(g: THREE.BufferGeometry, fn: (y: number, x: number, z: number) => [number, number, number]): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  ng.deleteAttribute('uv');
  const p = ng.getAttribute('position');
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const v = fn(p.getY(i), p.getX(i), p.getZ(i));
    c.set(v, i * 3);
  }
  ng.setAttribute('color', new THREE.BufferAttribute(c, 3));
  ng.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(p.count * 2), 2));
  return ng;
}
const solid = (g: THREE.BufferGeometry, hex: number) => {
  const c = new THREE.Color(hex);
  return colored(g, () => [c.r, c.g, c.b]);
};

function grassGeo(): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI + 0.3;
    const dx = Math.cos(a) * 0.09;
    const dz = Math.sin(a) * 0.09;
    const lean = (k - 1) * 0.08;
    pos.push(-dx, 0, -dz, dx, 0, dz, lean, 0.42 + k * 0.05, lean * 0.5);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  // normals up-ish so blades light like the ground
  const n = g.getAttribute('normal');
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return colored(g, (y) => {
    const t = 0.55 + y * 1.0;
    return [t, t, t];
  });
}
function bushGeo(): THREE.BufferGeometry {
  const a = new THREE.IcosahedronGeometry(0.55, 0).scale(1, 0.75, 1).translate(0, 0.38, 0);
  const b = new THREE.IcosahedronGeometry(0.38, 0).translate(0.35, 0.3, 0.15);
  return mergeGeometries([colored(a, (y) => [0.75 + y * 0.3, 0.75 + y * 0.3, 0.75 + y * 0.3]), colored(b, (y) => [0.7 + y * 0.3, 0.7 + y * 0.3, 0.7 + y * 0.3])])!;
}
function treeGeo(): THREE.BufferGeometry {
  const trunk = solid(new THREE.CylinderGeometry(0.11, 0.17, 1.5, 6).translate(0, 0.75, 0), 0x7a5a3e);
  const c1 = colored(new THREE.IcosahedronGeometry(0.95, 0).scale(1, 0.85, 1).translate(0, 1.85, 0), (y) => [0.75 + (y - 1.85) * 0.25, 0.95, 0.75]);
  const c2 = colored(new THREE.IcosahedronGeometry(0.65, 0).translate(0.15, 2.55, -0.1), () => [0.95, 1.05, 0.9]);
  return mergeGeometries([trunk, c1, c2])!;
}
function rockGeo(): THREE.BufferGeometry {
  return colored(new THREE.DodecahedronGeometry(0.5, 0).scale(1.1, 0.6, 0.9).translate(0, 0.18, 0), (y) => [0.8 + y * 0.4, 0.8 + y * 0.4, 0.8 + y * 0.4]);
}
function floatRockGeo(): THREE.BufferGeometry {
  const cone = new THREE.ConeGeometry(0.8, 1.5, 6).rotateX(Math.PI).translate(0, -0.75, 0);
  return colored(cone, (y) => (y > -0.05 ? [0.62, 0.78, 0.45] : [0.55 + (y + 1.5) * 0.25, 0.52 + (y + 1.5) * 0.25, 0.48 + (y + 1.5) * 0.25]));
}
function birdGeo(): THREE.BufferGeometry {
  // Wings along +/-X, forward +Z. Wing tips flap in the shader (by |x|).
  const pos = [
    0, 0, 0.25, -0.55, 0.02, -0.05, 0, 0, -0.15,
    0, 0, 0.25, 0, 0, -0.15, 0.55, 0.02, -0.05,
    0, 0.05, 0.3, -0.06, -0.03, -0.25, 0.06, -0.03, -0.25,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const n = new Float32Array(pos.length);
  for (let i = 0; i < n.length; i += 3) n[i + 1] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  return colored(g, () => [0.22, 0.22, 0.28]);
}
function chestBodyGeo(): THREE.BufferGeometry {
  const box = solid(new THREE.BoxGeometry(0.9, 0.55, 0.6).translate(0, 0.275, 0), 0x8a5a32);
  const band = solid(new THREE.BoxGeometry(0.94, 0.08, 0.64).translate(0, 0.45, 0), 0xe8c050);
  const lock = solid(new THREE.BoxGeometry(0.16, 0.18, 0.06).translate(0, 0.42, 0.32), 0xf2d270);
  return mergeGeometries([box, band, lock])!;
}
function chestLidGeo(): THREE.BufferGeometry {
  // Pivot at the hinge: origin on the back-bottom edge, lid extends toward +Z.
  const lid = solid(new THREE.BoxGeometry(0.92, 0.22, 0.62).translate(0, 0.11, 0.31), 0x9a6638);
  const band = solid(new THREE.BoxGeometry(0.96, 0.06, 0.66).translate(0, 0.2, 0.31), 0xe8c050);
  return mergeGeometries([lid, band])!;
}
function crateGeo(): THREE.BufferGeometry {
  const b = new THREE.BoxGeometry(0.7, 0.7, 0.7).translate(0, 0.35, 0);
  return colored(b, (y, x, z) => {
    const edge = Math.abs(x) > 0.34 && Math.abs(z) > 0.34 ? 0.75 : 1;
    const v = (0.85 + y * 0.15) * edge;
    return [0.78 * v, 0.58 * v, 0.36 * v];
  });
}
function moteGeo(): THREE.BufferGeometry {
  return colored(new THREE.OctahedronGeometry(0.26, 0).scale(1, 1.3, 1), (y) => (y > 0 ? [1.0, 0.92, 0.55] : [0.55, 0.95, 1.0]));
}
function beaconGeo(): THREE.BufferGeometry {
  const post = solid(new THREE.CylinderGeometry(0.07, 0.1, 1.9, 6).translate(0, 0.95, 0), 0x4a4038);
  const cap = solid(new THREE.CylinderGeometry(0.22, 0.18, 0.08, 6).translate(0, 1.92, 0), 0x2f2a26);
  const orb = solid(new THREE.IcosahedronGeometry(0.2, 1).translate(0, 2.15, 0), 0xffd27a);
  return mergeGeometries([post, cap, orb])!;
}

function debrisGeo(w: number, d: number): () => THREE.BufferGeometry {
  return () => solid(new THREE.BoxGeometry(w, 0.07, d).translate(0, 0.035, 0), 0x9a7650);
}
function carpGeo(): THREE.BufferGeometry {
  // ~1 m long, origin at the body centre, nose +Z.
  const body = colored(new THREE.SphereGeometry(0.22, 8, 6).scale(0.8, 0.9, 2.2), (y) => [0.75 + y, 0.73 + y, 0.7 + y]);
  const tail = solid(new THREE.ConeGeometry(0.2, 0.35, 4).rotateX(-Math.PI / 2).scale(0.3, 1, 1).translate(0, 0, -0.6), 0x4a463f);
  return mergeGeometries([body, tail])!;
}

/** Placeholder glow: a tiny keyhole quad on the chest front (only used if Tim's _glow.glb fails to load). */
function chestGlowGeo(h: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(0.08, 0.12).translate(0, h * 0.7, 0.33);
  const n = g.getAttribute('position').count;
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  return g.toNonIndexed();
}

const PLACEHOLDERS: Record<PropId, () => THREE.BufferGeometry> = {
  grass: grassGeo, bush: bushGeo, tree: treeGeo, rock: rockGeo, float_rock: floatRockGeo, bird: birdGeo,
  chest_body: chestBodyGeo, chest_lid: chestLidGeo, crate: crateGeo,
  chest_body_free: () => chestBodyGeo().scale(0.6, 0.6, 0.6), chest_lid_free: () => chestLidGeo().scale(0.6, 0.6, 0.6), chest_glow_free: () => chestGlowGeo(0.24),
  chest_body_common: chestBodyGeo, chest_lid_common: chestLidGeo, chest_glow_common: () => chestGlowGeo(0.4),
  chest_body_uncommon: chestBodyGeo, chest_lid_uncommon: chestLidGeo, chest_glow_uncommon: () => chestGlowGeo(0.45),
  chest_body_legendary: () => chestBodyGeo().scale(1.3, 1.3, 1.3), chest_lid_legendary: () => chestLidGeo().scale(1.3, 1.3, 1.3), chest_glow_legendary: () => chestGlowGeo(0.55), mote: moteGeo, beacon: beaconGeo,
  crate_debris_a: debrisGeo(0.75, 0.17), crate_debris_b: debrisGeo(0.33, 0.51), crate_debris_c: debrisGeo(0.54, 0.37), carp: carpGeo,
};

/** Registry art has its palette baked in COLOR_0: keep instance tints near white so it isn't double-tinted. */
const nearWhite = (hex: number, amt = 0.15): number => new THREE.Color(0xffffff).lerp(new THREE.Color(hex), amt).getHex();

interface Debris {
  slot: number;
  t: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ry: number;
  spin: number;
}
interface Carp {
  t: number;
  dur: number;
  wait: number;
  x0: number;
  z0: number;
  dx: number;
  dz: number;
}

type Deform = 'none' | 'sway' | 'bob' | 'flap';

// ---- v0.2.8: vibrance-driven foliage growth -------------------------------------------------------------------------
// Everything below is per-instance maths in the vertex shader (no new draws except ONE instanced blossom set). A CPU
// replica of the same formula (growAt) feeds the growth() debug stats, so tests can check what the GPU is drawing.
export type GrowKind = 'grass' | 'bush' | 'tree';
interface GrowSpec {
  min: number; // scale at level 0 (BLEACHED)
  max: number; // scale at level 1 (AWAKENED)
  dens: number; // fraction of instances visible at level 0 (1 = all)
  swell: number; // extra horizontal canopy swell at level 1 (fuller canopies)
  clearMin: number; // scale floor inside a clearance zone (hero / enemies), 1 = never cleared
  droop: number; // wilt lean at level 0
  wilt: [number, number, number];
  lush: [number, number, number];
}
export const GROW_SPEC: Record<GrowKind, GrowSpec> = {
  grass: { min: 0.6, max: 1.4, dens: 0.5, swell: 0, clearMin: 0.22, droop: 0.5, wilt: [0.96, 0.92, 0.8], lush: [0.88, 1.12, 0.9] },
  bush: { min: 0.8, max: 1.25, dens: 1, swell: 0.12, clearMin: 0.45, droop: 0, wilt: [0.97, 0.94, 0.88], lush: [0.92, 1.08, 0.92] },
  tree: { min: 0.92, max: 1.15, dens: 1, swell: 0.1, clearMin: 1, droop: 0, wilt: [0.98, 0.96, 0.92], lush: [0.94, 1.06, 0.94] },
};
const GROW_RIPPLE_M = 40; // metres over which the growth wave travels outward from the player
const GROW_CLEAR_SLOTS = 8;
const BLOSSOM_FROM = 0.58; // vibrance level where blossoms start to open (tier 3 / VIVID is 0.75)
const BLOSSOM_RANGE = 0.2;
const fr = (v: number): number => v - Math.floor(v);
const rip0 = (r: { n0: number; s0: number; n1: number; s1: number }, far: 0 | 1): number => (far ? (r.n1 ? +(r.s1 / r.n1).toFixed(3) : 0) : r.n0 ? +(r.s0 / r.n0).toFixed(3) : 0);
const sstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Deterministic per-instance noise (a, b) in [0,1) from a spot's xz. Uploaded as the aSeed attribute. */
function growSeed(x: number, z: number): [number, number] {
  return [fr(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453), fr(Math.sin(x * 39.346 + z * 11.135) * 24634.6345)];
}
/** CPU replica of the shader: scale (0 when culled by the density threshold) of one instance. */
function growAt(spec: GrowSpec, sa: number, sb: number, level: number, dist: number, clr: number): { lv: number; scale: number; vis: number } {
  const t = 0.5 * sa + 0.5 * Math.min(1, dist / GROW_RIPPLE_M);
  const lv = Math.min(1, Math.max(0, (level - 0.35 * t) / 0.65));
  const f = spec.dens + (1 - spec.dens) * Math.min(1, Math.max(0, level / 0.75));
  const vis = sstep(sb - 0.1, sb, f);
  const scale = (spec.min + (spec.max - spec.min) * lv) * vis * (spec.clearMin + (1 - spec.clearMin) * clr);
  return { lv, scale, vis };
}
const GROW_GLSL_DECL = `uniform float uGrowLevel;
uniform vec3 uGrowCenter;
uniform vec4 uGrowSpec;
uniform vec3 uGrowAux;
uniform vec3 uWilt;
uniform vec3 uLush;
uniform vec4 uClear[${GROW_CLEAR_SLOTS}];
attribute vec2 aSeed;
`;
/** Shared by plants and blossoms: sets gLv (eased per-instance growth 0..1), gVis, gClr, gS (final scale). */
const GROW_GLSL_CORE = (specExpr: string, auxExpr: string): string => `
  vec3 gIp = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
  vec4 gSp = ${specExpr};
  vec3 gAx = ${auxExpr};
  float gDist = clamp(length(gIp.xz - uGrowCenter.xz) / ${GROW_RIPPLE_M.toFixed(1)}, 0.0, 1.0);
  float gT = 0.5 * aSeed.x + 0.5 * gDist;
  float gLv = clamp((uGrowLevel - 0.35 * gT) / 0.65, 0.0, 1.0);
  float gF = mix(gSp.z, 1.0, clamp(uGrowLevel / 0.75, 0.0, 1.0));
  float gVis = smoothstep(aSeed.y - 0.1, aSeed.y, gF);
  float gClr = 1.0;
  for (int gi = 0; gi < ${GROW_CLEAR_SLOTS}; gi++) {
    vec4 gC = uClear[gi];
    if (gC.z > 0.0) gClr = min(gClr, smoothstep(gC.z * 0.5, gC.z, length(gIp.xz - gC.xy)));
  }
  float gS = mix(gSp.x, gSp.y, gLv) * gVis * mix(gAx.y, 1.0, gClr);
`;

export interface GrowthStats {
  level: number;
  center: { x: number; z: number };
  kinds: Record<GrowKind, { count: number; visible: number; cleared: number; meanScale: number; maxScale: number; minScale: number; spec: { min: number; max: number; dens: number } }>;
  blossoms: { count: number; open: number; meshVisible: boolean };
  /** Grass mean scale within 12 m of the growth origin vs beyond 28 m (the outward ripple while the level is mid-transition). */
  ripple: { nearMean: number; farMean: number; nearN: number; farN: number };
  /** Grass tuft with the most neighbours within 1.2 m (a good place to stand the hero for occlusion tests). */
  dense: { x: number; z: number; neighbours: number } | null;
  /** Active clearance discs (hero first, then enemies). */
  clear: { x: number; z: number; r: number }[];
  near?: { x: number; z: number; r: number; instances: number; maxHeight: number; rawMaxHeight: number };
}

export class IslandDecor {
  public readonly group = new THREE.Group();
  public quality: DecorQuality = 'high';
  public pickups: PickupState[] = [];
  /** Fired when a flock scatters (sound hook). */
  public onScatter: (() => void) | null = null;
  public flocks: Flock[] = [];
  private birds: Bird[] = [];
  private readonly time = { value: 0 };
  private growLevel = 0;
  private readonly growU = {
    uGrowLevel: { value: 0 },
    uGrowCenter: { value: new THREE.Vector3() },
    uClear: { value: Array.from({ length: GROW_CLEAR_SLOTS }, () => new THREE.Vector4(0, 0, 0, 0)) },
    /** hero position in drawing-buffer pixels (x, y from bottom-left) + cutaway radius in px (0 = off) */
    uHeroPx: { value: new THREE.Vector3(0, 0, 0) },
  };
  private topOf: Record<GrowKind, number> = { grass: 0.5, bush: 0.8, tree: 2.8 };
  private blossomN = 0;
  private blossomOpen: { x: number; z: number; sa: number; sb: number; kind: GrowKind }[] = [];
  private meshes = new Map<PropId, THREE.InstancedMesh>();
  private blossoms!: THREE.InstancedMesh;
  private particles: THREE.Points;
  private particleMat: THREE.ShaderMaterial;
  private beam: THREE.Mesh;
  private islands: IslandDef[] = [];
  private debris: Debris[] = [];
  private carp: Carp[] = [];
  private beaconAt: { x: number; y: number; z: number } | null = null;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly col = new THREE.Color();
  public readonly sources: Record<string, string> = {};
  private static readonly CAP: Record<PropId, number> = {
    grass: 3200, bush: 160, tree: 120, rock: 140, float_rock: 48, bird: 64,
    chest_body: 32, chest_lid: 32, crate: 48,
    chest_body_free: 32, chest_lid_free: 32, chest_glow_free: 32, chest_body_common: 32, chest_lid_common: 32, chest_glow_common: 32,
    chest_body_uncommon: 32, chest_lid_uncommon: 32, chest_glow_uncommon: 32, chest_body_legendary: 32, chest_lid_legendary: 32, chest_glow_legendary: 32, mote: 120, beacon: 1,
    crate_debris_a: 16, crate_debris_b: 0, crate_debris_c: 0, carp: 4,
  };
  private static readonly BLOSSOM_CAP = 1400;
  private static readonly PARTICLES = 160;

  constructor(gradient: THREE.Texture, private readonly assets: AssetRegistryLoader) {
    this.group.name = 'island_decor';
    const mk = (id: PropId, deform: Deform, amount: number, basic = false, grow?: GrowKind): void => {
      const lp = assets.models.get(id);
      const geo = lp ? lp.geometry : PLACEHOLDERS[id]();
      this.sources[id] = lp ? 'registry' : 'placeholder';
      const mat = basic
        ? new THREE.MeshBasicMaterial({ vertexColors: true, map: lp?.map ?? null })
        : new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: gradient, map: lp?.map ?? null, side: id === 'grass' || id === 'bird' ? THREE.DoubleSide : THREE.FrontSide });
      const sway = (assets.registry.props[id]?.sway ?? 1) * amount;
      if (deform !== 'none') this.deform(mat, deform, sway, grow);
      if (grow) {
        geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(IslandDecor.CAP[id] * 2), 2));
        geo.computeBoundingBox();
        this.topOf[grow] = geo.boundingBox!.max.y;
      }
      const im = new THREE.InstancedMesh(geo, mat, IslandDecor.CAP[id]);
      im.name = `decor_${id}`;
      im.count = 0;
      im.frustumCulled = false;
      im.castShadow = false;
      im.receiveShadow = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.visible = false;
      this.meshes.set(id, im);
      this.group.add(im);
    };
    mk('grass', 'sway', 0.5, false, 'grass');
    mk('bush', 'sway', 0.06, false, 'bush');
    mk('tree', 'sway', 0.04, false, 'tree');
    mk('rock', 'none', 0);
    mk('float_rock', 'bob', 1);
    mk('bird', 'flap', 1);
    mk('chest_body', 'none', 0);
    mk('chest_lid', 'none', 0);
    // v0.3.0 loot chests: 8 body / lid slots share one toon material (palette in COLOR_0, instance colour stays white);
    // each variant's Chest_Glow gets its own unlit slot (+1 draw per variant on screen).
    {
      const shared = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: gradient });
      for (const v of CHEST_VARIANTS) {
        for (const part of ['body', 'lid'] as const) {
          const id = `chest_${part}_${v}` as PropId;
          mk(id, 'none', 0);
          const im = this.meshes.get(id)!;
          (im.material as THREE.Material).dispose();
          im.material = shared;
          // v0.3.3: chests are in the shadow caster set (instanced: +1 shadow draw per visible variant, high only).
          im.castShadow = true;
          im.userData.shadowRole = 'chest';
        }
        mk(`chest_glow_${v}` as PropId, 'none', 0, true);
      }
    }
    mk('crate', 'none', 0);
    mk('mote', 'none', 0, true);
    mk('beacon', 'none', 0, true);
    mk('carp', 'none', 0);
    // Crate debris: the three chunk geometries merged into one burst, one instance per broken crate (1 draw, only while flying).
    {
      const part = (id: PropId, ox: number, oz: number, ry: number) => {
        const lp = assets.models.get(id);
        this.sources[id] = lp ? 'registry' : 'placeholder';
        return (lp ? lp.geometry.clone() : PLACEHOLDERS[id]()).rotateY(ry).translate(ox, 0, oz);
      };
      const geo = mergeGeometries([part('crate_debris_a', -0.15, 0.2, 0.4), part('crate_debris_b', 0.25, -0.1, 1.2), part('crate_debris_c', -0.1, -0.25, -0.7)])!;
      const im = new THREE.InstancedMesh(geo, new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: gradient }), IslandDecor.CAP.crate_debris_a);
      im.name = 'decor_crate_debris';
      im.count = 0;
      im.frustumCulled = false;
      im.visible = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.meshes.set('crate_debris_a', im);
      this.group.add(im);
    }

    this.buildBlossoms(gradient);

    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.32, 16, 8, 1, true).translate(0, 8 + 2.1, 0),
      new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })
    );
    this.beam.name = 'decor_beacon_beam';
    this.beam.frustumCulled = false;
    this.beam.visible = false;
    this.group.add(this.beam);

    // Drifting motes around the camera target: positions wrap inside a box in the vertex shader.
    const n = IslandDecor.PARTICLES;
    const seed = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) seed[i] = Math.random();
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(seed, 3));
    this.particleMat = new THREE.ShaderMaterial({
      uniforms: { uTime: this.time, uCenter: { value: new THREE.Vector3() }, uSize: { value: 5.0 }, uTint: { value: new THREE.Color(1.0, 0.95, 0.75) } },
      vertexShader: `uniform float uTime; uniform vec3 uCenter; uniform float uSize; varying float vA;
        void main(){ vec3 box = vec3(36.0, 12.0, 28.0);
          vec3 p = position * box + vec3(sin(uTime*0.3 + position.y*20.0)*1.5, uTime*(0.25+position.x*0.35), cos(uTime*0.25+position.z*17.0)*1.5);
          p = mod(p - uCenter + box*0.5, box) - box*0.5 + uCenter;
          vA = 0.35 + 0.65*fract(position.x*13.7 + uTime*0.2);
          vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = uSize * (12.0 / max(1.0, -mv.z)) + 1.0; }`,
      fragmentShader: `uniform vec3 uTint; varying float vA; void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d,d); if (r > 0.25) discard; gl_FragColor = vec4(uTint, vA * (1.0 - r*4.0) * 0.8); }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.particles = new THREE.Points(pg, this.particleMat);
    this.particles.name = 'decor_particles';
    this.particles.frustumCulled = false;
    this.group.add(this.particles);
    applyVibranceTree(this.group);
    this.applyQuality();
  }

  private deform(mat: THREE.Material, kind: Deform, amount: number, grow?: GrowKind): void {
    const time = this.time;
    const gu = this.growU;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = time;
      sh.uniforms.uAmt = { value: amount };
      let pre = 'uniform float uTime;\nuniform float uAmt;\n';
      let body = '';
      if (grow) {
        const sp = GROW_SPEC[grow];
        sh.uniforms.uGrowLevel = gu.uGrowLevel;
        sh.uniforms.uGrowCenter = gu.uGrowCenter;
        sh.uniforms.uClear = gu.uClear;
        sh.uniforms.uGrowSpec = { value: new THREE.Vector4(sp.min, sp.max, sp.dens, 0) };
        sh.uniforms.uGrowAux = { value: new THREE.Vector3(sp.swell, sp.clearMin, sp.droop) };
        sh.uniforms.uWilt = { value: new THREE.Vector3(...sp.wilt) };
        sh.uniforms.uLush = { value: new THREE.Vector3(...sp.lush) };
        pre += GROW_GLSL_DECL;
        const canopy = grow === 'tree' ? 'smoothstep(0.9, 1.6, transformed.y)' : '1.0';
        body += `${GROW_GLSL_CORE('uGrowSpec', 'uGrowAux')}
          #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
          vColor.xyz *= mix(uWilt, uLush, gLv);
          #endif
          transformed.xz *= 1.0 + gAx.x * gLv * ${canopy};
          transformed *= gS;
          transformed.x += (1.0 - gLv) * gAx.z * transformed.y * transformed.y;
        `;
        if (grow === 'tree') {
          // v0.3.0 occlusion cutaway: a tree standing between the camera (+x +z) and the hero (uClear[0]) is drawn with a
          // 1-in-4 screen-door pattern, so the hero always reads through its canopy.
          pre += 'varying float vOcc;\n';
          body += `
          vec2 oRel = gIp.xz - uClear[0].xy;
          float oAlong = dot(oRel, vec2(0.70710678));
          float oLat = abs(dot(oRel, vec2(0.70710678, -0.70710678)));
          // v0.3.3: a smooth occlusion weight (not a hard box) so a tree fades in / out as the hero walks behind it.
          vOcc = uClear[0].z > 0.0 ? smoothstep(-0.9, 0.3, oAlong) * (1.0 - smoothstep(6.0, 8.0, oAlong)) * (1.0 - smoothstep(1.7, 2.7, oLat)) : 0.0;
          `;
          sh.uniforms.uHeroPx = gu.uHeroPx;
          // Cutaway: inside a circle around the hero on screen the occluding tree is not drawn at all, a dithered ring
          // softens the edge, and the rest of that tree is drawn 3 pixels in 4.
          sh.fragmentShader =
            'varying float vOcc;\nuniform vec3 uHeroPx;\n' + DITHER_GLSL +
            sh.fragmentShader.replace(
              '#include <clipping_planes_fragment>',
              `#include <clipping_planes_fragment>
  if (vOcc > 0.01 && uHeroPx.z > 0.0) {
    // Shared ordered-dither fade (Graphics.DITHER_GLSL): gone inside the hero circle, a dithered ring, 70% density elsewhere.
    float oD = length(gl_FragCoord.xy - uHeroPx.xy) / uHeroPx.z;
    cwDitherFade(vOcc * mix(1.0, 0.3, smoothstep(1.0, 1.6, oD)));
  }`
            );
        }
      }
      sh.vertexShader = pre + sh.vertexShader;
      if (kind === 'sway') {
        body += `float h = max(transformed.y, 0.0);
          float ph = instanceMatrix[3][0]*0.37 + instanceMatrix[3][2]*0.21;
          // v0.3.3 wind: a slow gust front rolls across the island and modulates the per-plant sway (GPU only).
          float gust = 0.7 + 0.55 * sin(dot(instanceMatrix[3].xz, vec2(0.13, 0.09)) - uTime * 0.85);
          float w = (sin(uTime*1.7 + ph) + 0.35*sin(uTime*3.1 + ph*1.7)) * gust + 0.25 * gust;
          transformed.x += w * h * h * uAmt;
          transformed.z += cos(uTime*1.3 + ph) * h * h * uAmt * 0.6;`;
      } else if (kind === 'bob') {
        body = `float ph = instanceMatrix[3][0]*0.53 + instanceMatrix[3][2]*0.31;
          transformed.y += sin(uTime*0.8 + ph) * 0.28 * uAmt;`;
      } else if (kind === 'flap') {
        body = `float ph = instanceMatrix[3][0]*1.7 + instanceMatrix[3][2]*1.3;
          transformed.y += abs(transformed.x) * sin(uTime*11.0 + ph) * 0.9 * uAmt;`;
      }
      sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n${body}`);
    };
    mat.customProgramCacheKey = () => `decor_${kind}${grow ? '_g' + grow : ''}`;
  }

  /** ONE instanced set of small flowers that pop open on grass tufts and bushes from VIVID up (+1 draw, hidden below). */
  private buildBlossoms(gradient: THREE.Texture): void {
    const pos: number[] = [];
    const col: number[] = [];
    const R = 0.11;
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const px = -sa;
      const pz = ca; // perpendicular
      const w = 0.045;
      // diamond petal: centre-ish, side, tip, side
      const c0 = [ca * 0.025, 0, sa * 0.025];
      const sL = [ca * R * 0.55 - px * w, 0.004, sa * R * 0.55 - pz * w];
      const sR = [ca * R * 0.55 + px * w, 0.004, sa * R * 0.55 + pz * w];
      const tip = [ca * R, 0.012, sa * R];
      pos.push(...c0, ...sR, ...sL, ...sL, ...sR, ...tip);
      for (let v = 0; v < 6; v++) col.push(1, 1, 1);
    }
    for (let k = 0; k < 6; k++) {
      const a0 = (k / 6) * Math.PI * 2;
      const a1 = ((k + 1) / 6) * Math.PI * 2;
      pos.push(0, 0.02, 0, Math.cos(a1) * 0.035, 0.02, Math.sin(a1) * 0.035, Math.cos(a0) * 0.035, 0.02, Math.sin(a0) * 0.035);
      for (let v = 0; v < 3; v++) col.push(1.0, 0.82, 0.32);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const nrm = new Float32Array(pos.length);
    for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    const cap = IslandDecor.BLOSSOM_CAP;
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2));
    geo.setAttribute('aFl', new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4));
    const mat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: gradient, side: THREE.DoubleSide });
    const gu = this.growU;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uGrowLevel = gu.uGrowLevel;
      sh.uniforms.uGrowCenter = gu.uGrowCenter;
      sh.uniforms.uClear = gu.uClear;
      sh.vertexShader =
        GROW_GLSL_DECL.replace('uniform vec4 uGrowSpec;\nuniform vec3 uGrowAux;\nuniform vec3 uWilt;\nuniform vec3 uLush;\n', '') +
        'attribute vec4 aFl;\n' +
        sh.vertexShader;
      const g = GROW_SPEC.grass;
      const b = GROW_SPEC.bush;
      const v4 = (x: GrowSpec) => `vec4(${x.min.toFixed(3)}, ${x.max.toFixed(3)}, ${x.dens.toFixed(3)}, 0.0)`;
      const v3 = (x: GrowSpec) => `vec3(0.0, ${x.clearMin.toFixed(3)}, 0.0)`;
      sh.vertexShader = sh.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        ${GROW_GLSL_CORE(`(aFl.x < 0.5 ? ${v4(g)} : ${v4(b)})`, `(aFl.x < 0.5 ? ${v3(g)} : ${v3(b)})`)}
        float gOpen = clamp((uGrowLevel - ${BLOSSOM_FROM.toFixed(3)} - 0.12 * gT) / ${BLOSSOM_RANGE.toFixed(3)}, 0.0, 1.0);
        float gPop = gOpen * (1.0 + 0.4 * sin(gOpen * 3.14159));
        float gCl = step(0.02, gVis) * mix(gAx.y, 1.0, gClr);
        transformed *= gPop * gCl * mix(0.8, 1.2, gLv);
        transformed += vec3(aFl.z, aFl.y * gS, aFl.w);`
      );
    };
    mat.customProgramCacheKey = () => 'decor_blossom';
    const im = new THREE.InstancedMesh(geo, mat, cap);
    im.name = 'decor_blossom';
    im.count = 0;
    im.frustumCulled = false;
    im.castShadow = false;
    im.receiveShadow = false;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.visible = false;
    this.blossoms = im;
    this.group.add(im);
  }

  /** Feed the eased vibrance level (drives every plant's growth) and the growth-wave origin (player xz). */
  public setGrowth(level: number, center?: { x: number; z: number }): void {
    this.growLevel = level;
    this.growU.uGrowLevel.value = level;
    if (center) this.growU.uGrowCenter.value.set(center.x, 0, center.z);
    this.applyBlossomVisible();
  }

  /** Hero position on screen (drawing-buffer px, origin bottom-left) and cutaway radius in px; r = 0 turns it off. */
  public setHeroScreen(x: number, y: number, r: number): void {
    this.growU.uHeroPx.value.set(x, y, r);
  }

  /** Clearance discs (x, z, radius): foliage ducks inside them so the hero and enemy telegraphs are never hidden. */
  public setClear(zones: { x: number; z: number; r: number }[]): void {
    const arr = this.growU.uClear.value;
    for (let i = 0; i < GROW_CLEAR_SLOTS; i++) {
      const z = zones[i];
      if (z) arr[i].set(z.x, z.z, z.r, 0);
      else arr[i].set(0, 0, 0, 0);
    }
  }

  private applyBlossomVisible(): void {
    this.blossoms.visible = DECOR_DENSITY[this.quality] > 0 && this.blossoms.count > 0 && this.growLevel > BLOSSOM_FROM;
  }

  /** Stats from a CPU replica of the growth shader (same seeds, same formula) for the growth() debug hook. */
  public growthStats(near?: { x: number; z: number; r: number }, findDense = false): GrowthStats {
    const level = this.growLevel;
    const c = this.growU.uGrowCenter.value;
    const clear = this.growU.uClear.value;
    const out = {} as GrowthStats['kinds'];
    let nearOut: GrowthStats['near'];
    const rip = { n0: 0, s0: 0, n1: 0, s1: 0 };
    if (near) nearOut = { x: near.x, z: near.z, r: near.r, instances: 0, maxHeight: 0, rawMaxHeight: 0 };
    for (const kind of ['grass', 'bush', 'tree'] as GrowKind[]) {
      const im = this.meshes.get(kind)!;
      const seed = (im.geometry.getAttribute('aSeed') as THREE.InstancedBufferAttribute).array as Float32Array;
      const sp = GROW_SPEC[kind];
      let visible = 0;
      let sum = 0;
      let mx = 0;
      let mn = Infinity;
      let cleared = 0;
      const shown = im.visible ? im.count : 0;
      for (let i = 0; i < shown; i++) {
        const x = im.instanceMatrix.array[i * 16 + 12];
        const z = im.instanceMatrix.array[i * 16 + 14];
        const spotS = im.instanceMatrix.array[i * 16 + 0] || 1; // uniform scale (yaw-rotated: use column length)
        const sx = Math.hypot(im.instanceMatrix.array[i * 16 + 0], im.instanceMatrix.array[i * 16 + 2]) || spotS;
        let clr = 1;
        for (const z4 of clear) if (z4.z > 0) clr = Math.min(clr, sstep(z4.z * 0.5, z4.z, Math.hypot(x - z4.x, z - z4.y)));
        // growth factor ignoring the hero/enemy clearance (that is reported separately under `near` / `cleared`)
        const g = growAt(sp, seed[i * 2], seed[i * 2 + 1], level, Math.hypot(x - c.x, z - c.z), 1);
        const gc = clr < 0.99 ? growAt(sp, seed[i * 2], seed[i * 2 + 1], level, Math.hypot(x - c.x, z - c.z), clr) : g;
        if (clr < 0.99) cleared++;
        if (g.vis > 0.5) {
          visible++;
          sum += g.scale;
          mx = Math.max(mx, g.scale);
          mn = Math.min(mn, g.scale);
        }
        if (kind === 'grass') {
          const dd = Math.hypot(x - c.x, z - c.z);
          if (g.vis > 0.5 && dd < 12) {
            rip.n0++;
            rip.s0 += g.scale;
          } else if (g.vis > 0.5 && dd > 28) {
            rip.n1++;
            rip.s1 += g.scale;
          }
        }
        if (nearOut && kind !== 'tree' && Math.hypot(x - nearOut.x, z - nearOut.z) <= nearOut.r) {
          nearOut.instances++;
          nearOut.maxHeight = Math.max(nearOut.maxHeight, gc.scale * sx * this.topOf[kind]);
          const raw = growAt(sp, seed[i * 2], seed[i * 2 + 1], level, Math.hypot(x - c.x, z - c.z), 1);
          nearOut.rawMaxHeight = Math.max(nearOut.rawMaxHeight, raw.scale * sx * this.topOf[kind]);
        }
      }
      out[kind] = {
        count: shown,
        visible,
        cleared,
        meanScale: visible ? +(sum / visible).toFixed(3) : 0,
        maxScale: +mx.toFixed(3),
        minScale: visible ? +mn.toFixed(3) : 0,
        spec: { min: sp.min, max: sp.max, dens: sp.dens },
      };
    }
    let open = 0;
    for (const b of this.blossomOpen) {
      const t = 0.5 * b.sa + 0.5 * Math.min(1, Math.hypot(b.x - c.x, b.z - c.z) / GROW_RIPPLE_M);
      const o = Math.min(1, Math.max(0, (level - BLOSSOM_FROM - 0.12 * t) / BLOSSOM_RANGE));
      const f = GROW_SPEC[b.kind].dens + (1 - GROW_SPEC[b.kind].dens) * Math.min(1, level / 0.75);
      if (o > 0.5 && sstep(b.sb - 0.1, b.sb, f) > 0.5) open++;
    }
    let dense: GrowthStats['dense'] = null;
    if (findDense) {
      const gm = this.meshes.get('grass')!;
      const a = gm.instanceMatrix.array;
      const idx: number[] = [];
      for (let i = 0; i < gm.count; i++) if (Math.hypot(a[i * 16 + 12] - c.x, a[i * 16 + 14] - c.z) < 14) idx.push(i);
      let best = -1;
      // (a grass-occlusion probe: ignore tufts right beside a chest / crate, which would hide the hero by themselves)
      const solid = this.pickups.filter((p) => p.def.kind !== 'mote' && !p.done);
      for (const i of idx) {
        if (solid.some((p) => Math.hypot(p.def.x - a[i * 16 + 12], p.def.z - a[i * 16 + 14]) < 2.2)) continue;
        let nb = 0;
        for (const j of idx) if (Math.hypot(a[i * 16 + 12] - a[j * 16 + 12], a[i * 16 + 14] - a[j * 16 + 14]) < 1.2) nb++;
        if (nb > best) {
          best = nb;
          dense = { x: a[i * 16 + 12], z: a[i * 16 + 14], neighbours: nb };
        }
      }
    }
    const ripple = { nearMean: rip0(rip, 0), farMean: rip0(rip, 1), nearN: rip.n0, farN: rip.n1 };
    return { level, center: { x: c.x, z: c.z }, kinds: out, ripple, dense, clear: clear.filter((z4) => z4.z > 0).map((z4) => ({ x: +z4.x.toFixed(2), z: +z4.y.toFixed(2), r: z4.z })), blossoms: { count: this.blossoms.visible ? this.blossomN : 0, open: this.blossoms.visible ? open : 0, meshVisible: this.blossoms.visible }, near: nearOut };
  }

  /** Tint of the drifting motes (vibrance palette). */
  public setParticleTint(c: THREE.Color): void {
    // raw-output shader: hand it display-space (sRGB) values
    (this.particleMat.uniforms.uTint.value as THREE.Color).copy(c).convertLinearToSRGB();
  }

  public setQuality(q: DecorQuality): void {
    this.quality = q;
    if (this.islands.length) this.setWindow(this.islands, this.doneIds());
    this.applyQuality();
  }

  private applyQuality(): void {
    const d = DECOR_DENSITY[this.quality];
    this.particles.visible = d > 0;
    (this.particles.geometry as THREE.BufferGeometry).setDrawRange(0, Math.round(IslandDecor.PARTICLES * d));
    for (const id of ['grass', 'bush', 'tree', 'rock', 'float_rock', 'bird', 'carp'] as PropId[]) {
      const im = this.meshes.get(id)!;
      im.visible = d > 0 && im.count > 0;
    }
    this.applyBlossomVisible();
  }

  private doneIds(): Set<string> {
    return new Set(this.pickups.filter((p) => p.done).map((p) => p.def.id));
  }

  /**
   * Rebuild all instance buffers for the islands in the stream window.
   * `done` = pickup ids already used (opened chests persist; broken crates / taken motes reset on returning home).
   */
  public setWindow(islands: IslandDef[], done: Set<string>): void {
    this.islands = islands;
    const d = DECOR_DENSITY[this.quality];
    const fill = (id: PropId, items: { spot: DecorSpot; color: number }[], yOff = 0) => {
      const im = this.meshes.get(id)!;
      const cap = IslandDecor.CAP[id];
      const seedAttr = im.geometry.getAttribute('aSeed') as THREE.InstancedBufferAttribute | undefined;
      const placed: { spot: DecorSpot; sa: number; sb: number }[] = [];
      let n = 0;
      for (const it of items) {
        if (n >= cap) break;
        if (seedAttr) {
          const [sa, sb] = growSeed(it.spot.x, it.spot.z);
          seedAttr.setXY(n, sa, sb);
          placed.push({ spot: it.spot, sa, sb });
        }
        this.e.set(0, it.spot.r, 0);
        this.q.setFromEuler(this.e);
        this.s.setScalar(it.spot.s);
        this.v.set(it.spot.x, it.spot.y + yOff, it.spot.z);
        this.m.compose(this.v, this.q, this.s);
        im.setMatrixAt(n, this.m);
        im.setColorAt(n, this.col.set(this.sources[id] === 'registry' ? nearWhite(it.color) : it.color));
        n++;
      }
      im.count = n;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.visible = n > 0 && d > 0;
      if (seedAttr) seedAttr.needsUpdate = true;
      return placed;
    };
    const take = <T>(arr: T[]) => arr.slice(0, Math.round(arr.length * d));
    const grass: { spot: DecorSpot; color: number }[] = [];
    const bush: typeof grass = [];
    const tree: typeof grass = [];
    const rock: typeof grass = [];
    const flt: typeof grass = [];
    for (const isl of islands) {
      const pal = PALETTES[isl.decor.palette];
      const leafTint = this.col.set(pal.leaf).lerp(new THREE.Color(1, 1, 1), 0.35).getHex();
      for (const s of take(isl.decor.grass)) grass.push({ spot: s, color: pal.grass });
      for (const s of take(isl.decor.bushes)) bush.push({ spot: s, color: pal.leaf });
      for (const s of take(isl.decor.trees)) tree.push({ spot: s, color: leafTint });
      for (const s of take(isl.decor.rocks)) rock.push({ spot: s, color: pal.rock });
      for (const s of take(isl.decor.floaters)) flt.push({ spot: s, color: pal.rock });
    }
    const grassPlaced = fill('grass', grass);
    const bushPlaced = fill('bush', bush);
    fill('tree', tree);
    this.fillBlossoms(grassPlaced, bushPlaced, d);
    fill('rock', rock);
    fill('float_rock', flt);

    // Birds
    const prevFlocks = new Map(this.flocks.map((f) => [f.island, f]));
    this.flocks = [];
    this.birds = [];
    if (d > 0) {
      for (const isl of islands) {
        const fl = isl.decor.flock;
        if (!fl) continue;
        const prev = prevFlocks.get(isl.index);
        const fi = this.flocks.length;
        this.flocks.push({ island: isl.index, cx: fl.x, cy: fl.y, cz: fl.z, scatter: prev?.scatter ?? 0, scatters: prev?.scatters ?? 0 });
        const nb = Math.max(1, Math.round(fl.n * (d < 1 ? 0.6 : 1)));
        for (let k = 0; k < nb && this.birds.length < IslandDecor.CAP.bird; k++) {
          const ang = (k / nb) * Math.PI * 2;
          const rad = 3 + (k % 3) * 0.8;
          this.birds.push({ flock: fi, slot: this.birds.length, ang, rad, h: (k % 2) * 0.6, speed: 0.6 + (k % 3) * 0.12, pos: new THREE.Vector3(fl.x + Math.cos(ang) * rad, fl.y, fl.z + Math.sin(ang) * rad), vel: new THREE.Vector3() });
        }
      }
    }
    const bim = this.meshes.get('bird')!;
    bim.count = this.birds.length;
    bim.visible = this.birds.length > 0;

    // Pickups
    this.pickups = [];
    const slots: Record<string, number> = Object.fromEntries(IslandDecor.SLOT_KEYS.map((k) => [k, 0]));
    for (const isl of islands) {
      for (const p of isl.pickups) {
        const sk = slotKey(p);
        const cap = IslandDecor.CAP[slotMeshes(sk)[0]];
        if (slots[sk] >= cap) continue;
        const isDone = done.has(p.id);
        this.pickups.push({ def: p, island: isl.index, slot: slots[sk]++, done: isDone, anim: isDone ? 1 : 0, variant: chestVariant(p) });
      }
    }
    for (const sk of IslandDecor.SLOT_KEYS) {
      for (const id of slotMeshes(sk)) {
        const im = this.meshes.get(id)!;
        im.count = slots[sk];
        im.visible = im.count > 0;
      }
    }
    for (const p of this.pickups) this.writePickup(p);
    for (const sk of IslandDecor.SLOT_KEYS) for (const id of slotMeshes(sk)) this.meshes.get(id)!.instanceMatrix.needsUpdate = true;
    for (const id of ['chest_body', 'chest_lid'] as PropId[]) {
      const ic = this.meshes.get(id)!.instanceColor;
      if (ic) ic.needsUpdate = true;
    }
  }

  private static readonly SLOT_KEYS = ['chest', ...CHEST_VARIANTS.map((v) => `chest_${v}`), 'crate', 'mote'];

  /** Flowers for ~30% of grass tufts and two per bush, anchored to the parent's matrix + seeds so they grow with it. */
  private fillBlossoms(
    grass: { spot: DecorSpot; sa: number; sb: number }[],
    bush: { spot: DecorSpot; sa: number; sb: number }[],
    d: number
  ): void {
    const im = this.blossoms;
    const cap = IslandDecor.BLOSSOM_CAP;
    const seed = im.geometry.getAttribute('aSeed') as THREE.InstancedBufferAttribute;
    const fl = im.geometry.getAttribute('aFl') as THREE.InstancedBufferAttribute;
    const COLORS = [0xff7fb0, 0xfff1f4, 0xc9a6ff, 0xff9db0, 0x9fe3ff, 0xffffff];
    this.blossomOpen = [];
    let n = 0;
    const put = (kind: GrowKind, p: { spot: DecorSpot; sa: number; sb: number }, h: number, ox: number, oz: number, k: number): void => {
      if (n >= cap) return;
      this.e.set(0, p.spot.r, 0);
      this.q.setFromEuler(this.e);
      this.m.compose(this.v.set(p.spot.x, p.spot.y, p.spot.z), this.q, this.s.setScalar(p.spot.s));
      im.setMatrixAt(n, this.m);
      im.setColorAt(n, this.col.set(COLORS[Math.floor(fr(p.sa * 53.1 + k * 7.7) * COLORS.length)]));
      seed.setXY(n, p.sa, p.sb);
      fl.setXYZW(n, kind === 'grass' ? 0 : 1, h, ox, oz);
      this.blossomOpen.push({ x: p.spot.x, z: p.spot.z, sa: p.sa, sb: p.sb, kind });
      n++;
    };
    if (d > 0) {
      const gTop = this.topOf.grass;
      const bb = this.meshes.get('bush')!.geometry.boundingBox!;
      const bW = Math.min(bb.max.x - bb.min.x, bb.max.z - bb.min.z);
      for (const p of grass) {
        if (fr(p.sa * 91.7 + p.sb * 13.3) >= 0.3) continue;
        put('grass', p, gTop * 0.92, (fr(p.sa * 17.3) - 0.5) * 0.12, (fr(p.sb * 23.1) - 0.5) * 0.12, 0);
      }
      for (const p of bush) {
        for (let k = 0; k < 2; k++) {
          const a = fr(p.sa * 31.7 + k * 0.5) * Math.PI * 2;
          const rr = bW * 0.22 * (0.35 + 0.65 * fr(p.sb * 19.9 + k));
          const h = this.topOf.bush * (0.97 - 0.22 * (rr / (bW * 0.5)) ** 2);
          put('bush', p, h, Math.cos(a) * rr, Math.sin(a) * rr, k + 1);
        }
      }
    }
    im.count = n;
    this.blossomN = n;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    seed.needsUpdate = true;
    fl.needsUpdate = true;
    this.applyBlossomVisible();
  }

  private writePickup(p: PickupState): void {
    const d = p.def;
    if (d.kind === 'chest' || d.kind === 'loot') {
      // Models are baked at final size (scale 1); Tim's loot chests use their per-variant hinge, secret caches xp_cache's.
      const v = p.variant;
      const [body, lid, glow] = slotMeshes(v ? `chest_${v}` : 'chest').map((id) => this.meshes.get(id)!);
      const hinge = v ? CHEST_HINGE[v] : CHEST_HINGE.common;
      this.q.identity();
      this.m.compose(this.v.set(d.x, d.y, d.z), this.q, this.s.setScalar(1));
      body.setMatrixAt(p.slot, this.m);
      if (glow) glow.setMatrixAt(p.slot, this.m);
      const open = 1 - Math.pow(1 - p.anim, 3);
      this.q.setFromEuler(this.e.set(CHEST_OPEN_ANGLE * open, 0, 0));
      this.m.compose(this.v.set(d.x + hinge[0], d.y + hinge[1], d.z + hinge[2]), this.q, this.s.setScalar(1));
      lid.setMatrixAt(p.slot, this.m);
    } else if (d.kind === 'crate') {
      this.q.setFromEuler(this.e.set(0, (d.x * 7.1) % Math.PI, 0));
      this.m.compose(this.v.set(d.x, d.y, d.z), this.q, this.s.setScalar(p.done ? 0 : 1));
      this.meshes.get('crate')!.setMatrixAt(p.slot, this.m);
    } else {
      const t = this.time.value;
      this.q.setFromEuler(this.e.set(0, t * 2 + d.x, 0));
      this.m.compose(this.v.set(d.x, d.y + Math.sin(t * 2.4 + d.z) * 0.12, d.z), this.q, this.s.setScalar(p.done ? 0 : 1));
      this.meshes.get('mote')!.setMatrixAt(p.slot, this.m);
    }
  }

  /** Debug / runtime: add one pickup (e.g. a loot chest) to the live window without a rebuild. Gone on the next setWindow. */
  public addRuntimePickup(def: PickupDef, island: number): PickupState | null {
    const sk = slotKey(def);
    const used = this.pickups.filter((q) => slotKey(q.def) === sk).length;
    const ids = slotMeshes(sk);
    if (used >= IslandDecor.CAP[ids[0]]) return null;
    const p: PickupState = { def, island, slot: used, done: false, anim: 0, variant: chestVariant(def) };
    this.pickups.push(p);
    for (const id of ids) {
      const im = this.meshes.get(id)!;
      im.count = used + 1;
      im.visible = true;
    }
    this.writePickup(p);
    for (const id of ids) {
      const im = this.meshes.get(id)!;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
    return p;
  }

  public markDone(p: PickupState): void {
    p.done = true;
    if (p.def.kind === 'crate' && this.debris.length < IslandDecor.CAP.crate_debris_a) {
      const used = new Set(this.debris.map((q) => q.slot));
      let slot = 0;
      while (used.has(slot)) slot++;
      const a = Math.random() * Math.PI * 2;
      this.debris.push({ slot, t: 0, x: p.def.x, y: p.def.y + 0.3, z: p.def.z, vx: Math.cos(a) * 1.5, vy: 4.2, vz: Math.sin(a) * 1.5, ry: a, spin: 6 + Math.random() * 6 });
    }
    if (p.def.kind !== 'chest' && p.def.kind !== 'loot') {
      this.writePickup(p);
      this.meshes.get(p.def.kind)!.instanceMatrix.needsUpdate = true;
    }
  }

  /** Beacon on the next island's entry, so the main path always reads forward. null hides it. */
  public setBeacon(at: { x: number; y: number; z: number } | null): void {
    this.beaconAt = at;
    const im = this.meshes.get('beacon')!;
    im.count = at ? 1 : 0;
    im.visible = !!at;
    this.beam.visible = !!at;
    if (at) {
      this.m.makeTranslation(at.x, at.y, at.z);
      im.setMatrixAt(0, this.m);
      im.instanceMatrix.needsUpdate = true;
      this.beam.position.set(at.x, at.y, at.z);
    }
  }

  public update(dt: number, player: { x: number; y: number; z: number }, camTarget: THREE.Vector3): void {
    this.time.value += dt;
    const t = this.time.value;
    (this.particleMat.uniforms.uCenter.value as THREE.Vector3).copy(camTarget);
    // pickups (motes spin/bob, chest lids animate)
    const dirtyLids = new Set<PropId>();
    let anyMote = false;
    for (const p of this.pickups) {
      if (p.def.kind === 'mote' && !p.done) {
        this.writePickup(p);
        anyMote = true;
      } else if ((p.def.kind === 'chest' || p.def.kind === 'loot') && p.done && p.anim < 1) {
        p.anim = Math.min(1, p.anim + dt / 0.45);
        this.writePickup(p);
        dirtyLids.add(slotMeshes(slotKey(p.def))[1]);
      }
    }
    if (anyMote) this.meshes.get('mote')!.instanceMatrix.needsUpdate = true;
    for (const id of dirtyLids) this.meshes.get(id)!.instanceMatrix.needsUpdate = true;
    if (this.beaconAt) {
      const s = 1 + Math.sin(t * 2.2) * 0.04;
      this.m.compose(this.v.set(this.beaconAt.x, this.beaconAt.y, this.beaconAt.z), this.q.identity(), this.s.set(1, s, 1));
      this.meshes.get('beacon')!.setMatrixAt(0, this.m);
      this.meshes.get('beacon')!.instanceMatrix.needsUpdate = true;
      (this.beam.material as THREE.MeshBasicMaterial).opacity = 0.11 + Math.sin(t * 1.6) * 0.04;
    }
    this.updateDebris(dt);
    this.updateCarp(dt, player);
    // birds
    if (!this.birds.length) return;
    for (const f of this.flocks) {
      const near = Math.hypot(player.x - f.cx, player.z - f.cz) < 7 && Math.abs(player.y - (f.cy - 6)) < 6;
      if (near && f.scatter <= 0) {
        f.scatter = 4.5;
        f.scatters++;
        this.onScatter?.();
      } else if (f.scatter > 0 && !near) f.scatter -= dt;
      else if (f.scatter > 0) f.scatter = Math.max(f.scatter, 1.0);
    }
    const im = this.meshes.get('bird')!;
    for (const b of this.birds) {
      const f = this.flocks[b.flock];
      b.ang += b.speed * dt;
      let tx = f.cx + Math.cos(b.ang) * b.rad;
      let ty = f.cy + b.h + Math.sin(t * 0.9 + b.slot) * 0.3;
      let tz = f.cz + Math.sin(b.ang) * b.rad;
      if (f.scatter > 0) {
        const away = Math.atan2(b.pos.z - player.z, b.pos.x - player.x);
        tx = player.x + Math.cos(away) * 16;
        tz = player.z + Math.sin(away) * 16;
        ty = f.cy + 5 + (b.slot % 3);
      }
      const k = f.scatter > 0 ? 3.2 : 1.4;
      b.vel.x += ((tx - b.pos.x) * k - b.vel.x) * Math.min(1, dt * 2.5);
      b.vel.y += ((ty - b.pos.y) * k - b.vel.y) * Math.min(1, dt * 2.5);
      b.vel.z += ((tz - b.pos.z) * k - b.vel.z) * Math.min(1, dt * 2.5);
      b.pos.addScaledVector(b.vel, dt);
      const yaw = Math.atan2(b.vel.x, b.vel.z);
      this.q.setFromEuler(this.e.set(0, yaw, 0));
      this.m.compose(b.pos, this.q, this.s.setScalar(f.scatter > 0 ? 1.1 : 1));
      im.setMatrixAt(b.slot, this.m);
    }
    im.instanceMatrix.needsUpdate = true;
  }

  private updateDebris(dt: number): void {
    const im = this.meshes.get('crate_debris_a')!;
    if (!this.debris.length) {
      im.visible = false;
      return;
    }
    let max = 0;
    for (let k = this.debris.length - 1; k >= 0; k--) {
      const b = this.debris[k];
      b.t += dt;
      b.vy -= 22 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      const s = b.t > 0.9 ? 0 : 1 - Math.max(0, b.t - 0.6) / 0.3;
      this.q.setFromEuler(this.e.set(b.t * b.spin * 0.6, b.ry + b.t * b.spin, b.t * b.spin * 0.3));
      this.m.compose(this.v.set(b.x, b.y, b.z), this.q, this.s.setScalar(s));
      im.setMatrixAt(b.slot, this.m);
      if (b.t > 0.9) this.debris.splice(k, 1);
      else max = Math.max(max, b.slot + 1);
    }
    im.count = max;
    im.visible = max > 0;
    im.instanceMatrix.needsUpdate = true;
  }

  /** Void carp: a few leap out of the void beside the window and dive back (decoration only). */
  private updateCarp(dt: number, player: { x: number; y: number; z: number }): void {
    const im = this.meshes.get('carp')!;
    const want = DECOR_DENSITY[this.quality] > 0 ? (this.quality === 'high' ? 3 : 1) : 0;
    while (this.carp.length < want) this.carp.push({ t: 0, dur: 1.8, wait: 1 + this.carp.length * 1.7, x0: 0, z0: 0, dx: 1, dz: 0 });
    if (this.carp.length > want) this.carp.length = want;
    im.count = this.carp.length;
    im.visible = want > 0;
    if (!want) return;
    this.carp.forEach((c, i) => {
      if (c.wait > 0) {
        c.wait -= dt;
        if (c.wait <= 0) {
          const side = Math.random() < 0.5 ? -1 : 1;
          c.x0 = player.x + (Math.random() - 0.3) * 24;
          c.z0 = player.z + side * (13 + Math.random() * 8);
          const a = Math.random() * Math.PI * 2;
          c.dx = Math.cos(a) * 4;
          c.dz = Math.sin(a) * 4;
          c.t = 0;
          c.dur = 1.6 + Math.random() * 0.6;
        }
        this.m.makeScale(0, 0, 0);
        im.setMatrixAt(i, this.m);
        return;
      }
      c.t += dt;
      const u = c.t / c.dur;
      if (u >= 1) {
        c.wait = 2 + Math.random() * 5;
        return;
      }
      const y = player.y - 11 + Math.sin(u * Math.PI) * 6.5;
      const vy = Math.cos(u * Math.PI);
      const yaw = Math.atan2(c.dx, c.dz);
      this.q.setFromEuler(this.e.set(-vy * 1.1, yaw, Math.sin(u * 9) * 0.15, 'YXZ'));
      this.m.compose(this.v.set(c.x0 + c.dx * u, y, c.z0 + c.dz * u), this.q, this.s.setScalar(1.3));
      im.setMatrixAt(i, this.m);
    });
    this.e.order = 'XYZ';
    im.instanceMatrix.needsUpdate = true;
  }

  /** CPU mirror of the tree occlusion fade weight (vOcc in the tree shader) for every live tree: debug / tests. */
  public treeFades(): { x: number; z: number; fade: number }[] {
    const im = this.meshes.get('tree')!;
    const hero = this.growU.uClear.value[0];
    const out: { x: number; z: number; fade: number }[] = [];
    const ss = (a: number, b: number, x: number) => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    for (let i = 0; i < im.count; i++) {
      im.getMatrixAt(i, this.m);
      const x = this.m.elements[12];
      const z = this.m.elements[14];
      const rx = x - hero.x;
      const rz = z - hero.y;
      const along = (rx + rz) * Math.SQRT1_2;
      const lat = Math.abs(rx - rz) * Math.SQRT1_2;
      const fade = hero.z > 0 ? ss(-0.9, 0.3, along) * (1 - ss(6, 8, along)) * (1 - ss(1.7, 2.7, lat)) : 0;
      out.push({ x: +x.toFixed(2), z: +z.toFixed(2), fade: +fade.toFixed(3) });
    }
    return out;
  }

  public stats(): Record<string, unknown> {
    const counts: Record<string, number> = {};
    let draws = 0;
    for (const [id, im] of this.meshes) {
      counts[id] = im.count;
      if (im.visible && im.count > 0) draws++;
    }
    if (this.blossoms.visible && this.blossoms.count > 0) draws++;
    counts.blossom = this.blossoms.count;
    if (this.particles.visible) draws++;
    if (this.beam.visible) draws++;
    return {
      quality: this.quality,
      density: DECOR_DENSITY[this.quality],
      counts,
      particles: this.particles.visible ? (this.particles.geometry as THREE.BufferGeometry).drawRange.count : 0,
      draws,
      birds: this.birds.length,
      flocks: this.flocks.map((f) => ({ island: f.island, x: f.cx, y: f.cy, z: f.cz, scattered: f.scatter > 0, scatters: f.scatters })),
      birdPositions: this.birds.map((b) => ({ island: this.flocks[b.flock].island, x: +b.pos.x.toFixed(2), y: +b.pos.y.toFixed(2), z: +b.pos.z.toFixed(2) })),
      pickups: {
        chests: this.pickups.filter((p) => p.def.kind === 'chest').length,
        loot: Object.fromEntries(CHEST_VARIANTS.map((v) => [v, this.pickups.filter((p) => p.variant === v).length])),
        crates: this.pickups.filter((p) => p.def.kind === 'crate').length,
        motes: this.pickups.filter((p) => p.def.kind === 'mote').length,
        done: this.pickups.filter((p) => p.done).length,
      },
      palettes: [...new Set(this.islands.map((i) => PALETTES[i.decor.palette].name))],
      sources: this.sources,
      debris: this.debris.length,
      carpLeaping: this.carp.filter((c) => c.wait <= 0).length,
    };
  }

  public dispose(): void {
    for (const im of this.meshes.values()) {
      im.geometry.dispose();
      (im.material as THREE.Material).dispose();
      im.dispose();
    }
    this.blossoms.geometry.dispose();
    (this.blossoms.material as THREE.Material).dispose();
    this.blossoms.dispose();
    this.particles.geometry.dispose();
    this.particleMat.dispose();
    this.beam.geometry.dispose();
    (this.beam.material as THREE.Material).dispose();
    this.group.removeFromParent();
  }
}
