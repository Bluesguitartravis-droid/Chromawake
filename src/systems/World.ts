// Player collision "world". The arena uses the classic flat world (ground y = 0, pillars/crates/bounds).
// The platforming test room uses a block world: axis-aligned columns with a walkable top at `top`.
import { resolveArenaObstacles } from './ArenaPhysics';

/** One dash may climb at most this much (one step = 1.2 units). Walking climbs nothing. */
export const DASH_STEP_UP = 1.25;
export const WALK_STEP_UP = 0.05;

export interface PlayerWorld {
  readonly kind: 'arena' | 'blocks';
  /** Highest walkable surface under (x,z) whose top is <= y + tol, or null if nothing (a pit). */
  groundAt(x: number, z: number, y: number, tol: number): number | null;
  /** Push a circle (radius) at height y out of anything taller than y + stepUp. */
  resolveLateral(pos: { x: number; z: number }, radius: number, y: number, stepUp: number): void;
}

export const ARENA_WORLD: PlayerWorld = {
  kind: 'arena',
  groundAt: () => 0,
  resolveLateral: (pos, radius) => resolveArenaObstacles(pos, radius),
};

export interface Block {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  top: number;
  name: string;
  /** Optional colour multiplier (0xRRGGBB) for the merged top/side faces (island palettes). */
  tint?: number;
}

export class BlockWorld implements PlayerWorld {
  public readonly kind = 'blocks' as const;
  constructor(
    public readonly blocks: readonly Block[],
    private readonly bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  ) {}

  public groundAt(x: number, z: number, y: number, tol: number): number | null {
    let best: number | null = null;
    for (const b of this.blocks) {
      if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
      if (b.top <= y + tol && (best === null || b.top > best)) best = b.top;
    }
    return best;
  }

  public blockAt(x: number, z: number, y: number, tol = WALK_STEP_UP): Block | null {
    let best: Block | null = null;
    for (const b of this.blocks) {
      if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
      if (b.top <= y + tol && (!best || b.top > best.top)) best = b;
    }
    return best;
  }

  public resolveLateral(pos: { x: number; z: number }, radius: number, y: number, stepUp: number): void {
    pos.x = Math.min(this.bounds.maxX, Math.max(this.bounds.minX, pos.x));
    pos.z = Math.min(this.bounds.maxZ, Math.max(this.bounds.minZ, pos.z));
    for (let pass = 0; pass < 2; pass++) {
      for (const b of this.blocks) {
        if (b.top <= y + stepUp) continue; // walkable from here (or climbable by this dash)
        const cx = Math.max(b.minX, Math.min(pos.x, b.maxX));
        const cz = Math.max(b.minZ, Math.min(pos.z, b.maxZ));
        const dx = pos.x - cx;
        const dz = pos.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= radius * radius) continue;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          pos.x += (dx / d) * (radius - d);
          pos.z += (dz / d) * (radius - d);
        } else {
          // Center inside the block: push out along the shallowest axis.
          const l = pos.x - b.minX;
          const r = b.maxX - pos.x;
          const n = pos.z - b.minZ;
          const f = b.maxZ - pos.z;
          const m = Math.min(l, r, n, f);
          if (m === l) pos.x = b.minX - radius;
          else if (m === r) pos.x = b.maxX + radius;
          else if (m === n) pos.z = b.minZ - radius;
          else pos.z = b.maxZ + radius;
        }
      }
    }
  }
}

export interface DashProbe {
  /** Horizontal distance the dash can actually travel before a wall/pillar stops it. */
  dist: number;
  /** Height the dash ends at (after any single step-up). */
  endY: number;
  /** Ground height under the end point (where the hero lands after falling), or null for a pit. */
  landY: number | null;
  blocked: boolean;
}

/** March a dash through the world the same way the player moves (lateral push + single step-up). */
export function probeDash(
  world: PlayerWorld,
  x: number,
  y: number,
  z: number,
  dx: number,
  dz: number,
  dist: number,
  radius: number
): DashProbe {
  const step = 0.2;
  let cy = y;
  let px = x;
  let pz = z;
  let traveled = 0;
  let blocked = false;
  while (traveled < dist - 1e-6) {
    const s = Math.min(step, dist - traveled);
    const pos = { x: px + dx * s, z: pz + dz * s };
    world.resolveLateral(pos, radius, cy, DASH_STEP_UP);
    const moved = (pos.x - px) * dx + (pos.z - pz) * dz;
    if (moved < s * 0.5) {
      blocked = true;
      break;
    }
    px = pos.x;
    pz = pos.z;
    traveled += s;
    const g = world.groundAt(px, pz, cy, DASH_STEP_UP);
    if (g !== null && g > cy) cy = g;
  }
  return { dist: traveled, endY: cy, landY: world.groundAt(px, pz, cy, WALK_STEP_UP), blocked };
}
