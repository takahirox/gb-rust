import http from "node:http";
import fs from "node:fs";
import path from "node:path";
const types = {
  ".js": "text/javascript",
  ".html": "text/html",
  ".css": "text/css",
  ".png": "image/png",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
};
http
  .createServer((req, res) => {
    const name = new URL(req.url, "http://localhost").pathname.match(
      /^\/(?:gb-rust|independent)\/([\w.-]*)$/,
    )?.[1];
    const file = name || "index.html";
    if (
      name === undefined ||
      !types[path.extname(file)] ||
      !fs.existsSync("dist/" + file)
    ) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, {
      "Content-Type": types[path.extname(file)],
      "Cache-Control": "no-cache",
    });
    fs.createReadStream("dist/" + file).pipe(res);
  })
  .listen(Number(process.env.PORT || 4173), "127.0.0.1", () =>
    console.log("Serving /gb-rust/ on 127.0.0.1"),
  );
