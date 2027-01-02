import { beforeAll, describe, expect, it } from "vitest";
import { NEUTRAL_INPUT } from "../core/input";
import { FIXED_STEP_SECONDS } from "../core/loop";
import { createWorld, initPhysics } from "../physics/world";
import { createDriver, surveyRoad } from "../race/driver";
import { placeTufts } from "../render/tuftPlacement";
import { placeTrees } from "../render/woods";
import { buildBarrierBlocks } from "../track/barrierBlocks";
import { TRACKS, type TrackId } from "../track/catalogue";
import { buildTrackMesh } from "../track/mesh";
import { buildRacingLine } from "../track/racingLine";
import { createVehicle } from "../vehicle/vehicle";
import { createTrackLevel } from "./level";

interface Fingerprints {
  laidOut: Record<string, string>;
  driven: Record<string, string>;
}

/**
 * Fingerprints of the tracks on flat ground, taken before there was any other. Work on tracks with
 * hills must leave these tracks as they are, tree by tree and tick by tick: their best laps, their
 * leaderboards and the times of the opponents depend on it. Each is driven in the car of the track.
 *
 * A change meant for these tracks, or for the car, moves some of them. Then, and only then, write
 * the new ones here: the failure shows them.
 */
const FINGERPRINTS: Record<TrackId, Fingerprints> = {
  circuit: {
    laidOut: {
      road: "19104:3195bad9",
      shoulders: "22644:99797327",
      kerbs: "38208:1daab408",
      trackside: "9515:f159f9ee",
      blocks: "6744:e81988f9",
      trees: "17225:78054fb8",
      tufts: "103805:6408a114",
      racingLine: "4242:651460fc",
    },
    driven: { colliders: "37189:5179dea4", drive: "9600:9ba1895f" },
  },
  galewind: {
    laidOut: {
      road: "27852:a28b2d93",
      shoulders: "33012:de9e101e",
      kerbs: "55704:747fe943",
      trackside: "16382:6fd0315d",
      blocks: "11160:8d3e858b",
      trees: "20550:a6391d9a",
      tufts: "145390:f0109d19",
      racingLine: "6186:10b6ac89",
    },
    driven: { colliders: "56081:44813364", drive: "9600:8c2e579e" },
  },
  thornknot: {
    laidOut: {
      road: "21966:f95ef0b7",
      shoulders: "26036:a5e6d738",
      kerbs: "43932:743b6db5",
      trackside: "18429:548af248",
      blocks: "17304:f262e27",
      trees: "14280:68754b22",
      tufts: "118210:dc2f6973",
      racingLine: "4878:617e8285",
    },
    driven: { colliders: "56283:61954710", drive: "9600:69952f6d" },
  },
  swiftholt: {
    laidOut: {
      road: "47832:ebeead45",
      shoulders: "56692:b6e0abc7",
      kerbs: "95664:618d0a52",
      trackside: "18067:2663199",
      blocks: "13320:bc6c6541",
      trees: "20085:ba120a67",
      tufts: "246745:63926fc6",
      racingLine: "10626:d87d7634",
    },
    driven: { colliders: "88001:8e692ec4", drive: "9600:bdc381f3" },
  },
};

/** Decimals that count. Finer than anything seen or felt, coarser than the last bit of a sine. */
const PRECISION = 1e6;

/** The number of values inside `data`, in order, and a hash of them all (FNV-1a). */
function fingerprint(data: unknown): string {
  let hash = 0x811c9dc5;
  let count = 0;
  const mix = (text: string): void => {
    for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
    hash = Math.imul(hash ^ 0x2c, 0x01000193);
    count++;
  };
  const visit = (value: unknown): void => {
    if (typeof value === "number") mix(String(Math.round(value * PRECISION)));
    else if (ArrayBuffer.isView(value)) for (const entry of value as Float32Array) visit(entry);
    else if (Array.isArray(value)) value.forEach(visit);
    else if (typeof value === "object" && value !== null) Object.values(value).forEach(visit);
    else mix(String(value));
  };
  visit(data);
  return `${count}:${(hash >>> 0).toString(16)}`;
}

const DRIVE_TICKS = 1200;

beforeAll(initPhysics);

describe.each(TRACKS)("$name, on flat ground", ({ id }) => {
  const level = createTrackLevel(id);
  const track = level.track!;
  const land = level.land!;

  it("is laid out as it has always been", () => {
    const { road, shoulders, kerbs } = buildTrackMesh(track, land);
    expect({
      road: fingerprint(road),
      shoulders: fingerprint(shoulders),
      kerbs: fingerprint(kerbs),
      trackside: fingerprint(level.trackside),
      blocks: fingerprint(buildBarrierBlocks(level.trackside)),
      trees: fingerprint(placeTrees(track, land).map(({ species, x, z, size, seed }) => [species, x, z, size, seed])),
      tufts: fingerprint(placeTufts(track, land)),
      racingLine: fingerprint(buildRacingLine(track, level.car.racingLine)),
    }).toEqual(FINGERPRINTS[id].laidOut);
  });

  it("has the same colliders, in the same order, and drives the same", () => {
    const world = createWorld(level);
    const colliders: unknown[] = [];
    world.forEachCollider((collider) => {
      // A box has no vertices to read, only its size.
      const { shape } = collider;
      const size = "halfExtents" in shape ? shape.halfExtents : "vertices" in shape ? shape.vertices : null;
      colliders.push(shape.type, collider.translation(), collider.rotation(), size, collider.friction(), collider.collisionGroups());
    });

    const car = createVehicle(world, structuredClone(level.car.tuning), level.spawn);
    const driver = createDriver(surveyRoad(track, level.car), { pace: 1, bias: 0 });
    driver.reset(track.stations.length - 3);
    const poses: unknown[] = [];
    for (let tick = 0; tick < DRIVE_TICKS; tick++) {
      // It runs wide for a while, over the kerb and the bank and back.
      const wide = tick > 700 && tick < 760;
      const input = driver.drive(car.currentPose, [], FIXED_STEP_SECONDS);
      car.applyInput(wide ? { ...NEUTRAL_INPUT, throttle: 0.5, steer: 0.35 } : input, FIXED_STEP_SECONDS);
      world.step();
      car.capturePose();
      poses.push(car.currentPose.position, car.currentPose.rotation, car.forwardSpeed);
    }
    expect({ colliders: fingerprint(colliders), drive: fingerprint(poses) }).toEqual(FINGERPRINTS[id].driven);
  });
});
