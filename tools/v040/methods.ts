
  // ================================================================================================ v0.4.0 FRONT END
  /** Title sub-view: intro splash -> main menu -> reflecting-pool character select -> loadout. */
  private titleView: 'intro' | 'menu' | 'select' | 'loadout' = 'intro';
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
    return ALT_ABILITY_EQUIPPED && this.equippedAlt(this.player.hero).id === ALT_ABILITIES[this.player.hero].id;
  }

  private resetRunStats(): void {
    this.runStats = { kills: 0, bosses: 0, dmg: 0, dist: 0, time: 0, deepest: 0, tinted: 0, lastX: NaN, lastZ: NaN, trackT: 0 };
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
    }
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

  private setTitleView(v: 'intro' | 'menu' | 'select' | 'loadout'): void {
    this.titleView = v;
    const inSel = v === 'select' || v === 'loadout';
    this.frontEl('intro-overlay')?.classList.toggle('show', v === 'intro');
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
    const sv = loadIslandSave();
    const body = this.frontEl('index-body');
    if (body) {
      const rows: [string, string, boolean][] = [
        ['HEROES', `${HERO_ORDER.length} / ${HERO_ORDER.length}`, false],
        ['RUNS PLAYED', `${sv.runs ?? 0}`, false],
        ['DEEPEST ISLAND', `${sv.bestIsland ?? 0}`, false],
        ['TINTED BEST', `+${sv.tintedBest ?? 0}`, false],
        ['MASTERPIECES', `${sv.masterpieceCount ?? 0}`, false],
        ['META XP BANKED', `${sv.metaXp ?? 0}`, false],
        ['ITEMS', `? / ${ITEMS.length}`, true],
        ['BOSSES', `? / ${Object.keys(BOSSES).length}`, true],
        ['SKINS', `${HERO_ORDER.reduce((a, h) => a + SKINS[h].filter((s) => !s.locked).length, 0)} / ${HERO_ORDER.reduce((a, h) => a + SKINS[h].length, 0)}`, false],
        ['ALT ABILITIES', `${HERO_ORDER.reduce((a, h) => a + ALTS[h].filter((s) => !s.locked).length, 0)} / ${HERO_ORDER.reduce((a, h) => a + ALTS[h].length, 0)}`, false],
      ];
      body.innerHTML = rows.map(([k, v, l]) => `<div class="ix${l ? ' locked' : ''}">${k}<b>${l ? '🔒 ' : ''}${v}</b></div>`).join('');
    }
    this.frontEl('index-overlay')?.classList.add('show');
    this.frontEl('btn-index-back')?.focus();
    this.v040.indexOpens++;
  }

  private closeSub(id: string, focus: string): void {
    this.frontEl(id)?.classList.remove('show');
    soundManager.play('ui_click', 0.6);
    this.frontEl(focus)?.focus();
  }

  private syncSettingsLabels(): void {
    const s = this.frontEl('btn-set-sound');
    if (s) s.textContent = `SOUND: ${soundManager.getDebugInfo().muted ? 'OFF' : 'ON'}`;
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
    on('btn-islands', () => this.onMenuIslands());
    on('btn-islands-new', () => this.onMenuIslandsNew());
    on('btn-index', () => this.openIndex());
    on('btn-index-back', () => this.closeSub('index-overlay', 'btn-index'));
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
      this.csMsg = `${skin.locked ? skin.name : alt.name} IS LOCKED — UNLOCK IN META / INDEX`;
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
