// v0.3.5 gauntlet runtime + visuals: every non-goal platform in the island window is ONE instanced mesh (slab + hanging
// rock, per-kind colour) plus ONE instanced ink hull, so a whole window of gauntlets costs 2 draws (+ shadow pass off).
// Movers mutate their collision blocks in place (the BlockWorld holds the same objects); crumblers shake, drop, respawn.
import * as THREE from 'three';
import { markCrisp } from './Graphics';
import { applyVibrance } from './Vibrance';
import { platCenter, CRUMBLE_SHAKE, CRUMBLE_GONE, type GauntletDef, type GtPlat } from './Gauntlet';
import type { IslandDef } from './Islands';

const MAX = 160;
const COLORS: Record<string, number> = { stone: 0xe9e3d6, crumble: 0xb9824f, move: 0x6cc3c0, circle: 0x8fb4e8, checkpoint: 0xf4c95d };
const FAR = 1e7;

interface Live { g: GauntletDef; p: GtPlat; state: 'idle' | 'shake' | 'gone'; t: number; dx: number; dz: number; px: number; pz: number }

function slabGeometry(): THREE.BufferGeometry {
  // Unit slab (top at y=0, 0.55 thick) + a 5-sided inverted rock under it; the top face is brighter than the sides so edges read.
  const slab = new THREE.BoxGeometry(1, 0.55, 1).toNonIndexed();
  slab.translate(0, -0.275, 0);
  const rock = new THREE.ConeGeometry(0.42, 1.3, 5, 1).toNonIndexed();
  rock.rotateX(Math.PI);
  rock.translate(0, -0.55 - 0.65, 0);
  // v0.3.11 ledge cue: a bright lip frame just above the top face (same mesh, so still one draw).
  const rims: THREE.BufferGeometry[] = [];
  for (const [w, d, x, z] of [[1.0, 0.07, 0, 0.465], [1.0, 0.07, 0, -0.465], [0.07, 1.0, 0.465, 0], [0.07, 1.0, -0.465, 0]] as const) {
    const r = new THREE.BoxGeometry(w, 0.05, d).toNonIndexed();
    r.translate(x, 0.02, z);
    rims.push(r);
  }
  const parts = [slab, rock, ...rims];
  let n = 0;
  for (const g of parts) n += g.getAttribute('position').count;
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  let o = 0;
  for (const g of parts) {
    const P = g.getAttribute('position');
    const N = g.getAttribute('normal');
    for (let k = 0; k < P.count; k++) {
      pos.set([P.getX(k), P.getY(k), P.getZ(k)], (o + k) * 3);
      nor.set([N.getX(k), N.getY(k), N.getZ(k)], (o + k) * 3);
      const top = g === slab && N.getY(k) > 0.9;
      const shade = rims.includes(g) ? 1.6 : top ? 1.0 : g === slab ? 0.5 : 0.38;
      col.set([shade, shade, shade], (o + k) * 3);
    }
    o += P.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

export class GauntletView {
  public readonly group = new THREE.Group();
  public readonly mesh: THREE.InstancedMesh;
  public readonly hull: THREE.InstancedMesh;
  private live: Live[] = [];
  public clock = 0;
  /** Gauntlet the hero is on (null on solid island ground) and its last checkpoint platform. */
  public active: GauntletDef | null = null;
  public checkpoint: GtPlat | null = null;
  public carried = 0;
  public crumbles = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor(gradient: THREE.Texture) {
    const geo = slabGeometry();
    const mat = new THREE.MeshToonMaterial({ color: 0xffffff, vertexColors: true, gradientMap: gradient });
    mat.name = 'Mat_Gauntlet';
    applyVibrance(mat);
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX);
    this.mesh.name = 'isl_gauntlet';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    const ink = new THREE.ShaderMaterial({
      uniforms: { uOutlineWidth: { value: 0.045 }, uColor: { value: new THREE.Color(0x1c1a17) } },
      vertexShader:
        'uniform float uOutlineWidth; void main(){ vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0); vec3 n = normalize(mat3(modelMatrix * instanceMatrix) * normal); wp.xyz += n * uOutlineWidth; gl_Position = projectionMatrix * viewMatrix * wp; }',
      fragmentShader: 'uniform vec3 uColor; void main(){ gl_FragColor = vec4(uColor, 1.0); }',
      side: THREE.BackSide,
    });
    markCrisp(ink);
    this.hull = new THREE.InstancedMesh(geo, ink, MAX);
    this.hull.name = 'isl_gauntlet_ink';
    this.hull.instanceMatrix = this.mesh.instanceMatrix; // shared buffer: one upload per frame
    this.hull.frustumCulled = false;
    this.hull.count = 0;
    this.group.add(this.mesh, this.hull);
    this.group.name = 'isl_gauntlet_group';
  }

  public setWindow(islands: IslandDef[]): void {
    const keep = new Map(this.live.map((l) => [l.p, l]));
    this.live = [];
    for (const isl of islands) {
      const g = isl.branch?.gauntlet;
      if (!g) continue;
      for (const p of g.plats) {
        if (p.kind === 'goal' || this.live.length >= MAX) continue;
        this.live.push(keep.get(p) ?? { g, p, state: 'idle', t: 0, dx: 0, dz: 0, px: p.cx, pz: p.cz });
      }
    }
    const c = new THREE.Color();
    this.live.forEach((l, k) => this.mesh.setColorAt(k, c.setHex(COLORS[l.p.kind] ?? 0xffffff)));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.count = this.live.length;
    this.hull.count = this.live.length;
    this.sync();
  }

  public get count(): number {
    return this.live.length;
  }

  private onPlat(l: Live, x: number, y: number, z: number, grounded: boolean): boolean {
    const b = l.p.block;
    return grounded && Math.abs(y - b.top) < 0.02 && x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
  }

  /** Advance movers / crumblers; returns the carry delta for a hero standing on a mover (apply before Player.update). */
  public update(dt: number, hero: { x: number; y: number; z: number; grounded: boolean }): { dx: number; dz: number } {
    this.clock += dt;
    let carry = { dx: 0, dz: 0 };
    for (const l of this.live) {
      const p = l.p;
      const b = p.block;
      if (p.kind === 'move' || p.kind === 'circle') {
        const was = this.onPlat(l, hero.x, hero.y, hero.z, hero.grounded);
        const c = platCenter(p, this.clock, l.g.period);
        l.dx = c.x - l.px;
        l.dz = c.z - l.pz;
        l.px = c.x;
        l.pz = c.z;
        b.minX = c.x - p.w / 2;
        b.maxX = c.x + p.w / 2;
        b.minZ = c.z - p.d / 2;
        b.maxZ = c.z + p.d / 2;
        if (was) {
          carry = { dx: l.dx, dz: l.dz };
          this.carried += Math.hypot(l.dx, l.dz);
        }
      } else if (p.kind === 'crumble') {
        if (l.state === 'idle' && this.onPlat(l, hero.x, hero.y, hero.z, hero.grounded)) {
          l.state = 'shake';
          l.t = 0;
        } else if (l.state !== 'idle') {
          l.t += dt;
          if (l.state === 'shake' && l.t >= CRUMBLE_SHAKE) {
            l.state = 'gone';
            l.t = 0;
            this.crumbles++;
            b.minX = b.maxX = FAR; // out of the collision world
          } else if (l.state === 'gone' && l.t >= CRUMBLE_GONE) {
            l.state = 'idle';
            l.t = 0;
            b.minX = p.cx - p.w / 2;
            b.maxX = p.cx + p.w / 2;
          }
        }
      }
    }
    this.sync();
    return carry;
  }

  /** Track which gauntlet / checkpoint the hero is on (call after Player.update). */
  public track(hero: { x: number; y: number; z: number; grounded: boolean }, groundName: string | null): void {
    if (!hero.grounded || !groundName) return;
    if (/_gt\d/.test(groundName)) {
      const l = this.live.find((q) => q.p.block.name === groundName);
      if (!l) return;
      if (this.active !== l.g) {
        this.active = l.g;
        this.checkpoint = null;
      }
      if (l.p.kind === 'checkpoint') this.checkpoint = l.p;
    } else {
      this.active = null;
      this.checkpoint = null;
    }
  }

  public respawnSpot(): { x: number; y: number; z: number } | null {
    const g = this.active;
    if (!g) return null;
    if (this.checkpoint) return { x: this.checkpoint.cx, y: this.checkpoint.top, z: this.checkpoint.cz };
    return { ...g.start };
  }

  /** Lowest platform top of the active gauntlet (fall trigger reference). */
  public activeFloor(): number {
    return this.active ? Math.min(this.active.launch.top, ...this.active.plats.map((p) => p.top)) : -Infinity;
  }

  public crumbleState(name: string): string | null {
    return this.live.find((l) => l.p.block.name === name)?.state ?? null;
  }

  private sync(): void {
    const t = this.clock;
    this.live.forEach((l, k) => {
      const p = l.p;
      let x = p.kind === 'move' || p.kind === 'circle' ? l.px : p.cx;
      let y = p.top;
      let z = p.kind === 'move' || p.kind === 'circle' ? l.pz : p.cz;
      let sc = 1;
      if (l.state === 'shake') {
        x += Math.sin(t * 61) * 0.06;
        z += Math.cos(t * 53) * 0.06;
        y -= l.t * 0.12;
      } else if (l.state === 'gone') {
        y -= Math.min(8, l.t * l.t * 12);
        sc = l.t < 0.6 ? 1 : 0; // drops out of sight, then hides
        if (l.t > CRUMBLE_GONE - 0.35) {
          y = p.top; // pop back in with a small grow
          sc = (l.t - (CRUMBLE_GONE - 0.35)) / 0.35;
        }
      }
      this.s.set(p.w * sc, sc, p.d * sc);
      this.m.compose(this.v.set(x, y, z), this.q, this.s);
      this.mesh.setMatrixAt(k, this.m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.group.removeFromParent();
  }
}
