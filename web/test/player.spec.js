import { test, expect } from "@playwright/test";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
const fixture = (id) => fs.readFileSync("../target/fixtures/" + id + ".gb");
const file = async (p, label, buffer, name = "star.gb") => {
  const request = p.waitForEvent("filechooser");
  await p.getByText(label, { exact: true }).click();
  await (
    await request
  ).setFiles({ name, mimeType: "application/octet-stream", buffer });
};
async function open(p, id = "dmg") {
  await p.click("#open");
  await file(p, "Open local game…", fixture(id));
  await expect(p.locator("dialog")).not.toBeVisible();
  await expect(p.locator("#play")).toHaveText("Pause");
  await p.waitForTimeout(160);
}
async function ready(p) {
  p.on("pageerror", (e) => {
    throw e;
  });
  await p.goto("./");
  await expect(p.locator("#open")).toBeEnabled();
}
const picture = (p) => p.locator("canvas").evaluate((c) => c.toDataURL());
const getFile = async (p, text) => {
  const download = p.waitForEvent("download");
  await p.getByText(text, { exact: true }).first().click();
  return fs.readFileSync(await (await download).path());
};
async function data(p) {
  await p.click("#profiles");
  const bytes = await getFile(p, "Export current");
  await p.click("#close");
  return bytes;
}
const views = [
  [1280, 800],
  [390, 844],
  [320, 640],
  [320, 568],
  [844, 390],
  [667, 375],
  [568, 320],
  [500, 320],
];
async function capture(p, id) {
  const filePath = "../target/screens/" + id + ".png";
  await p.screenshot({ path: filePath });
}
async function geometry(p, width, height, full) {
  const info = await p.evaluate(() => {
    const boxes = {};
    for (const el of document.querySelectorAll(
      "#screen,#tools,#notice,#library,#directions,#actions,.system,.group button,canvas",
    )) {
      const { x, y, right, bottom, width, height } = el.getBoundingClientRect();
      if (width && height)
        boxes[el.id || "canvas"] = { x, y, right, bottom, width, height };
    }
    return { boxes, scroll: document.documentElement.scrollWidth };
  });
  const { boxes: b } = info;
  expect(info.scroll).toBeLessThanOrEqual(width);
  expect(b.canvas.width / b.canvas.height).toBeCloseTo(
    await p.locator("canvas").evaluate((c) => c.width / c.height),
    2,
  );
  for (const [k, r] of Object.entries(b)) {
    expect(r.x, k).toBeGreaterThanOrEqual(-1);
    expect(r.right, k).toBeLessThanOrEqual(width + 1);
    expect(r.y, k).toBeGreaterThanOrEqual(-1);
    expect(r.bottom, k).toBeLessThanOrEqual(height + 1);
  }
  const elements = [
    "screen",
    "tools",
    "directions",
    "actions",
    "select",
    "start",
    "notice",
    "library",
  ].filter((k) => b[k]);
  for (const a of elements)
    for (const c of elements)
      if (a !== c) {
        const r = b[a],
          s = b[c];
        expect(
          r.right <= s.x + 0.2 ||
            r.bottom <= s.y + 0.2 ||
            s.right <= r.x + 0.2 ||
            s.bottom <= r.y + 0.2,
          a + " " + c,
        ).toBeTruthy();
      }
  if (width <= 850) expect(b.directions).toBeTruthy();
  if (full) expect(b.library).toBeFalsy();
  const layout = () =>
    p
      .locator("canvas,#directions,#actions,#start,#select")
      .evaluateAll((elements) =>
        elements.map((e) => e.getBoundingClientRect().toJSON()),
      );
  const before = await layout();
  await p.evaluate(() => {
    document.getElementById("status").textContent = "Save failed. ".repeat(35);
    document.getElementById("retry").hidden = false;
  });
  expect(await layout()).toEqual(before);
  await p.evaluate(() => {
    document.getElementById("status").textContent = "";
    document.getElementById("retry").hidden = true;
  });
}
test("responsive player", async ({ page: p }) => {
  await p.addInitScript(() => {
    Element.prototype.requestFullscreen = undefined;
  });
  await ready(p);
  await expect(p.locator("#play")).toBeDisabled();
  for (const [width, height] of views) {
    await p.setViewportSize({ width, height });
    await capture(
      p,
      width === 1280 ? "empty" : "empty-" + width + "x" + height,
    );
    expect(
      await p.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  for (const id of ["dmg", "color", "super"]) {
    await open(p, id);
    for (const [width, height] of views) {
      await p.setViewportSize({ width, height });
      for (const full of [false, true]) {
        if (full) await p.click("#full");
        const label = id + "-" + width + "x" + height + (full ? "-full" : "");
        await capture(p, label);
        await geometry(p, width, height, full);
        if (full) await p.click("#full");
      }
    }
  }
});
test("native fullscreen and game picker", async ({ page: p }) => {
  await ready(p);
  await open(p);
  await p.click("#full");
  await expect
    .poll(() => p.evaluate(() => !!document.fullscreenElement))
    .toBe(true);
  await p.click("#settings");
  await expect(p.locator("#volume")).toBeVisible();
  await p.click("#close");
  await p.click("#save");
  await expect(p.locator("#load")).toBeEnabled();
  await p.click("#states");
  await capture(p, "states");
  await expect(p.locator("#items img")).toHaveCount(1);
  await p.click("#close");
  await p.click("#profiles");
  await capture(p, "profiles");
  await p.click("#close");
  await p.click("#full");
  await p.click("#open");
  await capture(p, "library");
});
test("input, pause, rewind branch and settings", async ({ page: p }) => {
  await ready(p);
  await open(p);
  await p.locator("canvas").focus();
  const initial = await picture(p);
  await p.keyboard.down("ArrowRight");
  await p.waitForTimeout(400);
  await p.keyboard.up("ArrowRight");
  expect(await picture(p)).not.toBe(initial);
  await p.click("#play");
  const x = (await data(p))[0];
  expect(x).toBeGreaterThan(68);
  await p.keyboard.down("f");
  await p.keyboard.down("r");
  await p.waitForTimeout(800);
  await p.keyboard.up("r");
  await p.keyboard.up("f");
  await expect(p.locator("#play")).toHaveText("Play");
  expect((await data(p))[0]).toBeLessThan(x);
  await p.click("#mute");
  await p.selectOption("#scale", "2");
  await p.selectOption("#filter", "Pixel");
  await p.click("#settings");
  await p.selectOption("#palette", "Grayscale");
  await p.selectOption("#model", "2");
  await expect(p.locator("dialog")).toBeHidden();
  await p.reload();
  await expect(p.locator("#play")).toBeEnabled();
  await expect(p.locator("#scale")).toHaveValue("2");
  await expect(p.locator("#mute")).toHaveText("Unmute");
  await expect(p.locator("#filter")).toHaveValue("Pixel");
  await p.click("#settings");
  await expect(p.locator("#palette")).toHaveValue("Grayscale");
  await expect(p.locator("#model")).toHaveValue("2");
});
test("WASM and native parity across models", async ({ page: p }) => {
  await ready(p);
  for (const [id, model] of [
    ["dmg", 1],
    ["dmg", 2],
    ["dual", 1],
    ["color", 2],
    ["super", 3],
    ["super", 4],
    ["color", 5],
  ]) {
    const result = await p.evaluate(
      async ({ data, model }) => {
        const { machine } = await import("./machine.js");
        const { identify } = await import("./storage.js");
        const core = await machine();
        const info = core.stage(
          Uint8Array.from(atob(data), (c) => c.charCodeAt(0)),
          model,
        );
        core.commit();
        const pcm = [];
        for (let i = 0; i < 60; i++)
          pcm.push(
            ...core.frame(
              i < 10 ? 0 : i < 38 ? 1 : i < 40 ? 16 : i < 52 ? 8 : 0,
            ),
          );
        const hash = await identify(core.video(1));
        const snapshot = core.snapshot();
        core.frame(2);
        const after = await identify(core.snapshot());
        core.restore(snapshot);
        core.frame(2);
        return {
          hash,
          after,
          again: await identify(core.snapshot()),
          audio: await identify(new Int16Array(pcm).buffer),
          peak: pcm.reduce((a, b) => Math.max(a, b), 0),
          players: core.info()[4],
        };
      },
      { data: fixture(id).toString("base64"), model },
    );
    const output = execFileSync(
      "../target/release/gb-runner",
      [
        "../target/fixtures/" + id + ".gb",
        "--model",
        ["auto", "dmg", "cgb", "sgb", "sgb2", "agb"][model],
        "--frames",
        "60",
        "--input",
        "../scripts/replay.txt",
        "--audio",
        "../target/compare.pcm",
      ],
      { encoding: "utf8" },
    );
    expect(output).toContain("video=" + result.hash);
    expect(
      createHash("sha256")
        .update(fs.readFileSync("../target/compare.pcm"))
        .digest("hex"),
    ).toBe(result.audio);
    expect(result.peak).toBeGreaterThan(0);
    expect(result.after).toBe(result.again);
    if (id === "super") expect(result.players).toBe(2);
  }
});
test("interrupted SGB packets survive WASM restore and rewind", async ({
  page: p,
}) => {
  await ready(p);
  const rom = fixture("super");
  // Loop over a start pulse and 128 zero bits, omitting the stop bit.
  let pc = 0x150;
  for (const value of [0, ...Array(128).fill(0x20)]) {
    rom.set([0x3e, value, 0xe0, 0, 0x3e, 0x30, 0xe0, 0], pc);
    pc += 8;
  }
  rom.set([0xc3, 0x50, 1], pc);
  const result = await p.evaluate(async (data) => {
    const { machine, History, Sound } = await import("./machine.js");
    const { identify } = await import("./storage.js");
    const core = await machine();
    core.stage(
      Uint8Array.from(atob(data), (c) => c.charCodeAt(0)),
      3,
    );
    core.commit();
    const history = new History();
    const sound = new Sound();
    const initial = await identify(core.snapshot());
    for (let i = 0; i < 8; i++) history.record(core, 0);
    const eighth = core.snapshot();
    history.record(core, 0);
    const ninth = await identify(core.snapshot());
    // A rejected restore must leave the group and byte budget intact.
    const group = history.groups.at(-1);
    const bytes = history.bytes;
    group.state[0] ^= 1;
    let retained = false;
    try {
      history.pop(core, sound);
    } catch {
      retained = history.groups.at(-1) === group && history.bytes === bytes;
    }
    group.state[0] ^= 1;
    const one = history.pop(core, sound);
    const rewound = await identify(core.snapshot());
    core.frame(0);
    const replay = await identify(core.snapshot());
    const eight = history.pop(core, sound);
    return {
      retained,
      frames: [one, eight],
      bytes: history.bytes,
      restored: rewound === (await identify(eighth)),
      deterministic: replay === ninth,
      atStart: (await identify(core.snapshot())) === initial,
    };
  }, rom.toString("base64"));
  expect(result).toEqual({
    retained: true,
    frames: [1, 8],
    bytes: 0,
    restored: true,
    deterministic: true,
    atStart: true,
  });
});
test("library, cancel, invalid media and firmware, profiles, retained saves", async ({
  page: p,
}) => {
  await ready(p);
  await open(p);
  await p.keyboard.down("ArrowRight");
  await p.waitForTimeout(250);
  await p.keyboard.up("ArrowRight");
  await p.click("#play");
  const original = await data(p);
  expect(original[0]).toBeGreaterThan(68);
  await p.click("#open");
  const chooser = p.waitForEvent("filechooser");
  await p.getByText("Open local game…").click();
  await (await chooser).setFiles([]);
  await file(p, "Open local game…", Buffer.from([1, 2]));
  await expect(p.locator("#error")).toContainText("header");
  const oversized = Buffer.alloc(2 * 1024 * 1024);
  oversized.set([3, 6, 3], 0x147); // MBC1, 2 MiB ROM, 32 KiB RAM
  oversized[0x14d] = oversized
    .subarray(0x134, 0x14d)
    .reduce((a, b) => a - b - 1, 0);
  const paused = await picture(p);
  await file(p, "Open local game…", oversized, "oversized.gb");
  await expect(p.locator("#error")).toContainText("ROM/RAM");
  await p.click("#close");
  await expect(p.locator("#name")).toHaveText("star.gb");
  await expect(p.locator("#play")).toHaveText("Play");
  expect(await picture(p)).toBe(paused);
  await p.click("#settings");
  await file(p, "Choose boot ROM…", Buffer.alloc(12), "bad.bin");
  await expect(p.locator("#error")).toContainText("Boot ROM");
  await p.click("#close");
  await expect(p.locator("#play")).toHaveText("Play");
  expect(await data(p)).toEqual(original);
  await p.click("#profiles");
  await p.getByText("Duplicate current").click();
  await expect(p.locator("#profile")).toHaveText("Save 2");
  expect(await data(p)).toEqual(original);
  await p.click("#profiles");
  await p.getByText("New save", { exact: true }).click();
  await expect(p.locator("#profile")).toHaveText("Save 3");
  await p.waitForTimeout(150);
  expect((await data(p))[0]).toBe(68);
  await p.click("#profiles");
  await file(p, "Import as new save…", original, "backup.sav");
  await expect(p.locator("#profile")).toHaveText("Save 4");
  expect(await data(p)).toEqual(original);
  await p.click("#profiles");
  p.on("dialog", (d) => d.accept());
  await p.getByText("Remove", { exact: true }).last().click();
  await expect(p.locator("#items")).not.toContainText("Save 3");
  await p.locator("#items").getByText("Save 1", { exact: true }).click();
  await expect(p.locator("#profile")).toHaveText("Save 1");
  await open(p, "color");
  await p.click("#open");
  await expect(p.locator("#items .line")).toHaveCount(2);
  await p.locator("#items .line").first().locator("button").first().click();
  await expect(p.locator("dialog")).toBeHidden();
  expect(await data(p)).toEqual(original);
  await p.click("#open");
  await p.getByText("Remove", { exact: true }).first().click();
  await expect(p.locator("#items .line")).toHaveCount(1);
  await p.reload();
  await expect(p.locator("#open")).toBeEnabled();
  await expect(p.locator("#play")).toBeDisabled();
  await open(p);
  expect(await data(p)).toEqual(original);
});
test("a queued Save cannot overwrite the next profile's selected state", async ({
  page: p,
}) => {
  await ready(p);
  await open(p);
  await p.click("#profiles");
  await p.getByText("New save", { exact: true }).click();
  await expect(p.locator("#profile")).toHaveText("Save 2");
  await p.keyboard.down("ArrowRight");
  await p.waitForTimeout(200);
  await p.keyboard.up("ArrowRight");
  await p.click("#save");
  await expect(p.locator("#load")).toBeEnabled();
  await p.click("#states");
  const original = await getFile(p, "Export");
  await p.click("#close");
  await p.click("#profiles");
  await p.locator("#items").getByText("Save 1").click();
  await expect(p.locator("#profile")).toHaveText("Save 1");

  await p.evaluate(async () => {
    const { Store } = await import("./storage.js");
    const write = Store.prototype.write;
    Store.prototype.write = async function (meta, changes) {
      if (meta.last.profile !== this.meta.last.profile) {
        Store.prototype.write = write;
        await new Promise((resolve) => (window.finishSwitch = resolve));
      }
      return write.call(this, meta, changes);
    };
  });
  await p.click("#profiles");
  await p.locator("#items").getByText("Save 2").click();
  await p.waitForFunction(() => !!window.finishSwitch);
  await p.click("#close");
  await p.keyboard.down("ArrowRight");
  await expect(p.locator('[data-key="1"]')).not.toHaveClass(/pressed/);
  await p.keyboard.up("ArrowRight");
  await expect(p.locator("#profile")).toHaveText("Save 1");
  await expect(p.locator("#target")).toHaveText("New state");
  await p.click("#save");
  await p.evaluate(() => window.finishSwitch());
  await expect(p.locator("#profile")).toHaveText("Save 2");
  await expect(p.locator("#status")).toContainText("Check selection and retry");
  await p.click("#states");
  await expect(p.locator("#items img")).toHaveCount(1);
  expect((await getFile(p, "Export")).equals(original)).toBe(true);
});

test("a queued selection cannot restore a deleted state target", async ({
  page: p,
}) => {
  await ready(p);
  await open(p);
  await p.click("#save");
  await expect(p.locator("#load")).toBeEnabled();
  await p.click("#states");
  await p.getByText("New state", { exact: true }).click();
  await expect(p.locator("#load")).toBeDisabled();
  await p.click("#states");
  await p.evaluate(async () => {
    const { Store } = await import("./storage.js");
    const write = Store.prototype.write;
    Store.prototype.write = async function (meta, changes) {
      if (
        changes.some(
          ([key, value]) => key.startsWith("state/") && value === null,
        )
      ) {
        Store.prototype.write = write;
        await new Promise((resolve) => (window.finishRemoval = resolve));
      }
      return write.call(this, meta, changes);
    };
  });
  p.once("dialog", (d) => d.accept());
  await p.getByText("Remove", { exact: true }).click();
  await p.waitForFunction(() => !!window.finishRemoval);
  await p.locator("#items img").click();
  await p.evaluate(() => window.finishRemoval());
  await expect(p.locator("#items img")).toHaveCount(0);
  await expect(p.locator("#error")).toContainText("Check selection and retry");
  await p.click("#close");
  await expect(p.locator("#target")).toHaveText("New state");
  await expect(p.locator("#load")).toBeDisabled();
  await p.reload();
  await expect(p.locator("#play")).toBeEnabled();
  await expect(p.locator("#target")).toHaveText("New state");
  await expect(p.locator("#load")).toBeDisabled();
  const saved = await p.evaluate(async () => {
    const { Store } = await import("./storage.js");
    const db = new Store();
    await db.open();
    const g = db.meta.games[db.meta.last.hash];
    return g.profiles.find((profile) => profile.id === g.selected);
  });
  expect(saved).toMatchObject({ target: null, states: [] });
});

test("manual states, overwrite, export, import, validation and separate resume", async ({
  page: p,
}) => {
  await ready(p);
  await open(p, "dual");
  const rtc = await data(p);
  expect(rtc.subarray(0, 5).toString()).toBe("GBRTC");
  await p.click("#save");
  await expect(p.locator("#load")).toBeEnabled();
  await p.click("#save");
  await p.click("#states");
  await expect(p.locator("#items img")).toHaveCount(1);
  const bytes = await getFile(p, "Export");
  await p.getByText("New state", { exact: true }).click();
  await p.click("#save");
  await p.click("#states");
  await expect(p.locator("#items img")).toHaveCount(2);
  await file(p, "Import state…", bytes, "ok.gbstate");
  await expect(p.locator("dialog")).toBeHidden();
  await p.click("#states");
  await expect(p.locator("#items img")).toHaveCount(3);
  p.once("dialog", (d) => d.accept());
  await p.getByText("Remove", { exact: true }).last().click();
  await expect(p.locator("#items img")).toHaveCount(2);
  const invalid = Buffer.from(bytes);
  invalid[7]++;
  for (const corrupt of [invalid, bytes.subarray(0, 200)]) {
    await file(p, "Import state…", corrupt, "bad.gbstate");
    await expect(p.locator("#error")).toContainText("Invalid state");
  }
  await p.click("#close");
  await p.keyboard.down("ArrowRight");
  await p.waitForTimeout(300);
  await p.keyboard.up("ArrowRight");
  await p.click("#play");
  const played = await data(p);
  expect(played[55]).toBeGreaterThan(68);
  await p.reload();
  await expect(p.locator("#load")).toBeEnabled();
  await expect(p.locator("#play")).toHaveText("Play");
  expect((await data(p))[55]).toBe(played[55]);
  await p.click("#load");
  await expect(p.locator("#status")).toHaveText("State loaded");
  expect((await data(p))[55]).toBe(68);
  await p.click("#settings");
  await p.selectOption("#model", "1");
  await expect(p.locator("dialog")).toBeHidden();
  for (const id of [null, "color"]) {
    if (id) await open(p, id);
    await p.click("#states");
    await file(p, "Import state…", bytes, "bad.gbstate");
    await expect(p.locator("#error")).toContainText("same game");
    await p.click("#close");
  }
});
function simulateQuotaFailure() {
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (...args) {
    if (window.fail)
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    return put.apply(this, args);
  };
}
test("quota retry, recovery copy, and stale writer", async ({
  page: p,
  context,
}) => {
  await ready(p);
  await open(p);
  await p.click("#play");
  const before = await picture(p);
  await p.evaluate(simulateQuotaFailure);
  await p.evaluate(() => (window.fail = true));
  await p.click("#open");
  await file(p, "Open local game…", fixture("super"));
  await expect(p.locator("#error")).toContainText("Quota");
  await p.click("#close");
  await expect(p.locator("#retry")).toBeVisible();
  await capture(p, "warning");
  await p.setViewportSize({ width: 500, height: 320 });
  await p.evaluate(() => {
    Element.prototype.requestFullscreen = undefined;
  });
  await p.click("#full");
  await expect(p.locator("#retry")).toBeInViewport();
  await capture(p, "warning-full");
  await p.click("#full");
  await p.setViewportSize({ width: 1280, height: 800 });
  expect(await picture(p)).toBe(before);
  await p.evaluate(() => (window.fail = false));
  await p.click("#retry");
  await expect(p.locator("#retry")).toBeHidden();
  const other = await context.newPage();
  await ready(other);
  await expect(other.locator("#play")).toBeEnabled();
  await p.click("#save");
  await expect(p.locator("#load")).toBeEnabled();
  await other.click("#save");
  await expect(other.locator("#status")).toContainText("Another tab");
  expect((await data(other))[0]).toBe(68);
});
test("denied storage reports error and recovers", async ({ page: p }) => {
  await p.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...args) {
      IDBFactory.prototype.open = open;
      throw Error("Access denied");
    };
  });
  await p.goto("./");
  await expect(p.locator("#status")).toContainText("denied");
  await p.click("#retry");
  await expect(p.locator("#open")).toBeEnabled();
});
test("offline reload, import, save and resume stay within scope", async ({
  page: p,
  context,
}) => {
  const origins = new Set();
  p.on("request", (r) => origins.add(new URL(r.url()).origin));
  await ready(p);
  await p.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(() => p.evaluate(() => navigator.serviceWorker.controller?.scriptURL))
    .toContain("/gb-rust/sw.js");
  expect(
    await p.evaluate(async () => {
      const keys = await caches.keys();
      return (await (await caches.open(keys[0])).keys()).length;
    }),
  ).toBe(12);
  await context.setOffline(true);
  await p.reload();
  await open(p);
  await p.click("#save");
  await expect(p.locator("#load")).toBeEnabled();
  await p.click("#play");
  await p.waitForTimeout(150);
  await p.reload();
  await expect(p.locator("#load")).toBeEnabled();
  await p.click("#load");
  await expect(p.locator("#status")).toHaveText("State loaded");
  expect([...origins]).toEqual([new URL(p.url()).origin]);
});
test("sliding multi-touch, controller, disconnect, blur and hidden tab", async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 390, height: 844 });
  await p.addInitScript(() => {
    navigator.getGamepads = () => window.pads || [];
  });
  await ready(p);
  await open(p);
  const session = await p.context().newCDPSession(p);
  const points = [];
  for (const id of [
    '[aria-label="Right"]',
    '[data-key="16"]',
    '[data-key="32"]',
  ]) {
    const r = await p.locator(id).boundingBox();
    points.push({
      x: r.x + r.width / 2,
      y: r.y + r.height / 2,
      id: points.length,
    });
  }
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: points,
  });
  points[0].y += 48;
  await session.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: points,
  });
  await expect(p.locator(".pressed")).toHaveCount(4);
  await p.waitForTimeout(140);
  await session.send("Input.dispatchTouchEvent", {
    type: "touchCancel",
    touchPoints: [],
  });
  await expect(p.locator(".pressed")).toHaveCount(0);
  const a = await data(p);
  expect(a[1]).toBeGreaterThan(80);
  await p.evaluate(
    () =>
      (window.pads = [
        { connected: true, mapping: "standard", buttons: [], axes: [1, 0] },
      ]),
  );
  await p.waitForTimeout(250);
  await p.evaluate(() => {
    window.pads = [];
    dispatchEvent(new Event("gamepaddisconnected"));
  });
  const b = await data(p);
  expect(b[0]).toBeGreaterThan(a[0]);
  await p.keyboard.down("ArrowDown");
  await p.evaluate(() => dispatchEvent(new Event("blur")));
  await expect(p.locator(".pressed")).toHaveCount(0);
  await p.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      value: true,
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const hidden = await picture(p);
  await p.keyboard.down("ArrowLeft");
  await p.waitForTimeout(200);
  expect(await picture(p)).toBe(hidden);
  await p.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await p.waitForTimeout(180);
  expect((await data(p)).subarray(0, 2)).toEqual(b.subarray(0, 2));
});
test("mute and volume preserve speed and rewind until key release", async ({
  page: p,
}) => {
  await ready(p);
  await p.evaluate(async () => {
    const { History, Sound } = await import("./machine.js");
    const record = History.prototype.record;
    const pop = History.prototype.pop;
    const play = Sound.prototype.play;
    window.forward = window.backward = 0;
    History.prototype.record = function (...args) {
      window.forward++;
      return record.apply(this, args);
    };
    History.prototype.pop = function (...args) {
      const frames = pop.apply(this, args);
      window.backward += frames;
      return frames;
    };
    Sound.prototype.play = function (pcm, speed, reverse) {
      window.playback = [reverse ? -1 : speed, this.level];
      play.call(this, pcm, speed, reverse);
    };
  });
  await open(p);
  const playback = () => p.evaluate(() => window.playback);
  await p.keyboard.down("f");
  await expect.poll(playback).toEqual([2, 1]);
  await p.click("#mute");
  await expect.poll(playback).toEqual([2, 0]);
  await p.locator("#volume").fill("50");
  await expect.poll(playback).toEqual([2, 0.5]);
  await expect
    .poll(() => p.evaluate(() => window.forward))
    .toBeGreaterThan(120);
  await p.keyboard.up("f");
  await expect.poll(playback).toEqual([1, 0.5]);

  await p.locator("canvas").focus();
  await p.keyboard.down("r");
  await expect.poll(playback).toEqual([-1, 0.5]);
  const frames = await p.evaluate(() => window.forward);
  await p.click("#mute");
  await expect.poll(playback).toEqual([-1, 0]);
  const rewound = await p.evaluate(() => window.backward);
  await p.locator("#volume").fill("75");
  await expect.poll(playback).toEqual([-1, 0.75]);
  expect(await p.evaluate(() => window.backward)).toBeGreaterThan(rewound);
  expect(await p.evaluate(() => window.forward)).toBe(frames);
  await p.keyboard.up("r");
  await expect.poll(playback).toEqual([1, 0.75]);
});

test("speed holds, gesture audio, gain, reverse PCM and history bound", async ({
  page: p,
}) => {
  await ready(p);
  await p.evaluate(async () => {
    const { History, Sound } = await import("./machine.js");
    window.samples = [];
    const play = Sound.prototype.play;
    Sound.prototype.play = function (pcm, speed, reverse) {
      play.call(this, pcm, speed, reverse);
      const source = Array.from(this.sources).at(-1);
      if (!source) return;
      const first = source.buffer.getChannelData(0)[0];
      samples.push({
        speed: source.playbackRate.value,
        reverse: !!reverse,
        gain: this.gain.gain.value,
        first,
        expected: pcm[reverse ? pcm.length - 2 : 0] / 32768,
        unlocked: this.ctx.state,
      });
    };
    const record = History.prototype.record;
    History.prototype.record = function (...args) {
      const result = record.apply(this, args);
      window.historyUsage = this.bytes;
      return result;
    };
  });
  await open(p, "color");
  await expect
    .poll(() => p.evaluate(() => samples.some((s) => s.unlocked === "running")))
    .toBeTruthy();
  for (const speed of [0.25, 0.5, 0.75, 1.5, 2, 3, 4, 8]) {
    await p.click("#settings");
    await p.selectOption("#speed", String(speed));
    await p.click("#close");
    await p.keyboard.down("f");
    await expect
      .poll(() => p.evaluate(() => samples.at(-1)?.speed))
      .toBe(speed);
    await p.keyboard.up("f");
    await expect.poll(() => p.evaluate(() => samples.at(-1)?.speed)).toBe(1);
  }
  await p.locator("#volume").fill("40");
  await expect
    .poll(() => p.evaluate(() => samples.at(-1).gain))
    .toBeCloseTo(0.4);
  await p.click("#mute");
  await expect.poll(() => p.evaluate(() => samples.at(-1).gain)).toBe(0);
  await p.keyboard.down("r");
  await expect
    .poll(() => p.evaluate(() => samples.at(-1).reverse))
    .toBeTruthy();
  expect(
    await p.evaluate(() =>
      samples
        .filter((s) => s.reverse)
        .every((s) => s.first === s.expected && s.gain === 0),
    ),
  ).toBeTruthy();
  await p.keyboard.up("r");
  expect(await p.evaluate(() => historyUsage)).toBeLessThanOrEqual(
    64 * 1024 * 1024,
  );
  const info = await p.evaluate(async () => {
    const { History } = await import("./machine.js");
    const history = new History();
    const fake = {
      snapshot: () => new Uint8Array(1024 * 1024),
      frame: () => new Int16Array(1600),
    };
    for (let i = 0; i < 8 * 80; i++) history.record(fake, 0);
    return [history.bytes, history.groups.length];
  });
  expect(info[0]).toBeLessThanOrEqual(64 * 1024 * 1024);
  expect(info[1]).toBeLessThan(64);
});

test("stale automatic snapshot falls back to RTC profile with selected target", async ({
  page: p,
}) => {
  await ready(p);
  await open(p, "dual");
  await p.keyboard.down("ArrowRight");
  await p.waitForTimeout(250);
  await p.keyboard.up("ArrowRight");
  await p.click("#play");
  await p.click("#save");
  await expect(p.locator("#load")).toBeEnabled();
  const before = await data(p);
  await p.goto("./style.css");
  await p.evaluate(async () => {
    const { Store } = await import("./storage.js");
    const db = new Store();
    await db.open();
    const auto = await db.get("auto");
    await db.write(db.meta, [["auto", { ...auto, token: "obsolete" }]]);
    db.db.close();
  });
  await p.waitForTimeout(1100);
  await p.goto("./");
  await expect(p.locator("#status")).toContainText("Opened native save");
  await expect(p.locator("#play")).toHaveText("Play");
  await expect(p.locator("#load")).toBeEnabled();
  const after = await data(p);
  expect(after[55]).toBe(before[55]);
  expect(after[46]).toBeGreaterThan(before[46]);
});
test("firmware identity and compact fullscreen save controls", async ({
  page: p,
}) => {
  await ready(p);
  await open(p);
  await p.click("#save");
  await expect(p.locator("#load")).toBeEnabled();
  await p.click("#settings");
  const boot = fs.readFileSync("../target/fixtures/boot-256.bin");
  await file(p, "Choose boot ROM…", boot, "boot.bin");
  await expect(p.locator("dialog")).toBeHidden();
  await p.click("#settings");
  await expect(p.locator("#bootInfo")).toContainText(
    createHash("sha256").update(boot).digest("hex"),
  );
  await p.click("#close");
  await p.click("#load");
  await expect(p.locator("#status")).toContainText("boot ROM");
  await p.setViewportSize({ width: 320, height: 568 });
  await p.evaluate(() => {
    Element.prototype.requestFullscreen = undefined;
  });
  await p.click("#full");
  await geometry(p, 320, 568, true);
  await p.click("#states");
  await capture(p, "mobile-states");
  expect(
    await p.locator("dialog").evaluate((d) => d.scrollWidth <= d.clientWidth),
  ).toBeTruthy();
  await p.click("#close");
  await p.click("#settings");
  await p.click("#clearBoot");
  await expect(p.locator("dialog")).toBeHidden();
  await p.click("#load");
  await expect(p.locator("#status")).toHaveText("State loaded");
});

test("four standard pads, keyboard mapping and shortcuts in dialogs", async ({
  page: p,
}) => {
  await ready(p);
  await open(p, "super");
  await p.evaluate(async () => {
    const { History } = await import("./machine.js");
    const record = History.prototype.record;
    window.held = [];
    History.prototype.record = function (core, pads) {
      window.mask = pads >>> 0;
      return record.call(this, core, pads);
    };
    navigator.getGamepads = () =>
      held.map((buttons) => ({
        mapping: "standard",
        connected: true,
        buttons: Array.from({ length: 16 }, (_, i) => ({
          pressed: buttons.includes(i),
        })),
        axes: [0, 0],
      }));
    window.held = [
      [15, 1],
      [14, 0],
      [12, 8],
      [13, 9],
    ];
  });
  await expect.poll(() => p.evaluate(() => window.mask)).toBe(0x88442211);
  await p.evaluate(() => {
    held = [];
    dispatchEvent(new Event("gamepaddisconnected"));
  });
  await expect.poll(() => p.evaluate(() => window.mask)).toBe(0);
  await p.locator("canvas").focus();
  for (const [key, bit] of [
    ["ShiftLeft", 64],
    ["ShiftRight", 64],
    ["Enter", 128],
    ["x", 16],
    ["z", 32],
    ["ArrowUp", 4],
  ]) {
    await p.keyboard.down(key);
    await expect.poll(() => p.evaluate(() => window.mask)).toBe(bit);
    await p.keyboard.up(key);
  }
  await p.click("#settings");
  await p.keyboard.down("x");
  await p.click("#close");
  await expect.poll(() => p.evaluate(() => window.mask)).toBe(0);
  await p.keyboard.up("x");
  await p.click("#settings");
  await p.uncheck("#border");
  await p.click("#close");
  await expect(p.locator("canvas")).toHaveAttribute("width", "160");
  await p.reload();
  await expect(p.locator("#play")).toBeEnabled();
  await expect(p.locator("canvas")).toHaveAttribute("width", "160");
});

test("failed Pause and Play keep the previous playback setting until a successful change", async ({
  page: p,
}) => {
  await p.addInitScript(simulateQuotaFailure);
  await ready(p);
  await open(p);
  for (const [before, after] of [
    ["Pause", "Play"],
    ["Play", "Pause"],
  ]) {
    await p.evaluate(() => (window.fail = true));
    await p.click("#play");
    await expect(p.locator("#status")).toContainText("Quota");
    await expect(p.locator("#play")).toHaveText(before);
    await p.evaluate(() => (window.fail = false));
    await p.click("#retry");
    await expect(p.locator("#retry")).toBeHidden();
    await expect(p.locator("#play")).toHaveText(before);
    await p.click("#play");
    await expect(p.locator("#play")).toHaveText(after);
    await p.reload();
    await expect(p.locator("#play")).toBeEnabled();
    await expect(p.locator("#play")).toHaveText(after);
  }
});

test("keyboard and touch presses and releases reach gameplay during delayed autosaves", async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 390, height: 844 });
  await p.addInitScript(() => {
    const interval = window.setInterval;
    window.setInterval = (fn, ms, ...args) => {
      if (ms === 5000) window.autosave = fn;
      else return interval(fn, ms, ...args);
    };
  });
  await ready(p);
  await open(p);
  await p.evaluate(async () => {
    const { Store } = await import("./storage.js");
    const { History } = await import("./machine.js");
    const record = History.prototype.record;
    History.prototype.record = function (core, pads) {
      window.mask = pads;
      return record.call(this, core, pads);
    };
    const write = Store.prototype.write;
    Store.prototype.write = async function (...args) {
      await new Promise((resolve) => (window.finishWrite = resolve));
      await write.apply(this, args);
      window.finishWrite = null;
    };
  });
  const startWrite = async () => {
    await p.evaluate(() => window.autosave());
    await p.waitForFunction(() => !!window.finishWrite);
  };
  const finishWrite = async () => {
    await p.evaluate(() => window.finishWrite());
    await p.waitForFunction(() => !window.finishWrite);
  };
  const session = await p.context().newCDPSession(p);
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  const r = await p.locator('[aria-label="Down"]').boundingBox();
  await startWrite();
  await p.keyboard.down("ArrowRight");
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: r.x + r.width / 2, y: r.y + r.height / 2 }],
  });
  await expect.poll(() => p.evaluate(() => window.mask)).toBe(9);
  await finishWrite();
  await startWrite();
  await expect.poll(() => p.evaluate(() => window.mask)).toBe(9);
  await p.keyboard.up("ArrowRight");
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await expect.poll(() => p.evaluate(() => window.mask)).toBe(0);
  await finishWrite();
  const saved = await data(p);
  expect(saved[0]).toBeGreaterThan(68);
  expect(saved[1]).toBeGreaterThan(80);
});

for (const halted of [false, true]) {
  test(`hidden RTC counts time once on return and pagehide/reopen (halted=${halted})`, async ({
    page: p,
  }) => {
    const start = Date.UTC(2026, 0, 1);
    await p.clock.setFixedTime(start);
    await ready(p);
    await open(p, "dual");
    if (halted) {
      const bytes = await data(p);
      bytes[50] |= 0x40;
      createHash("sha256")
        .update(bytes.subarray(0, -32))
        .digest()
        .copy(bytes, bytes.length - 32);
      await p.click("#profiles");
      await file(p, "Import as new save…", bytes, "halted.gbrtc");
      await expect(p.locator("#profile")).toHaveText("Save 2");
    }
    await p.click("#play");
    await expect(p.locator("#play")).toHaveText("Play");
    const initial = (await data(p))[46];
    const visibility = (hidden) =>
      p.evaluate((value) => {
        Object.defineProperty(document, "hidden", {
          value,
          configurable: true,
        });
        document.dispatchEvent(new Event("visibilitychange"));
      }, hidden);
    await visibility(true);
    await p.clock.setFixedTime(start + 7000);
    await visibility(false);
    const seconds = initial + (halted ? 0 : 7);
    expect((await data(p))[46]).toBe(seconds);

    await visibility(true);
    await p.clock.setFixedTime(start + 32000);
    const saved = await p.evaluate(async () => {
      const { Store } = await import("./storage.js");
      const db = new Store();
      await db.open();
      const { hash, profile } = db.meta.last;
      const token = db.meta.last.token;
      dispatchEvent(new PageTransitionEvent("pagehide"));
      // IndexedDB queues this read behind the pagehide transaction.
      const auto = await db.get("auto");
      const bytes = await db.required("native/" + hash + "/" + profile);
      db.db.close();
      return {
        updated: auto.token !== token,
        autoTime: auto.time,
        nativeTime: Number(new DataView(bytes.buffer).getBigUint64(38, true)),
        seconds: bytes[46],
      };
    });
    const departure = start / 1000 + 7;
    expect(saved).toEqual({
      updated: true,
      autoTime: departure,
      nativeTime: departure,
      seconds,
    });
    await p.reload();
    await expect(p.locator("#status")).toContainText("Resumed");
    await expect(p.locator("#play")).toHaveText("Play");
    const expected = seconds + (halted ? 0 : 25);
    expect((await data(p))[46]).toBe(expected);
  });
}
