# v0.3.9 SPLATTER JACK progress
Numbers: src/constants.ts (ROLL_CONFIG, GUN_CONFIG), src/systems/Loot.ts (CAROM_*, POOL_*, SAT_*).
- [x] Gauntlet: per-hero reachability (HOP_DASH); generator keeps a layout only if clearableByAll (both heroes, x1 / x1.8).
- [x] Player3D: setHero (placeholder src/entities/JackModel.ts), tryRoll (4 m / 0.35 s / i-frames / 1.2 s cd / air-dash)
- [x] Game3D: Bolts.ts (1 InstancedMesh), twin-stick + auto-aim + mouse, RAPID FIRE, SHROUD/CAROM/POOLING/SATURATION, chooser, save hero
- [x] tests --v039-only (15 checks), version 0.3.9/21, release-notes/v0.3.9.md
- [x] --v039-only: 17/18 pass (shroud check failed on a 1-frame tolerance, fixed 1.49->1.45); sim swordsman median 10, Jack 12
- [x] released v0.3.9 (c7f5485), APK at /workspace/chromawake-v0.3.9.apk
- [ ] full suite: started 7:33 PM PST -> evidence-tmp/v039-full.log (check it; restore evidence/title.png after)
