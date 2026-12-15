import fs from "node:fs";
import { createHash } from "node:crypto";
import { PNG } from "pngjs";
const hash = (data) => createHash("sha256").update(data).digest("base64");
fs.rmSync("dist", { recursive: true, force: true });
fs.cpSync("src", "dist", { recursive: true });
fs.copyFileSync(
  "../target/wasm32-unknown-unknown/release/gb_wasm.wasm",
  "dist/gb.wasm",
);
// A pixel-art shooting star inside the maskable icon safe area.
const art = [
  "...............",
  "...............",
  ".........*.....",
  "........***....",
  "......*******..",
  ".......*****...",
  ".......**.**...",
  "....+..*...*...",
  "...+..+........",
  "..+..+...+.....",
  "....+..++......",
  "...+..+........",
  ".....+.........",
  "...............",
  "...............",
];
for (const [file, n] of Object.entries({
  apple: 180,
  "icon-192": 192,
  "icon-512": 512,
  maskable: 512,
})) {
  const png = new PNG({ width: n, height: n });
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const c = art[Math.floor((y * 15) / n)][Math.floor((x * 15) / n)];
      png.data.writeUInt32BE(
        c === "*" ? 0xe0f0b6ff : c === "+" ? 0x87c6a2ff : 0x173e36ff,
        (n * y + x) * 4,
      );
    }
  fs.writeFileSync("dist/" + file + ".png", PNG.sync.write(png));
}
const assets = JSON.stringify(
  Object.fromEntries(
    fs
      .readdirSync("dist")
      .sort()
      .map((f) => [f, hash(fs.readFileSync("dist/" + f))]),
  ),
);
const sw = fs.readFileSync("sw.js", "utf8");
fs.writeFileSync(
  "dist/sw.js",
  "const assets=" +
    assets +
    ",release=" +
    JSON.stringify(hash(assets + sw)) +
    ";\n" +
    sw,
);
