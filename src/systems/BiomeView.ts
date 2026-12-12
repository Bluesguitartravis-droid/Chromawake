// v0.4.3 biome floor overlays: ICE glaze, bubbling ACID, scrolling TREADMILL chevrons and bright safe-stone / sky-pad rims.
// Everything in the island window is merged into ONE mesh with ONE tiny shader over a 2x2 canvas atlas (1 draw, no shadows),
// so no biome adds more than a single draw call on Low (RG Rotate).
import * as THREE from 'three';
import type { IslandDef } from './Islands';

const CELL = { ice: [0, 0.5], acid: [0.5, 0.5], rim: [0, 0], belt: [0.5, 0] } as const;

function atlas(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S * 2;
  const g = c.getContext('2d')!;
  // ICE (top-left): pale blue glaze with crystalline facets and a white sheen
  g.fillStyle = '#cdeeff'; g.fillRect(0, 0, S, S);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 14; k++) {
    g.fillStyle = 'rgba(' + (150 + rnd() * 60 | 0) + ',' + (205 + rnd() * 40 | 0) + ',255,0.55)';
    g.beginPath(); const x = rnd() * S, y = rnd() * S; g.moveTo(x, y);
    for (let v = 0; v < 3; v++) g.lineTo(x + (rnd() - 0.5) * 60, y + (rnd() - 0.5) * 60);
    g.closePath(); g.fill();
  }
  g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 2;
  for (let k = 0; k < 6; k++) { g.beginPath(); const x = rnd() * S, y = rnd() * S; g.moveTo(x, y); g.lineTo(x + 18 + rnd() * 20, y - 10 - rnd() * 14); g.stroke(); }
  g.strokeStyle = 'rgba(90,150,200,0.5)'; g.lineWidth = 1; g.strokeRect(1, 1, S - 2, S - 2);
  // ACID (top-right): chartreuse solvent with bubbles
  g.fillStyle = '#7fd11b'; g.fillRect(S, 0, S, S);
  const grd = g.createRadialGradient(S * 1.5, S * 0.5, 10, S * 1.5, S * 0.5, 90);
  grd.addColorStop(0, 'rgba(210,255,60,0.55)'); grd.addColorStop(1, 'rgba(40,120,10,0.35)');
  g.fillStyle = grd; g.fillRect(S, 0, S, S);
  for (let k = 0; k < 22; k++) {
    const x = S + 6 + rnd() * (S - 12), y = 6 + rnd() * (S - 12), rr = 2 + rnd() * 7;
    g.fillStyle = 'rgba(230,255,120,0.85)'; g.beginPath(); g.arc(x, y, rr, 0, 6.29); g.fill();
    g.strokeStyle = 'rgba(30,90,0,0.8)'; g.lineWidth = 1.5; g.stroke();
  }
  // RIM (bottom-left): bright cream lip with an ink edge
  g.fillStyle = '#fff4cf'; g.fillRect(0, S, S, S);
  g.fillStyle = '#ffd36b'; g.fillRect(0, S + S * 0.55, S, S * 0.25);
  g.fillStyle = '#2b2622'; g.fillRect(0, S + S * 0.85, S, S * 0.15);
  // BELT (bottom-right): dark steel with an orange chevron pointing up (+v)
  g.fillStyle = '#3d3f45'; g.fillRect(S, S, S, S);
  g.fillStyle = '#4a4d55'; g.fillRect(S, S, 10, S); g.fillRect(2 * S - 10, S, 10, S);
  g.fillStyle = '#ff9f43';
  g.beginPath(); g.moveTo(S + 20, S + 96); g.lineTo(S + 64, S + 40); g.lineTo(S + 108, S + 96); g.lineTo(S + 86, S + 96); g.lineTo(S + 64, S + 68); g.lineTo(S + 42, S + 96); g.closePath(); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class BiomeView {
  public readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;
  public quads = 0;

  constructor() {
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: atlas() }, uTime: { value: 0 } },
      vertexShader: 'attribute vec2 aCell; attribute vec2 aScroll; uniform float uTime; varying vec2 vUv; varying vec2 vCell; varying float vAcid;' +
        'void main(){ vUv = uv + uTime * aScroll; vCell = aCell; vAcid = (aCell.x > 0.25 && aCell.y > 0.25) ? 1.0 : 0.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D map; uniform float uTime; varying vec2 vUv; varying vec2 vCell; varying float vAcid;' +
        'void main(){ vec2 t = clamp(fract(vUv), 0.01, 0.99); vec4 c = texture2D(map, vCell + t * 0.5);' +
        ' c.rgb *= 1.0 + vAcid * 0.18 * sin(uTime * 3.0 + vUv.x * 2.0 + vUv.y * 1.3); gl_FragColor = vec4(c.rgb, 1.0);' + '\n#include <colorspace_fragment>\n}',
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.mat);
    this.mesh.name = 'isl_biome';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  public update(t: number): void {
    this.mat.uniforms.uTime.value = t % 1000;
  }

  public setWindow(wins: IslandDef[]): void {
    const P: number[] = [], U: number[] = [], C: number[] = [], Sc: number[] = [];
    const quad = (x0: number, x1: number, z0: number, z1: number, y: number, cell: readonly number[], tile: number, scroll: [number, number] = [0, 0], flipZ = 1) => {
      const v = [[x0, z1], [x1, z1], [x1, z0], [x0, z1], [x1, z0], [x0, z0]];
      for (const [x, z] of v) {
        P.push(x, y, z);
        U.push(x / tile, (flipZ * z) / tile);
        C.push(cell[0], cell[1]);
        Sc.push(scroll[0], scroll[1]);
      }
    };
    const rim = (b: { minX: number; maxX: number; minZ: number; maxZ: number; top: number }) => {
      const w = 0.24, y = b.top + 0.04;
      // rims are drawn as thin strips; uv runs along the strip so the stripe pattern reads across it
      const strip = (x0: number, x1: number, z0: number, z1: number, alongX: boolean) => {
        const v = [[x0, z1], [x1, z1], [x1, z0], [x0, z1], [x1, z0], [x0, z0]];
        for (const [x, z] of v) {
          P.push(x, y, z);
          U.push(alongX ? x / 2 : z / 2, alongX ? (z - z0) / w * 0.98 : (x - x0) / w * 0.98);
          C.push(CELL.rim[0], CELL.rim[1]);
          Sc.push(0, 0);
        }
      };
      strip(b.minX, b.maxX, b.maxZ - w, b.maxZ, true);
      strip(b.minX, b.maxX, b.minZ, b.minZ + w, true);
      strip(b.minX, b.minX + w, b.minZ, b.maxZ, false);
      strip(b.maxX - w, b.maxX, b.minZ, b.maxZ, false);
    };
    for (const isl of wins) {
      if (isl.biome === 'ICE') for (const b of isl.blocks) if (!/_gt\d/.test(b.name)) quad(b.minX, b.maxX, b.minZ, b.maxZ, b.top + 0.03, CELL.ice, 3.2);
      for (const a of isl.hazard.acid) quad(a.minX, a.maxX, a.minZ, a.maxZ, isl.top + 0.03, CELL.acid, 2.6, [0.05, 0.035]);
      const bt = isl.hazard.belt;
      if (bt) quad(bt.rect.minX, bt.rect.maxX, bt.rect.minZ, bt.rect.maxZ, isl.top + 0.03, CELL.belt, 2.4, [0, -bt.speed / 2.4], bt.dirZ);
      for (const s of isl.hazard.safe) rim(s);
    }
    this.quads = P.length / 18;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    g.setAttribute('aCell', new THREE.Float32BufferAttribute(C, 2));
    g.setAttribute('aScroll', new THREE.Float32BufferAttribute(Sc, 2));
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
    this.mesh.visible = P.length > 0;
  }
}
