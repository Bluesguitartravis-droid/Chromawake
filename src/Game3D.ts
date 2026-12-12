import * as THREE from 'three';
import { soundManager } from './audio';
import type { IslandSfxKey, SfxKey } from './audio';
import { ARENA_HALF_D, ARENA_HALF_W, DASH_CONFIG, getWaveSpawns, GUN_CONFIG, PALETTE, PLAYER_CONFIG, ROLL_CONFIG } from './constants';
import { Bolts, type Bolt, type BoltTarget } from './systems/Bolts';
import { CAROM_DMG, CAROM_RANGE, HEROES, type HeroId, POOL_CHANCE, POOL_MAX, POOL_R, POOL_SECS, POOL_SLOW, SAT_DMG, SAT_HITS, SAT_R, SAT_WINDOW } from './systems/Loot';
import { Enemy3D, RopeProjectile3D, SHOCK_CLEAR_HEIGHT } from './entities/Enemy3D';
import { Player3D } from './entities/Player3D';
import { DiagOverlay } from './diagnostics';
import { getHapticsInfo, Rumble } from './haptics';
import { GamepadInput } from './input/GamepadInput';
import { PadMenu } from './input/PadMenu';
import { TitleBackdrop } from './systems/TitleBackdrop';
import { ACHIEVEMENTS, buyShop, hasAch, indexCompletion, indexRows, INDEX_TABS, itemUnlocked, metaOf, rowHtml, SHOP, SHOP_TABS, shopCost, shopRows, syncLocks, traitVal, type ShopCat } from './systems/Meta';
import { ALT_CDS, CHAIN_DMG, CHAIN_RANGE, GRENADE_DMG, GRENADE_FLIGHT, GRENADE_R, GRENADE_RANGE, GRENADE_SLOW_SECS, HALO_SECS, PARRY_DMG, PARRY_INVULN, PARRY_R, PARRY_WINDOW, poolLocked, poolItems, TREMOR_DMG, TREMOR_R, VAMP_HP } from './systems/Loot';
import { resolveAim, stickToWorld } from './input/aim';
import { loadRecords, saveRecords, SaveRecord, setTouchControls } from './platform';
import { resolveArenaObstacles } from './systems/ArenaPhysics';
import { DomHud, type HudExtra, type PauseInfo } from './systems/DomHud';
import { HarborArena } from './systems/HarborArena';
import { ModelLibrary } from './systems/ModelLibrary';
import { TEST_ROOM_ENEMIES, TEST_ROOM_PIT_Y, TEST_ROOM_SPAWN, TestRoom } from './systems/TestRoom';
import { ARENA_WORLD, BlockWorld } from './systems/World';
import { BlockMeshSet } from './systems/BlockMesh';
import {
  BASE_XP,
  BOSS_EVERY,
  BOSS_XP,
  difficultyFor,
  ISLAND_DEPTH,
  IslandChain,
  ISLANDS_PIT_Y,
  IslandDef,
  routeReachable,
  islandReachability,
} from './systems/Islands';
import { DecorQuality, IslandDecor, loadDecorQuality, PALETTES, PickupState, saveDecorQuality } from './systems/IslandDecor';
import { assetRegistry } from './assets/registry';
import { GauntletView } from './systems/GauntletView';
import { gauntletReach } from './systems/Gauntlet';
import { IslandKit } from './systems/IslandKit';
import { BiomeView } from './systems/BiomeView';
import { BIOME_INFO, LAYOUT_NAMES } from './systems/Biomes';
import { COMBO_DRAIN_RATE, COMBO_HIT_KEEP, COMBO_HOLD, HOME_LEVEL, palette, Vibrance, VIB_COMBO_BONUS, VIB_TIER_NAMES, VIB_XP_THRESHOLDS } from './systems/Vibrance';
import { PaintBloom, PaintMotes } from './systems/PaintFx';
import { DECOR_DENSITY } from './systems/IslandDecor';
import {
  applyUpgrades,
  buyUpgrade,
  clearIslandSave,
  COMBO_HOLD_MULT,
  IslandSaveData,
  loadIslandSave,
  offerUpgrades,
  saveIslandSave,
  upgradeDef,
  upgradeInMode,
  upgradeMax,
  UpgradeId,
  UpgradeLevels,
  UPGRADES,
  zeroLevels,
  freshSave,
} from './systems/IslandSave';
import { IslandsHud } from './systems/IslandsHud';
import { ALT_ABILITIES, ALT_ABILITY_EQUIPPED, ATTACK_ARENA_CHANCE, ATTACK_DROP_LARGE, attackItems, heroItem, CROSS_MULT, CROSS_SECS, CURRENT_HERO, FAMILIAR_CD, FAMILIAR_DMG, GLAZE_FRAC, GLAZE_DELAY, GLAZE_REGEN, HOMING_CHAIN, HOMING_DMG, HOMING_RANGE, HOMING_TARGETS, HP_PER_HEART, IMPASTO_DMG, IMPASTO_R, STILL_DELAY, STILL_HPS, STILL_TICK, STORM_CHANCE, STORM_DMG, STORM_JUMP, STORM_RANGE, stormJumps, SWEEP_MULT, SWEEP_WINDOW, TURNCOAT_SECS, turncoatChance, UNDERPAINT_HP, VORTEX_EVERY, VORTEX_PULL, VORTEX_R, VORTEX_SECS, VORTEX_TICK, BUFFS, buffDef, combatStats, crateBuffChance, CombatStats, emptyLoot, FLURRY_MOVE, FLURRY_SECS, gessoSeconds, hyper, luckShift, type LootStore, masterstrokeEvery, STAIN_SECS, STAIN_STEP, STAIN_TICK, iconUrl, itemDef, ITEM_ICONS, itemOdds, ITEMS, MAX_PROC_DEPTH, MISSILE_DAMAGE, PROC_COEF, RARITY_COLORS, RARITY_NAMES, itemFromRarity, presetRarity, rollItem, rollRarity, type ChestKind, type Rarity } from './systems/Loot';
import {
  arenaBossAllowed,
  arenaThreat,
  BOSS_DROP_WEIGHTS,
  clampTier,
  ELITE_CHANCE,
  ELITE_DROP_CHANCE,
  ELITE_DROP_WEIGHTS,
  eliteRolls,
  guaranteedEliteWave,
  islandBossAllowed,
  islandEliteRolls,
  RANDOM_BOSS_CHANCE,
  rollWeighted,
  THREAT_OPTS,
  TIER_THREAT,
} from './systems/Threat';
import { Missiles } from './systems/Missiles';
import { arenaHasBuffer, bandStart, BOSS_ROTATION, BOSSES, bossHpScale, bossTempo, bossTypeFor, BUFFER, forkOptions, islandHasBuffer, ROUTES, routeMods, TINT, tintedCadence, tintedDmgMult, tintedHeroDmg, tintedHpMult, tintedHue, tintedXpMult, type BossType, type RouteKind } from './systems/Routes';
import { HeroMarks } from './systems/HeroMarks';
import { Patterns, patternPlanFor } from './systems/Patterns';
import { heroPower, RUN_TEMPO_PER, SHIELD_BOLT_CHARGE, SHIELD_RECHARGE, SWORD_SHIELD_RECHARGE } from './systems/Threat';
import { BossFx, bossBrain, bufferBrain, type BrainCtx } from './systems/BossBrains';
import { fitSunShadow, gfxTierFor, HEMI_INTENSITY, loadPainterly, PainterlyPost, savePainterly, setCaster, SHADOW_MAP_HIGH, type GfxTier, type ShadowRole } from './systems/Graphics';
import { clearUpdateCache, parseRelease, UpdateUi } from './systems/Updater';
import { EnemyKind, GameStateSnapshot, ScreenState } from './types';
import { ALTS, type AltDef, applySkin, CharSelectStage, HERO_ORDER, SHEETS, SKINS, type SkinDef } from './systems/CharSelect';
import { VERSION } from './version';

const INV_SQRT2 = Math.SQRT1_2;

/** v0.4.2 combo boss swarm bookkeeping for one milestone island. */
interface SwarmState { island: number; total: number; spawned: number; killed: number; combo: number; queue: BossType[]; maxHp: number; spawnNext: () => void }

/** v0.3.0 arena spawn queue entry: a kind plus an optional GILDED elite / wandering-boss modifier. */
interface SpawnEntry {
  kind: EnemyKind;
  mod?: 'elite' | 'boss' | 'buffer';
}

export class Game3D {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private timer = new THREE.Timer();

  private models: ModelLibrary;
  private arena: HarborArena;
  private player: Player3D;
  private hud: DomHud;

  private enemies: Enemy3D[] = [];
  private ropes: RopeProjectile3D[] = [];
  private pendingSpawns: SpawnEntry[] = [];
  private spawnTimer = 0;

  private screenState: ScreenState = 'title';
  private score = 0;
  private records: SaveRecord = { bestScore: 0, bestWave: 0, bestCombo: 0 };
  private wave = 1;
  private combo = 0;
  private maxCombo = 0;
  private comboTimer = 0;
  private comboDecayMult = 1;
  private comboDrainAcc = 0;
  private shockHits = 0;
  private shockDodges = 0;
  private shieldChargeCounter = 0;
  /** v0.3.11: sim time before which the colour shield cannot charge again. */
  private shieldReadyAt = 0;
  private splashBurstEnabled = false;

  private hitstopTimer = 0;
  private shakeTimer = 0;
  private shakeIntensity = 0;
  private paused = false;
  private hudWhere = '';
  private simTime = 0;
  private waveTransitionDelay = 0;
  private debugHoldWave = false;
  /** v0.3.1 cue throttles (sim seconds). */
  private lastEliteSpawnCue = -9;
  private lastMissileLaunchCue = -9;
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpBuf = new THREE.Vector2();
  // v0.3.0 threat: random bosses / elites
  private lastBossWave = -99;
  /** v0.4.2 combo boss swarm on the current milestone island (null when none / after the island resets). */
  private swarm: SwarmState | null = null;
  private lastSwarmFinal = true;
  public static readonly SWARM_CAP = 16;
  /** v0.4.2: bosses on a milestone island = 1 + one per full 100 combo past 100 (0-199 -> 1, 200 -> 2, 1,200 -> 12). */
  public static swarmCount(combo: number): number {
    return 1 + Math.floor(Math.max(0, Math.floor(combo) - 100) / 100);
  }
  private v042 = { swarms: [] as { island: number; combo: number; total: number; live: number }[], reinforcements: 0, swarmKills: 0, studioShown: 0, studioSkipped: 0, studioAuto: 0 };
  private lastRandomBossIsland = -99;
  private debugTier: number | null = null;
  private debugForce: { boss?: boolean; elite?: boolean } = {};
  private threatLog = { elites: 0, randomBosses: 0, eliteDrops: 0, bossDrops: [] as Rarity[], bossWaves: [] as number[], bossIslands: [] as number[] };
  /** v0.3.0 arena run loot (boss / elite drops): items + buffs that last for the run only. */
  private arenaLoot: LootStore = emptyLoot();
  /** v0.3.4 item runtime state (not saved): MADDER STAIN bleeds, DRYBRUSH FLURRY timer, GESSO COAT timer, MASTERSTROKE hit counter. */
  private stains = new Map<number, { t: number; tick: number; stacks: number }>();
  private flurryT = 0;
  // v0.3.6 runtime
  private allies: { e: Enemy3D; t: number }[] = [];
  private familiarMesh: THREE.Mesh | null = null;
  private laserMesh: THREE.Mesh | null = null;
  private boltMesh: THREE.Mesh | null = null;
  private vortexMesh: THREE.Mesh | null = null;
  private familiarPos = new THREE.Vector3();
  private familiarCd = 0;
  private laserT = 0;
  private boltT = 0;
  private stillT = 0;
  private stillTick = 0;
  private strikeCount = 0;
  private jumpsSeen = 0;
  private vortex: { x: number; y: number; z: number; t: number; tick: number } | null = null;
  private crossMarks = new Map<number, number>();
  private altCd = 0;
  /** v0.4.1 PRISM PARRY window (s left) and PIGMENT GRENADE in flight. */
  private parryT = 0;
  private grenade: { x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; floor: number } | null = null;
  private grenadeMesh: THREE.Mesh | null = null;
  private parryMesh: THREE.Mesh | null = null;
  /** v0.4.1 achievements: per-run counters + log; Index / Workshop tab state. */
  private achRun = { airActs: 0, hurt: 0, bossSeen: new Map<number, number>(), lastAir: 0, peakSpeed: 1 };
  private v041 = { parries: 0, parryBlocks: 0, parryBursts: 0, parryWhiffs: 0, grenades: 0, grenadeBlasts: 0, grenadeHits: 0, achToasts: [] as string[], buys: [] as string[], chainArcs: 0, vampHeals: 0, tremors: 0 };
  private ixTab = 0;
  private shopTab = 0;
  private forceAttackDrop = false;
  private godMode = false;
  private forceArenaAttack: boolean | null = null;
  private homing: { ids: number[]; idx: number; leg: boolean; hits: number } | null = null;
  private stormForce: boolean | null = null;
  private turncoatForce: boolean | null = null;
  private stormRnd: () => number = Math.random;
  private v036Log = { heals: {} as Record<string, number>, lasers: 0, lightning: 0, lightningHits: 0, dashes: 0, stormProcs: 0, impasto: 0, vortexes: 0, vortexHits: 0, crossHits: 0, marks: 0, sweepHits: 0, turned: 0, allyHits: 0, stillTicks: 0, doubleJumps: 0, altUses: 0, homingHits: 0, lastChain: 0 };
  private flurryStacks = 0;
  private gessoT = 0;
  private hitCounter = 0;
  /** v0.3.0 scripted-bot input (difficulty sim): replaces keyboard / pad when set. */
  private botInput: (() => { moveX: number; moveZ: number; jump: boolean; dash: boolean; strikeAt: { x: number; z: number } | null; aim: { x: number; z: number } | null }) | null = null;
  private botStrikeAt: { x: number; z: number } | null = null;
  /** 'arena' = the wave game; 'testroom' = platforming sandbox (no waves/boons, pits, dead-zone camera). */
  private mode: 'arena' | 'testroom' | 'islands' = 'arena';
  // ---- ISLANDS mode state ----
  private islands: IslandChain | null = null;
  private islandSave: IslandSaveData = loadIslandSave();
  private islandMesh: BlockMeshSet | null = null;
  private islandGroup = new THREE.Group();
  private shrine = new THREE.Group();
  private shrineCrystal: THREE.Object3D | null = null;
  private shrineCrystalY = 1.9;
  private islandKit: IslandKit | null = null;
  /** v0.4.3 biome overlays (1 merged draw) + hazard state. */
  private biomeView: BiomeView | null = null;
  private acidT = 0.3;
  private biomeToastIsland = -1;
  private v043 = { acidTicks: 0, acidDamage: 0, acidBlocked: 0, toasts: [] as string[], beltPushed: 0 };
  private islandPit: THREE.Mesh | null = null;
  private islandWin = { a: -1, b: -1, home: -1 };
  private curIsland = 0;
  private carriedXp = 0;
  private spawnedIslands = new Set<number>();
  private clearedIslands = new Set<number>();
  private onShrine = false;
  private recallHeld = 0;
  private quitCount = 0;
  private recallBlocked = false;
  private islandDeaths = 0;
  private recalls = 0;
  /** Rendered frames (test hook: input presses wait for frames instead of wall time). */
  private frameCount = 0;
  private debugIslandSpawns = true;
  private islandsHud!: IslandsHud;
  // ---- v0.2.6 island life ----
  private decor: IslandDecor | null = null;
  private decorQuality: DecorQuality = loadDecorQuality();
  /** v0.3.3 graphics tier (follows the DECOR setting: high -> high, low / off -> low) and the pause-menu painterly toggle. */
  private gfxTier: GfxTier = gfxTierFor(this.decorQuality);
  private painterlyPref = loadPainterly();
  private post: PainterlyPost | null = null;
  private readonly sunOffset = new THREE.Vector3(14, 24, 10);
  private readonly shadowFocus = new THREE.Vector3();
  private shadowFit = { hx: 0, hy: 0 };
  /** Crates broken / motes taken since the last return home (they respawn at home). Chests persist in the save. */
  private runPickups = new Set<string>();
  private beaconIsland = -2;
  private stepTimer = 0;
  private lastStep = 0;
  private xpLadder = 0;
  private xpLadderAt = -1e9;
  private nextBirdCall = 8;
  private nextCreatureCall = 28;
  private lastCallAt = -1e9;
  private lastCallKey = '';
  private pendingCues: { at: number; key: SfxKey | IslandSfxKey; vol: number; detune?: number }[] = [];
  /** v0.2.8: banners queued behind another (MASTERPIECE first, NEW HOME after it). */
  private pendingBanners: { at: number; title: string; label: string; ms: number; cue?: () => void }[] = [];
  /** v0.2.8: what the last boss kill awarded (debug / tests). */
  /** v0.3.7 routes / bosses / VARNISHER / TINTED runtime. */
  private bossFx: BossFx | null = null;
  private v037 = { log: [] as string[], forkOpen: false, forkFor: -1, forkAt: -1, forkOpts: [] as RouteKind[], forkSel: 0, elevatorReady: false, elevatorPress: false, rides: 0, routeChests: new Set<string>(), shieldPairs: 0 };
  private forkEl: HTMLDivElement | null = null;
  private tintChip: HTMLDivElement | null = null;
  private elevator: { group: THREE.Group; beam: THREE.Mesh; padMat: THREE.MeshBasicMaterial; island: number; x: number; z: number; y: number } | null = null;
  private wayShrine: THREE.Mesh | null = null;
  private lastBossKill: { awakened: boolean; xp: number; bankedAdded: number; carriedAdded: number; island: number } | null = null;
  private chestsOpened = 0;
  // ---- v0.3.0 loot / crit / procs ----
  private missiles = new Missiles();
  // ---- v0.3.9 SPLATTER JACK ----
  private bolts = new Bolts();
  private gunCd = 0;
  private gunOverflow = 1;
  private gunSide = 0;
  private rapidT = 0;
  private shroudT = 0;
  private shroudPhantoms = new Map<number, { x: number; z: number; a: number }>();
  private puddles: { x: number; z: number; y: number; t: number; r?: number }[] = [];
  private satHits = new Map<number, { n: number; t: number }>();
  private debugGunAim: { x: number; z: number } | null = null;
  private debugFire = false;
  private mouseNdc: { x: number; y: number } | null = null;
  private mouseHeld = false;
  /** v0.3.10: SPLATTER JACK's use press (X / RT / J / Z / left mouse) - edge detected; a press spent on a chest / crate does not fire until released. */
  private jackUseWasDown = false;
  private jackUseLatch = false;
  private lastAimDir = { x: 0, z: 1 };
  private v039Log = { shots: 0, hits: 0, autoAimed: 0, caroms: 0, puddles: 0, saturations: 0, shrouds: 0, shroudResets: 0, shroudBlocked: 0, rapid: 0, rolls: 0, lastAim: { x: 0, z: 1 }, lastAuto: false };
  private updateUi = new UpdateUi();
  private stats: CombatStats = { damageMult: 1, atkSpeed: 1, critChance: 0, critMult: 1.75, xpMult: 1, magnet: 0, luck: 0, moveSpeed: 1, jump: 1 };
  private critMode: 'random' | 'always' | 'never' = 'random';
  private forceMissileNext = false;
  private lastHitInfo = new Map<number, { coef: number; depth: number }>();
  private trailPts: { x: number; z: number; y: number; t: number }[] = [];
  private trailDrop = 0;
  private trailTick = 0;
  private buffSaveTimer = 0;
  private lootNeedMsgAt = -1e9;
  private procLog = { crits: 0, missiles: 0, missileHits: 0, splashes: 0, wakes: 0, heals: 0, revives: 0, trailHits: 0, procDepthMax: 0, chests: 0, items: 0, buffs: 0, stains: 0, stainTicks: 0, flurries: 0, gesso: 0, masterstrokes: 0 };
  private lootPrompt: PickupState | null = null;
  private lastLoot: { id: string; name: string; rarity: string; chest: string; cost: number } | null = null;
  private testRoom: TestRoom | null = null;
  // ---- v0.2.7 vibrance: combo -> world colour ----
  private vib = new Vibrance();
  private bloom = new PaintBloom();
  private gtView: GauntletView | null = null;
  private gtFalls = 0;
  private fadeT = 0;
  private fadeEl: HTMLDivElement | null = null;
  private motes = new PaintMotes();
  /** Debug: keep the combo timer pinned so screenshots / checks can hold a tier. */
  private comboHold = false;
  private lastKillDash = false;
  private motesCenter = new THREE.Vector3();
  private pitFalls = 0;
  /** Debug: stop simulation in the rAF loop (rendering continues) so tests can screenshot exact sim states. */
  private debugFreeze = false;
  private camDistOverride: number | null = null;
  private roomRespawnTimer = 0;

  // Camera smoothing state
  private camTarget = new THREE.Vector3(0, 0.85, 0);
  private camBaseDist = 23.5;

  // Input state
  private diag = new DiagOverlay();
  private dashPrevHeld = false;
  private dashChargeRumbleAt = 0;
  private dashChargeFullCued = false;
  private debugDashAim: { x: number; z: number } | null = null;
  private lastTitleBackAt = -1e9;
  private backToast: HTMLDivElement | null = null;
  private pad = new GamepadInput();
  private padMenu = new PadMenu();
  private keysDown = new Set<string>();
  private keysJustPressed = new Set<string>();
  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private rayHitPoint = new THREE.Vector3();

  private viewW = window.innerWidth;
  private viewH = window.innerHeight;
  private rafId = 0;

  constructor(canvas: HTMLCanvasElement, models: ModelLibrary) {
    this.canvas = canvas;
    this.models = models;
    this.updateUi.onNewerShown = () => soundManager.playCue('update_available');

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // Several passes per frame (shadow, scene, painterly): count them all, reset once per frame in renderFrame.
    this.renderer.info.autoReset = false;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.5, 160);

    this.arena = new HarborArena(this.scene, this.models);
    this.player = new Player3D(this.scene, this.models);
    this.scene.add(this.bloom.mesh, this.motes.points, this.missiles.group, this.bolts.mesh);
    // v0.3.0 updater: one (6 h cached) check at launch on the title screen. Automated browsers (headless tests) skip it.
    if (!navigator.webdriver) {
      window.setTimeout(() => {
        if (this.screenState === 'title') void this.updateUi.check(false, false);
      }, 1500);
    }
    document.getElementById('btn-testroom')?.addEventListener('click', () => {
      if (this.screenState === 'title') this.loadTestRoom();
    });
    document.getElementById('btn-leave-room')?.addEventListener('click', () => this.leaveMode());
    // v0.3.11: START NEW RUN / RESET ALL SAVE DATA, each behind a press-again confirm (3 s window) so a stray A press cannot wipe anything.
    document.getElementById('btn-new-run')?.addEventListener('click', () => this.confirmThen('btn-new-run', 'CONFIRM: WIPE THIS RUN?', () => this.startNewRun('pause')));
    document.getElementById('btn-wipe-save')?.addEventListener('click', () => this.confirmThen('btn-wipe-save', 'CONFIRM: ERASE EVERYTHING?', () => this.wipeAllSaveData()));
    document.getElementById('btn-decor')?.addEventListener('click', () => this.cycleDecorQuality());
    document.getElementById('btn-painterly')?.addEventListener('click', () => this.togglePainterly());
    setCaster(this.player.model, 'hero');
    this.applyGfx();
    this.padMenu.onMove = (dir) => {
      if (this.mode === 'islands') soundManager.play('menu_move', 0.6, dir * 60 + (Math.random() - 0.5) * 40);
    };
    this.padMenu.onConfirm = () => {
      if (this.mode === 'islands') soundManager.play('menu_confirm', 0.7);
    };
    this.player.onDashStart = () => this.onDashStartV036();
    this.player.onDashEnd = (frac, alt) => this.onDashEndV036(frac, alt);
    this.player.onLand = (drop, dashDrop) => {
      if (this.mode !== 'islands') return;
      if (drop >= 2.5 || dashDrop) soundManager.play('land_hard', 0.85, (Math.random() - 0.5) * 100 - (drop > 5 ? 200 : 0));
      else if (drop > 0.3) soundManager.play('land_soft', 0.8, (Math.random() - 0.5) * 160);
    };
    this.islandsHud = new IslandsHud(
      (id) => this.buyIslandUpgrade(id),
      () => this.closeShrineMenu()
    );

    this.hud = new DomHud({
      onStart: () => this.openHeroPick('arena'),
      onRestart: () => this.restartRun(),
      onToggleMute: () => {
        soundManager.unlock();
        soundManager.toggleMute();
      },
      onTogglePause: () => {
        if (this.screenState === 'playing') {
          this.paused = !this.paused;
          // RESUME is also bound to B (= dash): treat the dash button as already held so resuming never starts a dash.
          if (!this.paused) this.dashPrevHeld = true;
          soundManager.play('ui_click', 0.7);
        }
      },
      onPickBoon: (id) => this.selectBoon(id),
    });

    this.setHero(Game3D.loadHero(), false);
    this.initFrontEnd();
    this.handleResize();
    this.bindInputs();
    this.registerWindowGameHandle();
    setTouchControls(false);

    void loadRecords().then((rec) => {
      this.records = rec;
    });

    this.updateCamera(1);
    this.hud.sync(this.getSnapshot(), this.shieldNeed());
  }

  public startLoop(): void {
    const tick = (now: number) => {
      this.rafId = window.requestAnimationFrame(tick);
      this.frameCount++;
      this.timer.update(now);
      this.pad.poll();
      document.body.classList.toggle('has-pad', this.pad.connected);
      if (this.pad.consume('select')) this.diag.toggle();
      this.padMenu.update(this.pad, now);
      this.diag.frame(now);
      this.diag.update(now, () => ({
        enemies: this.enemies.length + this.pendingSpawns.length,
        dash: (() => {
          const d = this.player.getDashDebug();
          return d.charging ? `charge ${Math.round(d.charge * 100)}%` : d.cooldown > 0 ? `cd ${d.cooldown.toFixed(2)}s` : 'ready';
        })(),
        padConnected: this.pad.connected,
        audio: soundManager.getDebugInfo(),
      }));
      const dt = Math.min(0.05, Math.max(0.001, this.timer.getDelta()));
      if (!this.debugFreeze) this.stepSimulation(dt);
      this.renderFrame(dt);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  public dispose(): void {
    window.cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
  }

  private onResize = (): void => {
    this.handleResize();
  };

  private handleResize(): void {
    const parent = this.canvas.parentElement;
    this.viewW = Math.max(320, parent ? parent.clientWidth : window.innerWidth);
    this.viewH = Math.max(240, parent ? parent.clientHeight : window.innerHeight);
    const aspect = this.viewW / this.viewH;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.viewW, this.viewH, false);

    // Pull isometric camera back slightly on narrow portrait phones so arena lanes stay readable
    this.camBaseDist = aspect < 1.0 ? 27.5 / Math.max(0.62, aspect) * 0.85 : aspect < 1.35 ? 25.5 : 23.0;
    this.camBaseDist = THREE.MathUtils.clamp(this.camBaseDist, 22.5, 36.0);
  }

  private bindInputs(): void {
    window.addEventListener('resize', this.onResize);
    this.canvas.addEventListener('webglcontextlost', (ev) => {
      ev.preventDefault();
    });

    // Events from the Android wrapper (MainActivity): hardware Back, and Select arriving as KEYCODE_BACK.
    window.addEventListener('chromawake-back', () => this.handleBack());
    window.addEventListener('chromawake-select', () => this.diag.toggle());

    window.addEventListener('keydown', (ev) => {
      const code = ev.code;
      if (code === 'F3') {
        ev.preventDefault();
        if (!ev.repeat) this.diag.toggle();
        return;
      }
      if (!this.keysDown.has(code)) {
        this.keysJustPressed.add(code);
      }
      this.keysDown.add(code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
        ev.preventDefault();
      }
    });

    window.addEventListener('keyup', (ev) => {
      this.keysDown.delete(ev.code);
    });

    window.addEventListener('blur', () => {
      this.keysDown.clear();
      this.keysJustPressed.clear();
    });

    // v0.3.9: SPLATTER JACK aims at the mouse cursor and fires while the left button is held.
    this.canvas.addEventListener('pointermove', (ev) => {
      if (ev.pointerType !== 'mouse') return;
      const rect = this.canvas.getBoundingClientRect();
      this.mouseNdc = { x: ((ev.clientX - rect.left) / rect.width) * 2 - 1, y: -(((ev.clientY - rect.top) / rect.height) * 2 - 1) };
    });
    window.addEventListener('pointerup', () => {
      this.mouseHeld = false;
    });
    this.canvas.addEventListener('pointerdown', (ev) => {
      soundManager.unlock();
      if (this.screenState !== 'playing' || this.paused) return;
      if (ev.button !== 0) return;
      if (this.player.hero === 'gunslinger') {
        if (ev.pointerType === 'mouse') {
          const rect = this.canvas.getBoundingClientRect();
          this.mouseNdc = { x: ((ev.clientX - rect.left) / rect.width) * 2 - 1, y: -(((ev.clientY - rect.top) / rect.height) * 2 - 1) };
          this.mouseHeld = true;
        }
        return;
      }

      const rect = this.canvas.getBoundingClientRect();
      const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -(((ev.clientY - rect.top) / rect.height) * 2 - 1);
      this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
      if (this.raycaster.ray.intersectPlane(this.groundPlane, this.rayHitPoint)) {
        this.player.tryStrike(this.rayHitPoint.x, this.rayHitPoint.z);
      } else {
        this.player.tryStrike();
      }
    });
  }

  public startGame(): void {
    if (this.screenState !== 'title') return;
    soundManager.unlock();
    soundManager.play('ui_click', 0.85);
    this.screenState = 'playing';
    this.resetRunStats();
    this.score = 0;
    this.wave = 1;
    this.lastBossWave = -99;
    this.arenaLoot = emptyLoot();
    this.resetItemRuntime();
    this.combo = 0;
    this.maxCombo = 0;
    this.comboTimer = 0;
    this.vib.reset();
    this.bloom.clear();
    this.comboHold = false;
    this.shieldChargeCounter = 0;
    this.comboDecayMult = 1;
    this.splashBurstEnabled = false;
    this.player.reset(0, 0);
    this.arena.clearPaint();
    this.hud.clearWorldFx();
    setTouchControls(true);
    this.beginWave(1);
  }

  // ---------------------------------------------------------------- test room
  public loadTestRoom(): void {
    if (this.mode === 'islands') this.unloadIslands();
    soundManager.unlock();
    soundManager.play('ui_click', 0.85);
    if (!this.testRoom) this.testRoom = new TestRoom(this.scene, this.models);
    this.clearEntities();
    this.arena.clearPaint();
    this.hud.clearWorldFx();
    this.hud.hideBoons();
    this.mode = 'testroom';
    this.arena.group.visible = false;
    this.arena.lightFollow = 1;
    this.testRoom.group.visible = true;
    this.player.reset(TEST_ROOM_SPAWN.x, TEST_ROOM_SPAWN.z);
    this.player.world = this.testRoom.world;
    this.player.lastSafe = { x: TEST_ROOM_SPAWN.x, y: 0, z: TEST_ROOM_SPAWN.z };
    this.player.facingAngle = Math.PI * 0.5;
    this.score = 0;
    this.wave = 1;
    this.lastBossWave = -99;
    this.arenaLoot = emptyLoot();
    this.resetItemRuntime();
    this.combo = 0;
    this.maxCombo = 0;
    this.comboTimer = 0;
    this.vib.reset();
    this.bloom.clear();
    this.comboHold = false;
    this.comboDecayMult = 1;
    this.shieldChargeCounter = 0;
    this.splashBurstEnabled = false;
    this.pitFalls = 0;
    this.roomRespawnTimer = 0;
    this.paused = false;
    this.screenState = 'playing';
    this.camTarget.set(this.player.x, 0.8, this.player.z);
    setTouchControls(true);
    this.spawnRoomEnemies();
  }

  public leaveTestRoom(): void {
    this.leaveMode();
  }

  /**
   * Pause-menu "QUIT TO TITLE" from ANY mode (arena, islands, test room). v0.3.0 fix: this used to return early in the
   * arena and the button was hidden there, so a paused arena run had no way out but RESUME.
   */
  public leaveMode(): void {
    this.flushMeta();
    soundManager.play('ui_click', 0.85);
    if (this.recallHeld > 0) this.cancelRecallAudio(false);
    if (this.mode === 'testroom') this.unloadTestRoom();
    else if (this.mode === 'islands') this.unloadIslands();
    // Arena (and whatever the unloads restored): no enemies, spawns, delayed cues, missiles, paint or banners left behind.
    this.clearEntities();
    this.pendingCues = [];
    this.recallHeld = 0;
    soundManager.stopRecallChannel();
    soundManager.setIslandAmbience(null);
    this.bloom.clear();
    this.arena.clearPaint();
    this.hud.clearWorldFx();
    this.hud.hideBoons();
    this.updateUi.hide();
    this.combo = 0;
    this.comboTimer = 0;
    this.comboHold = false;
    this.vib.reset();
    this.hitstopTimer = 0;
    this.player.cancelDashCharge();
    this.player.reset(0, 0);
    this.dashPrevHeld = true; // A / B may still be down: never let the title frame start a dash charge
    this.paused = false;
    this.screenState = 'title';
    this.quitCount++;
    setTouchControls(false);
    this.frontEl('death-overlay')?.classList.remove('show');
    this.setTitleView('menu');
  }

  private unloadTestRoom(): void {
    this.clearEntities();
    this.mode = 'arena';
    if (this.testRoom) this.testRoom.group.visible = false;
    this.arena.group.visible = true;
    this.arena.lightFollow = 0.5;
    this.player.world = ARENA_WORLD;
    this.player.reset(0, 0);
  }

  private spawnRoomEnemies(): void {
    const room = this.testRoom;
    if (!room) return;
    for (const def of TEST_ROOM_ENEMIES) {
      const b = room.blockByName(def.block);
      this.debugSpawn(def.kind, def.x, def.z);
      const e = this.enemies[this.enemies.length - 1];
      e.baseY = b.top;
      e.confine = { minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ };
    }
  }

  private startFade(): void {
    if (!this.fadeEl) {
      const el = document.createElement('div');
      el.id = 'gt-fade';
      el.style.cssText = 'position:fixed;inset:0;background:#1c1a17;opacity:0;pointer-events:none;z-index:40';
      document.body.appendChild(el);
      this.fadeEl = el;
    }
    this.fadeT = 0.5;
    this.fadeEl.style.opacity = '0.9';
  }

  private tickFade(dt: number): void {
    if (this.fadeT <= 0 || !this.fadeEl) return;
    this.fadeT = Math.max(0, this.fadeT - dt);
    this.fadeEl.style.opacity = (0.9 * (this.fadeT / 0.5)).toFixed(3);
  }

  /** Pit fall: small damage, respawn at last safe ground (nudged inward), brief i-frames. */
  private handlePitFall(): void {
    const world = this.player.world;
    if (!(world instanceof BlockWorld)) return;
    this.pitFalls += 1;
    this.interruptRecall();
    if (this.mode === 'islands') soundManager.play('pit_fall', 0.8);
    const p = this.player;
    p.cancelDashCharge();
    const gt = this.mode === 'islands' ? this.gtView?.respawnSpot() ?? null : null;
    if (this.deathSplashOn && this.mode === 'islands' && !gt && p.hp <= HP_PER_HEART && !this.godMode) {
      // v0.4.0: a void fall that would take the last 10 HP is fatal (gauntlet falls still respawn at the checkpoint).
      p.hp = 0;
      this.lastHitBy = 'void';
      this.islandDeath();
      return;
    }
    p.hp = Math.max(1, p.hp - HP_PER_HEART); // v0.3.6: a fall costs 10 HP (one old heart); v0.4.0: only the last 10 HP over the void kills
    if (gt) {
      // v0.3.5 gauntlet fall: back to the start (or last checkpoint), -1 HP (never below 1), fade + splash, combo kept.
      this.gtFalls += 1;
      this.bloom.spawn(p.x, Math.max(p.y, this.gtView!.activeFloor() - 1), p.z, 1.6, 0x6cc3c0, 0.6);
      p.respawnAt(gt.x, gt.y, gt.z);
      p.invulnTimer = Math.max(p.invulnTimer, 1.0);
      this.camTarget.set(gt.x, gt.y + 0.8, gt.z);
      this.startFade();
      this.bloom.spawn(gt.x, gt.y + 0.05, gt.z, 1.2, 0xf4c95d, 0);
      Rumble.hurt();
      this.hud.spawnFloatingText(gt.x, gt.y + 2.4, gt.z, 'FELL  -1', '#E63946');
      return;
    }
    let { x, y, z } = p.lastSafe;
    let blk = world.blockAt(x, z, y + 0.01);
    if (!blk) {
      // lastSafe is not on solid ground (e.g. a debug teleport over a pit): fall back to the spawn point.
      const sp = this.mode === 'islands' ? this.homeSpawn() : { x: TEST_ROOM_SPAWN.x, y: 0, z: TEST_ROOM_SPAWN.z };
      if (this.mode === 'islands') this.updateIslandWindow(sp.x);
      x = sp.x;
      z = sp.z;
      y = sp.y;
      blk = (this.player.world as BlockWorld).blockAt(x, z, y + 0.01);
    }
    if (blk) {
      const m = 0.9;
      x = Math.min(blk.maxX - m, Math.max(blk.minX + m, x));
      z = Math.min(blk.maxZ - m, Math.max(blk.minZ + m, z));
      y = blk.top;
    }
    p.respawnAt(x, y, z);
    p.invulnTimer = Math.max(p.invulnTimer, 1.0);
    this.combo = 0;
    this.comboTimer = 0;
    Rumble.hurt();
    this.triggerShake(0.2, 0.4);
    this.hud.spawnFloatingText(x, y + 2.4, z, 'PIT  -1', '#E63946');
  }

  private updateTestRoomCamera(dt: number): void {
    // Dead-zone follow: the camera target only moves once the player leaves a box around it, then eases.
    const DEAD_X = 3.0;
    const DEAD_Z = 2.2;
    const p = this.player;
    let gx = this.camTarget.x;
    let gz = this.camTarget.z;
    // dead zone in screen-aligned axes (iso yaw 45 deg): u = screen-right, v = screen-depth
    const dx = p.x - gx;
    const dz = p.z - gz;
    const u = (dx - dz) * Math.SQRT1_2;
    const v = (dx + dz) * Math.SQRT1_2;
    let cu = 0;
    let cv = 0;
    if (u > DEAD_X) cu = u - DEAD_X;
    else if (u < -DEAD_X) cu = u + DEAD_X;
    if (v > DEAD_Z) cv = v - DEAD_Z;
    else if (v < -DEAD_Z) cv = v + DEAD_Z;
    gx += (cu + cv) * Math.SQRT1_2;
    gz += (cv - cu) * Math.SQRT1_2;
    const lerpAmt = Math.min(1, dt * 6);
    this.camTarget.x = THREE.MathUtils.lerp(this.camTarget.x, gx, lerpAmt);
    this.camTarget.z = THREE.MathUtils.lerp(this.camTarget.z, gz, lerpAmt);
    const ground = p.world.groundAt(p.x, p.z, p.y, 0.05);
    const gy = (ground !== null && ground > -1 ? ground : p.lastSafe.y) + 0.8;
    this.camTarget.y = THREE.MathUtils.lerp(this.camTarget.y, gy, Math.min(1, dt * 3));
  }

  // ---------------------------------------------------------------- ISLANDS mode
  public loadIslands(seed?: number): void {
    // v0.3.8: a fresh load (reset, new run, re-entry) never keeps a route card or elevator ride from before; a stuck card froze play.
    this.v037.forkOpen = false;
    this.v037.forkAt = -1;
    if (this.forkEl) this.forkEl.style.display = 'none';
    if (this.ride) {
      this.ride = null;
      if (this.elevator) this.elevator.group.position.y = this.elevator.y;
      this.fadeTo(0);
      this.player.invulnTimer = Math.min(this.player.invulnTimer, 1.0);
    }
    if (this.mode === 'testroom') this.unloadTestRoom();
    soundManager.unlock();
    soundManager.play('ui_click', 0.85);
    this.islandSave = loadIslandSave();
    if (this.islandSave.hero !== this.player.hero) {
      this.islandSave.hero = this.player.hero; // v0.3.9: the save records who is playing it
      saveIslandSave(this.islandSave);
    }
    if (seed !== undefined && seed !== this.islandSave.seed) {
      this.islandSave.seed = seed;
      saveIslandSave(this.islandSave);
    }
    this.islands = new IslandChain(this.islandSave.seed);
    this.resetRunStats();
    if (!this.islandMesh) this.buildIslandVisuals();
    void soundManager.loadIslandPack();
    this.player.jumpSfx = 'jump_island';
    this.runPickups.clear();
    this.beaconIsland = -2;
    this.pendingCues = [];
    this.pendingBanners = [];
    this.clearEntities();
    this.arena.clearPaint();
    this.hud.clearWorldFx();
    this.hud.hideBoons();
    this.mode = 'islands';
    this.arena.group.visible = false;
    this.arena.lightFollow = 1;
    this.islandGroup.visible = true;
    this.islandWin = { a: -1, b: -1, home: -1 };
    this.carriedXp = 0;
    this.recallHeld = 0;
    this.recallBlocked = false;
    this.onShrine = false;
    this.pitFalls = 0;
    this.gtFalls = 0;
    if (this.gtView) {
      this.gtView.active = null;
      this.gtView.checkpoint = null;
    }
    this.score = 0;
    this.wave = 1;
    this.lastBossWave = -99;
    this.arenaLoot = emptyLoot();
    this.resetItemRuntime();
    this.combo = 0;
    this.maxCombo = 0;
    this.comboTimer = 0;
    this.vib.reset(this.islandSave.paintedHomes.includes(this.islandSave.homeIndex) ? 1 : HOME_LEVEL);
    this.bloom.clear();
    this.comboHold = false;
    this.comboDecayMult = 1;
    this.shieldChargeCounter = 0;
    this.splashBurstEnabled = false;
    this.paused = false;
    this.screenState = 'playing';
    this.pad.consume('lb');
    this.player.reset(0, 0);
    this.applyUpgradeState(true);
    this.respawnAtHome();
    this.syncDecorButton(true);
    this.islandsHud.setActive(true);
    setTouchControls(true);
    this.hud.showBanner('ISLANDS', `HOME • TIER ${this.islandSave.homeTier}`);
  }

  private unloadIslands(): void {
    if (this.islandSave && this.screenState !== 'dead') saveIslandSave(this.islandSave); // v0.4.0: the menu's CONTINUE RUN reads the stored save
    this.clearEntities();
    soundManager.stopRecallChannel();
    soundManager.setIslandAmbience(null);
    this.player.jumpSfx = 'jump';
    this.syncDecorButton(false);
    this.islandsHud.setActive(false);
    this.mode = 'arena';
    this.islandGroup.visible = false;
    this.arena.group.visible = true;
    this.arena.lightFollow = 0.5;
    this.player.world = ARENA_WORLD;
    this.player.reset(0, 0);
  }

  private buildIslandVisuals(): void {
    this.islandMesh = new BlockMeshSet(this.models, 'isl');
    // Tim's kit replaces the plain block tops/sides (collision stays on the blocks) when all 13 pieces loaded.
    if (IslandKit.ready(assetRegistry.kit)) {
      this.islandKit = new IslandKit(assetRegistry.kit, this.models.textures.toonGradient);
      this.islandMesh.group.visible = false;
      this.islandGroup.add(this.islandKit.group);
    }
    if (this.models.has('home_shrine')) {
      // home_shrine.glb: flush dais (r <= 1.78, 4 cm) + waystones + crystal on Pivot_Crystal; the trigger is unchanged.
      const sh = this.models.instantiate('home_shrine', false);
      sh.traverse((o) => {
        o.castShadow = false; // v0.3.3: island kit / props only receive
      });
      this.shrine.add(sh);
      this.shrineCrystal = sh.getObjectByName('Pivot_Crystal') ?? null;
      this.shrineCrystalY = this.shrineCrystal?.position.y ?? 1.9;
      this.shrine.name = 'isl_shrine';
    } else {
      this.buildPlaceholderShrine();
    }
    this.islandPit = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), new THREE.MeshBasicMaterial({ color: 0x2a2824 }));
    this.islandPit.rotation.x = -Math.PI / 2;
    this.islandPit.position.y = ISLANDS_PIT_Y - 4;
    this.islandPit.name = 'isl_void';
    this.decor = new IslandDecor(this.models.textures.toonGradient, assetRegistry);
    this.decor.quality = this.decorQuality;
    this.decor.onScatter = () => soundManager.playCue('bird_flap', 1, (Math.random() - 0.5) * 300);
    this.gtView = new GauntletView(this.models.textures.toonGradient);
    this.biomeView = new BiomeView();
    this.islandGroup.add(this.biomeView.mesh);
    this.islandGroup.add(this.islandMesh.group, this.shrine, this.islandPit, this.decor.group, this.gtView.group);
    this.islandGroup.visible = false;
    this.scene.add(this.islandGroup);
  }

  private buildPlaceholderShrine(): void {
    // Shrine / XP bank: stone dais + floating crystal + glow ring (3 draws, shown on the current home only).
    const dais = new THREE.Mesh(
      new THREE.CylinderGeometry(1.5, 1.7, 0.36, 18),
      new THREE.MeshStandardMaterial({ color: 0xd8d2c6, map: this.models.textures.pillarStone, roughness: 0.9 })
    );
    dais.position.y = 0.18;
    dais.castShadow = false;
    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.62, 0),
      new THREE.MeshStandardMaterial({ color: 0x8fd6c8, emissive: 0x2f8f80, emissiveIntensity: 0.9, roughness: 0.3, flatShading: true })
    );
    crystal.position.y = 1.9;
    crystal.scale.set(0.8, 1.35, 0.8);
    this.shrineCrystal = crystal;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.75, 2.05, 32),
      new THREE.MeshBasicMaterial({ color: 0x8fd6c8, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    this.shrine.add(dais, crystal, ring);
    this.shrine.name = 'isl_shrine';
  }

  private homeSpawn(): { x: number; y: number; z: number } {
    const home = this.islands!.get(this.islandSave.homeIndex);
    return { x: home.center.x - 4, y: home.top, z: home.center.z };
  }

  /** v0.4.3: biome islands take their material tint (ice blue, acid-stained stone, belt steel), others their palette. */
  private islandTint(isl: IslandDef): number {
    return isl.biome === 'STONE' ? PALETTES[isl.decor.palette].tint : BIOME_INFO[isl.biome].tint;
  }

  /** v0.4.3 hazards that act before the hero moves: ICE grip and the TREADMILL belt push. */
  private biomePreStep(dt: number): void {
    const p = this.player;
    p.groundFriction = 1;
    if (this.mode !== 'islands' || !this.islands) return;
    this.biomeView?.update(this.simTime);
    const isl = this.islands.get(this.curIsland);
    const onTop = p.grounded && Math.abs(p.y - isl.top) < 0.05;
    if (isl.biome === 'ICE' && p.grounded) p.groundFriction = 0.12;
    const bt = isl.hazard.belt;
    if (bt && onTop && !p.isDashing && p.x >= bt.rect.minX && p.x <= bt.rect.maxX && p.z >= bt.rect.minZ - 0.3 && p.z <= bt.rect.maxZ + 0.3) {
      p.z += bt.dirZ * bt.speed * dt;
      this.v043.beltPushed += bt.speed * dt;
    }
  }

  /** v0.4.3 ACID: standing on the acid floor (not a raised stone, not mid-air) chips 5 HP every 0.65 s (first tick 0.35 s in). */
  private biomePostStep(dt: number): void {
    if (this.mode !== 'islands' || !this.islands) return;
    const p = this.player;
    const isl = this.islands.get(this.curIsland);
    const inAcid = isl.hazard.acid.length > 0 && p.grounded && Math.abs(p.y - isl.top) < 0.05 && isl.hazard.acid.some((a) => p.x >= a.minX && p.x <= a.maxX && p.z >= a.minZ && p.z <= a.maxZ);
    if (!inAcid) {
      this.acidT = 0.3;
      return;
    }
    this.acidT += dt;
    if (this.acidT < 0.65) return;
    this.acidT -= 0.65;
    if (this.godMode) return;
    const hp0 = p.hp;
    const out = p.hazardHit(5);
    this.v043.acidTicks++;
    if (out === 'shield_blocked') {
      this.v043.acidBlocked++;
      this.shieldReadyAt = Math.max(this.shieldReadyAt, this.simTime + this.shieldRecharge());
      this.hud.spawnFloatingText(p.x, p.y + 2.4, p.z, 'SHIELD HISS', '#B8F02A');
      return;
    }
    if (out !== 'damaged') return;
    this.v043.acidDamage += hp0 - p.hp;
    this.hud.spawnFloatingText(p.x, p.y + 2.2, p.z, 'SIZZLE -5', '#B8F02A');
    this.bloom.spawn(p.x, p.y + 0.05, p.z, 0.8, 0x9be22a, 0);
    soundManager.play('pit_fall', 0.25, 600);
    if (p.hp <= 0) {
      this.lastHitBy = 'the Acid Floor';
      this.achRun.hurt++;
      this.islandDeath();
    }
  }

  /** Stream islands: only [cur-2, cur+4] exist as merged geometry + collision. Rebuilds when that window changes. */
  private updateIslandWindow(px = this.player.x, force = false): void {
    const chain = this.islands;
    if (!chain || !this.islandMesh) return;
    const c = chain.indexAtX(px);
    this.curIsland = c;
    const a = Math.max(0, c - 2);
    const b = c + 4;
    const home = this.islandSave.homeIndex;
    if (!force && a === this.islandWin.a && b === this.islandWin.b && home === this.islandWin.home) return;
    this.islandWin = { a, b, home };
    const blocks = chain.blocksInRange(a, b);
    const tinted: typeof blocks = [];
    const wins: IslandDef[] = [];
    for (let i = a; i <= b; i++) {
      const isl = chain.get(i);
      wins.push(isl);
      const tint = this.islandTint(isl);
      for (const blk of isl.blocks) if (!/_gt\d/.test(blk.name)) tinted.push({ ...blk, tint });
    }
    if (this.islandKit) this.islandKit.setWindow(wins, this.islandSave.seed, (isl) => this.islandTint(isl));
    else this.islandMesh.setBlocks(tinted, (blk) => blk.top - ISLAND_DEPTH);
    this.biomeView?.setWindow(wins);
    // v0.3.0: chests pre-roll their rarity as they enter the window (Tim's models show it; opening draws from that pool).
    for (const isl of wins) for (const pk of isl.pickups) if (pk.kind === 'loot' && !pk.rarity) pk.rarity = presetRarity(pk.loot ?? 'small', this.islandSave.upgrades.luck + this.islandSave.tinted * TINT.luckPer, this.islandSave.seed, pk.id);
    this.decor?.setWindow(wins, this.donePickups());
    this.gtView?.setWindow(wins);
    this.beaconIsland = -2;
    const big = 1e5;
    this.player.world = new BlockWorld(blocks, { minX: -big, maxX: big, minZ: -big, maxZ: big });
    const h = chain.get(home);
    this.shrine.visible = home >= a && home <= b;
    this.shrine.position.set(h.center.x, h.top, h.center.z);
  }

  /** Every secret chest on islands 1..n (deterministic per seed), with its branch take-off if it has one. */
  private secretList(n: number) {
          const chain = this.islands ?? new IslandChain(this.islandSave.seed);
          const out: { id: string; island: number; where: string | undefined; x: number; y: number; z: number; baseXp: number; xp: number; opened: boolean; branch: { takeoff: { x: number; y: number; z: number }; dir: { x: number; z: number }; gap: number; baseCharge: number; block: Record<string, unknown> } | null }[] = [];
          for (let i = 1; i <= n; i++) {
            const isl = chain.get(i);
            for (const q of isl.pickups) {
              if (q.kind !== 'chest') continue;
              out.push({
                id: q.id, island: i, where: q.where, x: q.x, y: q.y, z: q.z, baseXp: q.baseXp,
                xp: Math.max(1, Math.round(q.baseXp * difficultyFor(i).xpScale)),
                opened: this.islandSave.chests.includes(q.id),
                branch: q.where === 'branch' && isl.branch ? { takeoff: { ...isl.branch.takeoff }, dir: { ...isl.branch.dir }, gap: isl.branch.gap, baseCharge: isl.branch.baseCharge, block: { ...isl.branch.block } } : null,
              });
            }
          }
          return out;
          }

  private donePickups(): Set<string> {
    return new Set([...this.islandSave.chests, ...this.runPickups]);
  }

  private syncDecorButton(show: boolean): void {
    const btn = document.getElementById('btn-decor');
    if (!btn) return;
    btn.style.display = show ? '' : 'none';
    btn.textContent = `DECOR: ${this.decorQuality.toUpperCase()}`;
  }

  private setDecorQuality(q: DecorQuality): void {
    this.decorQuality = q;
    saveDecorQuality(q);
    this.decor?.setQuality(q);
    this.syncDecorButton(this.mode === 'islands');
    this.applyGfx();
  }

  private togglePainterly(): void {
    this.painterlyPref = !this.painterlyPref;
    savePainterly(this.painterlyPref);
    this.applyGfx();
    soundManager.play(this.mode === 'islands' ? 'menu_confirm' : 'ui_click', 0.7);
  }

  private painterlyOn(): boolean {
    return this.gfxTier === 'high' && this.painterlyPref;
  }

  /** Push the graphics tier to every effect (shadows, post, sea, blob discs). Cheap; called on quality / toggle changes. */
  private applyGfx(): void {
    this.gfxTier = gfxTierFor(this.decorQuality);
    const high = this.gfxTier === 'high';
    const sun = this.arena.sun;
    if (sun.castShadow !== high) sun.castShadow = high;
    if (sun.shadow.mapSize.x !== SHADOW_MAP_HIGH) {
      sun.shadow.mapSize.set(SHADOW_MAP_HIGH, SHADOW_MAP_HIGH);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.02;
    this.arena.setWaterQuality(high);
    this.player.setBlobStrength(high ? 0.24 : 0.36);
    if (this.painterlyOn() && !this.post) {
      this.post = new PainterlyPost(this.renderer);
    }
    const btn = document.getElementById('btn-painterly');
    if (btn) btn.textContent = !this.painterlyPref ? 'PAINTERLY: OFF' : high ? 'PAINTERLY: ON' : 'PAINTERLY: ON (HIGH ONLY)';
  }

  private cycleDecorQuality(): void {
    const order: DecorQuality[] = ['high', 'low', 'off'];
    this.setDecorQuality(order[(order.indexOf(this.decorQuality) + 1) % order.length]);
    soundManager.play(this.mode === 'islands' ? 'menu_confirm' : 'ui_click', 0.7);
  }

  /** Walkable surface for footsteps: the corridor (main path) is stone, everything else on an island top is grass. */
  private surfaceAt(x: number, z: number, y: number): 'stone' | 'grass' {
    const chain = this.islands;
    if (!chain) return 'stone';
    const isl = chain.get(this.curIsland);
    if (Math.abs(y - isl.top) > 0.05) return 'grass';
    if (z > isl.corridor.minZ && z < isl.corridor.maxZ && x >= isl.footprint.minX && x <= isl.footprint.maxX) return 'stone';
    return 'grass';
  }

  private grantPickup(p: PickupState): void {
    if (!this.decor || p.done) return;
    if (p.def.kind === 'loot') {
      this.openLootChest(p);
      return;
    }
    const xp = Math.max(1, Math.round(p.def.baseXp * difficultyFor(Math.max(1, p.island)).xpScale));
    this.carriedXp += xp;
    this.decor.markDone(p);
    const d = p.def;
    if (d.kind === 'chest') {
      this.chestsOpened += 1;
      if (!this.islandSave.chests.includes(d.id)) this.islandSave.chests.push(d.id);
      saveIslandSave(this.islandSave);
      this.hud.spawnFloatingText(d.x, d.y + 1.6, d.z, `+${xp} XP`, '#FFD27A');
      // v0.3.0: a secret cache also holds a free item (small-chest odds).
      const it = heroItem(rollItem('secret', this.stats.luck, Math.random), this.player.hero, Math.random);
      this.chestSting('secret', it.rarity, d.where === 'branch' ? 200 : 0);
      this.lastLoot = { id: it.id, name: it.name, rarity: it.rarity, chest: 'secret', cost: 0 };
      this.giveLoot(it.id, 1, false);
      this.hud.showBanner(`SECRET CACHE • ${it.name}`, `+${xp} XP • ${it.desc}`, 2000, RARITY_COLORS[it.rarity]);
      Rumble.dashReset();
    } else if (d.kind === 'crate') {
      this.runPickups.add(d.id);
      soundManager.playCue('crate_break', 1, (Math.random() - 0.5) * 300);
      this.hud.spawnFloatingText(d.x, d.y + 1.2, d.z, `+${xp}`, '#F4A261');
      this.triggerShake(0.05, 0.1);
      if (Math.random() < crateBuffChance(this.stats.luck)) this.giveLoot(BUFFS[Math.floor(Math.random() * BUFFS.length)].id);
    } else {
      this.runPickups.add(d.id);
      const ladder = [0, 200, 400, 700, 900];
      this.xpLadder = this.simTime - this.xpLadderAt < 0.6 ? Math.min(ladder.length - 1, this.xpLadder + 1) : this.simTime - this.xpLadderAt > 0.8 ? 0 : this.xpLadder;
      this.xpLadderAt = this.simTime;
      soundManager.playCue('mote_pickup', 1, ladder[this.xpLadder]);
      this.hud.spawnFloatingText(d.x, d.y + 0.8, d.z, `+${xp}`, '#9FE8FF');
    }
  }

  private updatePickups(interact: boolean): void {
    const decor = this.decor;
    this.lootPrompt = null;
    if (!decor) return;
    const p = this.player;
    for (const pk of decor.pickups) {
      if (pk.done) continue;
      const d = pk.def;
      const dx = d.x - p.x;
      const dz = d.z - p.z;
      const dxz = Math.hypot(dx, dz);
      if (d.kind === 'chest') {
        if (Math.abs(p.y - d.y) < 1.0 && (dxz < 1.3 || (dxz < 2.2 && interact))) this.grantPickup(pk);
      } else if (d.kind === 'loot') {
        // Loot chests open with a strike (or the interact button); the free sketch box also opens by walking into it.
        if (Math.abs(p.y - d.y) < 1.0 && dxz < 3.2) {
          const near = dxz < 2.4;
          if (near) this.lootPrompt = pk;
          const struck = p.canHitEnemyWithSlash(d.x, d.y, d.z, 0.6);
          if (struck || (near && interact) || (d.loot === 'free' && dxz < 1.3)) this.openLootChest(pk);
        }
      } else if (d.kind === 'crate') {
        if (dxz < 3.5 && (p.canHitEnemyWithSlash(d.x, d.y, d.z, 0.45) || p.canHitEnemyWithDash(d.x, d.y, d.z, 0.45))) this.grantPickup(pk);
      } else if (Math.hypot(dxz, d.y - (p.y + 0.9)) < 1.2 + this.stats.magnet) {
        this.grantPickup(pk);
      }
    }
  }

  /** Footsteps, ambience mix, sparse wildlife calls and queued stingers (ISLANDS audio pack). */
  private updateIslandAudio(dt: number, c: number, home: number, bossAlive: boolean): void {
    const p = this.player;
    const speed = Math.hypot(p.vx, p.vz);
    if (p.grounded && !p.isDashing && speed > 2) {
      this.stepTimer -= dt;
      if (this.stepTimer <= 0) {
        this.stepTimer = 0.28;
        let n = 1 + Math.floor(Math.random() * 3);
        if (n >= this.lastStep) n++;
        this.lastStep = n;
        soundManager.play(`step_${this.surfaceAt(p.x, p.z, p.y)}_${n}` as 'step_stone_1', 0.7, (Math.random() - 0.5) * 200);
      }
    } else {
      this.stepTimer = 0.06;
    }
    const tier = c === home ? 0 : c >= 25 ? 3 : c >= 10 || bossAlive ? 2 : 1;
    soundManager.setIslandAmbience({ home: c === home, tier });
    const t = this.simTime;
    const quietNearby = !bossAlive && !this.enemies.some((e) => e.alive && Math.hypot(e.x - p.x, e.z - p.z) < 9);
    if (t >= this.nextBirdCall) {
      this.nextBirdCall = t + 6 + Math.random() * 12;
      if (quietNearby && t - this.lastCallAt > 4 && this.decorQuality !== 'off') {
        const r = Math.random();
        let key = r < 0.45 ? 'call_bird_1' : r < 0.7 ? 'call_bird_2' : 'call_bird_3';
        if (key === this.lastCallKey) key = key === 'call_bird_1' ? 'call_bird_3' : 'call_bird_1';
        this.lastCallKey = key;
        this.lastCallAt = t;
        soundManager.play(key as 'call_bird_1', 0.7, (Math.random() - 0.5) * 300);
      }
    }
    if (t >= this.nextCreatureCall) {
      this.nextCreatureCall = t + 20 + Math.random() * 25;
      if (quietNearby && c !== home && t - this.lastCallAt > 4) {
        const isl = this.islands!.get(c);
        const fp = isl.footprint;
        const edge = Math.min(p.x - fp.minX, fp.maxX - p.x, p.z - fp.minZ, fp.maxZ - p.z);
        const key = edge < 3 && this.lastCallKey !== 'call_creature_2' ? 'call_creature_2' : 'call_creature_1';
        this.lastCallKey = key;
        this.lastCallAt = t;
        soundManager.play(key, key === 'call_creature_2' ? 0.55 : 0.6, key === 'call_creature_2' ? -300 + Math.random() * 400 : (Math.random() - 0.5) * 200);
      }
    }
    for (let k = this.pendingCues.length - 1; k >= 0; k--) {
      const q = this.pendingCues[k];
      if (t >= q.at) {
        soundManager.play(q.key, q.vol, q.detune ?? 0);
        this.pendingCues.splice(k, 1);
      }
    }
  }

  /** Stop the recall channel loop; withSound = play recall_interrupt (damage / early release). */
  private cancelRecallAudio(withSound: boolean): void {
    if (!soundManager.isRecallChannelActive()) return;
    soundManager.stopRecallChannel(0.015);
    if (withSound) soundManager.play('recall_interrupt', 0.85);
  }

  private respawnAtHome(): void {
    this.runPickups.clear();
    const sp = this.homeSpawn();
    this.updateIslandWindow(sp.x, true);
    this.player.respawnAt(sp.x, sp.y, sp.z);
    this.player.facingAngle = Math.PI * 0.5;
    this.clearEntities();
    this.spawnedIslands.clear();
    this.clearedIslands.clear();
    this.recallHeld = 0;
    this.onShrine = false;
    this.camTarget.set(sp.x, sp.y + 0.8, sp.z);
  }

  private spawnIsland(i: number): void {
    const chain = this.islands!;
    const isl = chain.get(i);
    const rmods = this.routeModsFor(i);
    const diff = difficultyFor(i + rmods.levelShift);
    const m = isl.combat;
    const confine = { minX: m.minX, maxX: m.maxX, minZ: m.minZ, maxZ: m.maxZ };
    // v0.4.3: on shaped / hazard islands ground foes keep to the island's own floor level (no pit-walking, no climbing stones).
    const shaped = isl.layout !== 'classic' || isl.biome !== 'STONE';
    const walk = (x: number, z: number): boolean => {
      for (const [dx, dz] of [[0, 0], [0.45, 0], [-0.45, 0], [0, 0.45], [0, -0.45]]) {
        let best: number | null = null;
        for (const b of isl.blocks) if (x + dx >= b.minX && x + dx <= b.maxX && z + dz >= b.minZ && z + dz <= b.maxZ && (best === null || b.top > best)) best = b.top;
        if (best === null || Math.abs(best - isl.top) > 0.01) return false;
      }
      return true;
    };
    const sky = isl.biome === 'SKY_PLATFORMS';
    const add = (kind: EnemyKind, x: number, z: number): Enemy3D => {
      this.debugSpawn(kind, x, z);
      const e = this.enemies[this.enemies.length - 1];
      e.baseY = isl.top;
      e.confine = confine;
      if (shaped) e.walkable = walk;
      if (isl.biome === 'ICE') e.slideMult = 1.6;
      e.islandIndex = i;
      e.damage = diff.damage;
      e.baseSpeedMult = diff.speed;
      e.baseAttackRate = diff.attackRate;
      e.maxHp = Math.round(e.maxHp * diff.hpScale);
      e.hp = e.maxHp;
      e.xpValue = Math.round(BASE_XP[kind] * diff.xpScale);
      this.applyTinted(e);
      // v0.3.3: island enemies cast into the (high-only, view-fitted) shadow map; low keeps the blob disc only.
      return e;
    };
    if (i % BOSS_EVERY === 0) {
      const bt = bossTypeFor(i, BOSS_EVERY);
      // v0.4.2 COMBO SWARM: every full 100 combo past 100 at spawn time adds a boss (1,200x = 12). Mixed archetypes on a ring;
      // at most SWARM_CAP live at once, the rest arrive as reinforcements while the island is held.
      const total = Game3D.swarmCount(this.combo);
      const ringN = Math.min(total, Game3D.SWARM_CAP);
      const rr = total > 1 ? Math.max(2.2, Math.min(m.maxX - m.minX, m.maxZ - m.minZ) * 0.34) : 0;
      const slot = (k: number): { x: number; z: number } => {
        if (total <= 1) return { x: isl.center.x + 3, z: isl.center.z };
        const a = ((k % ringN) / ringN) * Math.PI * 2 + (k >= ringN ? Math.PI / ringN : 0);
        return {
          x: THREE.MathUtils.clamp(isl.center.x + Math.cos(a) * rr, m.minX + 1, m.maxX - 1),
          z: THREE.MathUtils.clamp(isl.center.z + Math.sin(a) * rr, m.minZ + 1, m.maxZ - 1),
        };
      };
      const types: BossType[] = [];
      const r0 = BOSS_ROTATION.indexOf(bt);
      for (let k = 0; k < total; k++) types.push(BOSS_ROTATION[(r0 + k) % BOSS_ROTATION.length]);
      const spawnBoss = (bt: BossType, k: number): Enemy3D => {
        const bd = BOSSES[bt];
        const p0 = slot(k);
        const boss = add(bd.base, p0.x, p0.z);
        if (bt !== 'charger') {
          boss.makeBoss(bd.size, bd.hp * bossHpScale(i, BOSS_EVERY));
        } else if (this.models.has('harbor_colossus')) {
          // Tim's colossus (authored at 4.8 m) with dock_capstan behaviour: radius / AoE still x2, model NOT scaled.
          boss.setModel(this.models.instantiate('harbor_colossus', true));
          boss.makeBoss(2.0, 6, false);
        } else boss.makeBoss(2.0, 6);
        if (bt === 'charger' && bossHpScale(i, BOSS_EVERY) > 1) {
          boss.maxHp = Math.round(boss.maxHp * bossHpScale(i, BOSS_EVERY));
          boss.hp = boss.maxHp;
        }
        boss.role = bt;
        boss.brain = bossBrain(bt, this.brainCtx(bossTempo(i, BOSS_EVERY)));
        boss.colorShift = new THREE.Color(bd.color);
        boss.colorShiftAmt = 0.6;
        boss.damage = diff.damage + 1;
        boss.xpValue = Math.round(BOSS_XP * diff.xpScale);
        this.applyTinted(boss, true);
        this.v037log(`boss:${bt}:${i}`);
        boss.swarmIsland = i;
        return boss;
      };
      const sw: SwarmState = { island: i, total, spawned: 0, killed: 0, combo: this.combo, queue: types, maxHp: 0, spawnNext: () => {} };
      this.swarm = sw;
      sw.spawnNext = () => {
        const t = sw.queue.shift();
        if (!t) return;
        const b = spawnBoss(t, sw.spawned);
        sw.spawned++;
        sw.maxHp += b.maxHp;
        if (sw.spawned > ringN) {
          this.v042.reinforcements++;
          this.spawnBloom(b.x, b.z, b.baseY, 1.4);
        }
      };
      for (let k = 0; k < ringN; k++) sw.spawnNext();
      this.v042.swarms.push({ island: i, combo: this.combo, total, live: ringN });
      if (total > 1) {
        this.hud.showBanner(`COMBO SWARM! ×${total} BOSSES`, `${this.combo}× COMBO — ${total} BOSSES AWAKEN!`, 3200, '#FF3B6B');
        this.triggerShake(0.35, 0.6);
      }
      soundManager.play('boss_arrive', 0.9);
      soundManager.duck(2.8);
      const escorts = Math.floor((i - BOSS_EVERY) / BOSS_EVERY);
      if (bt !== 'summoner') for (let k = 0; k < Math.min(4, escorts); k++) add('ash_porter', isl.spawnSpots[k].x, isl.spawnSpots[k].z);
    } else {
      let capstans = 0;
      const count = Math.max(1, Math.round(diff.count * rmods.countMult));
      for (let k = 0; k < count; k++) {
        let kind = sky ? 'gull_drone' : diff.kinds[(k * 7 + i * 3) % diff.kinds.length];
        if (kind === 'dock_capstan' && capstans >= (diff.level >= 15 ? 2 : 1)) kind = 'ash_porter';
        if (kind === 'dock_capstan') capstans++;
        const sp = isl.spawnSpots[k % isl.spawnSpots.length];
        add(kind, sp.x, sp.z);
      }
      // v0.3.0 GILDED elites (tier-scaled rolls from island 3) and the rare wandering colossus (no NEW HOME).
      const tier = this.threatTier();
      const mine = this.enemies.filter((e) => e.islandIndex === i && !e.isElite);
      for (let k = 0; k < islandEliteRolls(i) && k < mine.length; k++) {
        if (this.debugForce.elite || Math.random() < ELITE_CHANCE[tier]) this.makeEliteEnemy(mine[k]);
      }
      // v0.3.7 GILDED route: every foe rolls 40% to be an elite.
      if (rmods.eliteChance > 0) for (const e of mine) if (!e.isElite && Math.random() < rmods.eliteChance) this.makeEliteEnemy(e);
      // v0.3.7 VARNISHER: ~30% of islands from island 4 (deterministic per seed), or forced by a test.
      if (!sky && (this.debugForceBuffer ?? islandHasBuffer(this.islandSave.seed, i, BOSS_EVERY))) {
        const sp = isl.spawnSpots[(i * 5) % isl.spawnSpots.length];
        this.makeBuffer(add('rope_wight', sp.x, sp.z), diff.hpScale);
      }
      this.spawnRouteChests(i, rmods);
      if (!sky && islandBossAllowed(i, this.lastRandomBossIsland, BOSS_EVERY) && (this.debugForce.boss || Math.random() < RANDOM_BOSS_CHANCE[tier])) {
        this.lastRandomBossIsland = i;
        this.threatLog.bossIslands.push(i);
        const boss = add('dock_capstan', isl.center.x + 3, isl.center.z);
        this.colossusStirs(`ISLAND ${i}`);
        this.makeRandomBoss(boss, diff.damage + 1, 4);
        boss.xpValue = Math.round(BOSS_XP * 0.75 * diff.xpScale);
      }
    }
    this.spawnedIslands.add(i);
  }

  private updateIslands(dt: number, interactPressed: boolean): void {
    const chain = this.islands;
    if (!chain) return;
    const p = this.player;
    this.updateIslandWindow();
    const c = this.curIsland;
    const home = this.islandSave.homeIndex;
    const homeIsl = chain.get(home);

    // Enemies: despawn islands we left behind, spawn the island we step onto (never on/behind home).
    for (let k = this.enemies.length - 1; k >= 0; k--) {
      const e = this.enemies[k];
      if (e.islandIndex >= 0 && Math.abs(e.islandIndex - c) > 1) {
        this.spawnedIslands.delete(e.islandIndex);
        e.destroy();
        this.enemies.splice(k, 1);
      }
    }
    const sw = this.swarm;
    if (sw && !this.spawnedIslands.has(sw.island)) this.swarm = null;
    else if (sw && sw.queue.length > 0) {
      let live = this.enemies.filter((e) => e.alive && e.swarmIsland === sw.island).length;
      while (sw.queue.length > 0 && live < Game3D.SWARM_CAP) {
        sw.spawnNext();
        live++;
      }
    }
    for (const idx of [...this.spawnedIslands]) {
      if (!this.enemies.some((e) => e.islandIndex === idx)) {
        this.spawnedIslands.delete(idx);
        this.clearedIslands.add(idx);
        this.islandSave.runCleared = (this.islandSave.runCleared ?? 0) + 1;
      }
    }
    const cur = chain.get(c);
    if (c !== this.biomeToastIsland && c > home && p.grounded && p.x >= cur.main.minX - 0.2) {
      this.biomeToastIsland = c;
      if (cur.biome !== 'STONE') {
        const b = BIOME_INFO[cur.biome];
        const t = b.name + ' — ' + b.rule;
        this.v043.toasts.push(t);
        this.hud.showToast(t, cur.layout !== 'classic' && cur.layout !== 'platforms' ? LAYOUT_NAMES[cur.layout] : 'ISLAND ' + c, b.color, undefined, 2600);
      } else if (cur.layout !== 'classic') {
        this.v043.toasts.push(LAYOUT_NAMES[cur.layout]);
        this.hud.showToast(LAYOUT_NAMES[cur.layout], 'ISLAND ' + c, '#F4C95D', undefined, 1600);
      }
    }
    if (
      this.debugIslandSpawns &&
      c > home &&
      !this.spawnedIslands.has(c) &&
      !this.clearedIslands.has(c) &&
      p.x >= cur.main.minX - 0.2 &&
      p.grounded
    ) {
      this.spawnIsland(c);
      if (c % BOSS_EVERY === 0 && (this.swarm?.total ?? 1) <= 1) this.hud.showBanner(`ISLAND ${c}`, 'A COLOSSUS STIRS', 2200);
    }

    // Shrine: stepping on banks carried XP and opens the upgrade menu; LB / E re-opens while standing on it.
    const lbPressed = this.pad.consume('lb');
    const ePressed = interactPressed;
    const way = c !== home && this.routeModsFor(c).shrine && this.islandSave.homeIndex > 0;
    const onShrine =
      (c === home || way) && p.grounded && Math.abs(p.y - (way ? cur : homeIsl).top) < 0.05 && Math.hypot(p.x - (way ? cur : homeIsl).center.x, p.z - (way ? cur : homeIsl).center.z) < 1.8;
    if (onShrine && (!this.onShrine || lbPressed || ePressed)) this.useShrine();
    this.onShrine = onShrine;
    this.updatePickups(ePressed || lbPressed);

    // Recall: hold LB (pad) or R (keyboard) for 2 s away from home. Taking damage interrupts it (release to retry).
    const holding = this.pad.isDown('lb') || this.keysDown.has('KeyR');
    if (!holding) this.recallBlocked = false;
    if (c !== home && holding && !this.recallBlocked) {
      if (this.recallHeld === 0) soundManager.startRecallChannel(2.0);
      this.recallHeld += dt;
      if (this.recallHeld >= 2.0) this.recallHome();
    } else {
      if (this.recallHeld > 0) this.cancelRecallAudio(true); // released early
      this.recallHeld = 0;
    }
    this.islandsHud.setRecall(this.recallHeld > 0 ? this.recallHeld / 2.0 : null);

    let prompt: string | null = null;
    if (onShrine) prompt = 'SHRINE — LB / E: UPGRADES';
    else if (this.v037.elevatorReady) prompt = `A: RIDE UP • TINTED +${this.islandSave.tinted + 1}`;
    else if (this.elevator && !this.elevatorLit() && this.elevator.island === c && Math.hypot(p.x - this.elevator.x, p.z - this.elevator.z) < 1.6) prompt = 'ELEVATOR DARK — FINISH A BOSS AT MASTERPIECE';
    else if (this.lootPrompt && !this.lootPrompt.done) {
      const cost = this.lootCost(this.lootPrompt);
      const kind = this.lootPrompt.def.loot === 'large' ? 'GRAND CHEST' : this.lootPrompt.def.loot === 'free' ? 'SKETCH BOX' : 'PAINTED CHEST';
      const jackP = p.hero === 'gunslinger';
      prompt = cost === 0 ? `${kind} — ${jackP ? 'X / RT: OPEN' : 'STRIKE TO OPEN'} (FREE)` : this.carriedXp >= cost ? `${kind} — ${jackP ? 'X / RT: OPEN' : 'STRIKE: OPEN'} FOR ${cost} XP` : `${kind} — NEEDS ${cost} CARRIED XP`;
    } else if (c === home) prompt = 'STEP ON THE SHRINE TO BANK XP';
    else if (this.recallBlocked) prompt = 'RECALL INTERRUPTED — RELEASE TO RETRY';
    this.islandsHud.setPrompt(prompt);

    const boss = this.enemies.find((e) => e.isBoss && e.alive);
    this.updateIslandAudio(dt, c, home, !!boss);
    if (this.decor) {
      const nb = c >= home ? c + 1 : home;
      if (nb !== this.beaconIsland) {
        this.beaconIsland = nb;
        const bi = chain.get(nb);
        this.decor.setBeacon(bi.beacon);
      }
      this.decor.update(dt, p, this.camTarget);
    }
    const swh = this.swarm;
    if (swh && swh.total > 1 && swh.killed < swh.total) {
      const alive = this.enemies.filter((e) => e.alive && e.swarmIsland === swh.island);
      const avg = swh.spawned > 0 ? swh.maxHp / swh.spawned : 1;
      const hp = alive.reduce((a, e) => a + Math.max(0, e.hp), 0) + swh.queue.length * avg;
      this.islandsHud.setBoss({ name: `BOSS SWARM (${swh.total - swh.killed}/${swh.total}) — ${swh.combo}× COMBO`, hp, maxHp: swh.maxHp + swh.queue.length * avg });
    } else this.islandsHud.setBoss(boss ? { name: `${boss.role && boss.role in BOSSES ? BOSSES[boss.role as keyof typeof BOSSES].name : 'HARBOR COLOSSUS'} — ISLAND ${boss.islandIndex}${boss.untouchable ? ' • SHIELDED' : ''}`, hp: boss.hp, maxHp: boss.maxHp } : null);
    this.updateV037Islands(dt);
    const where = c === home ? `HOME • TIER ${this.islandSave.homeTier}` : `ISLAND ${c} • LV ${difficultyFor(c).level}`;
    this.hudWhere = where;
    this.islandsHud.sync(where, this.carriedXp);

    if (this.islandPit) this.islandPit.position.set(p.x, ISLANDS_PIT_Y - 4, p.z);
    if (this.shrineCrystal) {
      this.shrineCrystal.rotation.y += dt * 1.4;
      this.shrineCrystal.position.y = this.shrineCrystalY + Math.sin(this.simTime * 2.2) * 0.12;
    }
  }

  private useShrine(): void {
    if (this.carriedXp > 0) {
      const n = this.carriedXp;
      this.islandSave.banked += n;
      this.carriedXp = 0;
      saveIslandSave(this.islandSave);
      this.hud.spawnFloatingText(this.player.x, this.player.y + 2.6, this.player.z, `+${n} XP BANKED`, '#8FD6C8');
      this.hud.showToast(`+${n} XP BANKED`, `TOTAL BANKED ${this.islandSave.banked}`, '#8FD6C8', undefined, 2000);
      soundManager.play('shrine_bank', 0.75, n >= 200 ? 400 : n >= 60 ? 200 : 0);
    }
    this.player.hp = this.player.maxHp; // the shrine also restores you
    this.player.cancelDashCharge();
    this.islandsHud.openMenu(this.islandSave);
  }

  private buyIslandUpgrade(id: UpgradeId): void {
    if (buyUpgrade(this.islandSave, id)) {
      saveIslandSave(this.islandSave);
      this.applyUpgradeState(false);
      soundManager.play('upgrade_buy', 0.8, [0, 200, 400, 700, 900, 100, 300, 500, 800, 1000, 150, 350, 550, 750, 950][UPGRADES.findIndex((u) => u.id === id)] ?? 0);
      Rumble.dashReset();
    } else {
      soundManager.play('ui_click', 0.5, -600);
    }
    this.islandsHud.renderMenu(this.islandSave);
  }

  private closeShrineMenu(): void {
    this.islandsHud.closeMenu();
    // B (dash) is also the menu's back button: treat it as already held so closing never fires a dash.
    this.dashPrevHeld = true;
    soundManager.play('ui_click', 0.6);
  }

  private interruptRecall(): void {
    if (this.recallHeld > 0) {
      this.cancelRecallAudio(true);
      this.recallHeld = 0;
      this.recallBlocked = true;
      this.hud.spawnFloatingText(this.player.x, this.player.y + 2.9, this.player.z, 'RECALL INTERRUPTED', '#E63946');
    }
  }

  private recallHome(): void {
    this.recalls += 1;
    soundManager.stopRecallChannel(0.017);
    soundManager.play('recall_teleport', 0.9);
    this.recallHeld = 0;
    this.recallBlocked = true; // must release before another recall
    this.respawnAtHome();
    this.player.invulnTimer = Math.max(this.player.invulnTimer, 0.8);
    this.hud.showBanner('RECALLED', `${this.carriedXp} XP CARRIED HOME`, 1500);
    Rumble.dashReset();
  }

  /** Islands death: carried XP is lost, you wake at home with full HP. */
  private patterns: Patterns | null = null;
  public patternsOff = false;
  /** v0.3.11 telegraphed patterns: plan per foe, cooldowns, projectiles. */
  private patternPlan(e: Enemy3D) {
    const ii = e.islandIndex >= 0 ? e.islandIndex : this.curIsland;
    const lvl = this.mode === 'islands' && ii >= 0 ? ii + this.routeModsFor(ii).levelShift : 0;
    return patternPlanFor({ boss: e.isBoss, elite: e.isElite, kind: e.kind, role: e.role, level: lvl, tinted: this.mode === 'islands' ? this.islandSave.tinted : 0, arenaWave: this.wave, mode: this.mode });
  }

  private updatePatterns(dt: number): void {
    if (this.mode === 'testroom' && !this.patterns) return;
    if (!this.patterns) this.patterns = new Patterns(this.scene);
    const P = this.patterns;
    const p = this.player;
    if (!this.patternsOff) {
      for (const e of this.enemies) {
        if (!e.alive || this.isAlly(e)) continue;
        const plan = this.patternPlan(e);
        if (plan) P.think(e, plan, dt * (e.attackRate || 1) / Math.max(0.01, e.baseAttackRate || 1), p.x, p.z);
      }
    }
    P.update(dt, {
      hit: (e, x, z) => {
        if (p.invulnTimer > 0 || this.godMode) return false;
        const k = Math.max(0.01, Math.hypot(p.x - x, p.z - z));
        const hp0 = p.hp;
        this.enemyHitsPlayer(e, (p.x - x) / k, (p.z - z) / k);
        return p.hp !== hp0 || true;
      },
      shake: (a, t) => this.triggerShake(t, a),
    }, p.x, p.y, p.z, this.simTime);
  }

  private heroMarks: HeroMarks | null = null;
  /** v0.3.11: blob shadow + landing reticle (Islands, test room, Arena). */
  private updateHeroMarks(): void {
    if (!this.heroMarks) this.heroMarks = new HeroMarks(this.scene);
    const p = this.player;
    if (this.screenState !== 'playing' || p.y < -30) {
      this.heroMarks.hide();
      return;
    }
    this.heroMarks.update(p.world, p.x, p.y, p.z, p.grounded, p.lastSafe.y, this.simTime);
  }

  private confirmArm: { id: string; at: number; label: string } | null = null;
  /** v0.3.11: first press arms the button (red, asks to confirm), a second press within 3 s runs it; anything else disarms. */
  private confirmThen(id: string, ask: string, run: () => void): void {
    const el = document.getElementById(id);
    if (!el) return;
    const now = performance.now();
    if (this.confirmArm && this.confirmArm.id === id && now - this.confirmArm.at < 3000) {
      this.disarmConfirm();
      run();
      return;
    }
    this.disarmConfirm();
    this.confirmArm = { id, at: now, label: el.textContent ?? '' };
    el.textContent = ask;
    el.classList.add('confirm-armed');
    soundManager.play('ui_click', 0.6, -300);
    window.setTimeout(() => { if (this.confirmArm && this.confirmArm.id === id && performance.now() - this.confirmArm.at >= 2900) this.disarmConfirm(); }, 3000);
  }

  private disarmConfirm(): void {
    if (!this.confirmArm) return;
    const el = document.getElementById(this.confirmArm.id);
    if (el) {
      el.textContent = this.confirmArm.label;
      el.classList.remove('confirm-armed');
    }
    this.confirmArm = null;
  }

  /**
   * v0.3.11: end the Islands run and start a fresh one. Everything earned in the run resets (shrine upgrade tree, items, buffs,
   * home, routes, TINTED level, lit elevators, opened caches). Permanent meta stays: TINTED best, MASTERPIECE count, runs,
   * deepest island, and leftover banked XP moves into the meta bank (metaXp: kept for permanent unlocks, not spendable at shrines).
   */
  private resetIslandRun(sv: IslandSaveData, deepest: number): void {
    sv.metaXp = (sv.metaXp ?? 0) + Math.round(sv.banked * (1 + traitVal(sv, 'patronage')));
    sv.runs = (sv.runs ?? 0) + 1;
    sv.bestIsland = Math.max(sv.bestIsland ?? 0, deepest);
    sv.tintedBest = Math.max(sv.tintedBest, sv.tinted);
    sv.banked = 0;
    sv.upgrades = zeroLevels();
    sv.homeIndex = 0;
    sv.homeTier = 0;
    sv.bossesDefeated = 0;
    sv.chests = [];
    sv.paintedHomes = [];
    sv.items = {};
    sv.buffs = [];
    sv.hp = null;
    sv.routes = {};
    sv.tinted = 0;
    sv.litElevators = [];
    sv.riddenElevators = [];
    sv.runCleared = 0;
  }

  /** Pause "START NEW RUN" (any mode): Islands wipes the run in the save and reloads; Arena / test room restart. */
  public startNewRun(_src: string): void {
    this.paused = false;
    this.runsStarted++;
    if (this.mode === 'islands') {
      this.carriedXp = 0;
      this.resetIslandRun(this.islandSave, this.currentIslandIndex());
      saveIslandSave(this.islandSave);
      this.resetItemRuntime();
      this.loadIslands();
      this.applyUpgradeState(true);
      this.hud.showBanner('NEW RUN', 'UPGRADES, ITEMS AND HOME RESET • META KEPT', 2200, '#F4A261');
      return;
    }
    this.restartRun();
  }

  /** Settings "RESET ALL SAVE DATA": a fresh profile (Islands save incl. meta, records, chosen hero), then back to the title. */
  public wipeAllSaveData(): void {
    this.paused = false;
    clearIslandSave();
    this.islandSave = freshSave();
    try {
      window.localStorage.removeItem('chromawake.hero');
    } catch {
      // ignore
    }
    this.records = { bestScore: 0, bestWave: 0, bestCombo: 0 };
    void saveRecords(this.records);
    this.saveWipes++;
    if (this.mode !== 'arena' || this.screenState !== 'title') this.leaveMode();
    clearIslandSave(); // v0.4.0: leaving Islands stores the save for CONTINUE RUN; a wipe must leave nothing stored
    this.hud.showBanner('SAVE DATA RESET', 'A FRESH PROFILE', 2000, '#E63946');
  }

  private runsStarted = 0;
  private v040 = { indexOpens: 0, selectOpens: 0, launches: [] as string[], deaths: 0, tintedAtDeath: 0, noGrace: false };

  // ================================================================================================ v0.4.0 FRONT END
  /** Title sub-view: intro splash -> main menu -> reflecting-pool character select -> loadout. */
  private titleView: 'studio' | 'intro' | 'menu' | 'select' | 'loadout' = 'intro';
  private csStage: CharSelectStage | null = null;
  private csMode: 'islands' | 'arena' = 'islands';
  private csHero: HeroId = 'swordsman';
  private csRow = 0;
  private csSkinCur: Record<HeroId, number> = { swordsman: 0, gunslinger: 0 };
  private csAltCur: Record<HeroId, number> = { swordsman: 0, gunslinger: 0 };
  private csMsg = '';
  private deathSplashOn = !(window as unknown as { __cwLegacyDeath?: boolean }).__cwLegacyDeath;
  private deathInfo: { mode: 'islands' | 'arena'; at: number; cause: string; stats: Record<string, string | number>; items: { id: string; name: string; n: number; glyph: string }[]; meta: number } | null = null;
  private deathExits = 0;
  private lastHitBy = '';
  private runStats = { kills: 0, bosses: 0, dmg: 0, dist: 0, time: 0, deepest: 0, tinted: 0, lastX: NaN, lastZ: NaN, trackT: 0 };

  private static loadPick(key: string, fallback: string): string {
    try {
      return window.localStorage.getItem(key) ?? fallback;
    } catch {
      return fallback;
    }
  }

  private static savePick(key: string, v: string): void {
    try {
      window.localStorage.setItem(key, v);
    } catch {
      /* ignore */
    }
  }

  /** Equipped (unlocked) skin for a hero. */
  private equippedSkin(h: HeroId): SkinDef {
    const id = Game3D.loadPick(`chromawake.skin.${h}`, SKINS[h][0].id);
    const s = SKINS[h].find((k) => k.id === id && !k.locked);
    return s ?? SKINS[h][0];
  }

  private equippedAlt(h: HeroId): AltDef {
    const id = Game3D.loadPick(`chromawake.alt.${h}`, ALTS[h][0].id);
    const a = ALTS[h].find((k) => k.id === id && !k.locked);
    return a ?? ALTS[h][0];
  }

  /** ALT_ABILITY_EQUIPPED gate + the loadout pick: the built alt only fires when it is the hero's equipped alt. */
  private altEquipped(): boolean {
    // v0.4.1: every unlocked alt is built (HUNTING STROKE / RAPID FIRE / PRISM PARRY / PIGMENT GRENADE); the loadout picks one.
    return ALT_ABILITY_EQUIPPED && !this.equippedAlt(this.player.hero).locked;
  }

  private resetRunStats(): void {
    this.runStats = { kills: 0, bosses: 0, dmg: 0, dist: 0, time: 0, deepest: 0, tinted: 0, lastX: NaN, lastZ: NaN, trackT: 0 };
    this.achRun = { airActs: 0, hurt: 0, bossSeen: new Map<number, number>(), lastAir: 0, peakSpeed: 1 };
    this.lastHitBy = '';
  }

  /** Per playing frame: run time, distance (teleports / respawns > 3 m in a frame are not walking), deepest island, TINTED. */
  private trackRunStats(dt: number): void {
    const r = this.runStats;
    const p = this.player;
    r.time += dt;
    if (Number.isFinite(r.lastX)) {
      const d = Math.hypot(p.x - r.lastX, p.z - r.lastZ);
      if (d < 3) r.dist += d;
    }
    r.lastX = p.x;
    r.lastZ = p.z;
    r.trackT -= dt;
    if (r.trackT <= 0) {
      r.trackT = 0.25;
      if (this.mode === 'islands') {
        r.deepest = Math.max(r.deepest, this.currentIslandIndex());
        r.tinted = Math.max(r.tinted, this.islandSave.tinted);
      } else if (this.mode === 'arena') r.deepest = Math.max(r.deepest, this.wave);
      this.checkAchievements();
    }
  }

  // ---------------- v0.4.1 achievements / Index discoveries ----------------
  private metaDirty = false;
  private metaFlushT = 0;

  private static indexFoeKey(e: Enemy3D): string {
    if (e.isBoss && e.role && e.role in BOSSES) return `boss_${e.role}`;
    if (e.isBoss) return 'colossus';
    if (e.role === 'buffer') return 'buffer';
    if (e.isElite) return 'gilded';
    return e.kind;
  }

  private recordKill(e: Enemy3D): void {
    const m = metaOf(this.islandSave);
    const k = Game3D.indexFoeKey(e);
    m.kills[k] = (m.kills[k] ?? 0) + 1;
    if (e.isElite && k !== 'gilded') m.kills.gilded = (m.kills.gilded ?? 0) + 1;
    this.metaDirty = true;
    if (e.isBoss) {
      const seen = this.achRun.bossSeen.get(e.id);
      if (seen !== undefined && seen === this.achRun.hurt) this.unlockAch('untouchable');
    }
  }

  private flushMeta(): void {
    if (!this.metaDirty) return;
    this.metaDirty = false;
    saveIslandSave(this.islandSave);
  }

  /** Live triggers, every 0.25 s of play (Islands / Arena). */
  private checkAchievements(): void {
    if (this.mode !== 'islands' && this.mode !== 'arena') return;
    const p = this.player;
    for (const e of this.enemies) {
      if (!e.alive || !e.isBoss) continue;
      if (Math.hypot(e.x - p.x, e.z - p.z) > 22) continue;
      if (!this.achRun.bossSeen.has(e.id)) this.achRun.bossSeen.set(e.id, this.achRun.hurt);
      if (this.runStats.time <= 60) this.unlockAch('wet_paint');
    }
    if (this.achRun.airActs >= 20) this.unlockAch('sky_painter');
    this.achRun.peakSpeed = Math.max(this.achRun.peakSpeed, p.boons.speedMult);
    if (p.boons.speedMult >= 1.6 - 1e-6) this.unlockAch('blur');
    if (this.mode === 'islands' && Math.max(this.islandSave.tinted, this.islandSave.tintedBest) >= 3) this.unlockAch('deeply_tinted');
    if (this.maxCombo >= 100) this.unlockAch('untouchable');
    if (this.mode === 'arena' && this.wave >= 11) this.unlockAch('full_palette');
    this.metaFlushT -= 0.25;
    if (this.metaFlushT <= 0) {
      this.metaFlushT = 4;
      this.flushMeta();
    }
  }

  private checkMetaAchievements(sv: IslandSaveData): void {
    if (sv.meta?.unlocks.includes('prism_parry') && sv.meta.unlocks.includes('pigment_grenade')) this.unlockAch('full_palette', sv);
  }

  /** Earn an achievement: persist, unlock its reward item into the drop pool, toast (non-blocking). */
  private unlockAch(id: string, sv: IslandSaveData = this.islandSave): boolean {
    if (hasAch(sv, id)) return false;
    const a = ACHIEVEMENTS.find((x) => x.id === id);
    if (!a) return false;
    metaOf(sv).ach.push(id);
    saveIslandSave(sv);
    syncLocks(sv);
    const it = itemDef(a.reward);
    const ic = ITEM_ICONS[a.reward];
    this.hud.showToast(`🏆 ${a.name}`, `NEW ITEM IN THE POOL: ${it?.name ?? a.reward}`, '#F4C95D', ic ? iconUrl(ic) : undefined, 3200);
    soundManager.play('shrine_bank', 0.7, 400);
    this.v041.achToasts.push(id);
    return true;
  }

  private static enemyLabel(e: Enemy3D): string {
    if (e.isBoss && e.role && e.role in BOSSES) return BOSSES[e.role as keyof typeof BOSSES].name;
    if (e.isBoss) return 'THE HARBOR COLOSSUS';
    if (e.role === 'buffer') return 'Varnisher';
    const base: Record<string, string> = { ash_porter: 'Ash Porter', gull_drone: 'Gull Drone', rope_wight: 'Rope Wight', dock_capstan: 'Dock Capstan' };
    const n = base[e.kind] ?? e.kind;
    return e.isElite ? `Gilded ${n}` : n;
  }

  private frontEl(id: string): HTMLElement | null {
    return document.getElementById(id);
  }

  private setTitleView(v: 'studio' | 'intro' | 'menu' | 'select' | 'loadout'): void {
    syncLocks(this.islandSave);
    const prevView = this.titleView;
    this.titleView = v;
    const inSel = v === 'select' || v === 'loadout';
    // v0.4.2 HTS Games studio splash (fade in / ~2 s hold / fade out, auto-advances to the start screen; any button skips).
    const studio = this.frontEl('studio-overlay');
    studio?.classList.toggle('show', v === 'studio');
    studio?.classList.remove('leaving');
    window.clearTimeout(this.studioTimers[0]);
    window.clearTimeout(this.studioTimers[1]);
    if (v === 'studio') {
      this.v042.studioShown++;
      this.studioAt = performance.now();
      this.studioTimers = [
        window.setTimeout(() => studio?.classList.add('leaving'), Game3D.STUDIO_FADE_OUT_AT),
        window.setTimeout(() => this.leaveStudio(false), Game3D.STUDIO_MS),
      ];
    }
    const intro = this.frontEl('intro-overlay');
    intro?.classList.toggle('show', v === 'intro');
    if (v === 'intro' && prevView === 'studio') {
      intro?.classList.remove('fresh');
      void intro?.offsetWidth;
      intro?.classList.add('fresh');
    }
    if (this.titleFx) this.titleFx.group.visible = this.screenState === 'title' && !inSel;
    this.hud.menuVisible = v === 'menu';
    this.frontEl('title-overlay')?.classList.toggle('show', v === 'menu' && this.screenState === 'title');
    const root = this.frontEl('hero-overlay');
    root?.classList.toggle('show', inSel);
    root?.classList.toggle('loadout', v === 'loadout');
    if (this.csStage) this.csStage.group.visible = inSel;
    this.arena.group.visible = !inSel && this.mode !== 'islands' && this.mode !== 'testroom';
    this.player.group.visible = !inSel;
    if (v === 'menu') {
      this.refreshMenu();
      window.setTimeout(() => {
        const a = document.activeElement as HTMLElement | null;
        if (this.titleView === 'menu' && (!a || !a.closest('#title-overlay'))) this.frontEl('btn-islands')?.focus();
      }, 0);
    }
    if (inSel) this.renderCharSelect();
  }

  /** Main menu labels: ISLANDS shows CONTINUE (with where) when a mid-run save exists. */
  private islandsMidRun(): boolean {
    const sv = loadIslandSave();
    return (sv.runCleared ?? 0) > 0 || sv.homeIndex > 0 || sv.banked > 0 || Object.keys(sv.items).length > 0 || Object.values(sv.upgrades).some((v) => v > 0);
  }

  private refreshMenu(): void {
    const mid = this.islandsMidRun();
    const sv = loadIslandSave();
    const sub = this.frontEl('islands-sub');
    if (sub) sub.textContent = mid ? `CONTINUE RUN • HOME ${sv.homeIndex}${sv.tinted > 0 ? ` • TINTED +${sv.tinted}` : ''}` : 'NEW RUN';
    const nb = this.frontEl('btn-islands-new');
    if (nb) nb.style.display = mid ? '' : 'none';
    syncLocks(sv);
    const ms = this.frontEl('meta-sub');
    if (ms) ms.textContent = `META UNLOCKS • ${sv.metaXp ?? 0} XP`;
    const iv = this.frontEl('intro-ver');
    if (iv) iv.textContent = `v${VERSION}`;
  }

  private onMenuIslands(): void {
    if (this.screenState !== 'title') return;
    if (this.islandsMidRun()) {
      // Continue the saved run with the hero who started it (skin / alt as equipped).
      const sv = loadIslandSave();
      this.launchRun('islands', (sv.hero as HeroId) ?? this.player.hero);
      return;
    }
    this.openHeroPick('islands');
  }

  private onMenuIslandsNew(): void {
    if (this.screenState !== 'title') return;
    this.confirmThen('btn-islands-new', 'CONFIRM: ABANDON SAVED RUN?', () => {
      const sv = loadIslandSave();
      this.resetIslandRun(sv, 0);
      saveIslandSave(sv);
      this.islandSave = sv;
      this.openHeroPick('islands');
    });
  }

  private openIndex(): void {
    if (this.screenState !== 'title') return;
    soundManager.unlock();
    soundManager.play('ui_click', 0.7);
    this.ixTab = 0;
    this.frontEl('index-overlay')?.classList.add('show');
    this.renderIndex(true);
    this.v040.indexOpens++;
  }

  /** v0.4.1 full INDEX: 4 tabs (items / abilities & skins / enemies & bosses / achievements) + the summary bar. */
  private renderIndex(focusFirst: boolean): void {
    const sv = loadIslandSave();
    syncLocks(sv);
    const c = indexCompletion(sv);
    const sum = this.frontEl('index-summary');
    if (sum) sum.textContent = `RUNS ${sv.runs ?? 0} • DEEPEST ${sv.bestIsland ?? 0} • TINTED BEST +${sv.tintedBest ?? 0} • MASTERPIECES ${sv.masterpieceCount ?? 0} • META XP ${sv.metaXp ?? 0} • ${c.pct}% COMPLETE`;
    const tabs = this.frontEl('index-tabs');
    if (tabs) tabs.innerHTML = INDEX_TABS.map((t, i) => `<span class="${i === this.ixTab ? 'cur' : ''}" data-tab="${i}">${t}</span>`).join('');
    tabs?.querySelectorAll<HTMLElement>('[data-tab]').forEach((el) => el.addEventListener('click', () => { this.ixTab = Number(el.dataset.tab); this.renderIndex(true); }));
    const body = this.frontEl('index-body');
    if (body) {
      body.innerHTML = indexRows(sv, this.ixTab).map((r) => rowHtml(r)).join('');
      body.scrollTop = 0;
    }
    if (focusFirst) (body?.querySelector<HTMLButtonElement>('.mx-row') ?? this.frontEl('btn-index-back'))?.focus();
  }

  private switchTab(which: 'index' | 'meta', dir: number): void {
    if (which === 'index') {
      this.ixTab = (this.ixTab + (dir > 0 ? 1 : INDEX_TABS.length - 1)) % INDEX_TABS.length;
      this.renderIndex(true);
    } else {
      this.shopTab = (this.shopTab + (dir > 0 ? 1 : SHOP_TABS.length - 1)) % SHOP_TABS.length;
      this.renderMeta(true);
    }
    soundManager.play('menu_move', 0.6, dir * 60);
  }

  // ---- v0.4.1 WORKSHOP: spend Meta XP on permanent unlocks ----
  private openMeta(): void {
    if (this.screenState !== 'title') return;
    soundManager.unlock();
    soundManager.play('ui_click', 0.7);
    this.shopTab = 0;
    const msg = this.frontEl('meta-msg');
    if (msg) msg.textContent = '';
    this.frontEl('meta-overlay')?.classList.add('show');
    this.renderMeta(true);
  }

  private renderMeta(focusFirst: boolean, focusKey?: string): void {
    const sv = loadIslandSave();
    syncLocks(sv);
    const bal = this.frontEl('meta-bal');
    if (bal) bal.textContent = `META XP ${sv.metaXp ?? 0}`;
    const tabs = this.frontEl('meta-tabs');
    if (tabs) tabs.innerHTML = SHOP_TABS.map((t, i) => `<span class="${i === this.shopTab ? 'cur' : ''}" data-tab="${i}">${t.name}</span>`).join('');
    tabs?.querySelectorAll<HTMLElement>('[data-tab]').forEach((el) => el.addEventListener('click', () => { this.shopTab = Number(el.dataset.tab); this.renderMeta(true); }));
    const body = this.frontEl('meta-body');
    if (body) {
      const rows = shopRows(sv, SHOP_TABS[this.shopTab].id as ShopCat);
      body.innerHTML = rows.map((r) => rowHtml({ ...r, locked: false }, r.locked ? 'data-poor="1"' : '')).join('');
      body.querySelectorAll<HTMLButtonElement>('.mx-row').forEach((b) => b.addEventListener('click', () => this.buyMeta(b.dataset.key ?? '')));
    }
    const target = focusKey ? body?.querySelector<HTMLButtonElement>(`.mx-row[data-key="${focusKey}"]`) : null;
    if (target) target.focus();
    else if (focusFirst) (body?.querySelector<HTMLButtonElement>('.mx-row') ?? this.frontEl('btn-meta-back'))?.focus();
    const sub = this.frontEl('meta-sub');
    if (sub) sub.textContent = `META UNLOCKS • ${sv.metaXp ?? 0} XP`;
  }

  private buyMeta(id: string): boolean {
    const sv = loadIslandSave();
    const e = SHOP.find((x) => x.id === id);
    const msg = this.frontEl('meta-msg');
    if (!e) return false;
    const cost = shopCost(sv, e);
    if (cost === null) {
      if (msg) msg.textContent = `${e.name} IS ALREADY ${e.costs.length > 1 ? 'MAXED' : 'OWNED'}`;
      soundManager.play('ui_click', 0.4, -400);
      return false;
    }
    if (!buyShop(sv, id)) {
      if (msg) msg.textContent = `NEED ${cost} META XP (HAVE ${sv.metaXp ?? 0})`;
      soundManager.play('ui_click', 0.4, -400);
      return false;
    }
    saveIslandSave(sv);
    this.islandSave = sv;
    this.v041.buys.push(id);
    this.checkMetaAchievements(sv);
    if (msg) msg.textContent = e.cat === 'skins' ? `UNLOCKED ${e.name} — EQUIP IT IN THE CHARACTER SELECT LOADOUT` : e.cat === 'alts' ? `UNLOCKED ${e.name} — EQUIP IT (Y) IN THE LOADOUT` : e.cat === 'items' ? `${e.name} NOW DROPS FROM CHESTS` : `${e.name} RANK ${metaOf(sv).traits[e.id]}`;
    soundManager.play('shrine_bank', 0.8, 200);
    for (const h of HERO_ORDER) this.csStage?.setSkin(h, this.equippedSkin(h));
    this.renderMeta(false, id);
    this.refreshMenu();
    return true;
  }

  private closeSub(id: string, focus: string): void {
    this.frontEl(id)?.classList.remove('show');
    soundManager.play('ui_click', 0.6);
    this.frontEl(focus)?.focus();
  }

  private syncSettingsLabels(): void {
    const s = this.frontEl('btn-set-sound');
    if (s) s.textContent = `SOUND: ${soundManager.isMutedNow() ? 'OFF' : 'ON'}`;
    const q = this.frontEl('btn-set-quality');
    if (q) q.textContent = `QUALITY: ${this.decorQuality.toUpperCase()}`;
    const p = this.frontEl('btn-set-painterly');
    if (p) p.textContent = `PAINTERLY: ${this.painterlyPref ? 'ON' : 'OFF'}`;
  }

  private openSettings(): void {
    if (this.screenState !== 'title') return;
    soundManager.unlock();
    soundManager.play('ui_click', 0.7);
    this.syncSettingsLabels();
    this.frontEl('settings-overlay')?.classList.add('show');
    this.frontEl('btn-set-sound')?.focus();
  }

  private initFrontEnd(): void {
    this.csStage = new CharSelectStage(this.models);
    this.scene.add(this.csStage.group);
    for (const h of HERO_ORDER) this.csStage.setSkin(h, this.equippedSkin(h));
    Enemy3D.damageSink = (n) => {
      if (this.screenState === 'playing') this.runStats.dmg += n;
    };
    const on = (id: string, f: () => void) => this.frontEl(id)?.addEventListener('click', f);
    on('btn-intro', () => this.leaveIntro());
    on('btn-studio', () => this.leaveStudio(true));
    this.frontEl('studio-overlay')?.addEventListener('pointerdown', () => this.leaveStudio(true));
    this.titleFx = new TitleBackdrop();
    this.scene.add(this.titleFx.group);
    on('btn-islands', () => this.onMenuIslands());
    on('btn-islands-new', () => this.onMenuIslandsNew());
    on('btn-index', () => this.openIndex());
    on('btn-index-back', () => this.closeSub('index-overlay', 'btn-index'));
    on('btn-meta', () => this.openMeta());
    on('btn-meta-back', () => this.closeSub('meta-overlay', 'btn-meta'));
    this.frontEl('index-overlay')?.addEventListener('padtab', (ev) => this.switchTab('index', (ev as CustomEvent).detail?.dir ?? 1));
    this.frontEl('meta-overlay')?.addEventListener('padtab', (ev) => this.switchTab('meta', (ev as CustomEvent).detail?.dir ?? 1));
    syncLocks(this.islandSave);
    on('btn-settings', () => this.openSettings());
    on('btn-settings-back', () => this.closeSub('settings-overlay', 'btn-settings'));
    on('btn-set-sound', () => {
      soundManager.unlock();
      soundManager.toggleMute();
      this.syncSettingsLabels();
    });
    on('btn-set-quality', () => {
      this.cycleDecorQuality();
      this.syncSettingsLabels();
    });
    on('btn-set-painterly', () => {
      this.togglePainterly();
      this.syncSettingsLabels();
    });
    on('btn-set-wipe', () => this.confirmThen('btn-set-wipe', 'CONFIRM: ERASE EVERYTHING?', () => {
      this.wipeAllSaveData();
      this.frontEl('settings-overlay')?.classList.remove('show');
      this.setTitleView('menu');
    }));
    on('btn-death-exit', () => this.exitDeath());
    on('btn-hero-swordsman', () => this.csClickHero('swordsman'));
    on('btn-hero-gunslinger', () => this.csClickHero('gunslinger'));
    on('btn-cs-confirm', () => this.csConfirm());
    on('btn-cs-back', () => this.csBack());
    const w = window as unknown as { __cwSkipStudio?: boolean };
    this.setTitleView(w.__cwSkipStudio || /[?&]nostudio/.test(window.location.search) ? 'intro' : 'studio');
  }

  private static readonly STUDIO_MS = 3100;
  private static readonly STUDIO_FADE_OUT_AT = 2600;
  private studioTimers: number[] = [0, 0];
  private studioAt = 0;
  private titleFx: TitleBackdrop | null = null;

  /** v0.4.2: studio splash -> CHROMAWAKE start screen (skip = a button / key / click; auto = the ~3 s timer). */
  private leaveStudio(skip: boolean): void {
    if (this.screenState !== 'title' || this.titleView !== 'studio') return;
    if (skip) this.v042.studioSkipped++;
    else this.v042.studioAuto++;
    this.setTitleView('intro');
  }

  private leaveIntro(): void {
    if (this.screenState !== 'title' || this.titleView !== 'intro') return;
    soundManager.unlock();
    soundManager.play('ui_click', 0.8);
    this.setTitleView('menu');
  }

  /** Mode picked: open the reflecting-pool character select (replaces the v0.3.9 modal chooser). */
  public openHeroPick(mode: 'islands' | 'arena'): void {
    if (this.screenState !== 'title') return;
    soundManager.unlock();
    soundManager.play('ui_click', 0.7);
    this.frontEl('index-overlay')?.classList.remove('show');
    this.frontEl('meta-overlay')?.classList.remove('show');
    this.frontEl('settings-overlay')?.classList.remove('show');
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.csMode = mode;
    this.csHero = this.player.hero;
    this.csRow = 0;
    this.csMsg = '';
    this.setTitleView('select');
    this.v040.selectOpens++;
  }

  private moveHeroPick(dir: number): void {
    const i = HERO_ORDER.indexOf(this.csHero);
    this.csHero = HERO_ORDER[(i + (dir > 0 ? 1 : HERO_ORDER.length - 1)) % HERO_ORDER.length];
    soundManager.play('menu_move', 0.6, dir * 60);
    this.renderCharSelect();
  }

  private csClickHero(h: HeroId): void {
    if (this.titleView === 'select') {
      if (this.csHero === h) this.csConfirm();
      else {
        this.csHero = h;
        this.renderCharSelect();
      }
    } else if (this.titleView === 'loadout' && this.csHero !== h) {
      this.csHero = h;
      this.setTitleView('select');
    }
  }

  private closeHeroPick(): void {
    if (this.titleView === 'select' || this.titleView === 'loadout') this.setTitleView('menu');
  }

  private csConfirm(): void {
    if (this.titleView === 'select') {
      soundManager.play('menu_confirm', 0.7);
      const h = this.csHero;
      this.csSkinCur[h] = Math.max(0, SKINS[h].findIndex((s) => s.id === this.equippedSkin(h).id));
      this.csAltCur[h] = Math.max(0, ALTS[h].findIndex((s) => s.id === this.equippedAlt(h).id));
      this.csRow = 0;
      this.csMsg = '';
      this.setTitleView('loadout');
      return;
    }
    if (this.titleView !== 'loadout') return;
    const h = this.csHero;
    const skin = SKINS[h][this.csSkinCur[h]];
    const alt = ALTS[h][this.csAltCur[h]];
    if (skin.locked || alt.locked) {
      this.csMsg = `${skin.locked ? skin.name : alt.name} IS LOCKED — BUY IT IN THE WORKSHOP (MAIN MENU)`;
      soundManager.play('ui_click', 0.6, -500);
      this.renderCharSelect();
      return;
    }
    Game3D.savePick(`chromawake.skin.${h}`, skin.id);
    Game3D.savePick(`chromawake.alt.${h}`, alt.id);
    this.launchRun(this.csMode, h);
  }

  private csBack(): void {
    soundManager.play('ui_click', 0.6, -200);
    if (this.titleView === 'loadout') {
      // restore the stage preview to the equipped skin
      this.csStage?.setSkin(this.csHero, this.equippedSkin(this.csHero));
      this.setTitleView('select');
    } else if (this.titleView === 'select') {
      this.setTitleView('menu');
      this.frontEl(this.csMode === 'arena' ? 'btn-start' : 'btn-islands')?.focus();
    }
  }

  private csLoadoutMove(dRow: number, dCol: number): void {
    const h = this.csHero;
    if (dRow) this.csRow = (this.csRow + dRow + 2) % 2;
    if (dCol) {
      if (this.csRow === 0) {
        this.csSkinCur[h] = (this.csSkinCur[h] + dCol + SKINS[h].length) % SKINS[h].length;
        this.csStage?.setSkin(h, SKINS[h][this.csSkinCur[h]]);
      } else this.csAltCur[h] = (this.csAltCur[h] + dCol + ALTS[h].length) % ALTS[h].length;
    }
    this.csMsg = '';
    soundManager.play('menu_move', 0.6, (dRow || dCol) * 60);
    this.renderCharSelect();
  }

  private renderCharSelect(): void {
    const h = this.csHero;
    const sh = SHEETS[h];
    const root = this.frontEl('hero-overlay');
    if (!root) return;
    root.style.setProperty('--hc', sh.color);
    for (const k of HERO_ORDER) this.frontEl(`btn-hero-${k}`)?.classList.toggle('on', k === h);
    const set = (id: string, v: string, html = false) => {
      const el = this.frontEl(id);
      if (el) html ? (el.innerHTML = v) : (el.textContent = v);
    };
    set('cs-mode', this.csMode === 'arena' ? 'ARENA' : 'ISLANDS • NEW RUN');
    set('cs-name', sh.name);
    set('cs-title', sh.title);
    const alt = this.equippedAlt(h);
    set('cs-abil', sh.abilities.map((a) => `<div><span class="slot">${a.slot}</span><span class="nm">${a.slot === 'ALT' ? alt.name : a.name}</span> — ${a.slot === 'ALT' ? alt.desc : a.desc}</div>`).join(''), true);
    set('cs-story', sh.backstory);
    const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
    const eqSkin = this.equippedSkin(h).id;
    set('cs-skins', SKINS[h].map((s, i) => `<button type="button" class="cs-chip${i === this.csSkinCur[h] ? ' cur' : ''}${s.id === eqSkin ? ' eq' : ''}${s.locked ? ' locked' : ''}" data-skin="${i}"><span class="sw" style="background:${hex(h === 'swordsman' && s.tint === 0xffffff ? s.accent : s.tint)}"></span>${s.locked ? '🔒 ' : ''}${s.name}</button>`).join(''), true);
    const eqAlt = alt.id;
    set('cs-alts', ALTS[h].map((a, i) => `<button type="button" class="cs-chip${i === this.csAltCur[h] ? ' cur' : ''}${a.id === eqAlt ? ' eq' : ''}${a.locked ? ' locked' : ''}" data-alt="${i}">${a.locked ? '🔒 ' : ''}${a.name}</button>`).join(''), true);
    root.querySelectorAll<HTMLElement>('.cs-row').forEach((r) => r.classList.toggle('sel', this.titleView === 'loadout' && Number(r.dataset.row) === this.csRow));
    root.querySelectorAll<HTMLButtonElement>('[data-skin]').forEach((b) => b.addEventListener('click', () => { this.csRow = 0; this.csSkinCur[h] = Number(b.dataset.skin); this.csStage?.setSkin(h, SKINS[h][this.csSkinCur[h]]); this.csMsg = ''; this.renderCharSelect(); }));
    root.querySelectorAll<HTMLButtonElement>('[data-alt]').forEach((b) => b.addEventListener('click', () => { this.csRow = 1; this.csAltCur[h] = Number(b.dataset.alt); this.csMsg = ''; this.renderCharSelect(); }));
    const curSkin = SKINS[h][this.csSkinCur[h]];
    const curAlt = ALTS[h][this.csAltCur[h]];
    const info = this.csMsg || (this.csRow === 0 ? `${curSkin.name}: ${curSkin.note}` : `${curAlt.name}: ${curAlt.desc}`);
    set('cs-lock', info);
    set('btn-cs-confirm', this.titleView === 'loadout' ? 'A START' : 'A CHOOSE');
    set('cs-hint', this.titleView === 'loadout' ? '▲▼ ROW  •  ◀ ▶ CHANGE  •  A START  •  B BACK' : '◀ ▶ CHOOSE PAINTER  •  A CONFIRM  •  B BACK');
  }

  /** Start a mode with a hero: equipped skin + alt applied to the real body. */
  private launchRun(mode: 'islands' | 'arena', h: HeroId): void {
    syncLocks(loadIslandSave());
    this.setHero(h);
    applySkin(this.player.model, h, this.equippedSkin(h));
    this.setTitleView('menu');
    this.frontEl('title-overlay')?.classList.remove('show');
    this.hud.menuVisible = true;
    this.v040.launches.push(`${mode}:${h}:${this.equippedSkin(h).id}:${this.equippedAlt(h).id}`);
    if (mode === 'islands') this.loadIslands();
    else this.startGame();
  }

  public pickHero(k: number): void {
    if (this.titleView !== 'select' && this.titleView !== 'loadout') return;
    this.launchRun(this.csMode, k === 1 ? 'gunslinger' : 'swordsman');
  }

  /** Title-state input for the v0.4.0 views (pad edges are only left for us when no DOM overlay is up). */
  private stepFrontEnd(dt: number): void {
    const k = (c: string) => this.consumeJustPressed(c);
    if (this.titleView === 'studio') {
      if (this.keysJustPressed.size > 0 || this.pad.consume('a') || this.pad.consume('b') || this.pad.consume('x') || this.pad.consume('y') || this.pad.consume('start')) this.leaveStudio(true);
      this.titleFx?.update(dt, this.simTime);
      return;
    }
    if (this.titleView === 'intro' || this.titleView === 'menu') this.titleFx?.update(dt, this.simTime);
    if (this.titleView === 'intro') {
      if (this.keysJustPressed.size > 0 || this.pad.consume('a') || this.pad.consume('b') || this.pad.consume('x') || this.pad.consume('y') || this.pad.consume('start')) this.leaveIntro();
      return;
    }
    if (this.titleView === 'select' || this.titleView === 'loadout') {
      this.csStage?.update(this.simTime, this.csHero, dt);
      const L = this.pad.consume('left') || k('ArrowLeft') || k('KeyA');
      const R = this.pad.consume('right') || k('ArrowRight') || k('KeyD');
      const U = this.pad.consume('up') || k('ArrowUp') || k('KeyW');
      const Dn = this.pad.consume('down') || k('ArrowDown') || k('KeyS');
      const A = this.pad.consume('a') || this.pad.consume('start') || k('Enter') || k('Space');
      const B = this.pad.consume('b') || k('Escape') || k('Backspace');
      if (this.titleView === 'select') {
        if (L) this.moveHeroPick(-1);
        else if (R) this.moveHeroPick(1);
      } else if (L || R || U || Dn) this.csLoadoutMove(U ? -1 : Dn ? 1 : 0, L ? -1 : R ? 1 : 0);
      if (A) this.csConfirm();
      else if (B) this.csBack();
      this.pad.clearEdges();
      return;
    }
    if (this.titleView === 'menu' && (k('Enter') || k('Space')) && !(document.activeElement instanceof HTMLButtonElement)) this.onMenuIslands();
  }

  /** Death: the run is already reset (islands save / arena loot); show the splash until EXIT. */
  private enterDeath(mode: 'islands' | 'arena', items: Record<string, number>, meta: number): void {
    this.flushMeta();
    const r = this.runStats;
    if (mode === 'islands') r.tinted = Math.max(r.tinted, this.v040.tintedAtDeath);
    const mm = Math.floor(r.time / 60);
    const ss = Math.floor(r.time % 60);
    const list = Object.entries(items).filter(([, n]) => n > 0).map(([id, n]) => {
      const d = itemDef(id);
      return { id, name: d?.name ?? id, n, glyph: d?.glyph ?? '??' };
    });
    const cause = this.lastHitBy === 'void' ? 'Fell into the Void' : this.lastHitBy ? `Slain by ${this.lastHitBy}` : 'Slain';
    this.deathInfo = {
      mode, at: performance.now(), cause, meta, items: list,
      stats: {
        kills: r.kills, bosses: r.bosses, damage: Math.round(r.dmg), distance: Math.round(r.dist), combo: this.maxCombo, time: `${mm}:${String(ss).padStart(2, '0')}`, timeSecs: Math.round(r.time),
        deepest: mode === 'islands' ? `ISLAND ${r.deepest}` : `WAVE ${Math.max(r.deepest, this.wave)}`, tinted: mode === 'islands' ? r.tinted : 0, items: list.reduce((a, b) => a + b.n, 0),
      },
    };
    this.screenState = 'dead';
    this.paused = false;
    this.player.cancelDashCharge();
    setTouchControls(false);
    this.cancelRecallAudio(false);
    const s = this.deathInfo.stats;
    const set = (id: string, v: string) => {
      const el = this.frontEl(id);
      if (el) el.innerHTML = v;
    };
    set('death-cause', cause.toUpperCase().startsWith('SLAIN BY') ? `Slain by <span style="color:#FF5A66">${this.lastHitBy}</span>` : cause);
    const row = (k: string, v: string | number) => `<div><span>${k}</span><b>${v}</b></div>`;
    set('death-stats', [
      row('KILLS', s.kills), row('BOSSES KILLED', s.bosses), row('DAMAGE DEALT', Number(s.damage).toLocaleString('en-US')), row('DISTANCE', `${s.distance} m`),
      row('HIGHEST COMBO', `${s.combo}x`), row('RUN TIME', s.time), row('DEEPEST', s.deepest), row('TINTED', mode === 'islands' ? `+${s.tinted}` : '—'),
    ].join(''));
    set('death-items', list.length ? `<span style="background:none;color:#C8C4BC">ITEMS ${s.items}:</span>` + list.map((it) => `<span title="${it.name}">${it.glyph} ${it.name}${it.n > 1 ? ` x${it.n}` : ''}</span>`).join('') : '<span style="background:none;color:#9f998f">ITEMS 0: none collected</span>');
    set('death-meta', `+${meta} META XP BANKED`);
    this.frontEl('death-overlay')?.classList.add('show');
    this.frontEl('btn-death-exit')?.focus();
    soundManager.play('pit_fall', 0.7, -400);
    this.v040.deaths++;
  }

  private exitDeath(): void {
    if (this.screenState !== 'dead' || !this.deathInfo) return;
    if (performance.now() - this.deathInfo.at < 900 && !this.v040.noGrace) return; // no accidental dismiss from a combat mash
    const mode = this.deathInfo.mode;
    this.frontEl('death-overlay')?.classList.remove('show');
    this.deathExits++;
    this.leaveMode();
    this.player.hp = this.player.maxHp;
    this.openHeroPick(mode);
  }

  private saveWipes = 0;

  private currentIslandIndex(): number {
    return this.islands ? Math.max(0, this.islands.indexAtX(this.player.x)) : 0;
  }

  private islandDeath(): void {
    const lost = this.carriedXp;
    const heldItems = { ...this.islandSave.items } as Record<string, number>;
    const metaGain = Math.round(this.islandSave.banked * (1 + traitVal(this.islandSave, 'patronage')));
    this.runStats.deepest = Math.max(this.runStats.deepest, this.currentIslandIndex());
    this.v040.tintedAtDeath = this.islandSave.tinted;
    this.cancelRecallAudio(false);
    this.carriedXp = 0;
    this.islandDeaths += 1;
    // v0.3.0: relics (items) and buffs last until death; banking keeps them.
    const relics = Object.values(this.islandSave.items).reduce((a, b) => a + b, 0);
    this.islandSave.items = {};
    this.islandSave.buffs = [];
    // v0.3.11: death ends the run - the upgrade tree, home and routes reset too (meta stays; see resetIslandRun).
    const deepest = this.currentIslandIndex();
    this.resetIslandRun(this.islandSave, deepest);
    this.runsStarted++;
    this.resetItemRuntime();
    saveIslandSave(this.islandSave);
    this.applyUpgradeState(true);
    this.missiles.clear();
    this.trailPts = [];
    if (relics > 0) this.pendingBanners.push({ at: this.simTime + 2.3, title: 'RELICS LOST', label: `${relics} ITEM${relics > 1 ? 'S' : ''} SCATTERED`, ms: 1600 });
    if (this.deathSplashOn) {
      // v0.4.0: the run is over and already reset in the save; the splash stays until EXIT, which goes to character select.
      this.pendingBanners = [];
      this.enterDeath('islands', heldItems, metaGain);
      return;
    }
    this.player.hp = this.player.maxHp;
    this.loadIslands();
    this.applyUpgradeState(true);
    this.player.invulnTimer = 1.5;
    this.hud.showBanner('YOU FELL', `RUN OVER • NEW RUN FROM ISLAND 1${lost > 0 ? ` • ${lost} CARRIED XP LOST` : ''}`, 2600);
  }

  /**
   * Bigger paint bloom for a MASTERPIECE. The burst is 9 blooms:
   *   1 huge centre splash (masterpieceBurst) + 7 ring blooms around the boss (masterpieceBurst) + the standard kill bloom that
   *   onKillEnemy always spawns at the boss's position right after (a second centre splash). Andy's sting has 9 sparkle pings, one per bloom.
   */
  private masterpieceBurst(x: number, z: number, y: number): void {
    this.bloom.spawn(x, this.groundFor(x, z, y), z, 6.5, this.vib.splashColor(0.5), 1);
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + 0.4;
      const bx = x + Math.cos(a) * 3.1;
      const bz = z + Math.sin(a) * 3.1;
      this.bloom.spawn(bx, this.groundFor(bx, bz, y), bz, 2.6 + (k % 3) * 0.4, this.vib.splashColor(k / 7), 1);
    }
  }

  // ------------------------------------------------------------------------------------------------ v0.3.7
  private debugForceBuffer: boolean | null = null;

  private v037log(tag: string): void {
    this.v037.log.push(tag);
    if (this.v037.log.length > 400) this.v037.log.shift();
  }

  /** Route of the band island i sits in (chosen at the boss that founded it; 'normal' before the first boss / when unchosen). */
  private routeFor(i: number): RouteKind {
    if (this.mode !== 'islands' || i % BOSS_EVERY === 0 || i <= 0) return 'normal';
    return this.islandSave.routes[String(bandStart(i, BOSS_EVERY))] ?? 'normal';
  }

  private routeModsFor(i: number) {
    return routeMods(this.routeFor(i), i, bandStart(i, BOSS_EVERY));
  }

  /** TINTED: +25% HP / damage / XP per level, hue-shifted (material colour only). */
  private applyTinted(e: Enemy3D, keepColour = false): void {
    const l = this.mode === 'islands' ? this.islandSave.tinted : 0;
    if (l <= 0) return;
    e.maxHp = Math.round(e.maxHp * tintedHpMult(l));
    e.hp = e.maxHp;
    e.damage = e.damage * tintedDmgMult(l);
    e.baseAttackRate *= tintedCadence(l); // v0.3.11: TINTED foes attack more often instead of soaking more
    e.baseSpeedMult *= 1 + 0.03 * l;
    e.xpValue = Math.round(e.xpValue * tintedXpMult(l));
    if (!keepColour) {
      e.colorShift = new THREE.Color().setHSL(tintedHue(l), 0.9, 0.55);
      e.colorShiftAmt = 0.6;
    }
    e.mem.tinted = l;
  }

  private brainCtx(tempo: number): BrainCtx {
    if (!this.bossFx) this.bossFx = new BossFx(this.scene);
    return {
      fx: this.bossFx,
      tempo,
      hit: (e, x, z, r, maxY = 2.2) => {
        const p = this.player;
        if (Math.hypot(p.x - x, p.z - z) > r + PLAYER_CONFIG.radius || p.y - e.baseY > maxY) return false;
        const k = Math.max(0.01, Math.hypot(p.x - e.x, p.z - e.z));
        const hp0 = p.hp;
        this.enemyHitsPlayer(e, (p.x - e.x) / k, (p.z - e.z) / k);
        this.v037log(`hit:${e.role}:${hp0 - p.hp}`);
        return true;
      },
      summon: (e, n) => {
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2 + this.simTime;
          this.debugSpawn('ash_porter', e.x + Math.cos(a) * 3, e.z + Math.sin(a) * 3);
          const add = this.enemies[this.enemies.length - 1];
          add.baseY = e.baseY;
          add.confine = e.confine;
          add.islandIndex = e.islandIndex;
          add.damage = Math.max(1, Math.round(e.damage - 1));
          add.xpValue = 2;
          add.mem.owner = e.id;
          add.colorShift = new THREE.Color(0x2b7a78);
          add.colorShiftAmt = 0.5;
          this.applyTinted(add, true);
        }
      },
      addsAlive: (e) => this.enemies.filter((q) => q.alive && q.mem.owner === e.id).length,
      shake: (a, t) => this.triggerShake(t, a),
      log: (tag) => this.v037log(tag),
    };
  }

  /** VARNISHER: fragile rope-wight body, cyan, kites away and shields up to 3 nearby foes (-60% damage taken). */
  private makeBuffer(e: Enemy3D, hpScale: number): void {
    e.role = 'buffer';
    e.maxHp = Math.round(BUFFER.hpBase * hpScale);
    e.hp = e.maxHp;
    e.xpValue = Math.round(BUFFER.xp * Math.max(1, hpScale));
    e.brain = bufferBrain();
    e.colorShift = new THREE.Color(0x66e0ff);
    e.colorShiftAmt = 0.7;
    if (!this.bossFx) this.bossFx = new BossFx(this.scene);
    this.v037log('buffer:spawn');
  }

  private spawnRouteChests(i: number, mods: ReturnType<typeof routeMods>): void {
    if (!this.decor || !this.islands) return;
    const isl = this.islands.get(i);
    const zc = (isl.corridor.minZ + isl.corridor.maxZ) / 2;
    const want: ('free' | 'large')[] = [];
    for (let k = 0; k < mods.freeChests; k++) want.push('free');
    if (mods.legendaryChest) want.push('large');
    let placed = 0;
    for (let k = 0; k < want.length; k++) {
      const id = `${i}:route:${k}`;
      if (this.v037.routeChests.has(id)) continue;
      for (let tries = 0; tries < 8; tries++) {
        const x = isl.combat.minX + ((isl.combat.maxX - isl.combat.minX) * (0.3 + 0.2 * k + 0.07 * tries)) % (isl.combat.maxX - isl.combat.minX);
        const z = zc + (k % 2 ? 1.6 : -1.6);
        if (Math.abs(this.groundFor(x, z, isl.top + 0.5) - isl.top) > 0.05) continue;
        const kind = want[k];
        this.decor.addRuntimePickup({ id, kind: 'loot', loot: kind === 'large' ? 'large' : 'free', rarity: kind === 'large' ? 'legendary' : rollRarity('free', this.stats.luck, Math.random), x, y: isl.top, z, baseXp: 0 }, i);
        this.v037.routeChests.add(id);
        placed++;
        break;
      }
    }
    if (placed) this.v037log(`routechest:${i}:${placed}`);
  }

  private elevatorLit(): boolean {
    const el = this.elevator;
    return !!el && this.islandSave.litElevators.includes(el.island) && !this.islandSave.riddenElevators.includes(el.island);
  }

  /** The elevator sits on every milestone-boss island: dark until that boss died at MASTERPIECE. */
  private syncElevator(c: number): void {
    const chain = this.islands;
    if (!chain) return;
    const b = c % BOSS_EVERY === 0 && c > 0 ? c : -1;
    if (b < 0) {
      if (this.elevator) this.elevator.group.visible = false;
      return;
    }
    if (!this.elevator) {
      const group = new THREE.Group();
      const padMat = new THREE.MeshBasicMaterial({ color: 0x3a3632, toneMapped: false });
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.45, 0.3, 20), padMat);
      pad.position.y = 0.15;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 9, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd76a, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      beam.position.y = 4.6;
      group.add(pad, beam);
      group.name = 'v037elevator';
      this.scene.add(group);
      this.elevator = { group, beam, padMat, island: b, x: 0, z: 0, y: 0 };
    }
    const el = this.elevator;
    const isl = chain.get(b);
    el.island = b;
    el.x = isl.center.x - 6;
    el.z = isl.center.z - 5;
    el.y = isl.top;
    el.group.position.set(el.x, el.y, el.z);
    el.group.visible = true;
    const lit = this.elevatorLit();
    el.beam.visible = lit;
    el.padMat.color.setHex(lit ? 0xffd76a : 0x3a3632);
  }

  private rideElevator(): void {
    const sv = this.islandSave;
    const el = this.elevator!;
    sv.riddenElevators.push(el.island);
    sv.tinted += 1;
    sv.tintedBest = Math.max(sv.tintedBest, sv.tinted);
    saveIslandSave(sv);
    this.v037.rides++;
    this.v037log(`ride:${sv.tinted}`);
    // v0.3.8: a real ride - the lit platform rises with the hero and the camera follows, then fades into the Tinted island.
    this.ride = { t: 0, y0: el.y, faded: false, level: sv.tinted };
    this.player.cancelDashCharge();
    this.player.respawnAt(el.x, el.y, el.z);
    this.player.invulnTimer = 99;
    soundManager.play('recall_teleport', 0.7);
    this.v037.elevatorReady = false;
    this.islandsHud.setPrompt(null);
    this.islandsHud.setBoss(null);
  }

  /** v0.3.8 elevator ride: 0-1.9 s rise, 1.9-2.2 s fade out, teleport, 2.2-2.6 s fade in. A / B / Space / pad press skips to the fade. */
  private ride: { t: number; y0: number; faded: boolean; level: number } | null = null;
  private static readonly RIDE_RISE = 1.9;
  private static readonly RIDE_OUT = 2.2;
  private static readonly RIDE_END = 2.6;
  private static readonly RIDE_HEIGHT = 14;

  private fadeTo(o: number): void {
    if (!this.fadeEl) this.startFade();
    this.fadeT = 0;
    this.fadeEl!.style.opacity = o.toFixed(3);
  }

  private updateRide(dt: number, skip: boolean): void {
    const r = this.ride!;
    if (skip && r.t < Game3D.RIDE_RISE) r.t = Game3D.RIDE_RISE;
    r.t += dt;
    const el = this.elevator;
    const p = this.player;
    if (r.t < Game3D.RIDE_RISE) {
      const k = r.t / Game3D.RIDE_RISE;
      const e = k * k * (3 - 2 * k); // smooth start and stop
      const y = r.y0 + Game3D.RIDE_HEIGHT * e;
      if (el) {
        el.group.position.y = y;
      }
      p.x = el ? el.x : p.x;
      p.z = el ? el.z : p.z;
      p.y = y;
      p.vy = 0;
      p.invulnTimer = 99;
      p.group.position.set(p.x, p.y, p.z); // player.update is skipped during the ride, so move the model here
      this.camTarget.set(p.x, y + 0.8, p.z);
      this.fadeTo(0);
    } else if (r.t < Game3D.RIDE_OUT) {
      p.y = r.y0 + Game3D.RIDE_HEIGHT;
      p.vy = 0;
      p.group.position.set(p.x, p.y, p.z);
      this.fadeTo(Math.min(0.95, (0.95 * (r.t - Game3D.RIDE_RISE)) / (Game3D.RIDE_OUT - Game3D.RIDE_RISE)));
    } else {
      if (!r.faded) {
        r.faded = true;
        if (el) el.group.position.y = r.y0;
        this.finishRide();
      }
      this.fadeT = 0;
      this.fadeTo(0.95 * Math.max(0, 1 - (r.t - Game3D.RIDE_OUT) / (Game3D.RIDE_END - Game3D.RIDE_OUT)));
      if (r.t >= Game3D.RIDE_END) {
        this.ride = null;
        this.fadeTo(0);
        p.invulnTimer = 1.0;
      }
    }
  }

  private finishRide(): void {
    const sv = this.islandSave;
    const el = this.elevator!;
    this.v037log(`ride:land`);
    // Up and over: land on the next island (the band above), now TINTED.
    const nx = el.island + 1;
    const isl = this.islands!.get(nx);
    const x = isl.main.minX + 1.5;
    const z = isl.linkIn ? isl.linkIn.laneZ : isl.center.z;
    this.updateIslandWindow(x, true);
    this.player.respawnAt(x, isl.top, z);
    this.camTarget.set(x, isl.top + 0.8, z);
    this.player.invulnTimer = Math.max(this.player.invulnTimer, 1.0);
    const l = sv.tinted;
    this.hud.showBanner(`TINTED +${l}`, `FOES HIT +${Math.round(TINT.dmgPer * 100 * l)}% HARDER, ATTACK +${Math.round(TINT.cadencePer * 100 * l)}% FASTER, +${TINT.extraShotsPer * l} SHOTS PER PATTERN • +${Math.round(TINT.xpPer * 100 * l)}% XP`, 3200, '#D946EF');
    soundManager.play('recall_teleport', 0.9);
    this.triggerShake(0.3, 0.4);
  }

  private ensureV037Dom(): void {
    if (this.tintChip) return;
    const chip = document.createElement('div');
    chip.id = 'tint-chip';
    chip.style.cssText = 'display:none;margin-top:3px;font:700 10px/1 sans-serif;letter-spacing:0.12em;color:#fff;background:#D946EF;border:1px solid #000;padding:2px 5px;width:max-content;margin-left:auto;';
    (document.getElementById('hud-vibrance') ?? document.body).appendChild(chip);
    this.tintChip = chip;
    const fork = document.createElement('div');
    fork.id = 'fork-card';
    fork.style.cssText = 'display:none;position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:60;background:rgba(20,18,16,0.92);border:2px solid #000;padding:8px;max-width:92vw;font-family:sans-serif;color:#f4f1ea;text-align:center;';
    (document.getElementById('hud') ?? document.body).appendChild(fork);
    this.forkEl = fork;
  }

  private openFork(b: number): void {
    this.ensureV037Dom();
    this.v037.forkOpen = true;
    this.islandsHud.setBoss(null); // v0.3.8: never leave a stale boss bar under the route card
    this.v037.forkFor = b;
    this.v037.forkOpts = forkOptions(this.islandSave.seed, b);
    this.v037.forkSel = 0;
    this.player.cancelDashCharge();
    this.renderFork();
    this.v037log(`fork:${b}:${this.v037.forkOpts.join(',')}`);
  }

  private renderFork(): void {
    const el = this.forkEl!;
    const cards = this.v037.forkOpts
      .map((k, n) => {
        const r = ROUTES[k as Exclude<RouteKind, 'normal'>];
        const sel = n === this.v037.forkSel;
        return `<div data-route="${k}" class="fork-opt${sel ? ' sel' : ''}" style="display:inline-block;vertical-align:top;width:min(150px,27vw);margin:3px;padding:6px 5px;border:2px solid ${sel ? '#fff' : '#000'};background:${sel ? r.color : '#2a2724'};color:${sel ? '#111' : r.color};"><div style="font-weight:800;font-size:12px;letter-spacing:0.08em">${r.name}</div><div style="font-size:9px;margin-top:4px;line-height:1.25">${r.tag}</div></div>`;
      })
      .join('');
    el.innerHTML = `<div style="font-size:11px;letter-spacing:0.2em;margin-bottom:4px">CHOOSE YOUR ROUTE • ISLANDS ${this.v037.forkFor + 1}–${this.v037.forkFor + BOSS_EVERY - 1}</div>${cards}<div style="font-size:9px;opacity:0.75;margin-top:4px">◀ ▶ PICK • A CONFIRM</div>`;
    el.style.display = 'block';
  }

  private forkInput(): void {
    const dp = this.pad.dpadAxis();
    const sx = this.pad.left.mag > 0.6 ? Math.sign(this.pad.left.x) : 0;
    const dir = dp.x !== 0 ? Math.sign(dp.x) : sx;
    const left = this.consumeJustPressed('ArrowLeft') || this.consumeJustPressed('KeyA');
    const right = this.consumeJustPressed('ArrowRight') || this.consumeJustPressed('KeyD');
    const step = left ? -1 : right ? 1 : 0;
    const n = this.v037.forkOpts.length;
    if (dir === 0) this.v037.forkSel = this.v037.forkSel; // edge-detect the pad below
    const held = dir !== 0;
    if (held && !this.forkHeld) this.v037.forkSel = (this.v037.forkSel + dir + n) % n;
    this.forkHeld = held;
    if (step) this.v037.forkSel = (this.v037.forkSel + step + n) % n;
    if (step || held) this.renderFork();
    if (this.pad.consume('a') || this.consumeJustPressed('Enter') || this.consumeJustPressed('Space')) this.pickFork(this.v037.forkSel);
  }
  private forkHeld = false;
  private elevatorReadyAt = -99;

  private pickFork(k: number): void {
    const route = this.v037.forkOpts[k];
    this.islandSave.routes[String(this.v037.forkFor)] = route;
    saveIslandSave(this.islandSave);
    this.v037.forkOpen = false;
    if (this.forkEl) this.forkEl.style.display = 'none';
    const r = ROUTES[route as Exclude<RouteKind, 'normal'>];
    this.hud.showBanner(r.name, r.tag, 2200, r.color);
    soundManager.play('ui_click', 0.8);
    this.v037log(`pick:${this.v037.forkFor}:${route}`);
    this.dashPrevHeld = true;
  }

  private updateV037Islands(_dt: number): void {
    const c = this.curIsland;
    const sv = this.islandSave;
    // Fork card: after the boss banners, or at home if an older save never chose (migration).
    if (!this.v037.forkOpen && this.v037.forkAt > 0 && this.simTime >= this.v037.forkAt) {
      this.v037.forkAt = -1;
      if (!sv.routes[String(sv.homeIndex)]) this.openFork(sv.homeIndex);
    }
    if (!this.v037.forkOpen && this.v037.forkAt < 0 && sv.homeIndex > 0 && !sv.routes[String(sv.homeIndex)] && c === sv.homeIndex && !this.enemies.some((e) => e.isBoss && e.alive)) this.v037.forkAt = this.simTime + 1.0;
    this.syncElevator(c);
    const el = this.elevator;
    const p = this.player;
    const readyNow = !!el && el.group.visible && this.elevatorLit() && !this.enemies.some((e) => e.isBoss && e.alive) && p.grounded && Math.hypot(p.x - el.x, p.z - el.z) < 1.4 && Math.abs(p.y - el.y) < 0.6;
    // Latched for 0.3 s so a press that lands on an airborne / hit-stop frame still counts.
    if (readyNow) this.elevatorReadyAt = this.simTime;
    this.v037.elevatorReady = readyNow || (!!el && this.elevatorLit() && this.simTime - this.elevatorReadyAt < 0.3 && Math.hypot(p.x - el.x, p.z - el.z) < 1.6);
    if (this.v037.elevatorPress) {
      this.v037.elevatorPress = false;
      if (this.v037.elevatorReady) this.rideElevator();
    }
    // Wayside shrine crystal on SHRINE ISLES stops.
    const way = c !== sv.homeIndex && this.routeModsFor(c).shrine;
    if (way && !this.wayShrine) {
      this.wayShrine = new THREE.Mesh(new THREE.OctahedronGeometry(0.7, 0), new THREE.MeshBasicMaterial({ color: 0x8fd6c8, toneMapped: false }));
      this.wayShrine.name = 'v037shrine';
      this.scene.add(this.wayShrine);
    }
    if (this.wayShrine) {
      this.wayShrine.visible = way;
      if (way) {
        const isl = this.islands!.get(c);
        this.wayShrine.position.set(isl.center.x, isl.top + 1.6 + Math.sin(this.simTime * 2) * 0.12, isl.center.z);
        this.wayShrine.rotation.y += 0.03;
      }
    }
    this.ensureV037Dom();
    const chip = this.tintChip!;
    const show = sv.tinted > 0;
    chip.style.display = show ? 'block' : 'none';
    if (show) chip.textContent = `TINTED +${sv.tinted}`;
  }

  /** Every mode: boss rings / telegraphs and VARNISHER shields + tethers. */
  private updateV037(dt: number): void {
    if (!this.bossFx) return;
    const fx = this.bossFx;
    fx.update(dt, this.brainCtx(1), this.player.x, this.player.z);
    const buffers = this.enemies.filter((e) => e.alive && e.role === 'buffer');
    const pairs: [Enemy3D, Enemy3D][] = [];
    for (const e of this.enemies) {
      if (e.role === 'buffer' || !e.alive) continue;
      e.shieldMult = 1;
      if (e.glow === 0x66e0ff) e.glow = null;
    }
    for (const b of buffers) {
      const near = this.enemies
        .filter((e) => e.alive && e.role !== 'buffer' && !e.allyTint && Math.hypot(e.x - b.x, e.z - b.z) <= BUFFER.shieldRange)
        .sort((a, c) => Math.hypot(a.x - b.x, a.z - b.z) - Math.hypot(c.x - b.x, c.z - b.z))
        .slice(0, BUFFER.maxShielded);
      for (const e of near) {
        e.shieldMult = BUFFER.damageTaken;
        if (e.glow === null) e.glow = 0x66e0ff;
        pairs.push([b, e]);
      }
    }
    this.v037.shieldPairs = pairs.length;
    fx.setTethers(pairs);
    fx.prune(this.enemies);
  }

  /** v0.4.2: count a milestone-boss kill toward its swarm; true when it was the last one (the island's NEW HOME / fork / loot banner). */
  private swarmKilled(e: Enemy3D): boolean {
    const sw = this.swarm;
    if (!sw || e.swarmIsland !== sw.island) {
      this.lastSwarmFinal = true;
      return true;
    }
    sw.killed++;
    this.v042.swarmKills++;
    this.lastSwarmFinal = sw.killed >= sw.total;
    if (!this.lastSwarmFinal && sw.total > 1) {
      const left = sw.total - sw.killed;
      this.hud.showToast(`BOSS DOWN — ${left} LEFT`, `SWARM ${sw.killed}/${sw.total}`, '#FF3B6B', undefined, 1400);
    }
    return this.lastSwarmFinal;
  }

  private onBossDefeated(i: number, masterpiece = false): void {
    if (masterpiece) this.unlockAch('masterwork');
    const sv = this.islandSave;
    sv.bossesDefeated += 1;
    sv.homeIndex = Math.max(sv.homeIndex, i);
    sv.homeTier = sv.bossesDefeated;
    if (masterpiece && !sv.litElevators.includes(i)) sv.litElevators.push(i);
    if (!sv.routes[String(i)]) this.v037.forkAt = this.simTime + (masterpiece ? 6.2 : 3.4);
    if (masterpiece) {
      sv.masterpieceCount += 1;
      if (!sv.paintedHomes.includes(i)) sv.paintedHomes.push(i);
    }
    saveIslandSave(sv);
    soundManager.play('boss_defeat', 0.9);
    soundManager.duck(3.0 + 1.2 + 3.0 + (masterpiece ? 2.2 : 0));
    // v0.2.9: Andy's dedicated MASTERPIECE sting (assets/audio/masterpiece.ogg, Ogg Vorbis) plays on top of boss_defeat at gain 0.7
    // (Andy's suggested level; 0.8 is fine, never above 0.85). It replaces the borrowed paint_splash / shrine_bank / upgrade_buy stack.
    if (masterpiece) soundManager.play('masterpiece', 0.7);
    this.pendingCues.push({ at: this.simTime + (masterpiece ? 3.4 : 1.2), key: 'new_home', vol: 0.95 });
    // TODO(portal): after the 3rd boss (sv.bossesDefeated >= 3) open a portal to the next level. Deferred by design.
    this.spawnedIslands.clear();
    this.clearedIslands.clear();
    this.updateIslandWindow(this.player.x, true);
    const homeBanner = { title: 'NEW HOME', label: `TIER ${sv.homeTier} • SHRINE AWAKENED`, ms: 2600 };
    if (masterpiece) {
      this.hud.showBanner('MASTERPIECE', 'AWAKENED FINISH • DOUBLE XP BANKED', 2600);
      this.pendingBanners.push({ at: this.simTime + 2.9, ...homeBanner });
      this.triggerShake(0.4, 0.7);
    } else {
      this.hud.showBanner(homeBanner.title, homeBanner.label, homeBanner.ms);
      this.triggerShake(0.3, 0.5);
    }
  }

  public restartRun(): void {
    if (this.mode === 'islands') {
      this.hud.hideBoons();
      this.loadIslands();
      return;
    }
    if (this.mode === 'testroom') {
      this.hud.hideBoons();
      this.loadTestRoom();
      return;
    }
    soundManager.unlock();
    soundManager.play('ui_click', 0.85);
    this.clearEntities();
    this.arena.clearPaint();
    this.hud.clearWorldFx();
    this.player.reset(0, 0);
    this.score = 0;
    this.wave = 1;
    this.lastBossWave = -99;
    this.arenaLoot = emptyLoot();
    this.resetItemRuntime();
    this.combo = 0;
    this.maxCombo = 0;
    this.comboTimer = 0;
    this.vib.reset();
    this.bloom.clear();
    this.comboHold = false;
    this.comboDecayMult = 1;
    this.shieldChargeCounter = 0;
    this.splashBurstEnabled = false;
    this.paused = false;
    this.screenState = 'playing';
    this.hud.hideBoons();
    setTouchControls(true);
    this.beginWave(1);
  }

  private clearEntities(): void {
    this.swarm = null;
    this.bossFx?.reset();
    this.patterns?.reset();
    this.missiles.clear();
    this.bolts.clear();
    this.puddles = [];
    this.satHits.clear();
    this.trailPts = [];
    this.lastHitInfo.clear();
    for (const e of this.enemies) e.destroy();
    this.enemies = [];
    for (const r of this.ropes) this.scene.remove(r.mesh);
    this.ropes = [];
    this.pendingSpawns = [];
  }

  private beginWave(waveNum: number): void {
    this.wave = waveNum;
    const cfg = getWaveSpawns(waveNum);
    this.pendingSpawns = [];
    for (const s of cfg.spawns) {
      for (let i = 0; i < s.count; i++) {
        this.pendingSpawns.push({ kind: s.kind });
      }
    }
    // v0.3.0 combo threat: a hot streak adds bodies to the wave (up to +40% at AWAKENED).
    const tier = this.threatTier();
    const extra = Math.round(this.pendingSpawns.length * TIER_THREAT.spawnExtra[tier]);
    const mix: EnemyKind[] = ['gull_drone', 'rope_wight', 'ash_porter', 'gull_drone', 'rope_wight'];
    for (let k = 0; k < extra; k++) this.pendingSpawns.push({ kind: mix[k % mix.length] });
    this.pendingSpawns.sort((a, b) => (a.kind === 'dock_capstan' ? 1 : b.kind === 'dock_capstan' ? -1 : Math.random() - 0.5));
    // GILDED elites: guaranteed on waves 5, 8, 12, 16 ..., plus tier-scaled rolls.
    let elites = guaranteedEliteWave(waveNum) && !THREAT_OPTS.legacy ? 1 : 0;
    for (let k = 0; k < (THREAT_OPTS.legacy ? 0 : eliteRolls(waveNum)); k++) if (this.debugForce.elite || Math.random() < ELITE_CHANCE[tier]) elites++;
    for (let k = 0, placed = 0; k < this.pendingSpawns.length && placed < elites; k++) {
      const q = this.pendingSpawns[this.pendingSpawns.length - 1 - k];
      if (q.kind === 'gull_drone') continue;
      q.mod = 'elite';
      placed++;
    }
    this.spawnTimer = 0.25;
    this.waveTransitionDelay = 0;
    this.hud.showWaveBanner(waveNum, cfg.label);
    // Random boss: tier-scaled, none before wave 6, never within 4 waves of the last one.
    if (!THREAT_OPTS.legacy && arenaBossAllowed(waveNum, this.lastBossWave) && (this.debugForce.boss || Math.random() < RANDOM_BOSS_CHANCE[tier])) {
      this.lastBossWave = waveNum;
      this.threatLog.bossWaves.push(waveNum);
      this.pendingSpawns.splice(Math.min(2, this.pendingSpawns.length), 0, { kind: 'dock_capstan', mod: 'boss' });
      this.colossusStirs(`WAVE ${waveNum}`);
      this.spawnTimer = 1.8;
    }

    // v0.3.7 VARNISHER: 35% of Arena waves from wave 4.
    if (!THREAT_OPTS.legacy && (this.debugForceBuffer ?? arenaHasBuffer(waveNum, Math.random))) this.pendingSpawns.splice(Math.min(1, this.pendingSpawns.length), 0, { kind: 'rope_wight', mod: 'buffer' });
    this.spawnNextFromQueue();
    this.spawnNextFromQueue();
  }

  private debugSpawn(kind: EnemyKind, x: number, z: number): void {
    this.pendingSpawns.unshift({ kind });
    this.spawnNextFromQueue(x, z);
  }

  private spawnNextFromQueue(forceX?: number, forceZ?: number): void {
    const entry = this.pendingSpawns.shift();
    if (!entry) return;
    const kind = entry.kind;

    // Spawn around arena perimeter at safe distance from player
    let sx = 0;
    let sz = 0;
    for (let attempt = 0; attempt < 10; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const rad = 7.5 + Math.random() * 4.5;
      sx = THREE.MathUtils.clamp(this.player.x + Math.cos(angle) * rad, -ARENA_HALF_W + 1.5, ARENA_HALF_W - 1.5);
      sz = THREE.MathUtils.clamp(this.player.z + Math.sin(angle) * rad, -ARENA_HALF_D + 1.5, ARENA_HALF_D - 1.5);
      const pos = { x: sx, z: sz };
      resolveArenaObstacles(pos, 1.1);
      sx = pos.x;
      sz = pos.z;
      if (Math.hypot(sx - this.player.x, sz - this.player.z) >= 5.2) break;
    }

    if (forceX !== undefined && forceZ !== undefined) {
      sx = forceX;
      sz = forceZ;
    }
    const arenaT = this.mode === 'arena' ? arenaThreat(this.wave) : null;
    const waveScale = arenaT ? arenaT.hp : 1 + (this.wave - 1) * 0.14;
    const enemy = new Enemy3D(this.scene, this.models, kind, sx, sz, waveScale);
    if (arenaT) {
      enemy.damage = arenaT.damage;
      enemy.baseSpeedMult = arenaT.speed;
      enemy.baseAttackRate = arenaT.attackRate;
    }
    if (entry.mod === 'elite') this.makeEliteEnemy(enemy);
    else if (entry.mod === 'boss') this.makeRandomBoss(enemy, (arenaT?.damage ?? 1) + 1, 5);
    else if (entry.mod === 'buffer') this.makeBuffer(enemy, arenaT?.hp ?? 1);

    enemy.onSpawnRope = (rx, ry, rz, vx, vy, vz) => {
      const ropeGroup = new THREE.Group();
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.32, 0.06, 6, 16),
        new THREE.MeshBasicMaterial({ color: PALETTE.AMBER_TELEGRAPH, toneMapped: false })
      );
      ring.rotation.x = Math.PI / 2;
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.18, 0),
        new THREE.MeshBasicMaterial({ color: PALETTE.GOLD, toneMapped: false })
      );
      ropeGroup.add(ring, core);
      ropeGroup.position.set(rx, ry, rz);
      this.scene.add(ropeGroup);
      this.ropes.push({ x: rx, y: ry, z: rz, vx, vy, vz, life: 1.7, mesh: ropeGroup });
    };

    enemy.onCheckPlayerHit = (ax, ay, az, hitRadius, _kind, dirX, dirZ) => {
      const distXZ = Math.hypot(this.player.x - ax, this.player.z - az);
      const distY = Math.abs(this.player.y - ay);
      if (distXZ > hitRadius + PLAYER_CONFIG.radius || distY > 2.2) return false;
      this.enemyHitsPlayer(enemy, dirX, dirZ);
      return true;
    };
    // v0.3.0: ground shockwave (capstan / boss slam). The band hits only if the hero's feet are within
    // SHOCK_CLEAR_HEIGHT of the slam's ground plane while it passes; airborne = hop over it.
    enemy.onRingCheck = (ax, groundY, az, rIn, rOut) => {
      const d = Math.hypot(this.player.x - ax, this.player.z - az);
      const pr = PLAYER_CONFIG.radius;
      if (d + pr < rIn || d - pr > rOut) return 'none';
      const lift = this.player.y - groundY;
      if (lift > SHOCK_CLEAR_HEIGHT) return this.player.grounded ? 'none' : 'dodged';
      if (lift < -SHOCK_CLEAR_HEIGHT) return 'none'; // lower ground (a bowl): the wave rolls over the rim
      const l = Math.max(0.001, d);
      this.enemyHitsPlayer(enemy, (this.player.x - ax) / l, (this.player.z - az) / l);
      this.shockHits++;
      return 'hit';
    };
    enemy.onRingDodged = () => {
      this.shockDodges++;
      this.hud.spawnFloatingText(this.player.x, this.player.y + 2.3, this.player.z, 'OVER!', '#FFE08A');
      this.arena.splashPaint(this.player.x, this.player.z, 0.9, PALETTE.GOLD);
      soundManager.playCue('ring_dodge');
      // Small reward: +2 combo and a refreshed hold window.
      this.combo += 2;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.comboTimer = this.comboHoldTime();
    };

    this.enemies.push(enemy);
  }

  private enemyHitsPlayer(enemy: Enemy3D, dirX: number, dirZ: number): void {
    if (this.godMode) return; // test hook
    if (this.parryT > 0) {
      // v0.4.1 PRISM PARRY: the hit (melee, ring or bolt) is blocked and answered with the counter-burst.
      this.parryCounter();
      return;
    }
    if (this.shroudT > 0) {
      // SHROUD ROLL: foes have lost track of him; nothing they throw is aimed at him.
      this.v039Log.shroudBlocked++;
      return;
    }
    const outcome = this.player.takeHit(dirX, dirZ, Math.round(Math.max(1, enemy.damage) * HP_PER_HEART));
    if (outcome === 'damaged') {
      this.lastHitBy = Game3D.enemyLabel(enemy);
      this.achRun.hurt++;
    }
    if (outcome !== 'invuln') this.interruptRecall();
    if (outcome === 'shield_blocked') {
      this.shieldReadyAt = Math.max(this.shieldReadyAt, this.simTime + this.shieldRecharge());
      Rumble.shieldBreak();
      this.triggerShake(0.18, 0.35);
      this.hud.spawnFloatingText(this.player.x, this.player.y + 2.5, this.player.z, 'SHIELD BLOCKED!', '#F4A261');
      this.arena.splashPaint(this.player.x, this.player.z, 1.35, PALETTE.GOLD);
    } else if (outcome === 'damaged') {
      Rumble.hurt();
      // v0.3.0 islands: a hit knocks off some combo (never carried-XP vibrance); the arena keeps the classic reset.
      if (this.mode === 'islands') {
        this.combo = Math.floor(this.combo * COMBO_HIT_KEEP);
        this.comboHold = false;
      } else {
        this.combo = 0;
        this.comboTimer = 0;
      }
      this.shieldChargeCounter = 0;
      this.triggerShake(0.24, 0.52);
      this.hitstopTimer = 0.06;
      if (this.player.hp <= 0) {
        if (this.mode === 'islands' && this.stack('undying_hue') > 0) {
          // UNDYING HUE: consumed to cheat death.
          this.islandSave.items.undying_hue -= 1;
          if (this.islandSave.items.undying_hue <= 0) delete this.islandSave.items.undying_hue;
          saveIslandSave(this.islandSave);
          this.procLog.revives++;
          this.player.hp = this.player.maxHp;
          this.player.invulnTimer = 2.0;
          this.spawnBloom(this.player.x, this.player.z, this.player.y, 3.0);
          this.hud.showBanner('UNDYING HUE', 'DEATH CHEATED • RELIC CONSUMED', 1800, RARITY_COLORS.legendary);
          soundManager.play('shrine_bank', 0.8, 300);
        } else if (this.mode === 'islands') this.islandDeath();
        else this.triggerGameOver();
      }
    }
  }

  /** v0.4.1 balance: the melee Huekeeper's colour shield recharges faster (2.0 s) than Jack's ranged one (3.0 s). */
  private shieldRecharge(): number {
    return this.player.hero === 'swordsman' ? SWORD_SHIELD_RECHARGE : SHIELD_RECHARGE;
  }

  /** Hits needed to charge the colour shield: boon threshold, +1 per 4 arena waves (fewer free blocks later). */
  private shieldNeed(): number {
    return this.player.boons.shieldThreshold + (this.mode === 'arena' ? arenaThreat(this.wave).shieldExtra : 0);
  }

  /** Combo / vibrance tier that drives threat (0 BLEACHED .. 4 AWAKENED). */
  private threatTier(): number {
    if (THREAT_OPTS.legacy) return 0;
    return clampTier(this.debugTier ?? this.vib.tier);
  }

  /** GILDED: +1 damage only from arena wave 10 / island 8 (earlier elites are tanky and quick, not deadlier). */
  private makeEliteEnemy(e: Enemy3D): void {
    const late = this.mode === 'islands' ? e.islandIndex >= 8 : this.wave >= 10;
    e.makeElite(2.6, late ? 1 : 0);
    this.threatLog.elites++;
    this.hud.spawnFloatingText(e.x, e.baseY + e.getHpBarHeight() + 0.5, e.z, 'GILDED', '#F4C95D');
    // v0.3.1: one elite_spawn per 300 ms (several GILDED elites can spawn in one wave).
    if (this.simTime - this.lastEliteSpawnCue >= 0.3) {
      this.lastEliteSpawnCue = this.simTime;
      soundManager.playCue('elite_spawn', 1, (Math.random() - 0.5) * 200);
    }
  }

  /** Tim's Harbor Colossus as a wandering boss (dock_capstan behaviour), scaled by the wave / island. */
  private makeRandomBoss(e: Enemy3D, damage: number, hpMult: number): void {
    if (this.models.has('harbor_colossus')) {
      e.setModel(this.models.instantiate('harbor_colossus', true));
      e.makeBoss(2.0, hpMult, false);
    } else e.makeBoss(2.0, hpMult);
    e.randomBoss = true;
    e.damage = damage;
    this.threatLog.randomBosses++;
    soundManager.play('boss_arrive', 0.9);
  }

  /** Telegraph: banner + a low telegraph hit layered under boss_arrive (existing cues). */
  private colossusStirs(where: string): void {
    this.pendingBanners.push({ at: this.simTime + 0.9, title: 'A COLOSSUS STIRS', label: `${where} • A WANDERING BOSS`, ms: 2400 });
    // v0.3.1: Andy's colossus_stirs at the telegraph; boss_arrive plays when the colossus actually spawns.
    soundManager.playCue('colossus_stirs');
    soundManager.duck(2.8);
    Rumble.shieldBreak();
  }

  /** Boss: guaranteed item, uncommon+ (~30% legendary). Elite: 18% item, mostly uncommon. */
  private threatDrop(enemy: Enemy3D): void {
    let rar: Rarity | null = null;
    const tl = this.mode === 'islands' ? this.islandSave.tinted : 0;
    const sig = enemy.isBoss && enemy.role && enemy.role in BOSSES ? itemDef(BOSSES[enemy.role as keyof typeof BOSSES].drop) : undefined;
    if (sig) rar = sig.rarity;
    else if (enemy.isBoss) rar = rollWeighted(luckShift(BOSS_DROP_WEIGHTS, this.stats.luck + tl * TINT.luckPer), Math.random);
    else if (enemy.isElite && Math.random() < ELITE_DROP_CHANCE * (this.mode === 'islands' ? this.routeModsFor(enemy.islandIndex).eliteDropMult : 1) + tl * TINT.dropAddPer) rar = rollWeighted(luckShift(ELITE_DROP_WEIGHTS, this.stats.luck), Math.random);
    if (!rar) return;
    // v0.3.10: a boss signature drop that is the other hero's attack upgrade (THE PALETTE KNIFE drops IMPASTO SLAM) becomes
    // one of this hero's attack upgrades of the same rarity.
    const it = heroItem(sig ?? itemFromRarity(rar, Math.random), this.player.hero, Math.random);
    if (sig) this.v037log(`drop:${enemy.role}:${it.id}`);
    if (enemy.isBoss) this.threatLog.bossDrops.push(rar);
    else this.threatLog.eliteDrops++;
    const milestone = enemy.isBoss && !enemy.randomBoss && this.mode === 'islands';
    // v0.4.2: a swarm boss that is not the last one drops its item quietly (the floating name below); the final kill gets the banner.
    if (milestone && !this.lastSwarmFinal) {
      this.giveLoot(it.id, 1, false, false);
      this.hud.spawnFloatingText(enemy.x, enemy.baseY + enemy.getHpBarHeight() + 1.1, enemy.z, it.name, RARITY_COLORS[it.rarity]);
      return;
    }
    // Milestone bosses already show NEW HOME: the item banner waits its turn.
    this.giveLoot(it.id, 1, !milestone, !milestone);
    if (milestone) this.pendingBanners.push({ at: this.simTime + 5.4, title: it.name, label: `${RARITY_NAMES[it.rarity]} • ${it.desc}`, ms: 2200, cue: () => this.relicSting(it.rarity) });
    this.hud.spawnFloatingText(enemy.x, enemy.baseY + enemy.getHpBarHeight() + 1.1, enemy.z, it.name, RARITY_COLORS[it.rarity]);
    if (!enemy.isBoss) this.spawnBloom(enemy.x, enemy.z, enemy.baseY, 1.2); // bosses already burst on death
  }

  private lootActive(): boolean {
    return this.mode === 'islands' || this.mode === 'arena';
  }

  /** Item / buff store for the current mode: the islands save, or the arena run. */
  private lootStore(): LootStore {
    return this.mode === 'arena' ? this.arenaLoot : this.islandSave;
  }

  private triggerGameOver(): void {
    if (this.deathSplashOn && this.mode === 'arena') {
      this.records = { bestScore: Math.max(this.records.bestScore, this.score), bestWave: Math.max(this.records.bestWave, this.wave), bestCombo: Math.max(this.records.bestCombo, this.maxCombo) };
      void saveRecords(this.records);
      const items = { ...this.arenaLoot.items } as Record<string, number>;
      // Arena runs bank a little meta XP too (5 per wave cleared) into the shared meta bank.
      const meta = Math.round(5 * Math.max(0, this.wave - 1) * (1 + traitVal(this.islandSave, 'patronage')));
      if (this.wave >= 11) this.unlockAch('full_palette');
      this.islandSave.metaXp = (this.islandSave.metaXp ?? 0) + meta;
      saveIslandSave(this.islandSave);
      this.runStats.deepest = Math.max(this.runStats.deepest, this.wave);
      this.arenaLoot = emptyLoot();
      this.resetItemRuntime();
      this.enterDeath('arena', items, meta);
      return;
    }
    this.screenState = 'gameover';
    setTouchControls(false);
    this.records = {
      bestScore: Math.max(this.records.bestScore, this.score),
      bestWave: Math.max(this.records.bestWave, this.wave),
      bestCombo: Math.max(this.records.bestCombo, this.maxCombo),
    };
    void saveRecords(this.records);
  }

  /** Upgrade levels of the current mode: the Islands save (shrine purchases) or the Arena run (wave-end picks). */
  private upgradeLevels(): UpgradeLevels {
    return this.mode === 'islands' ? this.islandSave.upgrades : this.arenaLoot.upgrades;
  }

  /** Write the current mode's upgrade levels onto the player and the combo / splash flags (absolute; safe to repeat). */
  private applyUpgradeState(refillHp: boolean): void {
    const lv = this.upgradeLevels();
    applyUpgrades(this.player, lv, refillHp);
    this.comboDecayMult = COMBO_HOLD_MULT[lv.resonant_hue];
    this.splashBurstEnabled = lv.resonant_hue > 0;
  }

  private openBoonChoice(): void {
    this.screenState = 'boon';
    setTouchControls(false);
    const lv = this.upgradeLevels();
    const offer = offerUpgrades(lv, 'arena', Math.random, 3, this.player.hero);
    const cards: { id: string; title: string; subtitle: string; accent: number; accentCss: string }[] = offer.map((u) => ({
      id: u.id as string,
      title: u.name,
      subtitle: `${u.desc}${upgradeMax(u.id) > 1 ? `  (LEVEL ${lv[u.id] + 1} / ${upgradeMax(u.id)})` : ''}`,
      accent: parseInt(u.accentCss.slice(1), 16),
      accentCss: u.accentCss,
    }));
    // v0.3.6: from wave 3, a rare chance that one card is a hero ATTACK UPGRADE (an item).
    const rare = this.forceArenaAttack ?? (this.wave >= 3 && Math.random() < ATTACK_ARENA_CHANCE);
    if (rare) {
      const pool = attackItems(this.player.hero);
      const it = pool[Math.floor(Math.random() * pool.length) % pool.length];
      const card = { id: `item:${it.id}`, title: `★ ${it.name}`, subtitle: `ATTACK UPGRADE · ${it.desc}`, accent: parseInt(RARITY_COLORS[it.rarity].slice(1), 16), accentCss: RARITY_COLORS[it.rarity] };
      if (cards.length >= 3) cards[2] = card;
      else cards.push(card);
    }
    this.hud.showBoons(cards);
  }

  private selectBoon(id: string): void {
    if (this.screenState !== 'boon') return;
    soundManager.play('shield_up', 0.85, 180);
    this.takeUpgrade(id);
    this.hud.hideBoons();
    this.screenState = 'playing';
    setTouchControls(true);
    this.beginWave(this.wave + 1);
  }

  /** Arena pick: +1 level of a shared-pool upgrade (stops at its max level). */
  private takeUpgrade(id: string): boolean {
    if (id.startsWith('item:')) return this.giveLoot(id.slice(5));
    const def = upgradeDef(id);
    if (!def) return false;
    const lv = this.upgradeLevels();
    if (lv[def.id] >= def.costs.length) return false;
    lv[def.id] += 1;
    this.applyUpgradeState(false);
    if (def.id === 'living_pigment') this.healPlayer(HP_PER_HEART, 'pick');
    return true;
  }

  private consumeJustPressed(code: string): boolean {
    return this.keysJustPressed.has(code);
  }

  public stepSimulation(dt: number): void {
    if (this.screenState !== 'playing') {
      this.player.cancelDashCharge();
      this.dashPrevHeld = this.isDashHeld();
    }
    this.simTime += dt;
    this.updateVibrance(dt);

    if (this.screenState === 'title') {
      if (this.titleView === 'select' || this.titleView === 'loadout') {
        if (this.scene.background instanceof THREE.Color) this.scene.background.setHex(0x17202a);
        if (this.scene.fog instanceof THREE.FogExp2) {
          this.scene.fog.color.setHex(0x17202a);
          this.scene.fog.density = 0.02;
        }
      } else {
        this.player.updateIdleOnly(dt, this.simTime);
        this.arena.update(dt, this.simTime, this.vib.level, 0, 0);
      }
      this.stepFrontEnd(dt);
      this.keysJustPressed.clear();
      this.updateCamera(dt);
      this.hud.sync(this.getSnapshot(), this.shieldNeed());
      return;
    }

    if (this.screenState === 'boon') {
      this.player.updateIdleOnly(dt, this.simTime);
      this.arena.update(dt, this.simTime, this.vib.level, this.player.x, this.player.z);
      if (this.consumeJustPressed('Digit1')) {
        const b = this.hud.getCurrentBoonIdByIndex(0);
        if (b) this.selectBoon(b);
      } else if (this.consumeJustPressed('Digit2')) {
        const b = this.hud.getCurrentBoonIdByIndex(1);
        if (b) this.selectBoon(b);
      } else if (this.consumeJustPressed('Digit3')) {
        const b = this.hud.getCurrentBoonIdByIndex(2);
        if (b) this.selectBoon(b);
      }
      this.keysJustPressed.clear();
      this.updateCamera(dt);
      this.hud.sync(this.getSnapshot(), this.shieldNeed());
      return;
    }

    if (this.screenState === 'dead') {
      if (this.consumeJustPressed('Enter') || this.consumeJustPressed('Space')) this.exitDeath();
      this.keysJustPressed.clear();
      this.hud.sync(this.getSnapshot(), this.shieldNeed());
      return;
    }

    if (this.screenState === 'gameover') {
      this.arena.update(dt, this.simTime, 0, this.player.x, this.player.z);
      if (this.consumeJustPressed('Enter') || this.consumeJustPressed('KeyR')) {
        this.restartRun();
      }
      this.keysJustPressed.clear();
      this.updateCamera(dt);
      this.hud.sync(this.getSnapshot(), this.shieldNeed());
      return;
    }

    if (this.screenState === 'playing' && !this.paused) this.trackRunStats(dt);

    if (this.mode === 'islands' && this.ride) {
      const skip = this.pad.consume('a') || this.pad.consume('b') || this.consumeJustPressed('Space') || this.consumeJustPressed('Enter');
      this.updateRide(dt, skip);
      this.player.cancelDashCharge();
      this.dashPrevHeld = true;
      this.keysJustPressed.clear();
      this.updateCamera(dt);
      if (this.ride && !this.ride.faded) this.camTarget.y = this.player.y + 0.8; // the camera rides up with the platform
      this.hud.sync(this.getSnapshot(), this.shieldNeed());
      return;
    }
    if (this.mode === 'islands' && this.v037.forkOpen) {
      this.forkInput();
      this.player.cancelDashCharge();
      this.dashPrevHeld = true;
      this.keysJustPressed.clear();
      this.updateCamera(dt);
      this.hud.sync(this.getSnapshot(), this.shieldNeed());
      return;
    }
    if (this.mode === 'islands' && this.islandsHud.menuOpen) {
      // Shrine menu open: the world waits (PadMenu drives the buttons; Escape closes).
      if (this.consumeJustPressed('Escape')) this.closeShrineMenu();
      this.player.cancelDashCharge();
      this.dashPrevHeld = this.isDashHeld();
      this.keysJustPressed.clear();
      this.updateCamera(dt);
      this.hud.sync(this.getSnapshot(), this.shieldNeed());
      return;
    }
    if (this.consumeJustPressed('KeyP') || this.consumeJustPressed('Escape') || this.pad.consume('start')) {
      this.paused = !this.paused;
      if (!this.paused) this.dashPrevHeld = true;
    }
    if (this.paused) {
      if (this.recallHeld > 0) {
        this.cancelRecallAudio(false); // pause = silent interrupt
        this.recallHeld = 0;
      }
      this.player.cancelDashCharge();
      this.dashPrevHeld = this.isDashHeld();
      this.keysJustPressed.clear();
      this.hud.sync(this.getSnapshot(), this.shieldNeed());
      this.hud.syncPause(this.pauseInfo());
      return;
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      this.keysJustPressed.clear();
      this.updateCamera(dt);
      this.hud.sync(this.getSnapshot(), this.shieldNeed());
      return;
    }

    const interactPressed = this.consumeJustPressed('KeyE'); // islands shrine (read before readInputs clears just-pressed keys)
    const altKey = this.consumeJustPressed('KeyQ');
    const { moveX, moveZ, jumpPressed, dashHeld, dashAim, strikePressed, strikeFromPad } = this.readInputs();
    this.keysJustPressed.clear();

    if (jumpPressed) this.player.queueJump();
    this.altCd = Math.max(0, this.altCd - dt);
    this.updateAltFx(dt);
    // v0.3.6 alt ability: gamepad Y (top face button) / keyboard Q.
    if (altKey || (this.pad.connected && this.pad.consume('y'))) this.useAltAbility();
    const jack = this.player.hero === 'gunslinger';
    if (jack) this.updateJackUse();
    if (jack) {
      this.updateRollInput(dashHeld, moveX, moveZ);
      this.updateGun(dt);
    } else if (!this.homing) this.updateDashInput(dt, dashHeld, dashAim);
    if (strikePressed && !this.homing && !jack) {
      const wasAtk = this.player.isAttacking;
      if (this.botInput && this.botStrikeAt) this.player.tryStrike(this.botStrikeAt.x, this.botStrikeAt.z);
      else if (strikeFromPad) this.padStrike();
      else this.player.tryStrike();
      if (!wasAtk && this.player.isAttacking) this.onStrikeV036();
    }

    if (this.mode === 'islands' && this.gtView) {
      const p = this.player;
      const c = this.gtView.update(dt, p);
      if (c.dx !== 0 || c.dz !== 0) {
        p.x += c.dx;
        p.z += c.dz;
      }
    }
    this.biomePreStep(dt);
    this.player.update(dt, this.simTime, moveX, moveZ);
    this.biomePostStep(dt);
    if (this.mode === 'islands' && this.gtView && this.player.world instanceof BlockWorld) {
      const p = this.player;
      this.gtView.track(p, p.world instanceof BlockWorld ? (p.world.blockAt(p.x, p.z, p.y + 0.01)?.name ?? null) : null);
      // Gauntlet fall: trigger early (well before the void plane) so the reset reads at once.
      if (this.gtView.active && p.y < this.gtView.activeFloor() - 4) this.handlePitFall();
    }
    this.tickFade(dt);
    if (this.mode === 'testroom' && this.player.y < TEST_ROOM_PIT_Y) this.handlePitFall();
    if (this.mode === 'islands') {
      if (this.player.y < ISLANDS_PIT_Y) this.handlePitFall();
      this.updateIslands(dt, interactPressed);
    }

    this.updateLoot(dt);
    this.updateV037(dt);
    this.updateHeroMarks();
    this.updatePatterns(dt);

    if (this.combo > 0) {
      this.comboTimer -= dt;
      if (this.comboHold) this.comboTimer = this.comboHoldTime();
      if (this.comboTimer <= 0) {
        if (this.mode === 'islands') {
          // v0.3.0: after the hold window the combo drains slowly instead of snapping to 0.
          this.comboDrainAcc += COMBO_DRAIN_RATE * dt;
          const drop = Math.floor(this.comboDrainAcc);
          if (drop > 0) {
            this.comboDrainAcc -= drop;
            this.combo = Math.max(0, this.combo - drop);
          }
          this.comboTimer = 0;
          if (this.combo === 0) this.shieldChargeCounter = 0;
        } else {
          this.combo = 0;
          this.shieldChargeCounter = 0;
        }
      }
    }

    const targetVibrancy = this.vib.level;
    this.arena.update(dt, this.simTime, targetVibrancy, this.player.x, this.player.z);

    if (this.mode === 'arena' && this.pendingSpawns.length > 0) {
      this.spawnTimer -= dt;
      const at = arenaThreat(this.wave);
      if (this.spawnTimer <= 0 && this.enemies.length < at.maxAlive) {
        this.spawnNextFromQueue();
        this.spawnTimer = at.spawnGap;
      }
    }

    this.updateBolts(dt);
    this.updateJackFx(dt);

    // Update enemies and check player slash / dash collisions
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (!e) continue; // v0.3.7: a boss brain hit can end the run (respawn clears the list) mid-loop
      const tt = this.mode === 'testroom' ? 0 : this.threatTier();
      e.speedMult = e.baseSpeedMult * TIER_THREAT.speed[tt];
      e.attackRate = e.baseAttackRate * TIER_THREAT.attackRate[tt];
      if (this.puddles.length && this.puddles.some((q) => Math.hypot(q.x - e.x, q.z - e.z) < (q.r ?? POOL_R) + e.radius * 0.5)) e.speedMult *= 1 - POOL_SLOW;
      const tgt = this.enemyTarget(e);
      const hx = e.x, hz = e.z;
      e.update(dt, this.simTime, tgt.x, tgt.y, tgt.z, this.arena.getVibrancy());
      if (e.mem.patHold) {
        // v0.3.11: a foe winding up / casting a pattern stands its ground (the pattern moves it itself for beams)
        e.x = hx;
        e.z = hz;
        e.vx = e.vz = 0;
      }

      const knockX = e.x - this.player.x;
      const knockZ = e.z - this.player.z;

      if (this.player.canHitEnemyWithSlash(e.x, e.y + e.baseY, e.z, e.radius) && this.player.markEnemyHit(e.id)) {
        const dmg = Math.round(
          PLAYER_CONFIG.baseDamage * this.player.boons.damageMult * (1 + Math.min(0.6, this.combo * 0.025)) * this.strikeMultV036(e, true) * this.player.strikeOverflow()
        );
        this.onHitEnemy(e, dmg, knockX, knockZ);
      } else if (this.player.canHitEnemyWithDash(e.x, e.y + e.baseY, e.z, e.radius) && this.player.markEnemyHit(e.id)) {
        const dmg = Math.round(PLAYER_CONFIG.baseDamage * this.player.dashHitDamageFactor() * this.player.boons.damageMult);
        this.onHitEnemy(e, dmg, knockX, knockZ);
        if (!e.alive) this.onDashKill(e);
      }

      if (!e.alive) {
        this.onKillEnemy(e);
        this.enemies.splice(i, 1);
        if (!this.tryTurncoat(e)) e.destroy();
      }
    }

    this.updateRopes(dt);

    if (this.mode === 'islands') {
      // no waves / boons: islands spawn their own enemies (updateIslands)
    } else if (this.mode === 'testroom') {
      if (this.enemies.length === 0) {
        this.roomRespawnTimer += dt;
        if (this.roomRespawnTimer >= 4) {
          this.roomRespawnTimer = 0;
          this.spawnRoomEnemies();
        }
      }
    } else if (!this.debugHoldWave && this.enemies.length === 0 && this.pendingSpawns.length === 0) {
      this.waveTransitionDelay += dt;
      if (this.waveTransitionDelay >= 0.85) {
        this.waveTransitionDelay = 0;
        soundManager.play('wave_clear', 0.9);
        this.openBoonChoice();
      }
    }

    this.updateCamera(dt);
    this.hud.sync(this.getSnapshot(), this.shieldNeed());
    this.hud.syncExtra(this.hudExtra(), this.combo);
  }

  /** v0.3.2 pause screen content: run stats, active buffs and every relic carried. */
  private pauseInfo(): PauseInfo {
    const isl = this.mode === 'islands';
    const stats: PauseInfo['stats'] = [];
    if (isl) {
      const k = Math.min(4, this.vib.xpTier);
      stats.push({ key: 'carried', label: 'CARRIED', value: String(this.carriedXp), cls: 'carried' });
      stats.push({ key: 'banked', label: 'BANKED', value: String(this.islandSave.banked), cls: 'banked' });
      stats.push({ key: 'tier', label: 'TIER', value: k >= 4 ? 'MAX' : VIB_TIER_NAMES[k] });
      stats.push({ key: 'combo', label: 'COMBO', value: `${this.combo}×${this.vib.bonus > 0 ? ` +${this.vib.bonus}` : ''}` });
    } else if (this.mode === 'arena') {
      stats.push({ key: 'wave', label: 'WAVE', value: String(this.wave) });
      stats.push({ key: 'score', label: 'SCORE', value: String(this.score), cls: 'carried' });
      stats.push({ key: 'combo', label: 'COMBO', value: `${this.combo}×` });
      stats.push({ key: 'best', label: 'PEAK COMBO', value: `${this.maxCombo}×` });
    } else {
      stats.push({ key: 'combo', label: 'COMBO', value: `${this.combo}×` });
    }
    if (this.stack('updraft_quill') > 0 && this.lootActive()) stats.push({ key: 'jumps', label: 'AIR JUMPS', value: String(this.v036Log.doubleJumps) });
    const relics: PauseInfo['relics'] = [];
    const buffs: PauseInfo['buffs'] = [];
    if (this.lootActive()) {
      const store = this.lootStore();
      for (const it of ITEMS) {
        const n = store.items[it.id] ?? 0;
        if (n > 0) {
          const ic = ITEM_ICONS[it.id];
          relics.push({ id: it.id, name: it.name, rarity: it.rarity, rarityName: RARITY_NAMES[it.rarity], color: RARITY_COLORS[it.rarity], desc: it.now ? `${it.desc}. NOW: ${it.now(n)}` : it.desc, count: n, icon: ic ? iconUrl(ic) : undefined, glyph: it.glyph });
        }
      }
      for (const b of store.buffs) {
        const d = buffDef(b.id);
        if (d && b.t > 0) {
          const ic = ITEM_ICONS[b.id];
          buffs.push({ id: b.id, name: d.name, desc: d.desc, secs: Math.ceil(b.t), frac: b.t / d.seconds, icon: ic ? iconUrl(ic) : undefined, glyph: d.glyph });
        }
      }
    }
    const where = isl ? this.hudWhere : this.mode === 'arena' ? `ARENA · WAVE ${this.wave}` : 'TEST ROOM';
    return { where, stats, relics, buffs };
  }

  /** v0.3.0 HUD extras: dash readout, combo hold / drain, carried-XP meter, active buff chips (relics are on the pause screen). */
  private hudExtra(): HudExtra {
    const dd = this.player.getDashDebug();
    const cdMax = Math.max(0.001, dd.lastCooldownApplied || 1);
    const dash: HudExtra['dash'] = dd.dashing
      ? { state: 'dashing', frac: 1 }
      : dd.charging
        ? { state: 'charging', frac: dd.charge }
        : dd.cooldown > 0
          ? { state: 'cool', frac: 1 - dd.cooldown / cdMax }
          : { state: 'ready', frac: 1 };
    const isl = this.mode === 'islands';
    const hold = this.comboHoldTime();
    const items: HudExtra['items'] = [];
    if (this.lootActive()) {
      const store = this.lootStore();
      for (const b of store.buffs) {
        const d = buffDef(b.id);
        if (d) {
          const ic = ITEM_ICONS[b.id];
          items.push({ key: b.id, glyph: d.glyph, name: d.name, count: 1, color: RARITY_COLORS.buff, buff: true, frac: b.t / d.seconds, icon: ic ? iconUrl(ic) : undefined, secs: Math.ceil(b.t) });
        }
      }
    }
    const ai = this.altInfo();
    return {
      dash,
      alt: this.altEquipped() && ai.built && this.mode !== 'testroom' ? { frac: 1 - this.altCd / ai.cooldown, ready: this.altCd <= 0, secs: this.altCd } : null,
      comboFrac: this.combo > 0 ? (this.comboTimer > 0 ? this.comboTimer / hold : 0) : 0,
      comboDrain: this.combo > 0 && this.comboTimer <= 0,
      bonus: isl ? this.vib.bonus : 0,
      xp: isl ? { carried: this.carriedXp, thresholds: VIB_XP_THRESHOLDS.map((t) => Math.round(t * this.vibXpScale())), xpTier: this.vib.xpTier } : null,
      items,
    };
  }

  private onHitEnemy(enemy: Enemy3D, damage: number, knockX: number, knockZ: number, ranged = false): void {
    // v0.3.0 islands: shrine damage upgrade + crits (base 5%, x1.75) on player hits.
    let crit = false;
    if (this.lootActive()) {
      damage = Math.round(damage * this.stats.damageMult * this.heroPowerFor(enemy));
      crit = this.rollCrit();
      const ms = this.stack('masterstroke');
      if (ms > 0 && ++this.hitCounter >= masterstrokeEvery(ms)) {
        this.hitCounter = 0;
        crit = true;
        this.procLog.masterstrokes++;
      }
      if (crit) damage = Math.round(damage * this.stats.critMult);
      damage = Math.max(1, Math.round(damage * this.metaItemMult(enemy)));
    }
    const res = enemy.takeDamage(damage, knockX * (ranged ? 0.35 : 1), knockZ * (ranged ? 0.35 : 1));
    const hitCoef = ranged ? PROC_COEF.bolt : PROC_COEF.player;
    this.lastHitInfo.set(enemy.id, { coef: hitCoef, depth: 0 });

    this.combo += 1;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.comboTimer = this.comboHoldTime();
    this.comboDrainAcc = 0;
    this.score += 45 + this.combo * 10;

    if (!this.player.shieldActive && this.simTime >= this.shieldReadyAt) {
      this.shieldChargeCounter += ranged ? SHIELD_BOLT_CHARGE : 1;
      if (this.shieldChargeCounter >= this.shieldNeed()) {
        this.shieldChargeCounter = 0;
        this.shieldReadyAt = this.simTime + this.shieldRecharge() + 0.4 * (this.mode === 'islands' ? this.islandSave.tinted : 0);
        if (this.player.grantShield()) {
          this.hud.spawnFloatingText(this.player.x, this.player.y + 2.6, this.player.z, 'COLOR SHIELD!', '#F4A261');
        }
      }
    }

    const kLen = Math.max(0.01, Math.hypot(knockX, knockZ));
    const dirX = knockX / kLen;
    const dirZ = knockZ / kLen;
    this.arena.splashPaint(enemy.x + dirX * 0.4, enemy.z + dirZ * 0.4, res.killed ? 1.45 : 1.0);
    this.arena.spawnPaintDroplets(enemy.x, enemy.y + enemy.baseY + 1.1, enemy.z, dirX, dirZ, res.killed ? 14 : 8);
    if (!res.killed && this.vib.visualTier >= 1) this.spawnBloom(enemy.x + dirX * 0.5, enemy.z + dirZ * 0.5, enemy.baseY, 0.75);

    if (this.splashBurstEnabled) {
      for (const other of this.enemies) {
        if (other.id !== enemy.id && other.alive && Math.hypot(other.x - enemy.x, other.z - enemy.z) < 3.2) {
          other.takeDamage(8, other.x - enemy.x, other.z - enemy.z);
        }
      }
    }

    if (res.killed) Rumble.kill();
    else Rumble.hit();
    // v0.3.1: every hit plays the normal hit at 0.88; a crit adds Andy's crit_hit on top (unpitched), replacing the old
    // pitched hit (+520c) and slash (+900c) layers.
    soundManager.play('hit', 0.88, (Math.random() - 0.5) * 140);
    if (crit) {
      soundManager.playCue('crit_hit');
      this.procLog.crits++;
    }
    soundManager.play('paint_splash', 0.6, (Math.random() - 0.5) * 180);

    if (ranged) {
      // v0.3.9 bolts land ~7 times a second: no hit-stop per bolt (a short one on a kill) and a lighter shake.
      if (res.killed) this.hitstopTimer = Math.max(this.hitstopTimer, 0.03);
      if (res.killed || crit) this.triggerShake(0.08, res.killed ? 0.14 : 0.08);
    } else {
      this.hitstopTimer = res.killed ? 0.068 : crit ? 0.06 : 0.042;
      this.triggerShake(res.killed || crit ? 0.16 : 0.09, res.killed ? 0.28 : crit ? 0.22 : 0.16);
    }
    const ty = enemy.y + enemy.baseY + enemy.getHpBarHeight();
    if (crit) this.hud.spawnFloatingText(enemy.x, ty + 0.2, enemy.z, `${damage}!`, '#FFD84A', 'crit');
    else this.hud.spawnFloatingText(enemy.x, ty, enemy.z, `${damage}`, '#FF2A3A');
    if (this.lootActive()) this.procOnHit(enemy, damage, hitCoef, 0, crit);
    if (crit && this.lootActive() && this.stack('crimson_chain') > 0) this.crimsonChain(enemy, damage);
  }

  /** v0.4.1 achievement / meta items that scale a player hit. */
  private metaItemMult(e: Enemy3D): number {
    let m = 1;
    const p = this.player;
    const cb = this.stack('cloud_brush');
    if (cb > 0 && !p.grounded) m *= 1 + 0.2 * cb;
    const si = this.stack('slipstream_ink');
    if (si > 0) m *= 1 + 0.5 * si * Math.max(0, p.boons.speedMult - 1);
    const gf = this.stack('gilt_frame');
    if (gf > 0 && (e.isBoss || e.isElite)) m *= 1 + 0.35 * gf;
    const tw = this.stack('tint_well');
    if (tw > 0) m *= 1 + 0.08 * tw * Math.max(1, this.mode === 'islands' ? this.islandSave.tinted : Math.floor(this.wave / 5));
    const hv = this.stack('halo_varnish');
    if (hv > 0 && p.lastHurtAt >= HALO_SECS) m *= 1 + 0.4 * hv;
    return m;
  }

  /** CRIMSON CHAIN: a crit arcs to the nearest other foe. */
  private crimsonChain(from: Enemy3D, dmg: number): void {
    let best: Enemy3D | null = null;
    let bd = CHAIN_RANGE;
    for (const e of this.enemies) {
      if (e === from || !e.alive || e.allyTint) continue;
      const d = Math.hypot(e.x - from.x, e.z - from.z);
      if (d < bd) { bd = d; best = e; }
    }
    if (!best) return;
    this.v041.chainArcs++;
    this.procDamage(best, Math.max(1, Math.round(dmg * CHAIN_DMG * this.stack('crimson_chain'))), 0.4, 1, best.x - from.x, best.z - from.z);
    this.arena.splashPaint(best.x, best.z, 0.8, PALETTE.CRIMSON);
  }

  // ---------------- v0.3.0 loot: crits, procs, missiles, chests ----------------
  private rollCrit(): boolean {
    if (this.critMode === 'always') return true;
    if (this.critMode === 'never') return false;
    return Math.random() < this.stats.critChance;
  }

  private stack(id: string): number {
    return this.lootStore().items[id] ?? 0;
  }

  private baseHit(): number {
    return PLAYER_CONFIG.baseDamage * this.player.boons.damageMult * this.stats.damageMult;
  }

  /** On-hit procs (SPLATTER BRUSH, PRISM SHARD). coef scales every chance; depth caps chains. */
  private procOnHit(enemy: Enemy3D, damage: number, coef: number, depth: number, crit: boolean): void {
    if (depth >= MAX_PROC_DEPTH) return;
    const sp = this.stack('splatter_brush');
    if (sp > 0 && Math.random() < 0.15 * coef) {
      this.procLog.splashes++;
      const dmg = Math.max(1, Math.round(damage * (0.5 + 0.5 * (sp - 1))));
      this.spawnBloom(enemy.x, enemy.z, enemy.baseY, 1.4);
      for (const o of this.enemies) if (o !== enemy && o.alive && Math.hypot(o.x - enemy.x, o.z - enemy.z) < 2.5) this.procDamage(o, dmg, PROC_COEF.splash, depth + 1, o.x - enemy.x, o.z - enemy.z);
    }
    const ms = this.stack('madder_stain');
    if (ms > 0 && enemy.alive && Math.random() < Math.min(1, 0.2 * ms) * coef) {
      const cur = this.stains.get(enemy.id);
      this.procLog.stains++;
      this.stains.set(enemy.id, { t: STAIN_SECS, tick: cur ? cur.tick : STAIN_STEP, stacks: Math.max(ms, cur?.stacks ?? 0) });
    }
    const pr = this.stack('prism_shard');
    if (crit && pr > 0 && Math.random() < hyper(pr, 0.25) * coef) this.launchMissile(enemy.x, enemy.y + enemy.baseY + 1.2, enemy.z, MISSILE_DAMAGE.prism, depth + 1);
  }

  /** Damage from a proc (missile / splash / trail / wake): may crit, never adds combo, chains with its coefficient. */
  private procDamage(enemy: Enemy3D, dmg: number, coef: number, depth: number, kx: number, kz: number): void {
    if (!enemy.alive) return;
    const crit = this.rollCrit();
    const d = Math.max(1, Math.round(dmg * (crit ? this.stats.critMult : 1)));
    if (crit) this.procLog.crits++;
    enemy.takeDamage(d, kx || 0.01, kz);
    this.lastHitInfo.set(enemy.id, { coef, depth });
    this.procLog.procDepthMax = Math.max(this.procLog.procDepthMax, depth);
    this.hud.spawnFloatingText(enemy.x, enemy.y + enemy.baseY + enemy.getHpBarHeight() - 0.2, enemy.z, crit ? `${d}!` : `${d}`, crit ? '#FFD84A' : '#FF9AA8', crit ? 'crit proc' : 'proc');
    this.procOnHit(enemy, d, coef, depth, crit);
  }

  /** On-kill procs (WAYWARD COMET, OCHRE TONIC, WAKE OF COLOUR) using the killing blow's coefficient / depth. */
  private procOnKill(enemy: Enemy3D): void {
    const info = this.lastHitInfo.get(enemy.id) ?? { coef: 1, depth: 0 };
    this.lastHitInfo.delete(enemy.id);
    const { coef, depth } = info;
    const y = enemy.y + enemy.baseY + 1.2;
    const wc = this.stack('wayward_comet');
    if (this.forceMissileNext || (wc > 0 && depth < MAX_PROC_DEPTH && Math.random() < Math.min(1, 0.05 * wc) * coef)) {
      this.forceMissileNext = false;
      this.launchMissile(enemy.x, y, enemy.z, MISSILE_DAMAGE.comet, depth + 1);
    }
    const df = this.stack('drybrush_flurry');
    if (df > 0) {
      this.flurryT = FLURRY_SECS;
      this.flurryStacks = df;
      this.procLog.flurries++;
    }
    const ot = this.stack('ochre_tonic');
    if (ot > 0 && (this.player.hp < this.player.maxHp || this.stack('muse_familiar') > 0) && Math.random() < hyper(ot, 0.1) * coef) {
      this.healPlayer(HP_PER_HEART, 'ochre');
      this.procLog.heals++;
      this.hud.spawnFloatingText(this.player.x, this.player.y + 2.4, this.player.z, `+${HP_PER_HEART} HP`, '#FF9DB8');
      soundManager.play('shield_up', 0.4, 600);
    }
    const wk = this.stack('wake_of_colour');
    if (wk > 0 && depth < MAX_PROC_DEPTH) {
      this.procLog.wakes++;
      const dmg = Math.round(this.baseHit() * (1.5 + 1.0 * (wk - 1)));
      this.spawnBloom(enemy.x, enemy.z, enemy.baseY, 2.4);
      soundManager.play('paint_splash', 0.8, -300);
      for (const o of this.enemies) if (o !== enemy && o.alive && Math.hypot(o.x - enemy.x, o.z - enemy.z) < 3.5) this.procDamage(o, dmg, PROC_COEF.wake * coef, depth + 1, o.x - enemy.x, o.z - enemy.z);
    }
  }

  private launchMissile(x: number, y: number, z: number, mult: number, depth: number): boolean {
    const target = this.nearestEnemy(x, z, null);
    const ok = this.missiles.launch(x, y, z, target ? target.id : null, Math.round(this.baseHit() * mult), PROC_COEF.missile, depth, this.vib.splashColor(Math.random()));
    if (ok) {
      this.procLog.missiles++;
      // v0.3.1: at most one missile_launch per 40 ms (a multi-kill burst would stack into one loud blip).
      if (this.simTime - this.lastMissileLaunchCue >= 0.04) {
        this.lastMissileLaunchCue = this.simTime;
        soundManager.playCue('missile_launch', 0.8 + Math.random() * 0.2, (Math.random() - 0.5) * 400);
      }
    }
    return ok;
  }

  private nearestEnemy(x: number, z: number, prefer: number | null): Enemy3D | null {
    if (prefer !== null) {
      const e = this.enemies.find((q) => q.id === prefer && q.alive);
      if (e) return e;
    }
    let best: Enemy3D | null = null;
    let bd = 1e9;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - x, e.z - z);
      if (d < bd && d < 30) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  /** v0.3.11 run tempo: +1.5% attack speed per island cleared (Islands run) / arena wave survived. */
  private runTempo(): number {
    if (this.mode === 'islands') return RUN_TEMPO_PER * (this.islandSave.runCleared ?? 0);
    if (this.mode === 'arena') return RUN_TEMPO_PER * Math.max(0, this.wave - 1);
    return 0;
  }

  /** v0.3.11: the hero's damage multiplier against this foe on Islands (island level power x TINTED hero bonus). */
  private heroPowerFor(e: Enemy3D): number {
    if (this.mode !== 'islands' || e.islandIndex < 0) return 1;
    const lvl = e.islandIndex + this.routeModsFor(e.islandIndex).levelShift;
    return heroPower(lvl) * tintedHeroDmg(this.islandSave.tinted);
  }

  /** Per-frame loot upkeep: stats, buffs, missiles, dash paint trail. */
  private updateLoot(dt: number): void {
    const isl = this.mode === 'islands';
    const moveBurst = this.flurryT > 0 ? FLURRY_MOVE * this.flurryStacks : 0;
    // v0.3.4: one stat path for both modes (upgrade levels + items + buffs). Arena has no base crit chance.
    const tempo = this.runTempo();
    const metaMove = 1 + traitVal(this.islandSave, 'stride');
    if (isl) this.stats = combatStats(this.islandSave, { moveBurst, tempo, metaMove });
    else if (this.mode === 'arena') this.stats = combatStats(this.arenaLoot, { baseCrit: 0, moveBurst, tempo, metaMove });
    else this.stats = { damageMult: 1, atkSpeed: 1, critChance: 0, critMult: 1.75, xpMult: 1, magnet: 0, luck: 0, moveSpeed: 1, jump: 1 };
    this.player.boons.speedMult = this.stats.moveSpeed;
    this.player.boons.jumpMult = this.stats.jump;
    this.player.attackSpeed = this.stats.atkSpeed;
    if (!this.lootActive()) return;
    this.updateItemRuntime(dt);
    const sv = this.lootStore();
    if (sv.buffs.length) {
      for (const b of sv.buffs) b.t -= dt;
      const before = sv.buffs.length;
      sv.buffs = sv.buffs.filter((b) => b.t > 0);
      this.buffSaveTimer -= dt;
      if (isl && (sv.buffs.length !== before || this.buffSaveTimer <= 0)) {
        this.buffSaveTimer = 2;
        saveIslandSave(this.islandSave);
      }
    }
    this.missiles.update(
      dt,
      (x, _y, z, prefer) => {
        const e = this.nearestEnemy(x, z, prefer);
        return e ? { id: e.id, x: e.x, y: e.y + e.baseY + 1.0, z: e.z, r: e.radius } : null;
      },
      (id, dmg, coef, depth, x, _y, z) => {
        const e = this.enemies.find((q) => q.id === id && q.alive);
        if (!e) return;
        this.procLog.missileHits++;
        soundManager.playCue('missile_impact', 0.8 + Math.random() * 0.2, (Math.random() - 0.5) * 400);
        this.spawnBloom(e.x, e.z, e.baseY, 0.9);
        this.procDamage(e, dmg, coef, depth, e.x - x, e.z - z);
      }
    );
    // WET-ON-WET: dashing drops paint every ~0.3 s step; each 0.4 s tick burns enemies standing in it.
    const ww = this.stack('wet_on_wet');
    if (ww > 0 && this.player.isDashing) {
      this.trailDrop -= dt;
      if (this.trailDrop <= 0) {
        this.trailDrop = 0.04;
        this.trailPts.push({ x: this.player.x, z: this.player.z, y: this.player.y, t: 2.0 });
        if (this.trailPts.length % 3 === 0) this.spawnBloom(this.player.x, this.player.z, this.player.y, 0.55);
        if (this.trailPts.length > 60) this.trailPts.shift();
      }
    }
    if (this.trailPts.length) {
      for (const q of this.trailPts) q.t -= dt;
      this.trailPts = this.trailPts.filter((q) => q.t > 0);
      this.trailTick -= dt;
      if (this.trailTick <= 0 && ww > 0) {
        this.trailTick = 0.4;
        const dmg = Math.max(1, Math.round(this.baseHit() * 0.6 * ww));
        for (const e of this.enemies) {
          if (!e.alive) continue;
          if (this.trailPts.some((q) => Math.hypot(q.x - e.x, q.z - e.z) < 1.0 + e.radius * 0.5)) {
            this.procLog.trailHits++;
            this.procDamage(e, dmg, PROC_COEF.trail, 1, 0.01, 0);
          }
        }
      }
    }
  }

  // ---------------- v0.3.6: HP heals, new items, attack upgrades, alt ability ----------------
  /** Heal through one path so MUSE FAMILIAR sees overflow. Returns HP actually restored. */
  private healPlayer(amount: number, source: string): number {
    const p = this.player;
    const before = p.hp;
    p.hp = Math.min(p.maxHp, p.hp + amount);
    const got = p.hp - before;
    const over = amount - got;
    this.v036Log.heals[source] = (this.v036Log.heals[source] ?? 0) + got;
    if (over > 0 && this.stack('muse_familiar') > 0) this.fireFamiliarLaser();
    return got;
  }

  /** TOPCOAT GLAZE: pickups refill the overshield. */
  private glazeRefill(): void {
    if (this.player.overshieldMax > 0) this.player.overshield = this.player.overshieldMax;
  }

  private ensureV036Meshes(): void {
    if (this.familiarMesh) return;
    this.familiarMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 0), new THREE.MeshBasicMaterial({ color: 0xffd25a, toneMapped: false }));
    this.familiarMesh.visible = false;
    this.familiarMesh.castShadow = false;
    this.scene.add(this.familiarMesh);
    this.laserMesh = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 1), new THREE.MeshBasicMaterial({ color: 0xff5adc, toneMapped: false, transparent: true, opacity: 0.9 }));
    this.laserMesh.visible = false;
    this.scene.add(this.laserMesh);
    this.boltMesh = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 1), new THREE.MeshBasicMaterial({ color: 0x9fe8ff, toneMapped: false, transparent: true, opacity: 0.95 }));
    this.boltMesh.visible = false;
    this.scene.add(this.boltMesh);
    this.vortexMesh = new THREE.Mesh(new THREE.RingGeometry(0.5, VORTEX_R, 24, 1), new THREE.MeshBasicMaterial({ color: 0xbe6eff, toneMapped: false, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }));
    this.vortexMesh.rotation.x = -Math.PI / 2;
    this.vortexMesh.visible = false;
    this.scene.add(this.vortexMesh);
  }

  /** One reusable beam mesh between two points, shown for `t` seconds. */
  private showBeam(mesh: THREE.Mesh | null, ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
    if (!mesh) return;
    const len = Math.max(0.05, Math.hypot(bx - ax, by - ay, bz - az));
    mesh.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    mesh.scale.set(1, 1, len);
    mesh.lookAt(bx, by, bz);
    mesh.visible = true;
  }

  private fireFamiliarLaser(): boolean {
    if (this.familiarCd > 0) return false;
    const fx = this.familiarPos.x;
    const fz = this.familiarPos.z;
    const t = this.nearestEnemy(fx, fz, null);
    if (!t) return false;
    this.familiarCd = FAMILIAR_CD;
    const n = this.stack('muse_familiar');
    this.v036Log.lasers++;
    this.showBeam(this.laserMesh, fx, this.familiarPos.y, fz, t.x, t.y + t.baseY + 1, t.z);
    this.laserT = 0.12;
    this.procDamage(t, Math.max(1, Math.round(this.baseHit() * FAMILIAR_DMG * n)), 0.3, 1, t.x - fx, t.z - fz);
    soundManager.play('shield_up', 0.35, 900);
    return true;
  }

  /** STORMSTROKE chain lightning from (x, z): nearest foe within STORM_RANGE, then hops of STORM_JUMP. */
  private castChainLightning(x: number, y: number, z: number, n: number): number {
    this.ensureV036Meshes();
    const hit = new Set<number>();
    let cx = x;
    let cz = z;
    let cy = y;
    let range = STORM_RANGE;
    const dmg = Math.max(1, Math.round(this.baseHit() * STORM_DMG));
    for (let k = 0; k < stormJumps(n); k++) {
      let best: Enemy3D | null = null;
      let bd = range;
      for (const e of this.enemies) {
        if (!e.alive || hit.has(e.id)) continue;
        const d = Math.hypot(e.x - cx, e.z - cz);
        if (d <= bd) {
          bd = d;
          best = e;
        }
      }
      if (!best) break;
      hit.add(best.id);
      if (k === 0) this.showBeam(this.boltMesh, cx, cy + 1, cz, best.x, best.y + best.baseY + 1, best.z);
      this.boltT = 0.14;
      this.procDamage(best, dmg, 0.3, 1, best.x - cx, best.z - cz);
      cx = best.x;
      cz = best.z;
      cy = best.y + best.baseY;
      range = STORM_JUMP;
    }
    if (hit.size) {
      this.v036Log.lightning++;
      this.v036Log.lightningHits += hit.size;
      soundManager.play('shield_break', 0.45, 700);
    }
    return hit.size;
  }

  private onDashStartV036(): void {
    if (!this.player.grounded) this.achRun.airActs++;
    if (!this.lootActive()) return;
    const ts = this.stack('tremor_sole');
    if (ts > 0) {
      const p = this.player;
      this.v041.tremors++;
      const dmg = Math.max(1, Math.round(this.baseHit() * TREMOR_DMG * ts));
      this.spawnBloom(p.x, p.z, p.y, TREMOR_R);
      for (const e of this.enemies) if (e.alive && !e.allyTint && Math.hypot(e.x - p.x, e.z - p.z) < TREMOR_R + e.radius * 0.5) this.procDamage(e, dmg, 0.5, 1, e.x - p.x, e.z - p.z);
    }
    const st = this.stack('stormstroke');
    if (st > 0) {
      this.v036Log.dashes++;
      const forced = this.stormForce;
      if (forced === true || (forced === null && this.stormRnd() < STORM_CHANCE)) {
        this.v036Log.stormProcs++;
        this.castChainLightning(this.player.x, this.player.y, this.player.z, st);
      }
    }
  }

  private onDashEndV036(frac: number, alt: boolean): void {
    if (!this.lootActive()) return;
    const im = this.stack('impasto_slam');
    if (im > 0 && !alt && frac >= DASH_CONFIG.chargedHitThreshold) {
      this.v036Log.impasto++;
      const p = this.player;
      const dmg = Math.max(1, Math.round(this.baseHit() * (IMPASTO_DMG + 0.6 * (im - 1))));
      this.spawnBloom(p.x, p.z, p.y, IMPASTO_R);
      this.arena.splashPaint(p.x, p.z, 1.8, PALETTE.GOLD);
      for (const e of this.enemies) if (e.alive && Math.hypot(e.x - p.x, e.z - p.z) < IMPASTO_R + e.radius * 0.5) this.procDamage(e, dmg, 0.5, 1, e.x - p.x, e.z - p.z);
    }
  }

  /** Called when a strike starts (PAINT VORTEX counts strikes). */
  private onStrikeV036(): void {
    if (!this.lootActive()) return;
    const pv = this.stack('paint_vortex');
    if (pv <= 0) return;
    this.strikeCount++;
    if (this.strikeCount % VORTEX_EVERY === 0) {
      const p = this.player;
      const fx = Math.sin(p.facingAngle);
      const fz = Math.cos(p.facingAngle);
      this.vortex = { x: p.x + fx * 1.6, y: p.y, z: p.z + fz * 1.6, t: VORTEX_SECS, tick: 0.5 };
      this.v036Log.vortexes++;
    }
  }

  /** Extra damage multiplier on a player strike / dash hit (CROSSHATCH mark, SWEEPING STROKE). */
  private strikeMultV036(e: Enemy3D, slash: boolean): number {
    let m = 1;
    if (!slash || !this.lootActive()) return m;
    const ch = this.stack('crosshatch');
    if (ch > 0 && (this.crossMarks.get(e.id) ?? 0) > this.simTime) {
      this.crossMarks.delete(e.id);
      this.v036Log.crossHits++;
      m *= CROSS_MULT + 0.5 * (ch - 1);
    }
    const sw = this.stack('sweeping_stroke');
    if (sw > 0 && this.player.sweepActive) {
      this.v036Log.sweepHits++;
      m *= SWEEP_MULT + 0.25 * (sw - 1);
    }
    return m;
  }

  /** TURNCOAT PIGMENT: maybe keep a dying foe as a 10 s ally. Returns true when it turned. */
  private tryTurncoat(e: Enemy3D): boolean {
    const n = this.stack('turncoat_pigment');
    if (n <= 0 || e.isBoss || !this.lootActive()) return false;
    const coef = (this.lastHitInfo.get(e.id) ?? { coef: 1 }).coef;
    const forced = this.turncoatForce;
    if (!(forced === true || (forced === null && Math.random() < turncoatChance(n) * coef))) return false;
    e.alive = true;
    e.hp = Math.max(1, Math.round(e.maxHp * 0.6));
    e.allyTint = true;
    e.xpValue = 0;
    e.onCheckPlayerHit = (ax, _ay, az, hitRadius, _k, dx, dz) => {
      let any = false;
      for (const o of this.enemies) {
        if (!o.alive || Math.hypot(o.x - ax, o.z - az) > hitRadius + o.radius + 0.6) continue;
        this.v036Log.allyHits++;
        this.procDamage(o, Math.max(1, Math.round(this.baseHit() * 0.6)), 0.3, 1, dx, dz);
        any = true;
      }
      return any;
    };
    e.onRingCheck = () => 'none';
    e.onRingDodged = undefined;
    e.onSpawnRope = () => {
      const t = this.nearestEnemy(e.x, e.z, null);
      if (t) {
        this.v036Log.allyHits++;
        this.procDamage(t, Math.max(1, Math.round(this.baseHit() * 0.5)), 0.3, 1, t.x - e.x, t.z - e.z);
      }
    };
    this.allies.push({ e, t: TURNCOAT_SECS });
    this.v036Log.turned++;
    this.hud.spawnFloatingText(e.x, e.y + e.baseY + e.getHpBarHeight() + 0.4, e.z, 'TURNCOAT!', '#2EE6C8');
    return true;
  }

  private updateAllies(dt: number): void {
    for (let i = this.allies.length - 1; i >= 0; i--) {
      const a = this.allies[i];
      a.t -= dt;
      const e = a.e;
      if (a.t <= 0 || !this.lootActive()) {
        this.spawnBloom(e.x, e.z, e.baseY, 1.0);
        e.destroy();
        this.allies.splice(i, 1);
        continue;
      }
      e.hp = Math.max(1, e.hp); // allies are not targeted and never die early
      const t = this.nearestEnemy(e.x, e.z, null);
      const p = this.player;
      if (t) e.update(dt, this.simTime, t.x, t.y + t.baseY, t.z, 1);
      else e.update(dt, this.simTime, p.x + 1.5, p.y, p.z + 1.5, 1);
    }
  }

  private clearAllies(): void {
    for (const a of this.allies) a.e.destroy();
    this.allies = [];
  }

  /** Per-frame upkeep for the v0.3.6 items (called from updateItemRuntime). */
  private updateV036(dt: number): void {
    const p = this.player;
    // UNDERPAINTING: item max HP on top of base + shrine levels.
    const want = UNDERPAINT_HP * this.stack('underpainting') + traitVal(this.islandSave, 'vigor');
    if (p.bonusMaxHp !== want) {
      const d = want - p.bonusMaxHp;
      p.bonusMaxHp = want;
      p.maxHp = Math.max(1, p.maxHp + d);
      p.hp = Math.max(1, Math.min(p.maxHp, p.hp + Math.max(0, d)));
    }
    // UPDRAFT QUILL
    p.extraJumps = this.stack('updraft_quill') + this.stack('cloud_brush');
    if (p.airJumps !== this.jumpsSeen) {
      this.v036Log.doubleJumps += p.airJumps - this.jumpsSeen;
      this.achRun.airActs += Math.max(0, p.airJumps - this.jumpsSeen);
      if (this.mode === 'islands') this.islandSave.doubleJumps += p.airJumps - this.jumpsSeen;
      this.jumpsSeen = p.airJumps;
    }
    // TOPCOAT GLAZE
    const gl = this.stack('topcoat_glaze');
    const cap = (gl > 0 ? Math.round(GLAZE_FRAC * gl * p.maxHp) : 0) + traitVal(this.islandSave, 'primer');
    if (cap !== p.overshieldMax) {
      if (cap > p.overshieldMax) p.overshield += cap - p.overshieldMax; // a new stack arrives charged
      p.overshieldMax = cap;
    }
    p.overshield = Math.min(p.overshield, cap);
    if (cap > 0 && p.lastHurtAt >= GLAZE_DELAY && p.overshield < cap) p.overshield = Math.min(cap, p.overshield + cap * GLAZE_REGEN * dt);
    // STILL LIFE
    const sl = this.stack('still_life');
    const moving = Math.hypot(p.vx, p.vz) > 0.6 || p.isDashing || !p.grounded;
    if (moving) {
      this.stillT = 0;
      this.stillTick = 0;
    } else this.stillT += dt;
    if (sl > 0 && this.stillT >= STILL_DELAY) {
      this.stillTick += dt;
      while (this.stillTick >= STILL_TICK) {
        this.stillTick -= STILL_TICK;
        this.v036Log.stillTicks++;
        this.healPlayer(STILL_HPS * sl * STILL_TICK, 'still');
      }
    }
    // MUSE FAMILIAR: bobs over the left shoulder (1 draw call; hidden without the item).
    this.familiarCd = Math.max(0, this.familiarCd - dt);
    const fam = this.stack('muse_familiar') > 0;
    if (fam) this.ensureV036Meshes();
    const fa = p.facingAngle + 2.2;
    this.familiarPos.set(p.x + Math.sin(fa) * 0.9, p.y + 2.1 + Math.sin(this.simTime * 3) * 0.12, p.z + Math.cos(fa) * 0.9);
    if (this.familiarMesh) {
      this.familiarMesh.visible = fam;
      if (fam) {
        this.familiarMesh.position.copy(this.familiarPos);
        this.familiarMesh.rotation.y += dt * 2;
      }
    }
    if (this.laserMesh && this.laserT > 0) {
      this.laserT -= dt;
      if (this.laserT <= 0) this.laserMesh.visible = false;
    }
    if (this.boltMesh && this.boltT > 0) {
      this.boltT -= dt;
      if (this.boltT <= 0) this.boltMesh.visible = false;
    }
    // CROSSHATCH: dashing past foes marks them.
    if (p.isDashing && this.stack('crosshatch') > 0) {
      for (const e of this.enemies) if (e.alive && Math.hypot(e.x - p.x, e.z - p.z) < 1.8 + e.radius * 0.5) {
        if (!((this.crossMarks.get(e.id) ?? 0) > this.simTime)) this.v036Log.marks++;
        this.crossMarks.set(e.id, this.simTime + CROSS_SECS);
      }
    }
    p.sweepWindow = this.stack('sweeping_stroke') > 0 ? SWEEP_WINDOW : 0;
    // PAINT VORTEX
    const v = this.vortex;
    if (v) {
      if (this.stack('paint_vortex') > 0) this.ensureV036Meshes();
      v.t -= dt;
      v.tick -= dt;
      const pv = Math.max(1, this.stack('paint_vortex'));
      for (const e of this.enemies) {
        if (!e.alive || e.isBoss) continue;
        const dx = v.x - e.x;
        const dz = v.z - e.z;
        const d = Math.hypot(dx, dz);
        if (d < VORTEX_R + e.radius && d > 0.3) {
          e.x += (dx / d) * VORTEX_PULL * dt;
          e.z += (dz / d) * VORTEX_PULL * dt;
        }
      }
      if (v.tick <= 0) {
        v.tick += 0.5;
        const dmg = Math.max(1, Math.round(this.baseHit() * VORTEX_TICK * pv));
        for (const e of this.enemies) if (e.alive && Math.hypot(e.x - v.x, e.z - v.z) < VORTEX_R + e.radius * 0.5) {
          this.v036Log.vortexHits++;
          this.procDamage(e, dmg, 0.2, 1, 0.01, 0);
        }
      }
      if (this.vortexMesh) {
        this.vortexMesh.visible = true;
        this.vortexMesh.position.set(v.x, v.y + 0.06, v.z);
        this.vortexMesh.rotation.z += dt * 6;
      }
      if (v.t <= 0) {
        this.vortex = null;
        if (this.vortexMesh) this.vortexMesh.visible = false;
      }
    }
    this.updateAllies(dt);
    this.updateHoming(dt);
  }

  // ---- Alt ability: HUNTING STROKE (swordsman homing dash) ----
  private altInfo(): { id: string; name: string; cooldown: number; built: boolean } {
    const a = this.equippedAlt(this.player.hero);
    const base = ALT_CDS[a.id] ?? ALT_ABILITIES[this.player.hero].cooldown;
    // SPECTRUM CORE: alt recharges faster.
    const sc = this.lootActive() ? this.stack('spectrum_core') : 0;
    return { id: a.id, name: a.name, cooldown: base / (1 + 0.35 * sc), built: true };
  }

  /** Activate the alt ability. Returns the number of targets queued (0 = nothing in range: no cooldown spent). */
  private useAltAbility(): number {
    if (!this.altEquipped() || !this.altInfo().built || this.altCd > 0 || this.homing) return 0;
    if (this.mode === 'islands' && this.islandsHud.menuOpen) return 0;
    const altId = this.altInfo().id;
    if (altId === 'prism_parry') return this.startParry();
    if (altId === 'pigment_grenade') return this.throwGrenade();
    if (this.player.hero === 'gunslinger') {
      // v0.3.9 RAPID FIRE: x1.6 fire rate for 5 s; the 7 s cooldown runs from activation.
      this.rapidT = GUN_CONFIG.rapidSecs;
      this.altCd = this.altInfo().cooldown;
      this.v039Log.rapid++;
      this.v036Log.altUses++;
      const p = this.player;
      this.hud.spawnFloatingText(p.x, p.y + 2.6, p.z, this.altInfo().name, '#FFD36B');
      soundManager.play('shield_up', 0.7, 300);
      return 1;
    }
    const p = this.player;
    const chain: Enemy3D[] = [];
    let cx = p.x;
    let cz = p.z;
    let range = HOMING_RANGE;
    for (let k = 0; k < HOMING_TARGETS; k++) {
      let best: Enemy3D | null = null;
      let bd = range;
      for (const e of this.enemies) {
        if (!e.alive || chain.includes(e) || Math.abs(e.y + e.baseY - p.y) > 2.5) continue;
        const d = Math.hypot(e.x - cx, e.z - cz);
        if (d <= bd) {
          bd = d;
          best = e;
        }
      }
      if (!best) break;
      chain.push(best);
      cx = best.x;
      cz = best.z;
      range = HOMING_CHAIN;
    }
    if (!chain.length) {
      this.hud.spawnFloatingText(p.x, p.y + 2.4, p.z, 'NO TARGET', '#E9E4DA');
      return 0;
    }
    this.altCd = this.altInfo().cooldown;
    this.v036Log.altUses++;
    this.homing = { ids: chain.map((e) => e.id), idx: 0, leg: false, hits: 0 };
    this.hud.spawnFloatingText(p.x, p.y + 2.6, p.z, this.altInfo().name, '#FF5ADC');
    return chain.length;
  }

  // ---- v0.4.1 alt: PRISM PARRY (Huekeeper) ----
  private startParry(): number {
    const p = this.player;
    this.parryT = PARRY_WINDOW;
    this.altCd = this.altInfo().cooldown;
    this.v041.parries++;
    this.v036Log.altUses++;
    p.cancelDashCharge();
    this.hud.spawnFloatingText(p.x, p.y + 2.6, p.z, 'PRISM PARRY', '#B8F4FF');
    soundManager.play('shield_up', 0.8, 500);
    this.ensureAltMeshes();
    return 1;
  }

  /** A blocked hit: prismatic counter-burst around the hero, brief invulnerability, the window closes. */
  private parryCounter(): void {
    const p = this.player;
    this.parryT = 0;
    this.v041.parryBlocks++;
    this.v041.parryBursts++;
    p.invulnTimer = Math.max(p.invulnTimer, PARRY_INVULN);
    const dmg = Math.max(1, Math.round(this.baseHit() * PARRY_DMG));
    for (const e of this.enemies) if (e.alive && !e.allyTint && Math.hypot(e.x - p.x, e.z - p.z) < PARRY_R + e.radius * 0.5 && Math.abs(e.y + e.baseY - p.y) < 3) this.onHitEnemy(e, dmg, e.x - p.x, e.z - p.z);
    this.spawnBloom(p.x, p.z, p.y, PARRY_R, 1);
    this.arena.splashPaint(p.x, p.z, 2.2, PALETTE.CYAN);
    this.hud.spawnFloatingText(p.x, p.y + 2.9, p.z, 'PARRY!', '#FFFFFF', 'crit');
    this.triggerShake(0.14, 0.3);
    this.hitstopTimer = Math.max(this.hitstopTimer, 0.07);
    soundManager.playCue('crit_hit');
    Rumble.kill();
  }

  // ---- v0.4.1 alt: PIGMENT GRENADE (Splatter Jack) ----
  private throwGrenade(): number {
    const p = this.player;
    // Aim: the right-stick aim (or facing); snaps gently onto a foe inside a 35 degree cone up to 11 m.
    const a = p.aimFacing ?? p.facingAngle;
    let dx = Math.sin(a);
    let dz = Math.cos(a);
    let dist = GRENADE_RANGE;
    let best = 0.82;
    let tx = dx;
    let tz = dz;
    for (const e of this.enemies) {
      if (!e.alive || e.allyTint) continue;
      const ex = e.x - p.x;
      const ez = e.z - p.z;
      const d = Math.hypot(ex, ez);
      if (d < 0.5 || d > 11) continue;
      const dot = (ex * dx + ez * dz) / d;
      if (dot > best) {
        best = dot;
        dist = d;
        tx = ex / d;
        tz = ez / d;
      }
    }
    dx = tx;
    dz = tz;
    const T = GRENADE_FLIGHT;
    this.grenade = { x: p.x + dx * 0.5, y: p.y + 1.4, z: p.z + dz * 0.5, vx: (dx * (dist - 0.5)) / T, vz: (dz * (dist - 0.5)) / T, vy: 4.9 * T - 1.4 / T, t: 0, floor: p.y };
    this.altCd = this.altInfo().cooldown;
    this.v041.grenades++;
    this.v036Log.altUses++;
    this.ensureAltMeshes();
    this.hud.spawnFloatingText(p.x, p.y + 2.6, p.z, 'PIGMENT GRENADE', '#D946EF');
    soundManager.play('dash', 0.6, -300);
    return 1;
  }

  private ensureAltMeshes(): void {
    if (this.grenadeMesh) return;
    this.grenadeMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.26, 1), new THREE.MeshBasicMaterial({ color: 0xd946ef, toneMapped: false }));
    this.grenadeMesh.visible = false;
    this.grenadeMesh.castShadow = false;
    this.scene.add(this.grenadeMesh);
    this.parryMesh = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.09, 6, 28), new THREE.MeshBasicMaterial({ color: 0xb8f4ff, transparent: true, opacity: 0.85, toneMapped: false, depthWrite: false }));
    this.parryMesh.rotation.x = Math.PI / 2;
    this.parryMesh.visible = false;
    this.parryMesh.castShadow = false;
    this.scene.add(this.parryMesh);
  }

  private updateAltFx(dt: number): void {
    const p = this.player;
    if (this.parryT > 0) {
      this.parryT -= dt;
      if (this.parryT <= 0) {
        this.parryT = 0;
        this.v041.parryWhiffs++;
      }
    }
    if (this.parryMesh) {
      this.parryMesh.visible = this.parryT > 0;
      if (this.parryT > 0) {
        this.parryMesh.position.set(p.x, p.y + 1.0, p.z);
        const k = 1 + (PARRY_WINDOW - this.parryT) * 0.8;
        this.parryMesh.scale.set(k, k, k);
        (this.parryMesh.material as THREE.MeshBasicMaterial).color.setHSL((this.simTime * 2.5) % 1, 0.9, 0.7);
      }
    }
    const g = this.grenade;
    if (g) {
      g.t += dt;
      g.x += g.vx * dt;
      g.z += g.vz * dt;
      g.y += g.vy * dt;
      g.vy -= 9.8 * dt;
      if (this.grenadeMesh) {
        this.grenadeMesh.visible = true;
        this.grenadeMesh.position.set(g.x, g.y, g.z);
        this.grenadeMesh.rotation.x += dt * 9;
      }
      if (g.t >= GRENADE_FLIGHT || (g.vy < 0 && g.y <= g.floor + 0.2)) this.explodeGrenade(g);
    } else if (this.grenadeMesh) this.grenadeMesh.visible = false;
  }

  private explodeGrenade(g: { x: number; z: number; floor: number }): void {
    this.grenade = null;
    if (this.grenadeMesh) this.grenadeMesh.visible = false;
    this.v041.grenadeBlasts++;
    const dmg = Math.max(1, Math.round(this.baseHit() * GRENADE_DMG));
    for (const e of this.enemies) {
      if (!e.alive || e.allyTint || Math.hypot(e.x - g.x, e.z - g.z) > GRENADE_R + e.radius * 0.5) continue;
      this.v041.grenadeHits++;
      this.onHitEnemy(e, dmg, e.x - g.x, e.z - g.z, true);
    }
    if (this.puddles.length >= POOL_MAX + 2) this.puddles.shift();
    this.puddles.push({ x: g.x, z: g.z, y: g.floor, t: GRENADE_SLOW_SECS, r: GRENADE_R });
    this.spawnBloom(g.x, g.z, g.floor, GRENADE_R, 1);
    this.arena.splashPaint(g.x, g.z, GRENADE_R * 0.9, 0xd946ef);
    this.triggerShake(0.12, 0.25);
    soundManager.play('paint_splash', 0.9, -200);
  }

  private updateHoming(_dt: number): void {
    const h = this.homing;
    if (!h) return;
    const p = this.player;
    if (h.leg) {
      if (p.isDashing) return;
      // Leg finished: strike the target if we reached it.
      const e = this.enemies.find((q) => q.id === h.ids[h.idx] && q.alive);
      if (e && Math.hypot(e.x - p.x, e.z - p.z) < 2.4 + e.radius) {
        h.hits++;
        this.v036Log.homingHits++;
        const dmg = Math.round(PLAYER_CONFIG.baseDamage * HOMING_DMG * p.boons.damageMult);
        this.onHitEnemy(e, dmg, e.x - p.x, e.z - p.z);
        this.arena.splashPaint(e.x, e.z, 1.2, PALETTE.CYAN);
      }
      h.leg = false;
      h.idx++;
    }
    while (h.idx < h.ids.length) {
      const e = this.enemies.find((q) => q.id === h.ids[h.idx] && q.alive);
      if (!e) {
        h.idx++;
        continue;
      }
      const dx = e.x - p.x;
      const dz = e.z - p.z;
      const d = Math.hypot(dx, dz);
      p.forceDash(dx, dz, Math.max(0.05, d - 0.9), 30);
      h.leg = true;
      return;
    }
    this.v036Log.lastChain = h.hits;
    this.homing = null;
  }

  private resetItemRuntime(): void {
    this.stains.clear();
    this.rapidT = 0;
    this.endShroud();
    this.clearAllies();
    this.vortex = null;
    if (this.vortexMesh) this.vortexMesh.visible = false;
    this.crossMarks.clear();
    this.homing = null;
    this.altCd = 0;
    this.parryT = 0;
    this.grenade = null;
    if (this.grenadeMesh) this.grenadeMesh.visible = false;
    if (this.parryMesh) this.parryMesh.visible = false;
    this.player.overshieldMax = 0;
    this.strikeCount = 0;
    this.stillT = 0;
    this.player.overshield = 0;
    this.flurryT = 0;
    this.flurryStacks = 0;
    this.gessoT = 0;
    this.hitCounter = 0;
  }

  /** v0.3.4 per-frame item timers: DRYBRUSH FLURRY countdown, GESSO COAT shield priming, MADDER STAIN bleed ticks. */
  private updateItemRuntime(dt: number): void {
    this.updateV036(dt);
    if (this.flurryT > 0) {
      this.flurryT -= dt;
      if (this.flurryT <= 0) this.flurryStacks = 0;
    }
    const gc = this.stack('gesso_coat');
    if (gc > 0 && !this.player.shieldActive) {
      this.gessoT += dt;
      if (this.gessoT >= gessoSeconds(gc)) {
        this.gessoT = 0;
        if (this.player.grantShield()) {
          this.procLog.gesso++;
          this.hud.spawnFloatingText(this.player.x, this.player.y + 2.6, this.player.z, 'GESSO SHIELD', '#F4F1EA');
        }
      }
    } else this.gessoT = 0;
    if (this.stains.size) {
      for (const [id, st] of this.stains) {
        const e = this.enemies.find((q) => q.id === id);
        if (!e || !e.alive) {
          this.stains.delete(id);
          continue;
        }
        st.t -= dt;
        st.tick -= dt;
        if (st.tick <= 0) {
          st.tick += STAIN_STEP;
          const d = Math.max(1, Math.round(this.baseHit() * STAIN_TICK * st.stacks));
          this.procLog.stainTicks++;
          this.lastHitInfo.set(e.id, { coef: PROC_COEF.trail, depth: 1 });
          e.takeDamage(d, 0.01, 0);
          this.hud.spawnFloatingText(e.x, e.y + e.baseY + e.getHpBarHeight() - 0.3, e.z, `${d}`, '#B3243A', 'proc');
        }
        if (st.t <= 0) this.stains.delete(id);
      }
    }
  }

  /** v0.3.1 Andy's relic sting by rarity + the quieter pickup banner (drops, debug giveItem). */
  private relicSting(rarity: Rarity): void {
    soundManager.playCue(`relic_pickup_${rarity}`);
    soundManager.playCue('pickup_banner');
    if (rarity === 'legendary') soundManager.duck(1.8);
  }

  /** v0.3.1 chest reveal: chest_open_<rarity> (chest_free_open for the free sketch box) + pickup_banner; no relic sting. */
  private chestSting(kind: ChestKind | 'secret', rarity: Rarity, detune = 0): void {
    const cue = kind === 'free' ? 'chest_free_open' : `chest_open_${rarity}`;
    const d = kind === 'large' ? -200 : detune + (Math.random() - 0.5) * (rarity === 'common' ? 120 : 80);
    soundManager.playCue(cue, 1, kind === 'free' ? (Math.random() - 0.5) * 160 : d);
    soundManager.playCue('pickup_banner');
    if (kind !== 'free' && rarity === 'legendary') soundManager.duck(2.5);
  }

  /** Give an item (stack +n) or a timed buff (refreshes its timer). Shows the pickup banner. */
  private giveLoot(id: string, n = 1, banner = true, sound = true): boolean {
    const sv = this.lootStore();
    const persist = (): void => {
      if (this.mode !== 'arena') saveIslandSave(this.islandSave);
    };
    const it = itemDef(id);
    this.glazeRefill();
    if (it) {
      sv.items[id] = (sv.items[id] ?? 0) + n;
      this.procLog.items += n;
      const mm = metaOf(this.islandSave);
      if (!mm.seenItems.includes(id)) {
        mm.seenItems.push(id);
        this.metaDirty = true;
      }
      persist();
      if (banner) {
        const cnt = sv.items[id];
        const ic = ITEM_ICONS[id];
        this.hud.showToast(it.name + (cnt > 1 ? `  x${cnt}` : ''), `${RARITY_NAMES[it.rarity]} · ${it.desc}`, RARITY_COLORS[it.rarity], ic ? iconUrl(ic) : undefined, 2200);
        if (sound) this.relicSting(it.rarity);
      }
      return true;
    }
    const bf = buffDef(id);
    if (bf) {
      const cur = sv.buffs.find((b) => b.id === id);
      if (cur) cur.t = bf.seconds;
      else sv.buffs.push({ id, t: bf.seconds });
      this.procLog.buffs++;
      persist();
      if (banner) {
        const ic = ITEM_ICONS[id];
        this.hud.showToast(bf.name, `BUFF · ${bf.desc}`, RARITY_COLORS.buff, ic ? iconUrl(ic) : undefined, 2000);
        soundManager.play('shield_up', 0.7, 300);
      }
      return true;
    }
    return false;
  }

  private lootCost(p: PickupState): number {
    if (p.def.kind !== 'loot' || p.def.loot === 'free') return 0;
    return Math.max(1, Math.round(p.def.baseXp * difficultyFor(Math.max(1, p.island)).xpScale));
  }

  /** Open a loot chest: pay carried XP (lowers vibrance!), roll an item, banner it. */
  private openLootChest(pk: PickupState): boolean {
    if (!this.decor || pk.done) return false;
    const cost = this.lootCost(pk);
    if (this.carriedXp < cost) {
      if (this.simTime - this.lootNeedMsgAt > 0.8) {
        this.lootNeedMsgAt = this.simTime;
        this.hud.spawnFloatingText(pk.def.x, pk.def.y + 1.6, pk.def.z, `NEED ${cost} XP`, '#E9E4DA');
        soundManager.play('ui_click', 0.5, -600);
      }
      return false;
    }
    this.carriedXp -= cost;
    this.decor.markDone(pk);
    const kind: ChestKind = pk.def.loot ?? 'small';
    if (kind === 'free') {
      if (!this.islandSave.chests.includes(pk.def.id)) this.islandSave.chests.push(pk.def.id);
    } else this.runPickups.add(pk.def.id);
    let it = heroItem(pk.def.rarity ? itemFromRarity(pk.def.rarity, Math.random) : rollItem(kind, this.stats.luck, Math.random), this.player.hero, Math.random);
    // v0.3.6: a large chest may hold a hero ATTACK UPGRADE of its rarity instead.
    if (kind === 'large' && (this.forceAttackDrop || Math.random() < ATTACK_DROP_LARGE)) {
      const pool = attackItems(this.player.hero, it.rarity === 'legendary' ? 'legendary' : 'uncommon');
      it = pool[Math.floor(Math.random() * pool.length) % pool.length];
    }
    this.procLog.chests++;
    this.lastLoot = { id: it.id, name: it.name, rarity: it.rarity, chest: kind, cost };
    this.chestSting(kind, it.rarity);
    if (cost > 0) this.hud.spawnFloatingText(pk.def.x, pk.def.y + 1.9, pk.def.z, `-${cost} XP`, '#BFD8FF');
    this.giveLoot(it.id, 1, true, false);
    this.spawnBloom(pk.def.x, pk.def.z, pk.def.y, 1.2);
    Rumble.dashReset();
    return true;
  }

  private onKillEnemy(enemy: Enemy3D): void {
    if (!enemy.allyTint) {
      this.runStats.kills++;
      if (enemy.isBoss) this.runStats.bosses++;
    }
    if (this.lootActive()) this.procOnKill(enemy);
    this.recordKill(enemy);
    if (this.lootActive() && this.stack('vampiric_pigment') > 0) {
      this.v041.vampHeals++;
      this.healPlayer(VAMP_HP * this.stack('vampiric_pigment'), 'vampiric');
    }
    this.shroudPhantoms.delete(enemy.id);
    this.satHits.delete(enemy.id);
    if (this.player.hero === 'gunslinger' && this.shroudT > 0 && this.stack('shroud_roll') > 0) {
      // SHROUD ROLL: a kill while shrouded refunds the roll.
      this.player.resetDashCooldown();
      this.v039Log.shroudResets++;
      this.hud.spawnFloatingText(this.player.x, this.player.y + 2.9, this.player.z, 'ROLL RESET', '#8FD6C8');
    }
    if (this.mode === 'islands' && enemy.xpValue > 0) {
      // v0.2.8 MASTERPIECE: the killing blow landed while the vibrance tier read AWAKENED (combo 35+).
      const masterpiece = enemy.isBoss && this.vib.tier >= 4;
      const topY = enemy.y + enemy.baseY + enemy.getHpBarHeight() + 0.6;
      if (masterpiece) {
        const award = enemy.xpValue * 2;
        this.islandSave.banked += award; // straight into BANKED: safe from death
        this.hud.spawnFloatingText(enemy.x, topY, enemy.z, `+${award} XP BANKED`, '#FFD76A');
        this.hud.showToast(`+${award} XP BANKED`, `TOTAL BANKED ${this.islandSave.banked}`, '#FFD76A', undefined, 2000);
        this.lastBossKill = { awakened: true, xp: enemy.xpValue, bankedAdded: award, carriedAdded: 0, island: enemy.islandIndex };
      } else {
        const gain = Math.round(enemy.xpValue * this.stats.xpMult);
        this.carriedXp += gain;
        this.hud.spawnFloatingText(enemy.x, topY, enemy.z, `+${gain} XP`, '#F4A261');
        if (enemy.isBoss) this.lastBossKill = { awakened: false, xp: enemy.xpValue, bankedAdded: 0, carriedAdded: enemy.xpValue, island: enemy.islandIndex };
      }
      if (enemy.isBoss) {
        if (masterpiece) this.masterpieceBurst(enemy.x, enemy.z, enemy.baseY);
        // A wandering (random) colossus is a bonus fight: it never founds a NEW HOME.
        if (!enemy.randomBoss && this.swarmKilled(enemy)) this.onBossDefeated(enemy.islandIndex, masterpiece);
      }
    }
    if (this.lootActive()) this.threatDrop(enemy);
    const bonus = enemy.kind === 'dock_capstan' ? 350 : 120;
    this.score += bonus + this.combo * 15;
    const dashKill = this.lastKillDash;
    this.lastKillDash = false;
    this.spawnBloom(enemy.x, enemy.z, enemy.baseY, dashKill ? 3.5 : 2.1, dashKill ? 1 : 0);
    this.arena.splashPaint(enemy.x - 0.55, enemy.z - 0.4, 1.35, PALETTE.VERMILION);
    this.arena.splashPaint(enemy.x + 0.55, enemy.z + 0.4, 1.25, PALETTE.CRIMSON);
  }

  private updateRopes(dt: number): void {
    for (let i = this.ropes.length - 1; i >= 0; i--) {
      const r = this.ropes[i];
      r.life -= dt;
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.z += r.vz * dt;
      r.mesh.position.set(r.x, r.y, r.z);
      r.mesh.rotation.y += dt * 12;

      const distXZ = Math.hypot(r.x - this.player.x, r.z - this.player.z);
      const distY = Math.abs(r.y - (this.player.y + 0.9));
      if (distXZ <= PLAYER_CONFIG.radius + 0.35 && distY <= 1.2) {
        const snared = this.player.applySnare(1.1);
        if (snared) {
          Rumble.snare();
          this.hud.spawnFloatingText(this.player.x, this.player.y + 2.4, this.player.z, 'SNARED!', '#FF9F1C');
        }
        this.scene.remove(r.mesh);
        this.ropes.splice(i, 1);
        continue;
      }

      if (
        r.life <= 0 ||
        r.y <= 0.1 ||
        Math.abs(r.x) > ARENA_HALF_W + 1.5 ||
        Math.abs(r.z) > ARENA_HALF_D + 1.5
      ) {
        this.scene.remove(r.mesh);
        this.ropes.splice(i, 1);
      }
    }
  }

  // ============================== v0.3.9 SPLATTER JACK ==============================
  private static loadHero(): HeroId {
    try {
      return window.localStorage.getItem('chromawake.hero') === 'gunslinger' ? 'gunslinger' : 'swordsman';
    } catch {
      return 'swordsman';
    }
  }

  /** Switch the playable hero (body, upgrade filter, alt ability). persist: remember it as the last pick. */
  public setHero(h: HeroId, persist = true): void {
    this.player.setHero(h);
    setCaster(this.player.model, 'hero');
    this.islandsHud.hero = h;
    this.bolts.clear();
    this.gunCd = 0;
    this.rapidT = 0;
    this.endShroud();
    this.puddles = [];
    this.satHits.clear();
    this.altCd = 0;
    this.player.rollCooldownBase = ROLL_CONFIG.cooldown;
    if (persist) {
      try {
        window.localStorage.setItem('chromawake.hero', h);
      } catch {
        /* ignore */
      }
    }
    if (this.mode === 'islands' && this.islandSave && this.islandSave.hero !== h) {
      this.islandSave.hero = h;
      saveIslandSave(this.islandSave);
    }
  }

  /** B / Shift: roll toward the move direction, else the aim direction (standing still). */
  private updateRollInput(held: boolean, moveX: number, moveZ: number): void {
    const p = this.player;
    const edge = held && !this.dashPrevHeld;
    this.dashPrevHeld = held;
    if (!edge && !(this.botInput && held)) return;
    const moving = Math.hypot(moveX, moveZ) > 0.05;
    const dx = moving ? moveX : this.lastAimDir.x;
    const dz = moving ? moveZ : this.lastAimDir.z;
    p.rollCooldownBase = this.lootActive() && this.stack('shroud_roll') > 0 ? ROLL_CONFIG.shroudCooldown : ROLL_CONFIG.cooldown;
    if (!p.tryRoll(dx, dz)) return;
    this.v039Log.rolls++;
    Rumble.dashReset();
    if (this.lootActive() && this.stack('shroud_roll') > 0) this.startShroud();
  }

  private startShroud(): void {
    const n = this.stack('shroud_roll');
    this.shroudT = ROLL_CONFIG.shroudSecs + 0.5 * Math.max(0, n - 1);
    this.player.invulnTimer = Math.max(this.player.invulnTimer, ROLL_CONFIG.shroudInvuln);
    this.shroudPhantoms.clear();
    this.v039Log.shrouds++;
    this.setShroudLook(true);
    const p = this.player;
    this.hud.spawnFloatingText(p.x, p.y + 2.6, p.z, 'SHROUDED', '#8FD6C8');
  }

  private endShroud(): void {
    if (this.shroudT > 0 || this.shroudPhantoms.size) this.setShroudLook(false);
    this.shroudT = 0;
    this.shroudPhantoms.clear();
  }

  private setShroudLook(on: boolean): void {
    this.player.model.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.name.endsWith('_outline')) return;
      const m = o.material as THREE.Material;
      m.transparent = on;
      m.opacity = on ? 0.4 : 1;
      m.needsUpdate = true;
    });
  }

  /** Where an enemy thinks the hero is: the hero, or (shrouded) a phantom spot it wanders around away from him. */
  private enemyTarget(e: Enemy3D): { x: number; y: number; z: number } {
    const p = this.player;
    if (this.shroudT <= 0) return { x: p.x, y: p.y, z: p.z };
    let ph = this.shroudPhantoms.get(e.id);
    if (!ph) {
      const ax = e.x - p.x;
      const az = e.z - p.z;
      const l = Math.max(0.01, Math.hypot(ax, az));
      // A spot on the far side of the enemy (away from the hero), so a wandering foe drifts off.
      ph = { x: e.x + (ax / l) * 5, z: e.z + (az / l) * 5, a: Math.random() * Math.PI * 2 };
      this.shroudPhantoms.set(e.id, ph);
    }
    const a = ph.a + this.simTime * 0.9;
    return { x: ph.x + Math.cos(a) * 2, y: e.y + e.baseY, z: ph.z + Math.sin(a) * 2 };
  }

  private autoAimTarget(): Enemy3D | null {
    const p = this.player;
    const fa = p.facingAngle;
    let best: Enemy3D | null = null;
    let bd = GUN_CONFIG.autoAimRange;
    for (const e of this.enemies) {
      if (!e.alive || Math.abs(e.y + e.baseY - p.y) > 2.5) continue;
      const dx = e.x - p.x;
      const dz = e.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > bd || d < 0.05) continue;
      let off = Math.atan2(dx, dz) - fa;
      while (off > Math.PI) off -= Math.PI * 2;
      while (off < -Math.PI) off += Math.PI * 2;
      if (Math.abs(off) > GUN_CONFIG.autoAimCone) continue;
      bd = d;
      best = e;
    }
    return best;
  }

  /** Twin-stick fire: right stick aims (past the deadzone it also fires), RT / X / J / mouse hold fires; idle stick auto-aims. */
  private updateGun(dt: number): void {
    const p = this.player;
    this.rapidT = Math.max(0, this.rapidT - dt);
    let aim: { x: number; z: number } | null = null;
    let fire = this.debugFire;
    if (this.botInput) {
      if (this.botStrikeAt) {
        aim = { x: this.botStrikeAt.x - p.x, z: this.botStrikeAt.z - p.z };
        fire = true;
      }
    } else if (this.debugGunAim) {
      aim = { ...this.debugGunAim };
    } else if (this.pad.connected && this.pad.right.mag > 0) {
      aim = stickToWorld(this.pad.right.x, this.pad.right.y);
      if (this.pad.right.mag > GUN_CONFIG.fireDeadzone) fire = true;
    } else if (this.mouseNdc && (this.mouseHeld || !this.pad.connected)) {
      this.raycaster.setFromCamera(new THREE.Vector2(this.mouseNdc.x, this.mouseNdc.y), this.camera);
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(p.y + 1.2));
      if (this.raycaster.ray.intersectPlane(plane, this.rayHitPoint)) aim = { x: this.rayHitPoint.x - p.x, z: this.rayHitPoint.z - p.z };
    }
    const k = this.keysDown;
    if (k.has('KeyJ') || k.has('KeyZ') || this.mouseHeld) fire = true;
    if (this.pad.connected && (this.pad.isDown('rt') || this.pad.isDown('x'))) fire = true;
    let auto = false;
    if ((!aim || Math.hypot(aim.x, aim.z) < 1e-3) && fire) {
      const t = this.autoAimTarget();
      if (t) {
        aim = { x: t.x - p.x, z: t.z - p.z };
        auto = true;
      }
    }
    const hasAim = !!aim && Math.hypot(aim.x, aim.z) > 1e-3;
    if (hasAim) {
      const l = Math.hypot(aim!.x, aim!.z);
      this.lastAimDir = { x: aim!.x / l, z: aim!.z / l };
    }
    p.aimFacing = hasAim || fire ? (hasAim ? Math.atan2(this.lastAimDir.x, this.lastAimDir.z) : p.facingAngle) : null;
    if (this.jackUseLatch) fire = false; // v0.3.10: this press opened a chest / smashed a crate
    const rate = p.attackSpeed * (this.rapidT > 0 ? GUN_CONFIG.rapidMult : 1);
    // v0.3.11: fire rate keeps scaling down to GUN_CONFIG.minInterval; past it the extra speed becomes bolt damage.
    const ivl = GUN_CONFIG.shotInterval / rate;
    const eff = Math.max(GUN_CONFIG.minInterval, ivl);
    this.gunOverflow = eff / ivl;
    this.gunCd -= dt * (GUN_CONFIG.shotInterval / eff);
    if (!fire || p.isDashing) {
      this.gunCd = Math.max(0, this.gunCd);
      return;
    }
    const dir = hasAim ? this.lastAimDir : { x: Math.sin(p.facingAngle), z: Math.cos(p.facingAngle) };
    let n = 0;
    while (this.gunCd <= 0 && n < 8) {
      this.fireBolt(dir.x, dir.z, auto);
      this.gunCd += GUN_CONFIG.shotInterval;
      n++;
    }
    if (this.gunCd < 0) this.gunCd = 0;
  }

  private fireBolt(dx: number, dz: number, auto: boolean): void {
    const p = this.player;
    this.gunSide = 1 - this.gunSide;
    const side = this.gunSide === 0 ? 1 : -1;
    // Muzzle: the pistol that fires (alternating), a little ahead of the hero.
    const px = -dz * 0.38 * side;
    const pz = dx * 0.38 * side;
    const color = this.rapidT > 0 ? 0xffd36b : this.gunSide === 0 ? 0x2ee6c8 : 0xe8a23a;
    const bounces = this.lootActive() && this.stack('carom_glaze') > 0 ? 1 : 0;
    this.bolts.fire(p.x + px + dx * 0.6, p.y + 1.15, p.z + pz + dz * 0.6, dx, dz, GUN_CONFIG.range * p.boons.slashRangeMult, color, bounces);
    p.gunPose = 0.22;
    p.gunSide = this.gunSide;
    this.v039Log.shots++;
    this.v039Log.lastAim = { x: dx, z: dz };
    this.v039Log.lastAuto = auto;
    if (auto) this.v039Log.autoAimed++;
    soundManager.play('slash', 0.32, 900 + (this.gunSide ? 120 : -60) + (Math.random() - 0.5) * 80); // placeholder pistol sfx (Andy's later)
  }

  private updateBolts(dt: number): void {
    if (this.bolts.alive === 0) return;
    const targets: BoltTarget[] = this.enemies.map((e) => ({ id: e.id, x: e.x, y: e.y + e.baseY + 1.0, z: e.z, radius: e.radius, alive: e.alive && !this.isAlly(e) }));
    // v0.3.10: loot chests and breakable crates are bolt targets too (negative ids): shooting a chest opens it, a bolt smashes a crate.
    const objs: PickupState[] = [];
    if (this.decor && this.mode === 'islands') {
      for (const pk of this.decor.pickups) {
        if (pk.done || (pk.def.kind !== 'loot' && pk.def.kind !== 'crate')) continue;
        objs.push(pk);
        targets.push({ id: -objs.length, x: pk.def.x, y: pk.def.y + 0.6, z: pk.def.z, radius: pk.def.kind === 'crate' ? 0.55 : 0.7, alive: true });
      }
    }
    this.bolts.update(dt, targets, () => false, (b, t) => {
      if (t.id < 0) {
        const pk = objs[-t.id - 1];
        if (pk && !pk.done) {
          if (pk.def.kind === 'crate') this.grantPickup(pk);
          else this.openLootChest(pk);
        }
        return;
      }
      this.onBoltHit(b, t);
    });
  }

  /**
   * v0.3.10: SPLATTER JACK opens loot chests with his fire button. A fresh press of X / RT (gamepad), J / Z (keyboard) or the
   * left mouse button while standing within 2.4 m of a loot chest opens it instead of firing; the hold is latched so the
   * same press does not start shooting once the chest is open. A press next to a breakable crate smashes it the same way.
   */
  private updateJackUse(): void {
    const down = this.keysDown.has('KeyJ') || this.keysDown.has('KeyZ') || this.mouseHeld || (this.pad.connected && (this.pad.isDown('x') || this.pad.isDown('rt')));
    const pressed = down && !this.jackUseWasDown;
    this.jackUseWasDown = down;
    if (!down) this.jackUseLatch = false;
    if (!pressed || this.mode !== 'islands' || !this.decor) return;
    const p = this.player;
    let chest: PickupState | null = null;
    let cd = 2.4;
    const crates: PickupState[] = [];
    for (const pk of this.decor.pickups) {
      if (pk.done) continue;
      const d = pk.def;
      const dxz = Math.hypot(d.x - p.x, d.z - p.z);
      if (d.kind === 'loot' && Math.abs(p.y - d.y) < 1.0 && dxz < cd) {
        cd = dxz;
        chest = pk;
      } else if (d.kind === 'crate' && Math.abs(p.y - d.y) < 1.5 && dxz < 2.2) crates.push(pk);
    }
    if (chest) {
      this.openLootChest(chest);
      this.jackUseLatch = true;
    } else if (crates.length) {
      for (const c of crates) this.grantPickup(c);
      this.jackUseLatch = true;
    }
  }

  private isAlly(e: Enemy3D): boolean {
    return !!(e as unknown as { ally?: boolean }).ally;
  }

  private onBoltHit(b: Bolt, t: BoltTarget): void {
    const e = this.enemies.find((q) => q.id === t.id);
    if (!e || !e.alive) return;
    const p = this.player;
    const dmg = Math.max(1, Math.round(GUN_CONFIG.damage * p.boons.damageMult * (1 + Math.min(0.6, this.combo * 0.025)) * b.dmgMult * this.gunOverflow));
    this.v039Log.hits++;
    this.onHitEnemy(e, dmg, b.dx, b.dz, true);
    if (!this.lootActive()) return;
    const cg = this.stack('carom_glaze');
    if (cg > 0 && b.bounces > 0) {
      let best: Enemy3D | null = null;
      let bd = CAROM_RANGE;
      for (const o of this.enemies) {
        if (o === e || !o.alive || this.isAlly(o)) continue;
        const d = Math.hypot(o.x - e.x, o.z - e.z);
        if (d < bd) {
          bd = d;
          best = o;
        }
      }
      if (best) {
        const nb = this.bolts.fire(e.x, b.y, e.z, best.x - e.x, best.z - e.z, CAROM_RANGE + 1, 0xb07cff, 0);
        nb.dmgMult = CAROM_DMG + 0.15 * (cg - 1);
        nb.skipId = e.id;
        this.v039Log.caroms++;
      }
    }
    const pr = this.stack('pooling_rounds');
    if (pr > 0 && Math.random() < (POOL_CHANCE + 0.1 * (pr - 1)) * PROC_COEF.bolt * (this.forcePool ? 1e9 : 1)) {
      if (this.puddles.length >= POOL_MAX) this.puddles.shift();
      this.puddles.push({ x: e.x, z: e.z, y: e.baseY, t: POOL_SECS });
      this.arena.splashPaint(e.x, e.z, POOL_R * 0.8, 0x2f4fb8);
      this.spawnBloom(e.x, e.z, e.baseY, POOL_R);
      this.v039Log.puddles++;
    }
    const sp = this.stack('saturation_point');
    if (sp > 0 && e.alive) {
      const cur = this.satHits.get(e.id);
      const c = cur && this.simTime - cur.t <= SAT_WINDOW ? { n: cur.n + 1, t: this.simTime } : { n: 1, t: this.simTime };
      if (c.n >= SAT_HITS) {
        this.satHits.delete(e.id);
        this.v039Log.saturations++;
        const bd = Math.max(1, Math.round(GUN_CONFIG.damage * p.boons.damageMult * this.stats.damageMult * (SAT_DMG + 0.5 * (sp - 1)) * 2));
        this.spawnBloom(e.x, e.z, e.baseY, SAT_R);
        soundManager.play('paint_splash', 0.8, -200);
        for (const o of this.enemies) if (o.alive && !this.isAlly(o) && Math.hypot(o.x - e.x, o.z - e.z) < SAT_R + o.radius * 0.5) this.procDamage(o, bd, 0.5, 1, o.x - e.x, o.z - e.z);
      } else this.satHits.set(e.id, c);
    }
  }
  private forcePool = false;

  private updateJackFx(dt: number): void {
    if (this.shroudT > 0) {
      this.shroudT -= dt;
      if (this.shroudT <= 0) this.endShroud();
    }
    if (this.puddles.length) {
      for (const q of this.puddles) q.t -= dt;
      this.puddles = this.puddles.filter((q) => q.t > 0);
    }
  }

  private readInputs(): {
    moveX: number;
    moveZ: number;
    jumpPressed: boolean;
    dashHeld: boolean;
    dashAim: { x: number; z: number } | null;
    strikePressed: boolean;
    strikeFromPad: boolean;
  } {
    if (this.botInput) {
      const b = this.botInput();
      this.botStrikeAt = b.strikeAt;
      return { moveX: b.moveX, moveZ: b.moveZ, jumpPressed: b.jump, dashHeld: b.dash, dashAim: b.aim, strikePressed: !!b.strikeAt, strikeFromPad: false };
    }
    let screenX = 0;
    let screenY = 0;
    if (this.keysDown.has('ArrowLeft') || this.keysDown.has('KeyA')) screenX -= 1;
    if (this.keysDown.has('ArrowRight') || this.keysDown.has('KeyD')) screenX += 1;
    if (this.keysDown.has('ArrowUp') || this.keysDown.has('KeyW')) screenY -= 1;
    if (this.keysDown.has('ArrowDown') || this.keysDown.has('KeyS')) screenY += 1;

    let jumpPressed = this.consumeJustPressed('Space');
    if (jumpPressed && this.v037.elevatorReady) {
      jumpPressed = false;
      this.v037.elevatorPress = true;
    }
    const dashHeld = this.isDashHeld();
    let strikePressed = this.consumeJustPressed('KeyJ') || this.consumeJustPressed('KeyZ');

    // Hardware gamepad support (see input/GamepadInput.ts)
    let strikeFromPad = false;
    if (this.pad.connected) {
      if (this.pad.left.mag > 0) {
        screenX = this.pad.left.x;
        screenY = this.pad.left.y;
      }
      const dp = this.pad.dpadAxis();
      if (dp.x !== 0 || dp.y !== 0) {
        screenX = dp.x;
        screenY = dp.y;
      }
      if (this.pad.consume('a')) jumpPressed = true;
      if (jumpPressed && this.v037.elevatorReady) {
        jumpPressed = false;
        this.v037.elevatorPress = true;
      }
      this.pad.consume('b');
      this.pad.consume('rb');
      this.pad.consume('lt');
      // v0.3.6: Y is now the alt ability (it used to duplicate strike); strike = X / RT.
      if (this.pad.isDown('x') || this.pad.isDown('rt')) {
        strikePressed = true;
        strikeFromPad = true;
      }
    }

    // Convert isometric screen-relative axes into 3D world XZ
    // Screen Right = (+1, -1) / sqrt(2); Screen Down = (+1, +1) / sqrt(2)
    let moveX = (screenX + screenY) * INV_SQRT2;
    let moveZ = (-screenX + screenY) * INV_SQRT2;
    const len = Math.hypot(moveX, moveZ);
    if (len > 1) {
      moveX /= len;
      moveZ /= len;
    }

    // Dash aim: right stick if pushed, else the move direction, else null (player keeps facing).
    let dashAim: { x: number; z: number } | null = null;
    if (this.debugDashAim) {
      dashAim = this.debugDashAim;
    } else if (this.pad.connected && this.pad.right.mag > 0) {
      dashAim = stickToWorld(this.pad.right.x, this.pad.right.y);
    } else if (Math.hypot(moveX, moveZ) > 0.05) {
      dashAim = { x: moveX, z: moveZ };
    }

    return { moveX, moveZ, jumpPressed, dashHeld, dashAim, strikePressed, strikeFromPad };
  }

  /** Gamepad strike: aim with right stick, else left stick, else facing; then a mild aim-assist cone. */
  private padStrike(): void {
    const stick = this.pad.right.mag > 0 ? this.pad.right : this.pad.left.mag > 0 ? this.pad.left : null;
    let base = this.player.facingAngle;
    if (stick) {
      const w = stickToWorld(stick.x, stick.y);
      base = Math.atan2(w.x, w.z);
    }
    const aim = resolveAim(this.player.x, this.player.z, base, stick !== null, this.enemies);
    this.player.tryStrike(this.player.x + Math.sin(aim.angle) * 2, this.player.z + Math.cos(aim.angle) * 2);
  }

  private isDashHeld(): boolean {
    const k = this.keysDown;
    if (k.has('ShiftLeft') || k.has('ShiftRight') || k.has('KeyK') || k.has('KeyL')) return true;
    return this.pad.connected && (this.pad.isDown('b') || this.pad.isDown('rb') || this.pad.isDown('lt'));
  }

  /** Hold-to-charge dash: press starts a charge (if ready), release fires. A <=150 ms tap is the classic short dash. */
  private updateDashInput(dt: number, held: boolean, aim: { x: number; z: number } | null): void {
    const p = this.player;
    if (held && !this.dashPrevHeld) {
      this.dashChargeFullCued = false;
      this.dashChargeRumbleAt = 0;
      p.beginDashCharge();
    }
    this.dashPrevHeld = held;
    if (!p.isDashCharging) return;
    if (held) {
      p.updateDashCharge(dt, aim ? aim.x : null, aim ? aim.z : null);
      if (p.isChargeActive) {
        // Light rising rumble while charging, plus one sharper ping at full charge.
        this.dashChargeRumbleAt -= dt;
        if (this.dashChargeRumbleAt <= 0) {
          this.dashChargeRumbleAt = 0.12;
          Rumble.charge(p.chargeFrac);
        }
        if (p.chargeFrac >= 1 && !this.dashChargeFullCued) {
          this.dashChargeFullCued = true;
          Rumble.chargeFull();
        }
      }
    } else {
      p.releaseDashCharge(aim ? aim.x : null, aim ? aim.z : null);
    }
  }

  private onDashKill(enemy: Enemy3D): void {
    this.lastKillDash = true;
    this.player.resetDashCooldown();
    this.player.killResets++;
    this.hud.spawnFloatingText(this.player.x, this.player.y + 2.9, this.player.z, 'DASH RESET', '#00E5FF');
    this.arena.splashPaint(enemy.x, enemy.z, 1.1, PALETTE.CYAN);
    soundManager.play('shield_up', 0.55, 500);
    Rumble.dashReset();
  }

  /**
   * Android hardware Back. Combat: pause / resume. Title: only exits (via the wrapper) on a second press within 2 s.
   * Boon pick and game over: ignored (a mandatory choice / no accidental restart).
   */
  private handleBack(): void {
    if (this.screenState === 'playing') {
      this.paused = !this.paused;
      if (!this.paused) this.dashPrevHeld = true;
      return;
    }
    if (this.screenState !== 'title') return;
    if (this.titleView === 'select' || this.titleView === 'loadout') {
      this.csBack();
      return;
    }
    const bridge = (window as unknown as { NativeApp?: { exit(): void } }).NativeApp;
    if (!bridge) return;
    const now = performance.now();
    if (now - this.lastTitleBackAt < 2000) {
      this.lastTitleBackAt = -1e9;
      bridge.exit();
      return;
    }
    this.lastTitleBackAt = now;
    if (!this.backToast) {
      const t = document.createElement('div');
      t.style.cssText =
        'position:fixed;left:50%;bottom:12%;transform:translateX(-50%);z-index:70;pointer-events:none;' +
        'background:rgba(28,26,23,.92);color:#E5E1D8;border:1px solid rgba(229,225,216,.7);padding:8px 14px;' +
        "font:14px 'Spectral',Georgia,serif;display:none;";
      t.textContent = 'Press Back again to exit';
      document.body.appendChild(t);
      this.backToast = t;
    }
    const toast = this.backToast;
    toast.style.display = 'block';
    window.setTimeout(() => {
      toast.style.display = 'none';
    }, 2000);
  }

  private triggerShake(duration: number, intensity: number): void {
    this.shakeTimer = Math.max(this.shakeTimer, duration);
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
  }

  private updateCamera(dt: number): void {
    if (this.screenState === 'title' && (this.titleView === 'select' || this.titleView === 'loadout')) {
      // v0.4.0 reflecting pool: a low 3/4 view over the water; pans toward the focused hero (wide views frame the hero left of the panel).
      const fp = CharSelectStage.POS[this.csHero];
      const asp = this.camera.aspect;
      const wide = asp > 1.25;
      const gx = wide ? fp.x * 0.55 + 1.6 : fp.x * 0.6;
      const k = Math.min(1, dt * 4);
      this.camTarget.x += (gx - this.camTarget.x) * k;
      this.camTarget.y += ((wide ? 1.0 : 0.15) - this.camTarget.y) * k;
      this.camTarget.z += (-1.6 - this.camTarget.z) * k;
      const dist = wide ? 9.2 : 11.5;
      this.camera.position.set(this.camTarget.x * 0.85 - (wide ? 0.4 : 0), this.camTarget.y + dist * 0.42, this.camTarget.z + dist);
      this.camera.lookAt(this.camTarget);
      return;
    }
    if (this.screenState === 'title') {
      this.player.facingAngle = Math.PI * 0.25;
      const orbitAngle = Math.PI * 0.25 + Math.sin(this.simTime * 0.16) * 0.32; // v0.4.2: a wider, slower start-screen orbit
      const dist = this.camBaseDist * 0.84;
      // Offset look target slightly up-screen (-X, -Z) so Huekeeper stands cleanly in the lower half below the title card
      this.camTarget.set(-1.7, 0.9, -1.7);
      this.camera.position.set(
        this.camTarget.x + Math.sin(orbitAngle) * dist * 0.70,
        dist * 0.64,
        this.camTarget.z + Math.cos(orbitAngle) * dist * 0.70
      );
      this.camera.lookAt(this.camTarget);
      return;
    }

    if (this.mode !== 'arena') {
      this.updateTestRoomCamera(dt);
    } else {
      const goalX = THREE.MathUtils.clamp(this.player.x * 0.68, -6.5, 6.5);
      const goalZ = THREE.MathUtils.clamp(this.player.z * 0.68, -5.0, 5.0);
      const lerpAmt = Math.min(1, dt * 7.5);
      this.camTarget.x = THREE.MathUtils.lerp(this.camTarget.x, goalX, lerpAmt);
      this.camTarget.y = 0.8;
      this.camTarget.z = THREE.MathUtils.lerp(this.camTarget.z, goalZ, lerpAmt);
    }

    let sx = 0;
    let sy = 0;
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      sx = (Math.random() - 0.5) * this.shakeIntensity;
      sy = (Math.random() - 0.5) * this.shakeIntensity;
    } else {
      this.shakeIntensity = 0;
    }

    const camDist = this.camDistOverride ?? this.camBaseDist;
    const isoOff = camDist * 0.56;
    const isoH = camDist * 0.70;
    this.camera.position.set(
      this.camTarget.x + isoOff + sx,
      isoH + sy,
      this.camTarget.z + isoOff
    );
    this.camera.lookAt(this.camTarget);
  }

  private renderFrame(dt: number): void {
    this.renderer.info.reset();
    if (this.titleFx) this.titleFx.group.visible = this.screenState === 'title' && (this.titleView === 'studio' || this.titleView === 'intro' || this.titleView === 'menu');
    if (this.gfxTier === 'high' && this.screenState !== 'title') {
      this.shadowFocus.set(this.player.x, this.mode === 'arena' ? 0 : this.player.groundY(), this.player.z);
      this.shadowFit = fitSunShadow(this.arena.sun, this.camera, this.shadowFocus, this.sunOffset);
    } else if (this.gfxTier === 'high') {
      this.shadowFocus.set(this.camTarget.x, 0, this.camTarget.z);
      this.shadowFit = fitSunShadow(this.arena.sun, this.camera, this.shadowFocus, this.sunOffset);
    }
    if (this.decor && this.mode === 'islands') {
      // tree cutaway around the hero (IslandDecor tree shader): centre on the torso, radius ~ 1.5 m on screen
      const buf = this.renderer.getDrawingBufferSize(this.tmpBuf);
      const c = this.tmpV.set(this.player.x, this.player.y + 0.9, this.player.z).project(this.camera);
      const cx = (c.x * 0.5 + 0.5) * buf.x;
      const cy = (c.y * 0.5 + 0.5) * buf.y;
      const t = this.tmpV.set(this.player.x, this.player.y + 2.4, this.player.z).project(this.camera);
      const r = Math.max(24, Math.hypot((t.x * 0.5 + 0.5) * buf.x - cx, (t.y * 0.5 + 0.5) * buf.y - cy));
      this.decor.setHeroScreen(cx, cy, r);
    }
    if (this.painterlyOn() && this.post) {
      const buf = this.renderer.getDrawingBufferSize(this.tmpBuf);
      this.post.setSize(buf.x, buf.y);
      this.post.render(this.renderer, this.scene, this.camera);
    } else this.renderer.render(this.scene, this.camera);
    const ri = this.renderer.info.render; // reset at the top of this method: every pass of this frame
    this.diag.sampleRender(performance.now(), ri.calls, ri.triangles);
    const enemyProjections = this.enemies.map((e) => ({
      id: e.id,
      x: e.x,
      y: e.y + e.baseY + e.getHpBarHeight(),
      z: e.z,
      hp: e.hp,
      maxHp: e.maxHp,
      damaged: e.damaged,
    }));
    this.hud.updateWorldProjections(dt, this.camera, this.viewW, this.viewH, enemyProjections);
  }

  /** Combo -> eased vibrance level, then push the shared palette to every consumer (no per-material work). */
  /** Carried-XP vibrance thresholds scale with the home's position (enemy XP grows 20% per island index). */
  private vibXpScale(): number {
    return 1 + 0.2 * this.islandSave.homeIndex;
  }

  private comboHoldTime(): number {
    return (this.mode === 'islands' ? COMBO_HOLD : PLAYER_CONFIG.comboDecayTime) * this.comboDecayMult;
  }

  private updateVibrance(dt: number): void {
    const playing = this.screenState === 'playing' || this.screenState === 'boon';
    const inIslands = this.mode === 'islands' && !!this.islands;
    const home = inIslands && this.curIsland === this.islandSave.homeIndex;
    // v0.2.8: an island a MASTERPIECE painted stays pinned at full vibrance (home or not); a normal home sits at HOME_LEVEL.
    const painted = inIslands && this.islandSave.paintedHomes.includes(this.curIsland);
    this.vib.update(dt, this.combo, playing, home || painted, painted ? 1 : HOME_LEVEL, inIslands ? { carried: this.carriedXp, scale: this.vibXpScale() } : undefined);
    for (let k = this.pendingBanners.length - 1; k >= 0; k--) {
      if (this.simTime >= this.pendingBanners[k].at) {
        const b = this.pendingBanners.splice(k, 1)[0];
        this.hud.showBanner(b.title, b.label, b.ms);
        b.cue?.();
      }
    }
    if (this.decor && inIslands) {
      this.decor.setGrowth(this.vib.level, { x: this.player.x, z: this.player.z });
      // foliage ducks around the hero and every live enemy so telegraphs and the hero are never hidden
      const zones: { x: number; z: number; r: number }[] = [{ x: this.player.x, z: this.player.z, r: 1.9 }];
      const near = this.enemies
        .filter((e) => e.alive)
        .sort((a, b) => Math.hypot(a.x - this.player.x, a.z - this.player.z) - Math.hypot(b.x - this.player.x, b.z - this.player.z));
      for (const e of near) if (zones.length < 8) zones.push({ x: e.x, z: e.z, r: e.isBoss ? 7 : 3.2 });
      this.decor.setClear(zones);
    }
    this.bloom.update(dt);
    this.motes.density = this.mode === 'islands' ? DECOR_DENSITY[this.decorQuality] : 1;
    this.motesCenter.set(this.player.x, this.player.y, this.player.z);
    this.motes.update(this.simTime, this.vib.level, this.motesCenter);
    if (this.islandPit) (this.islandPit.material as THREE.MeshBasicMaterial).color.copy(palette.voidColor);
    const roomPit = this.testRoom?.group.getObjectByName('room_pit') as THREE.Mesh | undefined;
    if (roomPit) (roomPit.material as THREE.MeshBasicMaterial).color.copy(palette.voidColor);
    this.decor?.setParticleTint(palette.mote);
    if (this.mode === 'islands') soundManager.setVibrance(this.vib.level);
  }

  private arenaHemiHex(): string {
    const h = this.scene.children.find((o) => o instanceof THREE.HemisphereLight) as THREE.HemisphereLight | undefined;
    return h ? h.color.getHexString() : '';
  }

  /** Ground height under a kill (arena floor is 0; islands / test room use the block world). */
  private groundFor(x: number, z: number, y: number): number {
    if (this.mode === 'arena') return 0;
    return this.player.world.groundAt(x, z, y + 1.2, 1.6) ?? y;
  }

  /** Paint bloom on the ground; colour follows the current vibrance tier, size follows the tier and the kind of hit. */
  private spawnBloom(x: number, z: number, y: number, radius: number, big = 0): void {
    this.bloom.spawn(x, this.groundFor(x, z, y), z, radius * (1 + 0.12 * this.vib.visualTier), this.vib.splashColor(Math.random()), big);
  }

  private getSnapshot(): GameStateSnapshot {
    return {
      screen: this.screenState,
      score: this.score,
      bestScore: Math.max(this.records.bestScore, this.score),
      lives: this.player.hp,
      wave: this.wave,
      combo: this.combo,
      maxCombo: this.maxCombo,
      vibrancy: Number(this.vib.level.toFixed(3)),
      vibTier: this.vib.tier,
      shieldActive: this.player.shieldActive,
      shieldCharge: this.shieldChargeCounter / this.shieldNeed(),
      enemiesAlive: this.enemies.length + this.pendingSpawns.length,
      muted: soundManager.muted,
      paused: this.paused,
      player: {
        x: Number(this.player.x.toFixed(2)),
        y: Number(this.player.y.toFixed(2)),
        z: Number(this.player.z.toFixed(2)),
        vx: Number(this.player.vx.toFixed(2)),
        vy: Number(this.player.vy.toFixed(2)),
        vz: Number(this.player.vz.toFixed(2)),
        hp: this.player.hp,
        maxHp: this.player.maxHp,
        overshield: Math.round(this.player.overshield),
        facingAngle: Number(this.player.facingAngle.toFixed(3)),
        isDashing: this.player.isDashing,
        isAttacking: this.player.isAttacking,
        snared: this.player.snaredTimer > 0,
      },
    };
  }

  private registerWindowGameHandle(): void {
    const self = this;
    window.game = {
      get state() {
        return self.getSnapshot();
      },
      sim(seconds: number) {
        const steps = Math.max(1, Math.round(seconds / (1 / 60)));
        for (let i = 0; i < steps; i++) {
          self.stepSimulation(1 / 60);
        }
        self.renderFrame(1 / 60);
      },
      pause() {
        self.paused = true;
      },
      resume() {
        self.paused = false;
      },
      startGame() {
        self.startGame();
      },
      debug: {
        haptics: () => getHapticsInfo(),
        // ---- v0.3.9 SPLATTER JACK ----
        setHero: (h: HeroId) => self.setHero(h),
        hero: () => self.player.hero,
        heroModel: () => self.player.heroFile,
        openHeroPick: (m: 'islands' | 'arena') => self.openHeroPick(m),
        heroPick: () => ({ open: self.screenState === 'title' && (self.titleView === 'select' || self.titleView === 'loadout'), idx: HERO_ORDER.indexOf(self.csHero), focus: `btn-hero-${self.csHero}`, view: self.titleView }),
        v040: () => ({ view: self.titleView, screen: self.screenState, mode: self.mode, csHero: self.csHero, csMode: self.csMode, csRow: self.csRow, skinCur: { ...self.csSkinCur }, altCur: { ...self.csAltCur },
          panel: { name: document.getElementById('cs-name')?.textContent ?? '', abil: document.getElementById('cs-abil')?.textContent ?? '', story: document.getElementById('cs-story')?.textContent ?? '', loadoutShown: document.getElementById('hero-overlay')?.classList.contains('loadout') ?? false, shown: document.getElementById('hero-overlay')?.classList.contains('show') ?? false, skins: document.getElementById('cs-skins')?.textContent ?? '', alts: document.getElementById('cs-alts')?.textContent ?? '' },
          studio: document.getElementById('studio-overlay')?.classList.contains('show') ?? false, intro: document.getElementById('intro-overlay')?.classList.contains('show') ?? false, menu: document.getElementById('title-overlay')?.classList.contains('show') ?? false, index: document.getElementById('index-overlay')?.classList.contains('show') ?? false, indexText: document.getElementById('index-overlay')?.textContent ?? '',
          stage: self.csStage?.group.visible ?? false, death: self.deathInfo, deathShown: document.getElementById('death-overlay')?.classList.contains('show') ?? false, deathText: document.getElementById('death-overlay')?.textContent ?? '', deathExits: self.deathExits,
          runStats: { ...self.runStats }, lastHitBy: self.lastHitBy, log: { ...self.v040, launches: [...self.v040.launches] }, equipped: { sw: self.equippedSkin('swordsman').id, gs: self.equippedSkin('gunslinger').id, alt: self.equippedAlt(self.player.hero).id }, altOn: self.altEquipped(),
          palette: (() => { let c = ''; self.player.model.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshToonMaterial | undefined; if (!c && m && (m.name === 'Mat_HuekeeperPalette' || (o.name === 'jack_coat'))) c = '#' + m.color.getHexString(); }); return c; })() }),
        setDeathSplash: (on: boolean) => { self.deathSplashOn = on; },
        setDeathGrace: (on: boolean) => { self.v040.noGrace = !on; },
        showIntro: () => { self.screenState = 'title'; self.setTitleView('intro'); },
        /** v0.4.2 studio splash + combo swarm hooks. */
        showStudio: () => { self.screenState = 'title'; self.setTitleView('studio'); },
        swarmCount: (combo: number) => Game3D.swarmCount(combo),
        swarm: () => {
          const sw = self.swarm;
          const bosses = self.enemies.filter((e) => e.alive && e.isBoss && !e.randomBoss).map((e) => ({ id: e.id, role: e.role, x: Number(e.x.toFixed(2)), z: Number(e.z.toFixed(2)), hp: e.hp, swarm: e.swarmIsland }));
          return { sw: sw ? { island: sw.island, total: sw.total, spawned: sw.spawned, killed: sw.killed, combo: sw.combo, queued: sw.queue.length } : null, bosses, hud: document.getElementById('isl-boss-name')?.textContent ?? '', hudShown: document.getElementById('isl-boss')?.classList.contains('show') ?? false, banner: (document.getElementById('wave-banner-num')?.textContent ?? '') + ' | ' + (document.getElementById('wave-banner-sub')?.textContent ?? ''), fxViews: self.bossFx?.viewCount ?? 0, bossesStat: self.runStats.bosses, cleared: [...self.clearedIslands], homeIndex: self.islandSave.homeIndex, bossesDefeated: self.islandSave.bossesDefeated };
        },
        v042: () => ({ ...self.v042, swarms: self.v042.swarms.map((q) => ({ ...q })), view: self.titleView, studioAge: performance.now() - self.studioAt, titleFx: self.titleFx ? { visible: self.titleFx.group.visible, motes: self.titleFx.moteCount } : null }),
        setSkinPick: (h: HeroId, id: string) => Game3D.savePick(`chromawake.skin.${h}`, id),
        /** v0.4.0: the last enemy of a kind (spawned if none) lands a hit on a 1 HP hero (no i-frames, god off). */
        killHeroBy: (kind: EnemyKind, opts?: { elite?: boolean; boss?: string }) => {
          let e = self.enemies.find((q) => q.alive && q.kind === kind);
          if (!e) { self.debugSpawn(kind, self.player.x + 2, self.player.z); e = self.enemies[self.enemies.length - 1]; }
          if (opts?.elite) e.isElite = true;
          if (opts?.boss) { e.isBoss = true; e.role = opts.boss; }
          self.godMode = false; self.shroudT = 0; self.player.invulnTimer = 0; self.player.hp = 1; (self.player as unknown as { overshield: number }).overshield = 0;
          for (let k = 0; k < 4 && self.screenState === 'playing' && self.player.hp > 0; k++) { self.player.invulnTimer = 0; self.player.hp = Math.min(self.player.hp, 1); self.enemyHitsPlayer(e, 1, 0); }
          return { hp: self.player.hp, screen: self.screenState };
        },
        /** v0.4.0: drop the hero (at <= 10 HP) below the islands kill plane; the next sim step runs the real pit check. */
        voidFall: () => { self.godMode = false; self.player.hp = Math.min(self.player.hp, HP_PER_HEART); if (self.gtView) self.gtView.active = null; self.player.y = ISLANDS_PIT_Y - 1; self.player.vy = -5; },
        markBoss: (id: number, role: string) => { const e = self.enemies.find((q) => q.id === id); if (e) { e.isBoss = true; e.randomBoss = true; e.role = role; } return !!e; },
        stageInScene: (on: boolean) => { if (!self.csStage) return; if (on) self.scene.add(self.csStage.group); else self.scene.remove(self.csStage.group); },
        gun: () => ({ ...self.v039Log, bolts: self.bolts.alive, fired: self.bolts.fired, gunCd: self.gunCd, rapidT: self.rapidT, altCd: self.altCd, shroudT: self.shroudT,
          puddles: self.puddles.length, aimFacing: self.player.aimFacing, facing: self.player.facingAngle, rollCd: self.player.dashCooldownLeft, rollCdMax: self.player.getDashDebug().lastCooldownApplied,
          rolling: self.player.isRolling && self.player.isDashing, invuln: self.player.invulnTimer, atkSpeed: self.player.attackSpeed, boltDraws: self.bolts.mesh.visible ? 1 : 0, boltPool: self.bolts.pool.length }),
        boltList: () => self.bolts.pool.filter((b) => b.alive).map((b) => ({ x: b.x, z: b.z, dx: b.dx, dz: b.dz, mult: b.dmgMult })),
        resetGunLog: () => { for (const k of Object.keys(self.v039Log) as (keyof typeof self.v039Log)[]) if (typeof self.v039Log[k] === 'number') (self.v039Log[k] as number) = 0; },
        setGunAim: (x: number | null, z = 0) => { self.debugGunAim = x === null ? null : { x, z }; },
        setFire: (on: boolean) => { self.debugFire = on; },
        setForcePool: (on: boolean) => { self.forcePool = on; },
        enemyTarget: (id: number) => { const e = self.enemies.find((q) => q.id === id); return e ? self.enemyTarget(e) : null; },
        islandSaveHero: () => self.islandSave?.hero ?? null,
        boltDrawDelta: () => { const vis = self.bolts.mesh.visible; self.renderFrame(0); const withB = self.renderer.info.render.calls; self.bolts.mesh.visible = false; self.renderFrame(0); const without = self.renderer.info.render.calls; self.bolts.mesh.visible = vis; return { withB, without }; },
        proc: () => ({ ...self.procLog }),
        hurtNow: (amount: number) => self.player.takeHit(1, 0, amount),
        enemyHurt: (id: number, kx = 1, kz = 0) => { const e = self.enemies.find((q) => q.id === id); if (e) self.enemyHitsPlayer(e, kx, kz); return self.player.hp; },
        gauntletSweepHero: (seeds: number[], maxIsland = 40) => {
          const o = { gauntlets: 0, sword: 0, swordFast: 0, jack: 0, jackFast: 0, jackDashGaps: 0 };
          for (const seed of seeds) {
            const ch = new IslandChain(seed);
            for (let i = 0; i <= maxIsland; i++) {
              const g = ch.get(i).branch?.gauntlet;
              if (!g) continue;
              o.gauntlets++;
              if (gauntletReach(g, 1).ok) o.sword++;
              if (gauntletReach(g, 1.8).ok) o.swordFast++;
              if (gauntletReach(g, 1, 'gunslinger').ok) o.jack++;
              if (gauntletReach(g, 1.8, 'gunslinger').ok) o.jackFast++;
              o.jackDashGaps += g.plats.filter((q) => q.dashGap).length;
            }
          }
          return o;
        },
        diag: () => ({ visible: self.diag.isVisible, text: self.diag.text }),
        audio: () => soundManager.getDebugInfo(),
        enemies: () => self.enemies.map((e) => ({ id: e.id, kind: e.kind, x: e.x, z: e.z, hp: e.hp, alive: e.alive, phase: e.phase })),
        spawnEnemy: (kind: EnemyKind, x: number, z: number) => self.debugSpawn(kind, x, z),
        clearEnemies: () => {
          self.clearEntities();
          self.pendingSpawns = [];
        },
        setHp: (hp: number) => {
          self.player.hp = Math.max(1, Math.min(self.player.maxHp, hp));
        },
        dash: () => ({ ...self.player.getDashDebug(), stacks: { ...self.upgradeLevels() } }),
        grantBoon: (id: string) => {
          // v0.3.4: the old Arena boons are shared-pool upgrades now; legacy ids map onto them.
          const legacy: Record<string, string> = { rising_tide: 'charge', ebb_rhythm: 'cooldown', far_shore: 'distance' };
          return self.takeUpgrade(legacy[id] ?? id);
        },
        /** v0.3.4 shared upgrade pool: levels of the current mode, the full registry, and what each mode would offer. */
        upgrades: () => ({
          mode: self.mode,
          levels: { ...self.upgradeLevels() },
          boons: { ...self.player.boons },
          registry: UPGRADES.map((u) => ({ id: u.id, name: u.name, max: u.costs.length, weight: u.weight, only: u.only ?? null, arena: upgradeInMode(u, 'arena'), islands: upgradeInMode(u, 'islands') })),
        }),
        offerUpgrades: (mode: 'arena' | 'islands' = 'arena', n = 3, levels?: Partial<UpgradeLevels>) => offerUpgrades({ ...zeroLevels(), ...(levels ?? {}) }, mode, Math.random, n, self.player.hero).map((u) => u.id),
        takeUpgrade: (id: string) => self.takeUpgrade(id),
        /** Open the shrine menu, collect the upgrade ids on every page, close it. */
        shrineList: () => {
          const out: Record<string, string[]> = {};
          self.islandsHud.openMenu(self.islandSave);
          for (let k = 0; k < 3; k++) {
            self.islandsHud.setPage(k);
            out[String(k)] = [...document.querySelectorAll<HTMLElement>('#upg-list [data-upg]')].map((b) => b.dataset.upg ?? '');
          }
          self.islandsHud.closeMenu();
          return out;
        },
        /** Open the real shrine menu (banks carried XP, heals) on a page. */
        openShrine: (page = 0) => {
          self.useShrine();
          self.islandsHud.setPage(page);
        },
        /** Open the Arena pick screen and return the cards shown. */
        arenaPick: () => {
          if (self.mode !== 'arena') return null;
          self.openBoonChoice();
          return [...document.querySelectorAll<HTMLElement>('#boon-grid .boon-card')].map((c) => ({ title: c.querySelector('.boon-title')?.textContent ?? '', desc: c.querySelector('.boon-desc')?.textContent ?? '' }));
        },
        // ---- v0.3.6 hooks ----
        simTime: () => self.simTime,
        frames: () => self.frameCount,
        v036: () => ({ ...self.v036Log, heals: { ...self.v036Log.heals }, hp: self.player.hp, maxHp: self.player.maxHp, overshield: self.player.overshield, overshieldMax: self.player.overshieldMax,
          extraJumps: self.player.extraJumps, airJumpsLeft: self.player.airJumpsLeft, airJumps: self.player.airJumps, saveJumps: self.islandSave.doubleJumps, allies: self.allies.map((a) => ({ id: a.e.id, t: a.t, x: a.e.x, z: a.e.z, kind: a.e.kind, tint: a.e.allyTint })),
          enemies: self.enemies.length, altCd: self.altCd, homing: self.homing ? { ...self.homing } : null, vortex: self.vortex ? { ...self.vortex } : null, marks: [...self.crossMarks.entries()].filter(([, t]) => t > self.simTime).map(([id]) => id),
          familiar: !!self.familiarMesh?.visible, stillT: self.stillT, sweep: self.player.sweepActive, grounded: self.player.grounded, y: self.player.y, vy: self.player.vy, dashCd: self.player.dashCooldownLeft, dashing: self.player.isDashing }),
        resetV036Log: () => { for (const k of Object.keys(self.v036Log) as (keyof typeof self.v036Log)[]) (self.v036Log as Record<string, unknown>)[k] = k === 'heals' ? {} : 0; },
        setStormForce: (v: boolean | null) => { self.stormForce = v; },
        setStormRnd: (seed: number | null) => { let s = (seed ?? 0) >>> 0 || 1; self.stormRnd = seed === null ? Math.random : () => ((s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5 >>> 0), (s >>> 8) / 16777216); },
        setTurncoatForce: (v: boolean | null) => { self.turncoatForce = v; },
        setForceAttackDrop: (v: boolean) => { self.forceAttackDrop = v; },
        setForceArenaAttack: (v: boolean | null) => { self.forceArenaAttack = v; },
        useAlt: () => self.useAltAbility(),
        v041: () => ({ ...self.v041, achToasts: [...self.v041.achToasts], buys: [...self.v041.buys], parryT: self.parryT, grenade: self.grenade ? { ...self.grenade } : null, altCd: self.altCd, alt: self.altInfo(), altEquipped: self.altEquipped(),
          achRun: { airActs: self.achRun.airActs, hurt: self.achRun.hurt, peakSpeed: self.achRun.peakSpeed }, speed: self.player.boons.speedMult, maxHp: self.player.maxHp, overshield: self.player.overshield, overshieldMax: self.player.overshieldMax,
          ixTab: self.ixTab, shopTab: self.shopTab, shieldRecharge: self.shieldRecharge(), shieldReadyIn: self.shieldReadyAt - self.simTime,
          meta: JSON.parse(JSON.stringify(self.islandSave.meta ?? null)), metaXp: self.islandSave.metaXp ?? 0, stored: (() => { try { return JSON.parse(localStorage.getItem('chromawake_islands_v1') ?? 'null'); } catch { return null; } })(),
          toast: document.getElementById('hud-toast')?.textContent ?? '', puddles: self.puddles.map((q) => ({ r: q.r ?? 0, t: q.t })), meshes: { grenade: !!self.grenadeMesh?.visible, parry: !!self.parryMesh?.visible } }),
        setMetaXp: (n: number) => { const sv = loadIslandSave(); sv.metaXp = n; saveIslandSave(sv); self.islandSave = sv; syncLocks(sv); self.refreshMenu(); },
        buyMeta: (id: string) => self.buyMeta(id),
        openMeta: () => self.openMeta(),
        unlockAch: (id: string) => self.unlockAch(id),
        poolHas: (id: string) => ({ locked: poolLocked(id), inPool: (['common', 'uncommon', 'legendary'] as const).some((r) => poolItems(r).some((d) => d.id === id)), unlocked: itemUnlocked(self.islandSave, id) }),
        setAltPick: (h: HeroId, id: string) => Game3D.savePick(`chromawake.alt.${h}`, id),
        syncLocks: () => syncLocks(self.islandSave),
        reloadSave: () => { self.islandSave = loadIslandSave(); syncLocks(self.islandSave); return JSON.parse(JSON.stringify(self.islandSave)); },
        setAirActs: (n: number) => { self.achRun.airActs = n; },
        setRunTime: (t: number) => { self.runStats.time = t; },
        achCheck: () => self.checkAchievements(),
        setParryT: (t: number) => { self.parryT = t; self.ensureAltMeshes(); },
        setFacing: (a: number) => { self.player.facingAngle = a; self.player.aimFacing = null; },
        heal: (n: number, src = 'debug') => self.healPlayer(n, src),
        hitPlayer: (amount: number) => { self.player.invulnTimer = 0; return self.player.takeHit(1, 0, amount); },
        playerDash: (dx: number, dz: number, frac = 0) => { self.player.resetDashCooldown(); return self.player.tryDash(dx, dz, frac); },
        strike: (ax?: number, az?: number) => { const was = self.player.isAttacking; const ok = self.player.tryStrike(ax, az); if (ok && !was) self.onStrikeV036(); return ok; },
        jumpNow: () => self.player.queueJump(),
        loadSaveRaw: (raw: string) => { window.localStorage.setItem('chromawake_islands_v1', raw); const s = loadIslandSave(); return { hero: s.hero, v: s.v, hp: s.hp, upgrades: s.upgrades, banked: s.banked, doubleJumps: s.doubleJumps, routes: s.routes, tinted: s.tinted, tintedBest: s.tintedBest, litElevators: s.litElevators, riddenElevators: s.riddenElevators }; },
        setGod: (on: boolean) => { self.godMode = on; },
        /** v0.3.6: draw calls of one direct render with the v0.3.6 meshes as they are vs hidden (deterministic delta). */
        drawProbe: () => {
          const ms = [self.familiarMesh, self.laserMesh, self.boltMesh, self.vortexMesh].filter((m): m is THREE.Mesh => !!m);
          return { meshes: ms.length, visibleMeshes: ms.filter((m) => m.visible).length, allSingle: ms.every((m) => !Array.isArray(m.material)), anyShadow: ms.some((m) => m.castShadow) };
        },
        hideV036Meshes: () => { for (const m of [self.familiarMesh, self.laserMesh, self.boltMesh, self.vortexMesh]) if (m) m.visible = false; },
        storeItems: () => ({ ...self.lootStore().items }),
        boonCards: () => [0, 1, 2].map((i) => self.hud.getCurrentBoonIdByIndex(i)),
        attackPool: (hero = 'swordsman') => attackItems(hero as 'swordsman').map((d) => d.id),
        itemRuntime: () => ({ stains: self.stains.size, flurryT: self.flurryT, flurryStacks: self.flurryStacks, gessoT: self.gessoT, hitCounter: self.hitCounter, shield: self.player.shieldActive }),
        pauseInventory: () => self.pauseInfo().relics.map((r) => ({ id: r.id, name: r.name, count: r.count, desc: r.desc, icon: r.icon ?? null })),
        /** v0.3.4: set the current mode's item stack directly (tests). */
        setItemStack: (id: string, n: number) => {
          const st = self.lootStore();
          if (n > 0) st.items[id] = n;
          else delete st.items[id];
        },
        setDashAim: (dx: number, dz: number) => {
          const l = Math.hypot(dx, dz) || 1;
          self.debugDashAim = { x: dx / l, z: dz / l };
        },
        clearDashAim: () => {
          self.debugDashAim = null;
        },
        setEnemyHp: (id: number, hp: number) => {
          const e = self.enemies.find((q) => q.id === id);
          if (e) e.hp = hp;
        },
        holdWave: (on: boolean) => {
          self.debugHoldWave = on;
        },
        teleportPlayer: (x: number, z: number) => {
          self.player.x = x;
          self.player.z = z;
          if (self.mode === 'islands') self.updateIslandWindow(x);
          if (self.mode !== 'arena') {
            const g = self.player.world.groundAt(x, z, 99, 0);
            const safe = { ...self.player.lastSafe };
            self.player.respawnAt(x, g ?? 0, z);
            if (g === null) {
              self.player.lastSafe = safe; // teleported over a pit: keep the previous safe ground
              self.player.grounded = false;
            }
          }
        },
        loadTestRoom: () => self.loadTestRoom(),
        loadIslands: (seed?: number) => self.loadIslands(seed),
        toTitle: () => {
          self.flushMeta();
          if (self.mode === 'testroom') self.unloadTestRoom();
          else if (self.mode === 'islands') self.unloadIslands();
          self.clearEntities();
          self.hud.hideBoons();
          self.paused = false;
          self.screenState = 'title';
          setTouchControls(false);
          self.frontEl('death-overlay')?.classList.remove('show');
          self.frontEl('index-overlay')?.classList.remove('show');
          self.frontEl('meta-overlay')?.classList.remove('show');
          self.frontEl('settings-overlay')?.classList.remove('show');
          self.setTitleView('menu');
        },
        resetIslands: () => {
          clearIslandSave();
          self.islandSave = loadIslandSave();
          if (self.mode === 'islands') self.loadIslands();
        },
        giveXp: (n: number) => {
          self.carriedXp += Math.max(0, Math.floor(n));
        },
        setBanked: (n: number) => {
          self.islandSave.banked = Math.max(0, Math.floor(n));
        },
        teleportIsland: (i: number) => {
          if (self.mode !== 'islands' || !self.islands) return;
          const isl = self.islands.get(i);
          const x = i === 0 ? isl.center.x - 4 : isl.main.minX + 1.5;
          const z = isl.linkIn ? isl.linkIn.laneZ : isl.center.z;
          self.updateIslandWindow(x);
          self.player.respawnAt(x, isl.top, z);
          self.camTarget.set(x, isl.top + 0.8, z);
        },
        /**
         * v0.3.0 shockwave probe: spawn a capstan (or boss-sized one) 2.4 m (boss: 4.5 m) from the hero and slam now.
         * airborne pins the hero 1 m up for the whole slam; jumpLead (s) does a real jump that long before the band arrives.
         */
        slamProbe: (opts?: { airborne?: boolean; boss?: boolean; jumpLead?: number; dist?: number }) => {
          self.clearEntities();
          self.pendingSpawns = [];
          const p = self.player;
          const g = self.mode === 'arena' ? 0 : (p.world.groundAt(p.x, p.z, p.y + 0.5, 0.6) ?? p.y);
          p.y = g;
          p.vy = 0;
          p.grounded = true;
          const dist = opts?.dist ?? (opts?.boss ? 4.5 : 2.4);
          self.debugSpawn('dock_capstan', p.x + dist, p.z);
          const e = self.enemies[self.enemies.length - 1];
          e.baseY = g;
          if (self.mode !== 'arena') e.confine = { minX: p.x - 12, maxX: p.x + 12, minZ: p.z - 12, maxZ: p.z + 12 };
          e.x = p.x + dist;
          e.z = p.z;
          if (opts?.boss) e.makeBoss(2.0, 6, false);
          p.invulnTimer = 0;
          const hp0 = p.hp;
          const h0 = self.shockHits;
          const d0 = self.shockDodges;
          const c0 = self.combo;
          e.forceSlam();
          const ringMax = e.ringMax;
          let jumped = false;
          let minLiftInBand = Infinity;
          for (let k = 0; k < 90; k++) {
            if (opts?.airborne) {
              p.y = g + 1.0;
              p.vy = 0;
              p.grounded = false;
            }
            if (opts?.jumpLead !== undefined && !jumped) {
              const arrive = (dist - PLAYER_CONFIG.radius - e.ringR) / 9;
              if (arrive <= opts.jumpLead) {
                p.vy = PLAYER_CONFIG.jumpVelocity * p.boons.jumpMult;
                p.grounded = false;
                jumped = true;
              }
            }
            self.stepSimulation(1 / 60);
            const b = e.shockBand();
            const d = Math.hypot(p.x - e.x, p.z - e.z);
            if (e.ringMax > 0 && d + PLAYER_CONFIG.radius >= b.rIn && d - PLAYER_CONFIG.radius <= b.rOut) minLiftInBand = Math.min(minLiftInBand, p.y - g);
            if (e.phase !== 'attack' && k > 5) break;
          }
          const out = { hp0, hp1: p.hp, hits: self.shockHits - h0, dodges: self.shockDodges - d0, comboGain: self.combo - c0, ringMax, minLiftInBand: Number.isFinite(minLiftInBand) ? minLiftInBand : null };
          self.clearEntities();
          return out;
        },
        killBoss: () => {
          const b = self.enemies.find((e) => e.isBoss && e.alive);
          if (b) { b.untouchable = false; b.shieldMult = 1; b.vulnMult = 1; }
          if (b) self.onHitEnemy(b, b.hp + 1, 1, 0);
          return !!b;
        },
        /** v0.2.8: finish the live boss. awakened=true holds combo 40 (AWAKENED) first; false drops the combo to 0 first. */
        forceBossKill: (opts?: { awakened?: boolean }) => {
          const b = self.enemies.find((e) => e.isBoss && e.alive);
          if (b) { b.untouchable = false; b.shieldMult = 1; b.vulnMult = 1; }
          if (!b) return { found: false, awakened: false, tier: self.vib.tier, combo: self.combo };
          if (opts && typeof opts.awakened === 'boolean') {
            const c = opts.awakened ? 40 : 0;
            self.combo = c;
            self.maxCombo = Math.max(self.maxCombo, c);
            self.comboTimer = c > 0 ? PLAYER_CONFIG.comboDecayTime : 0;
            self.comboHold = c > 0;
            if (self.mode === 'islands') {
              if (opts.awakened) self.carriedXp = Math.max(self.carriedXp, Math.ceil(VIB_XP_THRESHOLDS[2] * self.vibXpScale()));
              else self.carriedXp = 0;
              self.vib.update(0, c, true, false, HOME_LEVEL, { carried: self.carriedXp, scale: self.vibXpScale() });
            } else self.vib.update(0, c, true, false);
          }
          const tier = self.vib.tier;
          const carried = self.carriedXp;
          self.onHitEnemy(b, b.hp + 1, 1, 0);
          return { found: true, awakened: tier >= 4, tier, combo: self.combo, carried };
        },
        /** v0.2.8: foliage growth state: eased level, per-kind scale ranges, visible counts (CPU replica of the shader), blossoms. */
        growth: (near?: { x?: number; z?: number; r: number; dense?: boolean }) => ({
          ...(self.decor ? self.decor.growthStats(near ? { x: near.x ?? self.player.x, z: near.z ?? self.player.z, r: near.r } : undefined, !!near?.dense) : {}),
          quality: self.decorQuality,
          tier: self.vib.tier,
          combo: self.combo,
          decor: self.decor?.stats() ?? null,
        }),
        islandSpawns: (on: boolean) => {
          self.debugIslandSpawns = on;
        },
        islandInfo: (i: number) => {
          const chain = self.islands ?? new IslandChain(self.islandSave.seed);
          const isl = chain.get(i);
          const next = chain.get(i + 1);
          const fp = isl.footprint;
          return {
            index: i, shape: isl.shape, main: { ...isl.main }, top: isl.top, center: { ...isl.center },
            link: isl.linkIn ? { ...isl.linkIn } : null, difficulty: difficultyFor(i),
            footprint: { ...fp }, area: (fp.maxX - fp.minX) * (fp.maxZ - fp.minZ),
            floors: isl.floors.map((f) => ({ ...f })), innerLinks: isl.innerLinks.map((l) => ({ ...l })),
            corridor: { ...isl.corridor }, combat: { ...isl.combat },
            terraces: isl.blocks.filter((b) => b.top > isl.top + 0.01 && !/branch/.test(b.name)).map((b) => ({ ...b })),
            branch: isl.branch ? { ...isl.branch, takeoff: { ...isl.branch.takeoff }, dir: { ...isl.branch.dir }, block: { ...isl.branch.block } } : null,
            pickups: isl.pickups.map((q) => ({ ...q })), beacon: { ...isl.beacon },
            palette: PALETTES[isl.decor.palette].name,
            decorCounts: { grass: isl.decor.grass.length, bushes: isl.decor.bushes.length, trees: isl.decor.trees.length, rocks: isl.decor.rocks.length, flock: isl.decor.flock?.n ?? 0 },
            routeOk: routeReachable(isl, fp.maxX - 0.4, next.linkIn ? next.linkIn.laneZ : isl.center.z),
          };
        },
        listSecrets: (n = 30) => self.secretList(n),
        /** v0.3.5 gauntlet hooks. */
        gauntletInfo: (i: number) => {
          const chain = self.islands ?? new IslandChain(self.islandSave.seed);
          const g = chain.get(i).branch?.gauntlet;
          if (!g) return null;
          return { island: g.island, tier: g.tier, large: g.large, period: g.period, start: { ...g.start }, attempts: g.attempts, fallback: g.fallback, checkpoints: [...g.checkpoints], bounds: { ...g.bounds },
            plats: g.plats.map((p) => ({ kind: p.kind, name: p.block.name, cx: p.cx, cz: p.cz, w: p.w, d: p.d, top: p.top, dashGap: !!p.dashGap, amp: p.amp ?? 0 })) };
        },
        gauntletIslands: (n = 30) => {
          const chain = self.islands ?? new IslandChain(self.islandSave.seed);
          const out: number[] = [];
          for (let i = 1; i <= n; i++) if (chain.get(i).branch?.gauntlet) out.push(i);
          return out;
        },
        gauntletSweep: (seeds: number[], maxIsland = 40) => {
          const out = { islands: 0, gauntlets: 0, okBase: 0, okFast: 0, kinds: {} as Record<string, number>, deterministic: true, maxTier: 0 };
          for (const seed of seeds) {
            const a = new IslandChain(seed);
            const b = new IslandChain(seed);
            for (let i = 0; i <= maxIsland; i++) {
              out.islands++;
              const g = a.get(i).branch?.gauntlet;
              const h = b.get(i).branch?.gauntlet;
              if (JSON.stringify(g?.plats.map((p) => [p.kind, p.cx, p.cz, p.w, p.d, p.top, p.amp ?? 0])) !== JSON.stringify(h?.plats.map((p) => [p.kind, p.cx, p.cz, p.w, p.d, p.top, p.amp ?? 0]))) out.deterministic = false;
              if (!g) continue;
              out.gauntlets++;
              out.maxTier = Math.max(out.maxTier, g.tier);
              if (gauntletReach(g, 1).ok) out.okBase++;
              if (gauntletReach(g, 1.8).ok) out.okFast++;
              for (const p of g.plats) out.kinds[p.kind] = (out.kinds[p.kind] ?? 0) + 1;
            }
          }
          return out;
        },
        gtState: () => {
          const v = self.gtView;
          const p = self.player;
          const blk = p.world instanceof BlockWorld ? p.world.blockAt(p.x, p.z, p.y + 0.01) : null;
          return { active: v?.active?.island ?? null, checkpoint: v?.checkpoint?.block.name ?? null, clock: v?.clock ?? 0, carried: v?.carried ?? 0, crumbles: v?.crumbles ?? 0, falls: self.gtFalls, count: v?.count ?? 0,
            fade: self.fadeEl ? Number(self.fadeEl.style.opacity) : 0, x: p.x, y: p.y, z: p.z, hp: p.hp, grounded: p.grounded, on: blk?.name ?? null, pitFalls: self.pitFalls };
        },
        gtVisible: (on: boolean) => {
          if (self.gtView) self.gtView.group.visible = on;
        },
        gtCrumbleState: (name: string) => self.gtView?.crumbleState(name) ?? null,
        gtBlock: (name: string) => {
          const b = (self.player.world instanceof BlockWorld ? self.player.world.blocks : []).find((q) => q.name === name);
          return b ? { ...b } : null;
        },
        /** Stand the hero on gauntlet platform k of island i (k = -1: the start on the island edge). */
        teleportGauntlet: (i: number, k: number) => {
          if (self.mode !== 'islands' || !self.islands) return null;
          const g = self.islands.get(i).branch?.gauntlet;
          if (!g) return null;
          self.updateIslandWindow(g.start.x);
          let x = g.start.x;
          let y = g.start.y;
          let z = g.start.z;
          if (k >= 0) {
            const b = g.plats[k].block;
            x = (b.minX + b.maxX) / 2;
            z = (b.minZ + b.maxZ) / 2;
            y = b.top;
          }
          self.player.respawnAt(x, y, z);
          self.camTarget.set(x, y + 0.8, z);
          self.gtView?.track(self.player, k >= 0 ? g.plats[k].block.name : 'floor');
          return { x, y, z };
        },
        /** Bot: drive the hero with a scripted input function (null to stop). */
        gtBot: (fn: ((t: number) => { moveX: number; moveZ: number; jump: boolean; dash: boolean }) | null) => {
          if (!fn) {
            self.botInput = null;
            return;
          }
          const t0 = self.simTime;
          self.botInput = () => ({ ...fn(self.simTime - t0), strikeAt: null, aim: null });
        },
        teleportSecret: (k: number) => {
          if (self.mode !== 'islands' || !self.islands) return null;
          const list = self.secretList(30);
          const s0 = list[k];
          if (!s0) return null;
          let x = s0.x - 1.0;
          let y = s0.y;
          let z = s0.z;
          if (s0.branch) {
            x = s0.branch.takeoff.x;
            y = s0.branch.takeoff.y;
            z = s0.branch.takeoff.z;
          }
          self.updateIslandWindow(x);
          self.player.respawnAt(x, y, z);
          if (s0.branch) self.player.facingAngle = Math.atan2(s0.branch.dir.x, s0.branch.dir.z);
          self.camTarget.set(x, y + 0.8, z);
          return { x, y, z, island: s0.island, where: s0.where };
        },
        setCombo: (n: number, hold = true) => {
          const c = Math.max(0, Math.floor(n));
          self.combo = c;
          self.maxCombo = Math.max(self.maxCombo, c);
          self.comboTimer = c > 0 ? self.comboHoldTime() : 0;
          self.comboHold = hold && c > 0;
          self.comboDrainAcc = 0;
          if (c === 0) self.shieldChargeCounter = 0;
        },
        /** v0.3.0: legacy combo->tier mapping for the v0.2.7 grading tests: in ISLANDS sets carried XP so the combined
         *  tier equals the old combo tier (0/5/10/20/35); elsewhere identical to setCombo. */
        setComboTier: (n: number, hold = true) => {
          const c = Math.max(0, Math.floor(n));
          self.combo = c;
          self.maxCombo = Math.max(self.maxCombo, c);
          self.comboTimer = c > 0 ? self.comboHoldTime() : 0;
          self.comboHold = hold && c > 0;
          self.comboDrainAcc = 0;
          if (c === 0) self.shieldChargeCounter = 0;
          if (self.mode === 'islands') {
            const legacy = c >= 35 ? 4 : c >= 20 ? 3 : c >= 10 ? 2 : c >= 5 ? 1 : 0;
            const bonus = c >= VIB_COMBO_BONUS[1] ? 2 : c >= VIB_COMBO_BONUS[0] ? 1 : 0;
            self.carriedXp = Math.ceil(VIB_XP_THRESHOLDS[Math.max(0, legacy - bonus)] * self.vibXpScale());
          }
        },
        /** v0.3.0: generator-only reachability sweep (no scene changes): every island of every seed must be fully reachable. */
        islandReach: (seeds: number[], maxIsland = 30) => {
          const out = { islands: 0, bad: [] as { seed: number; i: number; forward: number; back: number; cells: number }[], features: {} as Record<string, number>, loot: {} as Record<string, number>, lootOffBlock: 0, highLoot: 0, maxRise: 0, flatHomeBoss: true };
          for (const seed of seeds) {
            const chain = new IslandChain(seed);
            for (let i = 0; i <= maxIsland; i++) {
              const d = chain.get(i);
              out.islands++;
              const r = islandReachability(d.blocks, d.footprint, d.entry, d.exit);
              if (!r.ok) out.bad.push({ seed, i, forward: r.forward, back: r.back, cells: r.cells });
              if (d.shape !== 'normal' && d.features.length) out.flatHomeBoss = false;
              for (const f of d.features) out.features[f.kind] = (out.features[f.kind] ?? 0) + 1;
              const floorTop = Math.min(...d.blocks.map((b) => b.top));
              out.maxRise = Math.max(out.maxRise, Math.max(...d.blocks.map((b) => b.top)) - floorTop);
              for (const pk of d.pickups) {
                if (pk.kind !== 'loot' || !pk.loot) continue;
                out.loot[pk.loot] = (out.loot[pk.loot] ?? 0) + 1;
                const under = d.blocks.filter((b) => pk.x >= b.minX && pk.x <= b.maxX && pk.z >= b.minZ && pk.z <= b.maxZ);
                const top = under.length ? Math.max(...under.map((b) => b.top)) : NaN;
                if (!(Math.abs(top - pk.y) < 0.05)) out.lootOffBlock++;
                if (pk.y > floorTop + 1.0) out.highLoot++;
              }
            }
          }
          return out;
        },
        /** v0.3.0 loot hooks. */
        giveItem: (id: string, n = 1) => self.giveLoot(id, n, true),
        clearLoot: () => {
          self.islandSave.items = {};
          self.islandSave.buffs = [];
          self.arenaLoot = emptyLoot();
          self.resetItemRuntime();
        },
        setCritMode: (m: 'random' | 'always' | 'never') => {
          self.critMode = m;
        },
        forceMissile: (fromPlayer = true) => {
          self.forceMissileNext = true;
          if (!fromPlayer) return true;
          return self.launchMissile(self.player.x, self.player.y + 1.4, self.player.z, MISSILE_DAMAGE.comet, 1);
        },
        spawnChest: (kind: 'small' | 'large' | 'free' = 'small', dx = 1.8, dz = 0, rarity?: Rarity) => {
          if (!self.decor || self.mode !== 'islands') return null;
          const p = self.player;
          const id = `dbg:loot:${kind}:${Math.round(self.simTime * 1000)}:${self.decor.pickups.length}`;
          const pk = self.decor.addRuntimePickup({ id, kind: 'loot', loot: kind, rarity: rarity ?? rollRarity(kind, self.stats.luck, Math.random), x: p.x + dx, y: p.y, z: p.z + dz, baseXp: kind === 'large' ? 22 : kind === 'free' ? 0 : 10 }, self.curIsland);
          return pk ? { id, x: pk.def.x, y: pk.def.y, z: pk.def.z, cost: self.lootCost(pk), rarity: pk.def.rarity, variant: pk.variant ?? null } : null;
        },
        openChestById: (id: string) => {
          const pk = self.decor?.pickups.find((q) => q.def.id === id && q.def.kind === 'loot');
          return pk ? self.openLootChest(pk) : false;
        },
        openNearestChest: () => {
          if (!self.decor) return false;
          let best: PickupState | null = null;
          let bd = 1e9;
          for (const q of self.decor.pickups) {
            if (q.done || q.def.kind !== 'loot') continue;
            const d = Math.hypot(q.def.x - self.player.x, q.def.z - self.player.z);
            if (d < bd) {
              bd = d;
              best = q;
            }
          }
          return best ? self.openLootChest(best) : false;
        },
        lootState: () => ({
          items: { ...self.islandSave.items },
          buffs: self.islandSave.buffs.map((b) => ({ ...b })),
          stats: { ...self.stats },
          attackSpeed: self.player.attackSpeed,
          procs: { ...self.procLog },
          missiles: { active: self.missiles.active, launched: self.missiles.launched, impacts: self.missiles.impacts, draws: self.missiles.draws, list: self.missiles.snapshot() },
          lastLoot: self.lastLoot ? { ...self.lastLoot } : null,
          prompt: self.lootPrompt ? { id: self.lootPrompt.def.id, cost: self.lootCost(self.lootPrompt) } : null,
          catalog: ITEMS.map((d) => ({ id: d.id, name: d.name, rarity: d.rarity, stacking: d.stacking })),
          odds: { small: itemOdds('small', self.islandSave.upgrades.luck), large: itemOdds('large', self.islandSave.upgrades.luck) },
        }),
        updaterCheck: (force = true) => self.updateUi.check(force, true),
        updaterClearCache: () => clearUpdateCache(),
        updaterParse: (json: unknown) => parseRelease(json),
        updaterState: () => ({
          open: self.updateUi.open,
          release: self.updateUi.release,
          last: self.updateUi.lastResult,
          pauseStatus: document.getElementById('update-status')?.textContent ?? '',
          notes: document.getElementById('upd-notes')?.textContent ?? '',
          version: document.getElementById('upd-version')?.textContent ?? '',
        }),
        updaterHide: () => self.updateUi.hide(),
        shockStats: () => ({ hits: self.shockHits, dodges: self.shockDodges }),
        /** v0.3.0: set carried (unbanked) XP directly. */
        setCarried: (n: number) => {
          self.carriedXp = Math.max(0, Math.floor(n));
        },
        /** v0.3.0: carried XP at exactly the threshold of tier t (0..4), combo 0. */
        setTier: (t: number) => {
          const k = Math.max(0, Math.min(4, Math.floor(t)));
          self.carriedXp = Math.ceil(VIB_XP_THRESHOLDS[k] * self.vibXpScale());
          self.combo = 0;
          self.comboHold = false;
          return self.carriedXp;
        },
        comboState: () => ({ combo: self.combo, timer: self.comboTimer, hold: self.comboHold, holdTime: self.comboHoldTime(), mode: self.mode }),
        vibrance: () => ({
          ...self.vib.snapshot(),
          sceneBackground: self.scene.background instanceof THREE.Color ? '#' + self.scene.background.getHexString() : null,
          sceneFog: self.scene.fog ? '#' + (self.scene.fog as THREE.FogExp2).color.getHexString() : null,
          voidActual: self.islandPit ? '#' + (self.islandPit.material as THREE.MeshBasicMaterial).color.getHexString() : null,
          hemiActual: '#' + self.arenaHemiHex(),
          blooms: { last: { hex: '#' + self.bloom.lastHex.toString(16).padStart(6, '0'), radius: Number(self.bloom.lastRadius.toFixed(2)), big: self.bloom.lastBig }, alive: self.bloom.alive, spawned: self.bloom.spawned, capacity: self.bloom.capacity, instances: self.bloom.mesh.count, draws: self.bloom.mesh.visible ? 1 : 0 },
          motes: { shown: self.motes.shown, draws: self.motes.points.visible ? 1 : 0 },
          breaks: self.vib.breaks,
          comboHold: self.comboHold,
        }),
        bloomBurst: (n: number) => {
          for (let i = 0; i < n; i++) self.spawnBloom(self.player.x + (i % 8) * 0.7, self.player.z + Math.floor(i / 8) * 0.7, self.player.y, 1.2);
        },
        heroProbe: () => self.player.vibranceProbe(),
        playerScreen: () => {
          const v = new THREE.Vector3(self.player.x, self.player.y + 1.0, self.player.z).project(self.camera);
          return { x: (v.x * 0.5 + 0.5) * self.viewW, y: (-v.y * 0.5 + 0.5) * self.viewH, w: self.viewW, h: self.viewH };
        },
        decoStats: () => ({ ...(self.decor?.stats() ?? {}), chestsOpened: self.chestsOpened, registry: { ...assetRegistry.status } }),
        artInfo: () => ({
          kit: !!self.islandKit,
          kitTris: self.islandKit?.tris ?? 0,
          kitHullTris: self.islandKit?.hullTris ?? 0,
          kitPlacements: self.islandKit?.placements ?? 0,
          blockMeshVisible: self.islandMesh?.group.visible ?? null,
          shrine: self.models.has('home_shrine') ? 'home_shrine.glb' : 'placeholder',
          files: { ...self.models.files },
          registry: { ...assetRegistry.status },
          bossModel: self.enemies.find((e) => e.isBoss)?.model.getObjectByName('Pivot_Torso') ? (self.models.has('harbor_colossus') ? 'harbor_colossus_v2' : 'dock_capstan x2') : null,
          bossScale: self.enemies.find((e) => e.isBoss)?.model.scale.x ?? null,
          bossRadius: self.enemies.find((e) => e.isBoss)?.radius ?? null,
        }),
        setDecorQuality: (q: string) => {
          if (q === 'high' || q === 'low' || q === 'off') self.setDecorQuality(q);
        },
        islandPickups: () =>
          (self.decor?.pickups ?? []).map((q) => ({ id: q.def.id, kind: q.def.kind, island: q.island, x: q.def.x, y: q.def.y, z: q.def.z, done: q.done, xp: Math.max(1, Math.round(q.def.baseXp * difficultyFor(Math.max(1, q.island)).xpScale)) })),
        knockPlayer: (kx: number, kz: number) => {
          self.player.debugKnock(kx, kz);
          return { stops: self.player.knockEdgeStops };
        },
        knockStops: () => self.player.knockEdgeStops,
        islandAudio: () => soundManager.audioDebug(),
        cueLog: (since = 0) => soundManager.cueLog.filter((c) => c.t >= since).map((c) => ({ ...c })),
        clearCueLog: () => {
          soundManager.cueLog.length = 0;
        },
        loadIslandAudio: () => soundManager.loadIslandPack(),
        getIslandState: () => {
          const p = self.player;
          const sv = self.islandSave;
          return {
            mode: self.mode,
            seed: sv.seed,
            cur: self.curIsland,
            home: sv.homeIndex,
            tier: sv.homeTier,
            bossesDefeated: sv.bossesDefeated,
            carried: self.carriedXp,
            banked: sv.banked,
            masterpieceCount: sv.masterpieceCount,
            paintedHomes: [...sv.paintedHomes],
            lastBossKill: self.lastBossKill ? { ...self.lastBossKill } : null,
            upgrades: { ...sv.upgrades },
            hp: p.hp,
            maxHp: p.maxHp,
            x: p.x,
            y: p.y,
            z: p.z,
            grounded: p.grounded,
            onShrine: self.onShrine,
            menuOpen: self.islandsHud.menuOpen,
            recallHeld: self.recallHeld,
            recallBlocked: self.recallBlocked,
            recalls: self.recalls,
            deaths: self.islandDeaths,
            pitFalls: self.pitFalls,
            dashChargeTime: p.getDashDebug().chargeTimeFull,
            dashCooldown: PLAYER_CONFIG.dashCooldown * Math.max(DASH_CONFIG.minCooldownMult, p.boons.dashCooldownMult),
            dashMaxDistance: p.dashDistanceFor(1),
            enemies: self.enemies.map((e) => ({
              id: e.id,
              kind: e.kind,
              hp: e.hp,
              maxHp: e.maxHp,
              island: e.islandIndex,
              boss: e.isBoss,
              damage: e.damage,
              xp: e.xpValue,
              x: e.x,
              z: e.z,
            })),
          };
        },
        freeze: (on: boolean) => {
          self.debugFreeze = on;
        },
        setCamDist: (d: number | null) => {
          self.camDistOverride = d;
        },
        leaveTestRoom: () => self.leaveTestRoom(),

        /** v0.3.7 state + controls. */
        v037: () => ({
          log: [...self.v037.log],
          forkOpen: self.v037.forkOpen,
          forkFor: self.v037.forkFor,
          forkOpts: [...self.v037.forkOpts],
          forkSel: self.v037.forkSel,
          forkAt: self.v037.forkAt,
          elevatorReady: self.v037.elevatorReady,
          elevator: self.elevator ? { island: self.elevator.island, x: self.elevator.x, z: self.elevator.z, y: self.elevator.y, visible: self.elevator.group.visible, lit: self.elevatorLit(), beam: self.elevator.beam.visible } : null,
          rides: self.v037.rides,
          routes: { ...self.islandSave.routes },
          tinted: self.islandSave.tinted,
          tintedBest: self.islandSave.tintedBest,
          lit: [...self.islandSave.litElevators],
          shieldPairs: self.v037.shieldPairs,
          chip: self.tintChip ? { shown: self.tintChip.style.display !== 'none', text: self.tintChip.textContent } : null,
          rings: self.bossFx ? self.bossFx.rings.length : 0,
          ringInstances: self.bossFx ? self.bossFx.ringMesh.count : 0,
          fxVisible: self.bossFx ? self.bossFx.meshes().filter((m) => m.visible).length : 0,
          route: self.routeFor(self.curIsland),
          cur: self.curIsland,
          wayShrine: !!self.wayShrine?.visible,
          enemies: self.enemies.filter((e) => e.alive).map((e) => ({ id: e.id, kind: e.kind, role: e.role, x: +e.x.toFixed(2), y: +e.y.toFixed(2), z: +e.z.toFixed(2), hp: e.hp, maxHp: e.maxHp, dmg: e.damage, boss: e.isBoss, elite: e.isElite, shield: e.shieldMult, untouchable: e.untouchable, vuln: e.vulnMult, phase: e.phase, st: e.mem.st ?? null, owner: e.mem.owner ?? null, tinted: e.mem.tinted ?? 0, color: e.colorShift ? e.colorShift.getHexString() : null, island: e.islandIndex })),
        }),
        v037Clear: () => { self.v037.log = []; },
        rideState: () => ({ riding: !!self.ride, t: self.ride ? +self.ride.t.toFixed(2) : null, py: +self.player.y.toFixed(2), camY: +self.camTarget.y.toFixed(2), fade: self.fadeEl ? Number(self.fadeEl.style.opacity) : 0, lift: self.elevator ? +(self.elevator.group.position.y - self.elevator.y).toFixed(2) : null, cur: self.curIsland, tinted: self.islandSave.tinted, barShown: document.getElementById('isl-boss')!.classList.contains('show') }),
        islandDeathNow: () => { if (self.mode === 'islands') self.islandDeath(); },
        // ---- v0.3.11 hooks ----
        v0311: () => {
          const sv = self.islandSave;
          const P = self.patterns;
          return {
            marks: self.heroMarks ? { ...self.heroMarks.state, shadowVisible: self.heroMarks.shadow.visible, reticleVisible: self.heroMarks.reticle.visible } : null,
            patterns: P ? { alive: P.alive, casting: P.casting, draws: P.draws(), log: { ...P.log, casts: { ...P.log.casts } }, circles: P.circles.count, lines: P.lines.count, shots: P.shots.count } : null,
            plans: self.enemies.filter((e) => e.alive).map((e) => ({ id: e.id, kind: e.kind, boss: e.isBoss, elite: e.isElite, role: e.role, hold: e.mem.patHold ?? 0, plan: self.patternPlan(e) })),
            shieldReadyAt: self.shieldReadyAt, simTime: self.simTime, shieldActive: self.player.shieldActive, shieldCharge: self.shieldChargeCounter,
            atkSpeed: self.player.attackSpeed, strikeOverflow: self.player.strikeOverflow(), gunOverflow: self.gunOverflow, boltPool: self.bolts.pool.length, boltsAlive: self.bolts.alive, runTempo: self.runTempo(),
            runsStarted: self.runsStarted, saveWipes: self.saveWipes, paused: self.paused, mode: self.mode, screen: self.screenState,
            save: { upgrades: { ...sv.upgrades }, banked: sv.banked, metaXp: sv.metaXp ?? 0, runs: sv.runs ?? 0, bestIsland: sv.bestIsland ?? 0, tinted: sv.tinted, tintedBest: sv.tintedBest, homeIndex: sv.homeIndex, homeTier: sv.homeTier, items: Object.values(sv.items).reduce((a, b) => a + b, 0), runCleared: sv.runCleared ?? 0, routes: Object.keys(sv.routes).length, masterpieceCount: sv.masterpieceCount },
            stored: (() => { try { return window.localStorage.getItem('chromawake_islands_v1'); } catch { return null; } })(),
          };
        },
        castPattern: (id: number, kind: 'slam' | 'shock' | 'spiral' | 'burst' | 'beam') => {
          const e = self.enemies.find((q) => q.id === id);
          if (!e) return false;
          if (!self.patterns) self.patterns = new Patterns(self.scene);
          const plan = self.patternPlan(e) ?? { kinds: [kind], every: 6, shots: 0, speed: 6.2, tinted: 0 };
          self.patterns.cast(e, kind, plan, self.player.x, self.player.z);
          return true;
        },
        setPatternsOff: (v: boolean) => { self.patternsOff = v; if (v) self.patterns?.reset(); },
        startNewRun: () => self.startNewRun('debug'),
        wipeAllSaveData: () => self.wipeAllSaveData(),
        setRunCleared: (n: number) => { self.islandSave.runCleared = n; },
        breakShield: () => { self.player.shieldActive = false; },
        pinEnemy: (id: number, x: number, z: number) => { const e = self.enemies.find((q) => q.id === id); if (e) { e.x = x; e.z = z; e.vx = e.vz = 0; } },
        setPlayerAir: (x: number, y: number, z: number) => { const p = self.player; p.x = x; p.z = z; p.y = y; p.vy = 0; p.grounded = false; if (self.mode === 'islands') self.updateIslandWindow(x); },
        islandGeo: (i: number) => { const isl = self.islands!.get(i); return { cx: isl.center.x, cz: isl.center.z, top: isl.top, minX: isl.main.minX, maxX: isl.main.maxX, minZ: isl.main.minZ, maxZ: isl.main.maxZ }; },
        heroPowerAt: (lvl: number, tinted: number) => heroPower(lvl) * tintedHeroDmg(tinted),
        /** One base hit (no crit, no combo) on a foe: damage dealt as the game computes it. */
        probeHit: (id: number) => {
          const e = self.enemies.find((q) => q.id === id);
          if (!e) return null;
          const c0 = self.combo;
          self.combo = 0;
          const prev = self.critMode;
          self.critMode = 'never';
          const hp0 = e.hp;
          const dmg = Math.round(PLAYER_CONFIG.baseDamage * self.player.boons.damageMult);
          self.onHitEnemy(e, dmg, 0, 0);
          self.critMode = prev;
          self.combo = c0;
          return { dealt: hp0 - e.hp, maxHp: e.maxHp, dmg: e.damage, attackRate: e.baseAttackRate };
        },
        spawnBuffer: (x: number, z: number) => { self.debugSpawn('rope_wight', x, z); const e = self.enemies[self.enemies.length - 1]; self.makeBuffer(e, 1); return e.id; },
        damageEnemy: (id: number, amt: number) => { const e = self.enemies.find((q) => q.id === id); return e ? e.takeDamage(amt, 0.01, 0).damage : -1; },
        arenaBufferRate: (wave: number, n: number) => { let k = 0; for (let i = 0; i < n; i++) if (arenaHasBuffer(wave, Math.random)) k++; return k / n; },
        setForceBuffer: (v: boolean | null) => { self.debugForceBuffer = v; },
        openFork: (b: number) => self.openFork(b),
        pickFork: (k: number) => self.pickFork(k),
        setRoute: (b: number, r: RouteKind | null) => { if (r) self.islandSave.routes[String(b)] = r; else delete self.islandSave.routes[String(b)]; saveIslandSave(self.islandSave); },
        setTinted: (l: number) => { self.islandSave.tinted = l; self.islandSave.tintedBest = Math.max(self.islandSave.tintedBest, l); },
        resetV037Save: () => { const sv = self.islandSave; sv.routes = {}; sv.tinted = 0; sv.tintedBest = 0; sv.litElevators = []; sv.riddenElevators = []; saveIslandSave(sv); self.v037.forkAt = -1; self.v037.forkOpen = false; if (self.forkEl) self.forkEl.style.display = 'none'; },
        /** v0.4.3 island shapes / biomes. forceIsland rebuilds island i with a layout / biome override (null clears). */
        forceIsland: (i: number, layout: string | null, biome: string | null) => {
          const ch = self.islands;
          if (!ch) return null;
          if (!layout && !biome) ch.overrides.delete(i);
          else ch.overrides.set(i, { ...(layout ? { layout: layout as IslandDef['layout'] } : {}), ...(biome ? { biome: biome as IslandDef['biome'] } : {}) });
          ch.rebuild(i);
          self.islandKit?.invalidate(i);
          self.clearEntities();
          self.spawnedIslands.delete(i);
          self.clearedIslands.delete(i);
          self.biomeToastIsland = -1;
          self.updateIslandWindow(self.player.x, true);
          const isl = ch.get(i);
          return { layout: isl.layout, biome: isl.biome };
        },
        islandInfo043: (i: number) => {
          const ch = self.islands!;
          const isl = ch.get(i);
          const next = ch.get(i + 1);
          const topAt = (x: number, z: number) => { let b: number | null = null; for (const k of isl.blocks) if (x >= k.minX && x <= k.maxX && z >= k.minZ && z <= k.maxZ && (b === null || k.top > b)) b = k.top; return b; };
          const reach = islandReachability(isl.blocks, isl.footprint, isl.entry, isl.exit);
          const fpArea = (isl.footprint.maxX - isl.footprint.minX) * (isl.footprint.maxZ - isl.footprint.minZ);
          return {
            index: i, layout: isl.layout, biome: isl.biome, top: isl.top, blocks: isl.blocks.map((b) => ({ ...b })), footprint: { ...isl.footprint },
            entry: { ...isl.entry, y: topAt(isl.entry.x, isl.entry.z) }, exit: { ...isl.exit, y: topAt(isl.exit.x, isl.exit.z) },
            reachOk: reach.ok, cells: reach.cells, coverage: +(reach.cells * 0.25 / fpArea).toFixed(3),
            spawnsOnFloor: isl.spawnSpots.every((sp) => topAt(sp.x, sp.z) !== null), nSpawns: isl.spawnSpots.length,
            pickupsOnGround: isl.pickups.filter((q) => q.kind !== 'mote').every((q) => { const t = topAt(q.x, q.z); return t !== null && Math.abs(t - q.y) < 0.02; }),
            pickups: isl.pickups.map((q) => ({ kind: q.kind, x: q.x, y: q.y, z: q.z })),
            center: { ...isl.center, y: topAt(isl.center.x, isl.center.z) },
            hazard: JSON.parse(JSON.stringify(isl.hazard)), nextLinkOk: !!next.linkIn && Math.abs(next.linkIn.fromTop - isl.top) < 1e-6,
          };
        },
        biomeStats: (n = 60) => {
          const ch = self.islands!;
          const out: Record<string, number> = {};
          for (let i = 1; i <= n; i++) { const isl = ch.get(i); out[isl.layout] = (out[isl.layout] ?? 0) + 1; out[isl.biome] = (out[isl.biome] ?? 0) + 1; }
          return out;
        },
        v043: () => ({ ...self.v043, toasts: [...self.v043.toasts], friction: self.player.groundFriction, cur: self.curIsland, overlayQuads: self.biomeView?.quads ?? 0, overlayVisible: self.biomeView?.mesh.visible ?? false,
          hero: { x: self.player.x, y: self.player.y, z: self.player.z, hp: self.player.hp, grounded: self.player.grounded, vx: self.player.vx, vz: self.player.vz } }),
        resetV043: () => { self.v043 = { acidTicks: 0, acidDamage: 0, acidBlocked: 0, toasts: [], beltPushed: 0 }; },
        setHeroPos: (x: number, y: number, z: number) => { const p = self.player; p.respawnAt(x, y, z); p.vx = 0; p.vz = 0; p.invulnTimer = 0; self.camTarget.set(x, y + 0.8, z); },
        setHeroHp: (hp: number) => { self.player.hp = hp; self.player.invulnTimer = 0; },
        spawnIslandNow: (i: number) => { self.clearEntities(); self.spawnedIslands.delete(i); self.clearedIslands.delete(i); self.spawnIsland(i); },
        routeMods: (i: number) => self.routeModsFor(i),
        forkOptionsFor: (seed: number, b: number) => forkOptions(seed, b),
        bossTypeFor: (b: number) => bossTypeFor(b, BOSS_EVERY),
        islandHasBuffer: (seed: number, i: number) => islandHasBuffer(seed, i, BOSS_EVERY),
        bossDefs: () => BOSSES,
        setPlayerY: (y: number) => { self.player.y = y; },
        /** v0.3.0 threat: force the combo tier used for threat rolls (null = live), force elite / boss rolls. */
        threatSet: (o: { tier?: number | null; boss?: boolean; elite?: boolean; lastBossWave?: number; lastRandomBossIsland?: number }) => {
          if (o.tier !== undefined) self.debugTier = o.tier;
          self.debugForce = { boss: o.boss, elite: o.elite };
          if (o.lastBossWave !== undefined) self.lastBossWave = o.lastBossWave;
          if (o.lastRandomBossIsland !== undefined) self.lastRandomBossIsland = o.lastRandomBossIsland;
          return true;
        },
        threatState: () => ({
          ...self.threatLog,
          bossDrops: [...self.threatLog.bossDrops],
          tier: self.threatTier(),
          wave: self.wave,
          shieldNeed: self.shieldNeed(),
          lastBossWave: self.lastBossWave,
          lastRandomBossIsland: self.lastRandomBossIsland,
          arenaItems: { ...self.arenaLoot.items },
          homeIndex: self.islandSave.homeIndex,
          enemies: self.enemies.map((e) => ({ kind: e.kind, hp: e.maxHp, dmg: e.damage, elite: e.isElite, boss: e.isBoss, random: e.randomBoss, speed: +e.speedMult.toFixed(3), atk: +e.attackRate.toFixed(3), island: e.islandIndex })),
          pending: self.pendingSpawns.map((q) => q.kind + (q.mod ? ':' + q.mod : '')),
        }),
        resetThreatLog: () => {
          self.threatLog = { elites: 0, randomBosses: 0, eliteDrops: 0, bossDrops: [], bossWaves: [], bossIslands: [] };
          return true;
        },
        /** Roll beginWave(wave) n times at a forced tier; counts GILDED elites and random bosses (spawns cleared each time). */
        rollWaves: (tier: number, wave: number, n: number) => {
          self.debugTier = tier;
          let elites = 0;
          let bosses = 0;
          let banners = 0;
          for (let k = 0; k < n; k++) {
            self.clearEntities();
            self.lastBossWave = -99;
            const b0 = self.pendingBanners.length;
            self.beginWave(wave);
            elites += self.pendingSpawns.filter((q) => q.mod === 'elite').length + self.enemies.filter((e) => e.isElite).length;
            bosses += self.pendingSpawns.filter((q) => q.mod === 'boss').length + self.enemies.filter((e) => e.randomBoss).length;
            if (self.pendingBanners.length > b0 && self.pendingBanners[self.pendingBanners.length - 1].title === 'A COLOSSUS STIRS') banners++;
          }
          self.clearEntities();
          self.pendingBanners = [];
          self.debugTier = null;
          return { tier, wave, n, elites, bosses, banners, elitePerWave: +(elites / n).toFixed(3), bossRate: +(bosses / n).toFixed(3) };
        },
        /** Arena waves from..to in order with the boss roll forced: shows the no-early-boss rule and the 4-wave cooldown. */
        waveSeq: (from: number, to: number) => {
          self.debugForce = { boss: true };
          self.lastBossWave = -99;
          const bosses: number[] = [];
          for (let w = from; w <= to; w++) {
            self.clearEntities();
            self.beginWave(w);
            if (self.pendingSpawns.some((q) => q.mod === 'boss') || self.enemies.some((e) => e.randomBoss)) bosses.push(w);
          }
          self.clearEntities();
          self.pendingBanners = [];
          self.debugForce = {};
          self.lastBossWave = -99;
          return bosses;
        },
        /** Difficulty curves for the report: arena waves 1..n and islands 1..n (v0.3.0 vs v0.2.x). */
        threatCurves: (n = 30) => {
          const arena = [];
          for (let w = 1; w <= n; w++) {
            const t = arenaThreat(w);
            THREAT_OPTS.legacy = true;
            const o = arenaThreat(w);
            THREAT_OPTS.legacy = false;
            arena.push({ w, hp: +t.hp.toFixed(2), dmg: t.damage, speed: +t.speed.toFixed(2), atk: +t.attackRate.toFixed(2), alive: t.maxAlive, gap: +t.spawnGap.toFixed(2), shield: t.shieldExtra, oldHp: +o.hp.toFixed(2), count: getWaveSpawns(w).spawns.reduce((a, q) => a + q.count, 0) });
          }
          const islands = [];
          for (let d = 1; d <= n; d++) {
            const t = difficultyFor(d);
            islands.push({ d, hp: +t.hpScale.toFixed(2), dmg: t.damage, count: t.count, speed: +t.speed.toFixed(2), atk: +t.attackRate.toFixed(2), oldHp: +(1 + 0.12 * (d - 1)).toFixed(2), oldDmg: 1 + Math.floor(d / 12), oldCount: Math.min(6, 2 + Math.floor(d / 3)) });
          }
          return { arena, islands, eliteChance: ELITE_CHANCE, bossChance: RANDOM_BOSS_CHANCE, tierThreat: TIER_THREAT };
        },
        /** Start arena wave w now (threat rolls apply). */
        beginWaveAt: (w: number) => {
          self.clearEntities();
          self.beginWave(w);
          return self.pendingSpawns.map((q) => q.kind + (q.mod ? ':' + q.mod : ''));
        },
        /** Spawn one GILDED elite or wandering colossus next to the player (arena / test room). */
        spawnThreat: (mod: 'elite' | 'boss', dx = 4, dz = 0) => {
          self.pendingSpawns.unshift({ kind: mod === 'boss' ? 'dock_capstan' : 'ash_porter', mod });
          self.spawnNextFromQueue(self.player.x + dx, self.player.z + dz);
          const e = self.enemies[self.enemies.length - 1];
          return { kind: e.kind, hp: e.maxHp, dmg: e.damage, elite: e.isElite, boss: e.isBoss, random: e.randomBoss, scale: e.sizeScale };
        },
        /** Kill one live enemy matching the filter through the normal kill path (drops included). */
        killWhere: (f: { boss?: boolean; elite?: boolean; random?: boolean }) => {
          const e = self.enemies.find((q) => q.alive && (f.boss === undefined || q.isBoss === f.boss) && (f.elite === undefined || q.isElite === f.elite) && (f.random === undefined || q.randomBoss === f.random));
          if (!e) return null;
          const info = { kind: e.kind, boss: e.isBoss, elite: e.isElite, random: e.randomBoss, island: e.islandIndex };
          self.onHitEnemy(e, e.hp + 1, 1, 0);
          if (!e.alive) {
            self.onKillEnemy(e);
            e.destroy();
            self.enemies.splice(self.enemies.indexOf(e), 1);
          }
          return info;
        },
        /**
         * v0.3.0 difficulty sim: a scripted bot plays an arena run headlessly (60 Hz fixed steps).
         * profile 'first' = a decent first pad run (slow reactions, dodges ~45% of telegraphs, hops ~40% of rings);
         * 'skilled' = fast reactions, dodges ~85%, hops ~85%. Boons are picked at random.
         */
        simBot: (profile: 'first' | 'skilled' = 'first', maxWave = 40, maxSeconds = 1500, legacy = false, seed = 0) => {
          THREAT_OPTS.legacy = legacy;
          // seed > 0: Math.random is a seeded mulberry32 for the whole run, so a run replays exactly (paired new vs old curve).
          const realRandom = Math.random;
          if (seed > 0) {
            let a = seed >>> 0;
            Math.random = () => {
              a = (a + 0x6d2b79f5) >>> 0;
              let t = a;
              t = Math.imul(t ^ (t >>> 15), t | 1);
              t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
              return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
            };
          }
          const P = profile === 'skilled' ? { react: 0.18, dodge: 0.85, hop: 0.85, strikeGap: 0.22, reach: 1.9 } : { react: 0.4, dodge: 0.45, hop: 0.4, strikeGap: 0.34, reach: 1.7 };
          // v0.3.9 SPLATTER JACK: the same bot keeps a gun distance and holds fire while a foe is in range (same reactions / dodges).
          if (self.player.hero === 'gunslinger') {
            P.reach = profile === 'skilled' ? 6.5 : 5.5;
            P.strikeGap = 0;
          }
          self.leaveMode();
          self.screenState = 'title';
          self.startGame();
          self.debugTier = null;
          const scr = (): string => self.screenState;
          const decided = new Map<string, { go: boolean; at: number }>();
          let dashFrames = 0;
          let dashAim: { x: number; z: number } | null = null;
          let lastStrike = -9;
          let jumpQueued = false;
          const waveLog: { wave: number; t: number; hp: number }[] = [];
          let lastWave = 0;
          let hpLost = 0;
          let prevHp = self.player.hp;
          self.botInput = () => {
            const p = self.player;
            const t = self.simTime;
            let mx = 0;
            let mz = 0;
            let strikeAt: { x: number; z: number } | null = null;
            let jump = false;
            if (dashFrames > 0) {
              dashFrames--;
              return { moveX: dashAim!.x, moveZ: dashAim!.z, jump: false, dash: dashFrames > 0, strikeAt: null, aim: dashAim };
            }
            const live = self.enemies.filter((e) => e.alive);
            for (const e of live) {
              const dx = p.x - e.x;
              const dz = p.z - e.z;
              const d = Math.hypot(dx, dz);
              if (e.phase === 'windup' && d < (e.kind === 'rope_wight' ? 11 : e.kind === 'dock_capstan' ? 3.6 * e.sizeScale : 6)) {
                const key = `w${e.id}:${Math.floor(t / 1.2)}`;
                let dec = decided.get(key);
                if (!dec) decided.set(key, (dec = { go: Math.random() < P.dodge, at: t + P.react }));
                if (dec.go && t >= dec.at && e.kind !== 'dock_capstan') {
                  decided.set(key, { go: false, at: 0 });
                  const l = Math.max(0.01, d);
                  const side = Math.random() < 0.5 ? 1 : -1;
                  dashAim = { x: (-dz / l) * side * 0.8 + (dx / l) * 0.6, z: (dx / l) * side * 0.8 + (dz / l) * 0.6 };
                  dashFrames = 4;
                  return { moveX: dashAim.x, moveZ: dashAim.z, jump: false, dash: true, strikeAt: null, aim: dashAim };
                }
              }
              if (e.ringR > 0 && p.grounded) {
                const gap = d - e.ringR;
                if (gap > 0 && gap < 1.4) {
                  const key = `r${e.id}:${Math.floor(t / 2)}`;
                  let dec = decided.get(key);
                  if (!dec) decided.set(key, (dec = { go: Math.random() < P.hop, at: 0 }));
                  if (dec.go && !jumpQueued) {
                    jump = true;
                    jumpQueued = true;
                  }
                }
              }
            }
            if (p.grounded && !jump) jumpQueued = false;
            const tgt = live.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
            if (tgt) {
              const dx = tgt.x - p.x;
              const dz = tgt.z - p.z;
              const d = Math.hypot(dx, dz);
              const crowd = live.filter((e) => Math.hypot(e.x - p.x, e.z - p.z) < 2.6).length;
              if (d > P.reach + tgt.radius * 0.5) {
                mx = dx / d;
                mz = dz / d;
              } else if (crowd >= 3) {
                mx = -dx / d;
                mz = -dz / d;
              }
              if (d < P.reach + tgt.radius + 0.6 && t - lastStrike >= P.strikeGap) {
                lastStrike = t;
                strikeAt = { x: tgt.x, z: tgt.z };
              }
            }
            return { moveX: mx, moveZ: mz, jump, dash: false, strikeAt, aim: null };
          };
          const steps = Math.round(maxSeconds * 60);
          let i = 0;
          try {
            for (; i < steps; i++) {
              if (scr() === 'boon') {
                const pool = offerUpgrades(self.upgradeLevels(), 'arena', Math.random, 3, self.player.hero);
                self.selectBoon(pool[Math.floor(Math.random() * pool.length)].id);
              }
              if (scr() === 'gameover' || self.wave > maxWave) break;
              if (self.wave !== lastWave) {
                lastWave = self.wave;
                waveLog.push({ wave: self.wave, t: +self.simTime.toFixed(1), hp: self.player.hp });
              }
              self.stepSimulation(1 / 60);
              if (self.player.hp < prevHp) hpLost += prevHp - self.player.hp;
              prevHp = self.player.hp;
            }
          } finally {
            Math.random = realRandom;
            THREAT_OPTS.legacy = false;
            self.botInput = null;
            self.botStrikeAt = null;
          }
          const out = {
            profile,
            legacy,
            seed,
            died: scr() === 'gameover',
            wave: self.wave,
            seconds: Math.round(i / 60),
            maxCombo: self.maxCombo,
            score: self.score,
            hpLost,
            elites: self.threatLog.elites,
            randomBosses: self.threatLog.bossWaves.slice(),
            waves: waveLog,
          };
          self.leaveMode();
          return out;
        },
        /** v0.3.4: n boss (or elite) item drops at a luck level -> counts per item id and rarity (the same table threatDrop uses). */
        dropSample: (n: number, luck = 0, boss = true) => {
          const byId: Record<string, number> = {};
          const byRarity: Record<string, number> = { common: 0, uncommon: 0, legendary: 0 };
          for (let i = 0; i < n; i++) {
            const rar = rollWeighted(luckShift(boss ? BOSS_DROP_WEIGHTS : ELITE_DROP_WEIGHTS, luck), Math.random);
            const it = itemFromRarity(rar, Math.random);
            byId[it.id] = (byId[it.id] ?? 0) + 1;
            byRarity[rar]++;
          }
          return { byId, byRarity };
        },
        /** v0.3.1: deal dmg to the nearest live enemy through the normal hit path (crit per setCritMode). */
        hitNearest: (dmg = 1) => {
          const p = self.player;
          const e = self.enemies.filter((q) => q.alive).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
          if (!e) return null;
          self.onHitEnemy(e, dmg, 1, 0);
          return { id: e.id, hp: e.hp };
        },
        /** v0.3.1: n missile launches back to back (throttle test). */
        launchMissiles: (n: number) => {
          let ok = 0;
          for (let i = 0; i < n; i++) if (self.launchMissile(self.player.x, self.player.y + 1.4, self.player.z, MISSILE_DAMAGE.comet, 1)) ok++;
          return ok;
        },
        /** v0.3.1: n GILDED elites back to back (throttle test). */
        spawnElites: (n: number) => {
          for (let i = 0; i < n; i++) {
            self.pendingSpawns.unshift({ kind: 'ash_porter', mod: 'elite' });
            self.spawnNextFromQueue(self.player.x + 4 + i, self.player.z);
          }
          return self.enemies.filter((e) => e.isElite).length;
        },
        registryCues: () => soundManager.audioDebug().cues,
        quitState: () => ({ quits: self.quitCount, screen: self.screenState, mode: self.mode, paused: self.paused, enemies: self.enemies.length, pending: self.pendingSpawns.length, cues: self.pendingCues.length, missiles: self.missiles.active, combo: self.combo, charging: self.player.isDashCharging, dashing: self.player.isDashing }),
        room: () => {
          const p = self.player;
          const g = p.world.groundAt(p.x, p.z, p.y, 0.05);
          return {
            mode: self.mode,
            x: p.x,
            y: p.y,
            z: p.z,
            vy: p.vy,
            grounded: p.grounded,
            groundY: g,
            lastSafe: { ...p.lastSafe },
            pitFalls: self.pitFalls,
            hp: p.hp,
            invuln: p.invulnTimer,
            enemies: self.enemies.map((e) => ({
              id: e.id,
              x: e.x,
              z: e.z,
              baseY: e.baseY,
              confine: e.confine ? { ...e.confine } : null,
            })),
          };
        },
        camera: () => ({
          target: { x: self.camTarget.x, y: self.camTarget.y, z: self.camTarget.z },
          pos: { x: self.camera.position.x, y: self.camera.position.y, z: self.camera.position.z },
          fov: self.camera.fov,
        }),
        render: () => ({ calls: self.renderer.info.render.calls, triangles: self.renderer.info.render.triangles }),
        /** v0.3.3 graphics state: tier, painterly, shadow map / frustum, sea mode, post targets. */
        gfx: () => {
          const sun = self.arena.sun;
          const sc = sun.shadow.camera;
          return {
            quality: self.decorQuality,
            tier: self.gfxTier,
            painterlyPref: self.painterlyPref,
            painterly: self.painterlyOn() && !!self.post,
            post: self.post && self.painterlyOn() ? self.post.size : null,
            shadows: sun.castShadow,
            shadowMap: sun.shadow.mapSize.x,
            shadowFrustum: { w: +(sc.right - sc.left).toFixed(2), h: +(sc.top - sc.bottom).toFixed(2) },
            sunTarget: [+sun.target.position.x.toFixed(2), +sun.target.position.z.toFixed(2)],
            hero: [+self.player.x.toFixed(2), +self.player.z.toFixed(2)],
            waterHigh: self.arena.waterHigh,
            exposure: self.renderer.toneMappingExposure,
            heroFile: self.player.heroFile,
            capeSign: self.player.capeSign,
            button: document.getElementById('btn-painterly')?.textContent ?? null,
            capeRotX: (() => {
              const c = self.player.model.getObjectByName('Pivot_Cape');
              return c ? +c.rotation.x.toFixed(3) : null;
            })(),
            heroShadowNdc: (() => {
              const sc = sun.shadow.camera;
              sc.updateMatrixWorld();
              const v = new THREE.Vector3(self.player.x, self.player.y + 1, self.player.z).applyMatrix4(sc.matrixWorldInverse).applyMatrix4(sc.projectionMatrix);
              return [+v.x.toFixed(3), +v.y.toFixed(3)];
            })(),
          };
        },
        /** Exposure probe: hide additive particles and the blade / eye glows (they legitimately saturate) so bone pixels can be measured. */
        hideAdditive: (on: boolean) => {
          self.scene.traverse((o) => {
            const m = (o as THREE.Mesh).material as THREE.Material | undefined;
            if (m && !Array.isArray(m) && (m.blending === THREE.AdditiveBlending || m.userData.crisp === 'glow')) {
              if (on) {
                o.userData.addVis = o.visible;
                o.visible = false;
              } else if (o.userData.addVis !== undefined) o.visible = o.userData.addVis as boolean;
            }
          });
        },
        /** Bench only: force the sun shadow pass on / off until the next quality change. */
        forceShadows: (on: boolean) => {
          self.arena.sun.castShadow = on;
        },
        /** Tests: exaggerate / restore the painterly paper strength (default 0.05). */
        setPaper: (v: number) => {
          if (self.post) self.post.uniforms.paper.value = v;
        },
        treeFades: () => self.decor?.treeFades() ?? [],
        setPainterly: (on: boolean) => {
          if (self.painterlyPref !== on) self.togglePainterly();
        },
        /** Every visible mesh with castShadow, grouped by the role tagged on it or an ancestor; `stray` lists untagged casters. */
        shadowCasters: () => {
          const roles: Record<string, number> = {};
          const stray: string[] = [];
          self.scene.traverseVisible((o) => {
            if (!(o instanceof THREE.Mesh) || !o.castShadow) return;
            let r: string | undefined;
            for (let p: THREE.Object3D | null = o; p && !r; p = p.parent) r = p.userData.shadowRole as ShadowRole | undefined;
            if (r) roles[r] = (roles[r] ?? 0) + 1;
            else stray.push(o.name || o.type);
          });
          return { roles, stray, lightCasts: self.arena.sun.castShadow };
        },
      },
    };
  }
}
