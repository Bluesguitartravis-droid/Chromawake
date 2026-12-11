// v0.3.3 graphics pass bench. Usage: node tools/gfx-bench.mjs --label before|after [--out evidence] [--no-shots]
// For quality high / low / off: draw calls + triangles + frame time (sim step + render + GPU sync via a 1 px readPixels; software GL,
// so compare before vs after only) in ISLANDS (island 4, 6 enemies, combo tier max) and the ARENA at waves 5-8.
// Screenshots: evidence/gfx_v033_<label>_<quality>_<WxH>[_arena].png at 1280x720 and 720x720 (high and low).
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const ROOT = path.resolve(arg('--root', '.')); const OUT = path.resolve(arg('--out', 'evidence')); const LABEL = arg('--label', 'after');
const SHOTS = !process.argv.includes('--no-shots');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.json': 'application/json', '.glb': 'model/gltf-binary', '.ttf': 'font/ttf' };
const server = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html';
  fs.readFile(f, (e, d) => e ? (r.writeHead(404), r.end()) : (r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }), r.end(d))); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 600000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 720 });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(base + '/index.html'); await sleep(6000);
const D = (fn, ...a) => page.evaluate(fn, ...a);
await D(() => { window.game.debug.freeze(true); });
const measure = (N) => D((N) => {
  const g = window.game; const d = g.debug; const cv = document.querySelector('canvas'); const gl = cv.getContext('webgl2') || cv.getContext('webgl'); const px = new Uint8Array(4);
  const one = () => { g.sim(1 / 60); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
  for (let i = 0; i < 3; i++) one();
  const ts = []; let calls = 0, tris = 0;
  for (let i = 0; i < N; i++) { const t = performance.now(); one(); ts.push(performance.now() - t); const r = d.render(); calls = Math.max(calls, r.calls); tris = Math.max(tris, r.triangles); }
  ts.sort((a, b) => a - b);
  return { calls, tris, ms: +ts[Math.floor(ts.length / 2)].toFixed(1) };
}, N);
const islands = () => D(() => { const g = window.game; const d = g.debug; d.toTitle(); d.loadIslands(); d.resetIslands(); d.islandSpawns(true); d.teleportIsland(4); d.setHp(90); g.sim(1.0); d.setComboTier(35); g.sim(2.5); d.setHp(90); });
const arena = (w) => D((w) => { const g = window.game; const d = g.debug; d.toTitle(); g.startGame(); g.sim(0.5); d.holdWave(true); d.beginWaveAt(w); g.sim(4); d.setHp(90); d.setComboTier(20); g.sim(0.5); d.setHp(90); }, w);
const res = { label: LABEL, perf: {} };
for (const [w, h] of [[1280, 720], [720, 720]]) {
  await page.setViewport({ width: w, height: h }); await sleep(800);
  for (const q of ['high', 'low', 'off']) {
    await D((q) => window.game.debug.setDecorQuality(q), q);
    await islands(); await sleep(200);
    const isl = await measure(12);
    if (SHOTS && q !== 'off') { await D(() => window.game.sim(1 / 60)); await page.screenshot({ path: `${OUT}/gfx_v033_${LABEL}_${q}_${w}x${h}.png` }); }
    const ar = {};
    for (const wave of [5, 6, 7, 8]) { await arena(wave); ar[`w${wave}`] = await measure(8); if (SHOTS && wave === 6 && q !== 'off') { await D(() => window.game.sim(1 / 60)); await page.screenshot({ path: `${OUT}/gfx_v033_${LABEL}_${q}_${w}x${h}_arena.png` }); } }
    res.perf[`${w}x${h}_${q}`] = { islands4: isl, arena: ar };
    console.log(LABEL, `${w}x${h}`, q, JSON.stringify(res.perf[`${w}x${h}_${q}`]));
  }
}
await D(() => { window.game.debug.setDecorQuality('high'); window.game.debug.toTitle(); });
res.errors = errors;
fs.writeFileSync(`${OUT}/gfx_v033_${LABEL}.json`, JSON.stringify(res, null, 1));
console.log('errors', errors.length, errors.slice(0, 3).join('|'));
await browser.close(); server.close();
