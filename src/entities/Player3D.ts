import * as THREE from 'three';
import { soundManager } from '../audio';
import { PALETTE, PLAYER_CONFIG } from '../constants';
import { resolveArenaObstacles } from '../systems/ArenaPhysics';
import { ModelLibrary } from '../systems/ModelLibrary';

export interface PlayerBoons {
  damageMult: number;
  slashRangeMult: number;
  dashCooldownMult: number;
  dashDamages: boolean;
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
  private pivotArmL?: THREE.Object3D;
  private pivotArmR?: THREE.Object3D;
  private pivotBlade?: THREE.Object3D;
  private pivotLegL?: THREE.Object3D;
  private pivotLegR?: THREE.Object3D;

  // Ground shadow & VFX
  private shadowDisc: THREE.Mesh;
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

  public isDashing = false;
  public isAttacking = false;
  public invulnTimer = 0;
  public snaredTimer = 0;

  private dashTimer = 0;
  private dashCooldownTimer = 0;
  private dashDirX = 0;
  private dashDirZ = 1;
  private attackTimer = 0;
  private attackCooldownTimer = 0;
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
    shieldThreshold: PLAYER_CONFIG.shieldComboThreshold,
    speedMult: 1,
    jumpMult: 1,
  };

  constructor(scene: THREE.Scene, models: ModelLibrary) {
    this.scene = scene;
    this.models = models;

    this.model = models.instantiate('huekeeper', true);
    this.group.add(this.model);

    this.pivotTorso = this.model.getObjectByName('Pivot_Torso');
    this.pivotHead = this.model.getObjectByName('Pivot_Head');
    this.pivotCape = this.model.getObjectByName('Pivot_Cape');
    this.pivotArmL = this.model.getObjectByName('Pivot_ArmL');
    this.pivotArmR = this.model.getObjectByName('Pivot_ArmR');
    this.pivotBlade = this.model.getObjectByName('Pivot_Blade');
    this.pivotLegL = this.model.getObjectByName('Pivot_LegL');
    this.pivotLegR = this.model.getObjectByName('Pivot_LegR');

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

    this.scene.add(this.group);
  }

  public reset(x = 0, z = 0): void {
    this.x = x;
    this.y = 0;
    this.z = z;
    this.vx = 0;
    this.vz = 0;
    this.vy = 0;
    this.facingAngle = 0;
    this.hp = PLAYER_CONFIG.maxHp;
    this.maxHp = PLAYER_CONFIG.maxHp;
    this.isDashing = false;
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
      shieldThreshold: PLAYER_CONFIG.shieldComboThreshold,
      speedMult: 1,
      jumpMult: 1,
    };
    this.clearGhosts();
    this.shieldGroup.visible = false;
    this.snareGroup.visible = false;
    this.slashGroup.visible = false;
    this.syncTransform();
  }

  public applyBoon(id: string): void {
    if (id === 'crimson_edge') {
      this.boons.damageMult *= 1.35;
      this.boons.slashRangeMult *= 1.22;
    } else if (id === 'tidal_dash') {
      this.boons.dashCooldownMult *= 0.7;
      this.boons.dashDamages = true;
    } else if (id === 'living_pigment') {
      this.boons.shieldThreshold = Math.max(4, this.boons.shieldThreshold - 3);
      this.hp = Math.min(this.maxHp, this.hp + 1);
    } else if (id === 'gale_stride') {
      this.boons.speedMult *= 1.18;
      this.boons.jumpMult *= 1.1;
    }
  }

  public queueJump(): void {
    this.jumpBufferTimer = 0.14;
  }

  public tryDash(dirX?: number, dirZ?: number): boolean {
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

    this.isDashing = true;
    this.isAttacking = false;
    this.slashGroup.visible = false;
    this.dashTimer = PLAYER_CONFIG.dashDuration;
    this.dashCooldownTimer = PLAYER_CONFIG.dashCooldown * this.boons.dashCooldownMult;
    this.invulnTimer = Math.max(this.invulnTimer, PLAYER_CONFIG.dashDuration + 0.09);

    if (this.snaredTimer > 0) {
      this.snaredTimer = 0;
    }
    this.hitEnemiesThisSwing.clear();
    this.vx = this.dashDirX * PLAYER_CONFIG.dashSpeed;
    this.vz = this.dashDirZ * PLAYER_CONFIG.dashSpeed;
    this.vy = Math.max(this.vy, 0) * 0.2;

    soundManager.play('dash', 0.85, (Math.random() - 0.5) * 120);
    return true;
  }

  public tryStrike(aimWorldX?: number, aimWorldZ?: number): boolean {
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
    if (dist < 1.25) return true; // Point-blank cleave
    const fx = Math.sin(this.facingAngle);
    const fz = Math.cos(this.facingAngle);
    const dot = (dx * fx + dz * fz) / dist;
    return dot >= -0.2;
  }

  public canHitEnemyWithDash(ex: number, ey: number, ez: number, enemyRadius: number): boolean {
    if (!this.isDashing || !this.boons.dashDamages) return false;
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

  public takeHit(knockX: number, knockZ: number): 'shield_blocked' | 'damaged' | 'invuln' {
    if (this.invulnTimer > 0) return 'invuln';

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

    this.hp = Math.max(0, this.hp - 1);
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

  public updateIdleOnly(dt: number, timeSec: number): void {
    this.animateRig(dt, timeSec, 0);
    this.updateGhosts(dt);
    this.syncTransform();
  }

  public update(dt: number, timeSec: number, moveX: number, moveZ: number): void {
    // Grounded & coyote check
    if (this.y <= 0) {
      this.y = 0;
      if (this.vy < 0) this.vy = 0;
      this.coyoteTimer = 0.1;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    this.snaredTimer = Math.max(0, this.snaredTimer - dt);
    this.dashCooldownTimer = Math.max(0, this.dashCooldownTimer - dt);
    this.attackCooldownTimer = Math.max(0, this.attackCooldownTimer - dt);
    this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);

    // Jump execution
    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0 && !this.isDashing) {
      const snarePenalty = this.snaredTimer > 0 ? 0.55 : 1.0;
      this.vy = PLAYER_CONFIG.jumpVelocity * this.boons.jumpMult * snarePenalty;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      soundManager.play('jump', 0.72);
    }

    // Horizontal motion
    if (this.isDashing) {
      this.dashTimer -= dt;
      this.vx = this.dashDirX * PLAYER_CONFIG.dashSpeed;
      this.vz = this.dashDirZ * PLAYER_CONFIG.dashSpeed;
      this.vy = 0;

      this.afterimageTimer -= dt;
      if (this.afterimageTimer <= 0) {
        this.afterimageTimer = 0.036;
        this.spawnDashGhost();
      }
      if (this.dashTimer <= 0) {
        this.isDashing = false;
        this.vx = this.dashDirX * 5.0;
        this.vz = this.dashDirZ * 5.0;
      }
    } else if (this.isAttacking) {
      this.attackTimer -= dt;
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
      const targetSpeed = PLAYER_CONFIG.moveSpeed * this.boons.speedMult * snareFactor;
      const blend = Math.min(1, dt * 16);
      this.vx = THREE.MathUtils.lerp(this.vx, nx * targetSpeed, blend);
      this.vz = THREE.MathUtils.lerp(this.vz, nz * targetSpeed, blend);
      if (len > 0.05) {
        const targetAng = Math.atan2(nx, nz);
        // Smooth shortest-angle rotation
        let diff = targetAng - this.facingAngle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.facingAngle += diff * Math.min(1, dt * 18);
      }
    }

    // Vertical gravity
    if (!this.isDashing) {
      this.vy -= PLAYER_CONFIG.gravity * dt;
    }

    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;

    if (this.y < 0) {
      this.y = 0;
      this.vy = 0;
    }

    const xz = { x: this.x, z: this.z };
    resolveArenaObstacles(xz, PLAYER_CONFIG.radius);
    this.x = xz.x;
    this.z = xz.z;

    const speedHoriz = Math.hypot(this.vx, this.vz);
    this.animateRig(dt, timeSec, speedHoriz);
    this.updateShieldAndSnare(timeSec);
    this.updateSlashVisual();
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
      this.pivotTorso.rotation.x = this.isDashing ? 0.36 : moveRatio * 0.16;
      this.pivotTorso.rotation.y = this.isAttacking
        ? (this.attackStep === 0 ? -0.45 : 0.45) * (1 - this.attackTimer / PLAYER_CONFIG.attackDuration)
        : Math.sin(runPhase) * 0.08 * moveRatio;
    }

    if (this.pivotCape) {
      this.pivotCape.rotation.x = -0.15 - moveRatio * 0.45 - (this.isDashing ? 0.55 : 0) + Math.sin(timeSec * 5.2) * 0.06;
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

  private syncTransform(): void {
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.y = this.facingAngle;
    this.shadowDisc.position.set(this.x, 0.03, this.z);
    const s = Math.max(0.45, 1 - this.y * 0.14);
    this.shadowDisc.scale.setScalar(s);
  }
}
