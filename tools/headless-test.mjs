// Headless smoke + fake-gamepad test. Usage: node tools/headless-test.mjs [--root DIR] [--out DIR]
// Serves DIR (default repo root) on a random local port, drives Chrome (software WebGL) via puppeteer-core.
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const ROOT = path.resolve(arg('--root', '.'));
const OUT = path.resolve(arg('--out', 'evidence'));
const SKIP_PAD = process.argv.includes('--no-pad');
const ROOM_ONLY = process.argv.includes('--room-only');
const LIFE_ONLY = process.argv.includes('--life-only'); // dev: run only the v0.2.6 island-life checks
const ISLANDS_ONLY = process.argv.includes('--islands-only') || LIFE_ONLY; // dev: run only the ISLANDS checks // dev: skip the arena section, run only the test-room checks
fs.mkdirSync(OUT, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.json': 'application/json', '.glb': 'model/gltf-binary', '.ttf': 'font/ttf' };
const server = http.createServer((q, r) => {
  let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html';
  fs.readFile(f, (e, d) => e ? (r.writeHead(404), r.end()) : (r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }), r.end(d)));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = []; const check = (name, ok, info = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${info}`); };

const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 720 });
const errors = []; const origins = new Set();
page.on('pageerror', (e) => errors.push(e.message)); page.on('request', (r) => origins.add(new URL(r.url()).origin));
if (!SKIP_PAD) await page.evaluateOnNewDocument(() => {
  // Fake standard-mapping pad with a recording rumble actuator.
  window.__rumble = []; window.__exit = 0; window.NativeApp = { exit() { window.__exit++; } };
  const pad = { id: 'fake', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    vibrationActuator: { playEffect: (t, p) => { window.__rumble.push({ t, ...p }); return Promise.resolve('complete'); } } };
  window.__pad = pad; navigator.getGamepads = () => [pad, null, null, null];
  window.__btn = (i, on) => { pad.buttons[i] = { pressed: on, touched: on, value: on ? 1 : 0 }; };
  window.__axes = (a) => { pad.axes = a; };
});
await page.goto(base + '/index.html'); await sleep(6000);
await page.screenshot({ path: `${OUT}/title.png` });
check('boots without page errors', errors.length === 0, errors.join('|'));
check('fully offline (only local origin requested)', origins.size === 1 && origins.has(base), [...origins].join(','));

if (SKIP_PAD) {
  await page.click('#btn-start'); await sleep(3000);
  await page.keyboard.down('ArrowRight'); await sleep(1500); await page.keyboard.up('ArrowRight'); await sleep(5000);
  await page.screenshot({ path: `${OUT}/play.png` });
} else if (!ROOM_ONLY && !ISLANDS_ONLY) {
  const press = async (i, ms = 400) => { await page.evaluate((i) => window.__btn(i, true), i); await sleep(ms); await page.evaluate((i) => window.__btn(i, false), i); await sleep(150); };
  const st = () => page.evaluate(() => window.game.state);
  // Android Back on the title: first press only toasts, second within 2 s exits via the wrapper bridge.
  await page.evaluate(() => window.dispatchEvent(new Event('chromawake-back'))); await sleep(200);
  check('title Back #1 does not exit, shows toast', (await page.evaluate(() => window.__exit)) === 0 && await page.evaluate(() => [...document.querySelectorAll('div')].some((d) => d.textContent === 'Press Back again to exit' && d.style.display === 'block')));
  await page.evaluate(() => window.dispatchEvent(new Event('chromawake-back'))); await sleep(200);
  check('title Back #2 within 2s exits', (await page.evaluate(() => window.__exit)) === 1);
  // ISLANDS is now the first/default title option, so walk the D-pad to ARENA (#btn-start) before pressing A.
  for (let i = 0; i < 4 && (await page.evaluate(() => document.activeElement?.id)) !== 'btn-start'; i++) { await press(13, 200); await sleep(250); }
  await press(0, 250); await sleep(500);
  check('pad A starts game from title', (await st()).screen === 'playing' && (await page.evaluate(() => window.game.debug.room().mode)) === 'arena');
  // ---- Charged dash ----
  await page.evaluate(() => { window.game.debug.holdWave(true); window.game.debug.clearEnemies(); window.game.debug.setHp(5); window.game.debug.teleportPlayer(-4, 0); });
  await sleep(800);
  // (1) real-time visuals: hold Shift with the real keyboard, screenshot the growing ground arrow, then release.
  await page.evaluate(() => window.game.debug.setDashAim(1, 0));
  await page.keyboard.down('ShiftLeft'); await sleep(1500);
  const dPart = await page.evaluate(() => window.game.debug.dash());
  await page.screenshot({ path: `${OUT}/dash_charge_partial.png` });
  await sleep(3500);
  const dFull = await page.evaluate(() => window.game.debug.dash());
  await page.screenshot({ path: `${OUT}/dash_charge_full.png` });
  await page.keyboard.up('ShiftLeft'); await sleep(900);
  check('holding Shift charges (indicator state rises to 1)', dPart.charging && dPart.charge > 0 && dFull.charge === 1, `${dPart.charge} -> ${dFull.charge}`);
  const afterHold = await page.evaluate(() => window.game.debug.dash());
  check('releasing a held dash fires a charged (long) dash', afterHold.lastPlanned > 8, `planned ${afterHold.lastPlanned}`);
  // (2) pad LT hold also charges (button 6) and rumbles with rising strength.
  await page.evaluate(() => { window.game.debug.clearDashAim(); window.game.debug.teleportPlayer(0, 0); window.__rumble.length = 0; });
  await sleep(1200);
  await page.evaluate(() => window.__btn(6, true)); await sleep(1800);
  const padCharge = await page.evaluate(() => ({ d: window.game.debug.dash(), r: window.__rumble.filter((x) => x.duration === 70).map((x) => x.strongMagnitude) }));
  await page.evaluate(() => window.__btn(6, false)); await sleep(600);
  check('pad LT hold charges and rumbles rising', padCharge.d.charging && padCharge.d.charge > 0 && padCharge.r.length >= 2 && padCharge.r[padCharge.r.length - 1] > padCharge.r[0], JSON.stringify({ c: padCharge.d.charge, r: padCharge.r.slice(0, 6) }));

  // (3) deterministic distance tests: synthetic key events + game.sim() inside one JS task (no real-time frame noise).
  const dashRun = (holdSec, pre = '') => page.evaluate(([holdSec]) => {
    const g = window.game; g.debug.holdWave(true); g.debug.clearEnemies(); g.debug.setHp(5);
    g.sim(1.0); g.debug.teleportPlayer(-4, 0); g.debug.setDashAim(1, 0); g.sim(0.05); // finish any dash in flight BEFORE teleporting
    const key = (t) => window.dispatchEvent(new KeyboardEvent(t, { code: 'ShiftLeft', key: 'Shift' }));
    key('keydown'); g.sim(holdSec); key('keyup'); g.sim(0.7);
    return g.debug.dash();
  }, [holdSec]);
  const tap = await dashRun(0.1);
  const BASE = 4.5, FULLD = 9.5;
  check('tap (<=150ms) gives the base distance', Math.abs(tap.lastPlanned - BASE) < 0.01 && Math.abs(tap.lastTraveled - BASE) < 0.05, `planned ${tap.lastPlanned} traveled ${tap.lastTraveled}`);
  const mid = await dashRun(0.375);
  check('half hold gives an intermediate distance', mid.lastPlanned > BASE + 1 && mid.lastPlanned < FULLD - 1 && Math.abs(mid.lastTraveled - mid.lastPlanned) < 0.05, `planned ${mid.lastPlanned} traveled ${mid.lastTraveled}`);
  const full = await dashRun(0.8);
  check('full hold gives a longer distance', full.lastPlanned > tap.lastPlanned + 4 && Math.abs(full.lastPlanned - FULLD) < 0.01 && Math.abs(full.lastTraveled - FULLD) < 0.05, `planned ${full.lastPlanned} traveled ${full.lastTraveled}`);

  // (4) dash kill resets cooldown; a non-killing charged dash hit does not.
  const killRun = (hp) => page.evaluate(([hp]) => {
    const g = window.game; g.debug.holdWave(true); g.debug.clearEnemies(); g.debug.setHp(5);
    g.sim(1.0); g.debug.teleportPlayer(-4, 0); g.debug.setDashAim(1, 0); g.sim(0.05); // finish any dash in flight BEFORE teleporting
    const key = (t) => window.dispatchEvent(new KeyboardEvent(t, { code: 'ShiftLeft', key: 'Shift' }));
    key('keydown'); g.sim(0.8); // fully charged
    g.debug.spawnEnemy('ash_porter', 1, 0);
    const e = g.debug.enemies()[0]; g.debug.setEnemyHp(e.id, hp);
    const resetsBefore = g.debug.dash().killResets; const hp0 = hp;
    key('keyup');
    let out = null;
    for (let i = 0; i < 120 && !out; i++) {
      g.sim(1 / 60);
      const cur = g.debug.enemies().find((q) => q.id === e.id);
      if (!cur || cur.hp < hp0) out = { dead: !cur, cooldown: g.debug.dash().cooldown, dashing: g.debug.dash().dashing, resets: g.debug.dash().killResets - resetsBefore, hpNow: cur ? cur.hp : 0 };
    }
    return out || { fail: true, dash: g.debug.dash(), enemies: g.debug.enemies(), screen: g.state.screen, px: g.state.player.x, hp: g.state.player.hp };
  }, [hp]);
  const ctl = await killRun(64);
  check('control: charged dash hit that does not kill leaves cooldown running', ctl && !ctl.dead && ctl.cooldown > 0 && ctl.resets === 0, JSON.stringify(ctl));
  const kill = await killRun(1);
  check('dash kill resets the cooldown immediately (mid-dash)', kill && kill.dead && kill.cooldown === 0 && kill.dashing && kill.resets === 1, JSON.stringify(kill));

  // (5) boons: cooldown boon shortens cooldown; charge boon speeds charge (floored); distance boon never beats the hard cap.
  const cd0 = (await dashRun(0.1)).lastCooldownApplied;
  await page.evaluate(() => window.game.debug.grantBoon('ebb_rhythm'));
  const cd1 = (await dashRun(0.1)).lastCooldownApplied;
  await page.evaluate(() => { window.game.debug.grantBoon('ebb_rhythm'); window.game.debug.grantBoon('ebb_rhythm'); window.game.debug.grantBoon('ebb_rhythm'); window.game.debug.grantBoon('ebb_rhythm'); });
  const cd2 = (await dashRun(0.1)).lastCooldownApplied;
  check('cooldown boon shortens the dash cooldown (with a floor)', cd1 < cd0 && cd2 < cd1 && cd2 >= 0.44 * 0.4 - 1e-3, `${cd0} -> ${cd1} -> ${cd2}`);
  const t0 = (await page.evaluate(() => window.game.debug.dash())).chargeTimeFull;
  await page.evaluate(() => { for (let i = 0; i < 6; i++) window.game.debug.grantBoon('rising_tide'); });
  const t1 = (await page.evaluate(() => window.game.debug.dash())).chargeTimeFull;
  check('charge boon shortens full-charge time (with a floor)', t1 < t0 && t1 >= 0.3 - 1e-3, `${t0} -> ${t1}`);
  await page.evaluate(() => { for (let i = 0; i < 6; i++) window.game.debug.grantBoon('far_shore'); });
  const capped = await dashRun(0.8);
  check('distance upgrades never exceed DASH_MAX_DISTANCE', capped.maxDistance === 11 && capped.lastPlanned <= capped.maxDistance + 1e-6 && capped.lastTraveled <= capped.maxDistance + 0.05 && capped.lastPlanned > FULLD, `planned ${capped.lastPlanned} traveled ${capped.lastTraveled} cap ${capped.maxDistance}`);
  await page.evaluate(() => { window.game.debug.clearDashAim(); window.game.debug.setHp(5); window.game.debug.teleportPlayer(0, 0); });
  await page.screenshot({ path: `${OUT}/dash_after.png` });

  // Back during combat pauses, again resumes (never quits).
  await page.evaluate(() => window.dispatchEvent(new Event('chromawake-back'))); await sleep(300);
  check('Back in combat pauses', (await st()).paused === true && (await page.evaluate(() => window.__exit)) === 1);
  await page.evaluate(() => window.dispatchEvent(new Event('chromawake-back'))); await sleep(300);
  check('Back again resumes', (await st()).paused === false);
  // Diagnostics overlay: off by default; pad Select (index 8) and F3 toggle it; native Select event toggles once even with a pad edge.
  check('diagnostics overlay off by default', (await page.evaluate(() => window.game.debug.diag())).visible === false);
  await press(8, 400); await sleep(700);
  const d1 = await page.evaluate(() => window.game.debug.diag());
  check('pad Select (btn 8) shows overlay with fps/frame/draws/enemies/pad/haptics/audio', d1.visible && /fps \d+/.test(d1.text) && /worst/.test(d1.text) && /draw calls [1-9]\d* .*tris [1-9]\d*/.test(d1.text) && /enemies \d+/.test(d1.text) && /pad /.test(d1.text) && /haptics /.test(d1.text) && /base .*out /.test(d1.text), d1.text.replace(/\n/g, ' | '));
  await page.screenshot({ path: `${OUT}/diag_overlay.png` });
  await press(8, 400); await sleep(400);
  check('pad Select hides overlay', (await page.evaluate(() => window.game.debug.diag())).visible === false);
  await page.keyboard.press('F3'); await sleep(500);
  check('F3 shows overlay', (await page.evaluate(() => window.game.debug.diag())).visible === true);
  await page.keyboard.press('F3'); await sleep(500);
  check('F3 hides overlay', (await page.evaluate(() => window.game.debug.diag())).visible === false);
  await page.evaluate(() => window.dispatchEvent(new Event('chromawake-select'))); await sleep(400);
  check('native chromawake-select event toggles overlay', (await page.evaluate(() => window.game.debug.diag())).visible === true);
  await page.evaluate(() => { window.dispatchEvent(new Event('chromawake-select')); }); await sleep(100);
  await page.evaluate(() => { window.dispatchEvent(new Event('chromawake-select')); }); await sleep(400); // two within debounce -> one toggle
  check('double-delivered Select toggles once (debounced)', (await page.evaluate(() => window.game.debug.diag())).visible === false);
  const au = await page.evaluate(() => window.game.debug.audio());
  check('debug.audio() reports context info', au && typeof au.sampleRate === 'number' && typeof au.state === 'string', JSON.stringify(au));
  // movement with left stick (screen right => iso world +x,-z)
  await page.evaluate(() => { window.game.debug.holdWave(true); window.game.debug.clearEnemies(); window.game.debug.teleportPlayer(0, 0); });
  const p0 = (await st()).player;
  await page.evaluate(() => window.__axes([1, 0, 0, 0])); await sleep(1200); await page.evaluate(() => window.__axes([0, 0, 0, 0])); await sleep(400);
  const p1 = (await st()).player; check('left stick moves player', Math.hypot(p1.x - p0.x, p1.z - p0.z) > 2, `moved ${Math.hypot(p1.x - p0.x, p1.z - p0.z).toFixed(2)}`);
  await page.screenshot({ path: `${OUT}/pad_move.png` });

  // Aimed strike: enemy directly behind the player (outside the forward slash arc), right stick aims at it.
  const setup = async (ex, ez, facingStickAngle) => {
    await page.evaluate(() => { window.game.debug.clearEnemies(); window.game.debug.teleportPlayer(0, 0); window.__rumble.length = 0; });
    await page.evaluate(([x, z]) => window.game.debug.spawnEnemy('ash_porter', x, z), [ex, ez]);
  };
  const hpOf = (id) => page.evaluate((id) => (window.game.debug.enemies().find((e) => e.id === id) || { hp: -1 }).hp, null);
  const enemyNear = (x, z) => page.evaluate(([x, z]) => { const l = window.game.debug.enemies().sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z)); return l[0]; }, [x, z]);
  // Enemy placed directly BEHIND the player's current facing (outside the forward slash arc and the assist cone).
  const f = (await st()).player.facingAngle; const bx = -Math.sin(f) * 2.4, bz = -Math.cos(f) * 2.4;
  await setup(bx, bz);
  await page.evaluate(() => window.__axes([0, 0, 0, 0]));
  const before = await enemyNear(bx, bz);
  await press(2, 700); await sleep(300); // X strike, no aim stick => faces current facing, should MISS the rear enemy
  const afterMiss = (await page.evaluate(() => window.game.debug.enemies())).find((e) => e.id === before.id);
  const missed = afterMiss && afterMiss.hp === before.hp;
  check('control: strike with no aim does not hit enemy behind', missed, `hp ${before.hp}->${afterMiss?.hp}`);

  await sleep(900); // let cooldown clear
  const f2 = (await st()).player.facingAngle; const cx = -Math.sin(f2) * 2.4, cz = -Math.cos(f2) * 2.4;
  await setup(cx, cz);
  const before2 = await enemyNear(cx, cz);
  const wx = cx / 2.4, wz = cz / 2.4; // world aim dir -> screen stick (inverse of stickToWorld)
  await page.evaluate(([sx, sy]) => window.__axes([0, 0, sx, sy]), [(wx - wz) * Math.SQRT1_2, (wx + wz) * Math.SQRT1_2]);
  await sleep(400); // let the aim stick register under software rendering
  await page.evaluate(() => window.__btn(2, true)); // hold X until the enemy is hit (or 3.5 s), instead of a fixed short press
  for (let i = 0; i < 35; i++) { const e = (await page.evaluate(() => window.game.debug.enemies())).find((q) => q.id === before2.id); if (!e || e.hp < before2.hp) break; await sleep(100); }
  await page.evaluate(() => window.__btn(2, false)); await sleep(250);
  await page.screenshot({ path: `${OUT}/pad_aimed_strike.png` });
  const afterHit = (await page.evaluate(() => window.game.debug.enemies())).find((e) => e.id === before2.id);
  const hit = !afterHit || afterHit.hp < before2.hp;
  check('right-stick aimed strike hits enemy behind', hit, `hp ${before2.hp}->${afterHit?.hp ?? 'dead'}`);
  const rum = await page.evaluate(() => window.__rumble.slice());
  check('rumble fired on hit (dual-rumble)', rum.some((r) => r.t === 'dual-rumble' && r.duration > 0), JSON.stringify(rum.slice(0, 2)));

  // Haptics: with a (fake) NativeHaptics bridge present, rumble must use it even though the pad exposes an actuator stub.
  const hb = await page.evaluate(() => window.game.debug.haptics());
  check('no bridge => actuator path used', hb.lastPath === 'actuator' && hb.actuatorFired > 0 && hb.nativeFired === 0, JSON.stringify(hb));
  await page.evaluate(() => { window.__native = []; window.__rumble.length = 0; window.NativeHaptics = { vibrate: (ms, amp) => window.__native.push({ ms, amp }) }; });
  await sleep(900);
  await page.evaluate(() => window.__axes([0, 0, 0, 0]));
  await page.evaluate(() => { window.game.debug.clearEnemies(); window.game.debug.teleportPlayer(0, 0); });
  const ff = (await st()).player.facingAngle; // enemy straight ahead of the current facing so the held strike lands
  await page.evaluate(([x, z]) => window.game.debug.spawnEnemy('ash_porter', x, z), [Math.sin(ff) * 2, Math.cos(ff) * 2]);
  await page.evaluate(() => window.__btn(2, true));
  for (let i = 0; i < 50 && (await page.evaluate(() => window.__native.length)) === 0; i++) await sleep(100);
  await page.evaluate(() => window.__btn(2, false)); await sleep(200);
  const nat = await page.evaluate(() => ({ n: window.__native.slice(), act: window.__rumble.length, info: window.game.debug.haptics() }));
  check('native bridge present => NativeHaptics fired with duration/strength, actuator skipped', nat.n.length > 0 && nat.n[0].ms > 0 && nat.n[0].amp > 0 && nat.act === 0 && nat.info.lastPath === 'native' && nat.info.available === 'native', JSON.stringify(nat));
  await page.evaluate(() => { delete window.NativeHaptics; });

  await page.evaluate(() => window.game.debug.setHp(5));
  // Aim assist: stick toward +Z, enemy 30deg off in range => facing pulled toward enemy (~0.65*30deg = 0.34 rad)
  await page.evaluate(() => window.__axes([0, 0, 0, 0])); await sleep(800);
  await setup(0, 0);
  const a = (30 * Math.PI) / 180, d = 3.4;
  await page.evaluate(([x, z]) => { window.game.debug.clearEnemies(); window.game.debug.teleportPlayer(0, 0); window.game.debug.spawnEnemy('ash_porter', x, z); }, [Math.sin(a) * d, Math.cos(a) * d]);
  await page.evaluate(() => window.__axes([0, 0, -0.7071, 0.7071])); // right stick -> world (0,+1) i.e. aim +Z
  await sleep(400); // aim stick must register first (software rendering is ~7 fps)
  await page.evaluate(() => window.__btn(2, true));
  let face = null;
  for (let i = 0; i < 40; i++) { const pl = (await st()).player; if (pl.isAttacking) { face = pl.facingAngle; break; } await sleep(75); }
  await page.evaluate(() => window.__btn(2, false)); await sleep(200);
  check('aim-assist pulls facing toward nearby enemy', face > 0.2 && face < 0.5, `facing ${face} (enemy at ${a.toFixed(2)})`);
  await page.evaluate(() => window.__axes([0, 0, 0, 0])); await sleep(600);

  await page.evaluate(() => window.game.debug.setHp(5));
  // Damage taken => strong rumble. Stand next to an enemy and wait.
  await page.evaluate(() => { window.__rumble.length = 0; window.game.debug.clearEnemies(); window.game.debug.teleportPlayer(0, 0); window.game.debug.spawnEnemy('ash_porter', 1.2, 0); });
  const hp0 = (await st()).player.hp;
  for (let i = 0; i < 40 && (await st()).player.hp === hp0; i++) await sleep(250);
  const hp1 = (await st()).player.hp;
  const rum2 = await page.evaluate(() => window.__rumble.slice());
  check('damage taken triggers strong rumble', hp1 < hp0 && rum2.some((r) => r.strongMagnitude >= 0.9), `hp ${hp0}->${hp1}, rumble ${rum2.length}`);
  await page.screenshot({ path: `${OUT}/pad_after_damage.png` });
  await page.evaluate(() => window.game.debug.setHp(5));
  // Pad menus: Start pauses, Start resumes (after grace), wave clear -> boon screen -> D-pad + A picks a boon.
  await page.evaluate(() => { window.game.debug.clearEnemies(); window.game.debug.teleportPlayer(0, 0); }); await sleep(300);
  await press(9, 200); await sleep(500);
  check('pad Start pauses', (await st()).paused === true);
  await page.screenshot({ path: `${OUT}/pad_pause.png` });
  await sleep(400); await press(9, 200); await sleep(400);
  check('pad Start resumes', (await st()).paused === false);
  await page.evaluate(() => window.game.debug.holdWave(false)); // enemies already 0 -> boon opens
  for (let i = 0; i < 30 && (await st()).screen !== 'boon'; i++) await sleep(200);
  check('wave clear opens boon screen', (await st()).screen === 'boon');
  await sleep(500); await press(15, 200); await sleep(200); // D-pad right moves focus to 2nd card
  await page.screenshot({ path: `${OUT}/pad_boon.png` });
  const focused = await page.evaluate(() => document.activeElement?.className || '');
  check('D-pad moves focus onto a boon card', /boon-card/.test(focused), focused);
  await press(0, 450); await sleep(900);
  check('pad A picks boon and resumes play', (await st()).screen === 'playing', (await st()).screen);
}

if (!SKIP_PAD && !ISLANDS_ONLY) {
  // ---- Platforming test room ----
  const press = async (i, ms = 400) => { await page.evaluate((i) => window.__btn(i, true), i); await sleep(ms); await page.evaluate((i) => window.__btn(i, false), i); await sleep(150); };
  const R = () => page.evaluate(() => window.game.debug.room());
  await page.evaluate(() => { window.game.debug.clearDashAim(); window.game.debug.loadTestRoom(); window.game.debug.setHp(5); }); await sleep(2500);
  const r0 = await R();
  check('room: loadTestRoom enters test room at spawn on ground', r0.mode === 'testroom' && r0.grounded && r0.y === 0 && Math.abs(r0.x + 22) < 0.5, JSON.stringify({ m: r0.mode, x: r0.x, y: r0.y, g: r0.grounded }));
  check('room: two platform enemies spawned on raised ledges', r0.enemies.length === 2 && r0.enemies.every((e) => e.baseY === 1.2 && e.confine), JSON.stringify(r0.enemies.map((e) => e.baseY)));
  // Room overview: pull the camera back temporarily.
  await page.evaluate(() => { window.game.debug.setCamDist(58); window.game.debug.teleportPlayer(1.5, -3); }); await sleep(2500);
  await page.screenshot({ path: `${OUT}/testroom_overview.png` });
  await page.evaluate(() => window.game.debug.setCamDist(null));
  // Draw calls in the room (sampled right after render) at the spawn view.
  await page.evaluate(() => window.game.debug.teleportPlayer(-22, 0)); await sleep(1500);
  const rc = await page.evaluate(() => window.game.debug.render());
  check('room: draw calls stay low', rc.calls > 0 && rc.calls <= 80, JSON.stringify(rc));

  // Real-time charge indicator over the gap.
  await page.evaluate(() => { window.game.debug.teleportPlayer(-8.6, 4); window.game.debug.setDashAim(1, 0); }); await sleep(1500);
  await page.evaluate(() => window.game.debug.setCamDist(34));
  await page.keyboard.down('ShiftLeft'); await sleep(3000);
  await page.screenshot({ path: `${OUT}/testroom_gap_charge.png` });
  await page.keyboard.up('ShiftLeft'); await sleep(2500);
  await page.evaluate(() => window.game.debug.setCamDist(null));

  // Deterministic traversal runs: synthetic keys + game.sim() in one JS task.
  const roomRun = (opts) => page.evaluate((o) => {
    const g = window.game; const d = g.debug; d.setHp(5); g.sim(0.6);
    d.teleportPlayer(o.x, o.z); g.sim(0.1);
    const key = (t, code) => window.dispatchEvent(new KeyboardEvent(t, { code }));
    const out = { trace: [] };
    out.pitBefore = d.room().pitFalls; out.hpBefore = d.room().hp;
    if (o.dashHold !== undefined) {
      d.setDashAim(o.ax ?? 1, o.az ?? 0); g.sim(0.05);
      key('keydown', 'ShiftLeft'); g.sim(o.dashHold); out.planned = d.dash().chargeDistance ?? null; key('keyup', 'ShiftLeft');
    }
    if (o.walk) { for (const c of o.walk) key('keydown', c); }
    const steps = Math.round((o.t ?? 1.5) * 60);
    for (let i = 0; i < steps; i++) {
      g.sim(1 / 60); const r = d.room();
      if (i % 3 === 0) out.trace.push([+r.x.toFixed(2), +r.y.toFixed(2)]);
      out.minY = Math.min(out.minY ?? 99, r.y);
      if (r.pitFalls > out.pitBefore && out.respawn === undefined) out.respawn = { ...r };
    }
    if (o.walk) { for (const c of o.walk) key('keyup', c); }
    d.clearDashAim(); g.sim(0.05);
    out.end = d.room(); out.dash = d.dash();
    return out;
  }, opts);
  const hi = await roomRun({ x: -8.6, z: 4, dashHold: 0.8, t: 1.5 });
  check('room: full-charge dash clears the gap', hi.end.x > 0.3 && hi.end.y === 0 && hi.end.grounded && hi.end.pitFalls === hi.pitBefore, `end x ${hi.end.x.toFixed(2)} y ${hi.end.y} planned ${hi.dash.lastPlanned}`);
  const lo = await roomRun({ x: -8.6, z: 4, dashHold: 0.375, t: 2.0 });
  check('room: low-charge dash falls short into the pit', lo.respawn !== undefined && lo.dash.lastPlanned < 8.0, `planned ${lo.dash.lastPlanned} minY ${lo.minY.toFixed(2)} pit ${lo.pitBefore}->${lo.end.pitFalls}`);
  check('room: pit fall = small damage, respawn on last safe ground, brief i-frames',
    lo.respawn && lo.respawn.hp === lo.hpBefore - 1 && lo.respawn.y === 0 && lo.respawn.x < -8 && lo.respawn.invuln > 0.8 && lo.end.grounded,
    JSON.stringify(lo.respawn && { hp: `${lo.hpBefore}->${lo.respawn.hp}`, x: lo.respawn.x.toFixed(2), y: lo.respawn.y, inv: lo.respawn.invuln.toFixed(2) }));
  // Threshold window: from 0.6 u behind the edge the gap needs ~82% charge (frac = (hold-0.15)/0.45).
  const c90 = await roomRun({ x: -8.6, z: 4, dashHold: 0.55, t: 1.5 });
  const c74 = await roomRun({ x: -8.6, z: 4, dashHold: 0.4833, t: 2.0 });
  check('room: gap threshold sits in the 75-90% charge window (~89% clears, ~74% falls)', c90.end.x > 0 && c90.end.pitFalls === c90.pitBefore && c74.respawn !== undefined,
    `89%: planned ${c90.dash.lastPlanned} end x ${c90.end.x.toFixed(2)}; 74%: planned ${c74.dash.lastPlanned} pit ${c74.respawn !== undefined}`);
  const walkWall = await roomRun({ x: -19.5, z: -2.5, walk: ['KeyD', 'KeyS'], t: 1.5 });
  check('room: walking into a raised step is blocked', walkWall.end.y === 0 && walkWall.end.x < -17 && walkWall.end.x > -18, `x ${walkWall.end.x.toFixed(2)} y ${walkWall.end.y}`);
  const up = await roomRun({ x: -19.5, z: -2.5, dashHold: 0.1, t: 1.0 });
  check('room: tap dash climbs one step onto the ledge', Math.abs(up.end.y - 1.2) < 1e-6 && up.end.grounded && up.end.x > -17, `x ${up.end.x.toFixed(2)} y ${up.end.y}`);
  const up2 = await roomRun({ x: -24, z: -6.5, dashHold: 0.8, t: 1.2 });
  check('room: a dash cannot climb two levels from the floor', up2.end.y < 2.4 - 1e-6, `x ${up2.end.x.toFixed(2)} y ${up2.end.y}`);
  const drop = await roomRun({ x: -14, z: -2.2, walk: ['KeyS', 'KeyA'], t: 0.8 }); // world +z: off the step's front edge
  check('room: walking off a ledge falls with gravity to the floor below', drop.end.y === 0 && drop.end.grounded && drop.end.z > -0.5 && drop.trace.some(([, y]) => y > 0.05 && y < 1.15) && drop.end.pitFalls === drop.pitBefore, `end (${drop.end.x.toFixed(2)},${drop.end.z.toFixed(2)}) trace y ${JSON.stringify(drop.trace.map((t) => t[1]))}`);
  const walkPit = await roomRun({ x: -9.5, z: 4, walk: ['KeyD', 'KeyS'], t: 1.2 });
  check('room: walking off into the pit respawns on safe ground', walkPit.respawn !== undefined && walkPit.respawn.x < -8 && walkPit.respawn.y === 0, `minY ${walkPit.minY.toFixed(2)} respawn ${JSON.stringify(walkPit.respawn && [walkPit.respawn.x, walkPit.respawn.y])} pit ${walkPit.pitBefore}->${walkPit.end.pitFalls} trace ${JSON.stringify(walkPit.trace)}`);

  // Camera dead-zone follow across the room keeps the iso angles.
  const cam = await page.evaluate(() => {
    const g = window.game; const d = g.debug;
    d.teleportPlayer(-22, 0); g.sim(3);
    const c0 = d.camera();
    d.teleportPlayer(-21, 0.5); g.sim(1); const cSmall = d.camera(); // inside dead zone
    d.teleportPlayer(18, 4); g.sim(4); const c1 = d.camera(); const p = d.room();
    return { c0, cSmall, c1, p: { x: p.x, z: p.z } };
  });
  const offX = cam.c1.pos.x - cam.c1.target.x, offZ = cam.c1.pos.z - cam.c1.target.z, offY = cam.c1.pos.y - cam.c1.target.y;
  const yaw = Math.atan2(offX, offZ) * 180 / Math.PI;
  check('room: camera follows the player (dead-zone) across the room', Math.abs(cam.cSmall.target.x - cam.c0.target.x) < 0.01 && Math.hypot(cam.c1.target.x - cam.p.x, cam.c1.target.z - cam.p.z) < 3.8 && cam.c1.target.x - cam.c0.target.x > 30,
    `t0 x ${cam.c0.target.x.toFixed(1)} small ${cam.cSmall.target.x.toFixed(2)} t1 (${cam.c1.target.x.toFixed(1)},${cam.c1.target.z.toFixed(1)}) player (${cam.p.x},${cam.p.z})`);
  check('room: camera keeps the fixed iso angle (yaw 45, FOV 34)', Math.abs(yaw - 45) < 0.5 && cam.c1.fov === 34 && offY > 0, `yaw ${yaw.toFixed(2)} fov ${cam.c1.fov}`);

  // Enemies chase but never leave their platforms.
  const conf = await page.evaluate(() => {
    const g = window.game; const d = g.debug; let worst = 0; let seen = 0;
    d.teleportPlayer(14.5, 4.5);
    for (let i = 0; i < 600; i++) {
      if (i % 30 === 0) d.setHp(5);
      if (i === 300) d.teleportPlayer(20, 1);
      g.sim(1 / 60);
      for (const e of d.room().enemies) {
        if (!e.confine) continue; seen++;
        const c = e.confine;
        worst = Math.max(worst, c.minX - e.x, e.x - c.maxX, c.minZ - e.z, e.z - c.maxZ);
      }
    }
    return { worst, seen, en: d.room().enemies.map((e) => [e.x.toFixed(1), e.z.toFixed(1)]), screen: g.state.screen };
  });
  check('room: enemies stay on their platforms (never walk off ledges)', conf.seen > 600 && conf.worst <= 0, JSON.stringify(conf));

  // Mid-fall drop shadow: hop off the front (+z, camera-facing) edge of the 1.2 step, freeze airborne over the floor, screenshot.
  await page.evaluate(() => {
    const g = window.game; const d = g.debug; d.setHp(5);
    d.teleportPlayer(-14, -2.2); g.sim(0.3); // on the step (1.2), near its front edge
    const key = (t, code) => window.dispatchEvent(new KeyboardEvent(t, { code }));
    key('keydown', 'KeyS'); key('keydown', 'KeyA'); // world +z
    key('keydown', 'Space'); g.sim(1 / 60); key('keyup', 'Space');
    let seenPeak = false;
    for (let i = 0; i < 120; i++) {
      g.sim(1 / 60); const r = d.room();
      if (r.vy < 0) seenPeak = true;
      if (seenPeak && r.groundY === 0 && r.y > 1.0 && r.y < 1.8 && r.z > 0) break;
    }
    key('keyup', 'KeyS'); key('keyup', 'KeyA');
    d.freeze(true);
  });
  const midFall = await R();
  await sleep(1500);
  await page.screenshot({ path: `${OUT}/testroom_midfall_shadow.png` });
  await page.evaluate(() => window.game.debug.freeze(false)); await sleep(1500);
  check('room: mid-fall capture is airborne over lower ground', !midFall.grounded && midFall.y > 0.8 && midFall.groundY === 0, `y ${midFall.y.toFixed(2)} ground ${midFall.groundY}`);

  // Pause menu "LEAVE TEST ROOM" -> title; title D-pad reaches TEST ROOM; A loads it; ENTER HARBOR still starts the arena.
  await page.evaluate(() => window.game.debug.setHp(5));
  await press(9, 200); await sleep(800);
  const leaveVisible = await page.evaluate(() => getComputedStyle(document.getElementById('btn-leave-room')).display !== 'none');
  let focusLeave = '';
  for (let i = 0; i < 3 && focusLeave !== 'btn-leave-room'; i++) { await press(13, 200); await sleep(300); focusLeave = await page.evaluate(() => document.activeElement?.id); }
  await press(0, 300); await sleep(1200);
  const afterLeave = await page.evaluate(() => ({ s: window.game.state.screen, m: window.game.debug.room().mode }));
  check('room: pause menu LEAVE TEST ROOM returns to title (arena restored)', leaveVisible && focusLeave === 'btn-leave-room' && afterLeave.s === 'title' && afterLeave.m === 'arena', JSON.stringify({ leaveVisible, focusLeave, afterLeave }));
  await sleep(500);
  let fid = '';
  for (let i = 0; i < 5 && fid !== 'btn-testroom'; i++) { await press(13, 200); await sleep(300); fid = await page.evaluate(() => document.activeElement?.id); }
  await page.screenshot({ path: `${OUT}/testroom_title_button.png` });
  // Hold A until the room loads: the title renders the (paint-heavy) arena at ~3-7 fps headless, so a short press can fall between polls.
  await page.evaluate(() => window.__btn(0, true));
  for (let i = 0; i < 30 && (await page.evaluate(() => window.game.debug.room().mode)) !== 'testroom'; i++) await sleep(100);
  await page.evaluate(() => window.__btn(0, false)); await sleep(1500);
  const viaTitle = await page.evaluate(() => ({ s: window.game.state.screen, m: window.game.debug.room().mode }));
  check('room: title TEST ROOM option is pad-selectable and loads the room', fid === 'btn-testroom' && viaTitle.s === 'playing' && viaTitle.m === 'testroom', JSON.stringify({ fid, viaTitle }));
  await page.evaluate(() => window.game.debug.leaveTestRoom()); await sleep(800);
  await page.evaluate(() => window.game.startGame()); await sleep(1500);
  await page.evaluate(() => { window.game.debug.holdWave(true); window.game.debug.clearEnemies(); window.game.debug.teleportPlayer(0, 0); window.game.debug.spawnEnemy('ash_porter', 4, 3); window.game.debug.spawnEnemy('ash_porter', -4, -3); }); await sleep(1500);
  const arenaCalls = await page.evaluate(() => window.game.debug.render());
  console.log(`INFO  draw calls: test room ${JSON.stringify(rc)} vs arena (2 enemies) ${JSON.stringify(arenaCalls)}`);
  const arenaBack = await page.evaluate(() => { const r = window.game.debug.room(); return { s: window.game.state.screen, m: r.mode, y: r.y, g: r.groundY }; });
  check('room: arena game still starts normally after the test room', arenaBack.s === 'playing' && arenaBack.m === 'arena' && arenaBack.g === 0, JSON.stringify(arenaBack));
}
if (!SKIP_PAD && !LIFE_ONLY) {
  // ---- ISLANDS mode ----
  const press = async (i, ms = 400) => { await page.evaluate((i) => window.__btn(i, true), i); await sleep(ms); await page.evaluate((i) => window.__btn(i, false), i); await sleep(150); };
  const IS = () => page.evaluate(() => window.game.debug.getIslandState());
  const info = (i) => page.evaluate((i) => window.game.debug.islandInfo(i), i);
  await page.evaluate(() => { window.game.debug.toTitle(); window.game.debug.resetIslands(); document.activeElement?.blur?.(); }); await sleep(800);
  const firstBtn = await page.evaluate(() => document.querySelector('#title-overlay .cta-btn, .overlay-backdrop.show .cta-btn')?.id);
  await press(13, 200); await sleep(250);
  const focusIsl = await page.evaluate(() => document.activeElement?.id);
  await page.evaluate(() => window.__btn(0, true));
  for (let i = 0; i < 30 && (await page.evaluate(() => window.game.debug.getIslandState().mode)) !== 'islands'; i++) await sleep(100);
  await page.evaluate(() => window.__btn(0, false)); await sleep(1500);
  let s0 = await IS();
  check('islands: ISLANDS is the first title option and loads with the pad', firstBtn === 'btn-islands' && focusIsl === 'btn-islands' && s0.mode === 'islands' && s0.cur === 0 && s0.home === 0, JSON.stringify({ firstBtn, focusIsl, mode: s0.mode, cur: s0.cur }));
  await page.evaluate(() => window.game.sim(3)); s0 = await IS();
  check('islands: home island has no enemies', s0.enemies.length === 0 && s0.cur === 0, `enemies ${s0.enemies.length}`);
  await sleep(1200);
  const rHome = await page.evaluate(() => window.game.debug.render());

  // Bank: carry XP onto the shrine -> banked, upgrade menu opens.
  const home0 = await info(0);
  const bank = await page.evaluate((c) => {
    const g = window.game; const d = g.debug; d.giveXp(40);
    const before = d.getIslandState();
    d.teleportPlayer(c.x, c.z); g.sim(0.2);
    return { before, after: d.getIslandState() };
  }, home0.center);
  check('islands: stepping on the shrine banks carried XP and opens the upgrade menu', bank.before.carried === 40 && bank.after.carried === 0 && bank.after.banked === 40 && bank.after.menuOpen && bank.after.onShrine, JSON.stringify({ c: [bank.before.carried, bank.after.carried], b: bank.after.banked, menu: bank.after.menuOpen }));
  await sleep(900);
  // Pad: D-pad down onto the first upgrade (dash charge speed), A buys it.
  await page.evaluate(() => document.activeElement?.blur?.());
  await press(13, 200); await sleep(300);
  const upFocus = await page.evaluate(() => document.activeElement?.dataset?.upg);
  await press(0, 250); await sleep(500);
  const afterBuy = await IS();
  await page.screenshot({ path: `${OUT}/islands_home_shrine_menu.png` });
  check('islands: pad buys an upgrade: charge speed tier 1, XP deducted, dash charges faster', upFocus === 'charge' && afterBuy.upgrades.charge === 1 && afterBuy.banked === 15 && afterBuy.dashChargeTime < bank.after.dashChargeTime - 0.05, JSON.stringify({ upFocus, lvl: afterBuy.upgrades.charge, banked: afterBuy.banked, t: [bank.after.dashChargeTime, afterBuy.dashChargeTime] }));
  await press(1, 250); await sleep(500); // B closes
  const closed = await IS();
  await page.evaluate(() => window.game.debug.giveXp(200)); await page.keyboard.press('KeyE'); await sleep(900); // E on the shrine banks + reopens
  const reopened = await IS();
  await page.evaluate(() => { for (const id of ['cooldown', 'distance', 'maxHp']) document.querySelector(`[data-upg=${id}]`).click(); });
  await sleep(300);
  const bought = await IS();
  check('islands: B closes the menu; E re-opens it; cooldown / distance / max HP upgrades apply and cost XP',
    !closed.menuOpen && reopened.menuOpen && reopened.banked === 215 && bought.banked === 215 - 25 - 30 - 40 && bought.dashCooldown < reopened.dashCooldown && bought.dashMaxDistance > reopened.dashMaxDistance && bought.dashMaxDistance <= 11 && bought.maxHp === reopened.maxHp + 1 && bought.hp === bought.maxHp,
    JSON.stringify({ closed: closed.menuOpen, re: reopened.banked, b: bought.banked, cd: [reopened.dashCooldown, bought.dashCooldown], dist: [reopened.dashMaxDistance, bought.dashMaxDistance], hp: [reopened.maxHp, bought.maxHp] }));
  await press(1, 250); await sleep(500);

  // Recall interrupted by damage.
  const rec1 = await page.evaluate(() => {
    const g = window.game; const d = g.debug; d.islandSpawns(true); d.setHp(9);
    d.teleportIsland(1); g.sim(0.3);
    const st0 = d.getIslandState(); const e = st0.enemies.find((q) => q.island === 1);
    const key = (t) => window.dispatchEvent(new KeyboardEvent(t, { code: 'KeyR' }));
    let sawHold = 0; let blocked = false;
    key('keydown');
    for (let i = 0; i < 300 && !blocked; i++) {
      if (i % 30 === 0) { const en = d.getIslandState().enemies.find((q) => q.island === 1); if (en) d.teleportPlayer(en.x - 1.1, en.z); }
      g.sim(1 / 60); const st = d.getIslandState();
      sawHold = Math.max(sawHold, st.recallHeld); blocked = st.recallBlocked;
    }
    const st1 = d.getIslandState(); key('keyup'); g.sim(0.05);
    return { spawned: st0.enemies.length, e: !!e, sawHold, blocked, cur: st1.cur, recalls: [st0.recalls, st1.recalls], hp: st1.hp };
  });
  check('islands: recall hold is interrupted by taking damage', rec1.e && rec1.sawHold > 0 && rec1.blocked && rec1.cur === 1 && rec1.recalls[0] === rec1.recalls[1], JSON.stringify(rec1));
  const rec2 = await page.evaluate(() => {
    const g = window.game; const d = g.debug; d.islandSpawns(false); d.setHp(9);
    d.teleportIsland(3); g.sim(0.3); d.giveXp(25);
    const st0 = d.getIslandState();
    const key = (t) => window.dispatchEvent(new KeyboardEvent(t, { code: 'KeyR' }));
    key('keydown'); g.sim(1.0); const mid = d.getIslandState(); g.sim(1.2); key('keyup'); g.sim(0.1);
    const st1 = d.getIslandState();
    return { from: st0.cur, midCur: mid.cur, midHeld: mid.recallHeld, cur: st1.cur, home: st1.home, carried: [st0.carried, st1.carried], recalls: [st0.recalls, st1.recalls] };
  });
  check('islands: holding recall 2 s teleports home with carried XP intact', rec2.from === 3 && rec2.midCur === 3 && rec2.midHeld > 0.9 && rec2.cur === rec2.home && rec2.carried[1] === rec2.carried[0] && rec2.carried[0] > 0 && rec2.recalls[1] === rec2.recalls[0] + 1, JSON.stringify(rec2));
  // Pad LB hold (real time) also recalls.
  await page.evaluate(() => { window.game.debug.teleportIsland(2); }); await sleep(800);
  const r0 = (await IS()).recalls;
  await page.evaluate(() => window.__btn(4, true));
  await sleep(1500); await page.screenshot({ path: `${OUT}/islands_recall_bar.png` });
  for (let i = 0; i < 60 && (await IS()).recalls === r0; i++) await sleep(250);
  await page.evaluate(() => window.__btn(4, false)); await sleep(400);
  const r1 = await IS();
  check('islands: pad LB hold recalls home', r1.recalls === r0 + 1 && r1.cur === r1.home, `recalls ${r0}->${r1.recalls} cur ${r1.cur}`);

  // Death wipes carried XP and returns home with full HP.
  const death = await page.evaluate(() => {
    const g = window.game; const d = g.debug; d.islandSpawns(true);
    d.teleportIsland(2); g.sim(0.3); d.giveXp(33);
    const st0 = d.getIslandState();
    for (let i = 0; i < 900 && d.getIslandState().deaths === st0.deaths; i++) {
      if (i % 40 === 0) { d.setHp(1); const en = d.getIslandState().enemies.find((q) => q.island === 2); if (en) d.teleportPlayer(en.x - 1.1, en.z); }
      g.sim(1 / 60);
    }
    const st1 = d.getIslandState();
    return { deaths: [st0.deaths, st1.deaths], carried: [st0.carried, st1.carried], cur: st1.cur, home: st1.home, hp: st1.hp, maxHp: st1.maxHp, banked: [st0.banked, st1.banked] };
  });
  check('islands: death loses carried XP (banked kept) and respawns at home with full HP', death.deaths[1] === death.deaths[0] + 1 && death.carried[0] > 0 && death.carried[1] === 0 && death.cur === death.home && death.hp === death.maxHp && death.banked[0] === death.banked[1], JSON.stringify(death));

  // Difficulty ramps with island index (table + actual spawns).
  const dTab = await page.evaluate(() => [1, 3, 5, 9, 13, 21].map((i) => window.game.debug.islandInfo(i).difficulty));
  const spawnStats = await page.evaluate(() => {
    const g = window.game; const d = g.debug; d.islandSpawns(true); d.setHp(9);
    const out = {};
    for (const i of [1, 9]) {
      d.teleportIsland(i); g.sim(0.2);
      const en = d.getIslandState().enemies.filter((q) => q.island === i);
      const porter = en.find((q) => q.kind === 'ash_porter');
      out[i] = { count: en.length, porterHp: porter ? porter.maxHp : null, porterXp: porter ? porter.xp : null, kinds: [...new Set(en.map((q) => q.kind))] };
    }
    d.teleportIsland(0); g.sim(0.1);
    return out;
  });
  const incr = (k) => dTab.every((x, j) => j === 0 || x[k] >= dTab[j - 1][k]) && dTab[dTab.length - 1][k] > dTab[0][k];
  check('islands: difficulty increases with island index (HP, damage, count, XP, enemy mix)', incr('hpScale') && incr('damage') && incr('count') && incr('xpScale') && dTab[3].kinds.length > dTab[0].kinds.length &&
    spawnStats[9].count > spawnStats[1].count && spawnStats[9].porterHp > spawnStats[1].porterHp && spawnStats[9].porterXp > spawnStats[1].porterXp && spawnStats[9].kinds.length > spawnStats[1].kinds.length,
    JSON.stringify({ tab: dTab.map((x) => [x.level, x.hpScale.toFixed(2), x.damage, x.count, x.xpScale.toFixed(1), x.kinds.length]), spawnStats }));

  // Every generated main-path gap is crossable at base stats (<= ~82% charge, real dash sim) and none needs > 85% by design.
  const gaps = await page.evaluate(() => {
    const g = window.game; const d = g.debug; d.islandSpawns(false); d.resetIslands(); g.sim(0.2);
    const design = []; for (let i = 1; i <= 40; i++) design.push(d.islandInfo(i).link.baseCharge);
    const key = (t) => window.dispatchEvent(new KeyboardEvent(t, { code: 'ShiftLeft' }));
    const res = [];
    for (let i = 1; i <= 12; i++) {
      const L = d.islandInfo(i).link; const top = d.islandInfo(i).top; d.setHp(9);
      g.sim(0.7); d.teleportPlayer(L.fromX - 0.6, L.laneZ); d.setDashAim(1, 0); g.sim(0.1);
      const pit0 = d.getIslandState().pitFalls;
      key('keydown'); g.sim(0.5167); const charge = d.dash().charge; key('keyup'); g.sim(1.4);
      const st = d.getIslandState();
      res.push({ i, gap: L.gap, rise: +(L.toTop - L.fromTop).toFixed(1), charge, ok: st.cur === i && st.grounded && Math.abs(st.y - top) < 1e-6 && st.pitFalls === pit0 });
    }
    d.clearDashAim(); d.islandSpawns(true);
    return { maxDesign: Math.max(...design), res };
  });
  check('islands: every generated gap (1-12) is crossable at base stats with ~81% charge; design max <= 85%', gaps.res.every((r) => r.ok && r.charge <= 0.85) && gaps.maxDesign <= 0.85,
    `design max ${gaps.maxDesign.toFixed(2)}; ${JSON.stringify(gaps.res.map((r) => [r.i, r.gap, r.rise, r.ok ? 'ok' : 'FAIL']))}`);
  // Island chain overview screenshot.
  await page.evaluate(() => { window.game.debug.setCamDist(64); window.game.debug.islandSpawns(false); window.game.debug.teleportIsland(3); }); await sleep(2500);
  await page.screenshot({ path: `${OUT}/islands_chain.png` });
  await page.evaluate(() => { window.game.debug.setCamDist(null); window.game.debug.islandSpawns(true); window.game.debug.teleportIsland(4); window.game.debug.setHp(9); }); await sleep(2500);
  const rIsland = await page.evaluate(() => window.game.debug.render());
  const nIsland = (await IS()).enemies.length;

  // Boss on island 10.
  await page.evaluate(() => { window.game.debug.setHp(9); window.game.debug.teleportIsland(10); window.game.sim(0.3); }); await sleep(2500);
  const bossSt = await IS();
  const boss = bossSt.enemies.find((e) => e.boss);
  const bossBar = await page.evaluate(() => document.getElementById('isl-boss').classList.contains('show'));
  await page.screenshot({ path: `${OUT}/islands_boss.png` });
  const rBoss = await page.evaluate(() => window.game.debug.render());
  check('islands: boss spawns on island 10 with a health bar (scaled-up, much more HP)', bossSt.cur === 10 && !!boss && boss.island === 10 && boss.maxHp > 145 * 4 && bossBar, JSON.stringify({ cur: bossSt.cur, boss, bossBar }));
  const nh = await page.evaluate(() => {
    const g = window.game; const d = g.debug; const before = d.getIslandState();
    const ok = d.killBoss(); g.sim(0.2);
    const after = d.getIslandState();
    return { ok, before: { home: before.home, tier: before.tier, carried: before.carried }, after: { home: after.home, tier: after.tier, bosses: after.bossesDefeated, carried: after.carried, enemies: after.enemies.length },
      banner: document.getElementById('wave-banner-num').textContent, next: d.islandInfo(11).difficulty.level, prevNext: d.islandInfo(1).difficulty.level };
  });
  await sleep(600);
  await page.screenshot({ path: `${OUT}/islands_new_home.png` });
  check('islands: killing the boss makes island 10 the new home and raises the tier', nh.ok && nh.after.home === 10 && nh.after.tier === nh.before.tier + 1 && nh.after.bosses === 1 && nh.banner === 'NEW HOME' && nh.after.carried > nh.before.carried && nh.next > 10, JSON.stringify(nh));
  const home10 = await page.evaluate(() => { const g = window.game; const d = g.debug; g.sim(1); const s = d.getIslandState(); const c = d.islandInfo(10).center; d.teleportPlayer(c.x, c.z); g.sim(0.2); const s2 = d.getIslandState(); return { enemies: s.enemies.length, banked: s2.banked, carried: s2.carried, menu: s2.menuOpen }; });
  check('islands: new home has a working shrine (banks boss XP) and no enemies', home10.enemies === 0 && home10.carried === 0 && home10.menu, JSON.stringify(home10));
  await sleep(700); await press(1, 250); await sleep(400); // (menu ignores pad input for 280 ms after opening)
  // Densest slice island: 13 (6 enemies incl. capstan/gull/wight) for the draw budget.
  await page.evaluate(() => { window.game.debug.setHp(9); window.game.debug.teleportIsland(13); }); await sleep(3000);
  const rDense = await page.evaluate(() => window.game.debug.render());
  const nDense = (await IS()).enemies.length;
  await page.evaluate(() => { window.game.debug.teleportIsland(10); }); await sleep(500);

  // Persistence survives a reload.
  const saved = await IS();
  await page.reload(); await sleep(6000);
  await page.evaluate(() => window.game.debug.loadIslands()); await sleep(800);
  const loaded = await IS();
  check('islands: banked XP, upgrades and home tier persist across reload', loaded.banked === saved.banked && JSON.stringify(loaded.upgrades) === JSON.stringify(saved.upgrades) && loaded.home === 10 && loaded.tier === 1 && loaded.cur === 10 && loaded.maxHp === saved.maxHp,
    JSON.stringify({ saved: [saved.banked, saved.upgrades, saved.home, saved.tier], loaded: [loaded.banked, loaded.upgrades, loaded.home, loaded.tier, loaded.cur] }));
  await page.evaluate(() => window.game.debug.resetIslands()); await sleep(500);
  const reset = await IS();
  check('islands: debug reset wipes progress', reset.banked === 0 && reset.home === 0 && reset.tier === 0 && reset.upgrades.charge === 0 && reset.cur === 0, JSON.stringify([reset.banked, reset.home, reset.tier]));

  console.log(`INFO  islands draw calls: home ${JSON.stringify(rHome)} island4 (${nIsland} enemies) ${JSON.stringify(rIsland)} boss ${JSON.stringify(rBoss)} island13 (${nDense} enemies) ${JSON.stringify(rDense)}`);
  // v0.2.6: live (real-time, enemies mid-attack) budgets raised by the 15-draw decoration allowance; the deterministic per-location budget is the 'life: draw budgets' check.
  check('islands: draw calls within budget (home/boss <= 105, 3-enemy island <= 145, 6-enemy island <= 205 live; arena ~300)', rHome.calls <= 105 && rBoss.calls <= 105 && rIsland.calls <= 145 && rDense.calls <= 205, JSON.stringify({ rHome, rIsland, rBoss, rDense, nDense }));
}
if (!SKIP_PAD) {
  // ---- v0.2.6: larger islands, exploration, life, audio pack ----
  const D = (fn, ...a) => page.evaluate(fn, ...a);
  await D(() => { const d = window.game.debug; d.toTitle(); d.resetIslands(); d.loadIslands(); d.setDecorQuality('high'); window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ' })); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyQ' })); });
  await sleep(1500);
  await D(() => window.game.debug.loadIslandAudio());

  // Size: islands 1-9 average footprint vs the v0.2.5 average (~162 u^2 from 11-16 x 10-14 slabs).
  const size = await D(() => { const d = window.game.debug; let a = 0; const t = []; for (let i = 1; i <= 9; i++) { const x = d.islandInfo(i); a += x.area; t.push([i, Math.round(x.area), x.terraces.length, x.innerLinks.length, !!x.branch, x.palette]); } return { avg: a / 9, t, home: d.islandInfo(0).area, boss: d.islandInfo(10).area }; });
  check('life: islands are 2-3x larger than v0.2.5 (avg area 1-9 >= 2 x 162) with terraces / inner gaps / branches', size.avg >= 324 && size.t.some((r) => r[2] > 0) && size.t.some((r) => r[3] > 0) && size.t.some((r) => r[4]),
    JSON.stringify({ avg: Math.round(size.avg), ratio: +(size.avg / 162).toFixed(2), home: size.home, boss: size.boss, t: size.t }));

  // Main route: grid reachability (entry lane -> exit edge, 1.2 steps, <= 7 u dash gaps) for islands 1-40, and real dash sims over inner gaps.
  const routes = await D(() => {
    const g = window.game; const d = g.debug; d.islandSpawns(false);
    const bad = []; for (let i = 0; i <= 40; i++) if (!d.islandInfo(i).routeOk) bad.push(i);
    const key = (t) => window.dispatchEvent(new KeyboardEvent(t, { code: 'ShiftLeft' }));
    const res = [];
    for (let i = 1; i <= 30 && res.length < 5; i++) {
      const inf = d.islandInfo(i); if (!inf.innerLinks.length) continue;
      const L = inf.innerLinks[0]; d.setHp(9); g.sim(0.5); d.teleportPlayer(L.fromX - 0.6, L.laneZ); d.setDashAim(1, 0); g.sim(0.1);
      const pit0 = d.getIslandState().pitFalls;
      key('keydown'); g.sim(0.5167); key('keyup'); g.sim(1.4);
      const st = d.getIslandState();
      res.push({ i, gap: L.gap, charge: +L.baseCharge.toFixed(2), ok: st.grounded && Math.abs(st.y - inf.top) < 1e-6 && st.x > L.toX && st.pitFalls === pit0 });
    }
    d.clearDashAim();
    return { bad, res };
  });
  check('life: every main route (islands 0-40) is traversable at base stats; inner gaps crossable with ~81% charge', routes.bad.length === 0 && routes.res.length > 0 && routes.res.every((r) => r.ok && r.charge <= 0.85), JSON.stringify(routes));

  // Secrets: side branches need a near-full charge (harder than any main gap) and are reachable from their take-off.
  const secrets = await D(() => window.game.debug.listSecrets(30));
  const branchRes = await D(() => {
    const g = window.game; const d = g.debug; const key = (t) => window.dispatchEvent(new KeyboardEvent(t, { code: 'ShiftLeft' }));
    const list = d.listSecrets(30); const out = [];
    for (let k = 0; k < list.length && out.length < 3; k++) {
      const s = list[k]; if (!s.branch) continue;
      d.setHp(9); g.sim(0.5); d.teleportSecret(k); d.setDashAim(s.branch.dir.x, s.branch.dir.z); g.sim(0.1);
      const pit0 = d.getIslandState().pitFalls; const motes0 = d.islandPickups().filter((p) => p.kind === 'mote' && p.done && p.id.startsWith(`${s.island}:mote:b`)).length;
      key('keydown'); g.sim(0.7); key('keyup'); g.sim(1.4);
      const st = d.getIslandState(); const b = s.branch.block;
      const on = st.x >= b.minX && st.x <= b.maxX && st.z >= b.minZ && st.z <= b.maxZ;
      const motes = d.islandPickups().filter((p) => p.kind === 'mote' && p.done && p.id.startsWith(`${s.island}:mote:b`)).length - motes0;
      out.push({ k, island: s.island, gap: s.branch.gap, charge: +s.branch.baseCharge.toFixed(2), ok: on && st.grounded && Math.abs(st.y - s.y) < 1e-6 && st.pitFalls === pit0, motes });
    }
    d.clearDashAim();
    return out;
  });
  check('life: side branches are reachable with a full-charge dash from their take-off (and need > 85% charge, unlike the main path)', branchRes.length === 3 && branchRes.every((r) => r.ok && r.charge > 0.85 && r.charge <= 1.0),
    JSON.stringify({ chests: secrets.length, high: secrets.filter((x) => x.where === 'high').length, branch: secrets.filter((x) => x.where === 'branch').length, branchRes }));
  check('life: floating XP motes along the branch route are collected mid-dash', branchRes.every((r) => r.motes === 3), JSON.stringify(branchRes.map((r) => r.motes)));

  // Evidence: a secret branch from its take-off.
  await D(() => { const d = window.game.debug; const list = d.listSecrets(30); const k = list.findIndex((x) => x.branch); d.resetIslands(); d.loadIslands(); d.islandSpawns(false); d.teleportSecret(k); d.setCamDist(30); window.game.sim(0.4); });
  await sleep(2200); await page.screenshot({ path: `${OUT}/islands_secret_branch.png` });

  // Chest: XP once (touch), persisted; crate: XP once (slash); motes: collectable (terrace mote).
  const chestPre = await D(() => {
    const g = window.game; const d = g.debug; const list = d.listSecrets(30); const k = list.findIndex((x) => x.branch);
    const s = list[k]; d.setCamDist(14);
    d.teleportPlayer(s.x - 2.4, s.z); g.sim(0.3);
    const c0 = d.getIslandState().carried;
    return { s, k, c0 };
  });
  await sleep(1800); await page.screenshot({ path: `${OUT}/islands_chest.png` });
  const chest = await D((pre) => {
    const g = window.game; const d = g.debug; const { s, k, c0 } = pre;
    d.teleportPlayer(s.x - 0.6, s.z); g.sim(0.3);
    const c1 = d.getIslandState().carried;
    d.teleportPlayer(s.x - 2.5, s.z); g.sim(0.3); d.teleportPlayer(s.x - 0.5, s.z); g.sim(0.3);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' })); g.sim(0.1); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyE' })); g.sim(0.2);
    const c2 = d.getIslandState().carried;
    const opened = d.listSecrets(30)[k].opened;
    d.setCamDist(null);
    return { id: s.id, xp: s.xp, c0, c1, c2, opened, x: s.x, z: s.z };
  }, chestPre);
  check('life: a secret chest opens on touch, grants its scaled XP exactly once and stays opened in the save', chest.c1 - chest.c0 === chest.xp && chest.c2 === chest.c1 && chest.opened, JSON.stringify(chest));
  const crate = await D(() => {
    const g = window.game; const d = g.debug; d.teleportIsland(3); g.sim(0.2);
    const cr = d.islandPickups().find((p) => p.kind === 'crate' && p.island === 3);
    d.teleportPlayer(cr.x - 1.0, cr.z); g.sim(0.2);
    const key = (c, t) => window.dispatchEvent(new KeyboardEvent(t, { code: c }));
    key('KeyD', 'keydown'); g.sim(0.05); key('KeyD', 'keyup'); g.sim(0.05);
    const c0 = d.getIslandState().carried;
    key('KeyJ', 'keydown'); g.sim(0.05); key('KeyJ', 'keyup'); g.sim(0.5);
    const c1 = d.getIslandState().carried;
    key('KeyJ', 'keydown'); g.sim(0.05); key('KeyJ', 'keyup'); g.sim(0.5);
    const c2 = d.getIslandState().carried;
    const done = d.islandPickups().find((p) => p.id === cr.id).done;
    return { id: cr.id, xp: cr.xp, c0, c1, c2, done };
  });
  check('life: a breakable crate breaks on a slash and grants its small XP exactly once', crate.done && crate.c1 - crate.c0 === crate.xp && crate.c2 === crate.c1, JSON.stringify(crate));
  const mote = await D(() => {
    const g = window.game; const d = g.debug;
    for (let i = 1; i <= 20; i++) {
      const m = d.islandInfo(i).pickups.find((p) => p.kind === 'mote' && p.id.includes(':mote:t'));
      if (!m) continue;
      d.teleportIsland(i); g.sim(0.2); const c0 = d.getIslandState().carried;
      d.teleportPlayer(m.x, m.z); g.sim(0.3); const c1 = d.getIslandState().carried;
      d.teleportPlayer(m.x - 3, m.z); g.sim(0.2); d.teleportPlayer(m.x, m.z); g.sim(0.3); const c2 = d.getIslandState().carried;
      const pk = d.islandPickups().find((p) => p.id === m.id);
      return { id: m.id, xp: pk.xp, c0, c1, c2, done: pk.done };
    }
    return null;
  });
  check('life: XP motes are collectable (once) on terrace routes', !!mote && mote.done && mote.c1 - mote.c0 === mote.xp && mote.c2 === mote.c1, JSON.stringify(mote));

  // Birds circle, then scatter when the player comes close.
  const birds = await D(() => {
    const g = window.game; const d = g.debug;
    for (let i = 1; i <= 12; i++) {
      d.teleportIsland(i); g.sim(0.3);
      const st = d.decoStats(); const f = st.flocks.find((q) => q.island === i);
      if (!f) continue;
      const pre = { scattered: f.scattered, scatters: f.scatters };
      const before = st.birdPositions.filter((b) => b.island === i);
      d.teleportPlayer(f.x, f.z); g.sim(1.5);
      const st2 = d.decoStats(); const f2 = st2.flocks.find((q) => q.island === i);
      const dist = (ps) => ps.reduce((a, p) => a + Math.hypot(p.x - f.x, p.z - f.z), 0) / Math.max(1, ps.length);
      return { island: i, pre, post: { scattered: f2.scattered, scatters: f2.scatters }, birds: st2.birds, spreadBefore: +dist(before).toFixed(2), spreadAfter: +dist(st2.birdPositions.filter((b) => b.island === i)).toFixed(2) };
    }
    return null;
  });
  check('life: birds circle the island and scatter when the player comes close', !!birds && !birds.pre.scattered && birds.post.scattered && birds.post.scatters > birds.pre.scatters && birds.spreadAfter > birds.spreadBefore, JSON.stringify(birds));

  // Knockback near an edge never drops the player (control: the same knock in open ground still moves you).
  const knock = await D(() => {
    const g = window.game; const d = g.debug; d.islandSpawns(false); d.setHp(9);
    const inf = d.islandInfo(3); const fp = inf.footprint; const x = inf.main.minX + 3;
    d.teleportPlayer(x, fp.maxZ - 0.45); g.sim(0.3);
    const pit0 = d.getIslandState().pitFalls; const s0 = d.knockStops();
    d.knockPlayer(0, 1); g.sim(1.2);
    const a = d.getIslandState();
    d.teleportPlayer(x, fp.minZ + 0.45); g.sim(0.3); d.knockPlayer(-0.3, -1); g.sim(1.2);
    const b = d.getIslandState();
    const cz = (inf.corridor.minZ + inf.corridor.maxZ) / 2;
    d.teleportPlayer(x, cz); g.sim(0.3); d.knockPlayer(0, 1); g.sim(1.2);
    const c = d.getIslandState();
    return { edgeA: { z: +a.z.toFixed(2), y: a.y, grounded: a.grounded, maxZ: fp.maxZ }, edgeB: { z: +b.z.toFixed(2), y: b.y, minZ: fp.minZ }, pits: a.pitFalls - pit0 + (b.pitFalls - pit0), stops: d.knockStops() - s0, controlMoved: +(c.z - cz).toFixed(2), top: inf.top };
  });
  check('life: knockback at an island edge is clamped (no fall), while open-ground knockback still pushes', knock.pits === 0 && knock.edgeA.y === knock.top && knock.edgeA.grounded && knock.edgeA.z <= knock.edgeA.maxZ && knock.edgeB.y === knock.top && knock.stops > 0 && knock.controlMoved > 0.3, JSON.stringify(knock));

  // Decoration quality: draws for high / low / off at home, a mid island (4, 3 enemies) and a crowded late island (13, 6 enemies).
  const draws = await D(() => {
    const g = window.game; const d = g.debug; const out = {};
    d.resetIslands(); d.loadIslands(); d.islandSpawns(true); d.setHp(9);
    for (const [name, i] of [['home', 0], ['island4', 4], ['island13', 13], ['boss10', 10]]) {
      d.teleportIsland(i); g.sim(0.6);
      const r = {};
      for (const q of ['high', 'low', 'off']) { d.setDecorQuality(q); g.sim(1 / 60); r[q] = d.render().calls; }
      d.setDecorQuality('high'); g.sim(1 / 60);
      r.enemies = d.getIslandState().enemies.length; r.decorDraws = d.decoStats().draws;
      out[name] = r;
    }
    return out;
  });
  console.log(`INFO  life draw calls (high/low/off): ${JSON.stringify(draws)}`);
  const art = await D(() => window.game.debug.artInfo());
  console.log(`INFO  art: ${JSON.stringify(art)}`);
  const regOk = ['grass', 'bush', 'tree', 'rock', 'float_rock', 'bird', 'chest_body', 'chest_lid', 'crate', 'mote', 'carp'].every((k) => String(art.registry[k]).startsWith('model'));
  check('art: Tim\'s island kit dresses the islands (block tops/sides hidden), registry props + v2 characters load, colossus boss unscaled', art.kit && art.blockMeshVisible === false && art.kitTris > 0 && regOk &&
    ['ash_porter', 'rope_wight', 'gull_drone', 'dock_capstan'].every((k) => String(art.files[k]).endsWith('_v2.glb')) && art.shrine === 'home_shrine.glb' && art.bossModel === 'harbor_colossus_v2' && art.bossScale === 1 && art.bossRadius > 1.8,
    JSON.stringify({ kit: art.kit, kitTris: art.kitTris, placements: art.kitPlacements, files: art.files, bossModel: art.bossModel, bossScale: art.bossScale, bossRadius: art.bossRadius }));
  const v025 = { home: 57, island4: 114, island13: 177, boss10: 66 };
  check('life: decoration quality toggle changes draw calls (high > low >= off) and decoration adds <= 15 draws everywhere', Object.values(draws).every((r) => r.high > r.off && r.low >= r.off && r.high - r.off <= 15), JSON.stringify(draws));
  check('life: draw budgets vs v0.2.5 (+15 max): home <= 72, island 4 <= 129, island 13 <= 192, boss <= 81', draws.home.high <= 72 && draws.island4.high <= 129 && draws.island13.high <= 192 && draws.boss10.high <= 81, JSON.stringify(Object.fromEntries(Object.entries(draws).map(([k, r]) => [k, { now: r.high, v025: v025[k], delta: r.high - v025[k] }]))));

  // Pause-menu toggle (pad reachable, persisted).
  await D(() => { const d = window.game.debug; d.teleportIsland(3); d.setDecorQuality('high'); window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP' })); window.game.sim(0.05); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyP' })); });
  await sleep(600);
  const pauseBtn = await D(() => { const b = document.getElementById('btn-decor'); const vis = b && b.offsetParent !== null; const t0 = b?.textContent; b?.click(); return { vis, t0, t1: b?.textContent, saved: localStorage.getItem('chromawake_decor'), q: window.game.debug.decoStats().quality }; });
  await D(() => { window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP' })); window.game.sim(0.05); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyP' })); window.game.debug.setDecorQuality('high'); });
  check('life: pause menu DECOR button cycles quality and persists it', pauseBtn.vis && pauseBtn.t0 === 'DECOR: HIGH' && pauseBtn.t1 === 'DECOR: LOW' && pauseBtn.saved === 'low' && pauseBtn.q === 'low', JSON.stringify(pauseBtn));

  // Evidence: wide view, decoration on vs off.
  await D(() => { const d = window.game.debug; d.islandSpawns(false); d.teleportIsland(3); d.setCamDist(64); d.setDecorQuality('high'); window.game.sim(0.3); }); await sleep(2500);
  await page.screenshot({ path: `${OUT}/islands_wide.png` });
  await D(() => { const d = window.game.debug; d.setCamDist(null); d.teleportIsland(2); window.game.sim(0.3); }); await sleep(2500);
  await page.screenshot({ path: `${OUT}/islands_decor_on.png` });
  await D(() => { window.game.debug.setDecorQuality('off'); window.game.sim(0.05); }); await sleep(1500);
  await page.screenshot({ path: `${OUT}/islands_decor_off.png` });
  await D(() => window.game.debug.setDecorQuality('high'));

  // ---- Audio pack ----
  const aud0 = await D(() => window.game.debug.islandAudio());
  check('audio: ISLANDS pack decoded: 31 one-shots + 7 ogg loops; ambience loops running', aud0.oneShotsLoaded === 31 && aud0.loopsLoaded.length === 7 && aud0.loopsPlaying.length === 5,
    JSON.stringify({ ctx: aud0.ctx, oneShots: aud0.oneShotsLoaded, loops: aud0.loopsLoaded, playing: aud0.loopsPlaying, targets: aud0.ambTargets, cues: aud0.cues }));
  const amb = await D(() => { const g = window.game; const d = g.debug; d.teleportIsland(0); g.sim(0.2); const h = d.islandAudio().ambTargets; d.teleportIsland(12); g.sim(0.2); const i12 = d.islandAudio().ambTargets; d.teleportIsland(3); g.sim(0.2); const i3 = d.islandAudio().ambTargets; return { h, i3, i12 }; });
  check('audio: amb_home / amb_island crossfade by island and amb_layer_1..3 stack with difficulty', amb.h.amb_home > 0 && amb.h.amb_island === 0 && amb.i3.amb_island > 0 && amb.i3.amb_home === 0 && amb.i3.amb_layer_1 > 0 && amb.i3.amb_layer_2 === 0 && amb.i12.amb_layer_2 > 0, JSON.stringify(amb));
  const rec = await D(() => {
    const g = window.game; const d = g.debug; const key = (c, t) => window.dispatchEvent(new KeyboardEvent(t, { code: c }));
    d.islandSpawns(false); d.teleportIsland(3); g.sim(0.2); d.clearCueLog();
    const s0 = d.islandAudio().recallStops;
    key('KeyR', 'keydown'); g.sim(0.6); const active = d.islandAudio().recallActive;
    key('KeyR', 'keyup'); g.sim(0.1); const a1 = d.islandAudio();
    key('KeyR', 'keydown'); g.sim(0.5); const active2 = d.islandAudio().recallActive;
    const inf = d.islandInfo(3); d.teleportPlayer(inf.footprint.maxX + 1.5, inf.center.z); g.sim(1.5); // fall into the void while channelling -> interrupt
    key('KeyR', 'keyup'); g.sim(0.1); const a2 = d.islandAudio();
    key('KeyR', 'keydown'); g.sim(2.3); key('KeyR', 'keyup'); g.sim(0.1); const a3 = d.islandAudio(); const st = d.getIslandState();
    const log = d.cueLog().map((c) => c.key);
    return { active, releasedStops: a1.recallStops - s0, releasedActive: a1.recallActive, active2, pitStops: a2.recallStops - s0, pitActive: a2.recallActive, completeActive: a3.recallActive, cur: st.cur,
      interrupts: log.filter((k) => k === 'recall_interrupt').length, teleport: log.includes('recall_teleport'), pit: log.includes('pit_fall') };
  });
  check('audio: recall_channel loop starts on hold and is cut on early release, on interrupt (pit) and on completion', rec.active && rec.releasedStops === 1 && !rec.releasedActive && rec.active2 && rec.pitStops === 2 && !rec.pitActive && !rec.completeActive && rec.cur === 0 && rec.interrupts === 2 && rec.teleport && rec.pit, JSON.stringify(rec));
  const cues = await D(() => {
    const g = window.game; const d = g.debug; const key = (c, t) => window.dispatchEvent(new KeyboardEvent(t, { code: c }));
    d.resetIslands(); d.loadIslands(); d.islandSpawns(false); g.sim(0.3); d.clearCueLog();
    key('KeyD', 'keydown'); g.sim(1.0); key('KeyD', 'keyup');
    key('Space', 'keydown'); g.sim(0.05); key('Space', 'keyup'); g.sim(1.0);
    d.giveXp(5); const c = d.islandInfo(0).center; d.teleportPlayer(c.x, c.z); g.sim(0.3);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' })); g.sim(0.05); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Escape' })); g.sim(0.3);
    // grass footsteps off the corridor, chest / crate / mote, bird scatter
    const list = d.listSecrets(30); const k = list.findIndex((x) => x.branch); const s = list[k];
    d.teleportPlayer(s.x - 0.6, s.z); g.sim(0.3);
    const inf3 = d.islandInfo(3); d.teleportIsland(3); g.sim(0.2);
    d.teleportPlayer(inf3.main.minX + 4, inf3.corridor.maxZ + 0.8); key('KeyA', 'keydown'); g.sim(0.8); key('KeyA', 'keyup');
    const cr = d.islandPickups().find((p) => p.kind === 'crate' && p.island === 3);
    d.teleportPlayer(cr.x - 1.0, cr.z); key('KeyD', 'keydown'); g.sim(0.05); key('KeyD', 'keyup'); key('KeyJ', 'keydown'); g.sim(0.05); key('KeyJ', 'keyup'); g.sim(0.5);
    for (let i = 1; i <= 20; i++) { const m = d.islandInfo(i).pickups.find((p) => p.kind === 'mote' && p.id.includes(':mote:t')); if (m) { d.teleportIsland(i); g.sim(0.1); d.teleportPlayer(m.x, m.z); g.sim(0.3); break; } }
    for (let i = 1; i <= 12; i++) { d.teleportIsland(i); g.sim(0.1); const f = d.decoStats().flocks.find((q) => q.island === i); if (f) { d.teleportPlayer(f.x, f.z); g.sim(0.5); break; } }
    d.islandSpawns(true); d.teleportIsland(10); g.sim(0.4);
    d.killBoss(); g.sim(1.6);
    return d.cueLog();
  });
  await sleep(300);
  const duck = await D(() => window.game.debug.islandAudio());
  const keys = new Set(cues.map((c) => c.key)); const loaded = new Set(cues.filter((c) => c.loaded).map((c) => c.key));
  const want = ['jump_island', 'land_soft', 'shrine_bank', 'chest_open', 'cue:chest_open', 'cue:crate_break', 'cue:mote_pickup', 'cue:bird_flap', 'boss_arrive', 'boss_defeat', 'new_home'];
  const steps = [...loaded].filter((k) => k.startsWith('step_'));
  const missing = want.filter((k) => !loaded.has(k) && !(k === 'chest_open' && loaded.has('cue:chest_open')));
  check('audio: island cues fire with decoded files (jump/land, stone + grass footsteps, shrine, chest/crate/xp, bird scatter, boss arrive/defeat/new home)', missing.length === 0 && steps.some((k) => k.includes('stone')) && steps.some((k) => k.includes('grass')),
    JSON.stringify({ missing, steps, fired: [...keys] }));
  check('audio: ambience + music duck under the boss stingers', duck.ducked === true && duck.ambBus !== null && duck.ambBus < 0.25, JSON.stringify({ ducked: duck.ducked, ambBus: duck.ambBus, bgmBus: duck.bgmBus }));
  await D(() => { const d = window.game.debug; d.setCamDist(null); d.resetIslands(); d.toTitle(); });
}
check('no page errors during run', errors.length === 0, errors.join('|'));
await browser.close(); server.close();
const failed = results.filter((r) => !r.ok).length; console.log(failed ? `${failed} FAILED` : 'ALL PASSED'); process.exit(failed ? 1 : 0);
