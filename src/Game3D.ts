import * as THREE from 'three';
import { soundManager } from './audio';
import { ARENA_HALF_D, ARENA_HALF_W, BOON_POOL, getWaveSpawns, PALETTE, PLAYER_CONFIG } from './constants';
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
import { ARENA_WORLD } from './systems/World';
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
  private mode: 'arena' | 'testroom' = 'arena';
  private testRoom: TestRoom | null = null;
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
    document.getElementById('btn-testroom')?.addEventListener('click', () => {
      if (this.screenState === 'title') this.loadTestRoom();
    });
    document.getElementById('btn-leave-room')?.addEventListener('click', () => this.leaveTestRoom());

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
    this.comboDecayMult = 1;
    this.shieldChargeCounter = 0;
    this.splashBurstEnabled = false;
    this.pitFalls = 0;
    this.roomRespawnTimer = 0;
    this.paused = false;
    this.screenState = 'playing';
    this.camTarget.set(this.player.x, 0.8, this.player.z);
    const leave = document.getElementById('btn-leave-room');
    if (leave) leave.style.display = '';
    setTouchControls(true);
    this.spawnRoomEnemies();
  }

  public leaveTestRoom(): void {
    if (this.mode !== 'testroom') return;
    soundManager.play('ui_click', 0.85);
    this.unloadTestRoom();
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
    const room = this.testRoom;
    if (!room) return;
    this.pitFalls += 1;
    const p = this.player;
    p.cancelDashCharge();
    p.hp = Math.max(1, p.hp - 1);
    let { x, y, z } = p.lastSafe;
    let blk = room.world.blockAt(x, z, y + 0.01);
    if (!blk) {
      // lastSafe is not on solid ground (e.g. a debug teleport over a pit): fall back to the room spawn.
      x = TEST_ROOM_SPAWN.x;
      z = TEST_ROOM_SPAWN.z;
      y = 0;
      blk = room.world.blockAt(x, z, 0.01);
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

  public restartRun(): void {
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
        if (this.player.hp <= 0) {
          this.triggerGameOver();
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

    if (this.screenState === 'title') {
      this.player.updateIdleOnly(dt, this.simTime);
      this.arena.update(dt, this.simTime, 0, 0, 0);
      if (this.consumeJustPressed('Enter') || this.consumeJustPressed('Space')) {
        this.startGame();
      }
      this.keysJustPressed.clear();
      this.updateCamera(dt);
      this.hud.sync(this.getSnapshot(), this.player.boons.shieldThreshold);
      return;
    }

    if (this.screenState === 'boon') {
      this.player.updateIdleOnly(dt, this.simTime);
      this.arena.update(dt, this.simTime, this.getTargetVibrancy(), this.player.x, this.player.z);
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

    if (this.consumeJustPressed('KeyP') || this.consumeJustPressed('Escape') || this.pad.consume('start')) {
      this.paused = !this.paused;
    }
    if (this.paused) {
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

    if (this.combo > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.combo = 0;
        this.shieldChargeCounter = 0;
      }
    }

    const targetVibrancy = this.getTargetVibrancy();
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

    if (this.mode === 'testroom') {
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
    const bonus = enemy.kind === 'dock_capstan' ? 350 : 120;
    this.score += bonus + this.combo * 15;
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

    if (this.mode === 'testroom') {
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

  private getTargetVibrancy(): number {
    return THREE.MathUtils.clamp(this.combo / PLAYER_CONFIG.maxVibrancyCombo, 0, 1);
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
      vibrancy: Number(this.arena.getVibrancy().toFixed(3)),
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
        enemies: () => self.enemies.map((e) => ({ id: e.id, kind: e.kind, x: e.x, z: e.z, hp: e.hp, alive: e.alive })),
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
          if (self.mode === 'testroom') {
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
