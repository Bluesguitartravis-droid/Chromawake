// v0.4.2 start-screen backdrop: a floating chromatic prism + drifting paint motes over the live title scene.
// Two draw calls total (one Mesh, one Points), shared materials, no lights / shadows needed: cheap on Low.
import * as THREE from 'three';

const PALETTE = [0xff5a5f, 0xf4a261, 0xe9c46a, 0x8fd6c8, 0x7c8cff, 0xd946ef];

export class TitleBackdrop {
  public readonly group = new THREE.Group();
  public readonly moteCount = 140;
  private prism: THREE.Mesh;
  private motes: THREE.Points;
  private seeds: Float32Array;
  private pos: Float32Array;
  private readonly cx = -5.2;
  private readonly cz = -4.2;

  constructor() {
    this.group.name = 'v042-title-fx';
    // Prism: a faceted octahedron with per-face palette colours (flat, unlit, tone-mapping off so it glows).
    const g = new THREE.OctahedronGeometry(1.1, 0).toNonIndexed();
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    const c = new THREE.Color();
    for (let f = 0; f < n / 3; f++) {
      c.setHex(PALETTE[f % PALETTE.length]);
      for (let v = 0; v < 3; v++) {
        const sh = v === 0 ? 1.0 : 0.72;
        col.set([c.r * sh, c.g * sh, c.b * sh], (f * 3 + v) * 3);
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.prism = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false }));
    this.prism.scale.set(0.8, 1.25, 0.8);
    this.prism.position.set(this.cx, 3.1, this.cz);
    this.prism.castShadow = false;
    this.prism.receiveShadow = false;
    this.group.add(this.prism);
    // Motes: additive round-ish points drifting upward in a column around the prism / island.
    const m = this.moteCount;
    this.pos = new Float32Array(m * 3);
    this.seeds = new Float32Array(m * 4);
    const mc = new Float32Array(m * 3);
    for (let i = 0; i < m; i++) {
      const s = this.seeds;
      s[i * 4] = Math.random() * Math.PI * 2;
      s[i * 4 + 1] = 1.5 + Math.random() * 9;
      s[i * 4 + 2] = Math.random() * 7;
      s[i * 4 + 3] = 0.25 + Math.random() * 0.6;
      c.setHex(PALETTE[i % PALETTE.length]);
      mc.set([c.r, c.g, c.b], i * 3);
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    pg.setAttribute('color', new THREE.BufferAttribute(mc, 3));
    this.motes = new THREE.Points(
      pg,
      new THREE.PointsMaterial({ size: 0.16, vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, sizeAttenuation: true, fog: false }),
    );
    this.motes.frustumCulled = false;
    this.group.add(this.motes);
    this.group.visible = false;
    this.update(0, 0);
  }

  public update(_dt: number, t: number): void {
    if (!this.group.visible) return;
    this.prism.rotation.y = t * 0.45;
    this.prism.rotation.z = Math.sin(t * 0.6) * 0.12;
    this.prism.position.y = 3.1 + Math.sin(t * 0.9) * 0.28;
    const s = this.seeds;
    const p = this.pos;
    for (let i = 0; i < this.moteCount; i++) {
      const a = s[i * 4] + t * 0.05 * (i % 2 ? 1 : -1);
      const r = s[i * 4 + 1];
      const y = (s[i * 4 + 2] + t * s[i * 4 + 3]) % 7;
      p[i * 3] = this.cx + 2 + Math.cos(a) * r;
      p[i * 3 + 1] = 0.3 + y + Math.sin(t + i) * 0.1;
      p[i * 3 + 2] = this.cz + 2 + Math.sin(a) * r;
    }
    (this.motes.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
}
