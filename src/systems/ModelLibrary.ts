import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export type ModelKey =
  | 'huekeeper'
  | 'ash_porter'
  | 'gull_drone'
  | 'rope_wight'
  | 'dock_capstan'
  | 'harbor_pillar'
  | 'harbor_crate'
  | 'harbor_bollard';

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
  public textures!: LoadedTextures;
  private outlineMatChar = createInkOutlineMaterial(0.026);
  private outlineMatProp = createInkOutlineMaterial(0.032);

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
    const keys: ModelKey[] = [
      'huekeeper',
      'ash_porter',
      'gull_drone',
      'rope_wight',
      'dock_capstan',
      'harbor_pillar',
      'harbor_crate',
      'harbor_bollard',
    ];

    await Promise.all(
      keys.map(async (key) => {
        const gltf = await gltfLoader.loadAsync(`assets/models/${key}.glb`);
        const root = gltf.scene;
        this.stylizeScene(root, key);
        // Normalize bottom to y = 0 (except gull_drone which hovers)
        if (key !== 'gull_drone') {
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
    const isProp = key === 'harbor_pillar' || key === 'harbor_crate' || key === 'harbor_bollard';
    const outlineMat = isProp ? this.outlineMatProp : this.outlineMatChar;

    const meshesToOutline: THREE.Mesh[] = [];
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.castShadow = true;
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
        obj.material = toon;
      } else {
        const baseColor = mapTex ? new THREE.Color(0xffffff) : srcMat.color.clone();
        const toon = new THREE.MeshToonMaterial({
          color: baseColor,
          map: mapTex,
          normalMap: normalMap,
          normalScale: new THREE.Vector2(0.75, 0.75),
          gradientMap: this.textures.toonGradient,
        });
        toon.name = matName;
        toon.userData.baseColor = baseColor.clone();
        obj.material = toon;
      }

      // Skip outlines on tiny eye beads so glowing eyes don't turn black
      if (!matName.includes('Eye') && !matName.includes('Core')) {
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
          obj.material = clonedMat;
        }
      });
    }
    return clone;
  }
}
