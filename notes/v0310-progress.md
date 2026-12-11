# v0.3.10 hotfix progress: Jack cannot open chests
- [x] v0.3.9 full suite stopped (log saved evidence-tmp/v039-full-stopped.log): 259 PASS, 4 FAIL
      (hero-red flake; v0.3.0 difficulty sim medNew 9 vs medOld 8; items v0.3.4 odds sum 99.98; gauntlet moving platforms moved 0.24)
- [ ] Root cause: loot chests open on the sword slash (canHitEnemyWithSlash) or LB/E; crates break on slash/dash.
      Jack never slashes, his roll is not a damaging dash, bolts ignore chests/crates.
- [ ] Fix, tests, verify, release v0.3.10 (versionCode 22)
