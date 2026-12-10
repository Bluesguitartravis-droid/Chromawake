// v0.3.3 exposure probe. Usage: node tools/gfx-exposure.mjs [--root DIR]
// ISLANDS island 4, combo tier 0 / 2 / 4 at quality high (painterly on + off) and low: mean HSV saturation of the world
// (frame minus the HUD corners), and the 95th-percentile low-saturation (bone) pixel around the hero and the % of those at >= 250 (#E5E1D8 must not clip).
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const ROOT = path.resolve(arg('--root', '.'));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.json': 'application/json', '.glb': 'model/gltf-binary', '.ttf': 'font/ttf' };
const server = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html';
  fs.readFile(f, (e, d) => e ? (r.writeHead(404), r.end()) : (r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }), r.end(d))); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 600000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage(); await page.setViewport({ width: 960, height: 540 });
await page.goto(base + '/index.html'); await sleep(6000);
const out = await page.evaluate(() => {
  const g = window.game; const d = g.debug; d.freeze(true);
  d.loadIslands(); d.resetIslands(); d.islandSpawns(false); d.teleportIsland(4); g.sim(1);
  const cv = document.querySelector('canvas'); const c2 = document.createElement('canvas'); c2.width = cv.width; c2.height = cv.height; const x2 = c2.getContext('2d', { willReadFrequently: true });
  const grab = () => { g.sim(1 / 60); x2.drawImage(cv, 0, 0); return x2.getImageData(0, 0, c2.width, c2.height); };
  const hsv = (r, gg, b) => { const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b); return { s: mx ? (mx - mn) / mx : 0, v: mx }; };
  const res = {};
  const setups = [['high+post', 'high', true], ['high', 'high', false], ['low', 'low', true]];
  for (const [name, q, post] of setups) {
    d.setDecorQuality(q); d.setPainterly(post);
    for (const tier of [0, 10, 35]) {
      d.setComboTier(tier); g.sim(3); d.hideAdditive(true);
      const img = grab(); const W = img.width, H = img.height; const px = img.data;
      let sum = 0, n = 0, hiSat = 0;
      for (let y = Math.floor(H * 0.12); y < H; y += 3) for (let x = 0; x < W; x += 3) { const i = (y * W + x) * 4; const h = hsv(px[i], px[i + 1], px[i + 2]); sum += h.s; n++; if (h.s > 0.35) hiSat++; }
      const ps = d.playerScreen(); const sx = cv.width / ps.w; const cx = Math.round(ps.x * sx), cy = Math.round(ps.y * sx);
      const bones = []; const R = Math.round(26 * sx);
      for (let y = cy - R * 1.6; y < cy + R; y++) for (let x = cx - R; x < cx + R; x++) { const i = (Math.round(y) * W + Math.round(x)) * 4; const h = hsv(px[i], px[i + 1], px[i + 2]); if (h.s < 0.16 && h.v > 120) bones.push(h.v); }
      d.hideAdditive(false); res[`${name}/tier${tier}`] = { sat: +(sum / n).toFixed(3), vividPct: +(hiSat / n * 100).toFixed(1), boneP95: bones.sort((a, b) => a - b)[Math.floor(bones.length * 0.95)] ?? 0, boneClip: +(bones.filter((v) => v >= 250).length / Math.max(1, bones.length) * 100).toFixed(1), bonePx: bones.length };
    }
  }
  d.setDecorQuality('high'); d.setPainterly(true);
  return res;
});
for (const [k, v] of Object.entries(out)) console.log(k.padEnd(18), JSON.stringify(v));
await browser.close(); server.close();
