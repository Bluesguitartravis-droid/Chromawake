import puppeteer from 'puppeteer-core';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const ROOT='/workspace/chromawake-3d';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.json': 'application/json', '.glb': 'model/gltf-binary', '.ttf': 'font/ttf' };
const server = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html';
  fs.readFile(f, (e, d) => e ? (r.writeHead(404), r.end()) : (r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }), r.end(d))); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 600000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 720 });
page.on('pageerror', (e) => console.log('ERR', e.message));
await page.evaluateOnNewDocument(() => { localStorage.setItem('chromawake.painterly', 'off'); });
await page.goto(base + '/index.html'); await new Promise((r) => setTimeout(r, 5000));
const args = process.argv.slice(2);
const n = +args[0] || 8; const legacy = args[1] === 'legacy';
const out = [];
for (let seed = 1; seed <= n; seed++) for (const prof of ['first', 'skilled']) {
  const r = await page.evaluate((a) => { window.game.debug.toTitle(); return window.game.debug.simBot(a[0], 40, 1500, a[1], a[2]); }, [prof, legacy, seed]);
  out.push(r.wave); console.log(prof, seed, r.wave);
}
const s=[...out].sort((a,b)=>a-b); console.log('waves', out.join(','), 'median', s[Math.floor(s.length/2)], 'mean', out.reduce((a,b)=>a+b,0)/out.length);
await browser.close(); server.close();
