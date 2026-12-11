import * as THREE from 'three';
import { soundManager } from '../audio';
import { ARENA_HALF_D, ARENA_HALF_W, DASH_CONFIG, DASH_MAX_DISTANCE, PALETTE, PLAYER_CONFIG, ROLL_CONFIG, ROLL_SPEED } from '../constants';
import { buildJackModel } from './JackModel';
import type { DashDebug } from '../types';
import { ARENA_WORLD, DASH_STEP_UP, PlayerWorld, probeDash, WALK_STEP_UP } from '../systems/World';
import { ModelLibrary } from '../systems/ModelLibrary';
/** v0.3.11: strike animation / hitbox speed tops out at x3 (0.087 s swing) so hit frames never get skipped at 53 fps. */
export const STRIKE_ANIM_CAP = 3;

export interface PlayerBoons {
  damageMult: number;
  slashRangeMult: number;
  dashCooldownMult: number;
  dashDamages: boolean;
  chargeRateMult: number;
  chargedDistMult: number;
  shieldThreshold: number;
  speedMult: number;
  jumpMult: number;
}

interface DashGhost {
  mesh: THREE.Group;
  life: number;
}

export class Player3D {
  public group = new THREE.Group();
  public model: THREE.Group;
  private scene: THREE.Scene;
  private models: ModelLibrary;

  // Articulated joint pivots from huekeeper.glb
  private pivotTorso?: THREE.Object3D;
  private pivotHead?: THREE.Object3D;
  private pivotCape?: THREE.Object3D;
  /** +1 for huekeeper_v2 (Tim: flipped cape pivot), -1 for the v1 fallback model. */
  public capeSign: number;
  public heroFile: string;
  /** v0.3.9: which hero this body is (the gunslinger rolls instead of dashing and never strikes). */
  public hero: 'swordsman' | 'gunslinger' = 'swordsman';
  private swordModel: THREE.Group;
  private jackModel: THREE.Group | null = null;
  /** v0.3.9 twin-stick: while set, the body faces this angle instead of the move direction. */
  public aimFacing: number | null = null;
  /** v0.3.9: seconds left of the pistols-up pose after a shot; which pistol fired last. */
  public gunPose = 0;
  public gunSide = 0;
  public isRolling = false;
  /** v0.3.9: roll cooldown before upgrades (5 s with SHROUD ROLL). */
  public rollCooldownBase: number = ROLL_CONFIG.cooldown;
  public rolls = 0;
  private pivotGunL?: THREE.Object3D;
  private pivotArmL?: THREE.Object3D;
  private pivotArmR?: THREE.Object3D;
  private pivotBlade?: THREE.Object3D;
  private pivotLegL?: THREE.Object3D;
  private pivotLegR?: THREE.Object3D;

  // Ground shadow & VFX
  private shadowDisc: THREE.Mesh;
  /** Arena blob-disc opacity: 0.36 on low (it is the only shadow), lighter on high where the shadow map draws the real one. */
  private blobStrength = 0.36;
  private lastGround = 0;
  private shieldGroup = new THREE.Group();
  private shieldShell: THREE.Mesh;
  private shieldRingA: THREE.Mesh;
  private shieldRingB: THREE.Mesh;
  private shieldShards: THREE.Mesh[] = [];
  private snareGroup = new THREE.Group();
  private slashGroup = new THREE.Group();
  private slashOuterMesh: THREE.Mesh;
  private slashCoreMesh: THREE.Mesh;
  private ghosts: DashGhost[] = [];

  // Physics & combat state
  public x = 0;
  public y = 0;
  public z = 0;
  public vx = 0;
  public vy = 0;
  public vz = 0;
  public facingAngle = 0; // 0 => +Z

  public hp = PLAYER_CONFIG.maxHp;
  public maxHp = PLAYER_CONFIG.maxHp;
  /** v0.3.6: extra max HP from items (UNDERPAINTING), added on top of base + shrine levels by applyUpgrades. */
  public bonusMaxHp = 0;
  /** v0.3.6 TOPCOAT GLAZE overshield: absorbs damage before HP. */
  public overshield = 0;
  public overshieldMax = 0;
  /** v0.3.6 UPDRAFT QUILL: mid-air jumps allowed (set by the game) / left / used in total (run stat). */
  public extraJumps = 0;
  public airJumpsLeft = 0;
  public airJumps = 0;
  /** v0.3.6 SWEEPING STROKE: strikes within this many seconds of a dash ending sweep 360 deg (0 = off). */
  public sweepWindow = 0;
  public sweepActive = false;
  private sinceDashEnd = 99;
  /** v0.3.6: dash lifecycle hooks (attack upgrades). frac = charge fraction; alt = the homing alt-ability dash. */
  public onDashStart: ((frac: number) => void) | null = null;
  public onDashEnd: ((frac: number, alt: boolean) => void) | null = null;
  private dashFrac = 0;
  private altDash = false;

  /** Collision world (flat arena by default; block world in the platforming test room). */
  public world: PlayerWorld = ARENA_WORLD;
  /** Last grounded, non-dashing position (pit respawn point in the test room). */
  public lastSafe = { x: 0, y: 0, z: 0 };
  public grounded = true;
  public isDashing = false;
  public isAttacking = false;
  public invulnTimer = 0;
  public snaredTimer = 0;

  // Charged dash state
  public isDashCharging = false;
  private dashHeld = 0; // seconds the dash button has been held
  private dashAimX = 0;
  private dashAimZ = 0;
  private hasDashAim = false;
  private dashSpeedCur: number = DASH_CONFIG.baseSpeed;
  private dashRemaining = 0;
  private dashStartX = 0;
  private dashStartZ = 0;
  private dashChargedHit = false;
  private lastDashPlanned = 0;
  private lastDashTraveled = 0;
  private lastCooldownApplied = 0;
  public killResets = 0;
  /** v0.3.6: seconds since HP last dropped (TOPCOAT GLAZE regen). */
  public lastHurtAt = 99;
  private aimGroup = new THREE.Group();
  private aimShaft!: THREE.Mesh;
  private aimHead!: THREE.Mesh;
  private aimRing!: THREE.Mesh;
  private aimMat!: THREE.MeshBasicMaterial;
  private aimRingMat!: THREE.MeshBasicMaterial;
  private aimDrop!: THREE.Mesh;
  public lastProbe: { dist: number; endY: number; landY: number | null; blocked: boolean } | null = null;

  private dashTimer = 0;
  private dashCooldownTimer = 0;
  private dashDirX = 0;
  private dashDirZ = 1;
  private attackTimer = 0;
  private attackCooldownTimer = 0;
  /** v0.3.0: attack speed multiplier (upgrades x items x buffs), set by the game each frame. Scales slash duration + cooldown. */
  public attackSpeed = 1;
  /** v0.3.11: strike damage bonus for attack speed past the animation cap (cadence stays readable; DPS keeps scaling). */
  public strikeOverflow(): number {
    return Math.max(1, this.attackSpeed / STRIKE_ANIM_CAP);
  }
  private attackStep = 0;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private hitFlashTimer = 0;
  private afterimageTimer = 0;
  private hitEnemiesThisSwing = new Set<number>();

  public shieldActive = false;
  public shieldProgress = 0;

  public boons: PlayerBoons = {
    damageMult: 1,
    slashRangeMult: 1,
    dashCooldownMult: 1,
    dashDamages: false,
    chargeRateMult: 1,
    chargedDistMult: 1,
    shieldThreshold: PLAYER_CONFIG.shieldComboThreshold,
    speedMult: 1,
    jumpMult: 1,
  };

  constructor(scene: THREE.Scene, models: ModelLibrary) {
    this.scene = scene;
    this.models = models;

    this.model = models.instantiate('huekeeper', true);
    this.swordModel = this.model;
    this.heroFile = models.files.huekeeper ?? 'missing';
    this.capeSign = this.heroFile.includes('huekeeper_v2') ? 1 : -1;
    this.group.add(this.model);
    this.bindPivots();

    // Grounded ink shadow disc
    this.shadowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.68, 20),
      new THREE.MeshBasicMaterial({ color: PALETTE.INK, transparent: true, opacity: 0.36, depthWrite: false })
    );
    this.shadowDisc.rotation.x = -Math.PI / 2;
    this.shadowDisc.position.y = 0.03;
    this.scene.add(this.shadowDisc);

    // Color Shield 3D aura
    this.shieldShell = new THREE.Mesh(
      new THREE.SphereGeometry(1.18, 20, 14),
      new THREE.MeshBasicMaterial({
        color: PALETTE.VERMILION,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    this.shieldShell.position.y = 1.05;

    this.shieldRingA = new THREE.Mesh(
      new THREE.TorusGeometry(1.25, 0.045, 8, 32),
      new THREE.MeshBasicMaterial({ color: PALETTE.VERMILION, transparent: true, opacity: 0.9, toneMapped: false })
    );
    this.shieldRingA.position.y = 1.02;
    this.shieldRingA.rotation.x = Math.PI / 2;

    this.shieldRingB = new THREE.Mesh(
      new THREE.TorusGeometry(1.34, 0.032, 8, 32),
      new THREE.MeshBasicMaterial({ color: PALETTE.GOLD, transparent: true, opacity: 0.85, toneMapped: false })
    );
    this.shieldRingB.position.y = 1.06;

    const shardGeo = new THREE.OctahedronGeometry(0.14, 0);
    for (let i = 0; i < 3; i++) {
      const shard = new THREE.Mesh(
        shardGeo,
        new THREE.MeshBasicMaterial({ color: i === 0 ? PALETTE.GOLD : PALETTE.VERMILION, toneMapped: false })
      );
      this.shieldShards.push(shard);
      this.shieldGroup.add(shard);
    }

    this.shieldGroup.add(this.shieldShell, this.shieldRingA, this.shieldRingB);
    this.shieldGroup.visible = false;
    this.group.add(this.shieldGroup);

    // Snare rope bindings
    const ropeMat = new THREE.MeshBasicMaterial({ color: PALETTE.AMBER_TELEGRAPH, toneMapped: false });
    for (let i = 0; i < 2; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.045, 6, 20), ropeMat);
      ring.rotation.x = Math.PI / 2 + (i === 0 ? 0.15 : -0.18);
      ring.position.y = 0.35 + i * 0.28;
      this.snareGroup.add(ring);
    }
    this.snareGroup.visible = false;
    this.group.add(this.snareGroup);

    // 3D Slash Arc VFX (centered along +Z in local space)
    const outerGeo = new THREE.RingGeometry(1.25, 2.95, 24, 1, Math.PI * 0.06, Math.PI * 0.88);
    this.slashOuterMesh = new THREE.Mesh(
      outerGeo,
      new THREE.MeshBasicMaterial({
        color: PALETTE.VERMILION,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      })
    );
    this.slashOuterMesh.rotation.x = Math.PI / 2;

    const coreGeo = new THREE.RingGeometry(2.15, 2.75, 24, 1, Math.PI * 0.12, Math.PI * 0.76);
    this.slashCoreMesh = new THREE.Mesh(
      coreGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      })
    );
    this.slashCoreMesh.rotation.x = Math.PI / 2;
    this.slashCoreMesh.position.y = 0.02;

    this.slashGroup.add(this.slashOuterMesh, this.slashCoreMesh);
    this.slashGroup.position.y = 1.08;
    this.slashGroup.visible = false;
    this.group.add(this.slashGroup);

    this.buildAimIndicator();
    this.scene.add(this.group);
  }

  private bindPivots(): void {
    this.pivotTorso = this.model.getObjectByName('Pivot_Torso');
    this.pivotHead = this.model.getObjectByName('Pivot_Head');
    this.pivotCape = this.model.getObjectByName('Pivot_Cape');
    this.pivotArmL = this.model.getObjectByName('Pivot_ArmL');
    this.pivotArmR = this.model.getObjectByName('Pivot_ArmR');
    this.pivotBlade = this.model.getObjectByName('Pivot_Blade');
    this.pivotLegL = this.model.getObjectByName('Pivot_LegL');
    this.pivotLegR = this.model.getObjectByName('Pivot_LegR');
    this.pivotGunL = this.model.getObjectByName('Pivot_GunL');
  }

  /** v0.3.9: swap the body between the swordsman (huekeeper glb) and SPLATTER JACK (placeholder primitives). */
  public setHero(h: 'swordsman' | 'gunslinger'): void {
    if (h === this.hero) return;
    this.group.remove(this.model);
    if (h === 'gunslinger') {
      if (!this.jackModel) this.jackModel = buildJackModel();
      this.model = this.jackModel;
      this.heroFile = 'placeholder:splatter_jack';
      this.capeSign = 1;
    } else {
      this.model = this.swordModel;
      this.heroFile = this.models.files.huekeeper ?? 'missing';
      this.capeSign = this.heroFile.includes('huekeeper_v2') ? 1 : -1;
    }
    this.hero = h;
    this.group.add(this.model);
    this.bindPivots();
    this.isAttacking = false;
    this.slashGroup.visible = false;
  }

  /**
   * v0.3.9 SPLATTER JACK's ROLL: a fixed ROLL_CONFIG.distance roll toward (dirX, dirZ), i-frames for the whole roll, then
   * the roll cooldown (rollCooldownBase x QUICK EBB / TIDAL multipliers, same floor as the dash). Works in mid-air as a
   * fixed air-dash (vertical speed held at 0 like the swordsman's dash). Not chargeable.
   */
  public tryRoll(dirX: number, dirZ: number): boolean {
    if (this.isDashing || this.dashCooldownTimer > 0) return false;
    const len = Math.hypot(dirX, dirZ);
    if (len > 0.05) {
      this.dashDirX = dirX / len;
      this.dashDirZ = dirZ / len;
    } else {
      this.dashDirX = Math.sin(this.facingAngle);
      this.dashDirZ = Math.cos(this.facingAngle);
    }
    this.cancelDashCharge();
    this.dashSpeedCur = ROLL_SPEED;
    this.dashRemaining = ROLL_CONFIG.distance;
    this.lastDashPlanned = ROLL_CONFIG.distance;
    this.dashStartX = this.x;
    this.dashStartZ = this.z;
    this.dashChargedHit = false;
    this.dashFrac = 0;
    this.altDash = false;
    this.isDashing = true;
    this.isRolling = true;
    this.isAttacking = false;
    this.dashTimer = ROLL_CONFIG.duration;
    this.lastCooldownApplied = this.rollCooldownBase * Math.max(DASH_CONFIG.minCooldownMult, this.boons.dashCooldownMult);
    this.dashCooldownTimer = this.lastCooldownApplied;
    this.invulnTimer = Math.max(this.invulnTimer, ROLL_CONFIG.duration + ROLL_CONFIG.iframePad);
    if (this.snaredTimer > 0) this.snaredTimer = 0;
    this.vx = this.dashDirX * ROLL_SPEED;
    this.vz = this.dashDirZ * ROLL_SPEED;
    this.vy = Math.max(this.vy, 0) * 0.2;
    this.rolls++;
    soundManager.play('dash', 0.75, -250 + (Math.random() - 0.5) * 120);
    this.onDashStart?.(0);
    return true;
  }

  /** Place the player standing at (x, y, z) with no momentum and no dash in flight (pit respawn / debug teleport). */
  public respawnAt(x: number, y: number, z: number): void {
    this.x = x;
    this.y = y;
    this.z = z;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.cancelDashCharge();
    this.isDashing = false;
    this.isRolling = false;
    this.dashRemaining = 0;
    this.altDash = false;
    this.grounded = true;
    this.airJumpsLeft = this.extraJumps;
    this.lastSafe = { x, y, z };
    this.knockTimer = 0;
  }

  public reset(x = 0, z = 0): void {
    this.knockTimer = 0;
    this.x = x;
    this.y = 0;
    this.z = z;
    this.vx = 0;
    this.vz = 0;
    this.vy = 0;
    this.facingAngle = 0;
    this.hp = PLAYER_CONFIG.maxHp;
    this.maxHp = PLAYER_CONFIG.maxHp;
    this.bonusMaxHp = 0;
    this.overshield = 0;
    this.airJumpsLeft = 0;
    this.altDash = false;
    this.isDashing = false;
    this.isRolling = false;
    this.gunPose = 0;
    this.aimFacing = null;
    this.isAttacking = false;
    this.invulnTimer = 0;
    this.snaredTimer = 0;
    this.dashTimer = 0;
    this.dashCooldownTimer = 0;
    this.attackTimer = 0;
    this.attackCooldownTimer = 0;
    this.hitFlashTimer = 0;
    this.shieldActive = false;
    this.shieldProgress = 0;
    this.boons = {
      damageMult: 1,
      slashRangeMult: 1,
      dashCooldownMult: 1,
      dashDamages: false,
      chargeRateMult: 1,
      chargedDistMult: 1,
      shieldThreshold: PLAYER_CONFIG.shieldComboThreshold,
      speedMult: 1,
      jumpMult: 1,
    };
    this.cancelDashCharge();
    this.isDashing = false;
    this.dashRemaining = 0;
    this.grounded = true;
    this.lastSafe = { x, y: 0, z };
    this.clearGhosts();
    this.shieldGroup.visible = false;
    this.snareGroup.visible = false;
    this.slashGroup.visible = false;
    this.syncTransform();
  }

  public queueJump(): void {
    this.jumpBufferTimer = 0.14;
  }

  // ---- Charged dash -------------------------------------------------------------------------------------------
  private effectiveChargeTime(): number {
    return Math.max(DASH_CONFIG.minChargeTime, DASH_CONFIG.chargeTime / this.boons.chargeRateMult);
  }

  /** 0 until the tap threshold is passed, then rises linearly to 1 at full charge. */
  public get chargeFrac(): number {
    if (!this.isDashCharging) return 0;
    const full = this.effectiveChargeTime();
    const span = Math.max(0.05, full - DASH_CONFIG.tapThreshold);
    return Math.min(1, Math.max(0, (this.dashHeld - DASH_CONFIG.tapThreshold) / span));
  }

  /** True once the hold has passed the tap threshold (indicator + move slow are active). */
  public get isChargeActive(): boolean {
    return this.isDashCharging && this.dashHeld > DASH_CONFIG.tapThreshold;
  }

  /** Planned distance for a given charge fraction, clamped to the absolute cap. */
  public dashDistanceFor(frac: number): number {
    const maxD = Math.min(DASH_MAX_DISTANCE, DASH_CONFIG.chargedDistance * this.boons.chargedDistMult);
    const d = DASH_CONFIG.baseDistance + (Math.max(DASH_CONFIG.baseDistance, maxD) - DASH_CONFIG.baseDistance) * frac;
    return Math.min(DASH_MAX_DISTANCE, d);
  }

  public beginDashCharge(): boolean {
    if (this.hero === 'gunslinger') return false;
    if (this.isDashing || this.dashCooldownTimer > 0 || this.isDashCharging) return false;
    this.isDashCharging = true;
    this.dashHeld = 0;
    this.hasDashAim = false;
    return true;
  }

  /** aim: unit world direction (stick/move input) or null to keep facing. */
  public updateDashCharge(dt: number, aimX: number | null, aimZ: number | null): void {
    if (!this.isDashCharging) return;
    this.dashHeld += dt;
    if (aimX !== null && aimZ !== null && Math.hypot(aimX, aimZ) > 0.05) {
      const l = Math.hypot(aimX, aimZ);
      this.dashAimX = aimX / l;
      this.dashAimZ = aimZ / l;
      this.hasDashAim = true;
    }
  }

  public cancelDashCharge(): void {
    this.isDashCharging = false;
    this.dashHeld = 0;
    this.hasDashAim = false;
    this.aimGroup.visible = false;
  }

  /** Release: tap (<= threshold) = base dash, otherwise charged by hold time. Returns true if a dash fired. */
  public releaseDashCharge(aimX: number | null, aimZ: number | null): boolean {
    if (!this.isDashCharging) return false;
    this.updateDashCharge(0, aimX, aimZ);
    const frac = this.chargeFrac;
    const dx = this.hasDashAim ? this.dashAimX : undefined;
    const dz = this.hasDashAim ? this.dashAimZ : undefined;
    this.cancelDashCharge();
    return this.tryDash(dx, dz, frac);
  }

  public resetDashCooldown(): void {
    this.dashCooldownTimer = 0;
  }

  /** v0.3.6 alt ability: a dash of an exact length toward (dx, dz) that ignores and does not touch the normal dash cooldown. */
  public forceDash(dirX: number, dirZ: number, dist: number, speed = 30): void {
    const len = Math.max(1e-4, Math.hypot(dirX, dirZ));
    this.cancelDashCharge();
    this.dashDirX = dirX / len;
    this.dashDirZ = dirZ / len;
    this.facingAngle = Math.atan2(this.dashDirX, this.dashDirZ);
    this.dashSpeedCur = speed;
    this.dashRemaining = Math.max(0.05, Math.min(DASH_MAX_DISTANCE, dist));
    this.lastDashPlanned = this.dashRemaining;
    this.dashStartX = this.x;
    this.dashStartZ = this.z;
    this.dashChargedHit = false;
    this.dashFrac = 0;
    this.altDash = true;
    this.isDashing = true;
    this.isAttacking = false;
    this.slashGroup.visible = false;
    this.dashTimer = this.dashRemaining / speed;
    this.invulnTimer = Math.max(this.invulnTimer, this.dashTimer + 0.12);
    this.hitEnemiesThisSwing.clear();
    this.vx = this.dashDirX * speed;
    this.vz = this.dashDirZ * speed;
    this.vy = Math.max(this.vy, 0) * 0.2;
    soundManager.play('dash', 0.9, 300);
  }

  public get dashCooldownLeft(): number {
    return this.dashCooldownTimer;
  }

  public dashHitDamageFactor(): number {
    return this.boons.dashDamages ? 0.65 : DASH_CONFIG.chargedHitDamageMult;
  }

  public tryDash(dirX?: number, dirZ?: number, frac = 0): boolean {
    if (this.isDashing || this.dashCooldownTimer > 0) return false;

    if (dirX !== undefined && dirZ !== undefined && (Math.abs(dirX) > 0.05 || Math.abs(dirZ) > 0.05)) {
      const len = Math.hypot(dirX, dirZ);
      this.dashDirX = dirX / len;
      this.dashDirZ = dirZ / len;
      this.facingAngle = Math.atan2(this.dashDirX, this.dashDirZ);
    } else {
      this.dashDirX = Math.sin(this.facingAngle);
      this.dashDirZ = Math.cos(this.facingAngle);
    }

    const dist = this.dashDistanceFor(frac);
    this.dashSpeedCur = DASH_CONFIG.baseSpeed + (DASH_CONFIG.chargedSpeed - DASH_CONFIG.baseSpeed) * frac;
    this.dashRemaining = dist;
    this.lastDashPlanned = dist;
    this.dashStartX = this.x;
    this.dashStartZ = this.z;
    this.dashChargedHit = frac >= DASH_CONFIG.chargedHitThreshold;
    this.dashFrac = frac;
    this.altDash = false;

    this.isDashing = true;
    this.isAttacking = false;
    this.slashGroup.visible = false;
    const duration = dist / this.dashSpeedCur;
    this.dashTimer = duration;
    this.lastCooldownApplied =
      PLAYER_CONFIG.dashCooldown * Math.max(DASH_CONFIG.minCooldownMult, this.boons.dashCooldownMult);
    this.dashCooldownTimer = this.lastCooldownApplied;
    // Invulnerability: classic 0.21+0.09 s, growing only a little for long charged dashes.
    this.invulnTimer = Math.max(this.invulnTimer, PLAYER_CONFIG.dashDuration + 0.09 + Math.max(0, duration - PLAYER_CONFIG.dashDuration) * 0.35);

    if (this.snaredTimer > 0) {
      this.snaredTimer = 0;
    }
    this.hitEnemiesThisSwing.clear();
    this.vx = this.dashDirX * this.dashSpeedCur;
    this.vz = this.dashDirZ * this.dashSpeedCur;
    this.vy = Math.max(this.vy, 0) * 0.2;

    soundManager.play('dash', 0.85 + 0.15 * frac, (Math.random() - 0.5) * 120 - frac * 200);
    this.onDashStart?.(frac);
    return true;
  }

  /** v0.2.7 debug: the hero's materials (they must never be vibrance-graded; blade / eyes / sash stay vermilion). */
  public vibranceProbe(): { name: string; color: string; emissive: string; emissiveIntensity: number; graded: boolean }[] {
    const out: { name: string; color: string; emissive: string; emissiveIntensity: number; graded: boolean }[] = [];
    const seen = new Set<THREE.Material>();
    this.model.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.name.endsWith('_outline')) return;
      const m = o.material as THREE.MeshToonMaterial;
      if (!m || seen.has(m)) return;
      seen.add(m);
      out.push({
        name: m.name,
        color: '#' + m.color.getHexString(),
        emissive: m.emissive ? '#' + m.emissive.getHexString() : '#000000',
        emissiveIntensity: m.emissiveIntensity ?? 0,
        graded: !!m.userData.vibClass,
      });
    });
    return out;
  }

  public getDashDebug(): DashDebug {
    return {
      charging: this.isDashCharging,
      charge: Number(this.chargeFrac.toFixed(3)),
      heldSeconds: Number(this.dashHeld.toFixed(3)),
      cooldown: Number(this.dashCooldownTimer.toFixed(3)),
      lastCooldownApplied: Number(this.lastCooldownApplied.toFixed(3)),
      dashing: this.isDashing,
      lastPlanned: Number(this.lastDashPlanned.toFixed(3)),
      lastTraveled: Number(this.lastDashTraveled.toFixed(3)),
      maxDistance: DASH_MAX_DISTANCE,
      killResets: this.killResets,
      chargeTimeFull: Number(this.effectiveChargeTime().toFixed(3)),
      stacks: {},
    };
  }

  private buildAimIndicator(): void {
    this.aimMat = new THREE.MeshBasicMaterial({
      color: PALETTE.VERMILION,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const shaftGeo = new THREE.PlaneGeometry(0.3, 1);
    shaftGeo.translate(0, 0.5, 0);
    shaftGeo.rotateX(Math.PI / 2); // lie flat on the ground, extending along +Z
    this.aimShaft = new THREE.Mesh(shaftGeo, this.aimMat);
    const head = new THREE.BufferGeometry();
    head.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0, 0, 0.9], 3)
    );
    head.setIndex([0, 1, 2]);
    this.aimHead = new THREE.Mesh(head, this.aimMat);
    const ringGeo = new THREE.RingGeometry(0.5, 0.68, 24);
    ringGeo.rotateX(-Math.PI / 2);
    this.aimRingMat = new THREE.MeshBasicMaterial({
      color: PALETTE.CYAN,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      depthTest: false, // landing marker stays readable even when the landing surface is behind a ledge
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.aimRing = new THREE.Mesh(ringGeo, this.aimRingMat);
    this.aimRing.renderOrder = 4;
    const dropGeo = new THREE.PlaneGeometry(0.1, 1);
    dropGeo.translate(0, 0.5, 0);
    this.aimDrop = new THREE.Mesh(dropGeo, this.aimRingMat);
    this.aimDrop.visible = false;
    this.aimGroup.add(this.aimShaft, this.aimHead, this.aimRing, this.aimDrop);
    this.aimGroup.position.y = 0.07;
    this.aimGroup.visible = false;
    this.aimGroup.renderOrder = 3;
    this.scene.add(this.aimGroup);
  }

  /** Distance along (dx,dz) from the player to the arena wall, so the indicator never draws outside the quay. */
  private distToArenaEdge(dx: number, dz: number): number {
    const mx = ARENA_HALF_W - PLAYER_CONFIG.radius - 0.35;
    const mz = ARENA_HALF_D - PLAYER_CONFIG.radius - 0.35;
    const tx = dx > 0.001 ? (mx - this.x) / dx : dx < -0.001 ? (-mx - this.x) / dx : Infinity;
    const tz = dz > 0.001 ? (mz - this.z) / dz : dz < -0.001 ? (-mz - this.z) / dz : Infinity;
    return Math.max(0, Math.min(tx, tz));
  }

  private updateAimIndicator(timeSec: number): void {
    if (!this.isChargeActive) {
      this.aimGroup.visible = false;
      return;
    }
    const frac = this.chargeFrac;
    const ax = this.hasDashAim ? this.dashAimX : Math.sin(this.facingAngle);
    const az = this.hasDashAim ? this.dashAimZ : Math.cos(this.facingAngle);
    // Probe the dash through the world: stops at walls/pillars, climbs one step, shows where we land (or a pit).
    const probe = probeDash(this.world, this.x, this.y, this.z, ax, az, this.dashDistanceFor(frac), PLAYER_CONFIG.radius);
    this.lastProbe = probe;
    const len = Math.max(0.6, Math.min(probe.dist, this.distToArenaEdge(ax, az)));
    const headLen = 0.9;
    const shaftLen = Math.max(0.05, len - headLen);
    this.aimGroup.visible = true;
    this.aimGroup.position.set(this.x, this.y + 0.07, this.z);
    // Landing marker: ring sits on the surface the hero will land on; a drop line shows the fall.
    const endRel = probe.endY - this.y;
    const landRel = (probe.landY ?? probe.endY - 6) - this.y;
    this.aimRing.position.y = landRel;
    this.aimHead.position.y = endRel;
    const fall = endRel - landRel;
    this.aimDrop.visible = fall > 0.15;
    this.aimDrop.position.set(0, landRel, len);
    this.aimDrop.scale.set(1, Math.max(0.01, fall), 1);
    this.aimRingMat.color.setHex(probe.landY === null ? PALETTE.INK : PALETTE.CYAN);
    this.aimRingMat.opacity = probe.landY === null ? 0.75 : 0.55 + 0.35 * frac;
    this.aimGroup.rotation.y = Math.atan2(ax, az);
    this.aimShaft.scale.set(1 + frac * 0.8, 1, shaftLen);
    this.aimHead.position.z = shaftLen;
    this.aimHead.scale.set(1 + frac * 0.6, 1, 1);
    this.aimRing.position.z = len;
    this.aimRing.scale.setScalar(0.7 + frac * 0.6);
    this.aimShaft.position.y = 0;
    const full = frac >= 1;
    const pulse = full ? 0.5 + 0.5 * Math.sin(timeSec * 22) : 0;
    this.aimMat.opacity = 0.32 + frac * 0.4 + pulse * 0.25;
    this.aimMat.color.setHex(full ? (pulse > 0.5 ? PALETTE.GOLD : PALETTE.VERMILION) : PALETTE.VERMILION);
  }

  public tryStrike(aimWorldX?: number, aimWorldZ?: number): boolean {
    if (this.hero === 'gunslinger') return false;
    if (this.isAttacking || this.attackCooldownTimer > 0) return false;
    if (aimWorldX !== undefined && aimWorldZ !== undefined) {
      const dx = aimWorldX - this.x;
      const dz = aimWorldZ - this.z;
      if (Math.hypot(dx, dz) > 0.08) {
        this.facingAngle = Math.atan2(dx, dz);
      }
    }

    this.isAttacking = true;
    this.isDashing = false;
    this.sweepActive = this.sweepWindow > 0 && this.sinceDashEnd <= this.sweepWindow;
    this.attackTimer = PLAYER_CONFIG.attackDuration;
    this.attackCooldownTimer = PLAYER_CONFIG.attackCooldown;
    this.attackStep = (this.attackStep + 1) % 2;
    this.hitEnemiesThisSwing.clear();

    const fx = Math.sin(this.facingAngle);
    const fz = Math.cos(this.facingAngle);
    this.vx = fx * 4.5;
    this.vz = fz * 4.5;

    soundManager.play('slash', 0.9, this.attackStep === 0 ? 0 : 140);
    return true;
  }

  public isSlashActive(): boolean {
    return this.isAttacking && this.attackTimer >= PLAYER_CONFIG.attackDuration * 0.14;
  }

  public canHitEnemyWithSlash(ex: number, ey: number, ez: number, enemyRadius: number): boolean {
    if (!this.isSlashActive()) return false;
    if (Math.abs(ey - this.y) > 2.6) return false;
    const dx = ex - this.x;
    const dz = ez - this.z;
    const dist = Math.hypot(dx, dz);
    const maxReach = PLAYER_CONFIG.slashReach * this.boons.slashRangeMult + enemyRadius;
    if (dist > maxReach) return false;
    if (dist < 1.25 || this.sweepActive) return true; // Point-blank cleave (or a SWEEPING STROKE: all around)
    const fx = Math.sin(this.facingAngle);
    const fz = Math.cos(this.facingAngle);
    const dot = (dx * fx + dz * fz) / dist;
    return dot >= -0.2;
  }

  public canHitEnemyWithDash(ex: number, ey: number, ez: number, enemyRadius: number): boolean {
    if (this.hero === 'gunslinger') return false;
    if (!this.isDashing || !(this.boons.dashDamages || this.dashChargedHit)) return false;
    if (Math.abs(ey - this.y) > 2.0) return false;
    return Math.hypot(ex - this.x, ez - this.z) <= 1.2 + enemyRadius;
  }

  public markEnemyHit(enemyId: number): boolean {
    if (this.hitEnemiesThisSwing.has(enemyId)) return false;
    this.hitEnemiesThisSwing.add(enemyId);
    return true;
  }

  public grantShield(): boolean {
    if (this.shieldActive) return false;
    this.shieldActive = true;
    this.shieldProgress = 1;
    soundManager.play('shield_up', 0.95);
    return true;
  }

  public applySnare(duration = 1.15): boolean {
    if (this.invulnTimer > 0 || this.isDashing) return false;
    this.snaredTimer = Math.max(this.snaredTimer, duration);
    soundManager.play('snare', 0.85);
    return true;
  }

  /** Seconds left of edge-guarded knockback, and the floor height the hit happened on. */
  private knockTimer = 0;
  private knockGroundY = 0;
  /** Debug/telemetry: how many frames the edge guard cancelled knockback motion. */
  public knockEdgeStops = 0;

  /** amount: numeric HP (v0.3.6; one old heart = 10). TOPCOAT GLAZE overshield absorbs first. */
  /** v0.4.3 ICE: ground grip (1 = stone; ~0.12 on ice = long coasting slides). Air control is unchanged. */
  public groundFriction = 1;

  /** v0.4.3 floor hazard tick (ACID): no knockback, respects i-frames, the colour shield and overshield; short i-frames so ticks keep coming. */
  public hazardHit(amount: number): 'shield_blocked' | 'damaged' | 'invuln' {
    if (this.invulnTimer > 0) return 'invuln';
    if (this.shieldActive) {
      this.shieldActive = false;
      this.shieldProgress = 0;
      this.invulnTimer = 0.65;
      soundManager.play('shield_break', 0.7);
      return 'shield_blocked';
    }
    const soak = Math.min(this.overshield, amount);
    this.overshield -= soak;
    this.hp = Math.max(0, this.hp - (amount - soak));
    this.lastHurtAt = 0;
    this.hitFlashTimer = 0.12;
    this.invulnTimer = 0.25;
    return 'damaged';
  }

  public takeHit(knockX: number, knockZ: number, amount = 10): 'shield_blocked' | 'damaged' | 'invuln' {
    if (this.invulnTimer > 0) return 'invuln';
    this.startKnockGuard();

    const kLen = Math.max(0.001, Math.hypot(knockX, knockZ));
    const kx = knockX / kLen;
    const kz = knockZ / kLen;

    if (this.shieldActive) {
      this.shieldActive = false;
      this.shieldProgress = 0;
      this.invulnTimer = 0.65;
      this.vx = kx * 6.5;
      this.vz = kz * 6.5;
      this.vy = 4.2;
      soundManager.play('shield_break', 1.0);
      return 'shield_blocked';
    }

    const soak = Math.min(this.overshield, amount);
    this.overshield -= soak;
    this.hp = Math.max(0, this.hp - (amount - soak));
    this.lastHurtAt = 0;
    this.cancelDashCharge();
    this.invulnTimer = 0.95;
    this.isAttacking = false;
    this.isDashing = false;
    this.hitFlashTimer = 0.14;
    this.vx = kx * 8.5;
    this.vz = kz * 8.5;
    this.vy = 5.6;

    soundManager.play('hurt', 0.95);
    return 'damaged';
  }

  /** Knockback must never carry the player off a ledge: remember the floor and guard motion for a moment. */
  private startKnockGuard(): void {
    const g = this.world.groundAt(this.x, this.z, this.y, 0.05);
    this.knockTimer = 0.6;
    this.knockGroundY = g ?? this.y;
  }

  public updateIdleOnly(dt: number, timeSec: number): void {
    this.animateRig(dt, timeSec, 0);
    this.updateGhosts(dt);
    this.syncTransform();
  }

  /** ISLANDS uses Andy's jump_island; other modes keep the original jump. */
  public jumpSfx: 'jump' | 'jump_island' = 'jump';
  /** Called on the frame the player lands after being airborne: drop = fall height, dashDrop = a dash ended over lower ground. */
  public onLand: ((drop: number, dashDrop: boolean) => void) | null = null;
  private airPeakY = 0;
  private airFromDash = false;

  /** Debug: apply a knockback impulse exactly like an enemy hit (ignores i-frames and HP). */
  public debugKnock(kx: number, kz: number): void {
    const l = Math.max(0.001, Math.hypot(kx, kz));
    this.startKnockGuard();
    this.vx = (kx / l) * 8.5;
    this.vz = (kz / l) * 8.5;
    this.vy = 5.6;
  }

  public update(dt: number, timeSec: number, moveX: number, moveZ: number): void {
    const wasGrounded = this.grounded;
    // Grounded & coyote check
    const g0 = this.world.groundAt(this.x, this.z, this.y, WALK_STEP_UP);
    if (g0 !== null && this.y <= g0 + 1e-3) {
      this.y = g0;
      if (this.vy < 0) this.vy = 0;
      this.coyoteTimer = 0.1;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    this.lastHurtAt += dt;
    this.sinceDashEnd += dt;
    this.snaredTimer = Math.max(0, this.snaredTimer - dt);
    this.dashCooldownTimer = Math.max(0, this.dashCooldownTimer - dt);
    this.attackCooldownTimer = Math.max(0, this.attackCooldownTimer - dt * Math.min(this.attackSpeed, STRIKE_ANIM_CAP));
    this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    this.gunPose = Math.max(0, this.gunPose - dt);

    // Jump execution
    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0 && !this.isDashing) {
      const snarePenalty = this.snaredTimer > 0 ? 0.55 : 1.0;
      this.vy = PLAYER_CONFIG.jumpVelocity * this.boons.jumpMult * snarePenalty;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this.airJumpsLeft = this.extraJumps;
      soundManager.play(this.jumpSfx, 0.72, this.jumpSfx === 'jump_island' ? (Math.random() - 0.5) * 120 : 0);
    }

    else if (this.jumpBufferTimer > 0 && this.coyoteTimer <= 0 && !this.grounded && !this.isDashing && this.airJumpsLeft > 0) {
      // v0.3.6 UPDRAFT QUILL mid-air jump.
      const snarePenalty = this.snaredTimer > 0 ? 0.55 : 1.0;
      this.vy = PLAYER_CONFIG.jumpVelocity * this.boons.jumpMult * snarePenalty * 0.9;
      this.airJumpsLeft -= 1;
      this.airJumps += 1;
      this.jumpBufferTimer = 0;
      soundManager.play(this.jumpSfx, 0.6, 350);
    }
    if (this.coyoteTimer > 0 && this.vy <= 0) this.airJumpsLeft = this.extraJumps;

    // Horizontal motion
    let dashEnding = false;
    if (this.isDashing) {
      this.dashTimer -= dt;
      // Step-limited so the dash covers exactly its planned distance (never overshooting DASH_MAX_DISTANCE on a slow frame).
      const step = Math.min(this.dashSpeedCur * dt, this.dashRemaining);
      this.vx = (this.dashDirX * step) / dt;
      this.vz = (this.dashDirZ * step) / dt;
      this.dashRemaining -= step;
      this.vy = 0;

      this.afterimageTimer -= dt;
      if (this.afterimageTimer <= 0) {
        this.afterimageTimer = 0.036;
        this.spawnDashGhost();
      }
      if (this.dashRemaining <= 1e-4) dashEnding = true;
    } else if (this.isAttacking) {
      this.attackTimer -= dt * Math.min(this.attackSpeed, STRIKE_ANIM_CAP);
      const damp = Math.pow(0.03, dt);
      this.vx *= damp;
      this.vz *= damp;
      if (this.attackTimer <= 0) {
        this.isAttacking = false;
      }
    } else {
      const snareFactor = this.snaredTimer > 0 ? 0.25 : 1.0;
      const len = Math.hypot(moveX, moveZ);
      const nx = len > 0.01 ? moveX / len : 0;
      const nz = len > 0.01 ? moveZ / len : 0;
      const chargeSlow = this.isChargeActive ? DASH_CONFIG.chargeMoveSpeedMult : 1;
      const targetSpeed = PLAYER_CONFIG.moveSpeed * this.boons.speedMult * snareFactor * chargeSlow;
      const blend = Math.min(1, dt * 16 * (this.grounded ? this.groundFriction : 1));
      this.vx = THREE.MathUtils.lerp(this.vx, nx * targetSpeed, blend);
      this.vz = THREE.MathUtils.lerp(this.vz, nz * targetSpeed, blend);
      if (this.aimFacing !== null) {
        let da = this.aimFacing - this.facingAngle;
        while (da > Math.PI) da -= Math.PI * 2;
        while (da < -Math.PI) da += Math.PI * 2;
        this.facingAngle += da * Math.min(1, dt * 24);
      } else if (len > 0.05) {
        const targetAng = Math.atan2(nx, nz);
        // Smooth shortest-angle rotation
        let diff = targetAng - this.facingAngle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.facingAngle += diff * Math.min(1, dt * 18);
      }
      if (this.isChargeActive && this.hasDashAim) {
        let d2 = Math.atan2(this.dashAimX, this.dashAimZ) - this.facingAngle;
        while (d2 > Math.PI) d2 -= Math.PI * 2;
        while (d2 < -Math.PI) d2 += Math.PI * 2;
        this.facingAngle += d2 * Math.min(1, dt * 18);
      }
    }

    // Vertical gravity
    if (!this.isDashing) {
      this.vy -= PLAYER_CONFIG.gravity * dt;
    }

    const prevY = this.y;
    const prevX = this.x;
    const prevZ = this.z;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;

    // Lateral collision at the height we were at; a dash may climb one step, walking climbs nothing.
    const stepUp = this.isDashing ? DASH_STEP_UP : WALK_STEP_UP;
    const xz = { x: this.x, z: this.z };
    this.world.resolveLateral(xz, PLAYER_CONFIG.radius, prevY, stepUp);
    this.x = xz.x;
    this.z = xz.z;

    // Edge guard: while knocked back in a block world, refuse horizontal motion that would leave the floor
    // the hit happened on (or drop below it). A dash cancels the guard so you can still dash out deliberately.
    if (this.knockTimer > 0) {
      this.knockTimer = Math.max(0, this.knockTimer - dt);
      if (this.isDashing) this.knockTimer = 0;
      else if (this.world.kind === 'blocks') {
        const mx = this.x - prevX;
        const mz = this.z - prevZ;
        const ml = Math.hypot(mx, mz);
        if (ml > 1e-6) {
          const px = this.x + (mx / ml) * PLAYER_CONFIG.radius;
          const pz = this.z + (mz / ml) * PLAYER_CONFIG.radius;
          const okAt = (x: number, z: number): boolean => {
            const g = this.world.groundAt(x, z, this.knockGroundY, 0.05);
            return g !== null && g >= this.knockGroundY - 0.05;
          };
          if (!okAt(this.x, this.z) || !okAt(px, pz)) {
            this.x = prevX;
            this.z = prevZ;
            this.vx = 0;
            this.vz = 0;
            this.knockEdgeStops++;
          }
        }
      }
    }

    const ground = this.world.groundAt(this.x, this.z, prevY, stepUp);
    if (ground !== null && this.y < ground) {
      this.y = ground; // land (or snap up a single step at the end of a dash-up)
      if (this.vy < 0 || this.isDashing) this.vy = 0;
    }
    this.grounded = ground !== null && this.y <= ground + 1e-3;
    if (!this.grounded) {
      if (wasGrounded) {
        this.airPeakY = this.y;
        this.airFromDash = this.isDashing;
      }
      this.airPeakY = Math.max(this.airPeakY, this.y);
      if (this.isDashing) this.airFromDash = true;
    } else if (!wasGrounded && !this.isDashing) {
      this.onLand?.(this.airPeakY - this.y, this.airFromDash && this.airPeakY - this.y > 0.6);
      this.airFromDash = false;
    }
    if (this.grounded && !this.isDashing && !dashEnding) {
      this.lastSafe.x = this.x;
      this.lastSafe.y = this.y;
      this.lastSafe.z = this.z;
    }

    if (dashEnding) {
      this.isDashing = false;
      this.isRolling = false;
      this.dashChargedHit = false;
      this.vx = this.dashDirX * 5.0;
      this.vz = this.dashDirZ * 5.0;
      this.lastDashTraveled = Math.hypot(this.x - this.dashStartX, this.z - this.dashStartZ);
      this.sinceDashEnd = 0;
      const wasAlt = this.altDash;
      this.altDash = false;
      this.onDashEnd?.(this.dashFrac, wasAlt);
    }

    const speedHoriz = Math.hypot(this.vx, this.vz);
    this.animateRig(dt, timeSec, speedHoriz);
    this.updateShieldAndSnare(timeSec);
    this.updateSlashVisual();
    this.updateAimIndicator(timeSec);
    this.updateHitBlink(timeSec);
    this.updateGhosts(dt);
    this.syncTransform();
  }

  private animateRig(_dt: number, timeSec: number, speed: number): void {
    const moveRatio = Math.min(1, speed / PLAYER_CONFIG.moveSpeed);
    const runPhase = timeSec * 12.5;

    if (this.pivotTorso) {
      const bob = this.y > 0.05 ? 0 : Math.abs(Math.sin(runPhase)) * 0.09 * moveRatio + Math.sin(timeSec * 3.1) * 0.025;
      this.pivotTorso.position.y = 0.92 + bob;
      this.pivotTorso.rotation.x = this.isRolling && this.isDashing ? (1 - Math.max(0, this.dashTimer) / ROLL_CONFIG.duration) * Math.PI * 2 : this.isDashing ? 0.36 : moveRatio * 0.16;
      this.pivotTorso.rotation.y = this.isAttacking
        ? (this.attackStep === 0 ? -0.45 : 0.45) * (1 - this.attackTimer / PLAYER_CONFIG.attackDuration)
        : Math.sin(runPhase) * 0.08 * moveRatio;
    }

    if (this.pivotCape) {
      // v0.3.3: huekeeper_v2's Pivot_Cape hangs with the opposite local X, so the swing sign flips (v1 fallback keeps the old sign).
      this.pivotCape.rotation.x = this.capeSign * (0.15 + moveRatio * 0.45 + (this.isDashing ? 0.55 : 0) - Math.sin(timeSec * 5.2) * 0.06);
    }

    if (this.pivotLegL && this.pivotLegR) {
      if (this.y > 0.1) {
        this.pivotLegL.rotation.x = -0.45;
        this.pivotLegR.rotation.x = 0.35;
      } else {
        const swing = Math.sin(runPhase) * 0.65 * moveRatio;
        this.pivotLegL.rotation.x = swing;
        this.pivotLegR.rotation.x = -swing;
      }
    }

    if (this.pivotArmL) {
      this.pivotArmL.rotation.x = -Math.sin(runPhase) * 0.45 * moveRatio;
    }

    if (this.pivotArmR && this.pivotBlade) {
      if (this.isAttacking) {
        const p = 1 - this.attackTimer / PLAYER_CONFIG.attackDuration;
        const swing = this.attackStep === 0 ? -1.4 + p * 2.8 : 1.4 - p * 2.8;
        this.pivotArmR.rotation.set(-0.9, swing, 0.4);
        this.pivotBlade.rotation.set(0.3, swing * 0.4, 0);
      } else {
        this.pivotArmR.rotation.set(Math.sin(runPhase) * 0.35 * moveRatio, 0, -0.15);
        this.pivotBlade.rotation.set(0, 0, 0);
      }
    }

    if (this.hero === 'gunslinger' && this.gunPose > 0 && !this.isRolling && this.pivotArmR && this.pivotArmL) {
      // Pistols up: both arms level forward; the one that just fired kicks back a little.
      const kick = this.gunPose > 0.1 ? 0.25 : 0;
      this.pivotArmR.rotation.set(-1.5 + (this.gunSide === 0 ? kick : 0), 0, 0);
      this.pivotArmL.rotation.set(-1.5 + (this.gunSide === 1 ? kick : 0), 0, 0);
      if (this.pivotBlade) this.pivotBlade.rotation.set(0, 0, 0);
      if (this.pivotGunL) this.pivotGunL.rotation.set(0, 0, 0);
    }

    if (this.pivotHead) {
      this.pivotHead.rotation.x = this.isDashing ? -0.15 : 0.04 * Math.sin(timeSec * 3.1);
    }
  }

  private updateShieldAndSnare(timeSec: number): void {
    this.shieldGroup.visible = this.shieldActive;
    if (this.shieldActive) {
      const pulse = 1 + Math.sin(timeSec * 6.5) * 0.05;
      this.shieldShell.scale.setScalar(pulse);
      this.shieldRingA.rotation.z = timeSec * 2.1;
      this.shieldRingB.rotation.x = Math.PI / 3 + Math.sin(timeSec * 1.8) * 0.4;
      this.shieldRingB.rotation.y = -timeSec * 2.5;
      for (let i = 0; i < this.shieldShards.length; i++) {
        const a = timeSec * 3.6 + (i * Math.PI * 2) / 3;
        this.shieldShards[i].position.set(
          Math.cos(a) * 1.32,
          1.05 + Math.sin(a * 2.0) * 0.25,
          Math.sin(a) * 1.32
        );
        this.shieldShards[i].rotation.y = a * 2;
      }
    }

    this.snareGroup.visible = this.snaredTimer > 0;
    if (this.snaredTimer > 0) {
      this.snareGroup.rotation.y = timeSec * 4;
    }
  }

  private updateSlashVisual(): void {
    if (!this.isAttacking) {
      this.slashGroup.visible = false;
      return;
    }
    const prog = 1 - this.attackTimer / PLAYER_CONFIG.attackDuration;
    if (prog > 0.9) {
      this.slashGroup.visible = false;
      return;
    }
    this.slashGroup.visible = true;
    const scale = this.boons.slashRangeMult * (0.9 + prog * 0.22);
    this.slashGroup.scale.setScalar(scale);
    this.slashGroup.rotation.z = this.attackStep === 0 ? 0.18 : -0.18;
    const sweepRot = this.attackStep === 0 ? (prog - 0.45) * 1.15 : (0.45 - prog) * 1.15;
    this.slashGroup.rotation.y = sweepRot;

    const alpha = THREE.MathUtils.clamp(1 - prog * 0.85, 0.2, 0.95);
    (this.slashOuterMesh.material as THREE.MeshBasicMaterial).opacity = alpha;
    (this.slashCoreMesh.material as THREE.MeshBasicMaterial).opacity = alpha * 0.88;
  }

  private updateHitBlink(timeSec: number): void {
    const blinkHide = this.invulnTimer > 0 && !this.isDashing && Math.sin(timeSec * 40) < -0.25;
    this.model.visible = !blinkHide;

    this.model.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshToonMaterial) {
        if (this.hitFlashTimer > 0) {
          obj.material.emissive.setHex(PALETTE.VERMILION);
          obj.material.emissiveIntensity = 0.8;
        } else if (!obj.material.name.includes('Blade') && !obj.material.name.includes('Eye')) {
          obj.material.emissive.setHex(0x000000);
          obj.material.emissiveIntensity = 0;
        }
      }
    });
  }

  private spawnDashGhost(): void {
    const ghost = this.models.instantiate('huekeeper', true);
    ghost.position.set(this.x, this.y, this.z);
    ghost.rotation.y = this.facingAngle;
    ghost.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (obj.name.endsWith('_outline')) {
          obj.visible = false;
        } else {
          obj.castShadow = false;
          obj.receiveShadow = false;
          obj.material = new THREE.MeshBasicMaterial({
            color: PALETTE.VERMILION,
            transparent: true,
            opacity: 0.48,
            depthWrite: false,
          });
        }
      }
    });
    this.scene.add(ghost);
    this.ghosts.push({ mesh: ghost, life: 0.22 });
  }

  private updateGhosts(dt: number): void {
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const g = this.ghosts[i];
      g.life -= dt;
      const alpha = Math.max(0, (g.life / 0.22) * 0.48);
      g.mesh.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshBasicMaterial) {
          obj.material.opacity = alpha;
        }
      });
      if (g.life <= 0) {
        this.scene.remove(g.mesh);
        this.ghosts.splice(i, 1);
      }
    }
  }

  private clearGhosts(): void {
    for (const g of this.ghosts) {
      this.scene.remove(g.mesh);
    }
    this.ghosts = [];
  }

  public setBlobStrength(o: number): void {
    this.blobStrength = o;
  }

  /** Surface height under the hero (last known), for fitting the shadow frustum. */
  public groundY(): number {
    return this.lastGround;
  }

  private syncTransform(): void {
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.y = this.facingAngle;
    // Blob shadow projected onto whatever surface is below (hidden over a pit).
    const below = this.world.groundAt(this.x, this.z, this.y, WALK_STEP_UP);
    this.lastGround = below ?? this.lastGround;
    this.shadowDisc.visible = below !== null;
    const h = below === null ? 0 : Math.max(0, this.y - below);
    this.shadowDisc.position.set(this.x, (below ?? 0) + 0.03, this.z);
    const mat = this.shadowDisc.material as THREE.MeshBasicMaterial;
    if (this.world.kind === 'blocks') {
      // Platforming needs a strong read of where you will land: dark, only gently shrinking with height.
      mat.opacity = Math.max(0.5, 0.78 - h * 0.06);
      this.shadowDisc.scale.setScalar(Math.max(0.62, 1.05 - h * 0.09));
    } else {
      mat.opacity = this.blobStrength;
      this.shadowDisc.scale.setScalar(Math.max(0.45, 1 - h * 0.14));
    }
  }
}
