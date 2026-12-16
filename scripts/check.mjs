import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import { gunzipSync } from "node:zlib";
import "./fixtures.mjs";
const cli = "target/release/gb-runner",
  path = (id) => "target/fixtures/" + id + ".gb";
function run(id, ...args) {
  return execFileSync(cli, [path(id), ...args.map(String)], {
    encoding: "utf8",
  }).split("\n")[0];
}
const dmg = "118495d907d3a81ad42ad4695ee845a1b70d48f4293cf9573b8afe586be27609";
const color =
  "6336b4400de473a483a239d6c3f7809ca2575c32b8e4c59fad5ee8a4942624ad";
const sgb = "ac5160a2a3bb57bb2027413fbdb0942eefdf21b10476ad3f1adc839d6a87c4de";
for (const [id, model, hash] of [
  ["dmg", "auto", dmg],
  ["dmg", "cgb", dmg],
  ["dmg", "agb", dmg],
  ["dual", "dmg", dmg],
  ["dual", "auto", color],
  ["color", "auto", color],
  ["color", "agb", color],
  ["super", "sgb", sgb],
  ["super", "sgb2", sgb],
  ...["multi", "rumble", "mbc2", "mbc30", "plain", "huc1"].map((id) => [
    id,
    "auto",
    dmg,
  ]),
]) {
  const args = [
    "--model",
    model,
    "--frames",
    60,
    "--input",
    "scripts/replay.txt",
    "--expect",
    hash,
  ];
  const log = run(
    id,
    ...args,
    "--state-out",
    "target/live.gbstate",
    "--save-out",
    "target/progress.sav",
    "--checkpoints",
    "target/trace",
  );
  assert.match(log, /peak=[1-9]/);
  if (!["plain", "mbc2"].includes(id)) {
    // Movement, new target and one actual collection by the emulated game.
    assert.match(log, /ram_status=605c1501/);
  }
  assert.equal(log, run(id, ...args, "--state-out", "target/repeat.gbstate"));
  assert(
    fs
      .readFileSync("target/live.gbstate")
      .equals(fs.readFileSync("target/repeat.gbstate")),
  );
  const frames = fs.readFileSync("target/trace", "utf8").trim().split("\n");
  assert.notEqual(frames[8].split(" ")[2], hash);
  run(
    id,
    "--model",
    model,
    "--frames",
    10,
    "--state-in",
    "target/live.gbstate",
    "--expect",
    hash,
  );
  if (!["plain", "mbc2"].includes(id))
    run(
      id,
      "--model",
      model,
      "--frames",
      10,
      "--save-in",
      "target/progress.sav",
      "--expect",
      hash,
    );
  if (id === "super") assert.match(log, /players=2/);
  console.log("PASS", id, model, log);
}
for (const id of ["one", "two", "clock", "five", "huc", "tilt"]) {
  const log = run(
    "check-" + id,
    "--frames",
    2,
    "--peer",
    "5a",
    "--expect-serial",
    "OK",
    "--save-out",
    "target/board.sav",
  );
  const save = fs.readFileSync("target/board.sav");
  if (id === "tilt") assert.equal(save.readUInt16BE(2), 0x4512);
  if (id === "clock") assert.equal(save[46], 58);
  console.log("PASS", id, log);
}
for (const [id, n, hash] of [
  ["dmg", 256, dmg],
  ["color", 2304, color],
])
  run(
    id,
    "--boot",
    "target/fixtures/boot-" + n + ".bin",
    "--input",
    "scripts/replay.txt",
    "--expect",
    hash,
  );
for (const flags of [
  ["--model", "dmg"],
  ["--expect", dmg],
  ["--boot", "target/fixtures/boot-256.bin"],
  ["--state-in", "target/live.gbstate"],
])
  assert.equal(spawnSync(cli, [path("color"), ...flags]).status, 1);
console.log("PASS boot mapping and incompatible input assertions");

// Saved by 69fbaed with dmg.gb --model dmg --frames 10 --state-out dmg-v1.gbstate.
const legacy = gunzipSync(fs.readFileSync("scripts/dmg-v1.gbstate.gz"));
assert.equal(legacy.subarray(0, 8).toString(), "GBSTATE\x01");
fs.writeFileSync("target/legacy.gbstate", legacy);
const resumed = run(
  "dmg",
  "--state-in",
  "target/legacy.gbstate",
  "--frames",
  1,
  "--expect",
  "f1fefed106c2b0b29db5437c48bd2e3dd6b172f8dab41385fb996e22f1d3b02c",
);
assert.match(resumed, /dots=772464 .*peak=[1-9]/);
console.log("PASS version 1 DMG snapshot continuation");
