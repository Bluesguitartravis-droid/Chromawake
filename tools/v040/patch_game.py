import re
p='src/Game3D.ts'; s=open(p).read()
def rep(a,b,cnt=1):
    global s
    if a not in s: raise SystemExit('MISSING: '+a[:80])
    s=s.replace(a,b,cnt)
rep("import { EnemyKind, GameStateSnapshot, ScreenState } from './types';","import { EnemyKind, GameStateSnapshot, ScreenState } from './types';\nimport { ALTS, type AltDef, applySkin, CharSelectStage, HERO_ORDER, SHEETS, SKINS, type SkinDef } from './systems/CharSelect';\nimport { VERSION } from './version';")
# remove old hero pick block
a=s.index("  /** Minimal hero chooser after a mode is picked")
b=s.index("  /** B / Shift: roll toward the move direction")
s=s[:a]+s[b:]
methods=open('tools/v040/methods.ts').read()
rep("  private runsStarted = 0;\n","  private runsStarted = 0;\n  private v040 = { indexOpens: 0, selectOpens: 0, launches: [] as string[], deaths: 0, tintedAtDeath: 0, noGrace: false };\n"+methods+"\n")
# constructor wiring
rep("""    document.getElementById('btn-islands')?.addEventListener('click', () => {
      if (this.screenState === 'title') this.openHeroPick('islands');
    });
""","")
rep("    this.setHero(Game3D.loadHero(), false);\n","    this.setHero(Game3D.loadHero(), false);\n    this.initFrontEnd();\n")
# title step
rep("""      if (this.heroPickMode) {
        if (this.consumeJustPressed('ArrowLeft') || this.consumeJustPressed('KeyA')) this.moveHeroPick(-1);
        if (this.consumeJustPressed('ArrowRight') || this.consumeJustPressed('KeyD')) this.moveHeroPick(1);
        if (this.consumeJustPressed('Escape')) this.closeHeroPick();
      } else if (this.consumeJustPressed('Enter') || this.consumeJustPressed('Space')) {
        this.openHeroPick('islands'); // ISLANDS is the default title option
      }
""","""      this.stepFrontEnd(dt);
""")
# dead branch
rep("""    if (this.screenState === 'gameover') {""","""    if (this.screenState === 'dead') {
      if (this.consumeJustPressed('Enter') || this.consumeJustPressed('Space')) this.exitDeath();
      this.keysJustPressed.clear();
      this.hud.sync(this.getSnapshot(), this.shieldNeed());
      return;
    }

    if (this.screenState === 'gameover') {""")
# run stats tracking: after the ride/fork early sections? put right after gameover branch block: find "    if (this.mode === 'islands' && this.ride) {"
rep("""    if (this.mode === 'islands' && this.ride) {
      const skip""","""    if (this.screenState === 'playing' && !this.paused) this.trackRunStats(dt);

    if (this.mode === 'islands' && this.ride) {
      const skip""")
# camera
rep("""  private updateCamera(dt: number): void {
    if (this.screenState === 'title') {""","""  private updateCamera(dt: number): void {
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
    if (this.screenState === 'title') {""")
# select scene background (skip arena.update during select)
rep("""      this.player.updateIdleOnly(dt, this.simTime);
      this.arena.update(dt, this.simTime, this.vib.level, 0, 0);
      this.stepFrontEnd(dt);""","""      if (this.titleView === 'select' || this.titleView === 'loadout') {
        if (this.scene.background instanceof THREE.Color) this.scene.background.setHex(0x17202a);
        if (this.scene.fog instanceof THREE.FogExp2) {
          this.scene.fog.color.setHex(0x17202a);
          this.scene.fog.density = 0.02;
        }
      } else {
        this.player.updateIdleOnly(dt, this.simTime);
        this.arena.update(dt, this.simTime, this.vib.level, 0, 0);
      }
      this.stepFrontEnd(dt);""")
# cause of death
rep("""    const outcome = this.player.takeHit(dirX, dirZ, Math.round(Math.max(1, enemy.damage) * HP_PER_HEART));""","""    const outcome = this.player.takeHit(dirX, dirZ, Math.round(Math.max(1, enemy.damage) * HP_PER_HEART));
    if (outcome === 'damaged') this.lastHitBy = Game3D.enemyLabel(enemy);""")
# island death
rep("""  private islandDeath(): void {
    const lost = this.carriedXp;""","""  private islandDeath(): void {
    const lost = this.carriedXp;
    const heldItems = { ...this.islandSave.items } as Record<string, number>;
    const metaGain = this.islandSave.banked;
    this.runStats.deepest = Math.max(this.runStats.deepest, this.currentIslandIndex());
    this.v040.tintedAtDeath = this.islandSave.tinted;""")
rep("""    this.player.hp = this.player.maxHp;
    this.loadIslands();
    this.applyUpgradeState(true);
    this.player.invulnTimer = 1.5;
    this.hud.showBanner('YOU FELL',""","""    if (this.deathSplashOn) {
      // v0.4.0: the run is over and already reset in the save; the splash stays until EXIT, which goes to character select.
      this.pendingBanners = [];
      this.enterDeath('islands', heldItems, metaGain);
      return;
    }
    this.player.hp = this.player.maxHp;
    this.loadIslands();
    this.applyUpgradeState(true);
    this.player.invulnTimer = 1.5;
    this.hud.showBanner('YOU FELL',""")
rep("""  private triggerGameOver(): void {
    this.screenState = 'gameover';""","""  private triggerGameOver(): void {
    if (this.deathSplashOn && this.mode === 'arena') {
      this.records = { bestScore: Math.max(this.records.bestScore, this.score), bestWave: Math.max(this.records.bestWave, this.wave), bestCombo: Math.max(this.records.bestCombo, this.maxCombo) };
      void saveRecords(this.records);
      const items = { ...this.arenaLoot.items } as Record<string, number>;
      // Arena runs bank a little meta XP too (5 per wave cleared) into the shared meta bank.
      const meta = 5 * Math.max(0, this.wave - 1);
      this.islandSave.metaXp = (this.islandSave.metaXp ?? 0) + meta;
      saveIslandSave(this.islandSave);
      this.runStats.deepest = Math.max(this.runStats.deepest, this.wave);
      this.arenaLoot = emptyLoot();
      this.resetItemRuntime();
      this.enterDeath('arena', items, meta);
      return;
    }
    this.screenState = 'gameover';""")
# void fall
rep("""    p.hp = Math.max(1, p.hp - HP_PER_HEART); // v0.3.6: a fall costs 10 HP (one old heart) and never kills
    const gt = this.mode === 'islands' ? this.gtView?.respawnSpot() ?? null : null;""","""    const gt = this.mode === 'islands' ? this.gtView?.respawnSpot() ?? null : null;
    if (this.deathSplashOn && this.mode === 'islands' && !gt && p.hp <= HP_PER_HEART && !this.godMode) {
      // v0.4.0: a void fall that would take the last 10 HP is fatal (gauntlet falls still respawn at the checkpoint).
      p.hp = 0;
      this.lastHitBy = 'void';
      this.islandDeath();
      return;
    }
    p.hp = Math.max(1, p.hp - HP_PER_HEART); // v0.3.6: a fall costs 10 HP (one old heart); v0.4.0: only the last 10 HP over the void kills""")
# kills
rep("""  private onKillEnemy(enemy: Enemy3D): void {
""","""  private onKillEnemy(enemy: Enemy3D): void {
    if (!enemy.allyTint) {
      this.runStats.kills++;
      if (enemy.isBoss) this.runStats.bosses++;
    }
""")
# alt gating
rep("if (!ALT_ABILITY_EQUIPPED || !this.altInfo().built || this.altCd > 0 || this.homing) return 0;","if (!this.altEquipped() || !this.altInfo().built || this.altCd > 0 || this.homing) return 0;")
rep("alt: ALT_ABILITY_EQUIPPED && ai.built &&","alt: this.altEquipped() && ai.built &&")
# reset run stats on fresh starts
rep("""    this.screenState = 'playing';
    this.score = 0;
    this.wave = 1;
    this.lastBossWave = -99;""","""    this.screenState = 'playing';
    this.resetRunStats();
    this.score = 0;
    this.wave = 1;
    this.lastBossWave = -99;""")
rep("""    this.islands = new IslandChain(this.islandSave.seed);""","""    this.islands = new IslandChain(this.islandSave.seed);
    this.resetRunStats();""")
# leaveMode -> menu
rep("""    this.paused = false;
    this.screenState = 'title';
    this.quitCount++;
    setTouchControls(false);""","""    this.paused = false;
    this.screenState = 'title';
    this.quitCount++;
    setTouchControls(false);
    this.frontEl('death-overlay')?.classList.remove('show');
    this.setTitleView('menu');""")
rep("""          self.hud.hideBoons();
          self.paused = false;
          self.screenState = 'title';
          setTouchControls(false);""","""          self.hud.hideBoons();
          self.paused = false;
          self.screenState = 'title';
          setTouchControls(false);
          self.frontEl('death-overlay')?.classList.remove('show');
          self.frontEl('index-overlay')?.classList.remove('show');
          self.frontEl('settings-overlay')?.classList.remove('show');
          self.setTitleView('menu');""")
# back button
rep("""    if (this.screenState !== 'title') return;
    const bridge = (window as unknown as { NativeApp?: { exit(): void } }).NativeApp;""","""    if (this.screenState !== 'title') return;
    if (this.titleView === 'select' || this.titleView === 'loadout') {
      this.csBack();
      return;
    }
    const bridge = (window as unknown as { NativeApp?: { exit(): void } }).NativeApp;""")
# debug heroPick
rep("""        heroPick: () => ({ open: !!self.heroPickMode, idx: self.heroPickIdx, focus: (document.activeElement as HTMLElement | null)?.id ?? null }),""","""        heroPick: () => ({ open: self.screenState === 'title' && (self.titleView === 'select' || self.titleView === 'loadout'), idx: HERO_ORDER.indexOf(self.csHero), focus: `btn-hero-${self.csHero}`, view: self.titleView }),
        v040: () => ({ view: self.titleView, screen: self.screenState, mode: self.mode, csHero: self.csHero, csMode: self.csMode, csRow: self.csRow, skinCur: { ...self.csSkinCur }, altCur: { ...self.csAltCur },
          panel: { name: document.getElementById('cs-name')?.textContent ?? '', abil: document.getElementById('cs-abil')?.textContent ?? '', story: document.getElementById('cs-story')?.textContent ?? '', loadoutShown: document.getElementById('hero-overlay')?.classList.contains('loadout') ?? false, shown: document.getElementById('hero-overlay')?.classList.contains('show') ?? false, skins: document.getElementById('cs-skins')?.textContent ?? '', alts: document.getElementById('cs-alts')?.textContent ?? '' },
          intro: document.getElementById('intro-overlay')?.classList.contains('show') ?? false, menu: document.getElementById('title-overlay')?.classList.contains('show') ?? false, index: document.getElementById('index-overlay')?.classList.contains('show') ?? false, indexText: document.getElementById('index-overlay')?.textContent ?? '',
          stage: self.csStage?.group.visible ?? false, death: self.deathInfo, deathShown: document.getElementById('death-overlay')?.classList.contains('show') ?? false, deathText: document.getElementById('death-overlay')?.textContent ?? '', deathExits: self.deathExits,
          runStats: { ...self.runStats }, lastHitBy: self.lastHitBy, log: { ...self.v040, launches: [...self.v040.launches] }, equipped: { sw: self.equippedSkin('swordsman').id, gs: self.equippedSkin('gunslinger').id, alt: self.equippedAlt(self.player.hero).id }, altOn: self.altEquipped(),
          palette: (() => { let c = ''; self.player.model.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshToonMaterial | undefined; if (!c && m && (m.name === 'Mat_HuekeeperPalette' || (o.name === 'jack_coat'))) c = '#' + m.color.getHexString(); }); return c; })() }),
        setDeathSplash: (on: boolean) => { self.deathSplashOn = on; },
        setDeathGrace: (on: boolean) => { self.v040.noGrace = !on; },
        showIntro: () => { self.screenState = 'title'; self.setTitleView('intro'); },
        setSkinPick: (h: HeroId, id: string) => Game3D.savePick(`chromawake.skin.${h}`, id),""")
s=s.replace("  private heroPickEl: HTMLElement | null = null;\n  private heroPickMode: 'islands' | 'arena' | null = null;\n  private heroPickIdx = 0;\n","")
open(p,'w').write(s)
print('ok')
