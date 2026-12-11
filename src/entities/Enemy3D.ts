import * as THREE from 'three';
import { setCaster } from '../systems/Graphics';
import { soundManager } from '../audio';
import { ARENA_PILLARS, PALETTE } from '../constants';
import { resolveArenaObstacles } from '../systems/ArenaPhysics';
import { ModelLibrary } from '../systems/ModelLibrary';
import { EnemyKind, EnemyPhase } from '../types';

export interface EnemyHitResult {
  killed: boolean;
  damage: number;
}

export interface RopeProjectile3D {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  mesh: THREE.Group;
}

let nextEnemyId = 1;

/** Shockwave tuning: full reach (x sizeScale), band speed (m/s), band inner edge as a fraction of the radius. */
export const SHOCK_REACH = 3.65;
export const SHOCK_SPEED = 9;
export const SHOCK_BAND_INNER = 0.78;
/** Feet more than this above the shockwave's ground plane when the band passes = clean hop (miss). */
export const SHOCK_CLEAR_HEIGHT = 0.45;

export class Enemy3D {
  public readonly id: number;
  public readonly kind: EnemyKind;
  public radius: number;
  private scene: THREE.Scene;

  public group = new THREE.Group();
  public model: THREE.Group;
  private shadowDisc: THREE.Mesh;
  private telegraphGroup = new THREE.Group();

  // Articulated joint pivots
  private pivotTorso?: THREE.Object3D;
  private pivotArmL?: THREE.Object3D;
  private pivotArmR?: THREE.Object3D;
  private pivotLegL?: THREE.Object3D;
  private pivotLegR?: THREE.Object3D;
  private pivotWingL?: THREE.Object3D;
  private pivotWingR?: THREE.Object3D;

  // Telegraph visuals
  private lungeStrip?: THREE.Mesh;
  private lungeArrow?: THREE.Mesh;
  private targetRing?: THREE.Mesh;
  private sightLine?: THREE.Line;
  private shockRing?: THREE.Mesh;

  public x: number;
  public y: number;
  public z: number;
  public vx = 0;
  public vy = 0;
  public vz = 0;
  public facingAngle = 0;

  public hp: number;
  public maxHp: number;
  public phase: EnemyPhase = 'approach';
  public alive = true;
  /** Height of the surface this enemy stands on (test-room platforms); 0 in the arena. */
  public baseY = 0;
  /** If set, the enemy is kept inside this rectangle (so it never walks off a platform). */
  public confine: { minX: number; maxX: number; minZ: number; maxZ: number } | null = null;
  /** v0.4.3 shaped islands: ground enemies only stand where this says (no walking over pits / onto raised stones). */
  public walkable: ((x: number, z: number) => boolean) | null = null;
  private lastOkX = NaN;
  private lastOkZ = NaN;
  /** v0.4.3 ICE: knockback slide multiplier. */
  public slideMult = 1;
  /** Boss placeholder: uniform size multiplier (model, radius, shadow, area attack). */
  public sizeScale = 1;
  public isBoss = false;
  /** v0.4.0 run stats: every point of HP removed from any enemy (death splash DAMAGE DEALT). */
  public static damageSink: ((amount: number, e: Enemy3D) => void) | null = null;
  /** ISLANDS mode bookkeeping: which island spawned it, XP on kill, damage per hit. */
  public islandIndex = -1;
  public xpValue = 0;
  public damage = 1;
  public damaged = false;
  /** v0.3.0 threat scaling: movement speed and attack-recovery multipliers (wave / island x combo-tier threat). */
  public baseSpeedMult = 1;
  public baseAttackRate = 1;
  public speedMult = 1;
  public attackRate = 1;
  /** v0.3.0 GILDED elite (tougher, faster, +1 damage, gold ring) and random (non-milestone) bosses. */
  public isElite = false;
  /** v0.3.6 TURNCOAT PIGMENT: this foe fights for the player (teal tint). */
  public allyTint = false;
  /** v0.4.2: milestone island this boss belongs to as part of a combo swarm (-1 = none). */
  public swarmIsland = -1;
  public randomBoss = false;
  /** v0.3.7: a boss / VARNISHER brain replaces the kind AI (it sets vx/vy/vz and phase itself). */
  public brain: ((e: Enemy3D, dt: number, t: number, px: number, py: number, pz: number) => void) | null = null;
  /** v0.3.7: damage-taken multiplier from a VARNISHER shield (1 = none). */
  public shieldMult = 1;
  /** v0.3.7: immune right now (summoner shield, flier aloft). */
  public untouchable = false;
  /** v0.3.7: extra damage taken while staggered (charger after a wall slam). */
  public vulnMult = 1;
  /** v0.3.7: boss type / VARNISHER role and free-form brain state. */
  public role: string | null = null;
  public mem: Record<string, number> = {};
  /** v0.3.7: Tinted / boss recolour (lerped over the base colour), and the shield glow. */
  public colorShift: THREE.Color | null = null;
  public colorShiftAmt = 0;
  public glow: number | null = null;

  private phaseTimer = 0;
  private attackCooldown = 0.75;
  private diveTargetX = 0;
  private diveTargetY = 0.6;
  private diveTargetZ = 0;
  private hoverAnchorY = 2.65;
  private hitFlashTimer = 0;
  private paintedLevel = 0;
  private attackHitAlready = false;
  /** v0.3.0 ground shockwave (dock capstan + boss slam): a band travelling outward you can hop over. */
  public ringR = 0;
  public ringMax = 0;
  private ringDodged = false;
  private waveRing?: THREE.Mesh;
  public onRingCheck?: (x: number, groundY: number, z: number, rIn: number, rOut: number, kind: EnemyKind) => 'hit' | 'dodged' | 'none';
  public onRingDodged?: () => void;

  public onSpawnRope?: (rx: number, ry: number, rz: number, vx: number, vy: number, vz: number) => void;
  public onCheckPlayerHit?: (
    attackerX: number,
    attackerY: number,
    attackerZ: number,
    hitRadius: number,
    kind: EnemyKind,
    dirX: number,
    dirZ: number
  ) => boolean;

  constructor(scene: THREE.Scene, models: ModelLibrary, kind: EnemyKind, x: number, z: number, waveScale = 1.0) {
    this.id = nextEnemyId++;
    this.kind = kind;
    this.scene = scene;

    const baseHp =
      kind === 'ash_porter'
        ? 64
        : kind === 'gull_drone'
          ? 38
          : kind === 'rope_wight'
            ? 48
            : 145;
    this.maxHp = Math.round(baseHp * waveScale);
    this.hp = this.maxHp;

    this.radius =
      kind === 'dock_capstan'
        ? 0.95
        : kind === 'ash_porter'
          ? 0.78
          : kind === 'gull_drone'
            ? 0.65
            : 0.62;

    this.x = x;
    this.z = z;
    this.hoverAnchorY = 2.35 + (this.id % 3) * 0.25;
    this.y = kind === 'gull_drone' ? this.hoverAnchorY : 0;

    this.model = models.instantiate(kind, true);
    setCaster(this.model, 'enemy');
    this.group.add(this.model);

    this.pivotTorso = this.model.getObjectByName('Pivot_Torso');
    this.pivotArmL = this.model.getObjectByName('Pivot_ArmL');
    this.pivotArmR = this.model.getObjectByName('Pivot_ArmR');
    this.pivotLegL = this.model.getObjectByName('Pivot_LegL');
    this.pivotLegR = this.model.getObjectByName('Pivot_LegR');
    this.pivotWingL = this.model.getObjectByName('Pivot_WingL');
    this.pivotWingR = this.model.getObjectByName('Pivot_WingR');

    this.shadowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(this.radius * 1.15, 18),
      new THREE.MeshBasicMaterial({ color: PALETTE.INK, transparent: true, opacity: 0.34, depthWrite: false })
    );
    this.shadowDisc.rotation.x = -Math.PI / 2;
    this.shadowDisc.position.set(x, 0.03, z);
    this.scene.add(this.shadowDisc);

    this.buildTelegraphMeshes();
    this.telegraphGroup.visible = false;
    this.scene.add(this.telegraphGroup);

    this.scene.add(this.group);
    this.syncTransform();
  }

  private buildTelegraphMeshes(): void {
    if (this.kind === 'ash_porter') {
      const stripMat = new THREE.MeshBasicMaterial({
        color: PALETTE.VERMILION,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      });
      this.lungeStrip = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 4.8), stripMat);
      this.lungeStrip.rotation.x = -Math.PI / 2;
      this.lungeStrip.position.set(0, 0.05, 2.5);

      const arrowGeo = new THREE.ConeGeometry(0.75, 1.1, 3);
      arrowGeo.rotateX(Math.PI / 2);
      this.lungeArrow = new THREE.Mesh(
        arrowGeo,
        new THREE.MeshBasicMaterial({ color: PALETTE.AMBER_TELEGRAPH, transparent: true, opacity: 0.9, toneMapped: false })
      );
      this.lungeArrow.scale.set(1, 0.12, 1);
      this.lungeArrow.position.set(0, 0.07, 5.2);
      this.telegraphGroup.add(this.lungeStrip, this.lungeArrow);
    } else if (this.kind === 'gull_drone') {
      this.targetRing = new THREE.Mesh(
        new THREE.RingGeometry(0.65, 1.05, 24),
        new THREE.MeshBasicMaterial({
          color: PALETTE.VERMILION,
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
          depthWrite: false,
          toneMapped: false,
        })
      );
      this.targetRing.rotation.x = -Math.PI / 2;
      this.telegraphGroup.add(this.targetRing);

      const lineGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 0, 0),
      ]);
      this.sightLine = new THREE.Line(
        lineGeo,
        new THREE.LineBasicMaterial({ color: PALETTE.AMBER_TELEGRAPH, transparent: true, opacity: 0.92, toneMapped: false })
      );
      this.telegraphGroup.add(this.sightLine);
    } else if (this.kind === 'rope_wight') {
      const lineGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 0, 0),
      ]);
      this.sightLine = new THREE.Line(
        lineGeo,
        new THREE.LineBasicMaterial({ color: PALETTE.AMBER_TELEGRAPH, transparent: true, opacity: 0.94, toneMapped: false })
      );
      this.targetRing = new THREE.Mesh(
        new THREE.RingGeometry(0.32, 0.56, 18),
        new THREE.MeshBasicMaterial({
          color: PALETTE.AMBER_TELEGRAPH,
          transparent: true,
          opacity: 0.88,
          side: THREE.DoubleSide,
          depthWrite: false,
          toneMapped: false,
        })
      );
      this.targetRing.rotation.x = -Math.PI / 2;
      this.telegraphGroup.add(this.sightLine, this.targetRing);
    } else {
      // Windup: a thin outline at the shockwave's full reach. Attack: the travelling band (waveRing).
      this.waveRing = new THREE.Mesh(
        new THREE.RingGeometry(SHOCK_BAND_INNER, 1.0, 56),
        new THREE.MeshBasicMaterial({ color: 0xffd36b, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })
      );
      this.waveRing.name = 'shockwave_band';
      this.waveRing.rotation.x = -Math.PI / 2;
      this.waveRing.visible = false;
      this.scene.add(this.waveRing);
      this.shockRing = new THREE.Mesh(
        new THREE.RingGeometry(0.9, 1.0, 48),
        new THREE.MeshBasicMaterial({
          color: PALETTE.VERMILION,
          transparent: true,
          opacity: 0.62,
          side: THREE.DoubleSide,
          depthWrite: false,
          toneMapped: false,
        })
      );
      this.shockRing.rotation.x = -Math.PI / 2;
      this.shockRing.position.y = 0.06;
      this.telegraphGroup.add(this.shockRing);
    }
  }

  public getHpBarHeight(): number {
    return (this.kind === 'dock_capstan' ? 3.1 : this.kind === 'gull_drone' ? 1.4 : 2.5) * this.sizeScale;
  }

  /** Turn this enemy into a placeholder boss: bigger, much tougher, wider telegraphed area attack. */
  public makeBoss(sizeScale: number, hpMult: number, scaleModel = true): void {
    this.isBoss = true;
    this.sizeScale = sizeScale;
    // A dedicated boss model (harbor_colossus_v2, authored at 4.8 m) keeps its own size; sizeScale still drives radius / AoE.
    if (scaleModel) this.model.scale.multiplyScalar(sizeScale);
    this.model.userData.shadowRole = 'boss';
    this.radius *= sizeScale;
    this.maxHp = Math.round(this.maxHp * hpMult);
    this.hp = this.maxHp;
  }

  /** v0.3.0 GILDED elite: x2.6 HP, +dmgAdd damage, 15% faster, 22% bigger, gold under-ring. */
  public makeElite(hpMult = 2.6, dmgAdd = 1): void {
    this.isElite = true;
    this.sizeScale *= 1.22;
    this.model.scale.multiplyScalar(1.22);
    this.radius *= 1.22;
    this.shadowDisc.scale.setScalar(1.22);
    this.maxHp = Math.round(this.maxHp * hpMult);
    this.hp = this.maxHp;
    this.damage += dmgAdd;
    this.baseSpeedMult *= 1.15;
    const m = this.shadowDisc.material as THREE.MeshBasicMaterial;
    m.color.set(PALETTE.GOLD);
    m.opacity = 0.62;
  }

  /** Replace the visual model (same pivot names), e.g. the boss colossus over dock_capstan behaviour. */
  public setModel(model: THREE.Group): void {
    this.group.remove(this.model);
    this.model = model;
    setCaster(model, this.isBoss ? 'boss' : 'enemy');
    this.group.add(model);
    this.pivotTorso = model.getObjectByName('Pivot_Torso');
    this.pivotArmL = model.getObjectByName('Pivot_ArmL');
    this.pivotArmR = model.getObjectByName('Pivot_ArmR');
    this.pivotLegL = model.getObjectByName('Pivot_LegL');
    this.pivotLegR = model.getObjectByName('Pivot_LegR');
    this.pivotWingL = model.getObjectByName('Pivot_WingL');
    this.pivotWingR = model.getObjectByName('Pivot_WingR');
  }

  public takeDamage(amount: number, knockX: number, knockZ: number): EnemyHitResult {
    if (!this.alive) return { killed: false, damage: 0 };
    if (this.untouchable) return { killed: false, damage: 0 };
    amount = Math.max(1, Math.round(amount * this.shieldMult * this.vulnMult));
    const hp0 = this.hp;
    this.hp = Math.max(0, this.hp - amount);
    Enemy3D.damageSink?.(hp0 - this.hp, this);
    this.damaged = true;
    this.paintedLevel = Math.min(1, this.paintedLevel + 0.55);
    this.hitFlashTimer = 0.095;

    const kLen = Math.max(0.001, Math.hypot(knockX, knockZ));
    const kb = (this.kind === 'dock_capstan' ? 2.8 : this.kind === 'ash_porter' ? 5.8 : 9.2) * this.slideMult;
    this.vx = (knockX / kLen) * kb;
    this.vz = (knockZ / kLen) * kb;
    if (this.kind === 'gull_drone' && !this.brain) {
      this.vy = 2.6;
    }
    if (this.brain && this.isBoss) {
      this.vx *= 0.2;
      this.vz *= 0.2;
    }

    if (this.brain) {
      // brains own their phases
    } else if (this.kind === 'rope_wight' && this.phase === 'windup') {
      this.phase = 'hurt';
      this.phaseTimer = 0.24;
      this.telegraphGroup.visible = false;
    } else if (this.phase === 'approach') {
      this.phase = 'hurt';
      this.phaseTimer = 0.18;
    }

    if (this.hp <= 0) {
      this.alive = false;
      this.telegraphGroup.visible = false;
      this.endShockwave();
      return { killed: true, damage: amount };
    }
    return { killed: false, damage: amount };
  }

  public update(dt: number, timeSec: number, playerX: number, playerY: number, playerZ: number, roomVibrancy: number): void {
    if (!this.alive) return;
    playerY -= this.baseY; // AI works in the enemy's local frame (its platform top = 0)

    const vivid = roomVibrancy >= 0.45 || this.paintedLevel >= 0.85;
    this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    this.attackCooldown = Math.max(0, this.attackCooldown - dt * this.attackRate);

    if (this.brain) {
      this.brain(this, dt, timeSec, playerX, playerY, playerZ);
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.z += this.vz * dt;
      if (this.kind !== 'gull_drone') this.y = 0;
      else this.y = Math.max(0.4, this.y);
      this.resolveObstacles(this.kind === 'gull_drone' ? this.radius * 0.6 : this.radius);
      this.animateRig(timeSec);
      this.updateTints(vivid, timeSec);
      this.syncTransform();
      return;
    }
    const dx = playerX - this.x;
    const dz = playerZ - this.z;
    const distXZ = Math.hypot(dx, dz);
    let nx = distXZ > 0.001 ? dx / distXZ : 0;
    let nz = distXZ > 0.001 ? dz / distXZ : 1;

    // Gentle pillar avoidance steering so ground enemies route smoothly around pillars
    if (this.kind !== 'gull_drone' && this.phase === 'approach') {
      for (const p of ARENA_PILLARS) {
        const px = this.x - p.x;
        const pz = this.z - p.z;
        const pd = Math.hypot(px, pz);
        const avoidR = p.radius + this.radius + 1.15;
        if (pd < avoidR && pd > 0.001) {
          const push = (avoidR - pd) / avoidR;
          // Tangential + radial push away from pillar
          const rx = px / pd;
          const rz = pz / pd;
          const sideSign = nx * -rz + nz * rx >= 0 ? 1 : -1;
          nx += (rx * 0.8 + -rz * sideSign * 1.1) * push;
          nz += (rz * 0.8 + rx * sideSign * 1.1) * push;
        }
      }
      const nLen = Math.hypot(nx, nz);
      if (nLen > 0.001) {
        nx /= nLen;
        nz /= nLen;
      }
    }

    if (this.phase === 'hurt') {
      this.phaseTimer -= dt;
      const damp = Math.pow(0.04, dt);
      this.vx *= damp;
      this.vz *= damp;
      if (this.kind === 'gull_drone') this.vy *= damp;
      if (this.phaseTimer <= 0) {
        this.phase = 'approach';
      }
    } else if (this.phase === 'approach') {
      this.facingAngle = Math.atan2(nx, nz);
      this.telegraphGroup.visible = false;

      if (this.kind === 'ash_porter') {
        const speed = 3.55;
        if (distXZ > 3.6) {
          this.vx = nx * speed;
          this.vz = nz * speed;
        } else {
          this.vx = 0;
          this.vz = 0;
        }
        if (distXZ <= 4.9 && this.attackCooldown <= 0) {
          this.beginWindup(0.68, playerX, playerY, playerZ);
        }
      } else if (this.kind === 'gull_drone') {
        const targetX = playerX - nx * 4.2;
        const targetZ = playerZ - nz * 4.2;
        const targetY = this.hoverAnchorY + Math.sin(timeSec * 3.2 + this.id) * 0.35;
        this.vx = THREE.MathUtils.clamp((targetX - this.x) * 2.4, -5.2, 5.2);
        this.vz = THREE.MathUtils.clamp((targetZ - this.z) * 2.4, -5.2, 5.2);
        this.vy = THREE.MathUtils.clamp((targetY - this.y) * 3.0, -3.5, 3.5);
        if (distXZ <= 6.8 && this.attackCooldown <= 0) {
          this.beginWindup(0.66, playerX, 0.7, playerZ);
        }
      } else if (this.kind === 'rope_wight') {
        const speed = 3.6;
        if (distXZ > 8.8) {
          this.vx = nx * speed;
          this.vz = nz * speed;
        } else if (distXZ < 4.8) {
          this.vx = -nx * 3.1;
          this.vz = -nz * 3.1;
        } else {
          // Strafe slowly around player
          this.vx = -nz * 1.4;
          this.vz = nx * 1.4;
        }
        if (distXZ <= 10.8 && this.attackCooldown <= 0) {
          this.beginWindup(0.74, playerX, playerY + 0.9, playerZ);
        }
      } else {
        // Dock Capstan
        if (distXZ > 2.5) {
          this.vx = nx * 2.25;
          this.vz = nz * 2.25;
        } else {
          this.vx = 0;
          this.vz = 0;
        }
        if (distXZ <= 3.6 && this.attackCooldown <= 0) {
          this.beginWindup(0.86, playerX, 0, playerZ);
        }
      }
      this.vx *= this.speedMult;
      this.vz *= this.speedMult;
    } else if (this.phase === 'windup') {
      this.phaseTimer -= dt;
      this.vx = 0;
      this.vz = 0;
      if (this.kind === 'gull_drone') this.vy = 0;
      this.updateTelegraphVisual(timeSec);

      if (this.phaseTimer <= 0) {
        this.telegraphGroup.visible = false;
        this.beginAttack();
      }
    } else if (this.phase === 'attack') {
      this.phaseTimer -= dt;
      const fx = Math.sin(this.facingAngle);
      const fz = Math.cos(this.facingAngle);

      if (!this.attackHitAlready && this.onCheckPlayerHit) {
        if (this.kind === 'ash_porter') {
          if (this.onCheckPlayerHit(this.x + fx * 0.7, this.y + this.baseY, this.z + fz * 0.7, 1.35, this.kind, fx, fz)) {
            this.attackHitAlready = true;
          }
        } else if (this.kind === 'gull_drone') {
          if (this.onCheckPlayerHit(this.x, this.y + this.baseY, this.z, 1.15, this.kind, fx, fz)) {
            this.attackHitAlready = true;
          }
        }
      }
      if (this.kind === 'dock_capstan') this.updateShockwave(dt);

      if (this.kind === 'gull_drone' && this.y <= 0.6) {
        this.y = 0.6;
        this.phase = 'recover';
        this.phaseTimer = 0.45;
        this.vx = fx * 2.2;
        this.vz = fz * 2.2;
        this.vy = 4.2;
      }

      if (this.phase === 'attack' && this.phaseTimer <= 0) {
        if (this.kind === 'dock_capstan') this.endShockwave();
        this.phase = 'recover';
        this.phaseTimer = this.kind === 'gull_drone' ? 0.45 : 0.5;
        if (this.kind === 'gull_drone') {
          this.vy = 3.5;
        }
      }
    } else if (this.phase === 'recover') {
      this.phaseTimer -= dt;
      const damp = Math.pow(0.05, dt);
      this.vx *= damp;
      this.vz *= damp;
      if (this.kind === 'gull_drone') {
        this.vy = THREE.MathUtils.clamp((this.hoverAnchorY - this.y) * 2.6, -3, 5);
      }
      if (this.phaseTimer <= 0) {
        this.phase = 'approach';
        this.attackCooldown = this.kind === 'gull_drone' ? 1.25 : this.kind === 'rope_wight' ? 1.65 : 1.15;
      }
    }

    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;

    if (this.kind !== 'gull_drone') {
      this.y = 0;
      this.resolveObstacles(this.radius);
    } else {
      this.resolveObstacles(this.radius * 0.6);
      this.y = Math.max(0.5, this.y);
    }

    this.animateRig(timeSec);
    this.updateTints(vivid, timeSec);
    this.syncTransform();
  }

  private beginWindup(duration: number, targetX: number, targetY: number, targetZ: number): void {
    this.phase = 'windup';
    this.phaseTimer = duration;
    this.diveTargetX = targetX;
    this.diveTargetY = targetY;
    this.diveTargetZ = targetZ;
    this.facingAngle = Math.atan2(targetX - this.x, targetZ - this.z);
    soundManager.play('telegraph', 0.65, (Math.random() - 0.5) * 80);
    if (this.isBoss) soundManager.play('boss_shock_charge', 0.85);
  }

  private beginAttack(): void {
    this.phase = 'attack';
    if (this.isBoss) soundManager.play('boss_shock_impact', 0.95);
    this.attackHitAlready = false;
    const fx = Math.sin(this.facingAngle);
    const fz = Math.cos(this.facingAngle);

    if (this.kind === 'ash_porter') {
      this.phaseTimer = 0.28;
      this.vx = fx * 17.5;
      this.vz = fz * 17.5;
    } else if (this.kind === 'gull_drone') {
      this.phaseTimer = 0.46;
      const dx = this.diveTargetX - this.x;
      const dy = this.diveTargetY - this.y;
      const dz = this.diveTargetZ - this.z;
      const len = Math.max(0.01, Math.hypot(dx, dy, dz));
      const spd = 18.5;
      this.vx = (dx / len) * spd;
      this.vy = (dy / len) * spd;
      this.vz = (dz / len) * spd;
      this.facingAngle = Math.atan2(dx, dz);
    } else if (this.kind === 'rope_wight') {
      this.phaseTimer = 0.25;
      if (this.onSpawnRope) {
        const sy = 1.2;
        const dx = this.diveTargetX - this.x;
        const dy = Math.max(0.8, this.diveTargetY) - sy;
        const dz = this.diveTargetZ - this.z;
        const len = Math.max(0.01, Math.hypot(dx, dy, dz));
        const spd = 14.8;
        this.onSpawnRope(
          this.x + fx * 0.7,
          sy + this.baseY,
          this.z + fz * 0.7,
          (dx / len) * spd,
          (dy / len) * spd,
          (dz / len) * spd
        );
      }
    } else {
      // Ground shockwave: starts at the body, travels to the full reach at SHOCK_SPEED; airborne heroes pass over it.
      this.ringR = 0.6 * this.sizeScale;
      this.ringMax = SHOCK_REACH * this.sizeScale;
      this.ringDodged = false;
      this.phaseTimer = (this.ringMax - this.ringR) / SHOCK_SPEED + 0.05;
      this.vx = 0;
      this.vz = 0;
    }
  }

  /** Band [rIn, rOut] of the live shockwave (rOut = ringR). */
  public shockBand(): { rIn: number; rOut: number } {
    return { rIn: Math.max(0, this.ringR * SHOCK_BAND_INNER), rOut: this.ringR };
  }

  private updateShockwave(dt: number): void {
    if (this.ringMax <= 0) return;
    this.ringR = Math.min(this.ringMax, this.ringR + SHOCK_SPEED * dt);
    const { rIn, rOut } = this.shockBand();
    if (!this.attackHitAlready && this.onRingCheck) {
      const res = this.onRingCheck(this.x, this.baseY, this.z, rIn, rOut, this.kind);
      if (res === 'hit') this.attackHitAlready = true;
      else if (res === 'dodged' && !this.ringDodged) {
        this.ringDodged = true;
        this.onRingDodged?.();
      }
    }
    if (this.waveRing) {
      this.waveRing.visible = true;
      this.waveRing.position.set(this.x, this.baseY + 0.08, this.z);
      this.waveRing.scale.setScalar(Math.max(0.01, this.ringR));
      (this.waveRing.material as THREE.MeshBasicMaterial).opacity = 0.95 * (1 - 0.5 * (this.ringR / this.ringMax));
    }
    if (this.ringR >= this.ringMax - 1e-6 && this.phaseTimer <= 0.05) this.endShockwave();
  }

  private endShockwave(): void {
    this.ringMax = 0;
    this.ringR = 0;
    if (this.waveRing) this.waveRing.visible = false;
  }

  private updateTelegraphVisual(timeSec: number): void {
    this.telegraphGroup.visible = true;
    const blink = 0.58 + 0.42 * Math.sin(timeSec * 28);

    if (this.kind === 'ash_porter') {
      this.telegraphGroup.position.set(this.x, this.baseY, this.z);
      this.telegraphGroup.rotation.y = this.facingAngle;
      if (this.lungeStrip) {
        (this.lungeStrip.material as THREE.MeshBasicMaterial).opacity = 0.55 * blink;
      }
      if (this.lungeArrow) {
        (this.lungeArrow.material as THREE.MeshBasicMaterial).opacity = 0.9 * blink;
      }
    } else if (this.kind === 'gull_drone') {
      this.telegraphGroup.position.set(0, 0, 0);
      this.telegraphGroup.rotation.set(0, 0, 0);
      if (this.targetRing) {
        this.targetRing.position.set(this.diveTargetX, this.baseY + 0.05, this.diveTargetZ);
        this.targetRing.scale.setScalar(0.85 + blink * 0.3);
        (this.targetRing.material as THREE.MeshBasicMaterial).opacity = 0.9 * blink;
      }
      if (this.sightLine) {
        const pos = this.sightLine.geometry.attributes.position as THREE.BufferAttribute;
        pos.setXYZ(0, this.x, this.y + this.baseY, this.z);
        pos.setXYZ(1, this.diveTargetX, this.baseY + 0.1, this.diveTargetZ);
        pos.needsUpdate = true;
      }
    } else if (this.kind === 'rope_wight') {
      this.telegraphGroup.position.set(0, 0, 0);
      this.telegraphGroup.rotation.set(0, 0, 0);
      if (this.targetRing) {
        this.targetRing.position.set(this.diveTargetX, this.baseY + 0.05, this.diveTargetZ);
        (this.targetRing.material as THREE.MeshBasicMaterial).opacity = 0.85 * blink;
      }
      if (this.sightLine) {
        const pos = this.sightLine.geometry.attributes.position as THREE.BufferAttribute;
        pos.setXYZ(0, this.x, this.baseY + 1.2, this.z);
        pos.setXYZ(1, this.diveTargetX, this.baseY + 0.45, this.diveTargetZ);
        pos.needsUpdate = true;
      }
    } else if (this.shockRing) {
      this.telegraphGroup.position.set(this.x, this.baseY, this.z);
      // Full-reach outline that tightens its blink as the slam nears.
      this.shockRing.scale.setScalar(SHOCK_REACH * this.sizeScale);
      (this.shockRing.material as THREE.MeshBasicMaterial).opacity = (0.45 + 0.4 * (1 - Math.min(1, this.phaseTimer / 0.86))) * blink;
    }
  }

  private animateRig(timeSec: number): void {
    const speed = Math.hypot(this.vx, this.vz);
    const walkPhase = timeSec * 10.5 + this.id;

    if (this.kind === 'gull_drone') {
      const flap = this.phase === 'attack' ? -0.55 : Math.sin(timeSec * 14 + this.id) * 0.58;
      if (this.pivotWingL) this.pivotWingL.rotation.z = flap;
      if (this.pivotWingR) this.pivotWingR.rotation.z = -flap;
      if (this.pivotTorso) {
        this.pivotTorso.rotation.x = this.phase === 'attack' ? 0.45 : Math.sin(timeSec * 4) * 0.08;
      }
      return;
    }

    const moveRatio = Math.min(1, speed / 3.5);
    if (this.pivotLegL && this.pivotLegR) {
      const swing = Math.sin(walkPhase) * 0.55 * moveRatio;
      this.pivotLegL.rotation.x = swing;
      this.pivotLegR.rotation.x = -swing;
    }

    if (this.pivotTorso) {
      if (this.phase === 'windup') {
        this.pivotTorso.rotation.x = -0.22;
      } else if (this.phase === 'attack') {
        this.pivotTorso.rotation.x = 0.35;
      } else {
        this.pivotTorso.rotation.x = moveRatio * 0.12;
      }
    }

    if (this.pivotArmL && this.pivotArmR) {
      if (this.phase === 'windup') {
        // Clear overhead raise during windup
        this.pivotArmR.rotation.x = -1.65;
        this.pivotArmL.rotation.x = -1.1;
      } else if (this.phase === 'attack') {
        this.pivotArmR.rotation.x = 0.95;
        this.pivotArmL.rotation.x = 0.4;
      } else {
        this.pivotArmL.rotation.x = Math.sin(walkPhase) * 0.35 * moveRatio;
        this.pivotArmR.rotation.x = -Math.sin(walkPhase) * 0.35 * moveRatio;
      }
    }
  }

  private updateTints(vivid: boolean, timeSec: number): void {
    const windupPulse = this.phase === 'windup' && Math.floor(timeSec * 16) % 2 === 0;
    const vividTint =
      this.kind === 'ash_porter'
        ? 0x39ff7a
        : this.kind === 'gull_drone'
          ? 0xd8b4fe
          : this.kind === 'rope_wight'
            ? 0xfcd38d
            : 0xffd166;

    this.model.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !(obj.material instanceof THREE.MeshToonMaterial)) return;
      const mat = obj.material;
      const base = mat.userData.baseColor as THREE.Color | undefined;

      if (this.hitFlashTimer > 0) {
        mat.emissive.setHex(0xffffff);
        mat.emissiveIntensity = 0.95;
      } else if (this.allyTint) {
        mat.emissive.setHex(0x2ee6c8);
        mat.emissiveIntensity = 0.6;
      } else if (windupPulse || (this.brain && this.phase === 'windup' && Math.floor(timeSec * 12) % 2 === 0)) {
        mat.emissive.setHex(PALETTE.VERMILION);
        mat.emissiveIntensity = 0.68;
      } else if (this.glow !== null) {
        mat.emissive.setHex(this.glow);
        mat.emissiveIntensity = 0.55;
      } else if (!mat.name.includes('Eye') && !mat.name.includes('Glow') && !mat.name.includes('Core')) {
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
      }

      if (base) {
        if (this.allyTint) {
          mat.color.copy(base).lerp(new THREE.Color(0x2ee6c8), 0.55);
        } else if (vivid) {
          mat.color.copy(base).lerp(new THREE.Color(vividTint), 0.48);
        } else {
          mat.color.copy(base);
        }
        if (this.colorShift && !this.allyTint) mat.color.lerp(this.colorShift, this.colorShiftAmt);
      }
    });
  }

  private resolveObstacles(r: number): void {
    const c = this.confine;
    if (!c) {
      resolveArenaObstacles(this, r);
      return;
    }
    const minX = c.minX + r;
    const maxX = c.maxX - r;
    const minZ = c.minZ + r;
    const maxZ = c.maxZ - r;
    if (this.x < minX) {
      this.x = minX;
      if (this.vx < 0) this.vx = 0;
    } else if (this.x > maxX) {
      this.x = maxX;
      if (this.vx > 0) this.vx = 0;
    }
    if (this.z < minZ) {
      this.z = minZ;
      if (this.vz < 0) this.vz = 0;
    } else if (this.z > maxZ) {
      this.z = maxZ;
      if (this.vz > 0) this.vz = 0;
    }
    if (this.walkable && this.kind !== 'gull_drone') {
      if (this.walkable(this.x, this.z)) {
        this.lastOkX = this.x;
        this.lastOkZ = this.z;
      } else if (!Number.isNaN(this.lastOkX)) {
        // try sliding along one axis before stopping
        if (this.walkable(this.x, this.lastOkZ)) { this.z = this.lastOkZ; this.vz = 0; }
        else if (this.walkable(this.lastOkX, this.z)) { this.x = this.lastOkX; this.vx = 0; }
        else { this.x = this.lastOkX; this.z = this.lastOkZ; this.vx = 0; this.vz = 0; }
      }
    }
  }

  private syncTransform(): void {
    this.group.position.set(this.x, this.y + this.baseY, this.z);
    this.group.rotation.y = this.facingAngle;
    this.shadowDisc.position.set(this.x, this.baseY + 0.03, this.z);
    const scale = Math.max(0.42, 1 - this.y * 0.12) * this.sizeScale;
    this.shadowDisc.scale.setScalar(scale);
  }

  public destroy(): void {
    this.scene.remove(this.group);
    this.scene.remove(this.shadowDisc);
    this.scene.remove(this.telegraphGroup);
    if (this.waveRing) this.scene.remove(this.waveRing);
  }

  /** Debug: start the slam right now (dock capstan / boss), skipping approach + windup. */
  public forceSlam(): void {
    if (this.kind !== 'dock_capstan' || !this.alive) return;
    this.telegraphGroup.visible = false;
    this.beginAttack();
  }
}
