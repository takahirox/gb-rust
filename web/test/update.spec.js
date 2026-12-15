import { test, expect } from "@playwright/test";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { once } from "node:events";

// A second origin simulates interrupted deployment without changing audited dist.
test("failed, interrupted and waiting releases leave old clients intact", async ({
  context,
  page,
}) => {
  let release = "one",
    broken = false;
  const server = http.createServer((req, res) => {
    const file = path.basename(req.url.endsWith("/") ? "index.html" : req.url);
    if (!fs.existsSync("dist/" + file)) {
      res.writeHead(404);
      res.end();
      return;
    }
    if (file === "gb.wasm" && broken === "interrupt") {
      res.destroy();
      return;
    }
    const mime = {
      ".js": "text/javascript",
      ".html": "text/html",
      ".css": "text/css",
      ".png": "image/png",
      ".wasm": "application/wasm",
      ".webmanifest": "application/manifest+json",
    }[path.extname(file)];
    res.writeHead(200, { "Content-Type": mime, "Cache-Control": "no-store" });
    const bytes = fs.readFileSync("dist/" + file);
    if (file === "sw.js")
      res.end(
        bytes
          .toString()
          .replace(/,release="[^"]+"/, ',release="' + release + '"'),
      );
    else if (file === "gb.wasm" && broken) res.end("corrupt");
    else res.end(bytes);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const origin = "http://127.0.0.1:" + server.address().port;
    const launch = async (p, dir) => {
      await p.goto(origin + "/" + dir + "/");
      await p.evaluate(() => navigator.serviceWorker.ready);
      await expect
        .poll(() => p.evaluate(() => !!navigator.serviceWorker.controller))
        .toBeTruthy();
    };
    const other = await context.newPage(),
      second = await context.newPage();
    await launch(other, "independent");
    await other.evaluate(() => caches.open("unrelated"));
    await launch(page, "gb-rust");
    await launch(second, "gb-rust");
    const update = () =>
      page.evaluate(async () => {
        const reg = await navigator.serviceWorker.ready;
        const found = new Promise((resolve) =>
          reg.addEventListener(
            "updatefound",
            () => {
              const w = reg.installing;
              w.addEventListener("statechange", () => {
                if (["installed", "redundant"].includes(w.state))
                  resolve(w.state);
              });
            },
            { once: true },
          ),
        );
        await reg.update();
        return found;
      });
    for (const failure of ["corrupt", "interrupt"]) {
      release = failure;
      broken = failure;
      expect(await update()).toBe("redundant");
      await second.reload();
      await expect(second.locator("#open")).toBeEnabled();
    }
    broken = false;
    release = "two";
    expect(await update()).toBe("installed");
    await page.close();
    expect(
      await second.evaluate(
        async () => !!(await navigator.serviceWorker.ready).waiting,
      ),
    ).toBe(true);
    await second.close();
    const names = () => other.evaluate(() => caches.keys());
    await expect
      .poll(names)
      .not.toContain("gb-rust|" + origin + "/gb-rust/|one");
    expect(await names()).toEqual(
      expect.arrayContaining([
        "unrelated",
        "gb-rust|" + origin + "/independent/|one",
        "gb-rust|" + origin + "/gb-rust/|two",
      ]),
    );
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
