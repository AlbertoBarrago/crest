import { DEFAULT_SOUND, createEngineSound } from "./audio/engineSound";
import { createMenuMusic } from "./audio/menuMusic";
import { createOtherCars } from "./audio/otherCars";
import { createCommentator } from "./commentator";
import { ARENA, queryFor, readAddress, readCar, readRival, withLoadedLevel, withRival, withoutStart, type Start } from "./core/address";
import { NEUTRAL_INPUT, createInputSource, isPadInUse } from "./core/input";
import { createFramePacer } from "./core/framePacer";
import { FIXED_STEP_SECONDS, createFixedStepper } from "./core/loop";
import { nextCameraView, shortcutFromKey } from "./core/shortcuts";
import { createMenuPad, type PadScreen } from "./core/menuPad";
import { createTuningPanel } from "./debug/tuningPanel";
import { ARENA_LEVEL, createLevel, createTrackLevel, withCar, type Level } from "./level/level";
import { createWorld, initPhysics } from "./physics/world";
import { ROOMS_URL } from "./net/roomsUrl";
import { loadBestLap, loadGhost, saveBestLap } from "./race/bestLapStore";
import { createLapBoards, type RivalLap } from "./net/lapBoardClient";
import { createGhost, sampleLap, type Ghost } from "./race/ghost";
import { createLapTimer, type LapTimer, formatLapTime } from "./race/lapTimer";
import { createOnlineSession } from "./race/onlineSession";
import { surveyRoad } from "./race/driver";
import { QUALIFYING_LAPS, rankQualifiers, setTimes, type Qualifier } from "./race/qualifying";
import { PLAYER, PLAYER_COLOR, createRaceSession, unqualifiedGrid, type Entrant, type RaceSession, type RacingCar } from "./race/raceSession";
import { createRecording } from "./replay/recording";
import { createGeneratedCar } from "./render/carBody";
import { CAR_LOOKS } from "./render/carLook";
import { createCarView } from "./render/carView";
import { createRacingLineView } from "./render/racingLineView";
import { createSettingsMenu } from "./render/settingsMenu";
import { createStartLights } from "./render/startLights";
import { createStartCues } from "./audio/startCue";
import { STEERING_SPEED, loadSettings, saveSettings, type CameraView } from "./settings/settings";
import { trackEntry, type TrackId } from "./track/catalogue";
import { createChaseCamera } from "./render/chaseCamera";
import { createEffectsFactory, PLAYER_EFFECTS } from "./render/effects";
import { RIVAL_COLOR, createGhostView, type GhostView } from "./render/ghostView";
import { createLeaderboardScreen } from "./render/leaderboardScreen";
import { loadPlayerKey } from "./settings/playerKey";
import { graphicsFor, readDevice } from "./render/graphics";
import { createHud } from "./render/hud";
import { createLapHud } from "./render/lapHud";
import { cssColor } from "./render/cssColor";
import { createCreditsScreen } from "./render/creditsScreen";
import { createLobbyScreen, invitedRoom, type LobbyScreen } from "./render/lobbyScreen";
import { createMinimap, type MapCar } from "./render/minimap";
import { createModeMenu } from "./render/modeMenu";
import { createNameTags, type NamedCar } from "./render/nameTags";
import { createOpponentsView } from "./render/opponentsView";
import { createQualifyingHud } from "./render/qualifyingHud";
import { createRaceHud } from "./render/raceHud";
import { createReplayCamera } from "./render/replayCamera";
import { createTitleScreen } from "./render/titleScreen";
import { createTouchControls } from "./render/touchControls";
import { createReplayScreen, type ReplayScreen } from "./render/replayScreen";
import { createLevelView } from "./render/scene";
import { createShowcaseCamera } from "./render/showcaseCamera";
import { CARS } from "./vehicle/cars";
import { createVehicle, type Vehicle } from "./vehicle/vehicle";

declare global {
  interface Window {
    /** Development-only handle for inspecting the simulation from the console or from browser tests. */
    __crest?: { vehicle: Vehicle; lapTimer: LapTimer | null; ghost: Ghost | null; readonly session: RaceSession<RacingCar> | null; replay: ReplayScreen | null; lobby: LobbyScreen | null };
  }
}

/**
 * Another track is another page: the world, the scene and all that is worked out from the track are
 * built once, at load. Takes the place of this page, whose address says what is no longer wanted.
 */
function openTrack(track: TrackId, start: Start, rival: string | null = null): void {
  window.location.replace(window.location.pathname + queryFor(track, start, rival));
}

/** Corrects the page's address in place. */
function rewriteQuery(rewrite: (query: string) => string): void {
  const { pathname, search } = window.location;
  window.history.replaceState(null, "", pathname + rewrite(search));
}

/** Once the player has chosen what to play, reloading the page must not start what its address said. */
const forgetStart = (): void => rewriteQuery(withoutStart);

/** A car that leaves the arena ground falls forever: bring it back. */
const FALL_RESET_HEIGHT = -30;
/**
 * Longest frame the presentation animates. After a pause (hidden tab, debugger) the real gap can
 * be minutes: the simulation caps its own catch-up, and effects must not try to fill it either.
 */
const MAX_FRAME_SECONDS = 0.1;
/** Pictures a second while nobody drives: in the menus and with the game paused. */
const RESTING_FRAME_RATE = 30;

/** The recording of a race goes on this long after the player's flag, seconds. */
const RECORD_AFTER_FLAG = 4;

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element "${selector}" in index.html`);
  return element;
}

/**
 * The place for tuning. In development `?level=arena&hills` is the short lap over a hill that the
 * tests drive, to look at land with hills: it is not in what is published.
 */
async function loadArena(): Promise<Level> {
  if (!import.meta.env.DEV || !new URLSearchParams(window.location.search).has("hills")) return ARENA_LEVEL;
  const { TEST_HILLS } = await import("./track/testHills");
  return createLevel("test-hills", TEST_HILLS);
}

const title = createTitleScreen(document);

async function start(): Promise<void> {
  const canvas = requireElement<HTMLCanvasElement>("#app");

  await initPhysics();

  const settings = loadSettings();
  const request = readAddress(window.location.search, settings.track, invitedRoom() !== null);
  rewriteQuery((query) => withLoadedLevel(query, request.level));
  const ownLevel = request.level === ARENA ? await loadArena() : createTrackLevel(request.level);
  // Not for players: the car belongs to the track, in everybody's best laps and in the rooms.
  const triedCar = import.meta.env.DEV ? readCar(window.location.search) : null;
  const level = triedCar ? withCar(ownLevel, CARS[triedCar]) : ownLevel;
  // Rooms and leaderboards take it that everybody drives the car of the track.
  const roomsUrl = triedCar ? null : ROOMS_URL;
  /** What the player drives. The debug panel and the player's own steering change it, not that of the others. */
  const tuning = structuredClone(level.car.tuning);
  const world = createWorld(level);
  const vehicle = createVehicle(world, tuning, level.spawn);
  const touch = createTouchControls(document, {
    reset: () => input.requestReset(),
    options: () => menu.show(),
  });
  const input = createInputSource(window, () => touch.state);

  const graphics = graphicsFor(readDevice(window));
  const view = createLevelView(canvas, level, graphics);
  const createCar = await CAR_LOOKS[level.car.id](tuning).catch((error: unknown) => {
    // The game is playable without the model: say what went wrong and draw the generated car.
    console.error("Car model not loaded, using the generated car", error);
    return (paint?: number) => createGeneratedCar(tuning, paint);
  });
  const car = createCarView(tuning, createCar());
  const createEffects = createEffectsFactory(tuning);
  const effects = createEffects(PLAYER_EFFECTS);
  const opponents = createOpponentsView(tuning, createCar, createEffects);
  view.scene.add(car.group, effects.object, opponents.object);
  const chase = createChaseCamera(view.resize(), level.land);
  const replayCamera = createReplayCamera(chase.camera.aspect, level.land);
  const showcase = createShowcaseCamera(level.track, chase.camera.aspect, level.land);
  const hud = createHud(document, tuning.engine.gearRatios.length);
  const lapHud = createLapHud(document);
  const minimap = createMinimap(document, level.track);
  const nameTags = createNameTags(document);
  const lapTimer = level.track ? createLapTimer(level.track, triedCar ? null : loadBestLap(level.name)) : null;
  const ghost = lapTimer ? createGhost(triedCar ? null : loadGhost(level.name)) : null;
  const ghostView = ghost ? createGhostView(tuning, createCar()) : null;
  if (ghostView) view.scene.add(ghostView.object);
  const road = level.track ? surveyRoad(level.track, level.car) : null;
  const racingLine = road ? createRacingLineView(road.track, road.line) : null;
  if (racingLine) view.scene.add(racingLine.object);
  const soundSettings = structuredClone(DEFAULT_SOUND);
  const sound = createEngineSound(soundSettings, level.car.engineNote);
  const otherCars = createOtherCars();
  const music = createMenuMusic();
  const commentator = createCommentator(document);
  // Not for players: it changes how the car drives, in races with others too.
  if (import.meta.env.DEV) createTuningPanel(tuning, soundSettings);

  const syncSize = (): void => {
    const aspect = view.resize();
    for (const camera of [chase.camera, replayCamera.camera, ...(showcase ? [showcase.camera] : [])]) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
  };

  /** Pushes the player's choices into the parts of the game that read them. */
  const applySettings = (): void => {
    racingLine?.setMode(settings.racingLine);
    chase.setView(settings.camera);
    soundSettings.volume = settings.volume;
    commentator.apply(settings);
    tuning.steering.rate = level.car.tuning.steering.rate * STEERING_SPEED[settings.steering];
    tuning.steering.lockSeconds = level.car.tuning.steering.lockSeconds / STEERING_SPEED[settings.steering];
    view.setQuality(graphics.quality[settings.graphics]);
    syncSize();
  };
  applySettings();
  let restartRequested = false;
  /** The race under way, or null when playing time attack. */
  let session: RaceSession<RacingCar> | null = null;
  /** The times to beat while `session` is a qualifying, or null. */
  let qualifying: readonly Qualifier[] | null = null;
  /** The grid of the race against the AI, kept when it is started over, or null until there is one. */
  let grid: readonly Entrant[] | null = null;
  let teleported = true;
  const recording = createRecording();
  /** Starts from the beginning, whatever was being played: the race that `createSession` makes, or time attack. */
  const startSession = (createSession: (() => RaceSession<RacingCar>) | null, timesToBeat: readonly Qualifier[] | null = null): void => {
    // A race is one recording. Alone, going back to the grid must not lose the laps driven so far.
    if (session || createSession) recording.clear();
    session?.dispose();
    session = null;
    vehicle.reset();
    session = createSession?.() ?? null;
    car.setPaint(session?.racers[session.player]?.color ?? PLAYER_COLOR);
    qualifying = timesToBeat;
    lapTimer?.reset();
    ghost?.reset(vehicle.currentPose);
    teleported = true;
    opponents.clearEffects();
    commentator.startOver();
  };
  /** Starts what the settings say. */
  const startOver = (): void => {
    if (settings.mode !== "race" || !road || request.level === ARENA) {
      startSession(null);
    } else if (settings.qualifying && !grid) {
      startSession(
        () => createRaceSession(world, road, vehicle, [PLAYER], QUALIFYING_LAPS),
        setTimes(request.level, settings.difficulty, Math.random),
      );
    } else {
      const entrants = grid ?? unqualifiedGrid(settings.difficulty);
      const { laps } = trackEntry(request.level);
      startSession(() => createRaceSession(world, road, vehicle, entrants, laps));
    }
  };
  /** In a race with others nothing stops the game: they would go on without this player. */
  const isLive = (): boolean => session?.online ?? false;
  const mirrorFrame = requireElement<HTMLElement>("#mirror");
  const pausedSign = requireElement<HTMLElement>("#paused");
  /** Paused with the key, as opposed to by the menu. */
  let paused = false;
  const setPaused = (next: boolean): void => {
    paused = next;
    pausedSign.hidden = !next;
  };
  /** Shows what was driven, with the game standing still behind it. */
  const showReplay = (): void => {
    setPaused(false);
    racingLine?.setMode("off");
    replay?.show(recording, session?.player ?? 0);
    unlockSound();
  };
  const replay = level.track
    ? createReplayScreen(document, level.track, level.land, level.trackside.boards, {
        changed() {
          if (halted()) sound.pause();
          else unlockSound();
        },
        closed() {
          racingLine?.setMode(settings.racingLine);
          chase.setView(settings.camera);
          input.consumeReset();
          teleported = true;
          opponents.clearEffects();
          // Back in the middle of a drive the player needs a moment to take the wheel again.
          const racing = session?.race.cars[session.player];
          setPaused(!racing || racing.finished === null);
          if (paused) sound.pause();
          else unlockSound();
        },
      })
    : null;
  const credits = createCreditsScreen(document);
  const boards = roomsUrl && level.track ? createLapBoards(roomsUrl, loadPlayerKey()) : null;
  /** Somebody else's lap, driven beside the player's in time attack, or null. */
  let rival: RivalLap | null = null;
  /** What the lap clock says of it. */
  let rivalText: string | null = null;
  /** Its car, made the first time there is one. */
  let rivalView: GhostView | null = null;
  /** The lap asked for last: another may be chosen while it is on its way. */
  let wantedRival: string | null = null;
  const chooseRival = async (id: string | null): Promise<void> => {
    wantedRival = id;
    rival = null;
    rivalText = null;
    if (!boards || id === null || request.level === ARENA) return;
    try {
      const found = await boards.read(request.level, id);
      if (wantedRival !== id) return;
      rival = found;
      rivalText = found ? `${found.name} ${formatLapTime(found.lap.lapSeconds)}` : "The lap to beat has been removed";
      if (!found) rewriteQuery((query) => withRival(query, null));
    } catch (error: unknown) {
      // The player drives all the same, alone.
      console.warn("Could not load the lap to race against", error);
      if (wantedRival === id) rivalText = "The lap to beat could not be loaded";
    }
    if (rival && !rivalView) {
      rivalView = createGhostView(tuning, createCar(), RIVAL_COLOR);
      view.scene.add(rivalView.object);
    }
  };
  const leaderboard = boards
    ? createLeaderboardScreen(document, boards, {
        ownLap: () => (ghost?.lap && request.level !== ARENA ? { track: request.level, lap: ghost.lap } : null),
        rival: () => rival?.id ?? null,
        race(track, id) {
          settings.mode = "timeAttack";
          settings.track = track;
          saveSettings(settings);
          lobby?.leave();
          if (track !== level.name) {
            openTrack(track, "timeAttack", id);
            return;
          }
          menu.close();
          modeMenu.close();
          setPaused(false);
          forgetStart();
          rewriteQuery((query) => withRival(query, id === null ? null : { track, id }));
          void chooseRival(id);
          restartRequested = true;
        },
      })
    : null;
  const menu = createSettingsMenu(document, settings, {
    changed() {
      applySettings();
      saveSettings(settings);
    },
    opened() {
      // The menu takes over from the sign: closing it goes back to driving.
      setPaused(false);
      sound.pause();
    },
    closed: () => unlockSound(),
    restart() {
      restartRequested = true;
    },
    // For the player's car this is the flag: the grid comes up with the time there is, if any.
    skipQualifying: () => session?.race.finish(session.player, session.race.seconds),
    replay: replay ? showReplay : null,
    allowed: () => {
      const racing = session?.race.cars[session.player]?.finished === null;
      return { restart: !isLive(), skipQualifying: qualifying !== null && racing, replay: !(isLive() && racing), leaderboard: !isLive() };
    },
    changeMode: () => modeMenu.show(),
    leaderboard: leaderboard && request.level !== ARENA ? () => request.level !== ARENA && leaderboard.show(request.level) : null,
    credits: () => credits.show(),
  });
  const modeMenu = createModeMenu(document, settings, request.level === ARENA || !road ? null : { id: request.level, ...road }, credits, {
    chosen() {
      saveSettings(settings);
      lobby?.leave();
      grid = null;
      if (settings.track !== level.name) {
        openTrack(settings.track, settings.mode === "race" && settings.qualifying ? "qualifying" : settings.mode);
        return;
      }
      forgetStart();
      if (settings.mode !== "timeAttack") {
        rewriteQuery((query) => withRival(query, null));
        void chooseRival(null);
      }
      restartRequested = true;
    },
    closed: () => unlockSound(),
    online: level.track && roomsUrl
      ? (track) => {
          if (!lobby || track !== request.level) {
            openTrack(track, "online");
            return;
          }
          forgetStart();
          lobby.show();
        }
      : null,
    leaderboard: leaderboard ? (track) => leaderboard.show(track) : null,
    musicSwitched() {
      saveSettings(settings);
      syncMusic();
    },
  });
  const lobby = request.level !== ARENA && roomsUrl
    ? createLobbyScreen(document, roomsUrl, request.level, {
        started(room, players, at) {
          if (!road || request.level === ARENA) return;
          const { laps } = trackEntry(request.level);
          // Whatever this player was looking at, the others are on the grid.
          replay?.close();
          credits.close();
          leaderboard?.close();
          menu.close();
          modeMenu.close();
          setPaused(false);
          restartRequested = false;
          input.consumeReset();
          grid = null;
          startSession(() => createOnlineSession(world, road, vehicle, room, players, at, laps));
          unlockSound();
        },
        left(reason) {
          if (!isLive()) return;
          replay?.close();
          startOver();
          setPaused(false);
          sound.pause();
          // Left from the lobby, there is something to choose. Left by choosing, it has been done.
          if (reason === "left" && lobby?.open) modeMenu.show();
        },
        dismissed() {
          if (!modeMenu.open) modeMenu.show();
        },
      })
    : null;
  const chooseMode = (): void => {
    setPaused(false);
    sound.pause();
    modeMenu.show();
  };
  const startLights = createStartLights(document);
  const startCueOf = createStartCues();
  const raceHud = createRaceHud(document, {
    again() {
      setPaused(false);
      if (isLive()) {
        sound.pause();
        lobby?.show();
      } else restartRequested = true;
    },
    replay: showReplay,
    changeMode: chooseMode,
  });
  const qualifyingHud = createQualifyingHud(document, {
    race() {
      setPaused(false);
      const best = session?.race.cars[session.player]?.times.best ?? null;
      grid = rankQualifiers(qualifying ?? [], best).map(({ entrant }) => entrant);
      restartRequested = true;
    },
    replay: showReplay,
    changeMode: chooseMode,
  });
  window.addEventListener("resize", syncSize);
  // Audio may only start from a user gesture: the first key or click does it.
  // Not while the game stands still, or the engine would drone on at its last note.
  const halted = (): boolean => {
    if (replay?.open) return replay.paused;
    return title.open || lobby?.open || (!isLive() && (menu.open || modeMenu.open || paused || isUpright()));
  };
  /** The music belongs to the screens before a race: one with others goes on under the start screen. */
  const syncMusic = (): void => {
    const playing = (title.open || lobby?.open || (modeMenu.open && !isLive())) && !document.hidden;
    music.setLevel(playing ? settings.volume * settings.music : 0);
  };
  const unlockSound = (): void => {
    music.unlock();
    commentator.unlock();
    if (!halted()) sound.unlock();
  };

  const showFrom = (view: CameraView): void => {
    settings.camera = view;
    // Not the whole of `applySettings`: it would undo what was set in the tuning panel.
    chase.setView(view);
    saveSettings(settings);
  };
  const togglePause = (): void => {
    if (credits.open || leaderboard?.open || modeMenu.open || lobby?.open || isLive()) return;
    if (menu.open) {
      menu.close();
      return;
    }
    setPaused(!paused);
    if (paused) sound.pause();
    // A reset asked for while nothing moves would throw the lap away on resuming, out of the blue.
    else input.consumeReset();
  };
  window.addEventListener("keydown", (event) => {
    const shortcut = shortcutFromKey(event);
    if (shortcut?.kind === "pause") togglePause();
    // In the menu the camera has its own control, and the keys belong to whatever has the focus.
    else if (shortcut && !menu.open && !modeMenu.open && !lobby?.open) showFrom(shortcut.kind === "camera" ? shortcut.view : nextCameraView(settings.camera));
  });
  window.addEventListener("keydown", unlockSound);
  window.addEventListener("pointerdown", unlockSound);
  // A browser only counts a finger once it is lifted, and the controls on the screen give no click.
  window.addEventListener("touchend", unlockSound);
  // A hidden tab stops rendering but not audio: without this the engine drones on at its last note.
  document.addEventListener("visibilitychange", () => {
    syncMusic();
    if (document.hidden) sound.pause();
    else unlockSound();
  });

  const menuPad = createMenuPad();
  /** The sign of the pause: there is only to go on. */
  const pauseScreen: PadScreen = {
    get open() {
      return paused;
    },
    obey(command) {
      if (command === "confirm" || command === "back") togglePause();
    },
  };
  /** The options open over these as over the road. */
  const underOptions: readonly PadScreen[] = [qualifyingHud.panel, raceHud.panel, pauseScreen];
  /** What a gamepad can be moving about, from the one in front. */
  const padScreens: readonly (PadScreen | null)[] = [title, credits, leaderboard, menu, modeMenu, lobby, replay, ...underOptions];
  const frontScreen = (): PadScreen | null => padScreens.find((screen) => screen?.open) ?? null;
  const obeyPad = (): void => {
    const pad = input.gamepad();
    if (pad && isPadInUse(pad)) touch.putAway();
    for (const command of menuPad.read(pad)) {
      const front = frontScreen();
      const opensOptions = command === "options" && (!front || underOptions.includes(front));
      if (!front && !opensOptions) continue;
      document.body.classList.add("by-pad");
      if (opensOptions) menu.show();
      else front?.obey(command);
      // The press was for the menu: if that has closed, it is not for the car.
      input.ignoreHeldButtons();
    }
  };
  // On a touch screen the sign is also the button to go on.
  pausedSign.addEventListener("click", togglePause);

  const turnSign = requireElement<HTMLElement>("#turn");
  const portrait = window.matchMedia("(orientation: portrait)");
  /** The player is at the wheel with the phone upright, where there is no room to drive. */
  const isUpright = (): boolean => touch.inUse && portrait.matches && !frontScreen();
  let wasUpright = false;
  const syncTouch = (): void => {
    const upright = isUpright();
    const front = frontScreen();
    if (!front) touch.show(upright ? "options" : "driving");
    else touch.show(underOptions.includes(front) ? "options" : "none");
    if (upright === wasUpright) return;
    wasUpright = upright;
    turnSign.hidden = !upright;
    if (halted()) sound.pause();
    else unlockSound();
  };
  for (const type of ["keydown", "pointerdown"]) {
    window.addEventListener(type, () => document.body.classList.remove("by-pad"), { capture: true });
  }

  // The address of a lap to beat is the way into that challenge, whatever this player drove last.
  const requested = request.start ?? (readRival(window.location.search) && !invitedRoom() ? "timeAttack" : null);
  if (requested === "qualifying") {
    settings.mode = "race";
    settings.qualifying = true;
  } else if (requested !== null && requested !== "online") {
    settings.mode = requested;
    // The race itself, whatever the settings say, until the player chooses again.
    if (requested === "race") grid = unqualifiedGrid(settings.difficulty);
  }
  startOver();
  void chooseRival(readRival(window.location.search));
  // The arena is for tuning the handling: there is nothing to choose there.
  if (lobby && (invitedRoom() || requested === "online")) {
    forgetStart();
    lobby.show();
  } else if (level.track && (requested === null || requested === "online")) {
    // Without music there is nothing to wait for.
    if (settings.volume * settings.music > 0) title.askFirst({ touched: unlockSound, enter: () => modeMenu.show() });
    else modeMenu.show();
  }

  const stepper = createFixedStepper(FIXED_STEP_SECONDS, (stepSeconds) => {
    // Sampled first: the gamepad's reset button is only seen while reading.
    const driving = input.read();
    // A race with others goes on under the menus, where the gamepad moves about the choices.
    const inMenu = modeMenu.open || menu.open;
    const drive = inMenu ? NEUTRAL_INPUT : driving;
    const resetRequested = input.consumeReset() && !inMenu;
    if (restartRequested) {
      restartRequested = false;
      startOver();
    } else if (session) {
      // In a race going back to the grid would be giving up: the car goes back on the road instead.
      if (resetRequested && session.recoverPlayer()) teleported = true;
    } else if (resetRequested || vehicle.currentPose.position.y < FALL_RESET_HEIGHT) {
      startOver();
    }
    if (session) {
      session.applyInput(drive, stepSeconds);
      world.step();
      if (session.afterStep(stepSeconds)) teleported = true;
      const flag = session.race.cars[session.player]?.finished ?? Infinity;
      if (session.race.seconds < flag + RECORD_AFTER_FLAG) {
        recording.step(session.racers.map((racer) => racer.vehicle.currentPose), null);
      }
      return;
    }
    vehicle.applyInput(drive, stepSeconds);
    world.step();
    vehicle.capturePose();
    if (lapTimer) {
      lapTimer.step(vehicle.currentPose.position, vehicle.currentPose.speed, stepSeconds);
      ghost?.step(vehicle.currentPose, lapTimer.times, stepSeconds);
      recording.step([vehicle.currentPose], lapTimer.times);
    }
  });

  let lastTime = performance.now();
  let seenLandings = vehicle.currentPose.landings;
  let seenHits = vehicle.currentPose.hits;
  let savedBest = lapTimer?.times.best ?? null;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  /** Time of what moves on the mode menu and behind it: the game's own stands still. */
  let menuSeconds = 0;
  const pacer = createFramePacer();
  const frame = (time: number): void => {
    // At every refresh, or a quick tap would fall between two pictures. Before the simulation runs in
    // this same frame: the press that closes a menu is not for the car.
    obeyPad();
    syncTouch();
    syncMusic();
    const drivingRate = settings.frameRate === "60" ? 60 : Infinity;
    if (!pacer.isDue(time, halted() || modeMenu.open ? RESTING_FRAME_RATE : drivingRate)) {
      requestAnimationFrame(frame);
      return;
    }
    // Paused, time stands still: the picture is still drawn, so that changes show behind the menu.
    const sinceLastFrame = Math.min((time - lastTime) / 1000, MAX_FRAME_SECONDS);
    lastTime = time;
    if (modeMenu.open) {
      if (!reducedMotion.matches) menuSeconds += sinceLastFrame;
      modeMenu.update(menuSeconds);
    }
    const frameSeconds = halted() ? 0 : sinceLastFrame;

    lobby?.update();
    const replayed = replay?.advance(frameSeconds) ?? null;
    // The game stands still while a replay is watched, and everything below draws the recording.
    const liveAlpha = stepper.advance(replayed ? 0 : frameSeconds);
    const alpha = replayed?.alpha ?? liveAlpha;
    const shownSeconds = replayed?.seconds ?? frameSeconds;
    const player = session?.player ?? 0;
    const shown = replayed?.cars[player] ?? { previous: vehicle.previousPose, current: vehicle.currentPose };
    const pose = shown.current;
    car.update(shown.previous, pose, alpha);

    const lookingBack = input.lookingBack();
    chase.setLookingBack(lookingBack);
    if (replayed && typeof replayed.view === "string") chase.setView(replayed.view);
    if (teleported || replayed?.jumped) {
      chase.snap(car.group);
      effects.clear();
      sound.jump();
      teleported = false;
    } else {
      if (pose.landings !== seenLandings) chase.shake(pose.landingImpact);
      if (pose.hits !== seenHits) chase.shake(pose.hitImpact);
      chase.update(
        car.group,
        {
          speedRatio: Math.abs(pose.speed) / tuning.engine.topSpeed,
          longAccel: pose.longAccel,
          boosting: pose.boosting,
          airborne: pose.airborne,
        },
        shownSeconds,
      );
    }
    seenLandings = pose.landings;
    seenHits = pose.hits;

    effects.update(pose, car.group, shownSeconds);
    if (!halted()) sound.update(pose, tuning.engine.redlineRpm);
    hud.update(pose, tuning.engine.redlineRpm);
    const drawnOpponents = (session?.racers ?? []).flatMap(({ name, color, vehicle: other }, index): NamedCar[] => {
      if (index === player || (!replayed && session?.isAway(index))) return [];
      return [{ name, color, ...(replayed?.cars[index] ?? { previous: other.previousPose, current: other.currentPose }) }];
    });
    if (replayed?.jumped) opponents.clearEffects();
    opponents.update(drawnOpponents, alpha, shownSeconds);
    startLights.update(session);
    // Whoever has given up qualifying hears no start: the grid is on screen.
    const startCue = startCueOf(session?.race.cars[session.player]?.finished === null ? session.race : null);
    if (startCue && !halted()) sound.playStart(startCue);
    // It belongs to the race as it happens: one with others goes on under the menus, but not aloud.
    const hushed = halted() || menu.open || modeMenu.open || (replay?.open ?? false);
    commentator.update(session, lapTimer?.times ?? null, frameSeconds, hushed);
    raceHud.update(qualifying ? null : session);
    qualifyingHud.update(qualifying ? session : null, qualifying ?? []);
    const raceCar = session?.race.cars[session.player];
    // Once the race is over its standings say it all.
    lapHud.update(raceCar ? (raceCar.finished === null ? raceCar.times : null) : (lapTimer?.times ?? null), session ? null : rivalText);
    // The lap clock is a tick ahead of what is drawn, by the same share as the car itself.
    const drawnLapSeconds = lapTimer?.times.running
      ? lapTimer.times.current - (1 - liveAlpha) * FIXED_STEP_SECONDS
      : null;
    const showGhost = settings.ghost && !session && !replayed && drawnLapSeconds !== null;
    const ghostSample = showGhost ? (ghost?.sample(drawnLapSeconds) ?? null) : null;
    ghostView?.update(ghostSample);
    const rivalSample = rival && !session && !replayed && drawnLapSeconds !== null ? sampleLap(rival.lap, drawnLapSeconds) : null;
    rivalView?.update(rivalSample);
    // In a room the player's marker has the colour the others know the car by.
    const ownColor = session?.online ? session.racers[player]?.color : undefined;
    const mapCars: MapCar[] = [{ kind: "player", pose, color: ownColor === undefined ? undefined : cssColor(ownColor) }];
    if (ghostSample) mapCars.push({ kind: "ghost", pose: ghostSample.current });
    if (rivalSample) mapCars.push({ kind: "ghost", pose: rivalSample.current, color: cssColor(RIVAL_COLOR) });
    for (const { color, current } of drawnOpponents) {
      mapCars.push({ kind: "opponent", pose: current, color: cssColor(color) });
    }
    minimap.update(mapCars);
    const best = lapTimer?.times.best ?? null;
    if (best !== null && best !== savedBest) {
      if (!triedCar) saveBestLap(level.name, best, ghost?.lap ?? null);
      savedBest = best;
    }
    if (racingLine) racingLine.object.visible = !modeMenu.open;
    let shownCamera = chase.camera;
    if (showcase && modeMenu.open) {
      view.followWithSun(showcase.update(menuSeconds));
      shownCamera = showcase.camera;
    } else if (replayed && typeof replayed.view === "object") {
      view.followWithSun(car.group.position);
      replayCamera.update(car.group, replayed.view.framing, replayed.view.shotSeconds);
      shownCamera = replayCamera.camera;
    } else view.followWithSun(car.group.position);
    view.render(shownCamera);
    if (!halted()) {
      // The first column of a camera's matrix is what it has on its right.
      const [x = 0, y = 0, z = 0] = shownCamera.matrixWorld.elements;
      const audible = drawnOpponents.map(({ color, previous, current }) => ({ id: color, previous, current }));
      sound.updateOthers(otherCars.update({ ...shown, right: { x, y, z } }, audible, frameSeconds), tuning.engine.redlineRpm);
    }
    // The opponents of the AI are nobody to recognise.
    nameTags.update(isLive() && !replayed && !modeMenu.open && !lobby?.open ? drawnOpponents : [], alpha, chase.camera);
    // From outside, what is behind is a key away; at the wheel a glance has to be enough.
    const showMirror = graphics.quality[settings.graphics].mirror && settings.camera === "onboard" && !lookingBack && !replayed && !modeMenu.open;
    mirrorFrame.hidden = !showMirror;
    if (showMirror) {
      const { clientLeft, clientTop, clientWidth, clientHeight, offsetLeft, offsetTop } = mirrorFrame;
      view.renderMirror(car.group, {
        // These sizes are rounded and the frame is not: a pixel more on each side goes under its border.
        left: offsetLeft + clientLeft - 1,
        top: offsetTop + clientTop - 1,
        width: clientWidth + 2,
        height: clientHeight + 2,
      });
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame((time) => {
    try {
      frame(time);
      // Only now is there a picture: the first one takes a while, with everything on its way to the graphics card.
      title.loaded();
    } catch (error: unknown) {
      showFailure(error);
    }
  });

  if (import.meta.env.DEV) {
    window.__crest = {
      vehicle,
      lapTimer,
      ghost,
      replay,
      lobby,
      get session() {
        return session;
      },
    };
  }
}

function showFailure(error: unknown): void {
  console.error(error);
  const message = error instanceof Error ? error.message : String(error);
  title.fail(message);
}

start().catch(showFailure);
