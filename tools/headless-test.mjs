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
  window.__rumble = [];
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
  await press(0, 250); await sleep(500);
  check('pad A starts game from title', (await st()).screen === 'playing');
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
  await press(2, 250); await sleep(300); // X strike, no aim stick => faces current facing, should MISS the rear enemy
  const afterMiss = (await page.evaluate(() => window.game.debug.enemies())).find((e) => e.id === before.id);
  const missed = afterMiss && afterMiss.hp === before.hp;
  check('control: strike with no aim does not hit enemy behind', missed, `hp ${before.hp}->${afterMiss?.hp}`);

  await sleep(900); // let cooldown clear
  const f2 = (await st()).player.facingAngle; const cx = -Math.sin(f2) * 2.4, cz = -Math.cos(f2) * 2.4;
  await setup(cx, cz);
  const before2 = await enemyNear(cx, cz);
  const wx = cx / 2.4, wz = cz / 2.4; // world aim dir -> screen stick (inverse of stickToWorld)
  await page.evaluate(([sx, sy]) => window.__axes([0, 0, sx, sy]), [(wx - wz) * Math.SQRT1_2, (wx + wz) * Math.SQRT1_2]);
  await sleep(120);
  await press(2, 250); await sleep(350);
  await page.screenshot({ path: `${OUT}/pad_aimed_strike.png` });
  const afterHit = (await page.evaluate(() => window.game.debug.enemies())).find((e) => e.id === before2.id);
  const hit = !afterHit || afterHit.hp < before2.hp;
  check('right-stick aimed strike hits enemy behind', hit, `hp ${before2.hp}->${afterHit?.hp ?? 'dead'}`);
  const rum = await page.evaluate(() => window.__rumble.slice());
  check('rumble fired on hit (dual-rumble)', rum.some((r) => r.t === 'dual-rumble' && r.duration > 0), JSON.stringify(rum.slice(0, 2)));

  // Aim assist: stick toward +Z, enemy 30deg off in range => facing pulled toward enemy (~0.65*30deg = 0.34 rad)
  await page.evaluate(() => window.__axes([0, 0, 0, 0])); await sleep(800);
  await setup(0, 0);
  const a = (30 * Math.PI) / 180, d = 3.4;
  await page.evaluate(([x, z]) => { window.game.debug.clearEnemies(); window.game.debug.teleportPlayer(0, 0); window.game.debug.spawnEnemy('ash_porter', x, z); }, [Math.sin(a) * d, Math.cos(a) * d]);
  await page.evaluate(() => window.__axes([0, 0, -0.7071, 0.7071])); // right stick -> world (0,+1) i.e. aim +Z
  await sleep(100); await press(2, 120);
  const face = (await st()).player.facingAngle;
  check('aim-assist pulls facing toward nearby enemy', face > 0.2 && face < 0.5, `facing ${face} (enemy at ${a.toFixed(2)})`);
  await page.evaluate(() => window.__axes([0, 0, 0, 0])); await sleep(600);

  // Damage taken => strong rumble. Stand next to an enemy and wait.
  await page.evaluate(() => { window.__rumble.length = 0; window.game.debug.clearEnemies(); window.game.debug.teleportPlayer(0, 0); window.game.debug.spawnEnemy('ash_porter', 1.2, 0); });
  const hp0 = (await st()).player.hp;
  for (let i = 0; i < 40 && (await st()).player.hp === hp0; i++) await sleep(250);
  const hp1 = (await st()).player.hp;
  const rum2 = await page.evaluate(() => window.__rumble.slice());
  check('damage taken triggers strong rumble', hp1 < hp0 && rum2.some((r) => r.strongMagnitude >= 0.9), `hp ${hp0}->${hp1}, rumble ${rum2.length}`);
  await page.screenshot({ path: `${OUT}/pad_after_damage.png` });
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
