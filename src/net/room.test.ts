import { describe, expect, it, vi } from "vitest";
import { PROTOCOL_VERSION } from "./messages";
import { createRoom } from "./room";
import type { RoomClient } from "./roomClient";
import { drivingPose } from "./testPose";
import { createTestRoom } from "./testRoom";

function fill(count: number) {
  const place = createTestRoom();
  const started = vi.fn();
  const clients = Array.from({ length: count }, (_, index) => place.join(`Player ${index}`, { started }));
  place.advance(1.5);
  return { place, clients, started };
}
const allReady = (clients: RoomClient[]): void => clients.forEach((client) => client.setReady(true));

describe("a room", () => {
  it("gives each player a car and tells everyone who is in", () => {
    const { clients } = fill(6);
    expect(clients.map(({ car }) => car)).toEqual([0, 1, 2, 3, 4, 5]);
    for (const { players, phase } of clients) {
      expect(phase).toBe("lobby");
      expect(players.map(({ name }) => name)).toEqual([0, 1, 2, 3, 4, 5].map((index) => `Player ${index}`));
    }
  });

  it("is on the track of whoever opened it, and sends there anyone who comes from another", () => {
    const place = createTestRoom();
    const elsewhere = vi.fn();
    const host = place.join("Host", {}, "galewind");
    place.advance(0.5);
    const lost = place.join("Lost", { elsewhere }, "circuit");
    const friend = place.join("Friend", {}, "galewind");
    place.advance(0.5);
    expect(lost.closeReason).toBe("elsewhere");
    expect(elsewhere).toHaveBeenCalledExactlyOnceWith("galewind");
    expect(friend.phase).toBe("lobby");
    expect(host.players.map(({ name }) => name)).toEqual(["Host", "Friend"]);
  });

  describe("changing track", () => {
    /** Everyone loads the new page and comes back, in the order given. */
    const comeBack = (place: ReturnType<typeof createTestRoom>, clients: RoomClient[], order: number[], track: string): RoomClient[] =>
      order.map((index) => {
        const back = place.join(`Player ${index}`, {}, track, clients[index]?.car);
        place.advance(0.5);
        return back;
      });

    it("is for the host, who has been in the longest", () => {
      const { place, clients } = fill(3);
      expect(clients.map(({ isHost }) => isHost)).toEqual([true, false, false]);
      clients[1]?.changeTrack("galewind");
      place.advance(0.5);
      expect(clients.map(({ phase }) => phase)).toEqual(["lobby", "lobby", "lobby"]);
      clients[0]?.leave();
      place.advance(0.5);
      // The next to come in takes the car of the first, not the place.
      const late = place.join("Late");
      place.advance(0.5);
      expect(late.car).toBe(0);
      expect([clients[1]?.isHost, late.isHost]).toEqual([true, false]);
    });

    it("sends everyone there, and gives them back their cars and the host's place whoever comes first", () => {
      const place = createTestRoom();
      const elsewhere = vi.fn();
      const clients = [0, 1, 2].map((index) => place.join(`Player ${index}`, { elsewhere }));
      place.advance(0.5);
      clients[1]?.setReady(true);
      clients[0]?.changeTrack("galewind");
      place.advance(0.5);
      expect(elsewhere.mock.calls).toEqual([["galewind"], ["galewind"], ["galewind"]]);
      expect(place.room.seats.size).toBe(0);
      const back = comeBack(place, clients, [2, 1, 0], "galewind");
      expect(back.map(({ car }) => car)).toEqual([2, 1, 0]);
      expect(back.map(({ isHost }) => isHost)).toEqual([false, false, true]);
      expect(back[0]?.players.map(({ ready }) => ready)).toEqual([false, false, false]);
    });

    it("keeps the new track and the cars from someone who comes in meanwhile", () => {
      const { place, clients } = fill(2);
      clients[0]?.changeTrack("galewind");
      place.advance(0.5);
      const old = place.join("Old link");
      const early = place.join("Early", {}, "galewind");
      place.advance(0.5);
      expect(old.closeReason).toBe("elsewhere");
      expect(early.car).toBe(2);
      expect(comeBack(place, clients, [0], "galewind")[0]?.isHost).toBe(true);
      expect(early.isHost).toBe(false);
    });

    it("gives away the cars of those who do not come back", () => {
      const { place, clients } = fill(6);
      clients[0]?.changeTrack("galewind");
      place.advance(0.5);
      const early = place.join("Early", {}, "galewind");
      place.advance(0.5);
      expect(early.closeReason).toBe("full");
      place.advance(31);
      const [first] = comeBack(place, clients, [4], "galewind");
      expect(first?.car).toBe(0);
      expect(first?.isHost).toBe(true);
    });

    it("does not start a race without those still loading the track, unless they are too late", () => {
      const { place, clients } = fill(3);
      clients[0]?.changeTrack("galewind");
      place.advance(0.5);
      const back = comeBack(place, clients, [1, 2], "galewind");
      // The host is still away: nobody takes the place meanwhile.
      expect(back.map(({ isHost }) => isHost)).toEqual([false, false]);
      allReady(back);
      place.advance(5);
      expect(place.room.startAt).toBeNull();
      place.advance(27);
      expect(place.room.startAt).not.toBeNull();
      expect(back.map(({ isHost }) => isHost)).toEqual([true, false]);
    });

    it("keeps the cars through two changes close together", () => {
      const { place, clients } = fill(3);
      clients[0]?.changeTrack("galewind");
      place.advance(0.5);
      comeBack(place, clients, [0], "galewind")[0]?.changeTrack("thornknot");
      place.advance(0.5);
      const back = comeBack(place, clients, [2, 1, 0], "thornknot");
      expect(back.map(({ car }) => car)).toEqual([2, 1, 0]);
      expect(back[2]?.isHost).toBe(true);
    });

    it("does not give one car to two who say it was theirs", () => {
      const { place, clients } = fill(2);
      clients[0]?.changeTrack("galewind");
      place.advance(0.5);
      const back = comeBack(place, clients, [0, 0, 1], "galewind");
      expect(new Set(back.map(({ car }) => car)).size).toBe(3);
      expect(back[2]?.car).toBe(1);
    });

    it("has to wait for the race to end", () => {
      const { place, clients } = fill(2);
      allReady(clients);
      place.advance(1);
      clients[0]?.changeTrack("galewind");
      place.advance(1);
      expect(clients.map(({ phase }) => phase)).toEqual(["lobby", "lobby"]);
    });
  });

  it("belongs to the next who opens it once everyone has left", () => {
    const place = createTestRoom();
    const first = place.join("First", {}, "galewind");
    place.advance(0.5);
    first.leave();
    place.advance(0.5);
    const next = place.join("Next", {}, "thornknot");
    place.advance(0.5);
    expect(next.phase).toBe("lobby");
  });

  it("refuses a seventh, and gives a freed place to the next", () => {
    const { place, clients } = fill(6);
    const late = place.join("Late");
    place.advance(0.2);
    expect(late.closeReason).toBe("full");
    clients[2]?.leave();
    place.advance(0.2);
    const next = place.join("Next");
    place.advance(0.2);
    expect(next.car).toBe(2);
  });

  it("starts when all are ready, at the same moment for all, and not alone", () => {
    const { place, clients, started } = fill(1);
    allReady(clients);
    place.advance(1);
    expect(started).not.toHaveBeenCalled();
    const second = place.join("Second", { started });
    place.advance(1);
    expect(started).not.toHaveBeenCalled();
    second.setReady(true);
    place.advance(1);
    expect(started).toHaveBeenCalledTimes(2);
    const [first, other] = started.mock.calls;
    expect(first).toEqual(other);
    const at = first?.[1] as number;
    // Each works out the room's time on its own, and they agree.
    expect(clients[0]!.now()).toBeCloseTo(second.now(), 2);
    expect(at - second.now()).toBeGreaterThan(4);
  });

  it("lets nobody in during a race", () => {
    const { place, clients } = fill(2);
    allReady(clients);
    place.advance(1);
    const late = place.join("Late");
    place.advance(0.2);
    expect(late.closeReason).toBe("racing");
  });

  it("passes a car's pose on to the others, signed with its own number", () => {
    const { place, clients } = fill(3);
    allReady(clients);
    place.advance(1);
    const pose = drivingPose();
    clients[1]!.report(clients[1]!.now(), 12, pose);
    place.advance(0.1);
    for (const index of [0, 2]) {
      const seen = clients[index]!.remote(1).advance(clients[index]!.now(), 1 / 60);
      expect(seen?.progress).toBe(12);
      expect(seen?.pose.position.x).toBeCloseTo(pose.position.x, 1);
      expect(clients[index]!.remote(0).advance(clients[index]!.now(), 1 / 60)).toBeNull();
    }
    expect(clients[1]!.remote(1).advance(clients[1]!.now(), 1 / 60)).toBeNull();
  });

  it("ends the race when all have finished, with the same times for all, and can start another", () => {
    const { place, clients, started } = fill(3);
    allReady(clients);
    place.advance(1);
    const at = started.mock.calls[0]?.[1] as number;
    place.advance(at - clients[0]!.now() + 100);
    clients[2]!.finish(100.01);
    place.advance(1);
    // A time that cannot be true: the server's is taken instead.
    clients[0]!.finish(12);
    place.advance(2);
    expect(clients[0]!.racing).toBe(true);
    clients[1]!.finish(103.02);
    place.advance(0.2);
    for (const client of clients) {
      expect(client.finished(2)).toBe(100.01);
      expect(client.finished(0)).toBeGreaterThan(100.9);
      expect(client.finished(1)).toBe(103.02);
      expect(client.racing).toBe(false);
      expect(client.players.every(({ ready }) => !ready)).toBe(true);
    }
    allReady(clients);
    place.advance(1);
    expect(started).toHaveBeenCalledTimes(6);
    expect(clients[1]!.finished(2)).toBeNull();
  });

  it("does not wait for ever for the last one", () => {
    const { place, clients } = fill(2);
    allReady(clients);
    place.advance(100);
    clients[0]!.finish(clients[0]!.now() - (place.room.startAt ?? 0));
    place.advance(170);
    expect(clients[0]!.racing).toBe(true);
    place.advance(15);
    expect(clients[0]!.racing).toBe(false);
  });

  it("goes on without a player who leaves or falls silent", () => {
    const { place, clients } = fill(3);
    allReady(clients);
    place.advance(1);
    clients[0]!.leave();
    place.advance(0.2);
    expect(clients[1]!.players.map(({ car }) => car)).toEqual([1, 2]);
    place.cut(clients[2]!);
    place.advance(35);
    expect(clients[1]!.players.map(({ car }) => car)).toEqual([1]);
    expect(clients[1]!.racing).toBe(true);
  });

  it("keeps the one who has been ready for long, whoever is heard first", () => {
    const { place, clients } = fill(3);
    clients[0]!.setReady(true);
    place.advance(20);
    clients[1]!.setReady(true);
    place.advance(20);
    clients[2]!.setReady(true);
    place.advance(5);
    expect(place.room.startAt).not.toBeNull();
    // It is still loading, and the others are not.
    clients[1]!.report(clients[1]!.now(), 0, drivingPose());
    place.advance(1);
    expect(place.room.seats.size).toBe(3);
  });

  it("does not let a finish that cannot be true end the race of the others", () => {
    const { place, clients } = fill(2);
    allReady(clients);
    place.advance(8);
    clients[0]!.finish(2);
    place.advance(180);
    expect(clients[1]!.racing).toBe(true);
    expect(clients[1]!.finished(0)).toBeNull();
  });

  it("forgives what comes all at once after a hole in the connection", () => {
    const { place, clients } = fill(2);
    allReady(clients);
    place.advance(20);
    for (let count = 0; count < 25 * 20; count++) clients[0]!.report(clients[0]!.now(), count, drivingPose());
    place.advance(1);
    expect(place.room.seats.size).toBe(2);
  });

  it("shuts out what is not our game", () => {
    const sent: string[] = [];
    const closed: string[] = [];
    const room = createRoom<string>({ send: (_, message) => sent.push(String(message)), close: (id) => closed.push(id) });
    room.receive("old", JSON.stringify({ kind: "hello", version: 0, name: "Old" }), 1);
    expect(sent.at(-1)).toContain("version");
    room.receive("rude", JSON.stringify({ kind: "ping", sent: 1 }), 1);
    room.receive("odd", new ArrayBuffer(3), 1);
    room.receive("flood", JSON.stringify({ kind: "hello", version: PROTOCOL_VERSION, name: "Flood", track: "circuit" }), 1);
    expect(room.seats.size).toBe(1);
    for (let count = 0; count < 1000; count++) room.receive("flood", "?", 1.5);
    expect(room.seats.size).toBe(0);
    expect(closed).toEqual(expect.arrayContaining(["old", "rude", "flood"]));
  });

  it("carries on from what a previous life of it left", () => {
    const sent: string[] = [];
    const seats = [0, 1].map((car) => [car, { car, name: `P${car}`, ready: true, finished: null, track: "circuit", order: car }] as const);
    const room = createRoom<number>({ send: (_, message) => sent.push(String(message)), close: () => undefined }, { seats, startAt: 50 });
    room.receive(0, JSON.stringify({ kind: "finish", seconds: 100 }), 150);
    expect(JSON.parse(sent.at(-1) ?? "")).toEqual({ kind: "finish", car: 0, seconds: 100 });
    expect(room.startAt).toBe(50);
  });
});
