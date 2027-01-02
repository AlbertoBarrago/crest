import type RAPIER from "@dimforge/rapier3d-compat";
import { heldOnGrid } from "../core/input";
import { createTickClock } from "../net/clock";
import type { Player } from "../net/messages";
import { REPORT_TICKS } from "../net/remoteCar";
import type { RoomClient } from "../net/roomClient";
import type { Track } from "../track/track";
import { DEFAULT_TUNING } from "../vehicle/tuning";
import { createRemoteVehicle, type RemoteVehicle } from "../vehicle/remoteVehicle";
import type { Vehicle } from "../vehicle/vehicle";
import { foreseeCrashes } from "./crashes";
import { createDriver, surveyRoad } from "./driver";
import { createPlacing } from "./placing";
import { START_SECONDS, createRace } from "./race";
import { COOL_DOWN_PACE, FALLEN, PLAYER_COLOR, type RaceSession, type Racer, type RacingCar } from "./raceSession";

/** Paint of each car of a room, the same on every screen: players talk about each other by colour. */
const ROOM_COLORS = [PLAYER_COLOR, 0x1f5fbf, 0xe0a100, 0x1c8c4e, 0xd8dde2, 0x7a35b0] as const;
export const roomColor = (car: number): number => ROOM_COLORS[car] ?? 0x808080;

/** A car not heard of for this long can be driven through, and then is not there at all, seconds. */
const GHOST_SECONDS = 0.6;
const AWAY_SECONDS = 3;
/** It becomes solid again only when it is not on top of the player's, metres. */
const SOLID_DISTANCE = 6;

/** What a race needs of the room it is run in. */
export type RaceRoom = Pick<RoomClient, "car" | "players" | "racing" | "now" | "remote" | "finished" | "report" | "finish">;

/**
 * A race against other players. Each machine simulates its own car and tells the others where it is;
 * here they are bodies that go where they are said to be. Everyone keeps the score by the same rules,
 * on the room's clock, and takes the race times from the server, so all see the same result.
 *
 * @param players Who races, in any order: the grid is by car, the same for everyone.
 * @param startAt When the lights go out, on the room's clock.
 * @param laps Those of the track in the catalogue: the same for everyone, so nobody has to be told.
 */
export function createOnlineSession(
  world: RAPIER.World,
  track: Track,
  playerCar: Vehicle,
  room: RaceRoom,
  players: readonly Player[],
  startAt: number,
  laps: number,
): RaceSession<RacingCar> {
  const road = surveyRoad(track);
  const placing = createPlacing(track, road);
  const line = [...players].sort((a, b) => a.car - b.car);
  const player = line.findIndex(({ car }) => car === room.car);
  if (player < 0) throw new Error("This player is not in the race");

  // Every car is put on the grid with this one, which is then left on its own place.
  const start = (slot: number): Vehicle["currentPose"] => {
    const { position, heading } = placing.gridSpot(slot);
    playerCar.place(position, heading);
    return playerCar.currentPose;
  };
  const remotes = line.map(({ car }, slot): RemoteVehicle | null =>
    car === room.car ? null : createRemoteVehicle(world, DEFAULT_TUNING, start(slot)),
  );
  start(player);
  const racers = line.map(({ car, name }, index): Racer<RacingCar> => ({
    name,
    color: roomColor(car),
    vehicle: remotes[index] ?? playerCar,
  }));

  const race = createRace(track, placing.grid(line.length), laps);
  const driver = createDriver(road, { pace: COOL_DOWN_PACE, bias: 0 });
  driver.reset(race.cars[player]?.station ?? 0);
  const nextTick = createTickClock();
  const left = line.map(() => false);
  const progress: (number | null)[] = line.map(() => null);
  let time = room.now();
  /** When each car was last heard of. */
  const heard = line.map(() => time);
  const solid = line.map(() => true);
  let ticks = 0;
  /** Since the first light came on, seconds: the race's own time is made to follow the room's. */
  let sinceLights = 0;
  let told = false;
  let closed = false;

  const poses = (): Vehicle["currentPose"][] => racers.map(({ vehicle }) => vehicle.currentPose);
  const isAway = (index: number): boolean =>
    index !== player && (left[index] === true || time - (heard[index] ?? 0) > AWAY_SECONDS);
  const distance = (index: number): number => {
    const [a, b] = [racers[index]?.vehicle.currentPose.position, playerCar.currentPose.position];
    return a ? Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) : Infinity;
  };
  const recover = (): void => {
    const present = line.flatMap((_, index) => (isAway(index) ? [] : [index]));
    const station = placing.clearStation(
      present.indexOf(player),
      race.cars.filter((_, index) => present.includes(index)),
      poses().filter((_, index) => present.includes(index)),
    );
    const { position, heading } = placing.onLine(station);
    playerCar.place(position, heading);
    driver.reset(station);
    race.putBack(player, station);
  };
  const removeThoseGone = (): void => {
    remotes.forEach((remote, index) => {
      if (!remote || left[index] || room.players.some(({ car }) => car === line[index]?.car)) return;
      left[index] = true;
      progress[index] = race.cars[index]?.progress ?? null;
      remote.dispose();
    });
  };

  return {
    race,
    racers,
    player,
    online: true,
    hasLeft: (index) => left[index] ?? false,
    isAway,
    get closed() {
      return closed;
    },
    applyInput(input, stepSeconds) {
      time = nextTick(room.now(), stepSeconds);
      removeThoseGone();
      remotes.forEach((remote, index) => {
        const car = line[index]?.car;
        if (!remote || left[index] || car === undefined) return;
        const news = room.remote(car);
        const report = news.advance(time, stepSeconds);
        heard[index] = Math.max(heard[index] ?? 0, news.latest ?? 0);
        const lost = time - (heard[index] ?? 0) > GHOST_SECONDS;
        solid[index] = !lost && (solid[index] === true || distance(index) > SOLID_DISTANCE);
        remote.setSolid(solid[index]);
        progress[index] = report?.progress ?? null;
        remote.drive(report?.pose ?? remote.currentPose, stepSeconds);
      });

      if (!race.started) playerCar.applyInput(heldOnGrid(input), stepSeconds);
      else if (race.cars[player]?.finished === null) playerCar.applyInput(input, stepSeconds);
      else {
        const others = poses().filter((_, index) => index !== player && solid[index] && !left[index]);
        playerCar.applyInput(driver.drive(playerCar.currentPose, others, stepSeconds), stepSeconds);
      }
      foreseeCrashes(racers.flatMap(({ vehicle }, index) => (left[index] || !solid[index] ? [] : [vehicle])), stepSeconds);
    },
    afterStep(stepSeconds) {
      playerCar.capturePose();
      const lights = Math.max(sinceLights, time - (startAt - START_SECONDS));
      const positions = poses().map(({ position }) => position);
      // A hair past it: the race adds up its own time, and the sum may fall just short.
      const toStart = START_SECONDS - sinceLights + 1e-6;
      if (toStart > 0 && lights - START_SECONDS > stepSeconds) {
        // The page was not running when the lights went out: the race time still counts from there.
        race.step(positions, toStart, progress);
        sinceLights += toStart;
      }
      race.step(positions, lights - sinceLights, progress);
      sinceLights = lights;
      closed ||= !room.racing;

      if (!told && race.cars[player]?.finished !== null) {
        told = true;
        race.finish(player, time - startAt);
        room.finish(time - startAt);
      }
      line.forEach(({ car }, index) => {
        const official = room.finished(car);
        if (official !== null && race.cars[index]?.finished !== official) race.finish(index, official);
      });
      if (ticks++ % REPORT_TICKS === 0) room.report(time, race.cars[player]?.progress ?? 0, playerCar.currentPose);

      if (!race.started || !(race.cars[player]?.lost || playerCar.currentPose.position.y < FALLEN)) return false;
      recover();
      return true;
    },
    recoverPlayer() {
      if (!race.started) return false;
      recover();
      return true;
    },
    dispose() {
      playerCar.expectCrash(false);
      remotes.forEach((remote, index) => {
        if (!left[index]) remote?.dispose();
      });
    },
  };
}
