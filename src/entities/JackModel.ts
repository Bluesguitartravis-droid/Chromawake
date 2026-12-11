// v0.3.9 SPLATTER JACK placeholder model (primitives; Tim's real model replaces it later). A muralist in a long
// ultramarine coat with an ochre scarf and a wide-brim hat, carrying two brush-pistols (paint-tipped barrels).
// Same pivot names as huekeeper.glb so Player3D's rig animation drives it unchanged (Pivot_Blade = right pistol).
import * as THREE from 'three';

export const JACK_COLORS = { coat: 0x2f4fb8, coatDark: 0x1f3478, scarf: 0xe8a23a, skin: 0xe9c6a0, hat: 0x2a2320, gun: 0x6b4a2e, paint: 0x2ee6c8, boots: 0x231d1a };

export function buildJackModel(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'splatter_jack';
  const ink = new THREE.MeshBasicMaterial({ color: 0x1c1a17, side: THREE.BackSide });
  const mats = new Map<number, THREE.MeshToonMaterial>();
  const mat = (c: number, emissive = 0) => {
    const k = c * 2 + (emissive ? 1 : 0);
    let m = mats.get(k);
    if (!m) {
      m = new THREE.MeshToonMaterial({ color: c, emissive: emissive ? c : 0x000000, emissiveIntensity: emissive });
      m.name = `jack_${c.toString(16)}`;
      mats.set(k, m);
    }
    return m;
  };
  const part = (parent: THREE.Object3D, geo: THREE.BufferGeometry, c: number, x: number, y: number, z: number, name: string, outline = true, emissive = 0) => {
    const m = new THREE.Mesh(geo, mat(c, emissive));
    m.name = name;
    m.position.set(x, y, z);
    m.castShadow = true;
    if (outline) {
      const o = new THREE.Mesh(geo, ink);
      o.name = `${name}_outline`;
      o.scale.setScalar(1.07);
      o.castShadow = false;
      m.add(o);
    }
    parent.add(m);
    return m;
  };
  const pivot = (parent: THREE.Object3D, name: string, x: number, y: number, z: number) => {
    const p = new THREE.Object3D();
    p.name = name;
    p.position.set(x, y, z);
    parent.add(p);
    return p;
  };
  const legL = pivot(root, 'Pivot_LegL', -0.17, 0.62, 0);
  const legR = pivot(root, 'Pivot_LegR', 0.17, 0.62, 0);
  for (const l of [legL, legR]) part(l, new THREE.BoxGeometry(0.2, 0.62, 0.24), JACK_COLORS.boots, 0, -0.31, 0, 'jack_leg');
  const torso = pivot(root, 'Pivot_Torso', 0, 0.92, 0);
  // Long coat: a flared cylinder from chest to knee.
  part(torso, new THREE.CylinderGeometry(0.3, 0.46, 1.05, 10), JACK_COLORS.coat, 0, 0.12, 0, 'jack_coat');
  part(torso, new THREE.TorusGeometry(0.27, 0.07, 6, 12).rotateX(Math.PI / 2), JACK_COLORS.scarf, 0, 0.6, 0, 'jack_scarf', false);
  const cape = pivot(torso, 'Pivot_Cape', 0, 0.45, -0.22);
  part(cape, new THREE.BoxGeometry(0.62, 0.95, 0.06), JACK_COLORS.coatDark, 0, -0.5, -0.06, 'jack_coattail');
  const head = pivot(torso, 'Pivot_Head', 0, 0.75, 0);
  part(head, new THREE.SphereGeometry(0.24, 12, 10), JACK_COLORS.skin, 0, 0.2, 0, 'jack_head');
  part(head, new THREE.CylinderGeometry(0.46, 0.46, 0.05, 14), JACK_COLORS.hat, 0, 0.36, 0, 'jack_brim');
  part(head, new THREE.CylinderGeometry(0.2, 0.25, 0.26, 12), JACK_COLORS.hat, 0, 0.5, 0, 'jack_crown', false);
  part(head, new THREE.SphereGeometry(0.045, 6, 5), JACK_COLORS.paint, 0.09, 0.22, 0.21, 'jack_eye', false, 0.9);
  part(head, new THREE.SphereGeometry(0.045, 6, 5), JACK_COLORS.paint, -0.09, 0.22, 0.21, 'jack_eye', false, 0.9);
  const armL = pivot(torso, 'Pivot_ArmL', -0.4, 0.5, 0);
  const armR = pivot(torso, 'Pivot_ArmR', 0.4, 0.5, 0);
  for (const [a, side] of [[armL, -1], [armR, 1]] as [THREE.Object3D, number][]) {
    part(a, new THREE.BoxGeometry(0.16, 0.56, 0.18), JACK_COLORS.coat, 0, -0.26, 0, 'jack_arm');
    const gun = side > 0 ? pivot(a, 'Pivot_Blade', 0, -0.56, 0.05) : pivot(a, 'Pivot_GunL', 0, -0.56, 0.05);
    part(gun, new THREE.BoxGeometry(0.12, 0.16, 0.42), JACK_COLORS.gun, 0, 0, 0.14, 'jack_pistol');
    part(gun, new THREE.ConeGeometry(0.07, 0.18, 7).rotateX(Math.PI / 2), JACK_COLORS.paint, 0, 0.02, 0.43, 'jack_brushtip', false, 0.7);
  }
  return root;
}
