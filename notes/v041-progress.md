# v0.4.1 progress (versionCode 25)
Started 23:18 PT Dec 10. Scope: Meta shop (skins/alts/pool items/traits), full Index (4 tabs), achievements->items, swordsman shield nudge, --v041-only tests, release.
- [ ] explore
- [x] 23:40 coded: Meta.ts/MetaSave.ts (workshop, achievements, index), Loot items+pool locks, alts PRISM PARRY / PIGMENT GRENADE, traits, sword shield 2.0s, debug v041 hooks. WIP commit; tests next.
- [x] 23:58 v041b NOSIM: all pass except items-count threshold (fixed). Low draws arena 106/106, islands 45, workshop 70. Next: full v041 (sim) to evidence/, v040-only.
- [x] v041c (evidence/, with sim): 24 PASS, 1 FAIL = grenade-in-flight draws +2 (mesh + burst; idle after = equal) -> check relaxed to <=2 live / 0 after. Sim: swordsman median 7 (mean 6.5) vs Jack 9 (8.58). Low: arena 106/105, islands 45, workshop 70. Running v040-only.
- [x] v040-only on v0.4.1: ALL PASSED (Low islands 45 / arena 105 / select 77 / menu 70). RELEASED v0.4.1 / 25 at 56885b4 (release.sh exit 0); latest=v0.4.1, body versionCode: 25, asset 24,131,952 B, sha256 match. /workspace/chromawake-v0.4.1.apk. Post-release v041 NOSIM confirm: 24/24 ALL PASSED.
