import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createTrackLevel } from "../level/level";
import type { Vec3 } from "../physics/math";
import { planShots } from "../replay/director";
import { TRACKS } from "../track/catalogue";
import type { Track } from "../track/track";
import type { Trackside } from "../track/trackside";
import { createReplayCamera, tracksideNear } from "./replayCamera";

/** What a barrier takes up around the line it stands on, metres. */
const BARRIER = { height: 1, halfThickness: 0.2 };

/** Points all over the walls and the guardrails, close enough together to stand for them. */
const barrierPoints = (trackside: Trackside): THREE.Vector3[] => [...trackside.walls, ...trackside.guardrails].flatMap(({ points }) =>
  points.slice(1).flatMap((to, index) => {
    const from = points[index]!;
    return [0, 0.25, 0.5, 0.75].flatMap((share) =>
      [0, 0.5, 1].flatMap((up) =>
        [-1, 1].map((face) => {
          const point = new THREE.Vector3(from.x, from.y + from.rise, from.z).lerp(new THREE.Vector3(to.x, to.y + to.rise, to.z), share);
          point.x += from.toRoad.x * BARRIER.halfThickness * face;
          point.z += from.toRoad.z * BARRIER.halfThickness * face;
          point.y += BARRIER.height * up;
          return point;
        }),
      ),
    );
  }),
);

/** A lap at 40 m/s along a line this far to the left of the centre, one position per tick. */
function lap({ stations, spacing }: Track, offset: number): Vec3[] {
  return Array.from({ length: Math.floor((stations.length * spacing * 60) / 40) }, (_, tick) => {
    const { position, left } = stations[Math.floor((tick * 40) / 60 / spacing)]!;
    return { x: position.x + left.x * offset, y: position.y + left.y * offset + 0.5, z: position.z + left.z * offset };
  });
}

describe("the trackside camera of the replay", () => {
  it.each(TRACKS)("does not cut open the barrier it films over on $name, however close the car passes", ({ id }) => {
    const { track, land, trackside } = createTrackLevel(id);
    if (!track) throw new Error("The level has no track");
    const barriers = barrierPoints(trackside);
    const car = new THREE.Object3D();
    const inCamera = new THREE.Vector3();
    let seen = 0;
    const cuts: string[] = [];
    for (const aspect of [16 / 9, 32 / 9]) {
      const { camera, update } = createReplayCamera(aspect);
      for (const side of [-1, 0, 1]) {
        const path = lap(track, (side * track.width) / 2);
        for (const { from, to, framing } of planShots(track, trackside.boards, path, land)) {
          if (framing.kind !== "trackside") continue;
          const { x, y, z } = framing.position;
          const around = barriers.filter((point) => Math.hypot(point.x - x, point.y - y, point.z - z) < 12);
          for (let tick = from; tick < to; tick += 3) {
            car.position.copy(path[tick]!);
            update(car, framing, 0);
            camera.updateMatrixWorld();
            const across = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
            for (const point of around) {
              const { x: right, y: up, z: back } = inCamera.copy(point).applyMatrix4(camera.matrixWorldInverse);
              const isInPicture = back < 0 && Math.abs(up) <= -back * across && Math.abs(right) <= -back * across * aspect;
              if (!isInPicture) continue;
              seen++;
              if (-back <= camera.near) cuts.push(`a barrier ${(-back).toFixed(2)} m away, by a near plane at ${camera.near.toFixed(2)} m`);
            }
          }
        }
      }
    }
    expect(seen).toBeGreaterThan(0);
    expect(cuts).toEqual([]);
  });

  it("tells the paint of a far car from the body 1 mm under it", () => {
    for (let distance = 5; distance <= 130; distance += 5) {
      const step = distance ** 2 / (tracksideNear(distance) * 2 ** 24);
      expect(step).toBeLessThan(0.0005);
    }
  });
});
