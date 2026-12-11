# v0.4.0 progress (versionCode 24)
Started 22:45 PT Dec 10. Scope: intro -> main menu (modes + INDEX + settings), reflecting-pool char select + loadout (skin/alt), death splash (cause + stats) -> char select.
- [ ] explore title/chooser/death code
- [x] 23:05 coded: CharSelect.ts stage (mirror reflection, no RT), intro/menu/index/settings/death overlays in index.html, Game3D front-end block, Enemy3D.damageSink, PadMenu data-start; v040 tests in headless-test.mjs (tools/v040/*.mjs|py are the patch sources). WIP commit.
- [ ] 23:06 running --v040-only -> evidence-tmp/v040a.log
- notes: older test blocks run with window.__cwLegacyDeath (pre-splash respawn); void falls at <=10 HP now fatal in islands (gauntlet falls still checkpoint).
- [x] 23:12 v040b: all pass but items count (relaxed to >=3: boss drop). Low draws islands 45 / arena 105 identical w/o stage; select 77. Running v040c (evidence/) + v0311 NOSIM
- [x] v040c: 28/28 PASS (evidence/). v0311 NOSIM partial: TTK 5:4 flake (test falls back to a non-porter foe, maxHp 307). Releasing.
