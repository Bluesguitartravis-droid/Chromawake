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
}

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

const PLACEHOLDERS: Record<PropId, () => THREE.BufferGeometry> = {
  grass: grassGeo, bush: bushGeo, tree: treeGeo, rock: rockGeo, float_rock: floatRockGeo, bird: birdGeo,
  chest_body: chestBodyGeo, chest_lid: chestLidGeo, crate: crateGeo, mote: moteGeo, beacon: beaconGeo,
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

export class IslandDecor {
  public readonly group = new THREE.Group();
  public quality: DecorQuality = 'high';
  public pickups: PickupState[] = [];
  /** Fired when a flock scatters (sound hook). */
  public onScatter: (() => void) | null = null;
  public flocks: Flock[] = [];
  private birds: Bird[] = [];
  private readonly time = { value: 0 };
  private meshes = new Map<PropId, THREE.InstancedMesh>();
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
    chest_body: 24, chest_lid: 24, crate: 48, mote: 120, beacon: 1,
    crate_debris_a: 16, crate_debris_b: 0, crate_debris_c: 0, carp: 4,
  };
  private static readonly PARTICLES = 160;

  constructor(gradient: THREE.Texture, private readonly assets: AssetRegistryLoader) {
    this.group.name = 'island_decor';
    const mk = (id: PropId, deform: Deform, amount: number, basic = false): void => {
      const lp = assets.models.get(id);
      const geo = lp ? lp.geometry : PLACEHOLDERS[id]();
      this.sources[id] = lp ? 'registry' : 'placeholder';
      const mat = basic
        ? new THREE.MeshBasicMaterial({ vertexColors: true, map: lp?.map ?? null })
        : new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: gradient, map: lp?.map ?? null, side: id === 'grass' || id === 'bird' ? THREE.DoubleSide : THREE.FrontSide });
      const sway = (assets.registry.props[id]?.sway ?? 1) * amount;
      if (deform !== 'none') this.deform(mat, deform, sway);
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
    mk('grass', 'sway', 0.5);
    mk('bush', 'sway', 0.06);
    mk('tree', 'sway', 0.04);
    mk('rock', 'none', 0);
    mk('float_rock', 'bob', 1);
    mk('bird', 'flap', 1);
    mk('chest_body', 'none', 0);
    mk('chest_lid', 'none', 0);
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

  private deform(mat: THREE.Material, kind: Deform, amount: number): void {
    const time = this.time;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = time;
      sh.uniforms.uAmt = { value: amount };
      sh.vertexShader = 'uniform float uTime;\nuniform float uAmt;\n' + sh.vertexShader;
      let body = '';
      if (kind === 'sway') {
        body = `float h = max(transformed.y, 0.0);
          float ph = instanceMatrix[3][0]*0.37 + instanceMatrix[3][2]*0.21;
          float w = sin(uTime*1.7 + ph) + 0.35*sin(uTime*3.1 + ph*1.7);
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
    mat.customProgramCacheKey = () => `decor_${kind}`;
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
      let n = 0;
      for (const it of items) {
        if (n >= cap) break;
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
    fill('grass', grass);
    fill('bush', bush);
    fill('tree', tree);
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
    const slots: Record<string, number> = { chest: 0, crate: 0, mote: 0 };
    for (const isl of islands) {
      for (const p of isl.pickups) {
        const cap = IslandDecor.CAP[p.kind === 'chest' ? 'chest_body' : p.kind];
        if (slots[p.kind] >= cap) continue;
        const isDone = done.has(p.id);
        this.pickups.push({ def: p, island: isl.index, slot: slots[p.kind]++, done: isDone, anim: isDone ? 1 : 0 });
      }
    }
    for (const id of ['chest_body', 'chest_lid', 'crate', 'mote'] as PropId[]) {
      const im = this.meshes.get(id)!;
      const kind = id === 'chest_lid' || id === 'chest_body' ? 'chest' : id;
      im.count = slots[kind];
      im.visible = im.count > 0;
    }
    for (const p of this.pickups) this.writePickup(p);
    for (const id of ['chest_body', 'chest_lid', 'crate', 'mote'] as PropId[]) this.meshes.get(id)!.instanceMatrix.needsUpdate = true;
  }

  private writePickup(p: PickupState): void {
    const d = p.def;
    if (d.kind === 'chest') {
      const yaw = 0;
      this.q.setFromEuler(this.e.set(0, yaw, 0));
      this.m.compose(this.v.set(d.x, d.y, d.z), this.q, this.s.setScalar(1));
      this.meshes.get('chest_body')!.setMatrixAt(p.slot, this.m);
      const open = 1 - Math.pow(1 - p.anim, 3);
      this.q.setFromEuler(this.e.set(-1.95 * open, yaw, 0));
      this.m.compose(this.v.set(d.x, d.y + 0.55, d.z - 0.3), this.q, this.s.setScalar(1));
      this.meshes.get('chest_lid')!.setMatrixAt(p.slot, this.m);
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

  public markDone(p: PickupState): void {
    p.done = true;
    if (p.def.kind === 'crate' && this.debris.length < IslandDecor.CAP.crate_debris_a) {
      const used = new Set(this.debris.map((q) => q.slot));
      let slot = 0;
      while (used.has(slot)) slot++;
      const a = Math.random() * Math.PI * 2;
      this.debris.push({ slot, t: 0, x: p.def.x, y: p.def.y + 0.3, z: p.def.z, vx: Math.cos(a) * 1.5, vy: 4.2, vz: Math.sin(a) * 1.5, ry: a, spin: 6 + Math.random() * 6 });
    }
    if (p.def.kind !== 'chest') {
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
    let dirtyChest = false;
    let anyMote = false;
    for (const p of this.pickups) {
      if (p.def.kind === 'mote' && !p.done) {
        this.writePickup(p);
        anyMote = true;
      } else if (p.def.kind === 'chest' && p.done && p.anim < 1) {
        p.anim = Math.min(1, p.anim + dt / 0.45);
        this.writePickup(p);
        dirtyChest = true;
      }
    }
    if (anyMote) this.meshes.get('mote')!.instanceMatrix.needsUpdate = true;
    if (dirtyChest) this.meshes.get('chest_lid')!.instanceMatrix.needsUpdate = true;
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

  public stats(): Record<string, unknown> {
    const counts: Record<string, number> = {};
    let draws = 0;
    for (const [id, im] of this.meshes) {
      counts[id] = im.count;
      if (im.visible && im.count > 0) draws++;
    }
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
    this.particles.geometry.dispose();
    this.particleMat.dispose();
    this.beam.geometry.dispose();
    (this.beam.material as THREE.Material).dispose();
    this.group.removeFromParent();
  }
}
