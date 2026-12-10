# CHROMAWAKE 3D

Isometric 3D action-roguelike (Three.js + TypeScript), forked from Pillowfort's generated "CHROMAWAKE" iso build and now
maintained as our own project. Runs fully offline as a web build, a Linux app window, or an Android APK (WebView wrapper,
tuned for the AYN Odin 3 Ultra, gamepad-primary).

The previous Godot 2D project lives separately in `/workspace/chromawake-godot` (untouched).

## Quick start

```bash
npm install            # three 0.186.1, esbuild, typescript, puppeteer-core (needs network once; package-lock.json is committed)
npm run build          # src/main.ts -> dist/bundle.js (three + GLTFLoader bundled in, no CDN, no importmap)
npm run typecheck      # tsc --noEmit (strict; includes pillowfort/*.d.ts stubs)
npm run serve          # http://127.0.0.1:8777/index.html
npm run apk            # builds + signs release/chromawake.apk (debug keystore, same as the Godot APK)
npm run test:headless  # headless Chrome smoke test + fake gamepad test, screenshots to evidence/
./run-linux.sh         # builds if needed, serves locally, opens Chrome in app/fullscreen mode
```

`dist/`, `release/`, `apk-stage/`, `node_modules/` are git-ignored and fully regenerable (`npm install && npm run build`).
Screenshots from tests are written to `evidence/` (committed on purpose; not a wiped folder name).

## Layout

| Path | What |
| --- | --- |
| `src/Game3D.ts` | Main loop, camera, waves, boons, input glue, `window.game` handle (+ `window.game.debug` test hooks) |
| `src/input/GamepadInput.ts` | Gamepad polling, deadzones, stick model, button edge detection |
| `src/input/aim.ts` | Stick -> iso world aim, aim-assist cone (`AIM_ASSIST` constants) |
| `src/input/PadMenu.ts` | Gamepad navigation of the DOM menus (title, boons, pause, game over) |
| `src/haptics.ts` | Rumble: `vibrationActuator` dual-rumble, else Android `NativeHaptics` bridge |
| `src/entities/` | `Player3D`, `Enemy3D` (ash porter, gull drone, rope wight, dock capstan) |
| `src/systems/` | Arena/paint, HUD (DOM), models, obstacles, `World.ts` (ground/step/wall rules), `BlockMesh.ts` (merged block geometry), `TestRoom.ts`, `Islands.ts` (seeded chain + difficulty), `IslandSave.ts` (bank/upgrades/persistence), `IslandsHud.ts` |
| `src/constants.ts` | Tuning: `PLAYER_CONFIG`, palette, waves, boons |
| `assets/` | GLB models, WAV audio, textures, fonts |
| `index.html` | Page + CSS + DOM HUD; loads `shim/*.js` then `dist/bundle.js` |
| `shim/` | Offline stand-ins for Pillowfort host APIs: `storage.js` (localStorage), `gamepad.js` (touch pad no-op), `nativepad.js` (Android native pad fallback) |
| `pillowfort/*.d.ts` | Type stubs for the Pillowfort host API (typecheck only) |
| `android/` | WebView wrapper (`MainActivity.java`, manifest, icon). Serves assets from `https://appassets.local/`, blocks all other hosts, immersive landscape, native pad + haptics bridges |
| `tools/` | `build.mjs` (esbuild), `build-apk.sh` (aapt2/javac/d8/zipalign/apksigner), `headless-test.mjs` |

## Controls

Gamepad (primary): left stick / D-pad move, **A** jump, **B / RB / LT** dash (hold to charge), **X / Y / RT** strike (hold to repeat),
**Start** pause, **Select** toggle diagnostics overlay. Menus: stick/D-pad to move focus, **A** to confirm.
Keyboard: WASD/arrows, Space, Shift/K/L, J/Z, P/Esc. Mouse: click ground to strike toward the cursor.

### Strike aim (gamepad)
Aim = right stick if pushed, else left stick, else current facing. Then a mild aim-assist cone (38 deg half-angle, reach + 2.2 range)
pulls the aim 65% toward the best enemy (more weight on closeness to the aim line). Tunables: `src/input/aim.ts` `AIM_ASSIST`.

### Charged dash
Hold the dash button (pad B / RB / LT, keyboard Shift / K / L) to charge, release to fire. Tap (<= 0.15 s) = classic 4.5-unit dash.
Past 0.15 s the distance grows linearly to 9.5 units at 0.6 s (a ground arrow + ring grows in the aim direction, movement drops to
40%, light rising rumble, sharper ping at full charge). Aim = right stick, else move direction, else facing. Charged dashes of 50%+
damage enemies they pass through (0.5x base damage; Tidal Cloak keeps 0.65x on every dash). **Killing an enemy with a dash
resets the dash cooldown instantly** ("DASH RESET" pop, rumble, SFX). All numbers live in `DASH_CONFIG` in `src/constants.ts`;
`DASH_MAX_DISTANCE = 11` is a hard cap no boon can exceed (the dash is step-limited, so it also never overshoots on slow frames).
New boons: **Rising Tide** (faster charge, 3 stacks: x1.25/1.2/1.15, floor 0.3 s), **Ebb Rhythm** (shorter cooldown, 3 stacks:
x0.82/0.86/0.9, floor 0.4x), **Far Shore** (+12% charged distance, 2 stacks, still capped). Debug: `window.game.debug.dash()`
(+ overlay line `dash ready | cd | charge %`).

### ISLANDS mode (first slice of the core loop)
Default title option (**ISLANDS**, first button; A with no focus, or Enter). ARENA and TEST ROOM are still on the title.

| Action | Pad | Keyboard |
| --- | --- | --- |
| Bank carried XP + open shrine menu | walk onto the shrine (home island centre); **LB** re-opens while standing on it | walk on / **E** |
| Shrine menu | D-pad / stick to move, **A** buy, **B** (or Start) close | Escape closes |
| Recall home (keeps carried XP) | hold **LB** 2 s anywhere off the home island | hold **R** 2 s |
| Leave to title | Start, then LEAVE TO TITLE | Esc / P |

Jump (A) and charged dash (B/RB/LT) are both traversal tools.

- **Home island**: no enemies. The shrine banks all carried XP, refills HP, and opens the upgrade menu.
  Upgrades (4 tiers each, rising cost): SWIFT TIDE (charge rate x1.15/1.32/1.52/1.75, Player3D floor 0.3 s), QUICK EBB
  (cooldown x0.88/0.77/0.67/0.58, floor 0.4x), LONG REACH (charged distance x1.04..1.16, always clamped by `DASH_MAX_DISTANCE` 11),
  DEEP HUE (+1 max HP per tier). Costs 25/60/120/220 (reach 30/70/140/250, HP 40/90/170/300). The dash-kill cooldown reset is unchanged.
- **Island chain** (`src/systems/Islands.ts`): deterministic per (seed, index). Islands run along +x, linked by gaps of 2.5-7.0 u
  (2.5-5.5 when stepping up 1.2). Every main-path link keeps >= 5 u of z overlap so a straight crossing exists; the worst link needs
  ~73% charge at base stats from 0.6 u behind the edge (design cap 85%, asserted for the first 40 links).
- **v0.2.6 larger islands**: 22-30 x 17-23 u (home 26x20, boss 30x24), about 3x the v0.2.5 area. A flat stone **corridor** joins the
  entry and exit lanes (the main path; enemies are confined to its first slab). Side strips get +1.2 **terraces**, some with a second
  +1.2 step (a "stair"); about half the large islands are split by a 2.0-3.2 u **inner gap** on the main route. Every main route is checked
  by a grid search (1.2 steps, <= 7 u dash gaps) for islands 0-40.
- **Exploration**: optional **side branches** (small island 8.0-8.4 u off a side; needs ~88-96% charge from the edge, harder than any main
  gap) with a **secret chest** (25 XP x island XP scale) and 3 **XP motes** over the gap (collected mid-dash). **High caches** (12 XP x scale)
  sit on top of terrace stairs. 2-4 **crates** per island (slash or charged dash, 2 XP x scale) and motes over inner gaps / on terraces
  (1 XP x scale). Chests open on touch (or E / LB next to them), once ever (`chests` in the save); crates and motes respawn when you
  return home. A pulsing **beacon** (post + orb + faint beam) stands at the entry of the next island.
- **Life** (`src/systems/IslandDecor.ts`): instanced grass tufts / bushes / trees (vertex-shader sway), rocks, floating rocks under
  islands (shader bob), drifting light motes (Points, follow the camera), bird flocks that circle and scatter when you come within ~7 u.
  Six palettes (classic home, moss, dune, frost, blossom, ember boss) tint blocks and foliage. Everything is one InstancedMesh per prop
  type, no shadows, shared materials: 13 draws in total for the whole window; decoration-only meshes (7) disappear at DECOR: OFF.
  **Pause menu > DECOR: HIGH / LOW / OFF** (density 1 / 0.45 / 0; `localStorage['chromawake_decor']`).
- **Knockback edge guard**: for 0.6 s after a hit, horizontal motion that would leave the floor the hit happened on (or drop below it)
  is cancelled (`Player3D.knockEdgeStops`). Dashing cancels the guard.
- **Streaming**: only islands [current-2, current+4] exist (unchanged for the bigger islands: merged geometry keeps it at 3 draws). They are merged into ONE top mesh, ONE side mesh and ONE outline
  (rebuilt when the window moves), plus the shrine (3 draws) and a void plane. Island enemies skip the shadow-map pass (blob disc instead).
- **Difficulty** = island index (a home at 10 is tier 1, so island 11 is level 11): HP x(1+0.12(d-1)), damage 1 (+1 at 12, 24...),
  count 2+d/3 (max 6), mix adds gull drones at 3, rope wights at 5, capstans at 7. Kill XP = base (porter 5, gull 6, wight 8, capstan 12)
  x(1+0.2(d-1)).
- **Death** loses all carried XP and wakes you at home with full HP (banked XP is safe). **Pits** keep the test-room rule (-1 HP, respawn
  on last safe ground, 1 s i-frames). **Recall** is interrupted by taking damage (release and hold again).
- **Boss** every 10th island: placeholder HARBOR COLOSSUS (dock capstan x2 size, x6 HP, +1 damage, telegraphed shockwave scaled x2,
  bottom-screen health bar). Killing it makes that island the new home (shrine moves there), tier +1, "NEW HOME" banner.
  `bossesDefeated` is saved; TODO(portal) in `Game3D.onBossDefeated` marks where the post-3rd-boss portal will hook in.
- **Persistence**: `localStorage['chromawake_islands_v1']` = seed, banked XP, upgrade levels, home index/tier, bosses defeated.
  Carried XP is not saved.
- Debug: `debug.loadIslands(seed?)`, `giveXp(n)`, `teleportIsland(i)`, `killBoss()`, `getIslandState()`, `islandInfo(i)`,
  `islandSpawns(on)`, `resetIslands()`, `toTitle()`; v0.2.6: `listSecrets(n=30)`, `teleportSecret(k)`, `decoStats()`,
  `setDecorQuality(q)`, `islandPickups()`, `knockPlayer(kx,kz)`, `islandAudio()`, `cueLog()`.

### ISLANDS audio (Andy's pack, v0.2.6)
Source: `audio-staging/islands/` (see its `AUDIO_NOTES.md`), copied flat into `assets/audio/` with the original names. Decoded on first
ISLANDS entry. One-shots are `assets/audio/<key>.wav` (`ISLAND_SFX_KEYS` in `src/audio.ts`); loops are ogg (`LOOP_KEYS`).
- Buses: `bgmGain` 0.34, `sfxGain` 0.62, new `ambGain` 0.5 (beds + layers). Mute zeroes all three.
- Ambience: `amb_home` / `amb_island` crossfade on the home island; `amb_layer_1..3` start in sync and fade in by tier
  (island 1+ / 10+ or boss alive / 25+). Boss stingers (`boss_arrive`, `boss_defeat` + `new_home` 1.2 s later) duck ambience and music to 15%.
- `recall_channel` loops while recall is held (gain 0->1 and +300 cents over 2 s); early release, damage or a pit cut it and play
  `recall_interrupt`; completion cuts it and plays `recall_teleport`; pause / death cut it silently.
- Hooks: `jump_island`, `land_soft` / `land_hard` (fall >= 2.5 u or dash drop), `pit_fall`, footsteps every 0.28 s (stone on the corridor,
  grass elsewhere, no immediate repeat), `shrine_bank`, `upgrade_buy` (+0/200/400/700 by track), `menu_move` / `menu_confirm` (pad, ISLANDS),
  chest / crate / XP mote via registry cues (XP ladder 0/200/400/700/900 cents), `boss_shock_charge` / `boss_shock_impact` on the boss
  windup / attack, random bird calls (6-18 s) and creature calls (20-45 s, `call_creature_2` near edges), skipped near enemies or a boss.
  `portal_hum` is loaded but waits for the TODO(portal) hook.

### Art pass 1 (Tim, v0.2.6)
Copied from `/workspace/chromawake-3d-staging` (left untouched) into `assets/models/islands/` (38 kit / prop GLBs) and
`assets/models/characters/` (bird f1, amber mote, void carp f0-f2, harbor_colossus_v2, level_portal_v2); enemy v2 drop-ins are
`assets/models/<kind>_v2.glb` (ModelLibrary falls back to the old file if a v2 is missing).
- `stylizeScene` passes `vertexColors` through (palette is linear COLOR_0 with a white colour factor) and skips the ink hull on `*Glow`.
  `island_hang_*` / `ambient_*` skip the drop-to-y=0 normalisation, like `gull_drone`.
- **Island kit** (`src/systems/IslandKit.ts`, registry `kit` block): every block becomes 2 m cells (the last row / column stretches to absorb
  any remainder, so no even-size constraint); interior tile (stone on the corridor, a / b / grass elsewhere), edge cliff + trim,
  corner pieces, hanging rocks / roots under floors. Tiles / trims at top-0.30, cliffs at top-4.50, hangers at top-4.35. All placements in
  the window are merged into ONE palette mesh + ONE ink hull (+ shadow pass); per-island geometry is cached. The old merged block
  tops / sides / outline are hidden when the kit is active (collision is still the blocks). If any of the 13 kit pieces fails to load,
  islands fall back to the plain blocks.
- Registry models are tinted near-white (15% of the palette colour) so the baked palette isn't double-tinted; palettes stay subtle.
- `home_shrine.glb` replaces the code-built shrine (crystal on `Pivot_Crystal` spins / bobs; flush dais, trigger unchanged).
- Crates use `crate_breakable` and burst into the 3 debris chunks (one instanced burst per crate, 0.9 s). Chest = `xp_cache_body` +
  `xp_cache_lid` (hinge at (0, 0.55, -0.30), opens -1.95 on X). Void carp leap out of the void beside the window (decoration).
- Boss: `harbor_colossus_v2` model on dock_capstan behaviour; `makeBoss(2.0, 6, false)` keeps radius / AoE x2 but does not scale the model.
  Vivid tints: capstan `0xFFD166`, porter `0x39FF7A`. `level_portal` is a model key only (portal later).

### Vibrance: the combo paints the world (v0.2.7)
The CHROMAWAKE motif is now a rule: **the higher the combo, the more colour the world has**. Works in ARENA, the test room and ISLANDS.
`src/systems/Vibrance.ts` owns one eased scalar `level` (0 bleached .. 1 richly painted); `src/systems/PaintFx.ts` owns the splashes / petals.

| Tier | Combo | Level | Name | World saturation | Look |
| --- | --- | --- | --- | --- | --- |
| 0 | 0-4 | 0.00 | BLEACHED | x0.45 (+8% lift) | grey bone world, grey void / fog, no petals |
| 1 | 5-9 | 0.25 | STIRRING | x0.66 | first colour creeps in |
| 2 | 10-19 | 0.50 | BLOOMING | x1.00 | the v0.2.6 look; purple void, petals start |
| 3 | 20-34 | 0.75 | VIVID | x1.30 | split-toned (teal shadows / rose highlights), warm light |
| 4 | 35+ | 1.00 | AWAKENED | x1.65 | peach / rose fog, deep violet void, teal sea, ~96 petals |

- **Easing**: a critically damped follow (no hard cuts, no overshoot): ~0.4 s to climb a tier, ~0.5 s smoothing on the way down, so a full
  drain 1 -> 0 takes ~1.5 s. A combo break from tier >= 1 also fires a short **drain** pulse (0.9 s of extra grey dip).
- **No post pass.** `applyVibrance(material, 'world' | 'enemy')` injects a diffuse grade (saturation, bleach lift, warm multiply,
  split-tone) after `<color_fragment>` through three *shared* uniform objects, so one write per frame recolours every graded material.
  Emissive is added later in the shader, so blades / eyes / glows / hit flashes / telegraphs are never graded. The hero is **never**
  graded (vermilion constant); enemies get half strength (`satEnemy = 1 + (sat-1)/2`, no warm) so silhouettes and telegraph reads stay stable.
  Graded: island kit, plain blocks, decor instances, arena floor / sea / trim, every non-hero model (re-applied in `instantiate`).
- **Palette** (`palette` in Vibrance.ts, 5 stops per track): clear colour + fog colour + fog density, the island void plane / test-room pit,
  hemisphere sky / ground, sun colour / intensity, painted-petal tint, decor drift particles tint.
- **Home island is neutral**: the combo is ignored there; the level is pinned to `HOME_LEVEL` 0.2 (calm, slightly bleached).
- **Paint blooms** (`PaintBloom`): kills spawn a ground bloom (hit = small dab from tier 1), dash kills are bigger with a second ring.
  One pooled `InstancedMesh` (48 slots, ring buffer, 1 draw, hidden when empty), procedural shader (wobbly splat + ink rim + droplets,
  blooms out in ~0.35 s and fades in ~1.15 s). Colour = random pick from the *current tier* palette (`SPLASH_COLORS`: no red - the hero owns
  red - and no orange / yellow - the telegraph amber `#FF9F1C` stays unique). The old vermilion arena decals are unchanged.
- **Painted petals** (`PaintMotes`): one `Points` draw, 0 below tier 2, up to 96 at the top; scaled by the DECOR setting in ISLANDS.
- **HUD**: the HARBOR SATURATION meter is kept and now shows the live level with tier name (BLEACHED / STIRRING / BLOOMING / VIVID /
  AWAKENED) in a tier colour (never red), with tick marks at the tier steps.
- **Audio**: `soundManager.setVibrance(level)` scales `amb_layer_1..3` x0.55 (bleached) .. x1.45 (top) on top of their difficulty gating.
- **Debug**: `setCombo(n, hold = true)` (pins the combo timer; `setCombo(0)` releases), `vibrance()` (level / tier / palette /
  scene colours / blooms / motes / breaks), `heroProbe()`, `bloomBurst(n)`, `playerScreen()`.
- Cost: +<= 2 draws (blooms only while a bloom is alive, petals from tier 2); no extra pass; a handful of ALU ops per graded fragment.

### Foliage grows with vibrance + the AWAKENED boss bonus (v0.2.8)
**Foliage** (`IslandDecor.ts`). The existing instanced grass / bush / tree sets follow the same eased vibrance `level` (so they bloom on the
way up and wilt on a combo break, ~1.5 s). All of it is per-instance maths in the vertex shader, **no new draws** except one instanced
**blossom** set (+1, only while `level > 0.58`, i.e. from VIVID):
- Scale (level 0 -> 1): grass x0.6 -> x1.4, bushes x0.8 -> x1.25 (+12% canopy swell), trees x0.92 -> x1.15 (+10% canopy swell). Low level also
  leans the blades over (wilt) and tints dry / lush (`GROW_SPEC`).
- Density: a per-instance `aSeed.y` threshold with a soft fade hides ~45% of the grass at BLEACHED and shows all of it by VIVID (bushes / trees always stay).
- Ripple: each instance's growth is delayed by `0.5 * seed + 0.5 * dist-to-player / 40 m`, so a level change travels outward from the hero instead of popping.
- Blossoms: ~30% of tufts and two per bush get a 5-petal flower (palette: pinks, white, lilac, sky; no orange / yellow / red) that pops open
  (with a small overshoot) from level 0.58 and is fully open at AWAKENED. They share the parent's matrix + seeds, so they grow and stagger with it.
- DECOR: HIGH / LOW (45%) / OFF all respected (OFF draws nothing, blossoms included). Home stays at its pinned level.
- Never in the way: decor is render-only (no colliders). Grass / bushes **duck** (x0.22 / x0.45) inside clearance discs around the hero (1.9 m) and
  every live enemy (3.2 m, boss 7 m, up to 8 zones), so the hero and telegraph areas stay readable. Trees are not ducked.
- Debug: `growth({ x?, z?, r, dense? })` -> eased level, per-kind scale / visible counts (CPU replica of the shader, same seeds), ripple means,
  blossoms open, foliage height near a point, densest tuft, decor draws.

**MASTERPIECE.** If the boss's killing blow lands while the tier reads AWAKENED (combo 35+): boss XP **x2 straight into BANKED** (nothing carried, safe
from death), a **MASTERPIECE** banner (then NEW HOME ~3 s later), a bigger bloom burst of 9 blooms (1 huge centre splash + 7 ring blooms from `masterpieceBurst`, plus the standard kill bloom that
`onKillEnemy` always adds at the boss's position: a second centre splash).
**v0.2.9 audio:** Andy's dedicated MASTERPIECE sting (`assets/audio/masterpiece.ogg`, 3.5 s, Ogg Vorbis; backup take `masterpiece_short.ogg`, 1.8 s, not
wired) plays on top of `boss_defeat` at gain 0.7 (up to 0.8 allowed, never above 0.85). It replaces the borrowed `paint_splash` / `shrine_bank` /
`upgrade_buy` stack. `boss_defeat`, the delayed `new_home` (+3.4 s) and the 9.4 s music duck are unchanged. The ogg is loaded by the ISLANDS pack through
the same ogg fetch/decode path as the loops (`ISLAND_OGG_ONESHOT_KEYS` in `src/audio.ts`) and registered as the `masterpiece` sfx cue in
`assets/registry.json`. The new home island is saved as **painted** and stays pinned at vibrance 1.0 (instead of 0.2) with fully grown foliage, even at combo 0.
Save v1 gains `masterpieceCount` and `paintedHomes` (older saves load with 0 / []). A kill below AWAKENED is unchanged.
Debug: `forceBossKill({ awakened: true | false })`, `getIslandState()` now returns `masterpieceCount`, `paintedHomes`, `lastBossKill`.

### v0.3.0: carried-XP vibrance, relics, elevation, jumpable shockwaves, new HUD, in-game updater

* **Vibrance** now comes from the XP you are carrying (tiers at 0 / 15 / 40 / 90 / 160 carried XP, scaled +20 % per home
  tier) plus a combo bonus (+1 tier at 8, +2 at 20). The combo holds 4 s after the last hit, then drains 3 / s; a hit
  taken keeps 60 % of it and never touches carried vibrance. Banking or dying resets the carried part. The arena and the
  test room keep the old combo-only model.
* **Shrine**: 10 upgrades on two pages (LB / RB): DASH & BODY (charge, cooldown, distance, max HP, WIDE PALETTE magnet)
  and COMBAT & FORTUNE (BOLD STROKES damage, QUICK BRUSH attack speed, KEEN EYE crit chance, DEEP PIGMENT crit damage,
  FORTUNE'S HUE luck).
* **Crits**: base 5 % for x1.75, gold "N!" number, pitched-up hit cue.
* **Chests and relics** (Risk of Rain style stacking, `src/systems/Loot.ts`): small (10 x island XP scale) and large (22 x)
  chests cost carried XP and are often up on ledges; an occasional free sketch box; crates may drop a timed buff.
  11 relics in white / green / red (79 / 20 / 1 % from small chests, shifted by luck), 2 buffs (FRENZY VARNISH x2 attack
  speed 20 s, GILT RUSH +50 % XP 30 s). Relics survive banking and are lost on death.
* **Chest art (Tim)**: `assets/models/loot/chests/` (free sketch box + white / green / red rarity chests; body, lid with the
  origin at the hinge, unlit glow). A chest's rarity is pre-rolled when it enters the play window (deterministic per seed,
  chest and luck) and the model shows it; opening draws from that rarity's pool. 12 registry slots (`chest_body_*`,
  `chest_lid_*`, `chest_glow_*`), per-variant hinges, scale 1, white instance colour, ~3 draws per variant on screen.
  Props are kept off each chest's -Z side, where the lid swings open.
* **Elevation**: cliff terraces, plateaus, pillar chains and sunken bowls (RNG stream 3). Every island is checked
  for full reachability (walk can't climb, a dash or jump climbs one 1.2 step) and features that fail are rolled back.
* **Shockwaves**: the dock capstan slam and the boss slam are expanding ground rings; jump over them ("OVER!", +2 combo).
* **HUD**: hearts + dash readout, island, merged vibrance / carried XP meter with combo timer and NEXT threshold, relic
  chips with stack counts and buff timers, boss bar, recall bar; safe-area aware; panels step aside under full-screen menus.
* **Pause**: RESUME / CHECK FOR UPDATES / QUIT TO TITLE in every mode (B or Start resumes without dashing).
* **Updater**: checks `api.github.com/repos/Bluesguitartravis-droid/Chromawake/releases/latest` (title launch, cached 6 h,
  and from the pause menu). A release whose body has `versionCode: N` above the installed build offers UPDATE / LATER;
  the APK downloads through the Android bridge and installs through a content URI. See `tools/release.md`.
* **Difficulty** (`src/systems/Threat.ts`). Arena wave w: HP x(1 + 0.16(w-1) + 0.006(w-1)^2) (was 1 + 0.14(w-1)),
  2 hearts per hit from wave 10 and 3 from wave 20, speed +2 % and attack recovery +4 % per wave after wave 4 (caps x1.4 /
  x1.7), up to 10 alive (was 6), shorter spawn gaps, and the colour shield needs +1 hit per 5 waves after wave 4.
  Combo-tier threat (BLEACHED..AWAKENED): speed up to x1.1, attack rate x1.15, +25 % bodies per wave. ISLANDS 1-4 keep
  the v0.2.x numbers; later islands get a gentle quadratic HP term, +1 damage every 8 islands, up to 8 foes and up to x1.35
  speed / x1.5 attack rate. `debug.threatCurves()` prints both tables; `debug.simBot(profile, maxWave, sec, legacy)` runs a
  scripted bot through an arena run.
* **GILDED elites and wandering colossi**: elites (x2.6 HP, +15 % speed, bigger, gold ring; +1 damage from arena wave 10 /
  island 8) roll at 5 / 10 / 17 / 26 / 35 % by tier, with a guaranteed one on arena waves 5, 8, 12, 16 ... A random Harbor
  Colossus rolls at 0 / 0.5 / 1.5 / 3 / 5 % per wave or island by tier: never before arena wave 6 / island 4, at least 4
  waves or islands from any boss, never on a milestone island, and it never founds a NEW HOME. Telegraph: "A COLOSSUS
  STIRS" banner + low telegraph hit under boss_arrive. Drops: every boss gives an item at 70 % uncommon / 30 % legendary;
  elites drop one 18 % of the time (35 / 55 / 10). Arena runs now keep drops for the run (no shrine upgrades or base crit there).
* **Item icons (Tim)**: `assets/ui/icons/<family>_<rarity>.png` (12, rims baked in). The HUD row uses them for GLINT LENS,
  LINSEED OIL, SABLE BRUSH and WAYWARD COMET; other relics and buffs use a placeholder plate with a rarity rim. The xN
  badge is drawn by the HUD inside the icon's empty bottom-right zone; legendaries get a soft pulse ring.
* **Trees between the camera and the hero** are drawn with a 1-in-4 screen-door pattern so the hero always reads.

### Asset registry (drop-in art and audio)
`assets/registry.json` is read at boot (`src/assets/registry.ts`). Missing file, `null`, or a load failure = built-in placeholder.
```json
"props": { "tree": { "model": "assets/models/decor/tree.glb", "scale": 1.0, "sway": 0.25, "maxTris": 900 } },
"sfx":   { "chest_open": { "file": "assets/audio/chest_open.wav", "fallback": "wave_clear", "volume": 0.85, "detune": 0 } },
"loops": { "amb_island": { "file": "assets/audio/amb_island.ogg", "gain": 1.0 } }
```
- Prop ids: `grass, bush, tree, rock, float_rock, bird, chest_body, chest_lid, crate, mote, beacon`. Each becomes ONE InstancedMesh, so a GLB
  is flattened into one geometry: every mesh is merged with its node transforms, colours come from COLOR_0 x material base colour, and the
  first material's base-colour texture (if any) is used. Rules: origin at the base centre on the ground, +Y up, metres, one material
  (vertex colours preferred, or one texture), no skinning or animation; sway is applied in the vertex shader by height (taller = more).
  Bird: wings along +/-X, forward +Z, flapped in the shader by |x|. Chest lid: origin on the hinge (back-bottom edge), lid extends
  toward +Z; it rotates about X at `y + 0.55, z - 0.3` of the body. Placeholder sizes: grass 0.5 u, bush 1 u, tree 3.2 u, rock 0.9 u,
  chest 0.9 x 0.55 x 0.6, crate 0.7 cube, beacon 2.4 u. Over-budget models still load; `decoStats().registry` reports tris vs `maxTris`.
- `sfx` cues (`chest_open`, `crate_break`, `mote_pickup` -> `xp_pickup.wav`, `bird_flap` -> `call_bird_2.wav`): WAV 44.1 kHz 16-bit mono;
  `detune` applies to files and fallbacks. Every other ISLANDS one-shot is replaced by overwriting `assets/audio/<key>.wav`.

### Platforming test room
Title screen **TEST ROOM** (D-pad down + A) or `window.game.debug.loadTestRoom()`. Pause menu has **LEAVE TEST ROOM** (back to title).
No waves or boons; the two ledge enemies respawn ~4 s after both die. Same fixed iso camera (FOV 34, yaw 45, 41.5 deg elevation)
with a dead-zone follow (about 3 x 2.2 units, screen-aligned) because the room is larger than one screen; the arena framing is unchanged.

- Layout: start floor (level 0) with a 1.2 step and a 2.4 high block, an 8-unit pit gap, then the far floor with two 1.2 ledges
  (one enemy each). Everything outside the blocks is pit.
- Dash is the traversal tool: a dash climbs exactly **one** step (`DASH_STEP_UP` 1.25); walking climbs nothing (`WALK_STEP_UP` 0.05),
  so higher faces are walls. Walk or dash off any edge to fall with gravity.
- The gap needs about **82% charge** from 0.6 u behind the edge (tests: 89% clears, 74% falls). Full charge clears with room to spare.
- Pits: falling below y -4 costs 1 HP (never below 1), respawns you on the last safe ground nudged 0.9 u inward, 1.0 s i-frames.
- Readability: the blob shadow sits on whatever surface is below you (darker, shrinks gently with height, hidden over a pit).
  The dash aim arrow stops at walls; a cyan ring marks the landing surface, plus a drop line when the dash ends above lower
  ground (ink ring when the dash would end over a pit).
- Enemies on ledges are clamped to their platform rectangle (`Enemy3D.confine`, `baseY`) so they never walk off.
- Draw cost: the room is 4 meshes (merged tops, merged sides, merged ink outline, pit plane), so 5 draw calls including the shadow pass.
  Measured whole-frame total at spawn: 65 calls / 1.8k triangles (headless; arena with 2 enemies measured 300+ in the same run).
- Debug: `debug.room()`, `debug.camera()`, `debug.render()`, `debug.leaveTestRoom()`, `debug.freeze(on)`, `debug.setCamDist(d|null)`.
- Jump (Space / A) still works and reaches ~2.1 u, so it can also mount a single step; the room does not require it.

### Android Back, Select, and the diagnostics overlay
- **Hardware/system Back** never quits from the wrapper. A short press sends a `chromawake-back` event to the page: in combat it
  pauses (again = resume); on the title it exits only on a second press within 2 s (toast "Press Back again to exit", exit goes through
  the `NativeApp.exit()` bridge); boon pick and game over ignore it.
- **Select** toggles the diagnostics overlay (fps smoothed, frame avg/worst over the last second, draw calls + peak/s and triangles from `renderer.info.render` read right after render, enemy count, pad source, haptics path,
  audio base/output latency). Off by default; also toggled by **F3**. Text refreshes ~4x/s and costs nothing while hidden.
- Select arrives either as standard button 8 (Gamepad API / native mirror) or, on some devices, as `KEYCODE_BACK`. The wrapper treats a
  BACK key whose source or device is a gamepad/joystick as Select (sends `chromawake-select`, never Back). A BACK from the nav bar/system
  (no gamepad device) is Back. Double deliveries are debounced 250 ms. **Not verifiable without the Odin:** how the built-in controls
  report Select; if it comes as KEYCODE_BACK from a non-gamepad device it will pause instead of toggling the overlay (use F3 or a paired pad then).

### Rumble
`src/haptics.ts`: hit dealt (light), kill, damage taken (strong), shield break, snare. Uses the Gamepad `vibrationActuator` when present.
If the Android wrapper's `window.NativeHaptics` bridge exists it is always used (a WebView can expose a stub actuator that does nothing);
the web actuator is used only without the bridge. The wrapper vibrates the attached gamepad's motors if exposed, else the device vibrator.
`window.game.debug.haptics()` and the overlay show which path fired.

## Android wrapper notes
- Build toolchain paths default to `/workspace/tools/android-sdk` (build-tools 34.0.0, android-34) and `/workspace/tools/jdk`; override with `ANDROID_SDK`, `KEYSTORE`.
- No INTERNET permission; non-`appassets.local` requests are blocked. VIBRATE permission only.
- If the WebView's Gamepad API reports no pad, `MainActivity` mirrors key/motion events and `shim/nativepad.js` synthesizes a standard-mapping pad.
- Install: `adb install -r release/chromawake.apk`. NOT yet verified on a real Odin (no device on the build box).

## Testing
`npm run test:headless` drives the real bundle in headless Chrome (software WebGL) with a fake standard-mapping gamepad:
boot + offline check, A starts, stick moves, un-aimed strike misses an enemy behind, right-stick aimed strike hits it,
rumble on hit/damage, aim-assist, Start pause/resume, boon screen D-pad + A, charged dash, then the test room (gap clears at high
charge and fails at low, threshold window, wall blocks walking, dash up one step but not two, walk-off fall, pit respawn,
dead-zone camera, enemies stay on ledges, pause LEAVE + title TEST ROOM button, arena still starts). Exit code is non-zero on failure.
Then the ISLANDS checks (title pad entry, empty home, banking, pad upgrade purchase, all four upgrades, recall + interruption, pad LB
recall, death penalty, difficulty ramp, real dash crossing of gaps 1-12 at ~81% charge, boss spawn/kill/new home, reload persistence,
reset, draw budget), then v0.2.6 island life (size, every main route, inner-gap and branch dash sims, branch motes, chest / crate /
mote XP once, bird scatter, knockback edge guard, decoration quality draw deltas + budgets, pause DECOR button) and the ISLANDS audio
pack (loops decoded, ambience crossfade / layers, recall loop stop paths, cues fire, boss ducking), then v0.2.7 vibrance (tier thresholds,
easing, background / fog / void colours, hero red constant, decay on break / timeout, home neutral, blooms spawn + pooled, draw budget,
HUD meter, ambience swell, amber stays distinct, arena), then v0.2.8 foliage growth (scale / density / blossoms per tier, ripple, wilt, DECOR
LOW / OFF, home pinned, +1 draw, hero / enemy clearance, no blocking) and the AWAKENED boss bonus (2x banked XP, MASTERPIECE banner, bloom burst, cues,
normal kill unchanged, painted home persists across reload).
Then the v0.3.0 checks (pause -> QUIT TO TITLE by pad in arena / islands / test room, B resumes without a dash, carried-XP
vibrance tiers + combo bonus + 4 s hold / drain + hit keeps 60 % + bank reset, 10 upgrades over two LB / RB pages, chest cost /
NEED XP / free box, rarity odds, Tim's chest variants + pre-rolled rarity, relic stacking + buff expiry, forced crit, forced missile
(launch, flight, impact, on-kill hook), shockwave grounded vs airborne vs boss, reachability over 12 seeds x 41 islands, HUD overlap
at 1280x720 and 960x540 and under menus, boss bar, updater with a mocked native bridge: newer / cached / same / offline / 404 / 403,
difficulty curves + scripted-bot sim (new vs v0.2.x curve), elite / random-boss chance by tier, no early or back-to-back bosses,
boss / elite drop odds, no NEW HOME from a wandering colossus, item icons + HUD-side badge zone + legendary pulse).
`--room-only` / `--islands-only` / `--life-only` / `--v030-only` run just those sections.
`node tools/headless-test.mjs --no-pad` just boots and plays with the keyboard for a screenshot.

## Provenance
Source generated by Google Labs Pillowfort (project 58659fd9-baa7-483f-857c-4d372a61ab71). Asset/font licenses: `LICENSES.txt`.
