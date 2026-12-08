import * as THREE from 'three';
import { palette } from './Vibrance';

const BLOOM_POOL = 48;
const BLOOM_LIFE = 1.15;
const MOTE_COUNT = 96;

interface BloomSlot {
  age: number;
  life: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  yaw: number;
  alive: boolean;
}

/**
 * Colour blooms: one pooled InstancedMesh (1 draw) of ground quads. A procedural shader draws a wobbly ink-rimmed splat
 * that blooms out and fades; per-instance colour / age live in instanced attributes. The pool is a ring buffer, so the
 * cost is constant however fast the player kills.
 */
export class PaintBloom {
  public readonly mesh: THREE.InstancedMesh;
  private slots: BloomSlot[] = [];
  private aAnim: THREE.InstancedBufferAttribute;
  private aColor: THREE.InstancedBufferAttribute;
  private cursor = 0;
  private dummy = new THREE.Object3D();
  private tmpC = new THREE.Color();
  public spawned = 0;
  public alive = 0;
  public lastHex = 0;
  public lastRadius = 0;
  public lastBig = 0;

  constructor() {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    this.aAnim = new THREE.InstancedBufferAttribute(new Float32Array(BLOOM_POOL * 4), 4);
    this.aColor = new THREE.InstancedBufferAttribute(new Float32Array(BLOOM_POOL * 3), 3);
    this.aAnim.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aAnim', this.aAnim);
    geo.setAttribute('aColor', this.aColor);
    const mat = new THREE.ShaderMaterial({
      vertexShader: `attribute vec4 aAnim; attribute vec3 aColor; varying vec2 vUv; varying vec4 vA; varying vec3 vCol;
        void main(){ vUv = uv * 2.0 - 1.0; vA = aAnim; vCol = aColor;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec2 vUv; varying vec4 vA; varying vec3 vCol;
        void main(){
          float age = vA.x; float seed = vA.y; float big = vA.z;
          float r = length(vUv); float a = atan(vUv.y, vUv.x);
          float wob = 1.0 + 0.10*sin(a*3.0 + seed*6.28) + 0.07*sin(a*5.0 + seed*17.0) + 0.04*sin(a*8.0 - seed*9.0);
          float grow = 1.0 - pow(1.0 - min(age * 3.2, 1.0), 3.0);
          float R = 0.22 + 0.74 * grow;
          float rr = r / wob;
          float fill = (1.0 - smoothstep(R * 0.7, R * 0.9, rr)) * (1.0 - smoothstep(0.35, 0.95, age)) * 0.75;
          float ring = smoothstep(R * 0.8, R * 0.88, rr) * (1.0 - smoothstep(R * 0.94, R, rr));
          float ring2 = big * smoothstep(R * 0.5, R * 0.56, rr) * (1.0 - smoothstep(R * 0.6, R * 0.66, rr)) * 0.8;
          float drops = step(0.78, fract(sin(floor((a + 3.1416) * 2.4 + seed * 40.0) * 12.9898) * 43758.5)) *
                        smoothstep(R * 0.96, R * 1.02, rr) * (1.0 - smoothstep(R * 1.04, R * 1.16, rr));
          float body = clamp(fill * 0.85 + ring + ring2 + drops * 0.9, 0.0, 1.0);
          float fade = 1.0 - smoothstep(0.5, 1.0, age);
          float rim = smoothstep(R * 0.97, R * 0.9, rr) * ring;
          vec3 c = mix(vCol, vCol * 0.32, rim * 0.6);
          c = mix(c, vec3(1.0), fill * 0.12);
          float alpha = body * fade * 0.92;
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(c, alpha);
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, BLOOM_POOL);
    this.mesh.name = 'paint_bloom';
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.renderOrder = 3;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < BLOOM_POOL; i++) this.slots.push({ age: 1, life: 1, x: 0, y: 0, z: 0, radius: 1, yaw: 0, alive: false });
  }

  public get capacity(): number {
    return BLOOM_POOL;
  }

  /** `big` 0..1 adds a second ring and a larger radius (dash kills). */
  public spawn(x: number, y: number, z: number, radius: number, hex: number, big = 0): void {
    const s = this.slots[this.cursor];
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % BLOOM_POOL;
    s.alive = true;
    s.age = 0;
    s.life = BLOOM_LIFE * (1 + big * 0.35);
    s.x = x;
    s.y = y + 0.05 + (i % 7) * 0.003;
    s.z = z;
    s.radius = radius;
    s.yaw = Math.random() * Math.PI * 2;
    this.tmpC.setHex(hex);
    this.aColor.setXYZ(i, this.tmpC.r, this.tmpC.g, this.tmpC.b);
    this.aAnim.setXYZW(i, 0, Math.random(), big, 0);
    this.aColor.needsUpdate = true;
    this.spawned++;
    this.lastHex = hex;
    this.lastRadius = radius;
    this.lastBig = big;
    if (this.mesh.count < BLOOM_POOL) this.mesh.count = Math.max(this.mesh.count, i + 1);
  }

  public update(dt: number): void {
    let alive = 0;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (!s.alive) continue;
      s.age += dt / s.life;
      if (s.age >= 1) {
        s.alive = false;
        this.dummy.position.set(0, -999, 0);
        this.dummy.scale.setScalar(0.0001);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      alive++;
      this.dummy.position.set(s.x, s.y, s.z);
      this.dummy.rotation.set(0, s.yaw, 0);
      this.dummy.scale.setScalar(s.radius * 2.0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      const a = this.aAnim;
      a.setX(i, s.age);
    }
    this.alive = alive;
    this.mesh.visible = alive > 0;
    if (alive > 0 || this.spawned > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.aAnim.needsUpdate = true;
    }
  }

  public clear(): void {
    for (const s of this.slots) s.alive = false;
    this.alive = 0;
    this.mesh.visible = false;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/**
 * Painted petals / motes: one Points draw that follows the camera target. Count and colour come from the vibrance level;
 * hidden (0 draws) below the first tier. Positions wrap inside a box in the vertex shader (no per-frame CPU work).
 */
export class PaintMotes {
  public readonly points: THREE.Points;
  private mat: THREE.ShaderMaterial;
  private uCenter = new THREE.Vector3();
  /** 0..1 multiplier from the decor quality setting. */
  public density = 1;
  public shown = 0;

  constructor() {
    const seed = new Float32Array(MOTE_COUNT * 4);
    for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(seed.slice(0, MOTE_COUNT * 3), 3));
    const pal = new Float32Array(MOTE_COUNT);
    for (let i = 0; i < MOTE_COUNT; i++) pal[i] = seed[i * 4 + 3];
    g.setAttribute('aSel', new THREE.BufferAttribute(pal, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uCenter: { value: this.uCenter },
        uLevel: { value: 0 },
        uTint: { value: new THREE.Color(1, 1, 1) },
        uPal: { value: [0xff5fa2, 0x28d7c4, 0x9b5cff, 0x7bd94f, 0xffffff].map((h) => new THREE.Color(h)) },
      },
      vertexShader: `uniform float uTime; uniform vec3 uCenter; uniform float uLevel; uniform vec3 uTint; uniform vec3 uPal[5];
        attribute float aSel; varying vec3 vC; varying float vA;
        void main(){ vec3 box = vec3(34.0, 11.0, 26.0);
          vec3 p = position * box + vec3(sin(uTime*0.45 + position.y*30.0)*2.2, uTime*(0.35 + position.x*0.5), cos(uTime*0.38 + position.z*23.0)*2.2);
          p = mod(p - uCenter + box*0.5, box) - box*0.5 + uCenter;
          int k = int(floor(aSel * 4.99));
          vec3 pc = uPal[0]; if (k==1) pc = uPal[1]; else if (k==2) pc = uPal[2]; else if (k==3) pc = uPal[3]; else if (k==4) pc = uPal[4];
          vC = mix(uTint, pc, smoothstep(0.3, 0.9, uLevel));
          vA = 0.55 + 0.45 * fract(position.x * 11.3 + uTime * 0.17);
          vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = (4.5 + position.z * 3.0) * (14.0 / max(1.0, -mv.z)) + 1.0; }`,
      fragmentShader: `varying vec3 vC; varying float vA;
        void main(){ vec2 d = abs(gl_PointCoord - 0.5); float r = d.x + d.y; if (r > 0.5) discard;
          gl_FragColor = vec4(vC, vA * (1.0 - r * 1.2));
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.name = 'paint_motes';
    this.points.frustumCulled = false;
    this.points.visible = false;
  }

  public update(timeSec: number, level: number, center: THREE.Vector3): void {
    this.uCenter.copy(center);
    this.mat.uniforms.uTime.value = timeSec;
    this.mat.uniforms.uLevel.value = level;
    (this.mat.uniforms.uTint.value as THREE.Color).copy(palette.mote);
    const f = THREE.MathUtils.smoothstep(level, 0.3, 1.0) * this.density;
    const n = Math.round(MOTE_COUNT * f);
    this.shown = n;
    this.points.visible = n > 0;
    this.points.geometry.setDrawRange(0, n);
  }

  public dispose(): void {
    this.points.geometry.dispose();
    this.mat.dispose();
  }
}
