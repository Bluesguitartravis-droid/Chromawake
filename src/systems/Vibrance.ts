import * as THREE from 'three';

/**
 * v0.2.7 "CHROMAWAKE": the world's colour follows the combo.
 *
 * One scalar `level` (0 bleached .. 1 richly painted) is eased towards the combo tier's level. Everything that looks
 * coloured reads it through shared uniforms / a handful of palette lookups; there is no post pass:
 *  - materials get a diffuse grade (saturation, bleach lift, warmth) injected after <color_fragment>. Emissive (blade,
 *    eyes, glow, hit flash) is added later in the shader, so it is never graded; the hero is not graded at all.
 *  - the clear colour, fog, void plane, sun / hemisphere light and particle tints come from `samplePalette`.
 */
export const VIB_TIER_COMBOS = [0, 5, 10, 20, 35] as const;
export const VIB_TIER_LEVELS = [0, 0.25, 0.5, 0.75, 1] as const;
export const VIB_TIER_NAMES = ['BLEACHED', 'STIRRING', 'BLOOMING', 'VIVID', 'AWAKENED'] as const;
/** The home island is a calm sanctuary: it ignores the combo and sits at this fixed, slightly desaturated level. */
export const HOME_LEVEL = 0.2;
/** Seconds for the eased level to cover ~98% of a step (critically damped). */
const SMOOTH_UP = 0.4;
const SMOOTH_DOWN = 0.5;
const DRAIN_SECONDS = 0.9;

/**
 * v0.3.0 ISLANDS model: the base tier comes from carried (unbanked) XP; the combo only adds a temporary bonus.
 * Thresholds are multiplied by the home's XP scale (1 + 0.2 * homeIndex), matching how enemy XP scales past each home.
 */
export const VIB_XP_THRESHOLDS = [0, 15, 40, 90, 160] as const;
/** Combo needed for +1 / +2 tiers on top of the carried-XP tier. */
export const VIB_COMBO_BONUS = [8, 20] as const;
/** Islands combo: held this long after the last hit, then drains at COMBO_DRAIN_RATE per second. A hit taken keeps COMBO_HIT_KEEP. */
export const COMBO_HOLD = 4.0;
export const COMBO_DRAIN_RATE = 3;
export const COMBO_HIT_KEEP = 0.6;

export function tierForCarried(carried: number, scale = 1): number {
  let t = 0;
  for (let i = 0; i < VIB_XP_THRESHOLDS.length; i++) if (carried >= VIB_XP_THRESHOLDS[i] * scale) t = i;
  return t;
}
export function comboBonus(combo: number): number {
  return combo >= VIB_COMBO_BONUS[1] ? 2 : combo >= VIB_COMBO_BONUS[0] ? 1 : 0;
}

export function tierForCombo(combo: number): number {
  let t = 0;
  for (let i = 0; i < VIB_TIER_COMBOS.length; i++) if (combo >= VIB_TIER_COMBOS[i]) t = i;
  return t;
}

export function tierForLevel(level: number): number {
  let t = 0;
  for (let i = 0; i < VIB_TIER_LEVELS.length; i++) if (level >= VIB_TIER_LEVELS[i] - 0.02) t = i;
  return t;
}

// ---------------------------------------------------------------------------------------------------- palettes
type Stops<T> = readonly [T, T, T, T, T];

const col = (hex: number) => new THREE.Color(hex);
const FOG: Stops<THREE.Color> = [col(0xb4b3af), col(0xc3beb6), col(0xd5c6bd), col(0xe8bfb4), col(0xf2b6ad)];
const VOID: Stops<THREE.Color> = [col(0x353330), col(0x35323d), col(0x342f4a), col(0x38295c), col(0x3d2570)];
const SUN: Stops<THREE.Color> = [col(0xf2efe9), col(0xf5ede1), col(0xffe6d0), col(0xffdcc4), col(0xffd2b4)];
const HEMI_SKY: Stops<THREE.Color> = [col(0xeeece7), col(0xf1ebe2), col(0xf5e8de), col(0xf8e5dd), col(0xfce2dc)];
const HEMI_GND: Stops<THREE.Color> = [col(0x6c6a66), col(0x6f6a63), col(0x736a66), col(0x786670), col(0x7e6278)];
const MOTE: Stops<THREE.Color> = [col(0xd8d6d0), col(0xe6d3c8), col(0xf0b8c4), col(0xe89cd0), col(0xff8fd0)];
// v0.3.3 exposure retune: the top tiers push saturation harder while the sun stops rising (ACES desaturates what it
// brightens, which made VIVID / AWAKENED read pastel and clipped the bone tones). Hemi stays 1.85 (Graphics.HEMI_INTENSITY).
const SAT: Stops<number> = [0.45, 0.66, 1.0, 1.4, 1.85];
const LIFT: Stops<number> = [0.08, 0.04, 0.0, 0.0, 0.0];
const WARM_R: Stops<number> = [1.0, 1.0, 1.0, 1.03, 1.05];
const WARM_G: Stops<number> = [1.0, 1.0, 1.0, 0.99, 0.975];
const WARM_B: Stops<number> = [1.02, 1.01, 1.0, 1.0, 1.0];
/** Split-tone added to the diffuse colour (linear): cool teal-violet shadows, rose highlights; zero until the middle tier. */
const TONE_SHADE: Stops<number> = [0, 0, 0, 0.5, 1];
const TONE_HIGH: Stops<number> = [0, 0, 0, 0.5, 1];
const SUN_I: Stops<number> = [2.3, 2.33, 2.35, 2.35, 2.35];
const FOG_DENSITY: Stops<number> = [0.0155, 0.0152, 0.0148, 0.0138, 0.0128];

/** Splash colours per tier: no orange / yellow (keeps the telegraph amber unique) and no red (the hero owns red). */
export const SPLASH_COLORS: readonly (readonly number[])[] = [
  [0x8a8794, 0x9a948f, 0x8f9a98],
  [0xd98a9a, 0x86b3c2, 0xb8a2d0],
  [0xef6f91, 0x3fc1c9, 0x8a7cf0],
  [0xff5fa2, 0x28d7c4, 0x9b5cff, 0x7bd94f],
  [0xff4fb0, 0x19e3d0, 0xa35cff, 0x8cf04a, 0x4aa8ff],
];

/** Position on a 5-stop track: returns the lower index and the blend towards the next. */
function seg(level: number): [number, number] {
  const x = THREE.MathUtils.clamp(level, 0, 1) * 4;
  const i = Math.min(3, Math.floor(x));
  return [i, x - i];
}
function lerpC(s: Stops<THREE.Color>, level: number, out: THREE.Color): THREE.Color {
  const [i, f] = seg(level);
  return out.copy(s[i]).lerp(s[i + 1], f);
}
function lerpN(s: Stops<number>, level: number): number {
  const [i, f] = seg(level);
  return s[i] + (s[i + 1] - s[i]) * f;
}

export interface VibPalette {
  fog: THREE.Color;
  background: THREE.Color;
  voidColor: THREE.Color;
  sun: THREE.Color;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  mote: THREE.Color;
  sunIntensity: number;
  fogDensity: number;
}
export const palette: VibPalette = {
  fog: new THREE.Color(),
  background: new THREE.Color(),
  voidColor: new THREE.Color(),
  sun: new THREE.Color(),
  hemiSky: new THREE.Color(),
  hemiGround: new THREE.Color(),
  mote: new THREE.Color(),
  sunIntensity: 2.3,
  fogDensity: 0.015,
};
const GREY = new THREE.Color(0x8d8c89);

// ---------------------------------------------------------------------------------------------------- grade uniforms
export type GradeClass = 'world' | 'enemy';
interface GradeUniforms {
  sat: { value: number };
  lift: { value: number };
  warm: { value: THREE.Vector3 };
  shade: { value: THREE.Vector3 };
  high: { value: THREE.Vector3 };
}
const mkUniforms = (): GradeUniforms => ({ sat: { value: 1 }, lift: { value: 0 }, warm: { value: new THREE.Vector3(1, 1, 1) }, shade: { value: new THREE.Vector3() }, high: { value: new THREE.Vector3() } });
/** Shared by reference with every graded material: one write per frame recolours the whole world. */
export const gradeUniforms: Record<GradeClass, GradeUniforms> = { world: mkUniforms(), enemy: mkUniforms() };

const GRADE_GLSL = /* glsl */ `
  {
    float vibL = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    vec3 vibC = mix(vec3(vibL), diffuseColor.rgb, uVibSat);
    vibC = mix(vibC, vec3(0.84), uVibLift);
    vibC = vibC * uVibWarm + mix(uVibShade, uVibHigh, smoothstep(0.08, 0.7, vibL));
    diffuseColor.rgb = max(vibC, vec3(0.0));
  }
`;
const graded = new WeakSet<THREE.Material>();

/** Add the vibrance diffuse grade to a (toon / standard / basic) material. Safe to call twice; chains an existing onBeforeCompile. */
export function applyVibrance(mat: THREE.Material, cls: GradeClass = 'world'): void {
  if (graded.has(mat)) return;
  graded.add(mat);
  mat.userData.vibClass = cls;
  const u = gradeUniforms[cls];
  const prev = mat.onBeforeCompile;
  const baseKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = function (this: THREE.Material, shader, renderer) {
    prev.call(this, shader, renderer);
    shader.uniforms.uVibSat = u.sat;
    shader.uniforms.uVibLift = u.lift;
    shader.uniforms.uVibWarm = u.warm;
    shader.uniforms.uVibShade = u.shade;
    shader.uniforms.uVibHigh = u.high;
    if (!shader.fragmentShader.includes('#include <color_fragment>')) return;
    shader.fragmentShader =
      'uniform float uVibSat;\nuniform float uVibLift;\nuniform vec3 uVibWarm;\nuniform vec3 uVibShade;\nuniform vec3 uVibHigh;\n' +
      shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n${GRADE_GLSL}`);
  };
  mat.customProgramCacheKey = () => `${baseKey}|vib`;
  mat.needsUpdate = true;
}

/** Grade every graded-capable material under `root` (used for arena / island dressing). Skips ShaderMaterial / line materials. */
export function applyVibranceTree(root: THREE.Object3D, cls: GradeClass = 'world'): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) && !(o instanceof THREE.InstancedMesh)) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (m instanceof THREE.MeshToonMaterial || m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshLambertMaterial) applyVibrance(m, cls);
    }
  });
}

// ---------------------------------------------------------------------------------------------------- state
export interface VibranceSnapshot {
  level: number;
  target: number;
  tier: number;
  tierName: string;
  combo: number;
  home: boolean;
  xpModel: boolean;
  xpTier: number;
  bonus: number;
  carried: number;
  thresholds: number[];
  drain: number;
  sat: number;
  satEnemy: number;
  lift: number;
  warm: [number, number, number];
  fog: string;
  background: string;
  voidColor: string;
  sun: string;
  hemiSky: string;
  mote: string;
  sunIntensity: number;
  fogDensity: number;
  splash: string[];
}

export class Vibrance {
  /** Eased level 0..1 (what everything renders from). */
  public level = 0;
  public target = 0;
  public tier = 0;
  public combo = 0;
  public home = false;
  /** 1 right after a combo break from tier >= 1, falls to 0 over ~0.9 s: a brief extra grey dip. */
  public drain = 0;
  private vel = 0;
  private lastCombo = 0;
  public breaks = 0;
  /** v0.3.0 islands model parts (xpTier from carried XP + combo bonus). xpScale = threshold multiplier. */
  public xpModel = false;
  public xpTier = 0;
  public bonus = 0;
  public carried = 0;
  public xpScale = 1;
  private lastTier = 0;

  /** Advance one frame. `enabled` = false pins the target to bleached; `home` pins it to HOME_LEVEL (or `homeLevel`, 1.0 for a MASTERPIECE-painted home). */
  public update(dt: number, combo: number, enabled: boolean, home: boolean, homeLevel = HOME_LEVEL, xp?: { carried: number; scale: number }): void {
    this.combo = combo;
    this.home = home;
    let tier: number;
    this.xpModel = !!xp;
    if (xp) {
      this.carried = xp.carried;
      this.xpScale = xp.scale;
      this.xpTier = tierForCarried(xp.carried, xp.scale);
      this.bonus = comboBonus(combo);
      tier = Math.min(4, this.xpTier + this.bonus);
      // Drain pulse when the combined tier falls (combo bonus lost, XP banked / spent / lost on death).
      if (enabled && !home && tier < this.lastTier && this.lastTier >= 1) {
        this.drain = Math.min(1, 0.3 + 0.14 * (this.lastTier - tier) + 0.06 * this.lastTier);
        this.breaks++;
      }
      this.lastTier = enabled && !home ? tier : 0;
    } else {
      this.bonus = 0;
      this.xpTier = 0;
      tier = tierForCombo(combo);
      if (combo === 0 && this.lastCombo >= VIB_TIER_COMBOS[1] && enabled && !home) {
        this.drain = Math.min(1, 0.45 + 0.14 * tierForCombo(this.lastCombo));
        this.breaks++;
      }
    }
    this.lastCombo = combo;
    this.tier = enabled ? tier : 0;
    this.target = !enabled ? 0 : home ? homeLevel : VIB_TIER_LEVELS[tier];
    // critically damped follow (no hard cuts, no overshoot): fast up, a ~1.5 s bleed-out down
    const st = this.target >= this.level ? SMOOTH_UP : SMOOTH_DOWN;
    const w = 2 / st;
    const x = w * dt;
    const ex = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    const ch = this.level - this.target;
    const tmp = (this.vel + w * ch) * dt;
    this.vel = (this.vel - w * tmp) * ex;
    this.level = THREE.MathUtils.clamp(this.target + (ch + tmp) * ex, 0, 1);
    if (Math.abs(this.level - this.target) < 0.0005) {
      this.level = this.target;
      this.vel = 0;
    }
    this.drain = Math.max(0, this.drain - dt / DRAIN_SECONDS);
    this.writeUniforms();
  }

  /** Mode switches / restarts: snap to neutral without a drain pulse. */
  public reset(level = 0): void {
    this.level = level;
    this.target = level;
    this.vel = 0;
    this.drain = 0;
    this.lastCombo = 0;
    this.lastTier = 0;
    this.combo = 0;
    this.tier = 0;
    this.writeUniforms();
  }

  /** Effective eased tier index for colouring splashes etc. */
  public get visualTier(): number {
    return tierForLevel(this.level);
  }

  private writeUniforms(): void {
    const l = this.level;
    const dr = 1 - 0.38 * this.drain;
    const sat = lerpN(SAT, l) * dr;
    const lift = lerpN(LIFT, l) + 0.06 * this.drain;
    const w = gradeUniforms.world;
    w.sat.value = sat;
    w.lift.value = lift;
    w.warm.value.set(lerpN(WARM_R, l), lerpN(WARM_G, l), lerpN(WARM_B, l));
    const tn = lerpN(TONE_SHADE, l) * (1 - 0.6 * this.drain);
    w.shade.value.set(-0.004, 0.045, 0.11).multiplyScalar(tn);
    w.high.value.set(0.07, 0.018, 0.03).multiplyScalar(lerpN(TONE_HIGH, l));
    // enemies follow at half strength so their silhouettes / telegraph reads stay stable
    const e = gradeUniforms.enemy;
    e.sat.value = 1 + (sat - 1) * 0.5;
    e.lift.value = lift * 0.5;
    e.warm.value.set(1, 1, 1);
    e.shade.value.copy(w.shade.value).multiplyScalar(0.5);
    e.high.value.copy(w.high.value).multiplyScalar(0.5);
    this.writePalette();
  }

  private writePalette(): void {
    const l = this.level;
    lerpC(FOG, l, palette.fog);
    lerpC(VOID, l, palette.voidColor);
    lerpC(SUN, l, palette.sun);
    lerpC(HEMI_SKY, l, palette.hemiSky);
    lerpC(HEMI_GND, l, palette.hemiGround);
    lerpC(MOTE, l, palette.mote);
    if (this.drain > 0) {
      const d = this.drain * 0.55;
      palette.fog.lerp(GREY, d);
      palette.voidColor.lerp(GREY, d * 0.5);
      palette.sun.lerp(GREY, d * 0.4);
    }
    palette.background.copy(palette.fog);
    palette.sunIntensity = lerpN(SUN_I, l);
    palette.fogDensity = lerpN(FOG_DENSITY, l);
  }

  public splashColor(rand: number): number {
    const set = SPLASH_COLORS[this.visualTier];
    return set[Math.floor(rand * set.length) % set.length];
  }

  public snapshot(): VibranceSnapshot {
    const w = gradeUniforms.world;
    return {
      level: Number(this.level.toFixed(4)),
      target: this.target,
      tier: this.tier,
      tierName: VIB_TIER_NAMES[this.tier],
      combo: this.combo,
      home: this.home,
      xpModel: this.xpModel,
      xpTier: this.xpTier,
      bonus: this.bonus,
      carried: this.carried,
      thresholds: VIB_XP_THRESHOLDS.map((t) => Math.round(t * this.xpScale)),
      drain: Number(this.drain.toFixed(3)),
      sat: Number(w.sat.value.toFixed(3)),
      satEnemy: Number(gradeUniforms.enemy.sat.value.toFixed(3)),
      lift: Number(w.lift.value.toFixed(3)),
      warm: [w.warm.value.x, w.warm.value.y, w.warm.value.z].map((v) => Number(v.toFixed(3))) as [number, number, number],
      fog: '#' + palette.fog.getHexString(),
      background: '#' + palette.background.getHexString(),
      voidColor: '#' + palette.voidColor.getHexString(),
      sun: '#' + palette.sun.getHexString(),
      hemiSky: '#' + palette.hemiSky.getHexString(),
      mote: '#' + palette.mote.getHexString(),
      sunIntensity: Number(palette.sunIntensity.toFixed(3)),
      fogDensity: Number(palette.fogDensity.toFixed(5)),
      splash: SPLASH_COLORS[this.visualTier].map((h) => '#' + h.toString(16).padStart(6, '0')),
    };
  }
}
