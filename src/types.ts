export type ScreenState = 'title' | 'playing' | 'boon' | 'gameover' | 'dead';

export type EnemyKind = 'ash_porter' | 'gull_drone' | 'rope_wight' | 'dock_capstan';

export type EnemyPhase = 'approach' | 'windup' | 'attack' | 'recover' | 'hurt';

export interface BoonDef {
  id: string;
  title: string;
  subtitle: string;
  accent: number;
  accentCss: string;
  /** Max times this boon can be offered/taken (unlimited when omitted). */
  maxStacks?: number;
}

export interface PlayerSnapshot {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  hp: number;
  maxHp: number;
  /** v0.3.6 TOPCOAT GLAZE overshield HP. */
  overshield?: number;
  facingAngle: number;
  isDashing: boolean;
  isAttacking: boolean;
  snared: boolean;
}

export interface GameStateSnapshot {
  screen: ScreenState;
  score: number;
  bestScore: number;
  lives: number;
  wave: number;
  combo: number;
  maxCombo: number;
  vibrancy: number;
  vibTier: number;
  shieldActive: boolean;
  shieldCharge: number;
  enemiesAlive: number;
  muted: boolean;
  paused: boolean;
  player: PlayerSnapshot;
}

export interface DashDebug {
  charging: boolean;
  charge: number; // 0..1 distance charge fraction (0 until the tap threshold is passed)
  heldSeconds: number;
  cooldown: number; // seconds remaining
  lastCooldownApplied: number;
  dashing: boolean;
  lastPlanned: number;
  lastTraveled: number;
  maxDistance: number;
  killResets: number;
  chargeTimeFull: number;
  stacks: Record<string, number>;
}

export interface GameHandle {
  state: GameStateSnapshot;
  sim: (seconds: number) => void;
  pause: () => void;
  resume: () => void;
  startGame?: () => void;
  /** Test/debug hooks (headless tests, tuning). */
  debug?: {
    enemies: () => { id: number; kind: EnemyKind; x: number; z: number; hp: number; alive: boolean }[];
    spawnEnemy: (kind: EnemyKind, x: number, z: number) => void;
    audio: () => { state: string | null; sampleRate: number | null; baseLatency: number | null; outputLatency: number | null };
    haptics: () => { available: string; lastPath: string; nativeFired: number; actuatorFired: number };
    diag: () => { visible: boolean; text: string };
    clearEnemies: () => void;
    dash: () => DashDebug;
    grantBoon: (id: string) => void;
    setDashAim: (dx: number, dz: number) => void;
    clearDashAim: () => void;
    setEnemyHp: (id: number, hp: number) => void;
    holdWave: (on: boolean) => void;
    setHp: (hp: number) => void;
    teleportPlayer: (x: number, z: number) => void;
    loadTestRoom: () => void;
    loadIslands: (seed?: number) => void;
    toTitle: () => void;
    resetIslands: () => void;
    giveXp: (n: number) => void;
    teleportIsland: (i: number) => void;
    killBoss: () => boolean;
    /** v0.2.8: finish the live boss; awakened true/false sets the combo first. */
    forceBossKill: (opts?: { awakened?: boolean }) => { found: boolean; awakened: boolean; tier: number; combo: number };
    /** v0.2.8: foliage growth level/scales/visible counts/blossoms (+ optional foliage height near x,z). */
    growth: (near?: { x?: number; z?: number; r: number; dense?: boolean }) => Record<string, unknown>;
    islandSpawns: (on: boolean) => void;
    islandInfo: (i: number) => Record<string, unknown>;
    getIslandState: () => Record<string, unknown>;
    /** v0.2.6: secret chests on islands 1..n (default 30). */
    listSecrets: (n?: number) => Record<string, unknown>[];
    /** v0.2.6: teleport to secret k (branch take-off, or next to a high cache). */
    teleportSecret: (k: number) => Record<string, unknown> | null;
    /** v0.2.6: decoration counts, draws, flocks/scatter, pickups, palettes, registry status. */
    decoStats: () => Record<string, unknown>;
    /** v0.2.6 art: kit / model files / registry status / boss model. */
    artInfo: () => Record<string, unknown>;
    setDecorQuality: (q: string) => void;
    setCombo: (n: number, hold?: boolean) => void;
    vibrance: () => Record<string, unknown> & { level: number; tier: number };
    heroProbe: () => unknown;
    bloomBurst: (n: number) => void;
    playerScreen: () => { x: number; y: number; w: number; h: number };
    islandPickups: () => Record<string, unknown>[];
    knockPlayer: (kx: number, kz: number) => { stops: number };
    knockStops: () => number;
    islandAudio: () => Record<string, unknown>;
    cueLog: (since?: number) => { key: string; loaded: boolean; t: number }[];
    clearCueLog: () => void;
    loadIslandAudio: () => Promise<void>;
    freeze: (on: boolean) => void;
    setCamDist: (d: number | null) => void;
    leaveTestRoom: () => void;
    room: () => TestRoomDebug;
    camera: () => {
      target: { x: number; y: number; z: number };
      pos: { x: number; y: number; z: number };
      fov: number;
    };
    render: () => { calls: number; triangles: number };
    /** v0.3.0 hooks (shockwave probe, loot, vibrance-from-XP, HUD layout, reachability...). */
    [hook: string]: (...args: any[]) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
}

declare global {
  interface Window {
    game?: GameHandle;
    pillowfort?: {
      storage?: {
        get<T = unknown>(key: string, defaultValue?: T): Promise<T | null>;
        set<T>(key: string, value: T): Promise<T>;
        delete(key: string): Promise<void>;
        clear(): Promise<void>;
        keys(): Promise<string[]>;
        onAutoSave(
          callback: (reason: string) => Record<string, unknown> | unknown | void,
          options?: { intervalMs?: number; key?: string }
        ): () => void;
      };
      gamepad?: {
        setControls(controls: {
          dpad?: true | 'arrows' | 'wasd';
          a?: true | string | { label: string; key: string };
          b?: true | string | { label: string; key: string };
          x?: true | string | { label: string; key: string };
          y?: true | string | { label: string; key: string };
        } | null): void;
      };
    };
  }
}

export interface TestRoomDebug {
  mode: 'arena' | 'testroom' | 'islands';
  x: number;
  y: number;
  z: number;
  vy: number;
  grounded: boolean;
  groundY: number | null;
  lastSafe: { x: number; y: number; z: number };
  pitFalls: number;
  hp: number;
  invuln: number;
  enemies: {
    id: number;
    x: number;
    z: number;
    baseY: number;
    confine: { minX: number; maxX: number; minZ: number; maxZ: number } | null;
  }[];
}
