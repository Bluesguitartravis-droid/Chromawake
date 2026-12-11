// Tim's islands kit (assets/models/islands/*.glb, via the asset registry "kit" block): dresses the streamed islands with
// tile / cliff / trim / hanging pieces. All kit pieces share one palette material (COLOR_0), so every placement of every
// island in the window is merged into ONE geometry: 1 toon draw + 1 ink hull + the shadow pass, no matter the island count.
// Per-island geometry is cached, so moving the window only concatenates arrays. Collision stays on the gameplay blocks.
import * as THREE from 'three';
import { markCrisp } from './Graphics';
import { applyVibrance } from './Vibrance';
import type { LoadedProp } from '../assets/registry';
import type { Block, } from './World';
import type { IslandDef } from './Islands';

export const KIT_KEYS = [
  'island_top_tile_a', 'island_top_tile_b', 'island_top_tile_grass', 'island_top_tile_corner',
  'island_cliff_a', 'island_cliff_b', 'island_cliff_corner', 'island_edge_trim', 'island_edge_trim_corner',
  'island_hang_rock_a', 'island_hang_rock_b', 'island_hang_roots_a', 'island_hang_roots_b',
] as const;
export type KitKey = (typeof KIT_KEYS)[number];

export const TILE_T = 0.3;
export const KIT_DEPTH = 4.5;
const ROT = { pz: 0, px: Math.PI / 2, nz: Math.PI, nx: -Math.PI / 2 } as const;
const cornerRot = (sx: number, sz: number) => (sx > 0 ? (sz > 0 ? 0 : Math.PI / 2) : sz > 0 ? -Math.PI / 2 : Math.PI);

export interface KitPlacement {
  key: KitKey;
  x: number;
  y: number;
  z: number;
  rotY: number;
  /** Cell size in world x / z (2 = a full cell; the last row/column of a block absorbs any remainder). */
  wx: number;
  wz: number;
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Cells along one axis: 2 m each, the last one takes the remainder (0.6..2.6 m, merged into the previous cell if tiny). */
function cells(min: number, max: number): { c: number; w: number }[] {
  const L = max - min;
  let n = Math.max(1, Math.floor(L / 2));
  if (L - n * 2 > 0.6) n += 1;
  const out: { c: number; w: number }[] = [];
  let x = min;
  for (let i = 0; i < n; i++) {
    const w = i === n - 1 ? max - x : 2;
    out.push({ c: x + w / 2, w });
    x += w;
  }
  return out;
}

/** Placements for one block. `corridor` z-range gets stone tiles (the main path), elsewhere a third are grass tiles. */
export function assembleBlock(b: Block, rand: () => number, opts: { hang: boolean; corridor: { minZ: number; maxZ: number } | null; neighbors?: readonly Block[] }): KitPlacement[] {
  // An edge cell is open (no cliff / trim / corner) when the ground just past it is a neighbour at the same height or higher
  // (split floors around a sunken bowl, the bowl's own rim). Older layouts have no such neighbours, so nothing changes there.
  const nb = opts.neighbors ?? [];
  const covered = (x: number, z: number): boolean => nb.some((o) => o !== b && o.top >= b.top - 0.01 && x >= o.minX && x <= o.maxX && z >= o.minZ && z <= o.maxZ);
  const out: KitPlacement[] = [];
  const xs = cells(b.minX, b.maxX);
  const zs = cells(b.minZ, b.maxZ);
  for (let i = 0; i < xs.length; i++) {
    for (let j = 0; j < zs.length; j++) {
      const { c: x, w: wx } = xs[i];
      const { c: z, w: wz } = zs[j];
      const e = {
        nx: i === 0 && !covered(b.minX - 0.3, z),
        px: i === xs.length - 1 && !covered(b.maxX + 0.3, z),
        nz: j === 0 && !covered(x, b.minZ - 0.3),
        pz: j === zs.length - 1 && !covered(x, b.maxZ + 0.3),
      };
      const ex = e.px && !e.nx ? 1 : e.nx && !e.px ? -1 : 0;
      const ez = e.pz && !e.nz ? 1 : e.nz && !e.pz ? -1 : 0;
      const yT = b.top - TILE_T;
      const yC = b.top - KIT_DEPTH;
      if (ex && ez && !(e.px && e.nx) && !(e.pz && e.nz)) {
        const r = cornerRot(ex, ez);
        out.push({ key: 'island_top_tile_corner', x, y: yT, z, rotY: r, wx, wz }, { key: 'island_cliff_corner', x, y: yC, z, rotY: r, wx, wz }, { key: 'island_edge_trim_corner', x, y: yT, z, rotY: r, wx, wz });
        continue;
      }
      const onPath = opts.corridor && z > opts.corridor.minZ && z < opts.corridor.maxZ;
      const r0 = rand();
      const tile: KitKey = onPath ? (r0 < 0.55 ? 'island_top_tile_a' : 'island_top_tile_b') : r0 < 0.4 ? 'island_top_tile_a' : r0 < 0.6 ? 'island_top_tile_b' : 'island_top_tile_grass';
      out.push({ key: tile, x, y: yT, z, rotY: Math.floor(rand() * 4) * (Math.PI / 2), wx, wz });
      // The fixed iso camera looks from +X+Z, so -X / -Z cliffs, trims and hangers are always back-facing: skip them (~16% of the
      // kit tris). Corner pieces stay so silhouettes keep their rounded ends.
      for (const k of ['px', 'pz'] as const) {
        if (!e[k]) continue;
        out.push({ key: rand() < 0.6 ? 'island_cliff_a' : 'island_cliff_b', x, y: yC, z, rotY: ROT[k], wx, wz });
        out.push({ key: 'island_edge_trim', x, y: yT, z, rotY: ROT[k], wx, wz });
        if (opts.hang && rand() < (k === 'px' || k === 'pz' ? 0.6 : 0.25)) {
          const keys: KitKey[] = ['island_hang_rock_a', 'island_hang_rock_b', 'island_hang_roots_a', 'island_hang_roots_b'];
          const cs = Math.cos(ROT[k]);
          const sn = Math.sin(ROT[k]);
          const lz = -0.35;
          const lx = (rand() - 0.5) * 0.8;
          out.push({ key: keys[Math.floor(rand() * 4)], x: x + lx * cs + lz * sn, y: yC + 0.15, z: z - lx * sn + lz * cs, rotY: rand() * 6.28, wx: 2, wz: 2 });
        }
      }
    }
  }
  return out;
}

/** All placements for one island (floors + branch hang; terraces / stairs sink their cliffs into the floor below). */
export function assembleIsland(isl: IslandDef, seed: number): KitPlacement[] {
  const rand = rng((seed * 7919) ^ (isl.index * 104729));
  const out: KitPlacement[] = [];
  for (const b of isl.blocks) {
    if (/_gt\d/.test(b.name)) continue; // v0.3.5 gauntlet platforms are drawn by GauntletView
    const ground = b.top <= isl.top + 1e-6; // floors and the branch
    out.push(...assembleBlock(b, rand, { hang: ground, corridor: ground && !/branch/.test(b.name) ? isl.corridor : null, neighbors: isl.blocks }));
  }
  return out;
}

interface Packed {
  pos: Float32Array;
  nor: Float32Array;
  col: Float32Array;
  tris: number;
  /** Vertex count (floats/3) of the leading non-tile part (cliffs, trims, corners, hangers): only that part gets the ink hull. */
  hullFloats: number;
}

export class IslandKit {
  public readonly group = new THREE.Group();
  private mesh: THREE.Mesh;
  private hull: THREE.Mesh;
  private cache = new Map<number, Packed>();
  private pieces = new Map<KitKey, { pos: Float32Array; nor: Float32Array; col: Float32Array }>();
  public placements = 0;
  public tris = 0;
  public hullTris = 0;

  /** `models` must contain every KIT_KEYS entry (check `IslandKit.ready` first). */
  constructor(models: Map<string, LoadedProp>, gradient: THREE.Texture) {
    for (const k of KIT_KEYS) {
      const lp = models.get(k)!;
      const g = lp.geometry;
      this.pieces.set(k, {
        pos: g.getAttribute('position').array as Float32Array,
        nor: g.getAttribute('normal').array as Float32Array,
        col: g.getAttribute('color').array as Float32Array,
      });
    }
    const mat = new THREE.MeshToonMaterial({ color: 0xffffff, vertexColors: true, gradientMap: gradient });
    mat.name = 'Mat_EnvPalette_kit';
    applyVibrance(mat);
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    this.mesh.name = 'isl_kit';
    // No shadow-map pass for the kit (it would re-render every kit triangle); islands still receive shadows.
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    const ink = new THREE.ShaderMaterial({
      uniforms: { uOutlineWidth: { value: 0.032 }, uColor: { value: new THREE.Color(0x1c1a17) } },
      vertexShader: 'uniform float uOutlineWidth; void main(){ vec3 p = position + normalize(normal) * uOutlineWidth; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }',
      fragmentShader: 'uniform vec3 uColor; void main(){ gl_FragColor = vec4(uColor, 1.0); }',
      side: THREE.BackSide,
    });
    markCrisp(ink);
    this.hull = new THREE.Mesh(new THREE.BufferGeometry(), ink);
    this.hull.name = 'isl_kit_ink';
    this.hull.frustumCulled = false;
    this.group.add(this.mesh, this.hull);
    this.group.name = 'isl_kit_group';
  }

  public static ready(models: Map<string, LoadedProp>): boolean {
    return KIT_KEYS.every((k) => models.has(k));
  }

  private pack(isl: IslandDef, seed: number, tint: THREE.Color): Packed {
    // Edge pieces first, so the ink hull can be a prefix of the merged buffers (flat tiles never show a hull from this camera).
    const isTile = (k: KitKey) => k.startsWith('island_top_tile');
    const all = assembleIsland(isl, seed);
    const list = [...all.filter((p) => !isTile(p.key)), ...all.filter((p) => isTile(p.key))];
    let hullFloats = 0;
    for (const p of list) if (!isTile(p.key)) hullFloats += this.pieces.get(p.key)!.pos.length;
    let n = 0;
    for (const p of list) n += this.pieces.get(p.key)!.pos.length;
    const pos = new Float32Array(n);
    const nor = new Float32Array(n);
    const col = new Float32Array(n);
    let o = 0;
    const m = new THREE.Matrix4();
    const nm = new THREE.Matrix3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const t = new THREE.Vector3();
    const v = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    for (const p of list) {
      const src = this.pieces.get(p.key)!;
      const even = Math.abs(Math.sin(p.rotY)) < 0.5;
      const lx = even ? p.wx : p.wz;
      const lz = even ? p.wz : p.wx;
      q.setFromAxisAngle(up, p.rotY);
      s.set(lx / 2, 1, lz / 2);
      m.compose(t.set(p.x, p.y, p.z), q, s);
      nm.getNormalMatrix(m);
      for (let i = 0; i < src.pos.length; i += 3) {
        v.set(src.pos[i], src.pos[i + 1], src.pos[i + 2]).applyMatrix4(m);
        pos[o + i] = v.x;
        pos[o + i + 1] = v.y;
        pos[o + i + 2] = v.z;
        v.set(src.nor[i], src.nor[i + 1], src.nor[i + 2]).applyMatrix3(nm).normalize();
        nor[o + i] = v.x;
        nor[o + i + 1] = v.y;
        nor[o + i + 2] = v.z;
        col[o + i] = src.col[i] * tint.r;
        col[o + i + 1] = src.col[i + 1] * tint.g;
        col[o + i + 2] = src.col[i + 2] * tint.b;
      }
      o += src.pos.length;
    }
    this.placements += list.length;
    return { pos, nor, col, tris: n / 9, hullFloats };
  }

  /** Rebuild the merged window geometry. `tintFor` = a near-white per-island multiplier (palette variety). */
  public invalidate(index: number): void {
    this.cache.delete(index);
  }

  public setWindow(islands: IslandDef[], seed: number, tintFor: (isl: IslandDef) => number): void {
    const keep = new Set(islands.map((i) => i.index));
    for (const k of [...this.cache.keys()]) if (!keep.has(k)) this.cache.delete(k);
    this.placements = 0;
    const parts: Packed[] = [];
    for (const isl of islands) {
      let pk = this.cache.get(isl.index);
      if (!pk) {
        pk = this.pack(isl, seed, new THREE.Color(tintFor(isl)));
        this.cache.set(isl.index, pk);
      }
      parts.push(pk);
    }
    let n = 0;
    let h = 0;
    for (const p of parts) {
      n += p.pos.length;
      h += p.hullFloats;
    }
    const pos = new Float32Array(n);
    const nor = new Float32Array(n);
    const col = new Float32Array(n);
    const hpos = new Float32Array(h);
    const hnor = new Float32Array(h);
    let o = 0;
    let ho = 0;
    for (const p of parts) {
      pos.set(p.pos, o);
      nor.set(p.nor, o);
      col.set(p.col, o);
      o += p.pos.length;
      hpos.set(p.pos.subarray(0, p.hullFloats), ho);
      hnor.set(p.nor.subarray(0, p.hullFloats), ho);
      ho += p.hullFloats;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.BufferAttribute(hpos, 3));
    hg.setAttribute('normal', new THREE.BufferAttribute(hnor, 3));
    this.mesh.geometry.dispose();
    this.hull.geometry.dispose();
    this.mesh.geometry = g;
    this.hull.geometry = hg;
    this.tris = n / 9;
    this.hullTris = h / 9;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    (this.hull.material as THREE.Material).dispose();
    this.group.removeFromParent();
  }
}
