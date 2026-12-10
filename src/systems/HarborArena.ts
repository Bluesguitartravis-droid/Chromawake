import * as THREE from 'three';
import { ARENA_CRATES, ARENA_HALF_D, ARENA_HALF_W, ARENA_PILLARS, PALETTE } from '../constants';
import { ModelLibrary } from './ModelLibrary';
import { applyVibrance, palette } from './Vibrance';
import { HEMI_INTENSITY, SHADOW_MAP_HIGH } from './Graphics';

interface PaintDecal3D {
  mesh: THREE.Mesh;
  baseOpacity: number;
}

interface PaintParticle3D {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

interface FogWisp3D {
  mesh: THREE.Mesh;
  baseX: number;
  baseZ: number;
  speed: number;
  phase: number;
  baseOpacity: number;
}

const MAX_PAINT_DECALS = 160;

export class HarborArena {
  public group = new THREE.Group();
  private scene: THREE.Scene;
  private models: ModelLibrary;

  private floorMat!: THREE.MeshStandardMaterial;
  private waterMat!: THREE.MeshStandardMaterial;
  private waterTex!: THREE.Texture;
  private trimMat!: THREE.MeshToonMaterial;

  private pillarGroups: Array<{ x: number; z: number; group: THREE.Group }> = [];
  private fogWisps: FogWisp3D[] = [];
  private paintDecals: PaintDecal3D[] = [];
  private paintParticles: PaintParticle3D[] = [];

  private splatTextures: THREE.CanvasTexture[] = [];
  private splatPlaneGeo = new THREE.PlaneGeometry(1, 1);
  private particleGeo = new THREE.IcosahedronGeometry(0.11, 0);

  private hemiLight!: THREE.HemisphereLight;
  private sunLight!: THREE.DirectionalLight;
  private readonly waterU = { time: { value: 0 }, high: { value: 1 } };

  /** The sun (its shadow camera is fitted per frame by Game3D on high). */
  public get sun(): THREE.DirectionalLight {
    return this.sunLight;
  }

  public setWaterQuality(high: boolean): void {
    this.waterU.high.value = high ? 1 : 0;
  }

  public get waterHigh(): boolean {
    return this.waterU.high.value > 0.5;
  }

  private vibrancy = 0;

  // Bleached vs Vivid color endpoints for progressive harbor restoration
  private readonly bleachedFog = new THREE.Color(0xc9c5bd);
  private readonly bleachedFloorTint = new THREE.Color(0xeae6dd);
  private readonly bleachedWaterTint = new THREE.Color(0x8e8b84);
  private readonly vividWaterTint = new THREE.Color(0x47868a);

  constructor(scene: THREE.Scene, models: ModelLibrary) {
    this.scene = scene;
    this.models = models;
    this.buildTextures();
    this.buildLighting();
    this.buildArenaGeometry();
    applyVibrance(this.floorMat);
    applyVibrance(this.waterMat);
    applyVibrance(this.trimMat);
    this.scene.add(this.group);
  }

  private buildTextures(): void {
    // 4 ink-rimmed cel-shaded paint splat textures
    const specs = [
      { r: 42, blobs: 10, seed: 17 },
      { r: 48, blobs: 12, seed: 39 },
      { r: 36, blobs: 8, seed: 61 },
      { r: 50, blobs: 14, seed: 89 },
    ];
    for (const sp of specs) {
      const size = 192;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d')!;
      const cx = size / 2;
      const cy = size / 2;
      ctx.clearRect(0, 0, size, size);

      let s = sp.seed;
      const rand = () => {
        s = (s * 16807) % 2147483647;
        return (s - 1) / 2147483646;
      };

      const pts: Array<[number, number]> = [];
      const steps = 20;
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const rad = sp.r * (0.58 + rand() * 0.48);
        pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]);
      }

      // Dark ink rim
      ctx.fillStyle = '#2B0D12';
      ctx.beginPath();
      pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px + 2, py + 2) : ctx.lineTo(px + 2, py + 2)));
      ctx.closePath();
      ctx.fill();

      // Main white tintable splash
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
      ctx.closePath();
      ctx.fill();

      // Satellite ink droplets
      for (let i = 0; i < sp.blobs; i++) {
        const a = rand() * Math.PI * 2;
        const d = sp.r * (0.65 + rand() * 0.92);
        const bx = cx + Math.cos(a) * d;
        const by = cy + Math.sin(a) * d;
        const br = 4 + rand() * 8;
        ctx.beginPath();
        ctx.ellipse(bx, by, br * 1.35, br * 0.72, a, 0, Math.PI * 2);
        ctx.fill();
      }

      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      this.splatTextures.push(tex);
    }
  }

  private buildLighting(): void {
    this.scene.background = this.bleachedFog.clone();
    this.scene.fog = new THREE.FogExp2(this.bleachedFog.getHex(), 0.0145);

    this.hemiLight = new THREE.HemisphereLight(0xf3efe6, 0x6f6a61, HEMI_INTENSITY);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xf4f0e8, 2.35);
    this.sunLight.position.set(14, 24, 10);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(SHADOW_MAP_HIGH, SHADOW_MAP_HIGH);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 65;
    this.sunLight.shadow.camera.left = -20;
    this.sunLight.shadow.camera.right = 20;
    this.sunLight.shadow.camera.top = 18;
    this.sunLight.shadow.camera.bottom = -18;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);
  }

  private buildArenaGeometry(): void {
    const tex = this.models.textures;

    // 1. Vast surrounding harbor sea below pier level (y = -1.65)
    this.waterTex = tex.harborWater;
    this.waterMat = new THREE.MeshStandardMaterial({
      color: this.bleachedWaterTint.clone(),
      map: this.waterTex,
      roughness: 0.45,
      metalness: 0.08,
    });
    // v0.3.3 animated sea (high): a second, slower counter-scrolling sample of the same tile, a gentle colour swell and a
    // shoreline foam band hugging the pier, all in the shader (uniform time only). Low keeps the single CPU offset scroll.
    const wu = this.waterU;
    this.waterMat.onBeforeCompile = (sh) => {
      sh.uniforms.uWaterTime = wu.time;
      sh.uniforms.uWaterHigh = wu.high;
      sh.uniforms.uPier = { value: new THREE.Vector2(ARENA_HALF_W + 0.3, ARENA_HALF_D + 0.3) };
      sh.vertexShader = 'varying vec3 vWPos;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vWPos = (modelMatrix * vec4(position, 1.0)).xyz;');
      sh.fragmentShader =
        'varying vec3 vWPos;\nuniform float uWaterTime;\nuniform float uWaterHigh;\nuniform vec2 uPier;\n' +
        sh.fragmentShader
          .replace(
            '#include <map_fragment>',
            `#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D(map, vMapUv);
  if (uWaterHigh > 0.5) {
    vec4 s2 = texture2D(map, vMapUv * 0.83 + vec2(-uWaterTime * 0.011, uWaterTime * 0.016) + 0.37);
    sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, s2.rgb, 0.45);
    float sw = sin(vWPos.x * 0.35 + uWaterTime * 0.6) * sin(vWPos.z * 0.29 - uWaterTime * 0.45);
    sampledDiffuseColor.rgb *= 1.0 + 0.07 * sw;
  }
  diffuseColor *= sampledDiffuseColor;
#endif`
          )
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
  if (uWaterHigh > 0.5) {
    vec2 q = abs(vWPos.xz) - uPier;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    float wob = 0.35 * sin(vWPos.x * 1.7 + uWaterTime * 1.3) * sin(vWPos.z * 1.3 - uWaterTime * 0.9);
    float band = 1.0 - smoothstep(0.0, 0.85 + wob, d);
    float lace = smoothstep(0.35, 0.75, fract(d * 2.2 - uWaterTime * 0.35 + wob));
    float foam = d > -0.05 ? band * mix(0.55, 1.0, lace) : 0.0;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.91, 0.87), foam * 0.75);
  }`
          );
    };
    this.waterMat.customProgramCacheKey = () => 'cw_sea_v033';
    const seaGeo = new THREE.PlaneGeometry(140, 140);
    const seaMesh = new THREE.Mesh(seaGeo, this.waterMat);
    seaMesh.rotation.x = -Math.PI / 2;
    seaMesh.position.y = -1.65;
    seaMesh.receiveShadow = true;
    this.group.add(seaMesh);

    // 2. Main stone harbor pier deck (top at y = 0)
    const pierW = ARENA_HALF_W * 2;
    const pierD = ARENA_HALF_D * 2;
    this.floorMat = new THREE.MeshStandardMaterial({
      color: this.bleachedFloorTint.clone(),
      map: tex.stoneFloor,
      normalMap: tex.stoneFloorNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: tex.stoneFloorRoughness,
      roughness: 0.9,
      metalness: 0.02,
    });

    const deckGeo = new THREE.BoxGeometry(pierW, 1.85, pierD);
    const deckMesh = new THREE.Mesh(deckGeo, this.floorMat);
    deckMesh.position.y = -0.925;
    deckMesh.receiveShadow = true;
    this.group.add(deckMesh);

    // Pier stone curbing + dark ink edge outline
    this.trimMat = new THREE.MeshToonMaterial({
      color: PALETTE.GREY,
      map: tex.pillarStone,
      gradientMap: tex.toonGradient,
    });
    const curbGeo = new THREE.BoxGeometry(pierW + 0.55, 0.34, pierD + 0.55);
    const curbMesh = new THREE.Mesh(curbGeo, this.trimMat);
    curbMesh.position.y = -0.18;
    curbMesh.receiveShadow = true;
    curbMesh.castShadow = false; // v0.3.3: level geometry only receives
    this.group.add(curbMesh);

    const inkEdge = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(pierW + 0.56, 0.36, pierD + 0.56)),
      new THREE.LineBasicMaterial({ color: PALETTE.INK })
    );
    inkEdge.position.y = -0.18;
    this.group.add(inkEdge);

    // 3. Four pale stone pillars in the courtyard
    for (const p of ARENA_PILLARS) {
      const pillar = this.models.instantiate('harbor_pillar', true);
      pillar.position.set(p.x, 0, p.z);
      pillar.scale.set(0.92, 0.76, 0.92);
      pillar.rotation.y = (p.x > 0 ? 1 : -1) * 0.15;
      this.group.add(pillar);
      this.pillarGroups.push({ x: p.x, z: p.z, group: pillar });
    }

    // 4. Cargo crates around harbor corners (v0.3.3: one instanced draw per crate mesh / ink hull, not per crate)
    const place = (x: number, z: number, ry: number) => new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(1, 1, 1));
    this.group.add(this.models.instanced('harbor_crate', ARENA_CRATES.map((c, i) => place(c.x, c.z, (i % 3) * 0.18 - 0.12))));

    // 5. Mooring bollards along pier perimeter
    const bollardPositions: Array<[number, number]> = [
      [-ARENA_HALF_W + 0.45, -7.2],
      [-ARENA_HALF_W + 0.45, 0],
      [-ARENA_HALF_W + 0.45, 7.2],
      [ARENA_HALF_W - 0.45, -7.2],
      [ARENA_HALF_W - 0.45, 0],
      [ARENA_HALF_W - 0.45, 7.2],
      [-5.5, -ARENA_HALF_D + 0.45],
      [5.5, -ARENA_HALF_D + 0.45],
      [-5.5, ARENA_HALF_D - 0.45],
      [5.5, ARENA_HALF_D - 0.45],
    ];
    this.group.add(this.models.instanced('harbor_bollard', bollardPositions.map(([bx, bz]) => place(bx, bz, 0))));

    // 6. Soft radial foggy floor wisps drifting over the pier
    const fogTex = this.createSoftFogTexture();
    const fogGeo = new THREE.PlaneGeometry(7.2, 7.2);
    for (let i = 0; i < 16; i++) {
      const baseOpacity = 0.22 + (i % 3) * 0.08;
      const mat = new THREE.MeshBasicMaterial({
        map: fogTex,
        color: PALETTE.BONE,
        transparent: true,
        opacity: baseOpacity,
        depthWrite: false,
      });
      const wisp = new THREE.Mesh(fogGeo, mat);
      wisp.rotation.x = -Math.PI / 2;
      const bx = -ARENA_HALF_W + ((i * 5.7) % (ARENA_HALF_W * 2));
      const bz = -ARENA_HALF_D + ((i * 4.3) % (ARENA_HALF_D * 2));
      wisp.position.set(bx, 0.09 + (i % 4) * 0.05, bz);
      this.group.add(wisp);
      this.fogWisps.push({
        mesh: wisp,
        baseX: bx,
        baseZ: bz,
        speed: 0.75 + (i % 4) * 0.35,
        phase: i * 1.1,
        baseOpacity,
      });
    }
  }

  private createSoftFogTexture(): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.32)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  public splashPaint(worldX: number, worldZ: number, intensity = 1.0, extraColor?: number): void {
    const cx = THREE.MathUtils.clamp(worldX + (Math.random() - 0.5) * 0.8, -ARENA_HALF_W + 0.9, ARENA_HALF_W - 0.9);
    const cz = THREE.MathUtils.clamp(worldZ + (Math.random() - 0.5) * 0.8, -ARENA_HALF_D + 0.9, ARENA_HALF_D - 0.9);
    const tex = this.splatTextures[Math.floor(Math.random() * this.splatTextures.length)];
    const color = extraColor ?? (Math.random() < 0.78 ? PALETTE.VERMILION : PALETTE.CRIMSON);

    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      color,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      toneMapped: false,
    });
    const decal = new THREE.Mesh(this.splatPlaneGeo, mat);
    const scale = (1.65 + Math.random() * 1.15) * intensity;
    decal.scale.set(scale, scale * (0.85 + Math.random() * 0.3), 1);
    decal.rotation.set(-Math.PI / 2, 0, Math.random() * Math.PI * 2);
    decal.position.set(cx, 0.02 + (this.paintDecals.length % 15) * 0.001, cz);
    this.group.add(decal);
    this.pushDecal(decal, 0.94);

    // If near any stone pillar, splash paint onto the pillar shaft facing the impact
    for (const p of this.pillarGroups) {
      const dx = worldX - p.x;
      const dz = worldZ - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 3.6) {
        const ang = Math.atan2(dx, dz);
        const pMat = new THREE.MeshBasicMaterial({
          map: this.splatTextures[Math.floor(Math.random() * this.splatTextures.length)],
          color,
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
          side: THREE.DoubleSide,
          toneMapped: false,
        });
        const pDecal = new THREE.Mesh(this.splatPlaneGeo, pMat);
        const s = 0.85 * intensity;
        pDecal.scale.set(s, s * 1.35, 1);
        const offsetR = 0.72;
        pDecal.position.set(
          p.x + Math.sin(ang) * offsetR,
          0.95 + Math.random() * 1.2,
          p.z + Math.cos(ang) * offsetR
        );
        pDecal.rotation.y = ang;
        this.group.add(pDecal);
        this.pushDecal(pDecal, 0.9);
      }
    }
  }

  private pushDecal(mesh: THREE.Mesh, baseOpacity: number): void {
    this.paintDecals.push({ mesh, baseOpacity });
    if (this.paintDecals.length > MAX_PAINT_DECALS) {
      const oldest = this.paintDecals.shift();
      if (oldest) {
        this.group.remove(oldest.mesh);
        (oldest.mesh.material as THREE.Material).dispose();
      }
    }
  }

  public spawnPaintDroplets(x: number, y: number, z: number, dirX: number, dirZ: number, count: number, color?: number): void {
    for (let i = 0; i < count; i++) {
      const c = color ?? (i % 3 === 0 ? PALETTE.CRIMSON : PALETTE.VERMILION);
      const mat = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.95, toneMapped: false });
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.position.set(x, y, z);
      const s = 0.7 + Math.random() * 0.9;
      mesh.scale.setScalar(s);
      this.group.add(mesh);

      const spread = 3.6;
      this.paintParticles.push({
        mesh,
        vx: dirX * (2.5 + Math.random() * 4.5) + (Math.random() - 0.5) * spread,
        vy: 3.2 + Math.random() * 4.8,
        vz: dirZ * (2.5 + Math.random() * 4.5) + (Math.random() - 0.5) * spread,
        life: 0.42 + Math.random() * 0.22,
        maxLife: 0.55,
      });
    }
  }

  public clearPaint(): void {
    for (const d of this.paintDecals) {
      this.group.remove(d.mesh);
      (d.mesh.material as THREE.Material).dispose();
    }
    this.paintDecals = [];
    for (const p of this.paintParticles) {
      this.group.remove(p.mesh);
      (p.mesh.material as THREE.Material).dispose();
    }
    this.paintParticles = [];
  }

  /** How tightly the sun/shadow frustum tracks the focus point: 0.5 in the arena, 1.0 in the larger test room. */
  public lightFollow = 0.5;

  /**
   * `level` is the already-eased shared vibrance level (see Vibrance): the arena no longer smooths it itself, so the
   * arena, islands, enemies and HUD all read exactly the same value. Colours come from the shared palette.
   */
  public update(dt: number, timeSec: number, level: number, focusX: number, focusZ: number): void {
    this.vibrancy = level;
    if (this.scene.background instanceof THREE.Color) this.scene.background.copy(palette.background);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(palette.fog);
      this.scene.fog.density = palette.fogDensity;
    }
    this.hemiLight.color.copy(palette.hemiSky);
    this.hemiLight.groundColor.copy(palette.hemiGround);
    this.sunLight.color.copy(palette.sun);
    this.sunLight.intensity = palette.sunIntensity;

    // The floor / pillars / crates are graded in their shaders (shared uniforms); only the sea keeps a hand-tuned tint.
    this.waterMat.color.copy(this.bleachedWaterTint).lerp(this.vividWaterTint, this.vibrancy);

    // Animate sea surface scroll
    this.waterTex.offset.x = (timeSec * 0.018) % 1;
    this.waterTex.offset.y = (timeSec * 0.012) % 1;
    this.waterU.time.value = timeSec % 1000;

    // Follow player slightly with sun shadow frustum so shadows stay crisp across the pier
    const lf = this.lightFollow;
    this.sunLight.target.position.set(focusX * lf, 0, focusZ * lf);
    this.sunLight.position.set(focusX * lf + 14, 24, focusZ * lf + 10);

    // Paint decals saturate with vibrancy
    const decalVis = 0.68 + this.vibrancy * 0.32;
    for (const d of this.paintDecals) {
      (d.mesh.material as THREE.MeshBasicMaterial).opacity = d.baseOpacity * decalVis;
    }

    // Fog wisps drift across the floor
    for (const fog of this.fogWisps) {
      const span = ARENA_HALF_W * 2 + 8;
      const wrappedX = ((fog.baseX + ARENA_HALF_W + 4 + timeSec * fog.speed) % span) - ARENA_HALF_W - 4;
      fog.mesh.position.x = wrappedX;
      const pulse = 0.72 + 0.28 * Math.sin(timeSec * 1.3 + fog.phase);
      const mat = fog.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = fog.baseOpacity * pulse * (1 - this.vibrancy * 0.32);
      mat.color.setHex(this.vibrancy > 0.5 ? PALETTE.GOLD : PALETTE.BONE);
    }

    // Update 3D paint droplet particles
    for (let i = this.paintParticles.length - 1; i >= 0; i--) {
      const p = this.paintParticles[i];
      p.life -= dt;
      p.vy -= 18.0 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      if (p.mesh.position.y < 0.06) {
        p.mesh.position.y = 0.06;
        p.vy = 0;
        p.vx *= 0.6;
        p.vz *= 0.6;
      }
      const alpha = Math.max(0, p.life / p.maxLife);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = alpha;
      p.mesh.scale.setScalar(0.35 + alpha * 0.8);
      if (p.life <= 0) {
        this.group.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.paintParticles.splice(i, 1);
      }
    }
  }

  public getVibrancy(): number {
    return this.vibrancy;
  }
}
