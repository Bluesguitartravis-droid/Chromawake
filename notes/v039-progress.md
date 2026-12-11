# v0.3.9 SPLATTER JACK progress
Numbers: src/constants.ts (ROLL_CONFIG, GUN_CONFIG), src/systems/Loot.ts (CAROM_*, POOL_*, SAT_*).
- [x] Gauntlet: per-hero reachability (HOP_DASH); generator keeps a layout only if clearableByAll (both heroes, x1 / x1.8).
- [x] Player3D: setHero (placeholder src/entities/JackModel.ts), tryRoll (4 m / 0.35 s / i-frames / 1.2 s cd / air-dash)
- [x] Game3D: Bolts.ts (1 InstancedMesh), twin-stick + auto-aim + mouse, RAPID FIRE, SHROUD/CAROM/POOLING/SATURATION, chooser, save hero
- [x] tests --v039-only (15 checks), version 0.3.9/21, release-notes/v0.3.9.md
- [ ] v039 run with difficulty sim (evidence-tmp/v039b.log), release, full suite
