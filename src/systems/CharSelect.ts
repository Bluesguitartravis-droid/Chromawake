// v0.4.0 reflecting-pool character select stage + hero skins / alt ability loadout data.
// Cheap by design: no render targets. The "reflection" is a mirrored (scale.y = -1) copy of each hero drawn below a ground
// ring whose hole is the pool, seen through a translucent water disc. ~12 extra meshes, unlit-friendly materials, no shadows.
import * as THREE from 'three';
import type { HeroId } from './Loot';
import { buildJackModel } from '../entities/JackModel';
import type { ModelLibrary } from './ModelLibrary';

export interface SkinDef { id: string; name: string; locked: boolean; tint: number; accent: number; note: string; scarf?: number }
export interface AltDef { id: string; name: string; desc: string; locked: boolean }
export interface HeroSheet { name: string; title: string; color: string; abilities: { slot: string; name: string; desc: string }[]; backstory: string }

export const SKINS: Record<HeroId, SkinDef[]> = {
  swordsman: [
    { id: 'vermilion', name: 'VERMILION', locked: false, tint: 0xffffff, accent: 0xff2a3a, note: 'The Huekeeper as the first canvas knew him.' },
    { id: 'indigo_wash', name: 'INDIGO WASH', locked: false, tint: 0x9fb2ff, accent: 0x5b6ee1, note: 'Cooled in the night tide of the harbor.' },
    { id: 'gilded_leaf', name: 'GILDED LEAF', locked: true, tint: 0xffd36b, accent: 0xf4c95d, note: 'Leaf-gold armour from the shrine\'s last commission.' },
  ],
  gunslinger: [
    { id: 'cobalt', name: 'COBALT', locked: false, tint: 0x2f4fb8, accent: 0x2ee6c8, scarf: 0xe8a23a, note: 'Jack\'s road coat, cobalt and turpentine.' },
    { id: 'sanguine', name: 'SANGUINE', locked: false, tint: 0xa8262f, accent: 0xffb347, scarf: 0xf4e3c1, note: 'Dyed red after the Palette Knife duel.' },
    { id: 'oil_slick', name: 'OIL SLICK', locked: true, tint: 0x1e1b2e, accent: 0xd946ef, scarf: 0x2ee6c8, note: 'Rainbow-black, slick as spilled turpentine.' },
  ],
};

export const ALTS: Record<HeroId, AltDef[]> = {
  swordsman: [
    { id: 'homing_dash', name: 'HUNTING STROKE', desc: 'Homing dash through up to 3 foes. 5 s cooldown.', locked: false },
    { id: 'prism_parry', name: 'PRISM PARRY', desc: '0.45 s parry stance: blocks hits + bolts, then a prismatic counter-burst and 1 s invulnerability. 6 s cooldown.', locked: true },
  ],
  gunslinger: [
    { id: 'rapid_fire', name: 'RAPID FIRE', desc: 'x1.6 fire rate for 5 s. 7 s cooldown.', locked: false },
    { id: 'pigment_grenade', name: 'PIGMENT GRENADE', desc: 'Lob a paint grenade along your aim: AoE burst + a slowing splash zone. 6 s cooldown.', locked: true },
  ],
};

export const SHEETS: Record<HeroId, HeroSheet> = {
  swordsman: {
    name: 'THE HUEKEEPER', title: 'Swordsman of the Last Palette', color: '#FF2A3A',
    abilities: [
      { slot: 'PRIMARY', name: 'STRIKE', desc: 'X / RT: a sweeping vermilion slash.' },
      { slot: 'MOBILITY', name: 'CHARGED DASH', desc: 'B: tap to dash, hold to charge a longer one.' },
      { slot: 'ALT', name: 'HUNTING STROKE', desc: 'Y: homing dash through 3 foes (5 s).' },
      { slot: 'PASSIVE', name: 'CHROMA COMBO', desc: 'Chained hits paint the world and forge a Color Shield.' },
    ],
    backstory: 'The last keeper of the harbor shrine, he woke with a blade still wet with vermilion while the world bled grey. Every foe he cuts returns a little colour to the stone. He does not remember who drained the hues, only that he swore to paint them back.',
  },
  gunslinger: {
    name: 'SPLATTER JACK', title: 'Gunslinger of the Turpentine Road', color: '#2F4FB8',
    abilities: [
      { slot: 'PRIMARY', name: 'BRUSH-PISTOLS', desc: 'Right stick aims, RT / X fires alternating paint bolts.' },
      { slot: 'MOBILITY', name: 'ROLL', desc: 'B: 4 m dodge, invulnerable the whole roll (works mid-air).' },
      { slot: 'ALT', name: 'RAPID FIRE', desc: 'Y: x1.6 fire rate for 5 s (7 s).' },
      { slot: 'PASSIVE', name: 'LONG REACH', desc: 'Fights from range; bolts auto-aim gently onto nearby foes.' },
    ],
    backstory: 'A travelling sign-painter who traded his brushes for two pistols that shoot wet pigment. He rode into the harbor chasing the Varnisher who stole his colours. Loud, quick, and never quite clean, he paints the grey away one splatter at a time.',
  },
};

export const HERO_ORDER: HeroId[] = ['swordsman', 'gunslinger'];

/** Apply a skin to a hero body (swordsman: palette-texture tint; Jack: coat / scarf colours). Idempotent. */
export function applySkin(model: THREE.Object3D, hero: HeroId, skin: SkinDef): void {
  model.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.name.endsWith('_outline')) return;
    const m = o.material as THREE.MeshToonMaterial;
    if (!m || !m.color) return;
    if (hero === 'swordsman') {
      if (m.name === 'Mat_HuekeeperPalette') m.color.setHex(skin.tint);
    } else if (o.name === 'jack_coat' || o.name === 'jack_arm') m.color.setHex(skin.tint);
    else if (o.name === 'jack_coattail') m.color.setHex(skin.tint).multiplyScalar(0.62);
    else if (o.name === 'jack_scarf') m.color.setHex(skin.scarf ?? skin.accent);
    else if (o.name === 'jack_brushtip') { m.color.setHex(skin.accent); if (m.emissive) m.emissive.setHex(skin.accent); }
  });
}

/** Jack's materials are shared per colour inside one body; give each named part its own so skins can recolour parts independently. */
function splitMaterials(model: THREE.Object3D): void {
  model.traverse((o) => {
    if (o instanceof THREE.Mesh && !o.name.endsWith('_outline') && o.material) o.material = (o.material as THREE.Material).clone();
  });
}
export { splitMaterials };

export class CharSelectStage {
  public readonly group = new THREE.Group();
  public readonly displays: Record<HeroId, THREE.Group>;
  private readonly mirrors: Record<HeroId, THREE.Group>;
  private readonly water: THREE.Mesh;
  private readonly waterMat: THREE.MeshBasicMaterial;
  private readonly spot: THREE.Mesh;
  private readonly ripple: THREE.Mesh;
  public static readonly POS: Record<HeroId, THREE.Vector3> = { swordsman: new THREE.Vector3(-1.9, 0, -3.15), gunslinger: new THREE.Vector3(1.9, 0, -3.15) };
  public static readonly POOL_R = 3.4;

  constructor(models: ModelLibrary) {
    const g = this.group;
    g.name = 'char_select_stage';
    g.visible = false;
    // Ground: a ring around the pool (the hole lets the mirrored heroes show through the water).
    const stone = new THREE.MeshLambertMaterial({ color: 0x3a3631 });
    const ground = new THREE.Mesh(new THREE.RingGeometry(CharSelectStage.POOL_R, 26, 48, 1), stone);
    ground.rotation.x = -Math.PI / 2;
    ground.position.z = 0.6;
    g.add(ground);
    // Pool lip (a thin pale ring).
    const lip = new THREE.Mesh(new THREE.RingGeometry(CharSelectStage.POOL_R - 0.02, CharSelectStage.POOL_R + 0.22, 48, 1), new THREE.MeshBasicMaterial({ color: 0xc8c0b0 }));
    lip.rotation.x = -Math.PI / 2;
    lip.position.set(0, 0.01, 0.6);
    g.add(lip);
    // Water: translucent deep teal over the mirrored world; a dark floor far below keeps it from showing the sky.
    this.waterMat = new THREE.MeshBasicMaterial({ color: 0x0f3b48, transparent: true, opacity: 0.5, depthWrite: false });
    this.water = new THREE.Mesh(new THREE.CircleGeometry(CharSelectStage.POOL_R, 48), this.waterMat);
    this.water.rotation.x = -Math.PI / 2;
    this.water.position.set(0, 0.0, 0.6);
    this.water.renderOrder = 2;
    g.add(this.water);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(CharSelectStage.POOL_R * 3, 24), new THREE.MeshBasicMaterial({ color: 0x0a1a20 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, -6, 0.6);
    g.add(floor);
    this.ripple = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.68, 40, 1), new THREE.MeshBasicMaterial({ color: 0xbfe9f0, transparent: true, opacity: 0.4, depthWrite: false }));
    this.ripple.rotation.x = -Math.PI / 2;
    this.ripple.position.set(0, 0.02, 0.6);
    this.ripple.renderOrder = 3;
    g.add(this.ripple);
    // Focus spotlight: an additive soft disc under the focused hero (no real light).
    this.spot = new THREE.Mesh(new THREE.CircleGeometry(1.25, 32), new THREE.MeshBasicMaterial({ color: 0xffe2a8, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.spot.rotation.x = -Math.PI / 2;
    this.spot.position.y = 0.03;
    g.add(this.spot);
    // Back wall of standing stones for silhouette.
    const pillarMat = new THREE.MeshLambertMaterial({ color: 0x4a453e });
    const pillars = new THREE.InstancedMesh(new THREE.BoxGeometry(0.9, 1, 0.9), pillarMat, 5); // one draw for the whole row
    const pm = new THREE.Matrix4();
    for (let k = 0; k < 5; k++) {
      const h = 3.4 + (k % 2) * 1.4;
      pm.makeScale(1, h, 1).setPosition(-7 + k * 3.5, h / 2, -6.5 - (k % 2) * 0.8);
      pillars.setMatrixAt(k, pm);
    }
    pillars.computeBoundingSphere();
    g.add(pillars);
    const sword = models.instantiate('huekeeper', true);
    const jack = buildJackModel();
    splitMaterials(jack);
    const swordM = models.instantiate('huekeeper', true);
    const jackM = buildJackModel();
    splitMaterials(jackM);
    this.displays = { swordsman: this.wrap(sword, 'swordsman'), gunslinger: this.wrap(jack, 'gunslinger') };
    this.mirrors = { swordsman: this.wrap(swordM, 'swordsman'), gunslinger: this.wrap(jackM, 'gunslinger') };
    for (const h of HERO_ORDER) {
      this.mirrors[h].scale.y = -1;
      g.add(this.displays[h], this.mirrors[h]);
    }
  }

  private wrap(model: THREE.Object3D, h: HeroId): THREE.Group {
    const w = new THREE.Group();
    w.add(model);
    w.position.copy(CharSelectStage.POS[h]);
    w.rotation.y = h === 'swordsman' ? 0.35 : -0.35;
    model.traverse((o) => {
      o.castShadow = false;
      o.receiveShadow = false;
    });
    return w;
  }

  public setSkin(h: HeroId, skin: SkinDef): void {
    applySkin(this.displays[h], h, skin);
    applySkin(this.mirrors[h], h, skin);
  }

  /** focus 0..1 eased between the heroes; t = sim time. */
  public update(t: number, focus: HeroId, dt: number): void {
    const target = CharSelectStage.POS[focus];
    const k = Math.min(1, dt * 8);
    this.spot.position.x += (target.x - this.spot.position.x) * k;
    this.spot.position.z += (target.z - this.spot.position.z) * k;
    for (const h of HERO_ORDER) {
      const d = this.displays[h];
      const m = this.mirrors[h];
      const on = h === focus;
      const bob = Math.sin(t * (on ? 2.2 : 1.4) + (h === 'swordsman' ? 0 : 1.7)) * (on ? 0.05 : 0.02);
      const s = THREE.MathUtils.lerp(d.scale.x, on ? 1.12 : 0.94, k);
      const yaw = (h === 'swordsman' ? 0.35 : -0.35) + (on ? Math.sin(t * 0.8) * 0.18 : 0);
      d.scale.set(s, s, s);
      d.position.y = bob;
      d.rotation.y = yaw;
      m.scale.set(s, -s, s);
      m.position.y = -bob;
      m.rotation.y = yaw;
    }
    const rp = (t * 0.45) % 1;
    this.ripple.scale.setScalar(1 + rp * 4.2);
    (this.ripple.material as THREE.MeshBasicMaterial).opacity = 0.42 * (1 - rp);
    this.waterMat.opacity = 0.48 + Math.sin(t * 1.1) * 0.04;
  }
}
