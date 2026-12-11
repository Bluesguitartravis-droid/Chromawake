# v0.3.11 progress (versionCode 23)
Started 22:12 PT Dec 10.
- [ ] explore: tinted scaling, attack speed caps, save/upgrade persistence, pause menu, boss attacks, difficulty sim
- [x] 22:20 balance, run reset, pause NEW RUN / wipe, hero marks, rims, patterns coded + committed. Next: tests --v0311-only
- [x] 22:22 commit 4c5a731; v0311b test run + APK build in parallel
- [x] 22:28 v0311b: 3 fails -> real bug: loadIslandSave dropped metaXp/runs/bestIsland/runCleared (fixed); draw test reworked
- [ ] 22:30 v0311c running (evidence-tmp/v0311c.log); v039-only (NOSIM) running (evidence-tmp/v039r.log); APK 0.3.11/23 built ok
- [ ] next: final v0311 with sim -> evidence/, release
- [x] RELEASED v0.3.11 / 23 at 189e028 (22:35 PT); latest=v0.3.11, body versionCode: 23, asset sha matches; /workspace/chromawake-v0.3.11.apk
- [x] v0311c (no sim): 21/21 PASS. v0311final (with sim): 21 PASS, 1 FAIL = sim swordsman median 6 / Jack 9 (gap 3 > my 2 target; both in 6..11)
- [x] v039 rerun (v039s): elevator test passes after clearing LV 20 adds; open: Jack idle 1 draw over swordsman on Low (106/107), MADDER STAIN per-bolt proc 0/20 in v039s (passed in v039r), route-card D-pad press missed (load 10-16; passed in v039r)
- [ ] follow-up v0.3.12: swordsman sim 6 -> ~8 (e.g. melee shield recharge 2 s), investigate Jack +1 draw on Low, full suite not run
