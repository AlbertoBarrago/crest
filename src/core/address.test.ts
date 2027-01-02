import { describe, expect, it } from "vitest";
import { queryFor, readAddress, readCar, readRival, withLoadedLevel, withRival, withoutStart } from "./address";

describe("the page's address", () => {
  it("opens the track chosen last when it says nothing", () => {
    expect(readAddress("", "thornknot", false)).toEqual({ level: "thornknot", start: null });
  });

  it("wins over the track chosen last, and opens the default for a level it does not know", () => {
    expect(readAddress("?level=galewind", "thornknot", false).level).toBe("galewind");
    expect(readAddress("?level=arena", "thornknot", false).level).toBe("arena");
    for (const unknown of ["nowhere", "", "Galewind"]) {
      expect(readAddress(`?level=${unknown}`, "thornknot", false).level).toBe("circuit");
    }
  });

  it("puts everyone who races with friends on the track of the invitation", () => {
    expect(readAddress("?room=ABC", "thornknot", true).level).toBe("circuit");
    expect(readAddress("?level=galewind&room=ABC", "thornknot", true).level).toBe("galewind");
    expect(readAddress("?level=galewind&mode=online", "thornknot", false)).toEqual({ level: "galewind", start: "online" });
    expect(readAddress("?mode=online", "thornknot", false)).toEqual({ level: "thornknot", start: "online" });
  });

  it("never opens the arena for a race with friends", () => {
    expect(readAddress("?level=arena&room=ABC", "thornknot", true).level).toBe("circuit");
    expect(readAddress("?level=arena&mode=online", "thornknot", false).level).toBe("circuit");
  });

  it("starts only with something that can be started", () => {
    expect(readAddress("?mode=race", "circuit", false).start).toBe("race");
    expect(readAddress("?mode=chess", "circuit", false).start).toBeNull();
  });

  it("is read back as it was written", () => {
    expect(readAddress(queryFor("galewind", "race"), "circuit", false)).toEqual({ level: "galewind", start: "race" });
    expect(readAddress(queryFor("thornknot", "qualifying"), "circuit", false)).toEqual({ level: "thornknot", start: "qualifying" });
    expect(readAddress(queryFor("circuit", "online"), "galewind", false)).toEqual({ level: "circuit", start: "online" });
  });

  it("never names a level other than the loaded one", () => {
    const query = "?level=arena&mode=race&room=ABC";
    const { level } = readAddress(query, "thornknot", true);
    expect(withLoadedLevel(query, level)).toBe("?level=circuit&mode=race&room=ABC");
    expect(withLoadedLevel("?level=nowhere", readAddress("?level=nowhere", "thornknot", false).level)).toBe("?level=circuit");
    for (const right of ["?level=thornknot&mode=race", "?level=arena"]) {
      expect(withLoadedLevel(right, readAddress(right, "circuit", false).level)).toBe(right);
    }
    // One that names none goes on naming none.
    expect(withLoadedLevel("?room=ABC", "circuit")).toBe("?room=ABC");
    expect(withLoadedLevel("", "circuit")).toBe("");
  });

  it("forgets only what to start with", () => {
    expect(withoutStart("?level=galewind&mode=race")).toBe("?level=galewind");
    expect(withoutStart("?mode=race")).toBe("");
  });
});

it("names a car to try, if there is one of that name", () => {
  expect(readCar("?level=circuit&car=grimwald")).toBe("grimwald");
  for (const query of ["", "?car=tractor", "?car=toString"]) expect(readCar(query)).toBeNull();
});

describe("the lap to race against", () => {
  const lap = "0123456789abcdef";

  it("goes with its track and survives a reload", () => {
    const query = queryFor("galewind", "timeAttack", lap);
    expect(readAddress(query, "circuit", false)).toEqual({ level: "galewind", start: "timeAttack" });
    expect(readRival(query)).toBe(lap);
    expect(readRival(withoutStart(query))).toBe(lap);
    expect(readRival(queryFor("galewind", "race"))).toBeNull();
  });

  it("can be changed or left in place", () => {
    expect(withRival("", { track: "circuit", id: lap })).toBe(`?level=circuit&rival=${lap}`);
    expect(withRival(`?level=circuit&rival=${lap}`, null)).toBe("?level=circuit");
  });

  it("is nothing when it makes no sense", () => {
    for (const query of [`?rival=${lap}`, "?level=circuit&rival=../x", "?level=circuit"]) expect(readRival(query)).toBeNull();
  });
});
