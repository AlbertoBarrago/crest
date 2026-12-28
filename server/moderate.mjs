/**
 * Takes laps off the published leaderboard, whoever sent them.
 *
 *   pnpm moderate setup                 makes a new key: the server and this machine keep it
 *   pnpm moderate list <track>
 *   pnpm moderate remove <track> <id>
 *
 * A track goes by its id in `src/track/catalogue.ts`: Evenfall is `circuit`.
 *
 * The key is in a file that git ignores. On another machine `setup` makes a new one, and the old one stops working.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const KEY_FILE = fileURLToPath(new URL(".moderator-key", import.meta.url));
const SERVER = process.env.CREST_SERVER ?? "https://crest-rooms.albertobarrago.workers.dev";
const ORIGIN = "https://albz.it";

function fail(message) {
  console.error(message);
  process.exit(1);
}

function readKey() {
  try {
    return readFileSync(KEY_FILE, "utf8").trim();
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return fail("There is no key on this machine: run `pnpm moderate setup` first.");
  }
}

async function ask(path, init = {}) {
  const response = await fetch(`${SERVER}/laps/${path}`, {
    ...init,
    headers: { Origin: ORIGIN, "X-Crest-Player-Key": "0".repeat(32), ...init.headers },
  }).catch((error) => fail(`${SERVER} cannot be reached: ${error.cause?.message ?? error.message}`));
  if (!response.ok) fail(`The server answered ${response.status}: ${await response.text()}`);
  return response;
}

function setup() {
  const key = randomBytes(32).toString("hex");
  // Written first, beside the old one: a disk that refuses must not leave the server with a key nobody has.
  const written = `${KEY_FILE}.new`;
  writeFileSync(written, key, { mode: 0o600 });
  // Through the standard input: on the command line other programs could read it.
  const { status } = spawnSync("pnpm", ["exec", "wrangler", "secret", "put", "MODERATOR_KEY"], {
    cwd: fileURLToPath(new URL(".", import.meta.url)),
    input: key,
    stdio: ["pipe", "inherit", "inherit"],
  });
  if (status !== 0) {
    rmSync(written);
    fail("The server did not take the key: nothing has changed on this machine.");
  }
  renameSync(written, KEY_FILE);
  console.log("Done: this machine can moderate the leaderboard.");
}

async function list(track) {
  const laps = await (await ask(track)).json();
  if (laps.length === 0) console.log("No laps.");
  // The server has taken control characters out of the names.
  laps.forEach(({ id, name, seconds }, index) => console.log(`${String(index + 1).padStart(2)}  ${id}  ${seconds.toFixed(3).padStart(8)}  ${JSON.stringify(name)}`));
}

async function remove(track, id) {
  await ask(`${track}/${id}`, { method: "DELETE", headers: { "X-Crest-Moderator-Key": readKey() } });
  console.log("Removed.");
}

const [command, track, id] = process.argv.slice(2);
if (command === "setup") setup();
else if (command === "list" && track) await list(track);
else if (command === "remove" && track && id) await remove(track, id);
else fail("Usage: pnpm moderate setup | list <track> | remove <track> <id>");
