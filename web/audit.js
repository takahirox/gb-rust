import fs from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { PNG } from "pngjs";
const read = (f) => fs.readFileSync("dist/" + f);
const expected =
  "app.webmanifest apple.png controls.js gb.wasm icon-192.png icon-512.png index.html layout.js machine.js main.js maskable.png storage.js style.css sw.js wake-lock.js".split(
    " ",
  );
assert.deepEqual(fs.readdirSync("dist").sort(), expected);
const sw = read("sw.js").toString();
const hashes = JSON.parse(sw.match(/^const assets=(.*),release=/)[1]);
for (const f of expected) {
  if (f !== "sw.js")
    assert.equal(
      hashes[f],
      createHash("sha256").update(read(f)).digest("base64"),
    );
  if (/js$|html$|css$/.test(f))
    assert.doesNotMatch(
      read(f).toString().replace("https://github.com/takahirox/gb-rust", ""),
      /https?:\/\/|skipWaiting|eval\(/,
    );
}
assert(WebAssembly.validate(read("gb.wasm")));
const manifest = JSON.parse(read("app.webmanifest"));
assert.equal(manifest.id, "/gb-rust/");
assert.equal(manifest.start_url, "./");
assert.equal(manifest.scope, "./");
assert.equal(manifest.display, "standalone");
for (const icon of [
  ...manifest.icons,
  { src: "apple.png", sizes: "180x180" },
]) {
  const { width, height } = PNG.sync.read(read(icon.src));
  assert.equal(width + "x" + height, icon.sizes);
}
assert(manifest.icons.some((i) => i.purpose === "maskable"));
assert.match(read("index.html").toString(), /connect-src 'self'/);
console.log(
  "Audited",
  expected.length,
  "files and",
  Object.keys(hashes).length,
  "shell digests",
);
