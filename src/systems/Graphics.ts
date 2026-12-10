import * as THREE from 'three';
import type { DecorQuality } from './IslandDecor';

/**
 * v0.3.3 graphics pass (Tim's render notes). One quality switch drives everything: the existing DECOR setting.
 *  - high : painterly post (if the pause-menu toggle is on), real-time sun shadows (1024 map fitted to the view, casters =
 *           hero / enemies / bosses / chests only), animated sea (dual scroll + shoreline foam), tree fade.
 *  - low / off (RG Rotate): no post pass, no shadow-map pass (blob discs only), single-scroll sea. Never more work than v0.3.2.
 */
export type GfxTier = 'high' | 'low';
export const gfxTierFor = (q: DecorQuality): GfxTier => (q === 'high' ? 'high' : 'low');

const PAINTERLY_KEY = 'chromawake.painterly';
export function loadPainterly(): boolean {
  try {
    return localStorage.getItem(PAINTERLY_KEY) !== 'off';
  } catch {
    return true;
  }
}
export function savePainterly(on: boolean): void {
  try {
    localStorage.setItem(PAINTERLY_KEY, on ? 'on' : 'off');
  } catch {
    // ignore
  }
}

/** Shadow map size on high (Tim: ~1024, fitted tight to the view around the hero). */
export const SHADOW_MAP_HIGH = 1024;
/** Ambient (hemisphere) intensity; the sun follows the vibrance palette (SUN_I, ~2.35 at the top tiers). */
export const HEMI_INTENSITY = 1.85;

// ------------------------------------------------------------------------------------------------- shadow roles
export type ShadowRole = 'hero' | 'enemy' | 'boss' | 'chest';
/** Tag a caster: every non-outline mesh under `root` casts; the role is read back by the debug caster audit. */
export function setCaster(root: THREE.Object3D, role: ShadowRole): void {
  root.userData.shadowRole = role;
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = !o.name.endsWith('_outline') && o.visible !== false;
  });
}
/** Everything else only receives. */
export function setNonCaster(root: THREE.Object3D): void {
  root.traverse((o) => {
    o.castShadow = false;
  });
}

const tmpV = new THREE.Vector3();
const tmpDir = new THREE.Vector3();
const basisCam = new THREE.OrthographicCamera();
const rc = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

/**
 * Fit the sun's orthographic shadow camera to the ground footprint of the view (at the hero's height), extended for
 * caster height, with integer-metre extents and the centre snapped to whole texels so shadows do not shimmer.
 */
export function fitSunShadow(sun: THREE.DirectionalLight, camera: THREE.PerspectiveCamera, focus: THREE.Vector3, sunOffset: THREE.Vector3, maxHalf = 18): { hx: number; hy: number } {
  tmpDir.copy(sunOffset).normalize();
  basisCam.position.copy(tmpDir).multiplyScalar(40);
  basisCam.lookAt(0, 0, 0);
  basisCam.updateMatrixWorld(true);
  plane.constant = -focus.y;
  camera.updateMatrixWorld();
  let i = 0;
  for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    ndc.set(x, y);
    rc.setFromCamera(ndc, camera);
    const hit = rc.ray.intersectPlane(plane, corners[i]);
    if (!hit || hit.distanceTo(camera.position) > 70) corners[i].copy(rc.ray.direction).multiplyScalar(45).add(camera.position).setY(focus.y);
    i++;
  }
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, sumZ = 0;
  for (const c of corners) {
    for (const h of [0, 2.6]) {
      tmpV.set(c.x, c.y + h, c.z).applyMatrix4(basisCam.matrixWorldInverse);
      minX = Math.min(minX, tmpV.x); maxX = Math.max(maxX, tmpV.x);
      minY = Math.min(minY, tmpV.y); maxY = Math.max(maxY, tmpV.y);
      sumZ += tmpV.z;
    }
  }
  const hx = Math.min(maxHalf, Math.ceil((maxX - minX) / 2 + 1));
  const hy = Math.min(maxHalf, Math.ceil((maxY - minY) / 2 + 1));
  const size = sun.shadow.mapSize.x || SHADOW_MAP_HIGH;
  const tx = (2 * hx) / size;
  const ty = (2 * hy) / size;
  // centre on the hero side of the footprint when it is clamped (so the hero is always inside)
  tmpV.copy(focus).applyMatrix4(basisCam.matrixWorldInverse);
  let cx = (minX + maxX) / 2;
  let cy = (minY + maxY) / 2;
  cx = THREE.MathUtils.clamp(cx, tmpV.x - hx + 2, tmpV.x + hx - 2);
  cy = THREE.MathUtils.clamp(cy, tmpV.y - hy + 2, tmpV.y + hy - 2);
  cx = Math.round(cx / tx) * tx;
  cy = Math.round(cy / ty) * ty;
  const cz = sumZ / 8;
  tmpV.set(cx, cy, cz).applyMatrix4(basisCam.matrixWorld);
  sun.target.position.copy(tmpV);
  sun.position.copy(tmpV).addScaledVector(tmpDir, 40);
  sun.target.updateMatrixWorld();
  sun.updateMatrixWorld();
  const sc = sun.shadow.camera;
  if (sc.left !== -hx || sc.top !== hy) {
    sc.left = -hx; sc.right = hx; sc.top = hy; sc.bottom = -hy;
    sc.near = 5; sc.far = 80;
    sc.updateProjectionMatrix();
  }
  return { hx, hy };
}

// ------------------------------------------------------------------------------------------------- crisp mask
/**
 * Ink outlines (alpha 0) and the blade / eye / core glows (alpha 0.5) mark themselves in the scene target's alpha; the painterly
 * composite keeps those pixels exactly as the direct path renders them (no bloom, paper or grade) so 1-px ink and glows stay crisp. The canvas has no alpha channel,
 * so with the post pass off this is invisible.
 */
export function markCrisp(mat: THREE.Material, kind: 'ink' | 'glow' = 'ink'): void {
  if (mat.userData.crisp) return;
  mat.userData.crisp = kind;
  // ink -> alpha 0 (passed through raw, exactly as the direct path draws it); glow -> alpha 0.5 (tone mapped, never graded / bloomed)
  const line = `  gl_FragColor.a = ${kind === 'ink' ? '0.0' : '0.5'};\n}\n`;
  if (mat instanceof THREE.ShaderMaterial) {
    mat.fragmentShader = mat.fragmentShader.replace(/\}\s*$/, line);
    mat.needsUpdate = true;
    return;
  }
  const prev = mat.onBeforeCompile;
  const baseKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = function (this: THREE.Material, sh, r) {
    prev.call(this, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace(/\}\s*$/, line);
  };
  mat.customProgramCacheKey = () => `${baseKey}|crisp_${kind}`;
  mat.needsUpdate = true;
}

// ------------------------------------------------------------------------------------------------- shared dither
/**
 * Ordered 4x4 Bayer screen-door fade, shared by every "fade out" shader (tree occlusion fade). `fade` 0 = solid, 1 = gone.
 */
export const DITHER_GLSL = /* glsl */ `
float cwB2(vec2 q) { return mod(2.0 * q.x + 3.0 * q.y, 4.0); }
float cwBayer4(vec2 p) {
  vec2 q = mod(floor(p), 4.0);
  return (4.0 * cwB2(mod(q, 2.0)) + cwB2(floor(q / 2.0)) + 0.5) / 16.0;
}
void cwDitherFade(float fade) { if (fade > 0.001 && cwBayer4(gl_FragCoord.xy) < fade) discard; }
`;

// ------------------------------------------------------------------------------------------------- painterly post
/** Tiling 128x128 paper: fine fibre grain + soft blotches + diagonal brush streaks, all periodic so the tile is seamless. */
function makePaperTexture(): THREE.DataTexture {
  const N = 128;
  const data = new Uint8Array(N * N * 4);
  const hash = (x: number, y: number) => {
    const s = Math.sin(((x % N) + N) % N * 127.1 + (((y % N) + N) % N) * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const vnoise = (x: number, y: number, period: number) => {
    const sc = N / period;
    const fx = x / sc, fy = y / sc;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    let tx = fx - ix, ty = fy - iy;
    tx = tx * tx * (3 - 2 * tx);
    ty = ty * ty * (3 - 2 * ty);
    const h = (a: number, b: number) => hash(((a % period) + period) % period * 7, ((b % period) + period) % period * 13);
    const a = h(ix, iy) + (h(ix + 1, iy) - h(ix, iy)) * tx;
    const b = h(ix, iy + 1) + (h(ix + 1, iy + 1) - h(ix, iy + 1)) * tx;
    return a + (b - a) * ty;
  };
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const grain = vnoise(x, y, 64) * 0.5 + vnoise(x, y, 8) * 0.5;
      const brush = vnoise((x + y) % N, ((x - y) * 0.125 + N * 4) % N, 16);
      const v = Math.round(Math.min(1, grain * 0.6 + brush * 0.4) * 255);
      const i = (y * N + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const QUAD_VS = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/**
 * Painterly post (high only, pause-menu toggle): the scene renders into a full-res HDR target (MSAA kept); ONE half-res pass
 * builds a soft bloom from the bright, non-crisp pixels; a full-res composite adds the bloom, a gentle grade and a static
 * paper / brush grain (multiplicative, so it never lifts bone tones), then tone maps. Crisp pixels (alpha 0) pass through.
 */
export class PainterlyPost {
  public readonly sceneRT: THREE.WebGLRenderTarget;
  public readonly bloomRT: THREE.WebGLRenderTarget;
  private readonly quadScene = new THREE.Scene();
  private readonly quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: THREE.Mesh;
  private readonly bloomMat: THREE.ShaderMaterial;
  private readonly compMat: THREE.ShaderMaterial;
  public readonly uniforms = { bloom: { value: 0.18 }, paper: { value: 0.05 }, sat: { value: 1.12 }, threshold: { value: 1.4 } };
  private w = 0;
  private h = 0;

  constructor(renderer: THREE.WebGLRenderer) {
    const half = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
    const type = half ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.sceneRT = new THREE.WebGLRenderTarget(1, 1, { type, samples: 4, depthBuffer: true });
    this.sceneRT.texture.name = 'painterly_scene';
    this.bloomRT = new THREE.WebGLRenderTarget(1, 1, { type, depthBuffer: false });
    this.bloomRT.texture.name = 'painterly_bloom_half';
    this.bloomMat = new THREE.ShaderMaterial({
      uniforms: { tScene: { value: this.sceneRT.texture }, uTexel: { value: new THREE.Vector2() }, uThreshold: this.uniforms.threshold },
      vertexShader: QUAD_VS,
      // 13 taps over a ~6 px (full-res) radius: bright-pass weighted by the crisp mask (alpha), so ink / blade / eyes never bleed.
      fragmentShader: /* glsl */ `uniform sampler2D tScene; uniform vec2 uTexel; uniform float uThreshold; varying vec2 vUv;
        vec3 tap(vec2 o){ vec4 s = texture2D(tScene, vUv + o * uTexel); float l = dot(s.rgb, vec3(0.2126,0.7152,0.0722));
          float k = smoothstep(uThreshold, uThreshold + 0.6, l); return s.rgb * k * smoothstep(0.6, 0.9, s.a); }
        void main(){
          vec3 c = tap(vec2(0.0)) * 0.16;
          c += (tap(vec2( 1.5, 0.0)) + tap(vec2(-1.5, 0.0)) + tap(vec2(0.0, 1.5)) + tap(vec2(0.0,-1.5))) * 0.12;
          c += (tap(vec2( 2.5, 2.5)) + tap(vec2(-2.5, 2.5)) + tap(vec2(2.5,-2.5)) + tap(vec2(-2.5,-2.5))) * 0.06;
          c += (tap(vec2( 5.0, 0.0)) + tap(vec2(-5.0, 0.0)) + tap(vec2(0.0, 5.0)) + tap(vec2(0.0,-5.0))) * 0.04;
          gl_FragColor = vec4(c, 1.0); }`,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.compMat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: this.sceneRT.texture },
        tBloom: { value: this.bloomRT.texture },
        tPaper: { value: makePaperTexture() },
        uBloom: this.uniforms.bloom,
        uPaper: this.uniforms.paper,
        uSat: this.uniforms.sat,
      },
      vertexShader: QUAD_VS,
      fragmentShader: /* glsl */ `uniform sampler2D tScene; uniform sampler2D tBloom; uniform sampler2D tPaper; uniform float uBloom; uniform float uPaper; uniform float uSat; varying vec2 vUv;
        void main(){
          vec4 s = texture2D(tScene, vUv);
          float a = clamp(s.a, 0.0, 1.0);
          float inkW = 1.0 - smoothstep(0.1, 0.4, a);   // ink outlines (alpha 0)
          float crisp = 1.0 - smoothstep(0.6, 0.9, a);  // ink + blade / eye / core glows (alpha 0.5)
          vec3 p = s.rgb + texture2D(tBloom, vUv).rgb * uBloom;
          float L = dot(p, vec3(0.2126, 0.7152, 0.0722));
          p = max(mix(vec3(L), p, uSat), vec3(0.0));
          // paper: a 128 px tiling grain / blotch / diagonal-brush texture baked at start-up (one fetch). Darken-only.
          float paper = texture2D(tPaper, gl_FragCoord.xy / 128.0).r;
          p *= 1.0 - uPaper * paper;
          gl_FragColor = vec4(mix(p, s.rgb, crisp), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          // glows (toneMapped: false): sRGB-encode only, exactly like the direct path; ink: raw value, same as the direct path
          vec3 g0 = clamp(s.rgb, 0.0, 1.0);
          vec3 gS = mix(g0 * 12.92, 1.055 * pow(g0, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), g0));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, gS, clamp(crisp - inkW, 0.0, 1.0));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, s.rgb, inkW);
        }`,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.compMat);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  public setSize(w: number, h: number): void {
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.sceneRT.setSize(w, h);
    const hw = Math.max(1, Math.round(w / 2));
    const hh = Math.max(1, Math.round(h / 2));
    this.bloomRT.setSize(hw, hh);
    (this.bloomMat.uniforms.uTexel.value as THREE.Vector2).set(1 / w, 1 / h);
  }

  public get size(): { w: number; h: number; halfW: number; halfH: number } {
    return { w: this.w, h: this.h, halfW: this.bloomRT.width, halfH: this.bloomRT.height };
  }

  public render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.sceneRT);
    renderer.render(scene, camera);
    this.quad.material = this.bloomMat;
    renderer.setRenderTarget(this.bloomRT);
    renderer.render(this.quadScene, this.quadCam);
    this.quad.material = this.compMat;
    renderer.setRenderTarget(prev);
    renderer.render(this.quadScene, this.quadCam);
  }

  public dispose(): void {
    this.sceneRT.dispose();
    this.bloomRT.dispose();
  }
}
