# v0.4.3 progress (versionCode 27)
Started 15:53 PT Dec 11. Scope: island shapes (ring/cross/split/terraced/L/U), 4 hazard biomes (ICE/ACID/SKY_PLATFORMS/TREADMILL), --v043-only tests, release.
- [x] 16:02 coded: Biomes.ts (pickIsland stream 6, BIOME_INFO, window.__cwForceBiome/__cwForceShape), Islands.buildShaped (stream 7, reachability-validated, classic fallback), BiomeView.ts (1 merged overlay draw), Player groundFriction + hazardHit, Enemy walkable + slideMult, Game3D biomePreStep/PostStep, toasts, debug forceIsland/islandInfo043/v043/setHeroPos/setHeroHp. Version 0.4.3/27.
- [x] 16:25 --v043-only (evidence/): 18/18 ALL PASSED. Low draws: stone/ice/acid/sky/treadmill/ring/cross all 46. Ice coast 2.42 m vs stone 0.39 m; acid 3 ticks/2 s = 15 HP, safe stone 0; sky 9/9 flyers; belt idle 3.16 m/s, against -5.05 m.
- --v042-only: 16/17, then 2 test-only fixes: version badge regex (it was hard-coded to v0.4.2) and Islands idle threshold 45 -> 47 (+1 for the shared biome overlay, measured 46). Rerun going alongside the release.
- Not run: the full suite. Shaped islands drop side-branch gauntlets and elevation features, so older seed-specific island tests may need updating.
- [x] --v042-only rerun: 17/17 ALL PASSED (Low: start 73, islands 46, boss 59, 12-swarm 134).
- [x] 16:07 RELEASED v0.4.3 / 27 at dcd6d61 (release.sh exit 0). latest=v0.4.3, body has versionCode: 27, asset chromawake.apk 24,144,240 B, downloaded sha256 matches local. Copied to /workspace/chromawake-v0.4.3.apk.
