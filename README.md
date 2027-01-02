# Crest

A 3D racing game that runs in the browser: race five opponents or up to five friends, or go alone against the clock. Four tracks with elevation, banked corners and jumps, three kinds of car you can drift on the throttle, a boost tank you refill by flying and sliding, and a ghost of your best lap to chase.

![The car entering the first corner of the circuit](docs/screenshot.png)

Crest is an early, playable work in progress. Tracks and names are original, and the cars are fictional designs, not real ones (see [Credits](#credits)). It is built in the open, and the most useful thing you can do right now is drive it and say how it felt.

## Play it

**[Play Crest in your browser](https://albz.it/crest/)**, on a desktop with a keyboard or a gamepad, or on a phone held on its side. Press any key, or tap, once it has loaded: the music starts there.

To run it locally instead you need [Node.js](https://nodejs.org) 22 or newer and [pnpm](https://pnpm.io):

```sh
git clone https://github.com/AlbertoBarrago/crest.git
cd crest
pnpm install
pnpm dev
```

Then open the address Vite prints (usually `http://localhost:5173`).

## Controls

| Key | Action |
| --- | --- |
| `W` `A` `S` `D` or arrows | Throttle, steer, brake. From standstill the brake is reverse |
| `Shift` | Boost, while there is charge in the blue bar |
| `Space` | Handbrake. Tap it in a corner with the throttle down to start a drift |
| `Q` / `E` | Nose up / down in the air, to set up the landing |
| `R` | Back to the grid. In a race, back on the road where you left it |
| `C` | Next camera |
| `1` `2` `3` | Camera behind the car, behind and higher up, first person |
| `V` | Look back, while held. In first person there is also a rear-view mirror |
| `P` | Pause and resume |
| `Esc` | Pause and options: camera, racing line, ghost, volume, graphics, frame rate, steering response, replay |

A gamepad works too, in every menu: `Start` opens the options, the left stick or the d-pad moves about and changes what is chosen, `A` confirms, `B` goes back where there is somewhere to go back to. In a replay `A` pauses, left and right skip 5 seconds, up changes camera, down is slow motion and `B` exits. Only your name takes a keyboard. On the keyboard the arrows move about, `Enter` starts and `Esc` goes back.

On a phone or a tablet the controls are on the screen, from the first touch until you use a key, a gamepad or a mouse:

| Touch | Action |
| --- | --- |
| Left thumb, anywhere in the lower left | Steer: drag left or right from where the thumb lands. The further, the more |
| `GAS`, `BRAKE` | Throttle, and brake. From standstill the brake is reverse |
| `BOOST` | Throttle and boost together |
| `DRIFT` | Throttle and handbrake together. Slide onto it in a corner and back to `GAS` to start a drift |
| Round arrow, top right | Same as `R` |
| Two bars, top right | Same as `Esc`: pause and options |

The right thumb can slide from one pedal to another without lifting. Held upright, the game waits for you to turn the phone, except in a race with others. The camera is in the options; looking back and tilting in the air need a key or a gamepad.

Things worth knowing on your first laps:

- **Race or time attack**: the game asks at the start, and `Esc` lets you change. A race is three laps against five opponents, who drive the same car as you. Choose how fast they are: easy, normal or hard.
- **Qualifying** decides the grid of a race: one lap from the starting lights and a flying one, alone on the track, and the better one counts against the times of the others. Skip it at any moment from `Esc`: the time you have stands, and without one you start last. Switch it off beside the opponents' level, when you choose Race, to start from the back at once.
- **Four tracks**, chosen on the start screen, which shows the map, the hills and your best lap of each, and which `Esc`, then `Change mode`, brings back: **Evenfall** (1.4 km, banked left-handers over a hill, two jumps), **Galewind** (2.1 km, long straights, fast sweepers, one jump), **Thornknot** (1.6 km, hairpins up and down a hill) and **Swiftholt** (3.5 km, flat out through a park, three chicanes to brake for). Each keeps its own best time. `?level=galewind` in the address opens one directly.
- **The track decides the car**, the same for everyone on it, and the start screen says which: the **Emberline**, a V12 supercar at home anywhere, the **Skylance**, a long-tailed V10 prototype made for long straights, and the **Grimwald GT**, a V8 racer with the grip and the springs for crests and bumps. Swiftholt is driven in the Skylance, the other three tracks in the Emberline.
- **The leaderboard** has the fifty best laps of every track. Open it from the start screen or the options, pick a lap and race against its ghost; the address of the page then takes a friend to the same challenge. Your own lap is sent only if you ask, with the name you choose, and you can remove it. There are no accounts: made-up times are refused, but somebody determined can still cheat.
- **Multiplayer**, on the track chosen by whoever opens the room. Pick it at the start, open a room and send the link: it brings the others to the same track. Between races whoever has been in the longest can take everyone to another track. Up to six players, no account. Every car has its player's name over it. The race starts when everyone in the room says they are ready, and it does not stop for anyone: `P` and `Esc` do not pause it.
- **At the lights** the car is out of gear: the throttle revs the engine, and first goes in when they go out. The gears are under the speed, with the one that is in lit up.
- **Live commentary** follows every race, from the lights to the podium, with a voice of your own device and subtitles. In the options you can switch it to subtitles only or off, set how loud the voice is, and choose between English and Sardinian (Campidanese), which an Italian voice reads where there is no Sardinian one.
- **The clock** starts when you leave the grid. A lap counts only if you stay with the road from line to line: cut across the grass too far and that lap is void.
- **The racing line** is painted on the road: green where you can stay on the throttle, red where you should brake. It brakes early on purpose. Switch it to braking zones only, or off, in the options.
- **The ghost** replays your best lap, and is remembered between visits together with its time. It appears after your first counted lap. If your best time has no ghost saved with it, you chase your fastest lap of the session until you beat that time.
- **The replay** films your last counted lap, or the whole race, with cameras beside the road, on the car and in the air. Open it from `Esc` or from the race results. `Space` pauses, the left and right arrows jump five seconds, `S` is slow motion, `C` changes camera, `Esc` goes back.
- **The map** in the corner shows where you are: the red arrow is you (with others online, the one in the colour of your car), the light blue one is the ghost, the others are your opponents in the colour of their car, the yellow mark is the start line.
- **The camera** can sit behind the car, behind and higher up, or on board. Pick it in the options.
- **Walls, guardrails and tyres are solid.** Brush them and you slide along; hit them head-on and you stop. Reverse out, or press `R`.
- **Drifting**: once the car is sliding, the throttle holds the angle and steering into the corner opens it. Lift, or steer the other way for a moment, and the car straightens.
- **Boost** refills in the air, in a drift and when you land a jump cleanly.
- **`?level=arena`** at the end of the address opens a flat test arena with ramps instead of a track. The panel in the top right corner exposes every handling number, live. When you run the game from the source, `?car=skylance` or `?car=grimwald` puts another car on any track, to try it, and `?level=arena&hills` opens a short lap over a hill.

## Tell us how it went

Feedback is the point of this release. Open an [issue](https://github.com/AlbertoBarrago/crest/issues) with whatever you noticed, in English or Italian. What helps most:

- How the car feels: steering at low and high speed, braking, drifting, landing the jumps
- Where on the track you lost control or got bored
- Your best lap time, and whether you used keyboard, gamepad or touch
- Browser, operating system and roughly how smooth it ran
- Anything that looked broken, with a screenshot if you can

Short and blunt is fine. "The second jump throws me off the road every time" is a great issue.

## Status and roadmap

Done so far:

- Handling: gearbox, boost, throttle-controlled drift, air control, raised kerbs
- Four spline-based tracks, from 1.4 to 3.5 km, with elevation, banking and jumps
- Time attack: lap timer, best lap, ghost car
- Three camera views, smoke, dust, skid marks, flames and sparks on every car, and a synthesised engine sound, yours and that of the cars around you
- An original big beat track in the menus, played by code too. `Music: on` on the start screen switches it off, and its volume is in the options
- Three kinds of car, each with its own handling, engine note and bodywork
- Evening light, a real car model, and a racing line with braking zones
- Scenery: hills, woods, grass, and solid guardrails, walls and tyres beside the road
- A map of the track with every car on it
- Races: qualifying for the grid, opponents that follow the racing line, overtake and recover, starting lights, standings
- Cinematic replay of a lap or a race
- Multiplayer races, in rooms opened with a link
- A start screen with the map, the hills and your best lap of every track, for mouse, touch, keyboard and gamepad
- Options menu, saved between visits
- Touch controls, and lighter graphics on phones

Next:

- More audio and effects, menus

## Development

```sh
pnpm dev          # dev server
pnpm typecheck    # tsc --noEmit
pnpm test         # all tests (vitest)
pnpm build        # typecheck and production build into dist/
```

The stack is TypeScript, [Three.js](https://threejs.org) for rendering and [Rapier](https://rapier.rs) for physics, built with Vite.

To play with others on your own machine, run the room server too, in a second terminal. It needs no account:

```sh
cd server
pnpm install
cp .dev.vars.example .dev.vars
pnpm dev          # rooms on ws://localhost:8787, where the dev server of the game looks for them
```

The server is a Cloudflare Worker with one Durable Object per room. `pnpm run deploy` in `server/` publishes it (not `pnpm deploy`, which is a command of pnpm itself); its public address goes in `src/net/roomsUrl.ts`, and the sites allowed to use it in `server/wrangler.jsonc`. Publish the server before a game that speaks a newer `PROTOCOL_VERSION`.

The same server keeps the leaderboard, so publish it again when a track is added or changed. To take somebody's lap off the board, in `server/`: `pnpm moderate setup` once (it makes a key, for the server and for this machine), then `pnpm moderate list <track>` and `pnpm moderate remove <track> <id>`. A track goes by its id: `circuit` (Evenfall), `galewind`, `thornknot`, `swiftholt`.

How it is put together, in short:

- The simulation runs at a fixed 60 Hz and is independent of rendering. Each tick goes one way: input devices, a `DriveInput`, the vehicle, the physics world, a `VehiclePose`.
- Everything on screen and in the speakers reads the pose and nothing else, which is what lets the ghost be drawn by the same code as the player's car.
- Physics and vehicle code never import Three.js, so the tests drive the real car headless, a full lap of every track included.
- A level is plain data. The colliders and the meshes are built from the same track geometry, so the car drives on what you see. Barriers are the one exception: they stop the car higher up than they look, like a catch fence.

`CLAUDE.md` has the longer version, with the conventions that are easy to get wrong (axes, steering signs, how the drift model works).

## License

[MIT](LICENSE)

## Credits

Crest is designed and built by [Alberto Barrago](https://github.com/AlbertoBarrago). The game has the same list as this one, under `Credits` on the start screen and in the options.

The Emberline is based on "[Fictional supercar - V12 Goblin](https://sketchfab.com/3d-models/fictional-supercar-v12-goblin-0a20e49ad5774d778567cb5c3f345786)" by [ollitei](https://sketchfab.com/ollitei), licensed under [CC-BY-4.0](http://creativecommons.org/licenses/by/4.0/). The model was converted to metal/roughness materials, compressed and repainted. It is not covered by this repository's MIT license.

The leaves and the bark of the trees come from [Fir Tree 01](https://polyhaven.com/a/fir_tree_01) and [Jacaranda Tree](https://polyhaven.com/a/jacaranda_tree) by [Poly Haven](https://polyhaven.com), released under [CC0](https://creativecommons.org/publicdomain/zero/1.0/): single twigs and fronds were cut out of their textures and arranged into the pictures in `public/textures`. The grass and the tarmac are made in the same way from [Leafy Grass](https://polyhaven.com/a/leafy_grass), [Grass Medium 01](https://polyhaven.com/a/grass_medium_01) and [Asphalt Track](https://polyhaven.com/a/asphalt_track), also CC0.

It runs on [Three.js](https://threejs.org) (MIT), [Rapier](https://rapier.rs) by [Dimforge](https://dimforge.com) (Apache-2.0) and [meshoptimizer](https://github.com/zeux/meshoptimizer) by Arseny Kapoulkine (MIT), which unpacks the car's model. Three.js includes [earcut](https://github.com/mapbox/earcut) by Mapbox (ISC). Their licences are in [`public/licences.txt`](public/licences.txt), which is published with the game.
