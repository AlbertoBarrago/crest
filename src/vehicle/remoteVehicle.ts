import RAPIER from "@dimforge/rapier3d-compat";
import type { Vec3 } from "../physics/math";
import { OTHER_CAR_GROUPS } from "../physics/world";
import type { VehicleTuning } from "./tuning";
import type { Vehicle, VehiclePose } from "./vehicle";

/** A car simulated on another player's machine: here it only goes where it is said to be. */
export interface RemoteVehicle extends Pick<Vehicle, "previousPose" | "currentPose" | "expectCrash" | "dispose"> {
  /** Moves to `pose` with the next step of the world. Call before stepping it. */
  drive(pose: VehiclePose, stepSeconds: number): void;
  /** Whether other cars can run into it. */
  setSolid(solid: boolean): void;
}

/** Further than this in a tick it is not driving there, metres. */
const TELEPORT_DISTANCE = 3;
const STILL: Vec3 = { x: 0, y: 0, z: 0 };

/**
 * It is a body like any other car's, with its weight and its speed, so that running into it pushes
 * both by their share instead of feeling like a wall. What that does to it here is forgotten at the
 * next tick: its own player's machine has worked out the same crash, and will tell. It meets cars
 * only: the road and the barriers have already had their say over there.
 */
export function createRemoteVehicle(world: RAPIER.World, tuning: VehicleTuning, start: VehiclePose): RemoteVehicle {
  const { mass, halfWidth, halfHeight, halfLength } = tuning.chassis;
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setGravityScale(0).setCanSleep(false));
  const collider = world.createCollider(
    RAPIER.ColliderDesc.cuboid(halfWidth, halfHeight, halfLength)
      .setMass(mass)
      .setFriction(0.3)
      .setRestitution(0)
      .setCollisionGroups(OTHER_CAR_GROUPS),
    body,
  );
  let previousPose = start;
  let currentPose = start;
  body.setTranslation(start.position, true);
  body.setRotation(start.rotation, true);

  return {
    get previousPose() {
      return previousPose;
    },
    get currentPose() {
      return currentPose;
    },
    drive(pose, stepSeconds) {
      const [from, to] = [currentPose.position, pose.position];
      const travel = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
      const teleported = Math.hypot(travel.x, travel.y, travel.z) > TELEPORT_DISTANCE;
      previousPose = teleported ? pose : currentPose;
      currentPose = pose;
      body.setTranslation(previousPose.position, true);
      body.setRotation(pose.rotation, true);
      body.setAngvel(STILL, true);
      body.setLinvel(
        teleported ? STILL : { x: travel.x / stepSeconds, y: travel.y / stepSeconds, z: travel.z / stepSeconds },
        true,
      );
    },
    setSolid(solid) {
      if (collider.isEnabled() !== solid) collider.setEnabled(solid);
    },
    // The other body looks ahead for both.
    expectCrash: () => undefined,
    dispose: () => world.removeRigidBody(body),
  };
}
