// Merged block geometry shared by the test room and the Islands mode: every block in a set goes into
// ONE top mesh, ONE side mesh and ONE ink LineSegments, with shared materials (3 draws + 1 shadow pass).
import * as THREE from 'three';
import { markCrisp } from './Graphics';
import { PALETTE } from '../constants';
import type { ModelLibrary } from './ModelLibrary';
import type { Block } from './World';
import { applyVibrance } from './Vibrance';

/** Bottom of a block's side faces when nothing is under it. */
export type BottomFn = (b: Block) => number;

export class BlockMeshSet {
  public readonly group = new THREE.Group();
  private readonly tops: THREE.Mesh;
  private readonly sides: THREE.Mesh;
  private readonly outline: THREE.LineSegments;

  constructor(models: ModelLibrary, namePrefix: string) {
    const tex = models.textures;
    const topMat = new THREE.MeshStandardMaterial({ color: 0xe8e3d8, map: tex.stoneFloor, roughness: 0.9, metalness: 0.02, vertexColors: true });
    const sideMat = new THREE.MeshStandardMaterial({
      color: 0x9a948a,
      map: tex.pillarStone,
      vertexColors: true,
      roughness: 0.95,
      metalness: 0,
    });
    applyVibrance(topMat);
    applyVibrance(sideMat);
    this.tops = new THREE.Mesh(new THREE.BufferGeometry(), topMat);
    this.tops.receiveShadow = true;
    this.tops.name = `${namePrefix}_tops`;
    this.sides = new THREE.Mesh(new THREE.BufferGeometry(), sideMat);
    this.sides.castShadow = false; // v0.3.3: level geometry only receives
    this.sides.receiveShadow = true;
    this.sides.name = `${namePrefix}_sides`;
    this.outline = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: PALETTE.INK }));
    markCrisp(this.outline.material as THREE.Material);
    this.outline.name = `${namePrefix}_outline`;
    // Geometry changes in place (islands stream in/out), so bounds are not stable: skip frustum culling.
    for (const m of [this.tops, this.sides, this.outline]) m.frustumCulled = false;
    this.group.add(this.tops, this.sides, this.outline);
  }

  /** Rebuild all merged geometry from `blocks`. A block resting on another block's top starts its sides there. */
  public setBlocks(blocks: readonly Block[], bottomFor: BottomFn): void {
    const topPos: number[] = [];
    const topNor: number[] = [];
    const topUv: number[] = [];
    const topCol: number[] = [];
    const tc = new THREE.Color();
    const sidePos: number[] = [];
    const sideNor: number[] = [];
    const sideUv: number[] = [];
    const sideCol: number[] = [];
    const lines: number[] = [];
    const quad = (
      P: number[], N: number[], U: number[],
      a: number[], b: number[], c: number[], d: number[], n: number[], ua: number[], ub: number[], uc: number[], ud: number[]
    ): void => {
      for (const v of [a, b, c, a, c, d]) P.push(v[0], v[1], v[2]);
      for (let i = 0; i < 6; i++) N.push(n[0], n[1], n[2]);
      for (const u of [ua, ub, uc, ua, uc, ud]) U.push(u[0], u[1]);
    };
    const dark = [0.42, 0.4, 0.37];
    const lip = [0.95, 0.93, 0.88];

    for (const b of blocks) {
      const { minX: x0, maxX: x1, minZ: z0, maxZ: z1, top: y1 } = b;
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      let y0 = bottomFor(b);
      for (const o of blocks) {
        if (o !== b && o.top < y1 && cx >= o.minX && cx <= o.maxX && cz >= o.minZ && cz <= o.maxZ) y0 = Math.max(y0, o.top);
      }
      tc.set(b.tint ?? 0xffffff);
      for (let k = 0; k < 6; k++) topCol.push(tc.r, tc.g, tc.b);
      quad(topPos, topNor, topUv, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0],
        [x0 / 29, z1 / 23], [x1 / 29, z1 / 23], [x1 / 29, z0 / 23], [x0 / 29, z0 / 23]);
      const sides: [number[], number[], number[]][] = [
        [[x0, 0, z1], [x1, 0, z1], [0, 0, 1]],
        [[x1, 0, z0], [x0, 0, z0], [0, 0, -1]],
        [[x1, 0, z1], [x1, 0, z0], [1, 0, 0]],
        [[x0, 0, z0], [x0, 0, z1], [-1, 0, 0]],
      ];
      for (const [p, q, n] of sides) {
        const len = Math.hypot(q[0] - p[0], q[2] - p[2]);
        quad(sidePos, sideNor, sideUv,
          [p[0], y0, p[2]], [q[0], y0, q[2]], [q[0], y1, q[2]], [p[0], y1, p[2]], n,
          [0, y0 / 8], [len / 8, y0 / 8], [len / 8, y1 / 8], [0, y1 / 8]);
        // Darker toward the bottom so height reads in iso; light lip under the top edge.
        for (const c of [dark, dark, lip, dark, lip, lip]) sideCol.push(c[0] * tc.r, c[1] * tc.g, c[2] * tc.b);
      }
      const tl = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
      for (let i = 0; i < 4; i++) {
        const a = tl[i];
        const c = tl[(i + 1) % 4];
        lines.push(a[0], y1 + 0.01, a[1], c[0], y1 + 0.01, c[1]);
        lines.push(a[0], y1, a[1], a[0], y0, a[1]);
      }
    }

    const topGeo = new THREE.BufferGeometry();
    topGeo.setAttribute('position', new THREE.Float32BufferAttribute(topPos, 3));
    topGeo.setAttribute('normal', new THREE.Float32BufferAttribute(topNor, 3));
    topGeo.setAttribute('uv', new THREE.Float32BufferAttribute(topUv, 2));
    topGeo.setAttribute('color', new THREE.Float32BufferAttribute(topCol, 3));
    const sideGeo = new THREE.BufferGeometry();
    sideGeo.setAttribute('position', new THREE.Float32BufferAttribute(sidePos, 3));
    sideGeo.setAttribute('normal', new THREE.Float32BufferAttribute(sideNor, 3));
    sideGeo.setAttribute('uv', new THREE.Float32BufferAttribute(sideUv, 2));
    sideGeo.setAttribute('color', new THREE.Float32BufferAttribute(sideCol, 3));
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    this.tops.geometry.dispose();
    this.sides.geometry.dispose();
    this.outline.geometry.dispose();
    this.tops.geometry = topGeo;
    this.sides.geometry = sideGeo;
    this.outline.geometry = lineGeo;
  }
}
