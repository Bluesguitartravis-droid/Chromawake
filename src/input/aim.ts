// Strike aiming for gamepad: stick direction (right stick preferred) -> world aim angle, plus a mild aim-assist cone.
import { PLAYER_CONFIG } from '../constants';

const INV_SQRT2 = Math.SQRT1_2;

/** Convert a screen-space stick vector to an isometric world (x, z) direction. */
export function stickToWorld(sx: number, sy: number): { x: number; z: number } {
  const x = (sx + sy) * INV_SQRT2;
  const z = (-sx + sy) * INV_SQRT2;
  const len = Math.hypot(x, z);
  return len > 0 ? { x: x / len, z: z / len } : { x: 0, z: 0 };
}

export interface AimTarget {
  x: number;
  z: number;
  radius: number;
  alive: boolean;
}

export interface AimResult {
  angle: number;
  assisted: boolean;
}

export const AIM_ASSIST = {
  range: PLAYER_CONFIG.slashReach + 2.2,
  coneHalfAngle: (38 * Math.PI) / 180,
  pull: 0.65, // 0 = pure stick aim, 1 = snap fully onto the target
};

function angleDiff(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * baseAngle: direction the player is aiming (stick) or facing. hasStick widens nothing; the cone is the same,
 * but with no stick input the assist is a little stronger so button-only strikes still land.
 */
export function resolveAim(
  px: number,
  pz: number,
  baseAngle: number,
  hasStick: boolean,
  enemies: readonly AimTarget[]
): AimResult {
  let best: AimTarget | null = null;
  let bestScore = Infinity;
  for (const e of enemies) {
    if (!e.alive) continue;
    const dx = e.x - px;
    const dz = e.z - pz;
    const dist = Math.hypot(dx, dz);
    if (dist > AIM_ASSIST.range + e.radius || dist < 0.05) continue;
    const ang = Math.atan2(dx, dz);
    const off = Math.abs(angleDiff(baseAngle, ang));
    if (off > AIM_ASSIST.coneHalfAngle) continue;
    const score = off * 2.2 + dist * 0.12;
    if (score < bestScore) {
      bestScore = score;
      best = e;
    }
  }
  if (!best) return { angle: baseAngle, assisted: false };
  const targetAng = Math.atan2(best.x - px, best.z - pz);
  const pull = hasStick ? AIM_ASSIST.pull : Math.min(1, AIM_ASSIST.pull + 0.2);
  return { angle: baseAngle + angleDiff(baseAngle, targetAng) * pull, assisted: true };
}
