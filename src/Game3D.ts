import * as THREE from 'three';
import { soundManager } from './audio';
import type { IslandSfxKey, SfxKey } from './audio';
import { ARENA_HALF_D, ARENA_HALF_W, BOON_POOL, DASH_CONFIG, getWaveSpawns, PALETTE, PLAYER_CONFIG } from './constants';
import { Enemy3D, RopeProjectile3D } from './entities/Enemy3D';
import { Player3D } from './entities/Player3D';
import { DiagOverlay } from './diagnostics';
import { getHapticsInfo, Rumble } from './haptics';
import { GamepadInput } from './input/GamepadInput';
import { PadMenu } from './input/PadMenu';
import { resolveAim, stickToWorld } from './input/aim';
import { loadRecords, saveRecords, SaveRecord, setTouchControls } from './platform';
import { resolveArenaObstacles } from './systems/ArenaPhysics';
import { DomHud } from './systems/DomHud';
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
} from './systems/Islands';
import { DecorQuality, IslandDecor, loadDecorQuality, PALETTES, PickupState, saveDecorQuality } from './systems/IslandDecor';
import { assetRegistry } from './assets/registry';
import { IslandKit } from './systems/IslandKit';
import { HOME_LEVEL, palette, Vibrance } from './systems/Vibrance';
import { PaintBloom, PaintMotes } from './systems/PaintFx';
import { DECOR_DENSITY } from './systems/IslandDecor';
import {
  applyUpgrades,
  buyUpgrade,
  clearIslandSave,
  IslandSaveData,
  loadIslandSave,
  saveIslandSave,
  UpgradeId,
} from './systems/IslandSave';
import { IslandsHud } from './systems/IslandsHud';
import { EnemyKind, GameStateSnapshot, ScreenState } from './types';

const INV_SQRT2 = Math.SQRT1_2;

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
  private pendingSpawns: EnemyKind[] = [];
  private spawnTimer = 0;

  private screenState: ScreenState = 'title';
  private score = 0;
  private records: SaveRecord = { bestScore: 0, bestWave: 0, bestCombo: 0 };
  private wave = 1;
  private combo = 0;
  private maxCombo = 0;
  private comboTimer = 0;
  private comboDecayMult = 1;
  private shieldChargeCounter = 0;
  private splashBurstEnabled = false;

  private hitstopTimer = 0;
  private shakeTimer = 0;
  private shakeIntensity = 0;
  private paused = false;
  private simTime = 0;
  private waveTransitionDelay = 0;
  private debugHoldWave = false;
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
  private islandPit: THREE.Mesh | null = null;
  private islandWin = { a: -1, b: -1, home: -1 };
  private curIsland = 0;
  private carriedXp = 0;
  private spawnedIslands = new Set<number>();
  private clearedIslands = new Set<number>();
  private onShrine = false;
  private recallHeld = 0;
  private recallBlocked = false;
  private islandDeaths = 0;
  private recalls = 0;
  private debugIslandSpawns = true;
  private islandsHud!: IslandsHud;
  // ---- v0.2.6 island life ----
  private decor: IslandDecor | null = null;
  private decorQuality: DecorQuality = loadDecorQuality();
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
  private pendingBanners: { at: number; title: string; label: string; ms: number }[] = [];
  /** v0.2.8: what the last boss kill awarded (debug / tests). */
  private lastBossKill: { awakened: boolean; xp: number; bankedAdded: number; carriedAdded: number; island: number } | null = null;
  private chestsOpened = 0;
  private testRoom: TestRoom | null = null;
  // ---- v0.2.7 vibrance: combo -> world colour ----
  private vib = new Vibrance();
  private bloom = new PaintBloom();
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

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.5, 160);

    this.arena = new HarborArena(this.scene, this.models);
    this.player = new Player3D(this.scene, this.models);
    this.scene.add(this.bloom.mesh, this.motes.points);
    document.getElementById('btn-testroom')?.addEventListener('click', () => {
      if (this.screenState === 'title') this.loadTestRoom();
    });
    document.getElementById('btn-leave-room')?.addEventListener('click', () => this.leaveMode());
    document.getElementById('btn-islands')?.addEventListener('click', () => {
      if (this.screenState === 'title') this.loadIslands();
    });
    document.getElementById('btn-decor')?.addEventListener('click', () => this.cycleDecorQuality());
    this.padMenu.onMove = (dir) => {
      if (this.mode === 'islands') soundManager.play('menu_move', 0.6, dir * 60 + (Math.random() - 0.5) * 40);
    };
    this.padMenu.onConfirm = () => {
      if (this.mode === 'islands') soundManager.play('menu_confirm', 0.7);
    };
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
      onStart: () => this.startGame(),
      onRestart: () => this.restartRun(),
      onToggleMute: () => {
        soundManager.unlock();
        soundManager.toggleMute();
      },
      onTogglePause: () => {
        if (this.screenState === 'playing') {
          this.paused = !this.paused;
          soundManager.play('ui_click', 0.7);
        }
      },
      onPickBoon: (id) => this.selectBoon(id),
    });

    this.handleResize();
    this.bindInputs();
    this.registerWindowGameHandle();
    setTouchControls(false);

    void loadRecords().then((rec) => {
      this.records = rec;
    });

    this.updateCamera(1);
    this.hud.sync(this.getSnapshot(), this.player.boons.shieldThreshold);
  }

  public startLoop(): void {
    const tick = (now: number) => {
      this.rafId = window.requestAnimationFrame(tick);
      this.timer.update(now);
      this.pad.poll();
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

    this.canvas.addEventListener('pointerdown', (ev) => {
      soundManager.unlock();
      if (this.screenState !== 'playing' || this.paused) return;
      if (ev.button !== 0) return;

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
    this.score = 0;
    this.wave = 1;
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
    const leave = document.getElementById('btn-leave-room');
    if (leave) {
      leave.style.display = '';
      leave.textContent = 'LEAVE TEST ROOM';
    }
    setTouchControls(true);
    this.spawnRoomEnemies();
  }

  public leaveTestRoom(): void {
    this.leaveMode();
  }

  /** Pause-menu "LEAVE": test room / islands back to the title (arena restored underneath). */
  public leaveMode(): void {
    if (this.mode === 'arena') return;
    soundManager.play('ui_click', 0.85);
    if (this.mode === 'testroom') this.unloadTestRoom();
    else this.unloadIslands();
    this.paused = false;
    this.screenState = 'title';
    setTouchControls(false);
  }

  private unloadTestRoom(): void {
    this.clearEntities();
    this.mode = 'arena';
    if (this.testRoom) this.testRoom.group.visible = false;
    this.arena.group.visible = true;
    this.arena.lightFollow = 0.5;
    this.player.world = ARENA_WORLD;
    this.player.reset(0, 0);
    const leave = document.getElementById('btn-leave-room');
    if (leave) leave.style.display = 'none';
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

  /** Pit fall: small damage, respawn at last safe ground (nudged inward), brief i-frames. */
  private handlePitFall(): void {
    const world = this.player.world;
    if (!(world instanceof BlockWorld)) return;
    this.pitFalls += 1;
    this.interruptRecall();
    if (this.mode === 'islands') soundManager.play('pit_fall', 0.8);
    const p = this.player;
    p.cancelDashCharge();
    p.hp = Math.max(1, p.hp - 1);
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
    if (this.mode === 'testroom') this.unloadTestRoom();
    soundManager.unlock();
    soundManager.play('ui_click', 0.85);
    this.islandSave = loadIslandSave();
    if (seed !== undefined && seed !== this.islandSave.seed) {
      this.islandSave.seed = seed;
      saveIslandSave(this.islandSave);
    }
    this.islands = new IslandChain(this.islandSave.seed);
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
    this.score = 0;
    this.wave = 1;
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
    applyUpgrades(this.player, this.islandSave, true);
    this.respawnAtHome();
    const leave = document.getElementById('btn-leave-room');
    if (leave) {
      leave.style.display = '';
      leave.textContent = 'LEAVE TO TITLE';
    }
    this.syncDecorButton(true);
    this.islandsHud.setActive(true);
    setTouchControls(true);
    this.hud.showBanner('ISLANDS', `HOME • TIER ${this.islandSave.homeTier}`);
  }

  private unloadIslands(): void {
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
    const leave = document.getElementById('btn-leave-room');
    if (leave) leave.style.display = 'none';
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
        o.castShadow = o instanceof THREE.Mesh && !o.name.endsWith('_outline');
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
    this.islandGroup.add(this.islandMesh.group, this.shrine, this.islandPit, this.decor.group);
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
    dais.castShadow = true;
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
      const tint = PALETTES[isl.decor.palette].tint;
      for (const blk of isl.blocks) tinted.push({ ...blk, tint });
    }
    if (this.islandKit) this.islandKit.setWindow(wins, this.islandSave.seed, (isl) => PALETTES[isl.decor.palette].tint);
    else this.islandMesh.setBlocks(tinted, (blk) => blk.top - ISLAND_DEPTH);
    this.decor?.setWindow(wins, this.donePickups());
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
    const xp = Math.max(1, Math.round(p.def.baseXp * difficultyFor(Math.max(1, p.island)).xpScale));
    this.carriedXp += xp;
    this.decor.markDone(p);
    const d = p.def;
    if (d.kind === 'chest') {
      this.chestsOpened += 1;
      if (!this.islandSave.chests.includes(d.id)) this.islandSave.chests.push(d.id);
      saveIslandSave(this.islandSave);
      soundManager.playCue('chest_open', 1, d.where === 'branch' ? 200 : 0);
      this.hud.spawnFloatingText(d.x, d.y + 1.6, d.z, `+${xp} XP`, '#FFD27A');
      this.hud.showBanner('SECRET CACHE', `+${xp} XP`, 1500);
      Rumble.dashReset();
    } else if (d.kind === 'crate') {
      this.runPickups.add(d.id);
      soundManager.playCue('crate_break', 1, (Math.random() - 0.5) * 300);
      this.hud.spawnFloatingText(d.x, d.y + 1.2, d.z, `+${xp}`, '#F4A261');
      this.triggerShake(0.05, 0.1);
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
      } else if (d.kind === 'crate') {
        if (dxz < 3.5 && (p.canHitEnemyWithSlash(d.x, d.y, d.z, 0.45) || p.canHitEnemyWithDash(d.x, d.y, d.z, 0.45))) this.grantPickup(pk);
      } else if (Math.hypot(dxz, d.y - (p.y + 0.9)) < 1.2) {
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
    const diff = difficultyFor(i);
    const m = isl.combat;
    const confine = { minX: m.minX, maxX: m.maxX, minZ: m.minZ, maxZ: m.maxZ };
    const add = (kind: EnemyKind, x: number, z: number): Enemy3D => {
      this.debugSpawn(kind, x, z);
      const e = this.enemies[this.enemies.length - 1];
      e.baseY = isl.top;
      e.confine = confine;
      e.islandIndex = i;
      e.damage = diff.damage;
      e.maxHp = Math.round(e.maxHp * diff.hpScale);
      e.hp = e.maxHp;
      e.xpValue = Math.round(BASE_XP[kind] * diff.xpScale);
      // Draw budget: island enemies rely on their blob shadow disc instead of the shadow-map pass.
      e.model.traverse((o) => {
        o.castShadow = false;
      });
      return e;
    };
    if (i % BOSS_EVERY === 0) {
      const boss = add('dock_capstan', isl.center.x + 3, isl.center.z);
      if (this.models.has('harbor_colossus')) {
        // Tim's colossus (authored at 4.8 m) with dock_capstan behaviour: radius / AoE still x2, model NOT scaled.
        boss.setModel(this.models.instantiate('harbor_colossus', true));
        boss.model.traverse((o) => {
          o.castShadow = false;
        });
        boss.makeBoss(2.0, 6, false);
      } else boss.makeBoss(2.0, 6);
      boss.damage = diff.damage + 1;
      boss.xpValue = Math.round(BOSS_XP * diff.xpScale);
      soundManager.play('boss_arrive', 0.9);
      soundManager.duck(2.8);
      const escorts = Math.floor((i - BOSS_EVERY) / BOSS_EVERY);
      for (let k = 0; k < Math.min(4, escorts); k++) add('ash_porter', isl.spawnSpots[k].x, isl.spawnSpots[k].z);
    } else {
      let capstans = 0;
      for (let k = 0; k < diff.count; k++) {
        let kind = diff.kinds[(k * 7 + i * 3) % diff.kinds.length];
        if (kind === 'dock_capstan' && capstans >= (diff.level >= 15 ? 2 : 1)) kind = 'ash_porter';
        if (kind === 'dock_capstan') capstans++;
        const sp = isl.spawnSpots[k % isl.spawnSpots.length];
        add(kind, sp.x, sp.z);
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
    for (const idx of [...this.spawnedIslands]) {
      if (!this.enemies.some((e) => e.islandIndex === idx)) {
        this.spawnedIslands.delete(idx);
        this.clearedIslands.add(idx);
      }
    }
    const cur = chain.get(c);
    if (
      this.debugIslandSpawns &&
      c > home &&
      !this.spawnedIslands.has(c) &&
      !this.clearedIslands.has(c) &&
      p.x >= cur.main.minX - 0.2 &&
      p.grounded
    ) {
      this.spawnIsland(c);
      if (c % BOSS_EVERY === 0) this.hud.showBanner(`ISLAND ${c}`, 'A COLOSSUS STIRS', 2200);
    }

    // Shrine: stepping on banks carried XP and opens the upgrade menu; LB / E re-opens while standing on it.
    const lbPressed = this.pad.consume('lb');
    const ePressed = interactPressed;
    const onShrine =
      c === home && p.grounded && Math.abs(p.y - homeIsl.top) < 0.05 && Math.hypot(p.x - homeIsl.center.x, p.z - homeIsl.center.z) < 1.8;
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
    else if (c === home) prompt = 'STEP ON THE SHRINE TO BANK XP';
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
    this.islandsHud.setBoss(boss ? { name: `HARBOR COLOSSUS — ISLAND ${boss.islandIndex}`, hp: boss.hp, maxHp: boss.maxHp } : null);
    const where = c === home ? `HOME • TIER ${this.islandSave.homeTier}` : `ISLAND ${c} • LV ${difficultyFor(c).level}`;
    this.islandsHud.sync(where, this.carriedXp, this.islandSave.banked);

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
      soundManager.play('shrine_bank', 0.75, n >= 200 ? 400 : n >= 60 ? 200 : 0);
    }
    this.player.hp = this.player.maxHp; // the shrine also restores you
    this.player.cancelDashCharge();
    this.islandsHud.openMenu(this.islandSave);
  }

  private buyIslandUpgrade(id: UpgradeId): void {
    if (buyUpgrade(this.islandSave, id)) {
      saveIslandSave(this.islandSave);
      applyUpgrades(this.player, this.islandSave, false);
      soundManager.play('upgrade_buy', 0.8, [0, 200, 400, 700][['charge', 'cooldown', 'distance', 'maxHp'].indexOf(id)] ?? 0);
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
  private islandDeath(): void {
    const lost = this.carriedXp;
    this.cancelRecallAudio(false);
    this.carriedXp = 0;
    this.islandDeaths += 1;
    this.player.hp = this.player.maxHp;
    this.respawnAtHome();
    this.player.invulnTimer = 1.5;
    this.hud.showBanner('YOU FELL', lost > 0 ? `${lost} CARRIED XP LOST` : 'BACK AT HOME', 2200);
  }

  /** Bigger paint bloom for a MASTERPIECE: a huge centre splash plus a ring of coloured blooms around the boss. */
  private masterpieceBurst(x: number, z: number, y: number): void {
    this.bloom.spawn(x, this.groundFor(x, z, y), z, 6.5, this.vib.splashColor(0.5), 1);
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + 0.4;
      const bx = x + Math.cos(a) * 3.1;
      const bz = z + Math.sin(a) * 3.1;
      this.bloom.spawn(bx, this.groundFor(bx, bz, y), bz, 2.6 + (k % 3) * 0.4, this.vib.splashColor(k / 7), 1);
    }
  }

  private onBossDefeated(i: number, masterpiece = false): void {
    const sv = this.islandSave;
    sv.bossesDefeated += 1;
    sv.homeIndex = Math.max(sv.homeIndex, i);
    sv.homeTier = sv.bossesDefeated;
    if (masterpiece) {
      sv.masterpieceCount += 1;
      if (!sv.paintedHomes.includes(i)) sv.paintedHomes.push(i);
    }
    saveIslandSave(sv);
    soundManager.play('boss_defeat', 0.9);
    soundManager.duck(3.0 + 1.2 + 3.0 + (masterpiece ? 2.2 : 0));
    // Audio note for Andy: the MASTERPIECE cue stacks EXISTING sounds (shrine_bank + upgrade_buy pitched up, plus a paint_splash)
    // until a dedicated sting exists; `new_home` is pushed back so it lands under the NEW HOME banner.
    if (masterpiece) {
      this.pendingCues.push({ at: this.simTime + 0.15, key: 'paint_splash', vol: 0.85, detune: -250 });
      this.pendingCues.push({ at: this.simTime + 0.3, key: 'shrine_bank', vol: 0.85, detune: 400 });
      this.pendingCues.push({ at: this.simTime + 0.7, key: 'upgrade_buy', vol: 0.75, detune: 900 });
      this.pendingCues.push({ at: this.simTime + 1.1, key: 'shrine_bank', vol: 0.7, detune: 900 });
    }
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
        this.pendingSpawns.push(s.kind);
      }
    }
    this.pendingSpawns.sort((a, b) => (a === 'dock_capstan' ? 1 : b === 'dock_capstan' ? -1 : Math.random() - 0.5));
    this.spawnTimer = 0.25;
    this.waveTransitionDelay = 0;
    this.hud.showWaveBanner(waveNum, cfg.label);

    this.spawnNextFromQueue();
    this.spawnNextFromQueue();
  }

  private debugSpawn(kind: EnemyKind, x: number, z: number): void {
    this.pendingSpawns.unshift(kind);
    this.spawnNextFromQueue(x, z);
  }

  private spawnNextFromQueue(forceX?: number, forceZ?: number): void {
    const kind = this.pendingSpawns.shift();
    if (!kind) return;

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
    const waveScale = 1 + (this.wave - 1) * 0.14;
    const enemy = new Enemy3D(this.scene, this.models, kind, sx, sz, waveScale);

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

      const outcome = this.player.takeHit(dirX, dirZ);
      if (outcome !== 'invuln') this.interruptRecall();
      if (outcome === 'shield_blocked') {
        Rumble.shieldBreak();
        this.triggerShake(0.18, 0.35);
        this.hud.spawnFloatingText(this.player.x, this.player.y + 2.5, this.player.z, 'SHIELD BLOCKED!', '#F4A261');
        this.arena.splashPaint(this.player.x, this.player.z, 1.35, PALETTE.GOLD);
      } else if (outcome === 'damaged') {
        Rumble.hurt();
        this.combo = 0;
        this.comboTimer = 0;
        this.shieldChargeCounter = 0;
        this.triggerShake(0.24, 0.52);
        this.hitstopTimer = 0.06;
        if (enemy.damage > 1) this.player.hp = Math.max(0, this.player.hp - (enemy.damage - 1));
        if (this.player.hp <= 0) {
          if (this.mode === 'islands') this.islandDeath();
          else this.triggerGameOver();
        }
      }
      return true;
    };

    this.enemies.push(enemy);
  }

  private triggerGameOver(): void {
    this.screenState = 'gameover';
    setTouchControls(false);
    this.records = {
      bestScore: Math.max(this.records.bestScore, this.score),
      bestWave: Math.max(this.records.bestWave, this.wave),
      bestCombo: Math.max(this.records.bestCombo, this.maxCombo),
    };
    void saveRecords(this.records);
  }

  private openBoonChoice(): void {
    this.screenState = 'boon';
    setTouchControls(false);
    const pool = BOON_POOL.filter((b) => !b.maxStacks || this.player.getBoonStacks(b.id) < b.maxStacks).sort(() => Math.random() - 0.5).slice(0, 3);
    this.hud.showBoons(pool);
  }

  private selectBoon(id: string): void {
    if (this.screenState !== 'boon') return;
    soundManager.play('shield_up', 0.85, 180);
    if (id === 'resonant_hue') {
      this.comboDecayMult *= 1.45;
      this.splashBurstEnabled = true;
    } else {
      this.player.applyBoon(id);
    }
    this.hud.hideBoons();
    this.screenState = 'playing';
    setTouchControls(true);
    this.beginWave(this.wave + 1);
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
      this.player.updateIdleOnly(dt, this.simTime);
      this.arena.update(dt, this.simTime, this.vib.level, 0, 0);
      if (this.consumeJustPressed('Enter') || this.consumeJustPressed('Space')) {
        this.loadIslands(); // ISLANDS is the default title option
      }
      this.keysJustPressed.clear();
      this.updateCamera(dt);
      this.hud.sync(this.getSnapshot(), this.player.boons.shieldThreshold);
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
      this.hud.sync(this.getSnapshot(), this.player.boons.shieldThreshold);
      return;
    }

    if (this.screenState === 'gameover') {
      this.arena.update(dt, this.simTime, 0, this.player.x, this.player.z);
      if (this.consumeJustPressed('Enter') || this.consumeJustPressed('KeyR')) {
        this.restartRun();
      }
      this.keysJustPressed.clear();
      this.updateCamera(dt);
      this.hud.sync(this.getSnapshot(), this.player.boons.shieldThreshold);
      return;
    }

    if (this.mode === 'islands' && this.islandsHud.menuOpen) {
      // Shrine menu open: the world waits (PadMenu drives the buttons; Escape closes).
      if (this.consumeJustPressed('Escape')) this.closeShrineMenu();
      this.player.cancelDashCharge();
      this.dashPrevHeld = this.isDashHeld();
      this.keysJustPressed.clear();
      this.updateCamera(dt);
      this.hud.sync(this.getSnapshot(), this.player.boons.shieldThreshold);
      return;
    }
    if (this.consumeJustPressed('KeyP') || this.consumeJustPressed('Escape') || this.pad.consume('start')) {
      this.paused = !this.paused;
    }
    if (this.paused) {
      if (this.recallHeld > 0) {
        this.cancelRecallAudio(false); // pause = silent interrupt
        this.recallHeld = 0;
      }
      this.player.cancelDashCharge();
      this.dashPrevHeld = this.isDashHeld();
      this.keysJustPressed.clear();
      this.hud.sync(this.getSnapshot(), this.player.boons.shieldThreshold);
      return;
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      this.keysJustPressed.clear();
      this.updateCamera(dt);
      this.hud.sync(this.getSnapshot(), this.player.boons.shieldThreshold);
      return;
    }

    const interactPressed = this.consumeJustPressed('KeyE'); // islands shrine (read before readInputs clears just-pressed keys)
    const { moveX, moveZ, jumpPressed, dashHeld, dashAim, strikePressed, strikeFromPad } = this.readInputs();
    this.keysJustPressed.clear();

    if (jumpPressed) this.player.queueJump();
    this.updateDashInput(dt, dashHeld, dashAim);
    if (strikePressed) {
      if (strikeFromPad) this.padStrike();
      else this.player.tryStrike();
    }

    this.player.update(dt, this.simTime, moveX, moveZ);
    if (this.mode === 'testroom' && this.player.y < TEST_ROOM_PIT_Y) this.handlePitFall();
    if (this.mode === 'islands') {
      if (this.player.y < ISLANDS_PIT_Y) this.handlePitFall();
      this.updateIslands(dt, interactPressed);
    }

    if (this.combo > 0) {
      this.comboTimer -= dt;
      if (this.comboHold) this.comboTimer = PLAYER_CONFIG.comboDecayTime;
      if (this.comboTimer <= 0) {
        this.combo = 0;
        this.shieldChargeCounter = 0;
      }
    }

    const targetVibrancy = this.vib.level;
    this.arena.update(dt, this.simTime, targetVibrancy, this.player.x, this.player.z);

    if (this.mode === 'arena' && this.pendingSpawns.length > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && this.enemies.length < 6) {
        this.spawnNextFromQueue();
        this.spawnTimer = Math.max(0.95, 2.0 - this.wave * 0.12);
      }
    }

    // Update enemies and check player slash / dash collisions
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      e.update(dt, this.simTime, this.player.x, this.player.y, this.player.z, this.arena.getVibrancy());

      const knockX = e.x - this.player.x;
      const knockZ = e.z - this.player.z;

      if (this.player.canHitEnemyWithSlash(e.x, e.y + e.baseY, e.z, e.radius) && this.player.markEnemyHit(e.id)) {
        const dmg = Math.round(
          PLAYER_CONFIG.baseDamage * this.player.boons.damageMult * (1 + Math.min(0.6, this.combo * 0.025))
        );
        this.onHitEnemy(e, dmg, knockX, knockZ);
      } else if (this.player.canHitEnemyWithDash(e.x, e.y + e.baseY, e.z, e.radius) && this.player.markEnemyHit(e.id)) {
        const dmg = Math.round(PLAYER_CONFIG.baseDamage * this.player.dashHitDamageFactor() * this.player.boons.damageMult);
        this.onHitEnemy(e, dmg, knockX, knockZ);
        if (!e.alive) this.onDashKill(e);
      }

      if (!e.alive) {
        this.onKillEnemy(e);
        e.destroy();
        this.enemies.splice(i, 1);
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
    this.hud.sync(this.getSnapshot(), this.player.boons.shieldThreshold);
  }

  private onHitEnemy(enemy: Enemy3D, damage: number, knockX: number, knockZ: number): void {
    const res = enemy.takeDamage(damage, knockX, knockZ);

    this.combo += 1;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.comboTimer = PLAYER_CONFIG.comboDecayTime * this.comboDecayMult;
    this.score += 45 + this.combo * 10;

    if (!this.player.shieldActive) {
      this.shieldChargeCounter += 1;
      if (this.shieldChargeCounter >= this.player.boons.shieldThreshold) {
        this.shieldChargeCounter = 0;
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
    soundManager.play('hit', 0.88, (Math.random() - 0.5) * 140);
    soundManager.play('paint_splash', 0.72, (Math.random() - 0.5) * 180);

    this.hitstopTimer = res.killed ? 0.068 : 0.042;
    this.triggerShake(res.killed ? 0.16 : 0.09, res.killed ? 0.28 : 0.16);
    this.hud.spawnFloatingText(enemy.x, enemy.y + enemy.baseY + enemy.getHpBarHeight(), enemy.z, `${damage}`, '#FF2A3A');
  }

  private onKillEnemy(enemy: Enemy3D): void {
    if (this.mode === 'islands' && enemy.xpValue > 0) {
      // v0.2.8 MASTERPIECE: the killing blow landed while the vibrance tier read AWAKENED (combo 35+).
      const masterpiece = enemy.isBoss && this.vib.tier >= 4;
      const topY = enemy.y + enemy.baseY + enemy.getHpBarHeight() + 0.6;
      if (masterpiece) {
        const award = enemy.xpValue * 2;
        this.islandSave.banked += award; // straight into BANKED: safe from death
        this.hud.spawnFloatingText(enemy.x, topY, enemy.z, `+${award} XP BANKED`, '#FFD76A');
        this.lastBossKill = { awakened: true, xp: enemy.xpValue, bankedAdded: award, carriedAdded: 0, island: enemy.islandIndex };
      } else {
        this.carriedXp += enemy.xpValue;
        this.hud.spawnFloatingText(enemy.x, topY, enemy.z, `+${enemy.xpValue} XP`, '#F4A261');
        if (enemy.isBoss) this.lastBossKill = { awakened: false, xp: enemy.xpValue, bankedAdded: 0, carriedAdded: enemy.xpValue, island: enemy.islandIndex };
      }
      if (enemy.isBoss) {
        if (masterpiece) this.masterpieceBurst(enemy.x, enemy.z, enemy.baseY);
        this.onBossDefeated(enemy.islandIndex, masterpiece);
      }
    }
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

  private readInputs(): {
    moveX: number;
    moveZ: number;
    jumpPressed: boolean;
    dashHeld: boolean;
    dashAim: { x: number; z: number } | null;
    strikePressed: boolean;
    strikeFromPad: boolean;
  } {
    let screenX = 0;
    let screenY = 0;
    if (this.keysDown.has('ArrowLeft') || this.keysDown.has('KeyA')) screenX -= 1;
    if (this.keysDown.has('ArrowRight') || this.keysDown.has('KeyD')) screenX += 1;
    if (this.keysDown.has('ArrowUp') || this.keysDown.has('KeyW')) screenY -= 1;
    if (this.keysDown.has('ArrowDown') || this.keysDown.has('KeyS')) screenY += 1;

    let jumpPressed = this.consumeJustPressed('Space');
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
      this.pad.consume('b');
      this.pad.consume('rb');
      this.pad.consume('lt');
      if (this.pad.isDown('x') || this.pad.isDown('y') || this.pad.isDown('rt')) {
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
      return;
    }
    if (this.screenState !== 'title') return;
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
    if (this.screenState === 'title') {
      this.player.facingAngle = Math.PI * 0.25;
      const orbitAngle = Math.PI * 0.25 + Math.sin(this.simTime * 0.24) * 0.14;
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
    this.renderer.render(this.scene, this.camera);
    const ri = this.renderer.info.render; // autoReset is on (default): values are the frame just rendered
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
  private updateVibrance(dt: number): void {
    const playing = this.screenState === 'playing' || this.screenState === 'boon';
    const inIslands = this.mode === 'islands' && !!this.islands;
    const home = inIslands && this.curIsland === this.islandSave.homeIndex;
    // v0.2.8: an island a MASTERPIECE painted stays pinned at full vibrance (home or not); a normal home sits at HOME_LEVEL.
    const painted = inIslands && this.islandSave.paintedHomes.includes(this.curIsland);
    this.vib.update(dt, this.combo, playing, home || painted, painted ? 1 : HOME_LEVEL);
    for (let k = this.pendingBanners.length - 1; k >= 0; k--) {
      if (this.simTime >= this.pendingBanners[k].at) {
        const b = this.pendingBanners.splice(k, 1)[0];
        this.hud.showBanner(b.title, b.label, b.ms);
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
      shieldCharge: this.shieldChargeCounter / this.player.boons.shieldThreshold,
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
        dash: () => self.player.getDashDebug(),
        grantBoon: (id: string) => self.player.applyBoon(id),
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
          if (self.mode === 'testroom') self.unloadTestRoom();
          else if (self.mode === 'islands') self.unloadIslands();
          self.clearEntities();
          self.hud.hideBoons();
          self.paused = false;
          self.screenState = 'title';
          setTouchControls(false);
        },
        resetIslands: () => {
          clearIslandSave();
          self.islandSave = loadIslandSave();
          if (self.mode === 'islands') self.loadIslands();
        },
        giveXp: (n: number) => {
          self.carriedXp += Math.max(0, Math.floor(n));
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
        killBoss: () => {
          const b = self.enemies.find((e) => e.isBoss && e.alive);
          if (b) self.onHitEnemy(b, b.hp + 1, 1, 0);
          return !!b;
        },
        /** v0.2.8: finish the live boss. awakened=true holds combo 40 (AWAKENED) first; false drops the combo to 0 first. */
        forceBossKill: (opts?: { awakened?: boolean }) => {
          const b = self.enemies.find((e) => e.isBoss && e.alive);
          if (!b) return { found: false, awakened: false, tier: self.vib.tier, combo: self.combo };
          if (opts && typeof opts.awakened === 'boolean') {
            const c = opts.awakened ? 40 : 0;
            self.combo = c;
            self.maxCombo = Math.max(self.maxCombo, c);
            self.comboTimer = c > 0 ? PLAYER_CONFIG.comboDecayTime : 0;
            self.comboHold = c > 0;
            self.vib.update(0, c, true, false);
          }
          const tier = self.vib.tier;
          self.onHitEnemy(b, b.hp + 1, 1, 0);
          return { found: true, awakened: tier >= 4, tier, combo: self.combo };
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
          self.comboTimer = c > 0 ? PLAYER_CONFIG.comboDecayTime : 0;
          self.comboHold = hold && c > 0;
          if (c === 0) self.shieldChargeCounter = 0;
        },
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
      },
    };
  }
}
