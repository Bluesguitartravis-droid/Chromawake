# v0.3.9 SPLATTER JACK progress
Numbers live in src/constants.ts (ROLL_CONFIG, GUN_CONFIG).
- [x] Gauntlet: simHop/hopWindow/gauntletReach take a hero (HOP_DASH); generator keeps a layout only if clearableByAll (both heroes, x1 and x1.8).
      Before: Jack failed 12 dash-gap hops of 543 gauntlets (40 seeds x 41 islands); after: 543/543 both heroes both speeds.
- [ ] Player3D: hero switch (placeholder primitive model), roll (fixed 4 m / 0.35 s, i-frames, 1.2 s cd, air-dash)
- [ ] Game3D: bullets (Bolts.ts pooled InstancedMesh), twin-stick aim, auto-aim, mouse aim, alt RAPID FIRE, upgrades
- [ ] Loot: gunslinger attack upgrades (SHROUD ROLL, CAROM GLAZE, POOLING ROUNDS, SATURATION POINT); hero-only upgrade filter
- [ ] Hero chooser overlay after mode pick; persist localStorage chromawake.hero; Islands save `hero` + migration
- [ ] tests --v039-only, evidence, difficulty sim both heroes, full suite, release
