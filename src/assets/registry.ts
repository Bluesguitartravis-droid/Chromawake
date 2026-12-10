// Runtime asset registry (assets/registry.json): maps decoration prop ids to optional GLB models and
// sound cues to optional WAVs. Anything missing, null or failing to load falls back to the built-in
// procedural placeholder (props) or an existing SFX key (cues), so art/audio can drop in without code changes.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { LoopKey, SfxKey } from '../audio';
import { LOOP_GAIN, LOOP_KEYS } from '../audio';
import { KIT_KEYS } from '../systems/IslandKit';
import type { KitKey } from '../systems/IslandKit';

export const PROP_IDS = ['grass', 'bush', 'tree', 'rock', 'float_rock', 'bird', 'chest_body', 'chest_lid', 'chest_body_free', 'chest_lid_free', 'chest_glow_free', 'chest_body_common', 'chest_lid_common', 'chest_glow_common', 'chest_body_uncommon', 'chest_lid_uncommon', 'chest_glow_uncommon', 'chest_body_legendary', 'chest_lid_legendary', 'chest_glow_legendary', 'crate', 'crate_debris_a', 'crate_debris_b', 'crate_debris_c', 'mote', 'beacon', 'carp'] as const;
export type PropId = (typeof PROP_IDS)[number];
export const CUE_IDS = ['chest_open', 'crate_break', 'mote_pickup', 'bird_flap'] as const;
export type CueId = (typeof CUE_IDS)[number];

export interface PropEntry {
  model: string | null;
  scale: number;
  sway: number;
  maxTris: number;
}
export interface CueEntry {
  file: string | null;
  fallback: SfxKey | null;
  volume: number;
  detune: number;
  loop?: boolean;
}
export interface AssetRegistry {
  version: number;
  props: Record<PropId, PropEntry>;
  sfx: Record<CueId, CueEntry>;
  loops: Record<LoopKey, { file: string; gain: number }>;
  /** Island kit pieces (Tim): key -> GLB path; null or missing = no kit (plain merged blocks). */
  kit: Partial<Record<KitKey, string | null>>;
}

const P = (sway: number, maxTris: number): PropEntry => ({ model: null, scale: 1, sway, maxTris });
export const DEFAULT_REGISTRY: AssetRegistry = {
  version: 1,
  props: {
    grass: P(1, 60), bush: P(0.5, 300), tree: P(0.25, 900), rock: P(0, 200), float_rock: P(0, 200), bird: P(0, 120),
    chest_body: P(0, 400), chest_lid: P(0, 300),
    chest_body_free: P(0, 400), chest_lid_free: P(0, 300), chest_glow_free: P(0, 60), chest_body_common: P(0, 400), chest_lid_common: P(0, 300), chest_glow_common: P(0, 60),
    chest_body_uncommon: P(0, 400), chest_lid_uncommon: P(0, 300), chest_glow_uncommon: P(0, 60), chest_body_legendary: P(0, 400), chest_lid_legendary: P(0, 300), chest_glow_legendary: P(0, 60),
    crate: P(0, 200), crate_debris_a: P(0, 60), crate_debris_b: P(0, 60), crate_debris_c: P(0, 60),
    mote: P(0, 80), beacon: P(0, 400), carp: P(0, 200),
  },
  sfx: {
    chest_open: { file: 'assets/audio/chest_open.wav', fallback: 'wave_clear', volume: 0.85, detune: 0 },
    crate_break: { file: 'assets/audio/crate_break.wav', fallback: 'hit', volume: 0.8, detune: 0 },
    mote_pickup: { file: 'assets/audio/xp_pickup.wav', fallback: 'ui_click', volume: 0.55, detune: 0 },
    bird_flap: { file: 'assets/audio/call_bird_2.wav', fallback: 'dash', volume: 0.7, detune: 0 },
  },
  loops: Object.fromEntries(LOOP_KEYS.map((k) => [k, { file: `assets/audio/${k}.ogg`, gain: LOOP_GAIN[k] }])) as AssetRegistry['loops'],
  kit: {},
};

/** A loaded replacement model, flattened into one geometry (position, normal, color) for instancing. */
export interface LoadedProp {
  geometry: THREE.BufferGeometry;
  map: THREE.Texture | null;
  tris: number;
}

export class AssetRegistryLoader {
  public registry: AssetRegistry = DEFAULT_REGISTRY;
  public readonly models = new Map<PropId, LoadedProp>();
  /** Loaded island-kit pieces (all-or-nothing use: see IslandKit.ready). */
  public readonly kit = new Map<string, LoadedProp>();
  public readonly status: Record<string, string> = {};

  public async load(url = 'assets/registry.json'): Promise<void> {
    try {
      const resp = await fetch(url);
      if (resp.ok) {
        const j = (await resp.json()) as Partial<AssetRegistry>;
        this.registry = {
          version: j.version ?? 1,
          props: { ...DEFAULT_REGISTRY.props, ...(j.props ?? {}) } as AssetRegistry['props'],
          sfx: { ...DEFAULT_REGISTRY.sfx, ...(j.sfx ?? {}) } as AssetRegistry['sfx'],
          loops: { ...DEFAULT_REGISTRY.loops, ...(j.loops ?? {}) } as AssetRegistry['loops'],
          kit: { ...(j.kit ?? {}) },
        };
      }
    } catch {
      this.registry = DEFAULT_REGISTRY;
    }
    const loader = new GLTFLoader();
    const kitTasks = KIT_KEYS.map(async (k) => {
      const path = this.registry.kit[k];
      if (!path) return;
      try {
        const lp = flatten((await loader.loadAsync(path)).scene, 1);
        if (lp) this.kit.set(k, lp);
        else this.status[`kit:${k}`] = 'failed: no meshes';
      } catch (err) {
        this.status[`kit:${k}`] = `failed: ${String((err as Error)?.message ?? err)}`;
      }
    });
    await Promise.all(kitTasks);
    this.status.kit = `${this.kit.size}/${KIT_KEYS.length} pieces`;
    await Promise.all(
      PROP_IDS.map(async (id) => {
        const e = this.registry.props[id];
        if (!e || !e.model) {
          this.status[id] = 'placeholder';
          return;
        }
        try {
          const gltf = await loader.loadAsync(e.model);
          // Tim's v0.3.0 loot chests: the body files also carry Chest_Glow; that is drawn by its own unlit chest_glow_* slot.
          const lp = flatten(gltf.scene, e.scale ?? 1, id.startsWith('chest_body_'));
          if (!lp) throw new Error('no meshes');
          this.models.set(id, lp);
          this.status[id] = lp.tris > e.maxTris ? `model (${lp.tris} tris, over ${e.maxTris} budget)` : `model (${lp.tris} tris)`;
        } catch (err) {
          this.status[id] = `placeholder (failed: ${String((err as Error)?.message ?? err)})`;
        }
      })
    );
  }
}

/** Merge every mesh under `root` (world transforms applied) into one non-indexed geometry with vertex colours. */
function flatten(root: THREE.Object3D, scale: number, skipGlow = false): LoadedProp | null {
  root.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  let map: THREE.Texture | null = null;
  const tmp = new THREE.Color();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (skipGlow && /Glow/.test(((Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material | undefined)?.name ?? '')) return;
    let g = m.geometry.clone();
    g = g.index ? g.toNonIndexed() : g;
    g.applyMatrix4(m.matrixWorld);
    if (scale !== 1) g.scale(scale, scale, scale);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
    const n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    const src = g.getAttribute('color');
    tmp.copy(mat?.color ?? new THREE.Color(1, 1, 1));
    for (let i = 0; i < n; i++) {
      const r = src ? src.getX(i) : 1;
      const gg = src ? src.getY(i) : 1;
      const b = src ? src.getZ(i) : 1;
      col[i * 3] = r * tmp.r;
      col[i * 3 + 1] = gg * tmp.g;
      col[i * 3 + 2] = b * tmp.b;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', g.getAttribute('position'));
    out.setAttribute('normal', g.getAttribute('normal'));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const uv = g.getAttribute('uv');
    if (mat?.map && uv) {
      map = map ?? mat.map;
      out.setAttribute('uv', uv);
    } else {
      out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    }
    parts.push(out);
  });
  if (!parts.length) return null;
  const geometry = mergeGeometries(parts, false);
  if (!geometry) return null;
  return { geometry, map, tris: geometry.getAttribute('position').count / 3 };
}

export const assetRegistry = new AssetRegistryLoader();
