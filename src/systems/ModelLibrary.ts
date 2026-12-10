import * as THREE from 'three';
import { applyVibrance, type GradeClass } from './Vibrance';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { markCrisp } from './Graphics';

export type ModelKey =
  | 'huekeeper'
  | 'ash_porter'
  | 'gull_drone'
  | 'rope_wight'
  | 'dock_capstan'
  | 'harbor_pillar'
  | 'harbor_crate'
  | 'harbor_bollard'
  | 'harbor_colossus'
  | 'level_portal'
  | 'home_shrine';

/**
 * File per key. Enemies use Tim's v2 merged drop-ins (same pivots, fewer meshes); if a v2 file is missing the old one loads.
 * `optional` keys may be absent entirely (instantiate() then returns an empty group and callers keep their placeholder).
 */
const MODEL_FILES: Record<ModelKey, { file: string; fallback?: string; optional?: boolean }> = {
  huekeeper: { file: 'assets/models/huekeeper_v2.glb', fallback: 'assets/models/huekeeper.glb' },
  ash_porter: { file: 'assets/models/ash_porter_v2.glb', fallback: 'assets/models/ash_porter.glb' },
  gull_drone: { file: 'assets/models/gull_drone_v2.glb', fallback: 'assets/models/gull_drone.glb' },
  rope_wight: { file: 'assets/models/rope_wight_v2.glb', fallback: 'assets/models/rope_wight.glb' },
  dock_capstan: { file: 'assets/models/dock_capstan_v2.glb', fallback: 'assets/models/dock_capstan.glb' },
  harbor_pillar: { file: 'assets/models/harbor_pillar.glb' },
  harbor_crate: { file: 'assets/models/harbor_crate.glb' },
  harbor_bollard: { file: 'assets/models/harbor_bollard.glb' },
  harbor_colossus: { file: 'assets/models/characters/harbor_colossus_v2.glb', optional: true },
  level_portal: { file: 'assets/models/characters/level_portal_v2.glb', optional: true },
  home_shrine: { file: 'assets/models/islands/home_shrine.glb', optional: true },
};
/** Keys whose pivot is NOT at their lowest point (skip the drop-to-y=0 normalisation). */
const NO_NORMALIZE = (key: string) => key === 'gull_drone' || key.startsWith('island_hang_') || key.startsWith('ambient_');
const PROP_KEYS = new Set<string>(['harbor_pillar', 'harbor_crate', 'harbor_bollard', 'level_portal', 'home_shrine']);

export interface LoadedTextures {
  stoneFloor: THREE.Texture;
  stoneFloorNormal: THREE.Texture;
  stoneFloorRoughness: THREE.Texture;
  pillarStone: THREE.Texture;
  pillarStoneNormal: THREE.Texture;
  crateWood: THREE.Texture;
  harborWater: THREE.Texture;
  toonGradient: THREE.DataTexture;
}

function createToonGradientTexture(): THREE.DataTexture {
  // 4-step cel shading ramp with crisp dark shadow & bright bone highlight
  const data = new Uint8Array([
    82, 82, 82, 255,
    152, 152, 152, 255,
    218, 218, 218, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function createInkOutlineMaterial(width: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uOutlineWidth: { value: width },
      uColor: { value: new THREE.Color(0x1c1a17) },
    },
    vertexShader: `
      uniform float uOutlineWidth;
      void main() {
        vec3 pos = position + normalize(normal) * uOutlineWidth;
        #ifdef USE_INSTANCING
        pos = (instanceMatrix * vec4(pos, 1.0)).xyz;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
      }
    `,
    side: THREE.BackSide,
  });
}

export class ModelLibrary {
  private templates = new Map<ModelKey, THREE.Group>();
  /** Which file each key actually loaded from (debug / tests). */
  public readonly files: Partial<Record<ModelKey, string>> = {};

  public has(key: ModelKey): boolean {
    return this.templates.has(key);
  }
  public textures!: LoadedTextures;
  private outlineMatChar = createInkOutlineMaterial(0.026);
  private outlineMatProp = createInkOutlineMaterial(0.032);

  /** Which vibrance grade a model's (non-emissive) materials get: the hero is never graded; enemies follow at half strength. */
  private gradeFor(key: ModelKey): GradeClass | null {
    if (key === 'huekeeper') return null;
    if (key === 'ash_porter' || key === 'gull_drone' || key === 'rope_wight' || key === 'dock_capstan' || key === 'harbor_colossus') return 'enemy';
    return 'world';
  }

  public async loadAll(): Promise<void> {
    const texLoader = new THREE.TextureLoader();
    const loadTex = (url: string, isColor: boolean, repeatX = 1, repeatY = 1): Promise<THREE.Texture> =>
      new Promise((resolve, reject) => {
        texLoader.load(
          url,
          (tex) => {
            tex.wrapS = THREE.RepeatWrapping;
            tex.wrapT = THREE.RepeatWrapping;
            tex.repeat.set(repeatX, repeatY);
            if (isColor) {
              tex.colorSpace = THREE.SRGBColorSpace;
            }
            tex.needsUpdate = true;
            resolve(tex);
          },
          undefined,
          (err) => reject(err)
        );
      });

    const [
      stoneFloor,
      stoneFloorNormal,
      stoneFloorRoughness,
      pillarStone,
      pillarStoneNormal,
      crateWood,
      harborWater,
    ] = await Promise.all([
      loadTex('assets/textures/harbor_stone_tile.png', true, 7, 5.5),
      loadTex('assets/textures/harbor_stone_normal.png', false, 7, 5.5),
      loadTex('assets/textures/harbor_stone_roughness.png', false, 7, 5.5),
      loadTex('assets/textures/pillar_stone_tile.png', true, 2, 2),
      loadTex('assets/textures/pillar_stone_normal.png', false, 2, 2),
      loadTex('assets/textures/crate_wood_tile.png', true, 1, 1),
      loadTex('assets/textures/harbor_water_tile.png', true, 14, 14),
    ]);

    this.textures = {
      stoneFloor,
      stoneFloorNormal,
      stoneFloorRoughness,
      pillarStone,
      pillarStoneNormal,
      crateWood,
      harborWater,
      toonGradient: createToonGradientTexture(),
    };

    const gltfLoader = new GLTFLoader();
    const keys = Object.keys(MODEL_FILES) as ModelKey[];

    await Promise.all(
      keys.map(async (key) => {
        const spec = MODEL_FILES[key];
        let gltf;
        try {
          gltf = await gltfLoader.loadAsync(spec.file);
          this.files[key] = spec.file;
        } catch (err) {
          if (spec.fallback) {
            gltf = await gltfLoader.loadAsync(spec.fallback);
            this.files[key] = spec.fallback;
          } else if (spec.optional) {
            this.files[key] = 'missing';
            return;
          } else throw err;
        }
        const root = gltf.scene;
        this.stylizeScene(root, key);
        // Normalize bottom to y = 0 (except hovering / hanging pieces)
        if (!NO_NORMALIZE(key)) {
          const box = new THREE.Box3().setFromObject(root);
          if (Number.isFinite(box.min.y)) {
            root.position.y -= box.min.y;
          }
        }
        const wrapper = new THREE.Group();
        wrapper.name = `${key}_wrapper`;
        wrapper.add(root);
        this.templates.set(key, wrapper);
      })
    );
  }

  private stylizeScene(root: THREE.Object3D, key: ModelKey): void {
    const isProp = PROP_KEYS.has(key);
    const outlineMat = isProp ? this.outlineMatProp : this.outlineMatChar;

    const meshesToOutline: THREE.Mesh[] = [];
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      // v0.3.3 caster set: characters cast (callers tag hero / enemy / boss roles); props only receive.
      obj.castShadow = !isProp;
      obj.receiveShadow = true;

      const srcMat = obj.material as THREE.MeshStandardMaterial;
      const matName = srcMat?.name ?? '';

      // Emissive accents stay crisp unlit/emissive for strong cel-shaded pop
      const isEmissive =
        matName.includes('Blade') ||
        matName.includes('Eye') ||
        matName.includes('Glow') ||
        matName.includes('Core');

      let mapTex: THREE.Texture | null = null;
      let normalMap: THREE.Texture | null = null;
      if (matName.includes('PillarStone') || matName.includes('CapstanStone')) {
        mapTex = this.textures.pillarStone;
        normalMap = this.textures.pillarStoneNormal;
      } else if (matName.includes('CrateWood')) {
        mapTex = this.textures.crateWood;
      }

      if (isEmissive) {
        const isCrimson = matName.includes('Blade') || matName.includes('Eye');
        const baseC = isCrimson ? new THREE.Color(0xd90429) : srcMat.color.clone();
        const emC = isCrimson
          ? new THREE.Color(0xff2a3a)
          : srcMat.emissive && srcMat.emissive.getHex() !== 0
            ? srcMat.emissive.clone()
            : srcMat.color.clone();
        const toon = new THREE.MeshToonMaterial({
          color: baseC,
          emissive: emC,
          emissiveIntensity: isCrimson ? 0.55 : 0.65,
          gradientMap: this.textures.toonGradient,
        });
        toon.name = matName;
        markCrisp(toon, 'glow'); // blade / eye / core glows bypass the painterly grade / bloom
        // v0.3.3: glows are neither fogged nor tone mapped (ACES washed the blade to pink as the light warmed), so the hero's
        // vermilion and the eye / core glows read the same, fully saturated, at every vibrance tier.
        toon.fog = false;
        toon.toneMapped = false;
        obj.material = toon;
      } else {
        // v2 art keeps its palette in COLOR_0 (linear) with a white colour factor: pass vertex colours through and keep the
        // factor as-is (it is already linear from GLTFLoader), so palette meshes no longer render white / double-tinted.
        const vtx = !!srcMat.vertexColors && !!obj.geometry.getAttribute('color');
        const baseColor = mapTex && !vtx ? new THREE.Color(0xffffff) : srcMat.color.clone();
        const toon = new THREE.MeshToonMaterial({
          color: baseColor,
          vertexColors: vtx,
          map: vtx ? null : mapTex,
          normalMap: normalMap,
          normalScale: new THREE.Vector2(0.75, 0.75),
          gradientMap: this.textures.toonGradient,
        });
        toon.name = matName;
        toon.userData.baseColor = baseColor.clone();
        const grade = this.gradeFor(key);
        if (grade) applyVibrance(toon, grade);
        obj.material = toon;
      }

      // Skip outlines on tiny eye beads so glowing eyes don't turn black
      if (!matName.includes('Eye') && !matName.includes('Core') && !matName.includes('Glow')) {
        meshesToOutline.push(obj);
      }
    });

    for (const m of meshesToOutline) {
      const outline = new THREE.Mesh(m.geometry, outlineMat);
      outline.name = `${m.name}_outline`;
      outline.castShadow = false;
      outline.receiveShadow = false;
      m.add(outline);
    }
  }

  /**
   * v0.3.3: many copies of a static prop as ONE InstancedMesh per template mesh (ink hulls included; their shader is
   * instancing-aware). Materials are the shared template ones. Draws = template meshes, not copies x meshes.
   */
  public instanced(key: ModelKey, placements: THREE.Matrix4[]): THREE.Group {
    const g = new THREE.Group();
    g.name = `${key}_instanced`;
    const tpl = this.templates.get(key);
    if (!tpl || !placements.length) return g;
    tpl.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(tpl.matrixWorld).invert();
    const local = new THREE.Matrix4();
    const m = new THREE.Matrix4();
    tpl.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      local.multiplyMatrices(inv, o.matrixWorld);
      const im = new THREE.InstancedMesh(o.geometry, o.material, placements.length);
      im.name = o.name.endsWith('_outline') ? `${o.name.slice(0, -8)}_inst_outline` : `${o.name}_inst`;
      for (let i = 0; i < placements.length; i++) im.setMatrixAt(i, m.multiplyMatrices(placements[i], local));
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = false;
      im.receiveShadow = o.receiveShadow;
      im.computeBoundingSphere();
      g.add(im);
    });
    return g;
  }

  public instantiate(key: ModelKey, cloneMaterials = true): THREE.Group {
    const tpl = this.templates.get(key);
    if (!tpl) {
      return new THREE.Group();
    }
    const clone = tpl.clone(true);
    if (cloneMaterials) {
      clone.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material && !obj.name.endsWith('_outline')) {
          const clonedMat = (obj.material as THREE.Material).clone();
          if (obj.material.userData?.baseColor) {
            clonedMat.userData.baseColor = (obj.material.userData.baseColor as THREE.Color).clone();
          }
          // Material.clone() drops onBeforeCompile: re-attach the shared-uniform vibrance grade.
          const vc = obj.material.userData?.vibClass as GradeClass | undefined;
          if (vc) applyVibrance(clonedMat, vc);
          if (obj.material.userData?.crisp) {
            const kind = obj.material.userData.crisp as 'ink' | 'glow';
            clonedMat.userData.crisp = false;
            markCrisp(clonedMat, kind);
          }
          obj.material = clonedMat;
        }
      });
    }
    return clone;
  }
}
