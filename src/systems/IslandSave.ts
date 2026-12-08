// ISLANDS meta-progression: banked XP, shrine upgrades, home position/tier. Persisted in localStorage.
import { PLAYER_CONFIG } from '../constants';
import type { Player3D } from '../entities/Player3D';

export type UpgradeId = 'charge' | 'cooldown' | 'distance' | 'maxHp';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  desc: string;
  /** Cost of buying tier n+1 (index = current level). */
  costs: number[];
}

export const UPGRADES: UpgradeDef[] = [
  { id: 'charge', name: 'SWIFT TIDE', desc: 'Dash charges faster', costs: [25, 60, 120, 220] },
  { id: 'cooldown', name: 'QUICK EBB', desc: 'Shorter dash cooldown', costs: [25, 60, 120, 220] },
  { id: 'distance', name: 'LONG REACH', desc: 'Longer charged dash (hard cap 11)', costs: [30, 70, 140, 250] },
  { id: 'maxHp', name: 'DEEP HUE', desc: '+1 max HP', costs: [40, 90, 170, 300] },
];

/** Per-level multipliers (level 0 = base). Charge time and cooldown keep the Player3D floors; distance keeps DASH_MAX_DISTANCE. */
export const CHARGE_RATE = [1, 1.15, 1.32, 1.52, 1.75];
export const COOLDOWN_MULT = [1, 0.88, 0.77, 0.67, 0.58];
export const DIST_MULT = [1, 1.04, 1.08, 1.12, 1.16];

export interface IslandSaveData {
  v: 1;
  seed: number;
  banked: number;
  upgrades: Record<UpgradeId, number>;
  homeIndex: number;
  homeTier: number;
  /** Portal hook: a portal to the next level is planned after the 3rd boss (not built yet). */
  bossesDefeated: number;
  /** Ids of secret chests already opened (they stay open forever). */
  chests: string[];
  /** v0.2.8: bosses finished while AWAKENED (MASTERPIECE). */
  masterpieceCount: number;
  /** v0.2.8: home island indices left fully painted by a MASTERPIECE (their home stays at vibrance 1.0). */
  paintedHomes: number[];
}

export const ISLAND_SAVE_KEY = 'chromawake_islands_v1';
export const DEFAULT_SEED = 1337;

export function freshSave(seed = DEFAULT_SEED): IslandSaveData {
  return { v: 1, seed, banked: 0, upgrades: { charge: 0, cooldown: 0, distance: 0, maxHp: 0 }, homeIndex: 0, homeTier: 0, bossesDefeated: 0, chests: [], masterpieceCount: 0, paintedHomes: [] };
}

export function loadIslandSave(): IslandSaveData {
  try {
    const raw = window.localStorage.getItem(ISLAND_SAVE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<IslandSaveData>;
      const f = freshSave(typeof p.seed === 'number' ? p.seed : DEFAULT_SEED);
      const up = (p.upgrades ?? {}) as Partial<Record<UpgradeId, number>>;
      for (const u of UPGRADES) f.upgrades[u.id] = Math.max(0, Math.min(u.costs.length, Math.floor(up[u.id] ?? 0)));
      f.banked = Math.max(0, Math.floor(p.banked ?? 0));
      f.homeIndex = Math.max(0, Math.floor(p.homeIndex ?? 0));
      f.homeTier = Math.max(0, Math.floor(p.homeTier ?? 0));
      f.bossesDefeated = Math.max(0, Math.floor(p.bossesDefeated ?? 0));
      f.chests = Array.isArray(p.chests) ? p.chests.filter((c): c is string => typeof c === 'string') : [];
      f.masterpieceCount = Math.max(0, Math.floor(p.masterpieceCount ?? 0));
      f.paintedHomes = Array.isArray(p.paintedHomes) ? [...new Set(p.paintedHomes.filter((c): c is number => Number.isInteger(c) && c >= 0))] : [];
      return f;
    }
  } catch {
    // corrupt / unavailable storage: start fresh
  }
  return freshSave();
}

export function saveIslandSave(s: IslandSaveData): void {
  try {
    window.localStorage.setItem(ISLAND_SAVE_KEY, JSON.stringify(s));
  } catch {
    // storage unavailable (private mode); progress lives for this session only
  }
}

export function clearIslandSave(): void {
  try {
    window.localStorage.removeItem(ISLAND_SAVE_KEY);
  } catch {
    // ignore
  }
}

export function upgradeCost(s: IslandSaveData, id: UpgradeId): number | null {
  const def = UPGRADES.find((u) => u.id === id)!;
  const lvl = s.upgrades[id];
  return lvl >= def.costs.length ? null : def.costs[lvl];
}

/** Spend banked XP on the next tier. Returns false if maxed or unaffordable. */
export function buyUpgrade(s: IslandSaveData, id: UpgradeId): boolean {
  const cost = upgradeCost(s, id);
  if (cost === null || s.banked < cost) return false;
  s.banked -= cost;
  s.upgrades[id] += 1;
  return true;
}

/** Write upgrade levels onto the player (absolute, so calling it again is harmless). */
export function applyUpgrades(player: Player3D, s: IslandSaveData, refillHp: boolean): void {
  player.boons.chargeRateMult = CHARGE_RATE[s.upgrades.charge];
  player.boons.dashCooldownMult = COOLDOWN_MULT[s.upgrades.cooldown];
  player.boons.chargedDistMult = DIST_MULT[s.upgrades.distance];
  const newMax = PLAYER_CONFIG.maxHp + s.upgrades.maxHp;
  const gained = newMax - player.maxHp;
  player.maxHp = newMax;
  player.hp = refillHp ? newMax : Math.min(newMax, player.hp + Math.max(0, gained));
}
