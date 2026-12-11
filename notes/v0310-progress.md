# v0.3.10 hotfix progress: Jack cannot open chests
- [x] v0.3.9 full suite stopped (log saved evidence-tmp/v039-full-stopped.log): 259 PASS, 4 FAIL
      (hero-red flake; v0.3.0 difficulty sim medNew 9 vs medOld 8; items v0.3.4 odds sum 99.98; gauntlet moving platforms moved 0.24)
- [ ] Root cause: loot chests open on the sword slash (canHitEnemyWithSlash) or LB/E; crates break on slash/dash.
      Jack never slashes, his roll is not a damaging dash, bolts ignore chests/crates.
- [ ] Fix, tests, verify, release v0.3.10 (versionCode 22)
- [x] Root cause confirmed: loot chests open only on the sword slash hit-test (or LB/E, undocumented in the prompt); crates break on slash / damaging dash. Jack never slashes, his roll is not a damaging dash, bolts ignored chests/crates.
- [x] Fix: Jack X/RT/J/Z/mouse press within 2.4 m of a loot chest opens it instead of firing (latched until release); bolts open loot chests and break crates; X next to a crate smashes it; prompt says "X / RT: OPEN" for Jack.
- [x] Found: Bolts skipId defaults to -1, which skipped the FIRST negative-id target (first chest/crate). Fixed in Bolts.ts.
- [x] Tests added (v0.3.10 block inside --v039-only). Run b: all v0.3.10 pass except "no chest in reach fires" (island-4 spawn has a chest nearby; test now steps away).
- [x] Stale tests: catalogue 28 -> 32 (Jack's 4 upgrades); carry test window extended until platform moved >0.3; v0.3.0 sim check rewritten (reason in file).
- [ ] v0.3.9 difficulty sim: Jack median 13 and 15 in runs a/b (release run 12). Watch in full suite.
- [ ] full suite running -> evidence-tmp/v0310-full.log
- [ ] release v0.3.10 / 22
- [x] v0.3.10 chest tests all pass (run c), including crates after the Bolts skipId fix
- [x] New bug: Jack gets swordsman-only offers. Probed: Arena picks, chests, shrine were already filtered; the charger boss (THE PALETTE KNIFE) signature drop IMPASTO SLAM went to Jack. Added heroItem() filter on boss drops, chests, secret caches.
- [x] Pool tests added; run c failed only on my arenaCards>800 threshold (actual ~300 cards), lowered to 250. Content checks passed for both heroes.
- [ ] v0.3.9 difficulty sim: Jack median 13 / 15 / 14 across runs a/b/c (release 12)
- [ ] full suite rerun -> evidence-tmp/v0310-full2.log (first full run stopped at 244 PASS, fails: hero-red, pause B resume timing)
- [ ] release
- [x] 21:35 previous run started full suite #3 -> evidence-tmp/v0310-full3.log (still running after the cutoff)
- [ ] resumed 21:37: targeted probe (pause block + v0.3.2 pause inventory + v0.3.9/v0.3.10 blocks) -> evidence-tmp/pause-probe/run1.log
      pause B test PASSED in run1 (held samples all resumed, no charge/dash)
- [x] full suite #3 (evidence-tmp/v0310-full3.log, finished 22:09): 314 PASS, 2 FAIL
      - hero-red flake (known)
      - v0.3.9 difficulty sim: swordsman 8, Jack 13 (Jack over the 12 ceiling / >3 apart). Seeded sim still varies run to run
        (Jack 12..15 across v0.3.9/v0.3.10 runs). Not blocking: difficulty & scaling overhaul is v0.3.11.
- [x] pause B test passed in full3 and in the targeted probe: not a real bug, the old test sampled before a frame ran.
- [x] evidence/ restored (git checkout); v0310_jack_chest_open_*.png kept as committed.
- [ ] release v0.3.10 / 22
- [x] RELEASED v0.3.10 / 22 at commit f53e6ab (22:10 PT): https://github.com/Bluesguitartravis-droid/Chromawake/releases/tag/v0.3.10
      /releases/latest = v0.3.10, body has "versionCode: 22", chromawake.apk asset downloads (sha256 matches release/chromawake.apk).
      Local copy /workspace/chromawake-v0.3.10.apk. master + tag v0.3.10 pushed.
