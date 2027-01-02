import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createLevel } from "../level/level";
import type { Vec3 } from "../physics/math";
import { MIN_SHOT_TICKS, planShots } from "../replay/director";
import { seesOver } from "../replay/sight";
import type { CameraView } from "../settings/settings";
import { HILLY_TRACKS } from "../track/testHills";
import type { Track } from "../track/track";
import { createChaseCamera } from "./chaseCamera";
import { createReplayCamera } from "./replayCamera";
import { createShowcaseCamera } from "./showcaseCamera";

const TICK = 1 / 60;
const RIDE_HEIGHT = 0.5;
const CAR = new THREE.Vector3(0, 0.5, 0);

/** A car on the centre line at a steady speed, pitching with the road, for a lap. `move` is called at every tick. */
function drive(track: Track, speed: number, move: (car: THREE.Object3D, tick: number) => void): void {
  const car = new THREE.Object3D();
  const ticks = Math.floor(track.length / speed / TICK);
  for (let tick = 0; tick < ticks; tick++) {
    const along = (tick * TICK * speed) / track.spacing;
    const [from, to] = [0, 1].map((ahead) => track.stations[(Math.floor(along) + ahead) % track.stations.length]!) as [Track["stations"][0], Track["stations"][0]];
    const share = along - Math.floor(along);
    const mix = (a: Vec3, b: Vec3): THREE.Vector3 => new THREE.Vector3(a.x, a.y, a.z).lerp(new THREE.Vector3(b.x, b.y, b.z), share);
    car.position.copy(mix(from.position, to.position)).y += RIDE_HEIGHT;
    const [left, up, forward] = [mix(from.left, to.left), mix(from.up, to.up), mix(from.forward, to.forward)];
    car.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(left.normalize(), up.normalize(), forward.normalize()));
    move(car, tick);
  }
}

/** Where a point is in the picture: both within 1 means inside it. */
const inPicture = (camera: THREE.PerspectiveCamera, point: THREE.Vector3): boolean => {
  camera.updateMatrixWorld();
  const { x, y, z } = point.clone().project(camera);
  return Math.abs(x) < 1 && Math.abs(y) < 1 && z < 1;
};

describe.each(HILLY_TRACKS)("the cameras on $name", ({ name, definition }) => {
  const level = createLevel(name, definition);
  const track = level.track!;
  const land = level.land!;
  const terrain = land.terrain!;
  const above = ({ position: { x, y, z } }: THREE.Camera): number => y - terrain.surfaceAt(x, z);

  it.each(["chase", "high"] as const)("follow the car up and down with the %s view, as on a level road", (view: CameraView) => {
    for (const [speed, lookingBack] of [[20, false], [60, false], [60, true]] as const) {
      const chase = createChaseCamera(16 / 9, land);
      chase.setView(view);
      chase.setLookingBack(lookingBack);
      let [lowest, highest] = [Infinity, -Infinity];
      let hidden = 0;
      let outside = 0;
      let jolt = 0;
      const last = new THREE.Vector3();
      drive(track, speed, (car, tick) => {
        if (tick === 0) chase.snap(car);
        chase.update(car, { speedRatio: speed / 80, longAccel: 0, boosting: false, airborne: false }, TICK);
        const { camera } = chase;
        if (tick > 60) {
          lowest = Math.min(lowest, above(camera));
          highest = Math.max(highest, above(camera));
          jolt = Math.max(jolt, Math.abs(camera.position.y - last.y) / TICK / speed);
        }
        last.copy(camera.position);
        const roof = car.position.clone().add(CAR);
        if (!seesOver(terrain, camera.position, roof)) hidden++;
        if (!inPicture(camera, roof)) outside++;
      });
      const usual = view === "chase" ? 2.8 : 4.6;
      expect(lowest).toBeGreaterThan(Math.min(usual - 1.9, 1.5));
      expect(highest).toBeLessThan(usual + 2);
      expect([hidden, outside]).toEqual([0, 0]);
      // Metres up or down per metre driven: as steep as the road at most, and a little more.
      expect(jolt).toBeLessThan(0.45);
    }
  });

  it("film the replay from above the land, with the car in sight", () => {
    for (const speed of [20, 45, 70]) {
      const path: THREE.Vector3[] = [];
      const turns: THREE.Quaternion[] = [];
      drive(track, speed, ({ position, quaternion }) => {
        path.push(position.clone());
        turns.push(quaternion.clone());
      });
      const shots = planShots(track, level.trackside.boards, path, land);
      expect(shots.every(({ from, to }) => to - from >= MIN_SHOT_TICKS)).toBe(true);
      expect(shots.filter(({ framing }) => framing.kind === "trackside").length).toBeGreaterThan(shots.length * 0.4);

      const { camera, update } = createReplayCamera(16 / 9, land);
      const car = new THREE.Object3D();
      let lowest = Infinity;
      const hidden: number[] = [];
      for (const { from, to, framing } of shots) {
        let unseen = 0;
        for (let tick = from; tick < to; tick++) {
          car.position.copy(path[tick]!);
          car.quaternion.copy(turns[tick]!);
          update(car, framing, (tick - from) * TICK);
          if (framing.kind !== "mounted") lowest = Math.min(lowest, above(camera));
          const roof = car.position.clone().add(CAR);
          if (framing.kind !== "mounted" && !seesOver(terrain, camera.position, roof)) unseen++;
        }
        hidden.push(unseen / (to - from));
      }
      expect(lowest).toBeGreaterThan(1);
      // A crest may hide it at the far end of a shot, never for most of one.
      expect(Math.max(...hidden)).toBeLessThan(0.35);
      expect(hidden.reduce((sum, share) => sum + share, 0) / hidden.length).toBeLessThan(0.05);
    }
  });

  it("fly over the track behind the menu, well above it, with the road ahead in sight", () => {
    const showcase = createShowcaseCamera(track, 16 / 9, land)!;
    let lowest = Infinity;
    for (let seconds = 0; seconds < track.length / 13; seconds += 0.5) {
      const ahead = showcase.update(seconds);
      lowest = Math.min(lowest, above(showcase.camera));
      expect(seesOver(terrain, showcase.camera.position, { ...ahead, y: ahead.y + 1.5 })).toBe(true);
    }
    expect(lowest).toBeGreaterThan(6);
  });
});
