import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import png from "../web/node_modules/pngjs/lib/png.js";

for (const model of ["dmg", "cgb"]) {
  const path = "target/research/" + model + "-acid2";
  const ref = png.PNG.sync.read(
    readFileSync(
      path + "/img/reference" + (model === "dmg" ? "-dmg" : "") + ".png",
    ),
  );
  const log = execFileSync(
    "target/release/gb-runner",
    [
      path + ".rom",
      "--model",
      model,
      "--frames",
      "60",
      "--video",
      path + ".raw",
    ],
    { encoding: "utf8" },
  );
  const data = readFileSync(path + ".raw");
  assert.equal(data.length, 160 * 144 * 4);
  assert(data.equals(ref.data), "RGBA mismatch on " + model);
  console.log("PASS", model, "23040 pixels", log.trim());
}
