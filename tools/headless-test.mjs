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
} else {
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
check('no page errors during run', errors.length === 0, errors.join('|'));
await browser.close(); server.close();
const failed = results.filter((r) => !r.ok).length; console.log(failed ? `${failed} FAILED` : 'ALL PASSED'); process.exit(failed ? 1 : 0);
