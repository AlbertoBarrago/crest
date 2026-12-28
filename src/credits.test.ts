import { describe, expect, it } from "vitest";
import { dependencies } from "../package.json";
import { CREATOR, CREDITS, LICENCES_FILE, SOURCE, SOURCE_LICENCE } from "./credits";

/** Made for this game. */
const OWN_FILES = ["favicon.svg", LICENCES_FILE];
/** Never sent to players. */
const DEVELOPMENT_ONLY = ["three/addons/libs/lil-gui.module.min.js"];

const credits = CREDITS.flatMap((section) => section.credits);

describe("the credits", () => {
  it("account for every file the game comes with, and for no other", () => {
    const files = Object.keys(import.meta.glob("/public/**/*")).map((path) => path.replace("/public/", ""));
    expect(files).toContain("models/goblin.glb");
    expect([...credits.flatMap((credit) => credit.files ?? []), ...OWN_FILES].sort()).toEqual(files.sort());
  });

  it("account for every library", () => {
    const modules = credits.flatMap((credit) => credit.modules ?? []);
    expect(modules).toEqual(expect.arrayContaining(Object.keys(dependencies)));
    // Three.js carries the work of others with it.
    const sources = Object.values(import.meta.glob<string>("./**/*.ts", { query: "?raw", import: "default", eager: true }));
    const carried = sources.flatMap((source) => [...source.matchAll(/from "(three\/addons\/libs\/[^"]+)"/g)].map(([, module]) => module));
    expect(carried.length).toBeGreaterThan(0);
    expect([...modules, ...DEVELOPMENT_ONLY]).toEqual(expect.arrayContaining(carried));
  });

  it("come with the licence of every library", () => {
    const [licences] = Object.values(import.meta.glob<string>("/public/licences.txt", { query: "?raw", import: "default", eager: true }));
    const headings = [...(licences ?? "").matchAll(/^=+\n(\S+).*\n=+$/gm)].map(([, name]) => name);
    const software = CREDITS.find(({ title }) => title === "Software")?.credits ?? [];
    expect(headings.sort()).toEqual(software.map(({ name }) => name).sort());
  });

  it("link only to safe pages", () => {
    const links = [CREATOR, SOURCE, SOURCE_LICENCE, ...credits.flatMap((credit) => [credit, credit.licence, ...(credit.by ? [credit.by] : [])])];
    for (const { url } of links) expect(new URL(url).protocol).toBe("https:");
  });
});
