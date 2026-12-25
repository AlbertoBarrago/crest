# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Crest is a 3D racing game for the browser: TypeScript (strict), Three.js for rendering, Rapier (`@dimforge/rapier3d-compat`, WASM) for physics, Vite, pnpm. All cars, tracks and names are original.

Roadmap: M0 scaffold, M1 handling on a test arena, M1.5 feel (gearbox, boost, drift, air control, camera, effects, synthesised sound) and M2 (spline-based circuit with elevation, banking and jumps) are done. Next: M3 time attack (checkpoints, laps, ghost), M4 cinematic replay, M5 AI opponents, M6 audio, effects and menus.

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
- **Pure rules beside the vehicle**: `vehicle/engine.ts` (gearbox, rpm, drive force), `vehicle/boost.ts` (tank drain and refill), `vehicle/tyres.ts` (sideways force of a tyre from its slip angle and load) and `vehicle/drift.ts` (when a slide is a drift, and the angle the driver is asking for) are pure functions with their own tests; `vehicle.ts` only orchestrates them around Rapier.
- **Simulation is renderer-free**: `src/physics` and `src/vehicle` never import Three.js and use the plain `Vec3`/`Quat` shapes of `src/physics/math.ts`. That is what lets `vehicle.test.ts` drive the real car headless in Node. Keep it that way.
- **One source of truth for geometry**: a `Level` (`src/level/level.ts`) is plain data: ground, static boxes, an optional `Track`, a spawn. `physics/world.ts` builds colliders from it and `render/scene.ts` builds meshes from it, both through the same `buildTrackMesh` output. Never give the renderer geometry the physics does not have, except scenery that is deliberately not solid (trees).
- **The track is its stations**: `track/track.ts` turns a hand-authored definition (control points, banks, jumps) into evenly spaced stations with a full frame each (`forward`, `left`, `up`). Distance along the lap is `index * spacing`. Mesh, collider and scenery come from the stations, and lap progress, the racing line and replay cameras (M3 to M5) must too. `track/lap.test.ts` holds a minimal driver that laps the circuit headless: it is the regression test for "the track is drivable" and the seed of the AI.
- **Race rules live in `src/race`**, renderer-free like the vehicle: `lapTimer.ts` times laps from the car's position and the track stations, stepped from the fixed step after `capturePose()`. A lap counts only if the car covered every station from line to line without leaving the track (more than 40 m from the stretch it was on); the finish line is station 0. The best lap per level is kept in `localStorage`.
- **The ghost is recorded poses** (`race/ghost.ts`): one `VehiclePose` per tick of every lap, the fastest counted lap of the session kept and drawn by `render/ghostView.ts` through the same `carView` code as the player's car, placed by lap time. It lives in memory only: a reload keeps the best time but not its ghost. `LapTimes.starts` is the counter that tells a lap has begun, counted or not.
- Two levels exist: the circuit (default) and the flat handling arena (`?level=arena`), which the handling tests use.
- **Tuning is read live**: `VehicleTuning` (`src/vehicle/tuning.ts`) is a mutable object edited by the debug panel (`src/debug/tuningPanel.ts`); the vehicle pushes it to Rapier every tick. Chassis mass and geometry are the exception: they are baked into the rigid body at creation.

## Conventions that are easy to get wrong

- Axes: +Y up, +Z forward, so the car's right is **-X** and its left is +X. `DriveInput.steer` is +1 for right, `DriveInput.pitch` is +1 for nose down.
- A drift is a state, not a reading of the slide (`pose.drifting`): a handbrake flick in a corner starts it, and while it lasts the vehicle steers the body toward an angle set by throttle and steering instead of leaving it to the tyre model, which cannot hold a slide. Slip angle is signed, positive with the nose left of the path.
- **Sideways grip is ours, not Rapier's.** Rapier's raycast vehicle cancels all sideways motion of a wheel up to a hard limit, which drives like a slot car. Its side friction is switched off (`setWheelSideFrictionStiffness(wheel, 0)`) and `applyTyres` in `vehicle.ts` pushes the chassis at each contact patch with the force `tyres.ts` gives. Rapier still does suspension, drive and braking, limited by `grip.front`/`grip.rear`. The contact patch is computed from the chassis pose of the current tick: `controller.wheelContactPoint` is one step old, over half a metre behind at speed, and using it unbalances the two axles.
- The drift and the handbrake state the sideways grip of an axle as the grip of a tyre already sliding (`drift.rearGripPower`, `grip.rearHandbrake`). Engine drive is cut once the rear tyres are past their peak slip angle (`driveShare` in `tyres.ts`, down to `tyres.minDriveWhileSliding`): without that cut a held drift gathers speed without end, because nothing else takes the engine away from a sliding tyre here. Up to the peak the drive is whole, or the car goes dead on the throttle in every fast corner.
- Full steering lock follows the tyres (`applySteering`): the angle the front tyres can use at that speed plus a margin. Changing `tyres.frontGrip` or `tyres.peakSlipAngle` changes the lock with it.
- Handling numbers are measured, not guessed: the `tyres` tests in `vehicle.test.ts` pin cornering grip, turn-in time, what a key tap does at speed and braking out of a corner.
- Squat, dive and body roll are cosmetic (`render/carView.ts` leans the bodywork from the pose accelerations). The physics chassis is kept stiff on purpose: do not soften it to get visible weight transfer.
- Wheel order everywhere: front left, front right, rear left, rear right.
- Track frames follow the car's convention: `left = up x forward`, a positive `bank` lowers the left edge, mesh rows run left to right and triangles wind to face up.
- The car spawns facing +Z with no rotation, so a track's first station must head +Z (a test checks it).
- Rapier's raycast vehicle: the axle vector must be `-X` for a positive engine force to drive forward; positive wheel steering turns left; `setWheelEngineForce` takes a force (N) but `setWheelBrake` takes an impulse per step (N·s), and a wheel with engine force ignores its brake. Suspension stiffness and damping are per unit of chassis mass.
- The sign conventions above are pinned by `src/vehicle/vehicle.test.ts`. If one of those tests fails after a change, the change is wrong, not the test.

## Verifying a change

Handling changes: run the tests, then drive the real app (`pnpm dev` on a free port, Playwright with real key presses). In dev builds `window.__crest.vehicle` exposes `currentPose`, `forwardSpeed` and `wheelsInContact` for assertions. How the car feels and sounds is judged by the owner, not by tests: audio in particular cannot be checked from a headless browser.
