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
 * Ink outlines, the blade and the eye / core glows write alpha 0 into the scene target; the painterly composite keeps those
 * pixels exactly as rendered (no bloom, paper or grade) so 1-px ink and glows stay crisp. The canvas has no alpha channel,
 * so with the post pass off this is invisible.
 */
export function markCrisp(mat: THREE.Material): void {
  if (mat.userData.crisp) return;
  mat.userData.crisp = true;
  if (mat instanceof THREE.ShaderMaterial) {
    mat.fragmentShader = mat.fragmentShader.replace(/\}\s*$/, '  gl_FragColor.a = 0.0;\n}\n');
    mat.needsUpdate = true;
    return;
  }
  const prev = mat.onBeforeCompile;
  const baseKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = function (this: THREE.Material, sh, r) {
    prev.call(this, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace(/\}\s*$/, '  gl_FragColor.a = 0.0;\n}\n');
  };
  mat.customProgramCacheKey = () => `${baseKey}|crisp`;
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
          float k = smoothstep(uThreshold, uThreshold + 0.6, l); return s.rgb * k * clamp(s.a, 0.0, 1.0); }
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
        uBloom: this.uniforms.bloom,
        uPaper: this.uniforms.paper,
        uSat: this.uniforms.sat,
      },
      vertexShader: QUAD_VS,
      fragmentShader: /* glsl */ `uniform sampler2D tScene; uniform sampler2D tBloom; uniform float uBloom; uniform float uPaper; uniform float uSat; varying vec2 vUv;
        float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1,0)), f.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), f.x), f.y); }
        void main(){
          vec4 s = texture2D(tScene, vUv);
          float crisp = 1.0 - clamp(s.a, 0.0, 1.0);
          vec3 p = s.rgb + texture2D(tBloom, vUv).rgb * uBloom;
          float L = dot(p, vec3(0.2126, 0.7152, 0.0722));
          p = max(mix(vec3(L), p, uSat), vec3(0.0));
          // paper: fine fibre grain + coarse blotches + diagonal brush streaks (screen space, static). Darken-only.
          vec2 fc = gl_FragCoord.xy;
          float grain = vnoise(fc * 0.55) * 0.5 + vnoise(fc * 0.09) * 0.5;
          float brush = vnoise(vec2(fc.x + fc.y, (fc.x - fc.y) * 0.08) * 0.11);
          float paper = grain * 0.6 + brush * 0.4;
          p *= 1.0 - uPaper * paper;
          gl_FragColor = vec4(mix(p, s.rgb, crisp), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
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
