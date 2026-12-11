// v0.3.11 platforming readability: a blob shadow straight below the hero and a landing reticle while airborne.
// Two plain meshes (2 draws at most, 0 extra textures, no shadow pass), so Low quality stays flat.
import * as THREE from 'three';
import type { PlayerWorld as World } from './World';

export interface MarkState { shadow: boolean; reticle: boolean; overVoid: boolean; groundY: number | null; height: number; shadowScale: number; shadowOpacity: number; reticleOpacity: number }

export class HeroMarks {
  public readonly shadow: THREE.Mesh;
  public readonly reticle: THREE.Mesh;
  private shadowMat: THREE.MeshBasicMaterial;
  private reticleMat: THREE.MeshBasicMaterial;
  public state: MarkState = { shadow: false, reticle: false, overVoid: false, groundY: null, height: 0, shadowScale: 1, shadowOpacity: 0, reticleOpacity: 0 };
  constructor(scene: THREE.Scene) {
    this.shadowMat = new THREE.MeshBasicMaterial({ color: 0x0b0a09, transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false });
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(0.62, 24).rotateX(-Math.PI / 2), this.shadowMat);
    this.reticleMat = new THREE.MeshBasicMaterial({ color: 0xfff1a8, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    // ring + 4 tick marks in one geometry
    const ring = new THREE.RingGeometry(0.62, 0.8, 32).toNonIndexed();
    const parts: THREE.BufferGeometry[] = [ring];
    for (let k = 0; k < 4; k++) {
      const t = new THREE.PlaneGeometry(0.1, 0.32).toNonIndexed();
      t.translate(0, 0.98, 0);
      t.rotateZ((k * Math.PI) / 2);
      parts.push(t);
    }
    const n = parts.reduce((a, g) => a + g.getAttribute('position').count, 0);
    const pos = new Float32Array(n * 3);
    let o = 0;
    for (const g of parts) {
      pos.set(g.getAttribute('position').array as Float32Array, o);
      o += g.getAttribute('position').count * 3;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.rotateX(-Math.PI / 2);
    this.reticle = new THREE.Mesh(geo, this.reticleMat);
    for (const m of [this.shadow, this.reticle]) {
      m.visible = false;
      m.castShadow = false;
      m.receiveShadow = false;
      m.frustumCulled = false;
      m.renderOrder = 2;
      m.name = 'v0311_heromark';
      scene.add(m);
    }
  }

  public hide(): void {
    this.shadow.visible = false;
    this.reticle.visible = false;
    this.state.shadow = this.state.reticle = false;
  }

  /** px/py/pz = hero feet; grounded = standing; fallbackY = height of the last safe floor (reticle over a pit). */
  public update(world: World, px: number, py: number, pz: number, grounded: boolean, fallbackY: number, t: number): void {
    // Probe straight down from the feet: anything up to 40 m below counts as the landing surface.
    const g = world.groundAt(px, pz, py + 0.05, 0.1);
    const st = this.state;
    st.groundY = g;
    st.overVoid = g === null || py - g > 40;
    const h = g === null ? 0 : Math.max(0, py - g);
    st.height = h;
    if (!st.overVoid && g !== null) {
      st.shadowScale = Math.max(0.45, 1 - h * 0.09);
      st.shadowOpacity = Math.max(0.22, 0.55 - h * 0.05);
      this.shadow.position.set(px, g + 0.035, pz);
      this.shadow.scale.setScalar(st.shadowScale);
      this.shadowMat.opacity = st.shadowOpacity;
      this.shadow.visible = true;
    } else this.shadow.visible = false;
    const air = !grounded && h > 0.2;
    if (air || (!grounded && st.overVoid)) {
      if (!st.overVoid && g !== null) {
        this.reticle.position.set(px, g + 0.045, pz);
        this.reticleMat.color.setHex(0xfff1a8);
        st.reticleOpacity = 0.85;
        this.reticle.scale.setScalar(0.9 + 0.08 * Math.sin(t * 12));
      } else {
        // over a pit: a faint red ring at the height you left from, so a missing floor reads at a glance
        this.reticle.position.set(px, fallbackY + 0.045, pz);
        this.reticleMat.color.setHex(0xff3b30);
        st.reticleOpacity = 0.3;
        this.reticle.scale.setScalar(1.1);
      }
      this.reticle.rotation.y = t * 1.5;
      this.reticleMat.opacity = st.reticleOpacity;
      this.reticle.visible = true;
    } else this.reticle.visible = false;
    st.shadow = this.shadow.visible;
    st.reticle = this.reticle.visible;
  }
}
