// v0.3.5 reachability sweep for platforming gauntlets (generator only, no browser): node tools/gauntlet-sweep.mjs [seeds] [islands]
import { IslandChain, islandReachability } from '../src/systems/Islands';
import { gauntletReach, GT_REJECTS } from '../src/systems/Gauntlet';
const nSeeds = Number(process.argv[2] ?? 40);
const maxI = Number(process.argv[3] ?? 40);
const out = { seeds: nSeeds, islands: 0, islandBad: 0, gauntlets: 0, okBase: 0, okFast: 0, firstTry: 0, fallback: 0, maxAttempts: 0,
  kinds: {} as Record<string, number>, hops: 0, dashHops: 0, minWindow: 99, byTier: {} as Record<number, { n: number; plats: number }>, bad: [] as unknown[] };
for (let k = 0; k < nSeeds; k++) {
  const seed = k === 0 ? 1 : (k * 2654435761) >>> 0;
  const chain = new IslandChain(seed);
  for (let i = 0; i <= maxI; i++) {
    const d = chain.get(i);
    out.islands++;
    if (!islandReachability(d.blocks, d.footprint, d.entry, d.exit).ok) out.islandBad++;
    const g = d.branch?.gauntlet;
    if (!g) continue;
    out.gauntlets++;
    const a = gauntletReach(g, 1);
    const b = gauntletReach(g, 1.8);
    if (a.ok) out.okBase++; else out.bad.push({ seed, i, hops: a.hops.filter((h) => !h.ok) });
    if (b.ok) out.okFast++;
    if (g.attempts === 1) out.firstTry++;
    if (g.fallback) out.fallback++;
    out.maxAttempts = Math.max(out.maxAttempts, g.attempts);
    for (const p of g.plats) out.kinds[p.kind] = (out.kinds[p.kind] ?? 0) + 1;
    for (const h of a.hops) { out.hops++; if (h.dash) out.dashHops++; if (h.window > 0) out.minWindow = Math.min(out.minWindow, h.window); }
    const t = (out.byTier[g.tier] ??= { n: 0, plats: 0 }); t.n++; t.plats += g.plats.length;
  }
}
for (const t of Object.values(out.byTier)) t.plats = Number((t.plats / t.n).toFixed(1));
console.log(JSON.stringify(out)); console.log(JSON.stringify(GT_REJECTS));
const fastBad: Record<string, number> = {};
for (let k = 0; k < 6; k++) { const chain = new IslandChain(k === 0 ? 1 : (k * 2654435761) >>> 0); for (let i = 0; i <= maxI; i++) { const g = chain.get(i).branch?.gauntlet; if (!g) continue; for (const h of gauntletReach(g, 1.8).hops) if (!h.ok) { const key = h.kind + (g.plats[h.to].dashGap ? 'D' : '') + (h.to > 0 ? '<' + g.plats[h.to - 1].kind : '<launch'); fastBad[key] = (fastBad[key] ?? 0) + 1; } } }
console.log('fastBad', JSON.stringify(fastBad));
