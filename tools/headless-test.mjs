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
const ROOM_ONLY = process.argv.includes('--room-only'); // dev: skip the arena section, run only the test-room checks
fs.mkdirSync(OUT, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.wav': 'audio/wav', '.glb': 'model/gltf-binary', '.ttf': 'font/ttf' };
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
} else if (!ROOM_ONLY) {
  const press = async (i, ms = 400) => { await page.evaluate((i) => window.__btn(i, true), i); await sleep(ms); await page.evaluate((i) => window.__btn(i, false), i); await sleep(150); };
  const st = () => page.evaluate(() => window.game.state);
  // Android Back on the title: first press only toasts, second within 2 s exits via the wrapper bridge.
  await page.evaluate(() => window.dispatchEvent(new Event('chromawake-back'))); await sleep(200);
  check('title Back #1 does not exit, shows toast', (await page.evaluate(() => window.__exit)) === 0 && await page.evaluate(() => [...document.querySelectorAll('div')].some((d) => d.textContent === 'Press Back again to exit' && d.style.display === 'block')));
  await page.evaluate(() => window.dispatchEvent(new Event('chromawake-back'))); await sleep(200);
  check('title Back #2 within 2s exits', (await page.evaluate(() => window.__exit)) === 1);
  await press(0, 250); await sleep(500);
  check('pad A starts game from title', (await st()).screen === 'playing');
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

if (!SKIP_PAD) {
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
  for (let i = 0; i < 3 && fid !== 'btn-testroom'; i++) { await press(13, 200); await sleep(300); fid = await page.evaluate(() => document.activeElement?.id); }
  await page.screenshot({ path: `${OUT}/testroom_title_button.png` });
  await press(0, 300); await sleep(1500);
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
check('no page errors during run', errors.length === 0, errors.join('|'));
await browser.close(); server.close();
const failed = results.filter((r) => !r.ok).length; console.log(failed ? `${failed} FAILED` : 'ALL PASSED'); process.exit(failed ? 1 : 0);
