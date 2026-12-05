// Platforming test room: chunky raised blocks on three height levels, one charged-dash gap, dash-up steps,
// drop-downs, pits. All platform geometry is merged into 3 draw calls (tops, sides, ink outlines) + 1 pit plane.
import * as THREE from 'three';
import { PALETTE } from '../constants';
import type { EnemyKind } from '../types';
import type { ModelLibrary } from './ModelLibrary';
import { Block, BlockWorld } from './World';

export const LEVEL_STEP = 1.2; // one step; DASH_STEP_UP (1.25) climbs exactly one

/**
 * Layout (x grows to the right of the quay, z toward the camera-left). Gap between START and FAR is 8.0 units:
 * from ~0.5 u behind the edge you need ~8.5 u of dash = ~80% charge (base 4.5 -> full 9.5).
 */
export const TEST_ROOM_GAP = { fromX: -8, toX: 0 };

export const TEST_ROOM_BLOCKS: Block[] = [
  { name: 'start_floor', minX: -28, maxX: -8, minZ: -9, maxZ: 9, top: 0 },
  { name: 'step', minX: -17, maxX: -11, minZ: -8.5, maxZ: -1, top: LEVEL_STEP },
  { name: 'high', minX: -17, maxX: -13.5, minZ: -8.5, maxZ: -4.5, top: LEVEL_STEP * 2 },
  { name: 'far_floor', minX: 0, maxX: 28, minZ: -9, maxZ: 9, top: 0 },
  { name: 'ledge_east', minX: 5, maxX: 13, minZ: 1, maxZ: 8, top: LEVEL_STEP },
  { name: 'ledge_south', minX: 17, maxX: 25, minZ: -8, maxZ: -1, top: LEVEL_STEP },
];

export const TEST_ROOM_SPAWN = { x: -22, z: 0 };
export const TEST_ROOM_PIT_Y = -4;

export const TEST_ROOM_ENEMIES: { kind: EnemyKind; block: string; x: number; z: number }[] = [
  { kind: 'ash_porter', block: 'ledge_east', x: 10, z: 5 },
  { kind: 'ash_porter', block: 'ledge_south', x: 22, z: -4.5 },
];

const BOTTOM = -7; // side faces run this deep so pits read as deep

export class TestRoom {
  public group = new THREE.Group();
  public world: BlockWorld;
  public blocks = TEST_ROOM_BLOCKS;

  constructor(scene: THREE.Scene, models: ModelLibrary) {
    this.world = new BlockWorld(TEST_ROOM_BLOCKS, { minX: -34, maxX: 34, minZ: -16, maxZ: 16 });
    this.build(models);
    this.group.visible = false;
    scene.add(this.group);
  }

  public blockByName(name: string): Block {
    const b = this.blocks.find((q) => q.name === name);
    if (!b) throw new Error(`no block ${name}`);
    return b;
  }

  private build(models: ModelLibrary): void {
    const tex = models.textures;
    const topPos: number[] = [];
    const topNor: number[] = [];
    const topUv: number[] = [];
    const sidePos: number[] = [];
    const sideNor: number[] = [];
    const sideUv: number[] = [];
    const sideCol: number[] = [];
    const lines: number[] = [];

    const quad = (
      P: number[], N: number[], U: number[],
      a: number[], b: number[], c: number[], d: number[], n: number[], ua: number[], ub: number[], uc: number[], ud: number[]
    ): void => {
      // two triangles a-b-c, a-c-d
      for (const v of [a, b, c, a, c, d]) P.push(v[0], v[1], v[2]);
      for (let i = 0; i < 6; i++) N.push(n[0], n[1], n[2]);
      for (const u of [ua, ub, uc, ua, uc, ud]) U.push(u[0], u[1]);
    };

    for (const b of this.blocks) {
      const { minX: x0, maxX: x1, minZ: z0, maxZ: z1, top: y1 } = b;
      // Floors sit low (side faces down into the pit); raised platforms rest on the floor beneath.
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      let y0 = BOTTOM;
      for (const o of this.blocks) {
        if (o !== b && o.top < y1 && cx >= o.minX && cx <= o.maxX && cz >= o.minZ && cz <= o.maxZ) y0 = Math.max(y0, o.top);
      }
      // Top (CCW seen from above => normal +Y)
      quad(topPos, topNor, topUv, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0],
        [x0 / 29, z1 / 23], [x1 / 29, z1 / 23], [x1 / 29, z0 / 23], [x0 / 29, z0 / 23]);
      const sides: [number[], number[], number[]][] = [
        [[x0, 0, z1], [x1, 0, z1], [0, 0, 1]], // +Z face
        [[x1, 0, z0], [x0, 0, z0], [0, 0, -1]], // -Z
        [[x1, 0, z1], [x1, 0, z0], [1, 0, 0]], // +X
        [[x0, 0, z0], [x0, 0, z1], [-1, 0, 0]], // -X
      ];
      for (const [p, q, n] of sides) {
        const len = Math.hypot(q[0] - p[0], q[2] - p[2]);
        quad(sidePos, sideNor, sideUv,
          [p[0], y0, p[2]], [q[0], y0, q[2]], [q[0], y1, q[2]], [p[0], y1, p[2]], n,
          [0, y0 / 8], [len / 8, y0 / 8], [len / 8, y1 / 8], [0, y1 / 8]);
        // Vertex colors: darker toward the bottom so height reads in iso; a light lip right under the top edge.
        const dark = [0.42, 0.4, 0.37];
        const lip = [0.95, 0.93, 0.88];
        for (const c of [dark, dark, lip, dark, lip, lip]) sideCol.push(c[0], c[1], c[2]);
      }
      // Ink outline: top rectangle + the four vertical corners down to the floor level below.
      const cornerFloor = y0;
      const tl = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
      for (let i = 0; i < 4; i++) {
        const a = tl[i];
        const c = tl[(i + 1) % 4];
        lines.push(a[0], y1 + 0.01, a[1], c[0], y1 + 0.01, c[1]);
        lines.push(a[0], y1, a[1], a[0], cornerFloor, a[1]);
      }
    }

    const topGeo = new THREE.BufferGeometry();
    topGeo.setAttribute('position', new THREE.Float32BufferAttribute(topPos, 3));
    topGeo.setAttribute('normal', new THREE.Float32BufferAttribute(topNor, 3));
    topGeo.setAttribute('uv', new THREE.Float32BufferAttribute(topUv, 2));
    const topMat = new THREE.MeshStandardMaterial({
      color: 0xe8e3d8,
      map: tex.stoneFloor,
      roughness: 0.9,
      metalness: 0.02,
    });
    const tops = new THREE.Mesh(topGeo, topMat);
    tops.receiveShadow = true;
    tops.name = 'room_tops';

    const sideGeo = new THREE.BufferGeometry();
    sideGeo.setAttribute('position', new THREE.Float32BufferAttribute(sidePos, 3));
    sideGeo.setAttribute('normal', new THREE.Float32BufferAttribute(sideNor, 3));
    sideGeo.setAttribute('uv', new THREE.Float32BufferAttribute(sideUv, 2));
    sideGeo.setAttribute('color', new THREE.Float32BufferAttribute(sideCol, 3));
    const sideMat = new THREE.MeshStandardMaterial({
      color: 0x9a948a,
      map: tex.pillarStone,
      vertexColors: true,
      roughness: 0.95,
      metalness: 0,
    });
    const sidesMesh = new THREE.Mesh(sideGeo, sideMat);
    sidesMesh.castShadow = true;
    sidesMesh.receiveShadow = true;
    sidesMesh.name = 'room_sides';

    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    const outline = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: PALETTE.INK }));
    outline.name = 'room_outline';

    const pit = new THREE.Mesh(
      new THREE.PlaneGeometry(120, 80),
      new THREE.MeshBasicMaterial({ color: 0x2a2824 })
    );
    pit.rotation.x = -Math.PI / 2;
    pit.position.y = BOTTOM;
    pit.name = 'room_pit';

    this.group.add(tops, sidesMesh, outline, pit);
  }
}
