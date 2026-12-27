# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Crest is a 3D racing game for the browser: TypeScript (strict), Three.js for rendering, Rapier (`@dimforge/rapier3d-compat`, WASM) for physics, Vite, pnpm. Tracks and names are original; the car is a third-party fictional model (`public/models/goblin.glb`, CC-BY, credited in the README) fitted to the simulated car by `render/carModel.ts`, with generated shapes (`render/carBody.ts`) as the fallback. No real brands.

Roadmap: M0 scaffold, M1 handling on a test arena, M1.5 feel (gearbox, boost, drift, air control, camera, effects, synthesised sound) M2 (spline-based circuit with elevation, banking and jumps) M3 time attack (lap timer, best lap, ghost) and M5 AI opponents (races) are done. Next: M4 cinematic replay, M6 audio, effects and menus, M7 multiplayer.

## Commands

```sh
pnpm dev                 # Vite dev server
pnpm typecheck           # tsc --noEmit
pnpm test                # vitest run (all tests)
pnpm exec vitest run src/vehicle/vehicle.test.ts          # one file
pnpm exec vitest run -t "lands upright"                   # one test by name
pnpm build               # typecheck + production build
```

There is no linter yet. vitest hides `console.log` from passing tests: to trace a simulation, write the trace to a file. When authoring a track, the geometry tests in `track/track.test.ts` (minimum corner radius, no overlapping stretches, edges above ground) catch most layout mistakes before driving it.

## Architecture

Data flows one way per simulation tick: devices → `DriveInput` → vehicle → physics world → `VehiclePose` → renderer.

- **Fixed step** (`src/core/loop.ts`): the simulation runs at 60 Hz regardless of display rate. `main.ts` runs, in this order, `vehicle.applyInput()`, `world.step()`, `vehicle.capturePose()`. The renderer interpolates between `previousPose` and `currentPose` with the alpha returned by the stepper. Anything that teleports the car must make both poses equal (see `reset()`), or the renderer sweeps the car across the map.
- **`DriveInput`** (`src/core/input.ts`) is the only thing the vehicle knows about the player. Keyboard and gamepad are mapped by pure functions.
- **`VehiclePose` is the only thing the presentation knows about the car.** Car view, chase camera, HUD, effects and sound read the pose and nothing else (rpm, gear, boost, accelerations, slip, landings are all in it). The replay (M4) will record poses per tick and feed them to the same code, not re-simulate from inputs: Rapier is not treated as deterministic here. A new effect that needs new information gets a new pose field, never a side channel into the vehicle.
- **One-off events travel as counters**: `pose.landings` increments on touchdown and consumers compare it with the last value they saw. A boolean "landed this tick" would be missed whenever a frame covers two ticks.
- **Pure rules beside the vehicle**: `vehicle/engine.ts` (gearbox, rpm, drive force), `vehicle/boost.ts` (tank drain and refill) and `vehicle/drift.ts` (when a slide is a drift, and the angle the driver is asking for) are pure step functions with their own tests; `vehicle.ts` only orchestrates them around Rapier.
- **Simulation is renderer-free**: `src/physics` and `src/vehicle` never import Three.js and use the plain `Vec3`/`Quat` shapes of `src/physics/math.ts`. That is what lets `vehicle.test.ts` drive the real car headless in Node. Keep it that way.
- **One source of truth for geometry**: a `Level` (`src/level/level.ts`) is plain data: ground, static boxes, an optional `Track`, a spawn. `physics/world.ts` builds colliders from it and `render/scene.ts` builds meshes from it, both through the same `buildTrackMesh` output. Never give the renderer geometry the physics does not have, except scenery that is deliberately not solid (trees, tufts, boards).
- **The track is its stations**: `track/track.ts` turns a hand-authored definition (control points, banks, jumps) into evenly spaced stations with a full frame each (`forward`, `left`, `up`). Distance along the lap is `index * spacing`. Mesh, collider and scenery come from the stations, and lap progress, the racing line and replay cameras (M3 to M5) must too. `track/lap.test.ts` holds a minimal driver that laps the circuit headless: it is the regression test for "the track is drivable" and the seed of the AI.
- **The racing line is track data** (`track/racingLine.ts`): one point per station with an offset from the centre line, a speed and a braking flag, from a pure function with its own tests. `render/racingLineView.ts` only paints it; the AI (M5) must drive the same line, not compute another.
- **Race rules live in `src/race`**, renderer-free like the vehicle: `lapTimer.ts` times laps from the car's position and the track stations, stepped from the fixed step after `capturePose()`. A lap counts only if the car covered every station from line to line without leaving the track (more than 40 m from the stretch it was on); the finish line is station 0. The best lap per level is kept in `localStorage`.
- **A race** (`race/raceSession.ts`) is renderer-free too: the opponents' cars in the same world as the player's, their drivers, and the rules. `race/race.ts` holds the rules (lights, laps, order, finish) as a function of the cars' positions: progress is counted station by station, so cutting across to another stretch gains nothing. `race/driver.ts` is the opponent: from its pose and the others' it returns the same `DriveInput` the player gives, on the shared racing line. A car that is lost or stranded is put back on the road (`vehicle.place`). After the flag a driver takes over the player's car. `raceSession.test.ts` drives whole races headless.
- **Game modes**: `settings.mode` is time attack or race. `startOver` in `main.ts` begins either from scratch and is the only place that creates or disposes a session. `?mode=race` or `?mode=timeAttack` skips the question at the start, which is what browser tests want.
- **The ghost is recorded poses** (`race/ghost.ts`): one `VehiclePose` per tick of every lap, the fastest counted lap of the session kept and drawn by `render/ghostView.ts` through the same `carView` code as the player's car, placed by lap time. It lives in memory only: a reload keeps the best time but not its ghost. `LapTimes.starts` is the counter that tells a lap has begun, counted or not.
- **Trees are grown in code** (`render/trees.ts`): one shape per species built from bent cards with photographed leaves (`public/textures`), instanced. Those near the camera, or whose shadow can reach the shadow map, are drawn in full; the rest are crossed pictures that the renderer takes of those same shapes at load. `render/woods.ts` decides where they stand, as a pure function of the track with its own tests. The game does not wait for them and runs without them.
- **Ground surfaces** (`render/surfaces.ts`): grass is laid by world position, so the ground and the banks share one material without a seam; the road keeps its painted canvas (lines, wear) and gets grain and relief from photographed tarmac. Detail pictures average half of linear white and are doubled in the shader. Tufts of grass (`render/tuftPlacement.ts`, a pure function with tests, and `render/tufts.ts`) are drawn only near the camera.
- **Trackside** (guardrails, walls, tyres, boards): `track/trackside.ts` decides what stands where as a pure function of the track, and the `Level` carries the result. `render/tracksideView.ts` draws it and `track/barrierBlocks.ts` turns the barriers into solid convex blocks (boards stay decoration). The blocks are taller than what is seen, like a catch fence, and have slanted ends and few seams: a square end, or a mesh of triangles, stops a sliding car dead. Wheel rays ignore them, and every car (`WHEEL_RAY_GROUPS`). `track/barriers.test.ts` crashes the real car into them. A car stopped against one often sits with its floor on the edge of the road and its wheels unloaded: `applyDragFree` in `vehicle.ts` lets the pedals move the body itself then, but never into a wall, which it would climb.
- **The minimap** (`render/minimap.ts`) is an SVG in metres, drawn once from the stations, with one marker per car. It takes a list of poses with a kind: an opponent is an entry with its own colour. The map has +Z up and is not mirrored (`render/mapOutline.ts`, with tests).
- **Camera views** (`render/chaseCamera.ts`): behind the car, behind and higher up, and on board, a player option. From behind the view follows the heading only and stays level; on board it is fixed to the car and leans with it. Holding `V` looks back from any of them. On board there is also a rear-view mirror (`render/mirror.ts`): the scene drawn a second time, small, over the finished picture, reusing the shadows of the frame; `#mirror` in index.html is its frame and decides where it goes.
- **Player options are data** (`settings/settings.ts`): a plain `Settings` object, validated field by field when read from `localStorage`. `render/settingsMenu.ts` (a native `<dialog>`, opened with Escape, which pauses the game) edits it, and `applySettings` in `main.ts` is the one place that pushes it into the game. A new option gets a field, a default, a control and a line there. The debug tuning panel is a separate, development-only tool. Keys that act on the game and not on the car (`P` pause, `C` and `1` to `3` camera) are mapped by `core/shortcuts.ts` and change the same settings.
- Two levels exist: the circuit (default) and the flat handling arena (`?level=arena`), which the handling tests use.
- **Tuning is read live**: `VehicleTuning` (`src/vehicle/tuning.ts`) is a mutable object edited by the debug panel (`src/debug/tuningPanel.ts`); the vehicle pushes it to Rapier every tick. Chassis mass and geometry are the exception: they are baked into the rigid body at creation.

## Conventions that are easy to get wrong

- Axes: +Y up, +Z forward, so the car's right is **-X** and its left is +X. `DriveInput.steer` is +1 for right, `DriveInput.pitch` is +1 for nose down.
- A drift is a state, not a reading of the slide (`pose.drifting`): a handbrake flick in a corner starts it, and while it lasts the vehicle steers the body toward an angle set by throttle and steering instead of leaving it to the tyre model, which cannot hold a slide. Slip angle is signed, positive with the nose left of the path.
- Steering lock outside a drift is capped at what the front tyres can use at that speed (`steering.gripMargin`), so the whole stick or key travel is useful and half lock is about half the turn. Tyre friction grows with speed (`grip.speedGain`) in place of real aero load. After a drift ends, `DriftState.rest` keeps a slide alone from starting another for a moment while the vehicle lines the body up with its path: opposite lock ends a drift, it does not flick the car into one the other way.
- The car has two collision boxes (`createChassis` in `vehicle.ts`). The ground meets one whose floor is higher than the bodywork's (`FLOOR_RAISE`): a flat floor that brushes the edge of the road or a kerb catches on the seams of the ground and throws the car into the air (`track/kerbLift.test.ts`). The barriers and the other cars meet the whole box: with the higher floor alone, hard crashes roll the car over. So every new collider needs its group from `physics/world.ts`.
- Two cars closing fast would pass through each other between ticks. `race/crashes.ts` turns on Rapier's soft CCD (`Vehicle.expectCrash`) for the few ticks before a contact, and only then: left on, it makes the floor catch on kerbs and road edges again.
- Squat, dive and body roll are cosmetic (`render/carView.ts` leans the bodywork from the pose accelerations). The physics chassis is kept stiff on purpose: do not soften it to get visible weight transfer.
- Wheel order everywhere: front left, front right, rear left, rear right.
- Track frames follow the car's convention: `left = up x forward`, a positive `bank` lowers the left edge, mesh rows run left to right and triangles wind to face up.
- The car spawns facing +Z with no rotation, so a track's first station must head +Z (a test checks it).
- Rapier's raycast vehicle: the axle vector must be `-X` for a positive engine force to drive forward; positive wheel steering turns left; `setWheelEngineForce` takes a force (N) but `setWheelBrake` takes an impulse per step (N·s), and a wheel with engine force ignores its brake. Suspension stiffness and damping are per unit of chassis mass.
- The sign conventions above are pinned by `src/vehicle/vehicle.test.ts`. If one of those tests fails after a change, the change is wrong, not the test.

## Verifying a change

Handling changes: run the tests, then drive the real app (`pnpm dev` on a free port, Playwright with real key presses). In dev builds `window.__crest.vehicle` exposes `currentPose`, `forwardSpeed` and `wheelsInContact` for assertions. How the car feels and sounds is judged by the owner, not by tests: audio in particular cannot be checked from a headless browser.
