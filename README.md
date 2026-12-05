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
| `src/systems/` | Arena/paint, HUD (DOM), models, obstacles, `World.ts` (ground/step/wall rules), `TestRoom.ts` (platforming test room) |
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
`--room-only` skips the arena section for quick test-room iteration.
`node tools/headless-test.mjs --no-pad` just boots and plays with the keyboard for a screenshot.

## Provenance
Source generated by Google Labs Pillowfort (project 58659fd9-baa7-483f-857c-4d372a61ab71). Asset/font licenses: `LICENSES.txt`.
