---
name: verify
description: Verify a change to Crest end to end before saying "ready for testing" or committing. Runs the cheap checks first, then drives the real game in a browser and reports the evidence plus the Verified trailer value.
---

# Verify Crest

Run the steps in order and stop at the first failure. Fix the code, not the check.

## Rules

- Never add retries, sleeps or skips, and never edit the existing tests, typecheck config or this skill to make a step pass.
- If a step still fails after three fix attempts, stop and report the failing output and what was tried.
- Clean up what you started (servers, temp dirs) even when a step fails.

## 1. Cheap checks

    pnpm typecheck
    pnpm test
    pnpm build
    pnpm -C server typecheck

## 2. Run it

Start the dev server on a free port (check with `wir --port <n> --short`):

    BROWSER=none pnpm exec vite --port <n> --strictPort

It is ready when `http://localhost:<n>/` answers with the page title `Crest`. The default page is the circuit and asks what to play; `?mode=timeAttack` and `?mode=race` start straight away. The flat handling arena is at `http://localhost:<n>/?level=arena`. Other sessions and agents run their own servers: never reuse or stop one you did not start. Stop yours by its exact PID when done.

Drive it with Playwright MCP, using real key presses (`page.keyboard.down/up`), never by calling the simulation directly. Wait for `window.__crest` (dev builds only), then read `window.__crest.vehicle` (`currentPose.position`, `forwardSpeed`, `wheelsInContact`) for the assertions. Axes: +Z forward, +X is the car's left.

Smoke flows on the handling arena (`?level=arena`, always):

1. Start: load the page, wait 1 s. Expected: no console errors or warnings, `wheelsInContact === 4`, speed 0, HUD `#speed` shows `0`.
2. Accelerate: hold `ArrowUp` for 2.5 s. Expected: `forwardSpeed` above 12 m/s, `position.z` above 15, `position.x` within 0.5 of 0, HUD matches the speed in km/h.
3. Jump: keep `ArrowUp` held. Expected: within 8 s `wheelsInContact === 0` with `position.y` above 2.5, then `wheelsInContact === 4` again with the car upright.
4. Steer: release the throttle, hold `KeyA` for 1.2 s. Expected: `position.x` grows by more than 3.
5. Reset: press `KeyR`. Expected: position back at the spawn (x and z near 0), speed 0.
6. Launch and gears: from rest hold `KeyW` for 1 s. Expected: `forwardSpeed` above 10 m/s, `currentPose.gear` at least 2, HUD `#gear` shows the same gear.
7. Boost: with `KeyW` held, hold `ShiftLeft` for 0.7 s. Expected: `currentPose.boosting` true, `boostCharge` falling, `#boost` has class `active`.
8. Landing: after the jump of step 3. Expected: `currentPose.landings` is 1 and `boostCharge` is higher than before take-off.
9. Brake and reverse: hold `KeyS` from speed for 4 s. Expected: speed 0 and gear still positive. Release, press `KeyS` again for 1.2 s. Expected: negative `forwardSpeed`, gear -1, HUD `#gear` shows `R`.
10. Frame rate: count `requestAnimationFrame` callbacks for 1 s. Expected: at least 50.

Smoke flows on the circuit (`?mode=timeAttack`, always):

11. Start: load the page, wait 1 s. Expected: no console errors or warnings, `wheelsInContact === 4`, the car standing on the grid (`position.x` near 0, `position.z` near -6, `position.y` below 1.2).
12. Start straight and kicker: hold `KeyW`. Expected: within 9 s the car is airborne with `position.z` above 150, then `currentPose.landings` reaches 1 with `position.x` still within 3 of 0.
13. Frame rate on the circuit: as step 10. Expected: at least 50.

Smoke flows for the race (always):

14. Choice: clear `localStorage` (the last choice is remembered) and load the default page. Expected: the dialog `#mode` is open and `window.__crest.session` is null. Under the modes there is a track card for each track of the catalogue, each with its map and a car moving on it, and no other option; the HUD, the minimap and the mirror are hidden. Press `ArrowRight` (Race). Expected: `Opponents` and `Qualifying` appear. Press `ArrowRight` again (Multiplayer). Expected: the track cards, in one row that scrolls, and no options. `ArrowDown` goes down the rows to `Start` and then `Credits`, where `Enter` opens the credits and `Escape` closes only them. Go back to Race with `ArrowLeft`, clear `Qualifying` and press `Enter`. Expected: the dialog closes and `session.race.cars` has 6 entries.
    Qualifying: repeat on cleared storage leaving `Qualifying` on. Expected: `session.race.cars` has 1 entry and the lights hold the car, as in step 15. Press `Escape` and click `Skip qualifying`. Expected: the grid lists 6 names with the player last and no time. Press `Enter`. Expected: `session.race.cars` has 6 entries, the player is the last.
15. Start: load `?mode=race` and hold `KeyW`. Expected: `forwardSpeed` stays under 1 m/s while `session.race.started` is false, then goes above 10 m/s within 3 s of the start, with no console errors.
16. Back on the road: press `KeyR` after 5 s of race. Expected: speed near 0, `session.race.seconds` keeps running and the player's `progress` stays within 60 of what it was.
17. Frame rate in the race: as step 10, right after step 16. Expected: at least 50.

Flows for the replay (always):

18. Open: after step 17 press `Escape` and click `Watch replay`. Expected: `window.__crest.replay.open` is true, the HUD and the minimap are hidden, the clock in `#replay` advances while `session.race.seconds` stands still, with no console errors.
19. Controls: press `Space`, then `Space` and `KeyS`, then `ArrowLeft`. Expected: the clock stops, then runs at a quarter of the speed, then goes back 5 s (or to 0).
20. Exit: press `Escape`. Expected: the replay closes, the options menu does not open, the race is paused where it was, and `KeyP` resumes it.

Flows for multiplayer (always). Run the room server on a free port (`pnpm -C server exec wrangler dev --port <m> --local`, with `server/.dev.vars` copied from the example) and the game with `VITE_ROOMS_URL=ws://localhost:<m>`. Use two browser contexts, with the volume at 0:

21. Room: in A choose `Multiplayer` and Galewind, press `Start`, type a name, open a room. Open its link in B and join. Expected: both list two players with different names, and `?level=galewind&room=` is in both addresses. Open the same link in a third context with `level=circuit`, join: it is taken to Galewind.
22. Start: both click `I'm ready`. Expected: the lobbies close, `session.online` is true, and `session.race.started` turns true in both within 0.2 s of each other.
23. On the road: drive both for 10 s. Expected: each car is within 3 m of the same place in A and in B at the same `session.race.seconds`, with no console errors.
24. Nothing stops it: in A press `KeyP`, then `Escape`. Expected: `session.race.seconds` keeps running, `Restart` and `Watch replay` are disabled.
25. Leaving: close B. Expected: within 3 s `session.hasLeft` is true in A for that car, which is no longer drawn, and A goes on racing.

Take a screenshot at step 18, one per second for 9 s: the car must be in frame in all of them, from more than one camera.

Take a screenshot at steps 11 (road, kerbs, trees and start gantry visible), 12 (car in the air above the road) and 15 (opponents ahead, position and lap on screen, their markers on the minimap). Take a screenshot at steps 2, 3, 4, 7 (flames at the exhaust), 8 (dust at the wheels) and 9 (brake lights lit) and look at them: the car must be in frame, on the ground or visibly in the air, with shadows.

Flows for the changed area: `CLAUDE.md` lists the milestones; add a flow here when a milestone adds player-visible behaviour (sound, new menus).

Out of scope: judging how the car feels, and the sound (not observable from a headless browser). That is the owner's call after driving it.

## 3. Report

Reply with:

- each command run with its exit code;
- the evidence for every flow (values read, screenshot path);
- the `Verified:` trailer value: `verify` when steps 1 and 2 passed, `tests` when only step 1 ran, `none (<reason>)` otherwise.
