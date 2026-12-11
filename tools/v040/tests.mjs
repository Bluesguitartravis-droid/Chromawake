if (!SKIP_PAD && (V040_ONLY || (!ROOM_ONLY && !ISLANDS_ONLY && !V030_ONLY && !GFX_ONLY && !V034_ONLY && !V035_ONLY && !V036_ONLY && !V037_ONLY && !V038_ONLY && !V039_ONLY && !V0311_ONLY))) {
  // ------------------------------------------------------------------------------------------------ v0.4.0 FRONT END / CHARACTER SELECT / DEATH
  const D = (f, a) => page.evaluate(f, a);
  const frames = () => D(() => window.game.debug.frames());
  const waitFrames = async (n) => { const f0 = await frames(); const t0 = Date.now(); while (Date.now() - t0 < 15000 && (await frames()) < f0 + n) await sleep(40); };
  const padPress = async (i, ms = 250) => { const f0 = await frames(); await D((i) => window.__btn(i, true), i); const t0 = Date.now(); while (Date.now() - t0 < 10000) { await sleep(40); if (Date.now() - t0 >= ms && (await frames()) >= f0 + 2) break; } await D((i) => window.__btn(i, false), i); await waitFrames(2); await sleep(120); };
  const V = () => D(() => window.game.debug.v040());
  await page.setViewport({ width: 1280, height: 720 });
  await D(() => { const d = window.game.debug; d.toTitle(); d.resetIslands(); d.setHero('swordsman'); d.setSkinPick('swordsman', 'vermilion'); d.setSkinPick('gunslinger', 'cobalt'); d.showIntro(); document.activeElement?.blur?.(); }); await sleep(700);
  // ---- 1. intro -> menu -> index ----
  const i0 = await V();
  await padPress(0); await sleep(400);
  const i1 = await V();
  const menuBtns = await D(() => [...document.querySelectorAll('#title-overlay button')].filter((b) => b.offsetParent !== null).map((b) => b.id));
  check('v0.4.0 intro: boots / returns to the intro (CHROMAWAKE, press any button); A enters the main menu', i0.intro && !i0.menu && i0.view === 'intro' && i1.menu && !i1.intro && i1.view === 'menu', JSON.stringify({ i0: [i0.view, i0.intro, i0.menu], i1: [i1.view, i1.intro, i1.menu] }));
  check('v0.4.0 menu: ISLANDS (first), ARENA, INDEX, SETTINGS and TEST ROOM are on the main menu', menuBtns[0] === 'btn-islands' && ['btn-start', 'btn-index', 'btn-settings', 'btn-testroom'].every((b) => menuBtns.includes(b)), JSON.stringify(menuBtns));
  for (let k = 0; k < 8 && (await D(() => document.activeElement?.id)) !== 'btn-index'; k++) await padPress(13);
  await sleep(300); await page.screenshot({ path: `${OUT}/v040_main_menu_1280x720.png` });
  await padPress(0); await sleep(400);
  const ix = await V();
  await padPress(1); await sleep(400);
  const ix2 = await V(); const ixFocus = await D(() => document.activeElement?.id);
  check('v0.4.0 menu: D-pad to INDEX + A opens the Index preview (counts + "Coming in the next update"), B closes it back to the menu', ix.index && /Coming in the next update/.test(ix.indexText) && /RUNS PLAYED/.test(ix.indexText) && !ix2.index && ix2.menu && ixFocus === 'btn-index', JSON.stringify({ ix: ix.index, ix2: ix2.index, ixFocus }));
  // settings quick access
  const st = await D(() => { document.getElementById('btn-settings').click(); const open = document.getElementById('settings-overlay').classList.contains('show'); const labels = [...document.querySelectorAll('#settings-overlay button')].map((b) => b.textContent); document.getElementById('btn-settings-back').click(); return { open, labels, closed: !document.getElementById('settings-overlay').classList.contains('show') }; });
  check('v0.4.0 menu: SETTINGS has SOUND / QUALITY / PAINTERLY / RESET ALL SAVE DATA / BACK', st.open && st.closed && st.labels.some((l) => /SOUND/.test(l)) && st.labels.some((l) => /QUALITY/.test(l)) && st.labels.some((l) => /RESET ALL SAVE DATA/.test(l)), JSON.stringify(st));
  // ---- 2. character select ----
  await D(() => document.getElementById('btn-start').focus()); await padPress(0); await sleep(800);
  const c0 = await V();
  await page.screenshot({ path: `${OUT}/v040_char_select_swordsman_1280x720.png` });
  await padPress(15); await sleep(900);
  const c1 = await V();
  await page.screenshot({ path: `${OUT}/v040_char_select_jack_1280x720.png` });
  await page.setViewport({ width: 720, height: 720 }); await sleep(1200); await page.screenshot({ path: `${OUT}/v040_char_select_720x720.png` });
  const fit720 = await D(() => { const r = document.querySelector('.cs-panel').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: innerWidth, h: innerHeight }; });
  await page.setViewport({ width: 480, height: 480 }); await sleep(1000); await page.screenshot({ path: `${OUT}/v040_char_select_480x480.png` });
  const fit480 = await D(() => { const r = document.querySelector('.cs-panel').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: innerWidth, h: innerHeight }; });
  await page.setViewport({ width: 1280, height: 720 }); await sleep(600);
  await padPress(14); await sleep(300); const c2 = await V();
  check('v0.4.0 select: ARENA opens the reflecting-pool character select (3D stage on, Huekeeper focused, abilities + backstory shown)', c0.view === 'select' && c0.stage && c0.panel.shown && c0.csMode === 'arena' && c0.csHero === 'swordsman' && c0.panel.name === 'THE HUEKEEPER' && /HUNTING STROKE/.test(c0.panel.abil) && /PRIMARY/.test(c0.panel.abil) && /MOBILITY/.test(c0.panel.abil) && /PASSIVE/.test(c0.panel.abil) && c0.panel.story.length > 80, JSON.stringify({ view: c0.view, stage: c0.stage, name: c0.panel.name }));
  check('v0.4.0 select: D-pad right focuses SPLATTER JACK and the panel updates (name, RAPID FIRE, his backstory); left goes back', c1.csHero === 'gunslinger' && c1.panel.name === 'SPLATTER JACK' && /RAPID FIRE/.test(c1.panel.abil) && /ROLL/.test(c1.panel.abil) && c1.panel.story !== c0.panel.story && c2.csHero === 'swordsman', JSON.stringify({ c1: c1.panel.name, c2: c2.csHero }));
  check('v0.4.0 select: the panel fits on 720x720 and 480x480 (bottom panel inside the screen)', [fit720, fit480].every((f) => f.top >= 0 && f.bottom <= f.h && f.left >= 0 && f.right <= f.w), JSON.stringify({ fit720, fit480 }));
  // loadout
  await padPress(15); await padPress(0); await sleep(400);
  const l0 = await V();
  await padPress(15); await sleep(300); const l1 = await V();
  await padPress(13); await padPress(15); await sleep(200); const l2 = await V();
  await padPress(0); await sleep(300); const l3 = await V();
  await padPress(14); await sleep(200);
  await padPress(0); await sleep(1200);
  const l4 = await V();
  check('v0.4.0 loadout: A on a hero opens the Skin + Alt Ability step (default + unlocked + locked preview skins; default alt + locked slot)', l0.view === 'loadout' && l0.panel.loadoutShown && /COBALT/.test(l0.panel.skins) && /SANGUINE/.test(l0.panel.skins) && /OIL SLICK/.test(l0.panel.skins) && /RAPID FIRE/.test(l0.panel.alts) && /PIGMENT GRENADE/.test(l0.panel.alts), JSON.stringify({ view: l0.view, skins: l0.panel.skins, alts: l0.panel.alts }));
  check('v0.4.0 loadout: right picks SANGUINE; a locked alt cannot start the run (stays on the loadout)', l1.skinCur.gunslinger === 1 && l2.csRow === 1 && l2.altCur.gunslinger === 1 && l3.view === 'loadout' && l3.screen === 'title', JSON.stringify({ l1: l1.skinCur, l2: [l2.csRow, l2.altCur], l3: [l3.view, l3.screen] }));
  check('v0.4.0 loadout: A launches the Arena as SPLATTER JACK with the SANGUINE skin on his 3D body and RAPID FIRE equipped (ALT_ABILITY_EQUIPPED gate on)', l4.screen === 'playing' && l4.mode === 'arena' && l4.log.launches.at(-1) === 'arena:gunslinger:sanguine:rapid_fire' && l4.palette === '#a8262f' && l4.altOn && l4.equipped.gs === 'sanguine', JSON.stringify({ screen: l4.screen, mode: l4.mode, launch: l4.log.launches.at(-1), palette: l4.palette, altOn: l4.altOn }));
  // B steps back: loadout -> select -> menu; then ISLANDS launches the swordsman
  await D(() => { const d = window.game.debug; d.toTitle(); d.resetIslands(); document.getElementById('btn-islands').focus(); }); await sleep(400);
  await padPress(0); await sleep(500); const b0 = await V();
  await padPress(0); await sleep(300); const b1 = await V();
  await padPress(1); await sleep(300); const b2 = await V();
  await padPress(1); await sleep(400); const b3 = await V();
  await D(() => document.getElementById('btn-islands').focus()); await padPress(0); await sleep(500);
  if ((await V()).csHero !== 'swordsman') await padPress(14);
  await padPress(0); await sleep(300); await padPress(0); await sleep(1500);
  const b4 = await V();
  check('v0.4.0 select: ISLANDS (no saved run) opens character select; B goes back a step each press (loadout -> select -> menu)', b0.view === 'select' && b0.csMode === 'islands' && b1.view === 'loadout' && b2.view === 'select' && b3.view === 'menu' && b3.menu && !b3.stage, JSON.stringify([b0.view, b1.view, b2.view, b3.view]));
  check('v0.4.0 select: A, A launches ISLANDS as the Huekeeper (default VERMILION skin keeps his palette)', b4.screen === 'playing' && b4.mode === 'islands' && b4.log.launches.at(-1) === 'islands:swordsman:vermilion:homing_dash' && b4.palette === '#ffffff', JSON.stringify({ screen: b4.screen, mode: b4.mode, launch: b4.log.launches.at(-1), palette: b4.palette }));
  // continue indicator
  const cont = await D(() => { const g = window.game, d = g.debug; d.setBanked(40); g.sim(0.1); d.toTitle(); return { sub: document.getElementById('islands-sub').textContent, newBtn: document.getElementById('btn-islands-new').style.display !== 'none' }; });
  check('v0.4.0 menu: a mid-run Islands save shows CONTINUE RUN on ISLANDS plus a NEW ISLANDS RUN option', /CONTINUE RUN/.test(cont.sub) && cont.newBtn, JSON.stringify(cont));
  // ---- 3. death by an enemy (islands) ----
  const ISL = `(() => { const g = window.game, d = g.debug; d.toTitle(); d.setHero('swordsman'); d.resetIslands(); d.loadIslands(1337); d.resetV037Save(); d.islandSpawns(false); d.setGod(true); d.setDeathSplash(true); d.setDeathGrace(true); g.sim(0.2); })()`;
  const run = await D((s) => { eval(s); const g = window.game, d = g.debug; d.teleportIsland(3); g.sim(0.3);
    // walk ~4 s to the right (real movement)
    window.__axes([1, 0, 0, 0]); for (let k = 0; k < 80; k++) g.sim(1 / 20); window.__axes([0, 0, 0, 0]);
    d.giveItem('glint_lens', 2); d.giveItem('madder_stain', 1);
    for (let k = 0; k < 4; k++) { d.spawnEnemy('ash_porter', d.getIslandState().px + 2, d.getIslandState().pz); d.killWhere({}); g.sim(0.05); }
    d.spawnEnemy('dock_capstan', d.getIslandState().px + 2, d.getIslandState().pz); const e = d.enemies().at(-1); e && d.killWhere({}); g.sim(0.1);
    d.setBanked(37); g.sim(0.3);
    const before = d.v040().runStats;
    const res = d.killHeroBy('dock_capstan', { boss: 'charger' }); g.sim(3); const after = d.v040(); return { before, res, after }; }, ISL);
  await sleep(600);
  // the splash must not auto-dismiss (real-time wait as well)
  await sleep(2500);
  const stay = await V();
  await page.screenshot({ path: `${OUT}/v040_death_splash_1280x720.png` });
  const dd = run.after.death;
  check('v0.4.0 death (enemy): HP 0 opens the Death Splash with the killer named ("Slain by THE PALETTE KNIFE")', run.after.screen === 'dead' && run.after.deathShown && dd && dd.cause === 'Slain by THE PALETTE KNIFE' && /Slain by/.test(run.after.deathText), JSON.stringify({ screen: run.after.screen, cause: dd && dd.cause }));
  check('v0.4.0 death: run stats are real and non-zero (kills, bosses, damage dealt, distance, combo, time, items) and +Meta XP is shown', dd && dd.stats.kills >= 5 && dd.stats.bosses >= 0 && dd.stats.damage > 0 && dd.stats.distance > 3 && dd.stats.combo > 0 && dd.stats.timeSecs > 0 && dd.stats.items === 3 && dd.meta === 37 && /\+37 META XP/.test(run.after.deathText) && /DAMAGE DEALT/.test(run.after.deathText) && /DISTANCE/.test(run.after.deathText) && /GLINT|Glint|glint/i.test(run.after.deathText), JSON.stringify(dd && dd.stats) + ' meta ' + (dd && dd.meta));
  check('v0.4.0 death: the splash stays up (3 s sim + ~3 s real time) until EXIT; the run is already reset (no upgrades / items / banked XP left, meta XP banked)', stay.screen === 'dead' && stay.deathShown && stay.deathExits === 0, JSON.stringify({ screen: stay.screen, shown: stay.deathShown }));
  const rs = await D(() => { const v = window.game.debug.v0311(); return { save: v.save, stored: JSON.parse(v.stored || '{}') }; });
  check('v0.4.0 death: no active-run state survives in the save (upgrades 0, items 0, banked 0, home 0, TINTED 0; metaXp += banked)', rs.save.banked === 0 && rs.save.items === 0 && rs.save.homeIndex === 0 && rs.save.tinted === 0 && Object.values(rs.save.upgrades).every((x) => x === 0) && rs.save.metaXp >= 37, JSON.stringify(rs.save));
  await padPress(0); await sleep(700);
  const ex = await V();
  check('v0.4.0 death: A on EXIT returns to Character Select (Islands mode), splash closed', ex.view === 'select' && ex.screen === 'title' && !ex.deathShown && ex.csMode === 'islands' && ex.deathExits === 1 && ex.stage, JSON.stringify({ view: ex.view, screen: ex.screen, mode: ex.csMode }));
  // ---- 4. void fall ----
  const vf = await D((s) => { eval(s); const g = window.game, d = g.debug; d.teleportIsland(2); g.sim(0.3); d.voidFall(); g.sim(0.2); g.sim(0.2); return d.v040(); }, ISL);
  check('v0.4.0 death (void): a fall at <= 10 HP is fatal: "Fell into the Void" on the splash', vf.screen === 'dead' && vf.deathShown && vf.death && vf.death.cause === 'Fell into the Void' && /Fell into the Void/.test(vf.deathText), JSON.stringify({ screen: vf.screen, cause: vf.death && vf.death.cause }));
  await D(() => { window.game.debug.setDeathGrace(false); document.getElementById('btn-death-exit').click(); }); await sleep(300);
  const vfx = await V();
  check('v0.4.0 death (void): clicking EXIT goes to Character Select', vfx.view === 'select' && !vfx.deathShown, JSON.stringify({ view: vfx.view }));
  // ---- 5. arena death (Gilded elite) ----
  const ar = await D(() => { const g = window.game, d = g.debug; d.toTitle(); d.setHero('gunslinger'); g.startGame(); d.holdWave(true); d.clearEnemies(); d.setDeathSplash(true); g.sim(0.3); d.spawnEnemy('ash_porter', 3, 0); d.killWhere({}); g.sim(0.1); d.killHeroBy('ash_porter', { elite: true }); g.sim(1); return d.v040(); });
  check('v0.4.0 death (arena): Arena deaths use the same splash ("Slain by Gilded Ash Porter", WAVE reached)', ar.screen === 'dead' && ar.death && ar.death.cause === 'Slain by Gilded Ash Porter' && /WAVE/.test(ar.death.stats.deepest) && ar.death.stats.kills >= 1, JSON.stringify({ screen: ar.screen, death: ar.death && { cause: ar.death.cause, st: ar.death.stats } }));
  await D(() => document.getElementById('btn-death-exit').click()); await sleep(300);
  const arx = await V();
  check('v0.4.0 death (arena): EXIT returns to Character Select in Arena mode; B then goes to the main menu', arx.view === 'select' && arx.csMode === 'arena', JSON.stringify({ view: arx.view, mode: arx.csMode }));
  await padPress(1); await sleep(300); const arm = await V();
  check('v0.4.0 death (arena): B from that select returns to the main menu', arm.view === 'menu' && arm.menu, JSON.stringify({ view: arm.view }));
  // ---- 6. draw calls (Low) ----
  const draws = await D(() => { const g = window.game, d = g.debug; d.setDeathGrace(true); d.setDecorQuality('low'); const out = {};
    const islands = () => { d.toTitle(); d.setHero('swordsman'); d.resetIslands(); d.loadIslands(1337); d.islandSpawns(false); d.setGod(true); d.teleportIsland(4); g.sim(0.4); g.sim(1 / 60); return d.render().calls; };
    const arena = () => { d.toTitle(); d.setHero('swordsman'); g.startGame(); d.holdWave(true); d.clearEnemies(); d.spawnEnemy('ash_porter', 4, 2); d.spawnEnemy('ash_porter', 5, -2); g.sim(0.3); g.sim(1 / 60); return d.render().calls; };
    out.islands = islands(); out.arena = arena();
    d.stageInScene(false); out.islandsNoStage = islands(); out.arenaNoStage = arena(); d.stageInScene(true);
    d.toTitle(); d.openHeroPick('islands'); g.sim(0.5); g.sim(1 / 60); out.select = d.render().calls; d.toTitle(); g.sim(0.2); g.sim(1 / 60); out.menu = d.render().calls;
    d.holdWave(false); d.setDecorQuality('high'); d.setGod(false); d.setHero('swordsman'); return out; });
  console.log(`INFO  v0.4.0 Low draw calls: ${JSON.stringify(draws)}`);
  check('v0.4.0 perf (Low): in-game draw calls are identical with or without the character-select stage in the scene (islands + arena), and the pool scene stays <= 80 draws', draws.islands === draws.islandsNoStage && draws.arena === draws.arenaNoStage && draws.select <= 80, JSON.stringify(draws));
  await D(() => { const d = window.game.debug; d.setDeathSplash(false); d.setSkinPick('gunslinger', 'cobalt'); d.toTitle(); d.resetIslands(); d.setHero('swordsman'); });
}
