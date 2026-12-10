// HUD coverage + screenshots. Usage: node tools/hud-shots.mjs --label before|after [--out evidence]
// Serves the repo root, boots ISLANDS in a "late run" state (the tester's: max tier, 296x combo, 3596 carried, 9 relics) and
// at 720x720 + 1280x720 measures the union area of every painted HUD box in #ui-root (coverage), overlaps and clipping.
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const ROOT = path.resolve(arg('--root', '.')); const OUT = path.resolve(arg('--out', 'evidence')); const LABEL = arg('--label', 'after');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.json': 'application/json', '.glb': 'model/gltf-binary', '.ttf': 'font/ttf' };
const server = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html';
  fs.readFile(f, (e, d) => e ? (r.writeHead(404), r.end()) : (r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }), r.end(d))); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 240000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 720 });
await page.goto(base + '/index.html'); await sleep(6000);
const D = (fn) => page.evaluate(fn);
await D(() => { const g = window.game; const d = g.debug; d.loadIslands(); d.resetIslands(); d.islandSpawns(true); d.teleportIsland(4); g.sim(0.6); d.setHp(5);
  for (const [id, n] of [['glint_lens', 3], ['linseed_oil', 2], ['ochre_tonic', 2], ['sable_brush', 2], ['wayward_comet', 1], ['prism_shard', 1], ['wake_of_colour', 2], ['undying_hue', 1], ['frenzy_varnish', 1], ['gilt_rush', 1]]) d.giveItem(id, n);
  d.setBanked(23637); d.setCarried(3596); d.setCombo(296); g.sim(0.5); });
const measure = () => page.evaluate(() => {
  const W = innerWidth, H = innerHeight; const root = document.getElementById('ui-root');
  const items = []; const painted = (el, s) => (s.backgroundColor !== 'rgba(0, 0, 0, 0)' && +s.backgroundColor.split(',')[3]?.replace(')', '') !== 0) || s.backgroundImage !== 'none' || (parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== 'none');
  for (const el of root.querySelectorAll('*')) {
    if (el.closest('.overlay-backdrop')) continue;
    let hidden = false; for (let e = el; e && e !== root.parentElement; e = e.parentElement) { const s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity < 0.05) { hidden = true; break; } }
    if (hidden) continue;
    const s = getComputedStyle(el); const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (el.tagName === 'IMG' || el.tagName === 'BUTTON' || painted(el, s)) items.push({ id: el.id || el.className || el.tagName, x: r.left, y: r.top, w: r.width, h: r.height, kind: 'box', el });
    else if (own) { const rg = document.createRange(); rg.selectNodeContents(el); const t = rg.getBoundingClientRect(); items.push({ id: el.id || el.className || el.tagName, x: t.left, y: t.top, w: t.width, h: t.height, kind: 'text', el }); }
  }
  // union area on a 1px raster
  const g = new Uint8Array(W * H); for (const it of items) { const x0 = Math.max(0, Math.floor(it.x)), x1 = Math.min(W, Math.ceil(it.x + it.w)), y0 = Math.max(0, Math.floor(it.y)), y1 = Math.min(H, Math.ceil(it.y + it.h)); for (let y = y0; y < y1; y++) g.fill(1, y * W + x0, y * W + x1); }
  let cov = 0; for (let i = 0; i < g.length; i++) cov += g[i];
  // bounding box of the whole HUD (the "it covers 45% of the top" number)
  let bx0 = W, by0 = H, bx1 = 0, by1 = 0; for (const it of items) { bx0 = Math.min(bx0, it.x); by0 = Math.min(by0, it.y); bx1 = Math.max(bx1, it.x + it.w); by1 = Math.max(by1, it.y + it.h); }
  // clipping: text boxes that extend beyond the viewport, or text whose element scrolls/clips its content
  const clipped = items.filter((it) => it.x < -0.5 || it.y < -0.5 || it.x + it.w > W + 0.5 || it.y + it.h > H + 0.5).map((it) => String(it.id));
  const trunc = items.filter((it) => it.el.scrollWidth > it.el.clientWidth + 1 && getComputedStyle(it.el).overflow !== 'visible' && it.el.tagName !== 'IMG').map((it) => String(it.id));
  // overlap between sibling-level HUD groups: top-level painted groups that aren't nested in each other
  const top = items.filter((a) => !items.some((b) => b !== a && b.kind === 'box' && b.el.contains(a.el) && b.el !== a.el)); const ov = [];
  for (let i = 0; i < top.length; i++) for (let j = i + 1; j < top.length; j++) { const a = top[i], b = top[j]; if (a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1) ov.push([String(a.id), String(b.id)]); }
  return { W, H, coveragePct: +(cov / (W * H) * 100).toFixed(1), bboxPct: +(((bx1 - bx0) * (by1 - by0)) / (W * H) * 100).toFixed(1), bbox: [bx0, by0, bx1, by1].map(Math.round), boxes: items.length, clipped, trunc, overlaps: ov.length ? ov : [], };
});
const res = {};
for (const [w, h] of [[720, 720], [1280, 720], [480, 480]]) {
  await page.setViewport({ width: w, height: h }); await sleep(900);
  await D(() => window.game.sim(0.3)); await sleep(1500);
  const m = await measure(); res[`${w}x${h}`] = m; console.log(`${LABEL} ${w}x${h}`, JSON.stringify(m));
  await page.screenshot({ path: `${OUT}/hud_v032_${LABEL}_${w}x${h}.png` });
  if (LABEL === 'after') { // pause inventory
    await page.keyboard.press('Escape'); await sleep(900); await D(() => window.game.sim(0.2)); await sleep(500);
    await page.screenshot({ path: `${OUT}/hud_v032_pause_${w}x${h}.png` });
    await page.keyboard.press('Escape'); await sleep(500);
  }
}
fs.writeFileSync(`${OUT}/hud_v032_${LABEL}.json`, JSON.stringify(res, null, 1));
await browser.close(); server.close();
