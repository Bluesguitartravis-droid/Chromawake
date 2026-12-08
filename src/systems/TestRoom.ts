// Platforming test room: chunky raised blocks on three height levels, one charged-dash gap, dash-up steps,
// drop-downs, pits. All platform geometry is merged into 3 draw calls (tops, sides, ink outlines) + 1 pit plane.
import * as THREE from 'three';
import { BlockMeshSet } from './BlockMesh';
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
    const set = new BlockMeshSet(models, 'room');
    set.setBlocks(this.blocks, () => BOTTOM);
    const pit = new THREE.Mesh(new THREE.PlaneGeometry(120, 80), new THREE.MeshBasicMaterial({ color: 0x2a2824 }));
    pit.rotation.x = -Math.PI / 2;
    pit.position.y = BOTTOM;
    pit.name = 'room_pit';
    this.group.add(set.group, pit);
  }
}
