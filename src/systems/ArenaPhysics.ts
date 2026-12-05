import { ARENA_CRATES, ARENA_HALF_D, ARENA_HALF_W, ARENA_PILLARS } from '../constants';

export function resolveArenaObstacles(
  pos: { x: number; z: number },
  radius: number,
  margin = 0.35
): void {
  const maxX = ARENA_HALF_W - radius - margin;
  const maxZ = ARENA_HALF_D - radius - margin;
  if (pos.x < -maxX) pos.x = -maxX;
  else if (pos.x > maxX) pos.x = maxX;

  if (pos.z < -maxZ) pos.z = -maxZ;
  else if (pos.z > maxZ) pos.z = maxZ;

  // Circle vs Stone Pillars
  for (const p of ARENA_PILLARS) {
    const dx = pos.x - p.x;
    const dz = pos.z - p.z;
    const minDist = p.radius + radius;
    const distSq = dx * dx + dz * dz;
    if (distSq < minDist * minDist) {
      const dist = Math.sqrt(distSq);
      if (dist > 0.0001) {
        const push = (minDist - dist) / dist;
        pos.x += dx * push;
        pos.z += dz * push;
      } else {
        pos.x += minDist;
      }
    }
  }

  // Circle vs Cargo Crates (AABB)
  for (const c of ARENA_CRATES) {
    const closestX = Math.max(c.x - c.halfW, Math.min(pos.x, c.x + c.halfW));
    const closestZ = Math.max(c.z - c.halfD, Math.min(pos.z, c.z + c.halfD));
    const dx = pos.x - closestX;
    const dz = pos.z - closestZ;
    const distSq = dx * dx + dz * dz;
    if (distSq < radius * radius) {
      const dist = Math.sqrt(distSq);
      if (dist > 0.0001) {
        const push = (radius - dist) / dist;
        pos.x += dx * push;
        pos.z += dz * push;
      } else {
        pos.z += radius;
      }
    }
  }
}
