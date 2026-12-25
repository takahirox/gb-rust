import { test, expect } from "@playwright/test";
import { joystickMask } from "../src/controls.js";
import fs from "node:fs";
import { gunzipSync } from "node:zlib";

test.use({
  hasTouch: true,
  isMobile: true,
  viewport: { width: 844, height: 390 },
});
const modes = ["dpad", "fixed", "floating"];
const frame = (p) =>
  p.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
const box = (p, selector) => p.locator(selector).boundingBox();
async function point(p, selector, id) {
  const r = await box(p, selector);
  return { id, x: r.x + r.width / 2, y: r.y + r.height / 2 };
}
async function play(p) {
  p.on("pageerror", (e) => {
    throw e;
  });
  await p.goto("./");
  await p.tap("#launch");
  await p.locator("#items input").setInputFiles("../target/fixtures/dmg.gb");
  await expect(p.locator("#picker")).toBeHidden();
  await expect(p.locator("#play")).toHaveText("Pause");
  await p.evaluate(async () => {
    const { History } = await import("./machine.js");
    const record = History.prototype.record;
    History.prototype.record = function (core, pads) {
      window.mask = pads;
      if (window.transitions && window.transitions.at(-1) !== pads)
        window.transitions.push(pads);
      return record.call(this, core, pads);
    };
  });
  const session = await p.context().newCDPSession(p);
  return (type, ...touchPoints) =>
    session.send("Input.dispatchTouchEvent", { type, touchPoints });
}
async function mode(p, value) {
  await p.tap("#more");
  await p.selectOption("#directional", value);
  await p.tap("#done");
  await expect(p.locator("#directions")).toHaveAttribute("data-input", value);
  await frame(p);
}
async function resize(p, width, height) {
  await p.setViewportSize({ width, height });
  await frame(p);
}
async function expectMask(p, bits) {
  await frame(p);
  expect(await p.evaluate(() => window.mask)).toBe(bits);
}
test("eight digital sectors, both thresholds and bidirectional angular hysteresis", () => {
  expect(joystickMask(0, 0)).toBe(0);
  expect(joystickMask(11.99, 0)).toBe(0);
  expect(joystickMask(12, 0)).toBe(1);
  expect(joystickMask(8, 0, 1)).toBe(1);
  expect(joystickMask(7.99, 0, 1)).toBe(0);
  const directions = [1, 9, 8, 10, 2, 6, 4, 5];
  for (const [i, mask] of directions.entries()) {
    const move = (offset, last) => {
      const a = ((45 * i + offset) * Math.PI) / 180;
      return joystickMask(30 * Math.cos(a), 30 * Math.sin(a), last);
    };
    expect(move(0)).toBe(mask);
    expect(move(180, mask)).toBe(directions[(i + 4) % 8]);
    for (const sign of [-1, 1]) {
      const neighbor = directions[(i + sign + 8) % 8];
      expect(move(sign * 22.49)).toBe(mask);
      expect(move(sign * 22.51)).toBe(neighbor);
      expect(move(sign * 27.49, mask)).toBe(mask);
      expect(move(sign * 27.51, mask)).toBe(neighbor);
    }
  }
});

for (const start of ["gap", "margin"])
  test(`face slides from the ${start} repeat only on re-entry and sample one mask per frame`, async ({
    page: p,
  }) => {
    const touch = await play(p);
    const a = await point(p, '[data-key="16"]', 1);
    const b = await point(p, '[data-key="32"]', 1);
    const pair = await point(p, "#pair", 1);
    const group = await box(p, "#actions");
    const neutral = {
      ...pair,
      y: group.y + (start === "gap" ? 3 : -2),
      radiusX: 14,
      radiusY: 14,
    };
    const edge = (await box(p, "#pair")).x;
    const mask = (bits) =>
      p.waitForFunction((bits) => window.mask === bits, bits);
    await p.evaluate(() => (window.transitions = []));
    await touch("touchStart", neutral);
    await p.waitForFunction(() => window.transitions[0] === 0);
    for (let i = 0; i < 3; i++) {
      await touch("touchMove", a);
      await mask(16);
      await touch("touchMove", neutral);
      await mask(0);
    }
    await touch("touchMove", b);
    await mask(32);
    await touch("touchMove", pair);
    await mask(48);
    // Small motion across the left edge stays in the pair. The contact
    // remains held for multiple frames without generating any extra taps.
    await touch("touchMove", { ...b, x: edge - 0.5 });
    await frame(p);
    await touch("touchMove", pair);
    await frame(p);
    await touch("touchMove", a);
    await mask(16);
    await touch("touchMove", pair);
    await mask(48);
    await touch("touchMove", neutral);
    await mask(0);
    await touch("touchMove", b);
    await mask(32);
    await touch("touchEnd");
    await mask(0);
    expect(await p.evaluate(() => window.transitions)).toEqual([
      0, 16, 0, 16, 0, 16, 0, 32, 48, 16, 48, 0, 32, 0,
    ]);
  });

test("slide and combinations independently control down, movement and outside release", async ({
  page: p,
}) => {
  const touch = await play(p);
  await p.evaluate(async () => {
    const { History } = await import("./machine.js");
    const clear = History.prototype.clear;
    History.prototype.clear = function () {
      window.historyCleared = true;
      clear.call(this);
    };
  });
  const a = await point(p, '[data-key="16"]', 1);
  const b = await point(p, '[data-key="32"]', 1);
  const pair = await point(p, "#pair", 1);
  const outside = await point(p, "#start", 1);
  const margin = { ...a, x: (await box(p, "#actions")).x - 12 };
  const mask = (value) => expectMask(p, value);
  for (const slide of [true, false]) {
    for (const combinations of [true, false]) {
      await p.tap("#more");
      await p.setChecked("#slide", slide);
      await p.setChecked("#combinations", combinations);
      await p.tap("#done");
      await expect(p.locator("#pair")).toBeVisible({ visible: combinations });
      expect(await point(p, '[data-key="16"]', 1)).toEqual(a);
      for (const [origin, bits] of [
        [a, 16],
        [pair, combinations ? 48 : 0],
        [margin, 0],
      ]) {
        await touch("touchStart", origin);
        await mask(bits);
        await touch("touchMove", b);
        await mask(slide ? 32 : bits);
        await touch("touchMove", pair);
        await mask(slide ? (combinations ? 48 : 0) : bits);
        await touch("touchMove", outside);
        await mask(slide ? 0 : bits);
        await touch("touchEnd");
        await mask(0);
      }
    }
  }
  expect(await p.evaluate(() => window.historyCleared)).toBeFalsy();
});

test("compact face targets combine with keyboard and gamepad holds", async ({
  page: p,
}) => {
  const touch = await play(p);
  await p.evaluate(() => {
    navigator.getGamepads = () => [
      { connected: true, mapping: "standard", buttons: [], axes: [0, -1] },
    ];
  });
  const mask = () => p.evaluate(() => window.mask);
  for (const [width, height] of [
    [320, 568],
    [568, 320],
    [620, 200],
  ]) {
    await resize(p, width, height);
    await p.keyboard.down("KeyX");
    await expect.poll(mask).toBe(20);
    await touch("touchStart", await point(p, "#pair", 1));
    await expect.poll(mask).toBe(52);
    await touch("touchMove", await point(p, '[data-key="16"]', 1));
    await expect.poll(mask).toBe(20);
    await p.keyboard.up("KeyX");
    await frame(p);
    expect(await mask()).toBe(20);
    await touch("touchMove", await point(p, '[data-key="32"]', 1));
    await expect.poll(mask).toBe(36);
    await touch("touchEnd");
    await expect.poll(mask).toBe(4);
  }
});

test("a pair shares A with another finger alongside direction, speed and rewind", async ({
  page: p,
}) => {
  const touch = await play(p);
  const pair = await point(p, "#pair", 1);
  const a = await point(p, '[data-key="16"]', 2);
  const pad = await point(p, "#directions", 3);
  const right = { ...pad, x: pad.x + 40 };
  const fast = await point(p, "#fast", 4);
  const back = await point(p, "#back", 5);
  const mask = () => p.evaluate(() => window.mask);
  await touch("touchStart", pair, a, right, fast);
  await expect.poll(mask).toBe(49);
  await expect(p.locator("#fast")).toHaveAttribute("aria-pressed", "true");
  await touch("touchStart", pair, a, right, fast, back);
  await expect(p.locator("#back")).toHaveAttribute("aria-pressed", "true");
  await touch("touchEnd", pair);
  await expect(p.locator('[data-key="32"]')).not.toHaveClass(/pressed/);
  await touch("touchEnd", back);
  await expect.poll(mask).toBe(17);
  await touch("touchEnd", a);
  await expect.poll(mask).toBe(1);
  await expect(p.locator("#fast")).toHaveAttribute("aria-pressed", "true");
  await touch("touchCancel");
  await expect.poll(mask).toBe(0);
  await expect(p.locator(".pressed")).toHaveCount(0);
});

test("face capture cannot acquire tools or be acquired from outside", async ({
  page: p,
}) => {
  const touch = await play(p);
  const pair = await point(p, "#pair", 1);
  const start = await box(p, "#start");
  await p.evaluate(() => {
    window.clicks = [];
    document.addEventListener("click", (e) => window.clicks.push(e.target.id));
  });
  for (const selector of [
    "#start",
    "#select",
    "#directions",
    "#save",
    "#load",
    "#back",
    "#fast",
    "#more",
    "#full",
    "#volume",
    "#speed",
  ]) {
    const target = await point(p, selector, 1);
    await touch("touchStart", pair);
    await expect.poll(() => p.evaluate(() => window.mask)).toBe(48);
    await touch("touchMove", target);
    await expect(p.locator(".pressed")).toHaveCount(0);
    await touch("touchMove", pair);
    await expect.poll(() => p.evaluate(() => window.mask)).toBe(48);
    await touch("touchMove", target);
    await touch("touchEnd");
    await expect(p.locator(".pressed")).toHaveCount(0);
  }
  const neutral = { ...pair, y: start.y - 3, radiusX: 14, radiusY: 14 };
  await touch("touchStart", neutral);
  await expectMask(p, 0);
  await touch("touchEnd");
  await expectMask(p, 0);
  const pad = await point(p, "#directions", 1);
  for (const selector of [
    "canvas",
    "#start",
    "#select",
    "#save",
    "#back",
    "#fast",
    "#more",
    "#full",
    null,
  ]) {
    const outside = selector
      ? await point(p, selector, 1)
      : { ...neutral, x: start.x - 5, y: start.y + 12 };
    await touch("touchStart", outside);
    await touch("touchMove", pair);
    await frame(p);
    await expect(p.locator("#actions .pressed")).toHaveCount(0);
    await touch("touchMove", { ...pad, x: pad.x + 40 });
    await expect(p.locator("#directions")).not.toHaveClass(/engaged/);
    await touch("touchEnd");
  }
  expect(await p.evaluate(() => window.clicks)).toEqual([]);
  await expect(p.locator("#volume")).toHaveValue("100");
  await expect(p.locator("#load")).toBeDisabled();
});

// These 14px contacts start in a neutral margin but overlap a nearby target.
for (const [viewport, target, group, start, ...moves] of [
  [[568, 320], "canvas", "actions", [433, 205], [464, 228, 32], [532, 216, 16]],
  [[568, 320], "canvas", "directions", [138, 109], [110, 184, 1], [28, 184, 2]],
  [[844, 390], "load", "directions", [149, 142], [102.65625, 268, 8]],
]) {
  test(`wide touches retargeted to ${target} stay with #${group} until release`, async ({
    page: p,
  }) => {
    await resize(p, ...viewport);
    const touch = await play(p);
    if (target === "load") await expect(p.locator("#load")).toBeDisabled();
    const finger = (x, y) => ({ id: 1, x, y, radiusX: 14, radiusY: 14 });
    await p.evaluate(() => {
      window.gesture = [];
      for (const type of ["pointerdown", "pointercancel", "pointerup"])
        addEventListener(
          type,
          (e) => {
            window.gesture.push([type, e.target.id || e.target.localName]);
            window.touchId = e.pointerId;
          },
          true,
        );
    });
    const captured = () =>
      p
        .locator("#" + group)
        .evaluate((el) => el.hasPointerCapture(window.touchId));
    await touch("touchStart", finger(...start));
    await expectMask(p, 0);
    expect(await captured()).toBe(true);
    for (const [x, y, bits] of moves) {
      await touch("touchMove", finger(x, y));
      await expectMask(p, bits);
      expect(await captured()).toBe(true);
    }
    await touch("touchEnd");
    await expectMask(p, 0);
    expect(await captured()).toBe(false);
    expect(await p.evaluate(() => window.gesture)).toEqual([
      ["pointerdown", target],
      ["pointerup", group],
    ]);

    // A genuine start on the nearby target keeps its default behavior.
    const nearby = await box(p, target === "load" ? "#load" : "canvas");
    const outside =
      target === "load"
        ? finger(nearby.x + nearby.width / 2, nearby.y + nearby.height / 2)
        : finger(
            group === "actions" ? nearby.x + nearby.width - 2 : nearby.x + 2,
            start[1],
          );
    await p.evaluate(() => {
      addEventListener(
        "touchstart",
        (e) => (window.prevented = e.defaultPrevented),
        { once: true },
      );
    });
    await touch("touchStart", outside);
    expect(await p.evaluate(() => window.prevented)).toBe(false);
    expect(await captured()).toBe(false);
    for (const [x, y] of moves) {
      await touch("touchMove", finger(x, y));
      await expectMask(p, 0);
    }
    await touch("touchEnd");
    await expectMask(p, 0);
  });
}

test("interrupted face contacts cannot resume by moving", async ({
  page: p,
}) => {
  const touch = await play(p);
  await p.evaluate(() => {
    document
      .getElementById("actions")
      .addEventListener("pointerdown", (e) => (window.faceId = e.pointerId));
  });
  for (const event of [
    "capture",
    "blur",
    "menu",
    "pause",
    "rotation",
    "fullscreen",
  ]) {
    const pair = await point(p, "#pair", 1);
    await touch("touchStart", pair);
    await expect(p.locator("#actions .pressed")).toHaveCount(2);
    if (event === "capture")
      await p.evaluate(() =>
        document.getElementById("actions").releasePointerCapture(window.faceId),
      );
    if (event === "blur")
      await p.evaluate(() => dispatchEvent(new Event("blur")));
    if (event === "menu") {
      await p.click("#more");
      await p.uncheck("#slide");
      await p.check("#slide");
      await p.click("#done");
    }
    if (event === "pause") {
      await p.click("#play");
      await expect(p.locator("#play")).toHaveText("Play");
      await p.click("#play");
    }
    if (event === "fullscreen") await p.click("#full");
    if (event === "rotation") await resize(p, 390, 844);
    await expect(p.locator(".pressed")).toHaveCount(0);
    await touch("touchMove", await point(p, '[data-key="16"]', 1));
    await frame(p);
    await expect(p.locator(".pressed")).toHaveCount(0);
    await touch("touchEnd");
  }
});

test("wide D-pad contacts start diagonally in all four corners and slide to vertical", async ({
  page: p,
}) => {
  const touch = await play(p);
  await mode(p, "dpad");
  const pad = await box(p, "#directions");
  const pointOnPad = (x, y) => ({
    id: 1,
    x: pad.x + x,
    y: pad.y + y,
    radiusX: 14,
    radiusY: 14,
  });
  const mask = () => p.evaluate(() => window.mask);
  for (const [y, vertical] of [
    [30, 4],
    [pad.height - 30, 8],
  ]) {
    for (const [x, horizontal] of [
      [45, 2],
      [pad.width - 45, 1],
    ]) {
      await touch("touchStart", pointOnPad(x, y));
      await expect.poll(mask).toBe(horizontal | vertical);
      await touch("touchMove", pointOnPad(88, y));
      await expect.poll(mask).toBe(vertical);
      await touch("touchEnd");
      await expect.poll(mask).toBe(0);
    }
  }
  await touch("touchStart", pointOnPad(88, -2));
  await expectMask(p, 0);
  for (const [x, y, bits] of [
    [88, 30, 4],
    [30, 30, 6],
    [30, 88, 2],
    [88, 88, 0],
    [88, pad.height + 6, 0],
    [88, pad.height - 30, 8],
    [88, -2, 0],
    [88, 30, 4],
  ]) {
    await touch("touchMove", pointOnPad(x, y));
    await expectMask(p, bits);
  }
  await touch("touchEnd");
  await expectMask(p, 0);
});

for (const style of ["fixed", "floating"])
  test(`${style} joystick owns a neutral start even with face sliding off`, async ({
    page: p,
  }) => {
    const touch = await play(p);
    await mode(p, style);
    await p.tap("#more");
    await p.uncheck("#slide");
    await p.tap("#done");
    const pad = await box(p, "#directions");
    const center = await point(p, "#directions", 1);
    const origin = {
      ...center,
      y: pad.y + pad.height + 10,
      radiusX: 14,
      radiusY: 14,
    };
    const other = { ...center, id: 2, x: center.x + 54 };
    await touch("touchStart", origin);
    await expectMask(p, 0);
    await expect(p.locator("#directions.engaged")).toHaveCount(
      style === "floating" ? 1 : 0,
    );
    await touch("touchStart", origin, other);
    await touch("touchMove", origin, { ...other, x: center.x - 54 });
    await expectMask(p, 0);
    await touch("touchEnd", other);
    if (style === "fixed") {
      await touch("touchMove", { ...origin, x: origin.x + 32 });
      await expectMask(p, 0);
      await touch("touchMove", { ...center, x: center.x + 48 });
      await expectMask(p, 1);
      await touch("touchMove", origin);
      await expectMask(p, 8);
      await touch("touchMove", center);
      await expectMask(p, 0);
    } else {
      await touch("touchMove", { ...origin, y: origin.y - 10 });
      await expectMask(p, 0);
      for (const [i, bits] of [1, 9, 8, 10, 2, 6, 4, 5].entries()) {
        const angle = (i * Math.PI) / 4;
        await touch("touchMove", {
          ...origin,
          x: origin.x + 32 * Math.cos(angle),
          y: origin.y + 32 * Math.sin(angle),
        });
        await expectMask(p, bits);
        const knob = await box(p, "#stick i");
        expect(knob.y + knob.height).toBeLessThanOrEqual(pad.y + pad.height);
      }
      await touch("touchMove", origin);
      await expectMask(p, 0);
    }
    await touch("touchCancel");
    await expect(p.locator("#directions")).not.toHaveClass(/engaged/);
  });

for (const toolFirst of [true, false]) {
  test(`multitouch tools activate once with A pressed ${toolFirst ? "second" : "first"}`, async ({
    page: p,
  }) => {
    await p.addInitScript(
      () => (Element.prototype.requestFullscreen = undefined),
    );
    const touch = await play(p);
    await p.evaluate(() => {
      window.activations = [];
      for (const id of ["save", "load", "more", "full"])
        document.getElementById(id).addEventListener("click", () => {
          window.activations.push(id);
        });
    });
    const mask = () => p.evaluate(() => window.mask);
    for (const id of ["save", "load", "more", "full"]) {
      const tool = await point(p, "#" + id, toolFirst ? 1 : 2);
      const a = await point(p, '[data-key="16"]', toolFirst ? 2 : 1);
      const [first, second] = toolFirst ? [tool, a] : [a, tool];
      await touch("touchStart", first);
      await touch("touchStart", first, second);
      await expect.poll(mask).toBe(16);
      await touch("touchEnd", tool);
      if (id === "save") {
        await expect(p.locator("#load")).toBeEnabled();
        await expect(p.locator("#target")).not.toHaveText("New state");
        expect(await selectedSnapshot(p)).toMatch(/^[a-f0-9]{64}$/);
        await expect(p.locator('[data-key="16"]')).toHaveClass(/pressed/);
        await expect.poll(mask).toBe(16);
      } else if (id === "load")
        await expect(p.locator("#status")).toHaveText("State loaded");
      else if (id === "more") await expect(p.locator("#menu")).toBeVisible();
      else await expect(p.locator("body")).toHaveClass(/immersive/);
      await touch("touchEnd");
      if (id === "more") await p.tap("#done");
      await expect.poll(mask).toBe(0);
    }
    expect(await p.evaluate(() => window.activations)).toEqual([
      "save",
      "load",
      "more",
      "full",
    ]);
  });
}

for (const loss of ["early release", "lostpointercapture"])
  test(`multitouch tools ignore ${loss} while A stays held`, async ({
    page: p,
  }) => {
    const touch = await play(p);
    await p.tap("#save");
    await expect(p.locator("#load")).toBeEnabled();
    const original = await selectedSnapshot(p);
    await p.evaluate(() => {
      window.activations = [];
      for (const id of ["save", "load", "more", "full"]) {
        const button = document.getElementById(id);
        button.addEventListener("pointerdown", (e) => {
          window.toolPointer = e.pointerId;
        });
        button.addEventListener("click", () => window.activations.push(id));
      }
    });
    const a = await point(p, '[data-key="16"]', 1);
    await touch("touchStart", a);
    await expect.poll(() => p.evaluate(() => window.mask)).toBe(16);
    for (const id of ["save", "load", "more", "full"]) {
      const tool = await point(p, "#" + id, 2);
      await touch("touchStart", a, tool);
      await p.locator("#" + id).evaluate((button, loss) => {
        const pointerId = window.toolPointer;
        if (!button.hasPointerCapture(pointerId))
          throw Error("Tool did not capture the touch");
        if (loss === "early release") button.releasePointerCapture(pointerId);
        else
          button.dispatchEvent(
            new PointerEvent(loss, { pointerId, pointerType: "touch" }),
          );
      }, loss);
      await touch("touchEnd", tool);
      await frame(p);
      expect(await p.evaluate(() => window.activations)).toEqual([]);
      expect(await p.evaluate(() => window.mask)).toBe(16);
    }
    await touch("touchEnd");
    await expect.poll(() => p.evaluate(() => window.mask)).toBe(0);
    expect(await selectedSnapshot(p)).toBe(original);
  });

test("multitouch Save rejects canceled, out-of-bounds and stale releases", async ({
  page: p,
}) => {
  const touch = await play(p);
  const save = await point(p, "#save", 1);
  const a = await point(p, '[data-key="16"]', 2);
  await touch("touchStart", save, a);
  await touch("touchCancel");
  await touch("touchStart", save, a);
  await touch("touchMove", { ...save, y: save.y + 80 }, a);
  await touch("touchMove", save, a);
  await touch("touchEnd", save);
  await expect(p.locator('[data-key="16"]')).toHaveClass(/pressed/);
  await touch("touchEnd");
  await touch("touchStart", save, a);
  await p.click("#more");
  await touch("touchEnd");
  await expect(p.locator("#done")).toBeFocused();
  await p.tap("#done");
  await expect(p.locator("#load")).toBeDisabled();
  await expect(p.locator("#target")).toHaveText("New state");
});

for (const style of modes) {
  test(
    style +
      " keeps independent holds through Save, failure and outside movement",
    async ({ page: p }) => {
      const touch = await play(p);
      await expect(p.locator("#directional")).toHaveValue("fixed");
      await mode(p, style);
      const origin = await point(p, "#directions", 1),
        a = await point(p, '[data-key="16"]', 2),
        fast = await point(p, "#fast", 3),
        save = await point(p, "#save", 4);
      const right = { ...origin, x: origin.x + 42 };
      await touch("touchStart", origin, a, fast);
      await touch("touchMove", right, a, fast);
      const mask = () => p.evaluate(() => window.mask);
      await expect.poll(mask).toBe(17);
      await touch("touchStart", right, a, fast, save);
      await touch("touchEnd", save);
      await expect(p.locator("#load")).toBeEnabled();
      await expect(p.locator("#fast")).toHaveAttribute("aria-pressed", "true");
      await expect.poll(mask).toBe(17);
      const state = () =>
        p.evaluate(async () => {
          const { Store, identify } = await import("./storage.js");
          const db = new Store();
          await db.open();
          const { hash } = db.meta.last;
          const [profile] = db.meta.games[hash].profiles;
          const bytes = await db.required("state/" + profile.target);
          db.db.close();
          return [profile.target, await identify(bytes), bytes[7]];
        });
      const first = await state();
      expect(first[2]).toBe(2);
      const outside = { ...origin, x: origin.x + 180, y: origin.y - 110 };
      await touch("touchMove", outside, a, fast);
      await expect.poll(mask).toBe(style === "dpad" ? 16 : 21);
      if (style !== "dpad") {
        const knob = await box(p, "#stick i"),
          pad = await box(p, "#directions");
        expect(knob.x + knob.width).toBeLessThanOrEqual(pad.x + pad.width);
        expect(knob.y).toBeGreaterThanOrEqual(pad.y);
      }
      await p.evaluate(() => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (...args) {
          if (args[1].startsWith("state/")) {
            IDBObjectStore.prototype.put = put;
            throw Error("quota");
          }
          return put.apply(this, args);
        };
      });
      await p.click("#save");
      await expect(p.locator("#more")).toHaveText("More!");
      expect(await state()).toEqual(first);
      await expect(p.locator("#fast")).toHaveClass(/pressed/);
      await touch("touchMove", { ...origin, x: origin.x - 50 }, a, fast);
      await expect.poll(mask).toBe(18);
      await touch("touchEnd", fast);
      await expect(p.locator("#fast")).not.toHaveClass(/pressed/);
      await expect.poll(mask).toBe(18);
      await p.click("#more");
      await expect(p.locator(".pressed")).toHaveCount(0);
      await touch("touchEnd");
      await expect(p.locator("#retry")).toBeFocused();
      await p.tap("#retry");
      await expect(p.locator("#done")).toBeFocused();
      expect(await state()).toEqual(first);
      await p.tap("#done");
      await p.tap("#save");
      await expect(p.locator("#status")).toHaveText("State saved");
      const second = await state();
      expect(second[0]).toBe(first[0]);
      expect(second[1]).not.toBe(first[1]);
      await expect(p.locator("#play")).toHaveText("Pause");
    },
  );

  test(
    style + " rejects wide stray touches and stale gestures after inset shifts",
    async ({ page: p }) => {
      const touch = await play(p);
      await mode(p, style);
      const radius = { radiusX: 14, radiusY: 14 };
      for (const selector of [
        "#start",
        "#select",
        "#save",
        "#load",
        "#fast",
        "#back",
        "#more",
      ]) {
        const center = await point(p, selector, 1);
        const r = await box(p, selector);
        const edge = { ...center, ...radius, y: r.y - 2 };
        await touch("touchStart", edge);
        await expect(p.locator(selector)).not.toHaveClass(/pressed/);
        await touch("touchMove", center);
        await touch("touchEnd");
        await expect(p.locator("#menu")).toBeHidden();
        await expect(p.locator("#load")).toBeDisabled();
      }
      for (const id of ["#select", "#start"]) {
        await touch("touchStart", await point(p, id, 1));
        await expect(p.locator(id)).toHaveClass(/pressed/);
        await touch("touchEnd");
      }
      const insets = (left) =>
        p.evaluate((left) => {
          const s = document.documentElement.style;
          s.setProperty("--left", left + "px");
          s.setProperty("--right", 40 - left + "px");
        }, left);
      await insets(40);
      await frame(p);
      const r = await box(p, "#directions");
      const edge = { x: r.x + r.width / 2, y: r.y + 5, id: 1, ...radius };
      await touch("touchStart", edge);
      if (style === "floating")
        await expect(p.locator(".pressed")).toHaveCount(0);
      else await expect(p.locator('[data-key="4"]')).toHaveClass(/pressed/);
      await touch("touchMove", { ...edge, y: edge.y + 112 });
      await expect(p.locator('[data-key="8"]')).toHaveClass(/pressed/);
      await insets(0);
      await expect(p.locator(".pressed")).toHaveCount(0);
      await touch("touchMove", await point(p, "#select", 1));
      await touch("touchEnd");
      await expect(p.locator(".pressed")).toHaveCount(0);
      await expect(p.locator("#load")).toBeDisabled();
      await expect(p.locator("#directions")).not.toHaveClass(/engaged/);
      const center = await point(p, "#directions", 1);
      await touch("touchStart", center);
      await touch("touchMove", { ...center, x: center.x + 44 });
      await expect(p.locator('[data-key="1"]')).toHaveClass(/pressed/);
      await resize(p, 390, 844);
      await touch("touchMove", await point(p, "#start", 1));
      await expect(p.locator(".pressed")).toHaveCount(0);
      await touch("touchCancel");
    },
  );
}

test("both thumbs can enter from the margins in windowed and native fullscreen play", async ({
  page: p,
}) => {
  const touch = await play(p);
  for (const [width, height] of [
    [320, 568],
    [568, 320],
  ]) {
    await resize(p, width, height);
    for (const full of [false, true]) {
      if (full) await p.tap("#full");
      await expect
        .poll(() => p.evaluate(() => !!document.fullscreenElement))
        .toBe(full);
      const left = await point(p, "#directions", 1);
      const a = await point(p, '[data-key="16"]', 2);
      const leftGap = { ...left, y: (await box(p, "#select")).y - 7 };
      const rightGap = { ...a, y: (await box(p, "#start")).y - 7 };
      await touch("touchStart", leftGap, rightGap);
      await expectMask(p, 0);
      const right = { ...left, x: left.x + 40 };
      await touch("touchMove", right, a);
      await expectMask(p, 17);
      await touch("touchEnd", right);
      await expectMask(p, 16);
      await touch("touchCancel");
      await expectMask(p, 0);
      if (full) await p.tap("#full");
    }
  }
});

test("safe picture, row budgets, side assignment and actual system clearances", async ({
  page: p,
}) => {
  await p.addInitScript(
    () => (Element.prototype.requestFullscreen = undefined),
  );
  // Exercise 72 layouts plus 32 fullscreen comparisons.
  test.slow();
  await play(p);
  const measure = () =>
    p.evaluate(() => {
      const result = {};
      for (const e of document.querySelectorAll(
        "canvas,.side button,.side input,.side select,#directions,#pair",
      )) {
        if (e.parentElement.id === "directions") continue;
        const r = e.getBoundingClientRect();
        if (r.width) result[e.id || e.dataset.key || "video"] = r.toJSON();
      }
      const areas = [...document.querySelectorAll(".landing")].map((area) => ({
        rect: area.getBoundingClientRect().toJSON(),
        group: area.firstElementChild.getBoundingClientRect().toJSON(),
        side: area.parentElement.getBoundingClientRect().toJSON(),
      }));
      return { shapes: result, areas };
    });
  const sizes = [
    // Check the first game load before a resize recomputes the save rows.
    [844, 390],
    [390, 844],
    [375, 812],
    [360, 640],
    [320, 568],
    [812, 375],
    [667, 375],
    [640, 360],
    [568, 320],
    [500, 320],
    [640, 300],
    [480, 240],
    [1024, 768],
    [844, 390, 44, 0, 12, 18],
    [640, 300, 16, 8, 16, 12],
    [480, 240, 10, 0, 10, 8],
  ];
  for (const h of [
    200, 211, 212, 239, 241, 251, 252, 253, 255, 256, 259, 260, 287, 288, 299,
    300, 319, 321, 347, 348,
  ])
    sizes.push([620, h]);
  for (const hidden of [false, true]) {
    if (hidden) {
      await p.tap("#more");
      await p.tap("#togglePads");
    }
    for (const [
      i,
      [width, height, left = 0, top = 0, right = 0, bottom = 0],
    ] of sizes.entries()) {
      await p.evaluate(
        (insets) => {
          for (const [k, v] of Object.entries(insets))
            document.documentElement.style.setProperty("--" + k, v + "px");
        },
        { left, top, right, bottom },
      );
      await resize(p, width, height);
      const w = width - left - right,
        h = height - top - bottom;
      const { shapes, areas } = await measure();
      const context = JSON.stringify({ width, height, hidden, left });
      expect(await p.evaluate(() => scrollY), context).toBe(0);
      const picture = shapes.video;
      expect(picture.width, context).toBeCloseTo(
        w > h
          ? Math.min((h * 10) / 9, w - (hidden ? 172 : w < 500 ? 264 : 280))
          : w,
        1,
      );
      expect(picture.x + picture.width / 2).toBeCloseTo(left + w / 2, 1);
      for (const { rect, group, side } of areas) {
        if (hidden) {
          expect(rect.width).toBe(0);
          continue;
        }
        expect(rect.left, context).toBeGreaterThanOrEqual(side.left - 0.1);
        expect(rect.right, context).toBeLessThanOrEqual(side.right + 0.1);
        expect(rect.left).toBeLessThanOrEqual(group.left);
        expect(rect.right).toBeGreaterThanOrEqual(group.right);
        expect(rect.top).toBeLessThan(group.top);
        expect(rect.bottom).toBeGreaterThan(group.bottom);
        for (const [key, r] of Object.entries(shapes)) {
          if (["directions", "pair", "16", "32"].includes(key)) continue;
          expect(
            Math.max(
              rect.left - r.right,
              r.left - rect.right,
              rect.top - r.bottom,
              r.top - rect.bottom,
            ),
            context + key,
          ).toBeGreaterThanOrEqual(-0.1);
        }
      }
      for (const key of ["full", "more", "back", "fast"])
        expect(shapes[key], context + key).toBeDefined();
      if (h >= 240)
        for (const key of ["save", "load"])
          expect(shapes[key], context + key).toBeDefined();
      if (width === 844 && !left)
        for (const key of ["states", "profiles", "volume", "mute", "speed"])
          expect(shapes[key]).toBeDefined();
      if (!hidden) {
        expect(shapes[32].right).toBeCloseTo(shapes.pair.x, 1);
        expect(shapes.pair.right).toBeCloseTo(shapes[16].x, 1);
        expect(shapes[32].y - shapes[16].y).toBe(h < 220 ? 0 : 12);
      } else expect(shapes.pair).toBeUndefined();
      for (const [key, r] of Object.entries(shapes)) {
        expect(
          Math.min(r.width, r.height),
          context + key,
        ).toBeGreaterThanOrEqual(key === "pair" ? 24 : 44);
        expect(r.x).toBeGreaterThanOrEqual(left - 0.1);
        expect(r.right, context + key).toBeLessThanOrEqual(width - right + 0.1);
        expect(r.y, context + key).toBeGreaterThanOrEqual(top - 0.1);
        expect(r.bottom, context + key).toBeLessThanOrEqual(
          height - bottom + 0.1,
        );
        for (const [other, b] of Object.entries(shapes)) {
          if (key >= other) continue;
          const separation = Math.max(
            r.x - b.right,
            b.x - r.right,
            r.y - b.bottom,
            b.y - r.bottom,
          );
          expect(
            separation,
            context + key + " / " + other,
          ).toBeGreaterThanOrEqual(-0.1);
          if (
            [key, other].some((k) => ["start", "select"].includes(k)) &&
            ![key, other].includes("video")
          )
            expect(
              separation,
              context + key + " / " + other,
            ).toBeGreaterThanOrEqual(h >= 320 && w > h ? 20 : 12);
        }
        if (
          [
            "select",
            "directions",
            "save",
            "load",
            "profiles",
            "states",
          ].includes(key)
        )
          expect(r.right).toBeLessThanOrEqual(left + w / 2);
        if (
          [
            "start",
            "16",
            "32",
            "back",
            "fast",
            "speed",
            "mute",
            "volume",
            "full",
            "more",
          ].includes(key)
        )
          expect(r.x).toBeGreaterThanOrEqual(left + w / 2);
      }
      expect(!!shapes.directions).toBe(!hidden);
      if (i < 16) {
        await p.tap("#full");
        await frame(p);
        expect(
          await p.evaluate(() => document.body.classList.contains("immersive")),
        ).toBe(true);
        expect(await measure(), context).toEqual({ shapes, areas });
        await p.tap("#full");
      }
    }
  }
});

test("early capture loss, two Speed fingers and release over a newly opened dialog", async ({
  page: p,
}) => {
  const touch = await play(p);
  await mode(p, "dpad");
  await p.evaluate(() => {
    window.ids = [];
    document.addEventListener(
      "pointerdown",
      (e) => window.ids.push(e.pointerId),
      true,
    );
  });
  const a = await point(p, "#fast", 1),
    b = { ...a, id: 2, x: a.x + 5 },
    d = await point(p, '[data-key="1"]', 3);
  await touch("touchStart", a, b, d);
  await expect(p.locator(".pressed")).toHaveCount(2);
  await p.evaluate(() =>
    document.getElementById("fast").releasePointerCapture(window.ids[0]),
  );
  await touch("touchEnd", b);
  await expect(p.locator("#fast")).not.toHaveClass(/pressed/);
  await expect(p.locator('[data-key="1"]')).toHaveClass(/pressed/);
  await p.click("#more");
  await touch("touchEnd");
  await expect(p.locator("#done")).toBeFocused();
  await p.keyboard.press("ArrowRight");
  await expect(p.locator(".pressed")).toHaveCount(0);
  await p.keyboard.press("Escape");
  await expect(p.locator("#more")).toBeFocused();
  await touch("touchStart", a, b);
  await touch("touchEnd", a);
  await expect(p.locator("#fast")).toHaveClass(/pressed/);
  await touch("touchCancel");
  await expect(p.locator(".pressed")).toHaveCount(0);
});

test("More, Settings and offline reload share touch preferences", async ({
  page: p,
  context,
}) => {
  await play(p);
  await p.evaluate(() => navigator.serviceWorker.ready);
  await p.tap("#settings");
  await expect(p.locator("#directional option")).toHaveText([
    "D-pad",
    "Fixed joystick",
    "Floating joystick",
  ]);
  await expect(p.locator("#slide")).toBeChecked();
  await expect(p.locator("#combinations")).toBeChecked();
  await p.getByText("Slide input", { exact: true }).tap();
  await p.selectOption("#directional", "dpad");
  await p.tap("#close");
  await p.evaluate(() => scrollTo(0, 0));
  await p.tap("#full");
  await expect
    .poll(() => p.evaluate(() => !!document.fullscreenElement))
    .toBe(true);
  await p.tap("#more");
  await expect(p.locator("#directional")).toHaveValue("dpad");
  await expect(p.locator("#slide")).not.toBeChecked();
  await expect(p.locator("#combinations")).toBeChecked();
  await p.getByText("Adjacent button combinations", { exact: true }).tap();
  await p.selectOption("#directional", "floating");
  await p.tap("#togglePads");
  await expect(p.locator("#directions")).toBeHidden();
  await p.tap("#full");
  await p.tap("#save");
  await expect(p.locator("#load")).toBeEnabled();
  await context.setOffline(true);
  await p.reload();
  await expect(p.locator("#load")).toBeEnabled();
  await expect(p.locator("#directions")).toBeHidden();
  await p.evaluate(() => dispatchEvent(new Event("gamepaddisconnected")));
  await resize(p, 320, 568);
  await p.tap("#more");
  await expect(p.locator("#directional")).toHaveValue("floating");
  await expect(p.locator("#togglePads")).toHaveText("Show touch pads");
  await expect(p.locator("#slide")).not.toBeChecked();
  await expect(p.locator("#combinations")).not.toBeChecked();
  await p.tap("#slide");
  await p.tap("#togglePads");
  await expect(p.locator("#directions")).toBeVisible();
  await p.reload();
  await expect(p.locator("#directions")).toHaveAttribute(
    "data-input",
    "floating",
  );
  await resize(p, 568, 320);
  await expect(p.locator("#pair")).toBeHidden();
  await p.tap("#more");
  await p.tap("#settings");
  await expect(p.locator("#slide")).toBeChecked();
  await expect(p.locator("#combinations")).not.toBeChecked();
  await expect(p.locator("#directional")).toHaveValue("floating");
  await p.tap("#close");
  await expect(p.locator("#settings")).toBeFocused();
  await p.keyboard.press("Escape");
  await expect(p.locator("#more")).toBeFocused();
});

test("invalid and unavailable local preferences retain a working live choice", async ({
  page: p,
}) => {
  await p.addInitScript(() => {
    localStorage.setItem("gb-rust:/gb-rust/:directional", "sideways");
    localStorage.setItem("gb-rust:/gb-rust/:pads", "invalid");
    localStorage.setItem("gb-rust:/gb-rust/:slide", "invalid");
    localStorage.setItem("gb-rust:/gb-rust/:combinations", "invalid");
    Storage.prototype.setItem = () => {
      throw Error("denied");
    };
  });
  await play(p);
  await expect(p.locator("#directional")).toHaveValue("fixed");
  await expect(p.locator("#slide")).toBeChecked();
  await expect(p.locator("#combinations")).toBeChecked();
  await p.tap("#more");
  await p.tap("#combinations");
  await p.tap("#done");
  await expect(p.locator("#pair")).toBeHidden();
  await mode(p, "dpad");
  await p.reload();
  await expect(p.locator("#pair")).toBeVisible();
  await expect(p.locator("#directional")).toHaveValue("fixed");
  await p.evaluate(() => localStorage.clear());
  await p.addInitScript(() => {
    Storage.prototype.getItem = () => {
      throw Error("denied");
    };
  });
  await p.reload();
  await expect(p.locator("#directions")).toBeVisible();
  await mode(p, "floating");
});

for (const outcome of [
  "already",
  "granted",
  "denied",
  "unsupported",
  "throws",
  "pending",
]) {
  test(
    "automatic persistence is nonblocking and once per page: " + outcome,
    async ({ page: p }) => {
      await p.addInitScript((result) => {
        window.calls = [];
        navigator.storage.persisted = async () => {
          window.calls.push("check");
          return result === "already";
        };
        navigator.storage.persist =
          result === "unsupported"
            ? undefined
            : async () => {
                window.calls.push("ask");
                if (result === "throws") throw Error("denied");
                if (result === "pending") return new Promise(() => {});
                return result === "granted";
              };
      }, outcome);
      await play(p);
      await p.tap("#save");
      await expect(p.locator("#load")).toBeEnabled();
      const automatic = ["already", "unsupported"].includes(outcome)
        ? ["check"]
        : ["check", "ask"];
      expect(await p.evaluate(() => window.calls)).toEqual(automatic);
      await p.reload();
      await expect(p.locator("#load")).toBeEnabled();
      expect(await p.evaluate(() => window.calls)).toEqual([]);
      await p.tap("#save");
      await expect(p.locator("#status")).toHaveText("State saved");
      expect(await p.evaluate(() => window.calls)).toEqual(automatic);
      await p.tap("#settings");
      if (outcome !== "pending")
        await expect(p.locator("#storageInfo")).toContainText(
          ["already", "granted"].includes(outcome)
            ? "storage granted"
            : outcome === "denied"
              ? "Not granted"
              : "unavailable",
        );
      await p.evaluate(
        () =>
          (navigator.storage.persist = async () => {
            window.calls.push("manual");
            return true;
          }),
      );
      await p.tap("#persist");
      await expect(p.locator("#storageInfo")).toContainText("storage granted");
      expect(await p.evaluate(() => window.calls)).toEqual([
        ...automatic,
        "manual",
      ]);
    },
  );
}

test("failed lower-page selection keeps the live game and retries the actual file", async ({
  page: p,
}) => {
  await play(p);
  await p.tap("#play");
  await expect(p.locator("#play")).toHaveText("Play");
  const picture = () => p.locator("canvas").evaluate((c) => c.toDataURL());
  const before = await picture();
  await resize(p, 480, 240);
  await p.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (args[1].startsWith("rom/")) {
        IDBObjectStore.prototype.put = put;
        throw Error("quota during switch");
      }
      return put.apply(this, args);
    };
  });
  await p.tap("#open");
  expect(await p.evaluate(() => scrollY)).toBeGreaterThan(0);
  await p.locator("#items input").setInputFiles("../target/fixtures/super.gb");
  await expect(p.locator("#error")).toContainText("quota during switch");
  await expect(p.locator("#tryOpen")).toBeFocused();
  await expect(p.locator("#tryOpen")).toBeInViewport();
  await p.tap("#close");
  expect(await picture()).toEqual(before);
  await expect(p.locator("#name")).toHaveText("dmg.gb");
  await p.evaluate(() => scrollTo(0, 0));
  await p.tap("#more");
  await expect(p.locator("#retry")).toBeFocused();
  await expect(p.locator("#status")).toContainText("super.gb");
  await p.tap("#done");
  await p.tap("#save");
  await expect(p.locator("#load")).toBeEnabled();
  await expect(p.locator("#status")).toContainText("quota during switch");
  await p.tap("#more");
  await p.tap("#retry");
  await expect(p.locator("#menu")).toBeHidden();
  await expect(p.locator("#name")).toHaveText("super.gb");
  await expect(p.locator("canvas")).toHaveAttribute("width", "256");
  expect(await p.evaluate(() => scrollY)).toBe(0);
  await p.locator("#help").scrollIntoViewIfNeeded();
  await p.reload();
  await expect(p.locator("#status")).toHaveText("Resumed super.gb");
  expect(await p.evaluate(() => scrollY)).toBe(0);
});

async function checkpoint(p) {
  return p.evaluate(async () => {
    const { Store, identify } = await import("./storage.js");
    const db = new Store();
    await db.open();
    const { hash, token, bytes } = await db.get("auto");
    db.db.close();
    return { hash, token, snapshot: await identify(bytes) };
  });
}

async function abortNextWrite(p, prefix, occurrence = 1) {
  await p.evaluate(
    ([prefix, occurrence]) => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (data, key) {
        const request = put.call(this, data, key);
        if (key.startsWith(prefix) && --occurrence === 0) {
          IDBObjectStore.prototype.put = put;
          request.onsuccess = () => this.transaction.abort();
        }
        return request;
      };
    },
    [prefix, occurrence],
  );
}

test("successful Pause and Play resume periodic checkpoints without Retry", async ({
  page: p,
}) => {
  await play(p);
  await abortNextWrite(p, "auto");
  await p.tap("#play");
  await expect(p.locator("#status")).toContainText("Storage write aborted");
  await expect(p.locator("#play")).toHaveText("Pause");
  await expect(p.locator("#more")).toHaveText("More!");
  await p.tap("#play");
  await expect(p.locator("#play")).toHaveText("Play");
  await expect(p.locator("#more")).toHaveText("More");
  await expect(p.locator("#status")).not.toContainText("Storage write aborted");
  await p.tap("#play");
  await expect(p.locator("#play")).toHaveText("Pause");
  const resumed = await checkpoint(p);
  await expect
    .poll(async () => (await checkpoint(p)).token, { timeout: 8000 })
    .not.toBe(resumed.token);
});

async function failSelection(p) {
  await play(p);
  await p.tap("#open");
  await p.locator("#items input").setInputFiles({
    name: "truncated.gb",
    mimeType: "application/octet-stream",
    buffer: Buffer.alloc(8),
  });
  await expect(p.locator("#error")).toContainText("truncated.gb");
  await p.tap("#close");
}

test("a pending open warning leaves Save, Load and library errors visible", async ({
  page: p,
}) => {
  await failSelection(p);
  for (const [action, message] of [
    ["save", "State saved"],
    ["load", "State loaded"],
  ]) {
    await p.tap("#" + action);
    await expect(p.locator("#toast")).toHaveText(message);
    await expect(p.locator("#status")).toContainText(message);
    await expect(p.locator("#status")).toContainText("truncated.gb");
    await expect(p.locator("#more")).toHaveText("More!");
  }
  await p.tap("#open");
  await abortRemoval(p);
  await expect(p.locator("#error")).toHaveText(
    "Remove failed. Storage write aborted",
  );
  await expect(p.locator("#error")).toBeFocused();
  await expect(p.locator("#error")).toBeInViewport();
  await expect(p.locator("#tryOpen")).toHaveAccessibleName(/Retry open/);
  await p.tap("#close");
  await p.tap("#more");
  await expect(p.locator("#status")).toContainText("truncated.gb");
  await expect(p.locator("#status")).toContainText("Storage write aborted");
  await p.tap("#done");
  await abortNextWrite(p, "auto");
  await p.tap("#play");
  await expect(p.locator("#status")).toContainText("Checkpoint failed");
  await p.tap("#open");
  p.once("dialog", (d) => d.accept());
  await p.getByText("Remove", { exact: true }).tap();
  await expect(p.locator("#items .line")).toHaveCount(0);
  await expect(p.locator("#tryOpen")).toBeVisible();
  await p.tap("#close");
  await p.tap("#more");
  await expect(p.locator("#status")).not.toContainText("Remove failed");
  await expect(p.locator("#status")).toContainText("truncated.gb");
  await expect(p.locator("#status")).toContainText("Checkpoint failed");
  await expect(p.locator("#retry")).toHaveText("Retry open");
  await expect(p.locator("#retryCheckpoint")).toBeVisible();
});

async function abortRemoval(p, parent = p) {
  await p.evaluate(() => {
    const remove = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete = function (key) {
      if (key.startsWith("rom/")) {
        IDBObjectStore.prototype.delete = remove;
        const request = remove.call(this, key);
        request.onsuccess = () => this.transaction.abort();
        return request;
      }
      return remove.call(this, key);
    };
  });
  p.once("dialog", (d) => d.accept());
  await parent.getByText("Remove", { exact: true }).tap();
  await expect(p.locator("#status")).toContainText(
    "Remove failed. Storage write aborted",
  );
}

test("an aborted removal warning clears only after deleting the same game", async ({
  page: p,
}) => {
  await play(p);
  await p.tap("#open");
  await p.locator("#items input").setInputFiles("../target/fixtures/color.gb");
  await expect(p.locator("#picker")).toBeHidden();
  const { hash } = await checkpoint(p);
  await p.tap("#open");
  const rows = p.locator("#items .line");
  const color = rows.filter({ hasText: "color.gb" });
  await abortRemoval(p, color);
  p.once("dialog", (d) => d.accept());
  await rows.filter({ hasText: "dmg.gb" }).getByText("Remove").tap();
  await expect(rows).toHaveCount(1);
  await expect(color).toBeVisible();
  await expect(p.locator("#error")).toContainText("Remove failed");
  await expect(p.locator("#more")).toHaveText("More!");
  expect((await checkpoint(p)).hash).toBe(hash);
  p.once("dialog", (d) => d.accept());
  await color.getByText("Remove").tap();
  await expect(rows).toHaveCount(0);
  await expect(p.locator("#error")).toBeEmpty();
  expect(
    await p.evaluate(async (hash) => {
      const { Store } = await import("./storage.js");
      const db = new Store();
      await db.open();
      const removed =
        !db.meta.library[hash] &&
        !db.meta.last &&
        !(await db.get("rom/" + hash)) &&
        !(await db.get("auto"));
      db.db.close();
      return removed;
    }, hash),
  ).toBe(true);
  await p.tap("#close");
  await expect(p.locator("#more")).toHaveText("More");
  await p.tap("#more");
  await expect(p.locator("#status")).toBeEmpty();
  await expect(p.locator("#retry")).toBeHidden();
});

test("removing a failed replacement preserves independent Save and checkpoint warnings", async ({
  page: p,
}) => {
  await play(p);
  await p.tap("#open");
  await p.locator("#items input").setInputFiles("../target/fixtures/color.gb");
  await expect(p.locator("#picker")).toBeHidden();
  await p.tap("#play");
  await expect(p.locator("#play")).toHaveText("Play");
  await abortSave(p);

  await p.tap("#open");
  // The first auto write flushes color.gb. Abort the staged dmg.gb write.
  await abortNextWrite(p, "auto", 2);
  await p.getByText("dmg.gb").tap();
  await expect(p.locator("#error")).toContainText("Could not open dmg.gb");
  await p.tap("#close");
  await abortNextWrite(p, "auto");
  await p.tap("#play");
  const status = p.locator("#status");
  await expect(status).toContainText("Checkpoint failed");
  await p.tap("#open");
  p.once("dialog", (d) => d.accept());
  await p
    .locator("#items .line")
    .filter({ hasText: "dmg.gb" })
    .getByText("Remove")
    .tap();
  await expect(p.locator("#tryOpen")).toBeHidden();
  await expect(status).toHaveText(
    "Save failed. Storage write aborted Checkpoint failed. Storage write aborted",
  );
  await p.tap("#close");
  await p.tap("#more");
  await p.getByRole("button", { name: "Retry checkpoint" }).tap();
  await expect(status).toContainText("Checkpoint saved");
  await expect(status).toContainText("Save failed");
  await p.tap("#done");
  await p.tap("#save");
  await expect(status).toHaveText("State saved");
  await expect(p.locator("#more")).toHaveText("More");
  await expect(p.locator("#name")).toHaveText("color.gb");
});

test("only committing removal of the failed ROM retires its open retry", async ({
  page: p,
}) => {
  await play(p);
  await p.tap("#save");
  await expect(p.locator("#load")).toBeEnabled();
  const { hash } = await checkpoint(p);
  await p.tap("#open");
  await p.locator("#items input").setInputFiles({
    name: "dmg.gb",
    mimeType: "application/octet-stream",
    buffer: fs.readFileSync("../target/fixtures/color.gb"),
  });
  await expect(p.locator("#picker")).toBeHidden();
  const progress = () =>
    p.evaluate(async (hash) => {
      const { Store, identify } = await import("./storage.js");
      const db = new Store();
      await db.open();
      const [profile] = db.meta.games[hash].profiles;
      const native = await db.required("native/" + hash + "/" + profile.id);
      const state = await db.required("state/" + profile.target);
      db.db.close();
      return [await identify(native), await identify(state)];
    }, hash);
  const saved = await progress();
  await p.tap("#save");
  await expect(p.locator("#load")).toBeEnabled();
  await failLoad(p);
  await p.tap("#open");
  await p.evaluate((hash) => {
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) {
      if (key === "rom/" + hash) throw Error("ROM read failed");
      return get.call(this, key);
    };
  }, hash);
  const row = p.locator("#items .line").filter({ hasText: hash.slice(0, 8) });
  await row.locator("button").first().tap();
  await expect(p.locator("#error")).toContainText("ROM read failed");
  p.once("dialog", (d) => d.accept());
  await p.getByText("Remove", { exact: true }).last().tap();
  await expect(p.locator("#items .line")).toHaveCount(1);
  await expect(row).toBeVisible();
  await expect(p.locator("#tryOpen")).toBeVisible();
  await abortRemoval(p);
  await expect(row).toBeVisible();
  await p.tap("#tryOpen");
  await expect(p.locator("#tryOpen")).toBeFocused();
  await expect(p.locator("#error")).toContainText("ROM read failed");
  p.once("dialog", (d) => d.accept());
  await row.getByText("Remove").tap();
  await expect(row).toHaveCount(0);
  await expect(p.locator("#tryOpen")).toBeHidden();
  await expect(p.locator("#error")).toBeEmpty();
  await p.tap("#close");
  await p.tap("#more");
  await expect(p.locator("#status")).not.toContainText("ROM read failed");
  await expect(p.locator("#status")).not.toContainText("Storage write aborted");
  await expect(p.locator("#retry")).toBeHidden();
  await expect(p.locator("#status")).toContainText(
    "temporary state read error",
  );
  await expect(p.locator("#retryLoad")).toBeVisible();
  expect(await progress()).toEqual(saved);
});

async function failReadOnReload(p, record) {
  await p.addInitScript((prefix) => {
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) {
      if (key.startsWith(prefix)) {
        IDBObjectStore.prototype.get = get;
        throw Error("temporary read failure");
      }
      return get.call(this, key);
    };
  }, record);
  await p.reload();
  await expect(p.locator("#more")).toHaveText("More!");
}

test("removing a game after failed resume clears the last warning", async ({
  page: p,
}) => {
  await play(p);
  await failReadOnReload(p, "rom/");
  await p.tap("#launch");
  await expect(p.locator("#tryOpen")).toBeVisible();
  p.once("dialog", (d) => d.accept());
  await p.getByText("Remove", { exact: true }).tap();
  await expect(p.locator("#tryOpen")).toBeHidden();
  await expect(p.locator("#error")).toBeEmpty();
  await p.tap("#close");
  await expect(p.locator("#more")).toHaveText("More");
  expect(await p.locator("#toast").textContent()).toBe("");
  await p.tap("#more");
  await expect(p.locator("#retry")).toBeHidden();
  await expect(p.locator("#status")).toBeEmpty();
});

test("a failed game selection and a later save have independent recovery", async ({
  page: p,
}) => {
  await failSelection(p);
  await p.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (data, key) {
      if (key.startsWith("state/")) {
        IDBObjectStore.prototype.put = put;
        throw Error("manual state quota");
      }
      return put.call(this, data, key);
    };
  });
  await p.tap("#save");
  await p.tap("#more");
  const status = p.locator("#status");
  await expect(status).toContainText("truncated.gb");
  await expect(status).toContainText("manual state quota");
  const before = await checkpoint(p);
  await p.getByRole("button", { name: "Retry checkpoint" }).click();
  await expect(status).toContainText("Checkpoint saved");
  await expect(status).toContainText("manual state quota");
  await expect(status).toContainText("truncated.gb");
  await expect(p.locator("#load")).toBeDisabled();
  const recovered = await checkpoint(p);
  expect(recovered.token).not.toBe(before.token);
  expect(recovered.hash).toBe(before.hash);
  await p.tap("#done");
  await expect
    .poll(async () => (await checkpoint(p)).token, { timeout: 8000 })
    .not.toBe(recovered.token);
  await expect(p.locator("#more")).toHaveText("More!");
  await expect(status).toContainText("manual state quota");
  await p.tap("#save");
  await expect(p.locator("#load")).toBeEnabled();
  await expect(status).not.toContainText("manual state quota");
  await expect(status).toContainText("truncated.gb");
  await p.tap("#more");
  await p.getByRole("button", { name: "Retry open" }).click();
  await expect(status).toContainText("truncated.gb");
  await expect(p.locator("#name")).toHaveText("dmg.gb");
});

async function failLoad(p) {
  await p.evaluate(() => {
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) {
      if (key.startsWith("state/")) {
        IDBObjectStore.prototype.get = get;
        throw Error("temporary state read error");
      }
      return get.call(this, key);
    };
  });
  await p.tap("#load");
  await expect(p.locator("#status")).toContainText(
    "temporary state read error",
  );
  await expect(p.locator("#more")).toHaveText("More!");
}

async function selectedSnapshot(p) {
  return p.evaluate(async () => {
    const { Store, identify } = await import("./storage.js");
    const db = new Store();
    await db.open();
    const [profile] = db.meta.games[db.meta.last.hash].profiles;
    const bytes = await db.required("state/" + profile.target);
    db.db.close();
    return identify(bytes);
  });
}

async function abortSave(p) {
  await abortNextWrite(p, "state/");
  await p.tap("#save");
  await expect(p.locator("#status")).toContainText(
    "Save failed. Storage write aborted",
  );
  await expect(p.locator("#more")).toHaveText("More!");
}

for (const recovery of ["Pause and Play", "Load"])
  test(`periodic checkpoints continue after repeating an aborted Save and using ${recovery}`, async ({
    page: p,
  }) => {
    await play(p);
    await p.tap("#save");
    await expect(p.locator("#load")).toBeEnabled();
    const original = await selectedSnapshot(p);
    await abortSave(p);
    expect(await selectedSnapshot(p)).toBe(original);
    await p.tap("#save");
    await expect(p.locator("#status")).toHaveText("State saved");
    await expect(p.locator("#more")).toHaveText("More");
    const replacement = await selectedSnapshot(p);
    expect(replacement).not.toBe(original);
    if (recovery === "Load") {
      await p.tap("#load");
      await expect(p.locator("#status")).toContainText("State loaded");
    } else {
      await p.tap("#play");
      await expect(p.locator("#play")).toHaveText("Play");
      await p.tap("#play");
    }
    await expect(p.locator("#play")).toHaveText("Pause");
    const resumed = await checkpoint(p);
    await expect
      .poll(async () => (await checkpoint(p)).token, { timeout: 8000 })
      .not.toBe(resumed.token);
    expect(await selectedSnapshot(p)).toBe(replacement);
    await expect(p.locator("#more")).toHaveText("More");
    await expect(p.locator("#retry")).toBeHidden();
  });

test("autosaves and a Save to another slot leave an aborted Save unresolved", async ({
  page: p,
}) => {
  await play(p);
  await p.tap("#save");
  await expect(p.locator("#load")).toBeEnabled();
  const original = await selectedSnapshot(p);
  await abortSave(p);
  const before = await checkpoint(p);
  await expect
    .poll(async () => (await checkpoint(p)).token, { timeout: 8000 })
    .not.toBe(before.token);
  expect(await selectedSnapshot(p)).toBe(original);
  await p.tap("#states");
  await p.tap("#newState");
  await expect(p.locator("#load")).toBeDisabled();
  await p.tap("#save");
  await expect(p.locator("#load")).toBeEnabled();
  await expect(p.locator("#status")).toContainText("State saved");
  await expect(p.locator("#status")).toContainText("Storage write aborted");
  await expect(p.locator("#more")).toHaveText("More!");
});

test("retrying New state clears the failed selection and its retry", async ({
  page: p,
}) => {
  await play(p);
  await p.tap("#save");
  await expect(p.locator("#load")).toBeEnabled();
  await p.tap("#play");
  await expect(p.locator("#play")).toHaveText("Play");
  await p.tap("#states");
  await abortNextWrite(p, "meta");
  await p.tap("#newState");
  await expect(p.locator("#error")).toContainText("Storage write aborted");
  await expect(p.locator("#more")).toHaveText("More!");
  await expect(p.locator("#load")).toBeEnabled();
  await p.tap("#newState");
  await expect(p.locator("#load")).toBeDisabled();
  await expect(p.locator("#more")).toHaveText("More");
  await p.tap("#more");
  await expect(p.locator("#status")).not.toContainText("Storage write aborted");
  await expect(p.locator("#retry")).toBeHidden();
});

test("deleting a failed overwrite retires only that slot's warnings on commit", async ({
  page: p,
}) => {
  await play(p);
  await p.tap("#save");
  await expect(p.locator("#load")).toBeEnabled();
  await abortSave(p);
  await abortNextWrite(p, "auto");
  await p.tap("#play");
  const status = p.locator("#status");
  await expect(status).toContainText("Checkpoint failed");
  await p.tap("#states");
  p.on("dialog", (d) => d.accept());
  const remove = p.getByText("Remove", { exact: true });
  await abortNextWrite(p, "meta");
  await remove.tap();
  await expect(p.locator("#error")).toBeFocused();
  await expect(status).toContainText("Save failed");
  await expect(p.locator("#items img")).toHaveCount(1);
  await remove.tap();
  await expect(p.locator("#items img")).toHaveCount(0);
  await expect(status).not.toContainText("Save failed");
  await expect(status).toContainText("Checkpoint failed");
  await p.tap("#close");
  await p.tap("#play");
  await expect(p.locator("#play")).toHaveText("Play");
  await p.tap("#save");
  await expect(p.locator("#load")).toBeEnabled();
  await expect(status).toHaveText("State saved");
  await expect(p.locator("#more")).toHaveText("More");
  await p.tap("#more");
  await expect(p.locator("#retry")).toBeHidden();
});

test("repeating a failed first Save clears only its own warning", async ({
  page: p,
}) => {
  await play(p);
  await abortNextWrite(p, "auto");
  await p.tap("#play");
  const status = p.locator("#status");
  await expect(status).toContainText("Checkpoint failed");
  await abortSave(p);
  await expect(p.locator("#load")).toBeDisabled();
  await p.tap("#save");
  await expect(p.locator("#load")).toBeEnabled();
  await expect(status).toContainText("State saved");
  await expect(status).not.toContainText("Save failed");
  await expect(status).toContainText("Checkpoint failed");
  await expect(p.locator("#more")).toHaveText("More!");
  await p.tap("#play");
  await expect(p.locator("#play")).toHaveText("Play");
  await expect(p.locator("#more")).toHaveText("More");
});

test("failed Load survives notifications and autosaves until the selected state is retried", async ({
  page: p,
}) => {
  await play(p);
  await p.tap("#save");
  await expect(p.locator("#load")).toBeEnabled();
  const saved = await selectedSnapshot(p);
  await failLoad(p);
  await p.tap("#mute");
  const before = await checkpoint(p);
  await expect
    .poll(async () => (await checkpoint(p)).token, { timeout: 8000 })
    .not.toBe(before.token);
  await expect(p.locator("#play")).toHaveText("Pause");
  await p.tap("#more");
  await expect(p.locator("#status")).toContainText(
    "temporary state read error",
  );
  expect((await checkpoint(p)).snapshot).not.toBe(saved);
  const retry = p.getByRole("button", { name: "Retry load" });
  await expect(retry).toBeFocused();
  await retry.click();
  await expect(p.locator("#status")).toHaveText("State loaded");
  await expect(p.locator("#done")).toBeFocused();
  await expect(p.locator("#more")).toHaveText("More");
  expect((await checkpoint(p)).snapshot).toBe(saved);
});

async function abortLoad(p) {
  await abortNextWrite(p, "auto");
  await p.tap("#load");
  await expect(p.locator("#status")).toHaveText(
    "Load failed. Storage write aborted",
  );
  await expect(p.locator("#more")).toHaveText("More!");
}

test("aborted Load keeps paused progress until Retry load commits the selected snapshot", async ({
  page: p,
}) => {
  await play(p);
  await p.tap("#save");
  await expect(p.locator("#load")).toBeEnabled();
  const saved = await selectedSnapshot(p);
  await frame(p);
  await p.tap("#play");
  await expect(p.locator("#play")).toHaveText("Play");
  const before = await checkpoint(p);
  expect(before.snapshot).not.toBe(saved);
  await abortLoad(p);
  expect(await checkpoint(p)).toEqual(before);
  // A later flush failure and recovery must leave the Load request intact.
  await abortNextWrite(p, "auto");
  await p.tap("#play");
  await expect(p.locator("#status")).toContainText("Checkpoint failed");
  await p.tap("#mute");
  await expect
    .poll(async () => (await checkpoint(p)).token)
    .not.toBe(before.token);
  expect((await checkpoint(p)).snapshot).toBe(before.snapshot);
  await p.tap("#more");
  await expect(p.locator("#status")).toHaveText(
    "Load failed. Storage write aborted",
  );
  await expect(p.locator("#retry")).toBeHidden();
  await expect(p.locator("#retryLoad")).toBeFocused();
  await p.tap("#retryLoad");
  await expect(p.locator("#status")).toHaveText("State loaded");
  await expect(p.locator("#done")).toBeFocused();
  await expect(p.locator("#more")).toHaveText("More");
  await expect(p.locator("#play")).toHaveText("Play");
  expect((await checkpoint(p)).snapshot).toBe(saved);
});

async function delaySave(p, selector = "#save") {
  await p.evaluate(async () => {
    const { Store } = await import("./storage.js");
    const write = Store.prototype.write;
    Store.prototype.write = async function (meta, changes) {
      if (changes.some(([key]) => key.startsWith("state/"))) {
        Store.prototype.write = write;
        await new Promise((resolve) => (window.finishSave = resolve));
      }
      return write.call(this, meta, changes);
    };
  });
  await p.tap(selector);
  await p.waitForFunction(() => !!window.finishSave);
}

test("a delayed Save retry clears the open picker warning and More together", async ({
  page: p,
}) => {
  await play(p);
  await abortSave(p);
  await delaySave(p);
  await p.tap("#states");
  await expect(p.locator("#error")).toHaveText(
    "Save failed. Storage write aborted",
  );
  await expect(p.locator("#more")).toHaveText("More!");
  await expect(p.locator("#newState")).toHaveClass(/chosen/);
  await p.evaluate(() => window.finishSave());
  await expect(p.locator("#items .chosen img")).toHaveCount(1);
  await expect(p.locator("#status")).toHaveText("State saved");
  await expect(p.locator("#more")).toHaveText("More");
  await expect(p.locator("#error")).toBeEmpty();
  await expect(p.locator("#close")).toBeFocused();
});

test("a delayed Save retry keeps the picker checkpoint warning, focus and scroll", async ({
  page: p,
}) => {
  await play(p);
  for (let count = 1; count <= 4; count++) {
    await p.tap("#save");
    await p.tap("#states");
    await expect(p.locator("#items img")).toHaveCount(count);
    await p.tap(count < 4 ? "#newState" : "#close");
    await expect(p.locator("#picker")).toBeHidden();
  }
  await abortNextWrite(p, "auto");
  await p.tap("#play");
  await expect(p.locator("#status")).toContainText("Checkpoint failed");
  await abortSave(p);
  await delaySave(p);
  await p.tap("#states");
  const error = p.locator("#error");
  await expect(error).toContainText("Save failed");
  const remove = p.getByText("Remove", { exact: true }).first();
  await remove.focus();
  const items = p.locator("#items");
  await items.evaluate((e) => (e.scrollTop = 24));
  await p.evaluate(() => window.finishSave());
  await expect(error).toHaveText("Checkpoint failed. Storage write aborted");
  await expect(p.locator("#more")).toHaveText("More!");
  await expect(remove).toBeFocused();
  await expect(items).toHaveJSProperty("scrollTop", 24);
});

test("a queued checkpoint retry preserves a Save failure raised after the tap", async ({
  page: p,
}) => {
  await play(p);
  await p.tap("#save");
  await expect(p.locator("#load")).toBeEnabled();
  const original = await selectedSnapshot(p);
  await abortNextWrite(p, "auto");
  await p.tap("#play");
  const status = p.locator("#status");
  await expect(status).toContainText("Checkpoint failed");
  const before = await checkpoint(p);

  await delaySave(p);
  await p.tap("#more");
  await p.getByRole("button", { name: "Retry checkpoint" }).tap();
  await expect(status).not.toContainText("Save failed");
  await abortNextWrite(p, "state/");
  await p.evaluate(() => window.finishSave());
  await expect(p.locator("#done")).toBeFocused();
  expect((await checkpoint(p)).token).not.toBe(before.token);
  expect(await selectedSnapshot(p)).toBe(original);
  await expect(status).not.toContainText("Checkpoint failed");
  await expect(status).toContainText("Save failed. Storage write aborted");
  await p.tap("#done");
  await expect(p.locator("#more")).toHaveText("More!");
  await p.tap("#more");
  await expect(status).toContainText("Save failed. Storage write aborted");
  await p.tap("#done");

  await p.tap("#save");
  await expect(status).toHaveText("State saved");
  expect(await selectedSnapshot(p)).not.toBe(original);
  await expect(p.locator("#more")).toHaveText("More");
});

for (const action of ["Load", "Export"])
  test(`queued ${action} rejects an overwrite with the same timestamp`, async ({
    page: p,
  }) => {
    await p.clock.setFixedTime(new Date("2026-12-18T10:00:00Z"));
    await play(p);
    await p.tap("#save");
    await expect(p.locator("#load")).toBeEnabled();
    const original = await selectedSnapshot(p);
    const label = await p.locator("#target").textContent();
    await p.keyboard.down("ArrowRight");
    await expect.poll(() => p.evaluate(() => window.mask)).toBe(1);
    await p.keyboard.up("ArrowRight");
    await p.tap("#play");
    await expect(p.locator("#play")).toHaveText("Play");
    const before = await checkpoint(p);
    expect(before.snapshot).not.toBe(original);
    const downloads = [];
    p.on("download", (file) => downloads.push(file.suggestedFilename()));
    await delaySave(p);
    if (action === "Load") await p.tap("#load");
    else {
      await p.tap("#states");
      await p.getByText("Export", { exact: true }).tap();
    }
    await p.evaluate(() => window.finishSave());
    await expect(
      p.locator(action === "Load" ? "#status" : "#error"),
    ).toContainText("State changed");
    await expect(p.locator("#target")).toHaveText(label);
    expect(await selectedSnapshot(p)).not.toBe(original);
    expect(await checkpoint(p)).toEqual(before);
    await expect(p.locator("#retryLoad")).toBeHidden();
    expect(downloads).toEqual([]);
  });

async function checkQueuedLoadRetry(p, fail) {
  await play(p);
  await p.tap("#save");
  await expect(p.locator("#load")).toBeEnabled();
  await p.tap("#play");
  await expect(p.locator("#play")).toHaveText("Play");
  await fail(p);
  await resize(p, 480, 232);
  await p.tap("#more");
  const before = await checkpoint(p);
  await delaySave(p, "#menu #save");
  await p.tap("#retryLoad");
  await expect(p.locator("#retryLoad")).toBeFocused();
  await p.evaluate(() => window.finishSave());
  await expect(p.locator("#status")).toContainText("Check selection and retry");
  await expect(p.locator("#retryLoad")).toBeHidden();
  await expect(p.locator("#done")).toBeFocused();
  await expect(p.locator("#done")).toBeInViewport();
  await p.keyboard.press("Tab");
  await expect(p.locator("#status")).toBeFocused();
  await p.keyboard.press("Shift+Tab");
  await expect(p.locator("#done")).toBeFocused();
  await expect(p.locator("#more")).toHaveText("More");
  expect(await checkpoint(p)).toEqual(before);
}

for (const [failure, fail] of [
  ["read", failLoad],
  ["write", abortLoad],
])
  test(`queued Load retry after a failed ${failure} cannot restore a replacement in the same slot`, async ({
    page: p,
  }) => checkQueuedLoadRetry(p, fail));

for (const record of ["rom/", "native/", "auto"])
  test(`failed ${record} read is recoverable without replacing the stored session`, async ({
    page: p,
  }) => {
    await play(p);
    await p.tap("#save");
    await expect(p.locator("#load")).toBeEnabled();
    await failReadOnReload(p, record);
    await p.tap("#more");
    await expect(p.locator("#status")).toContainText("temporary read failure");
    await p.tap("#retry");
    await expect(p.locator("#status")).toHaveText("Resumed dmg.gb");
    await expect(p.locator("#load")).toBeEnabled();
  });

for (const fromMenu of [false, true])
  test(`Save data returns keyboard focus after moving ${fromMenu ? "out of" : "into"} More`, async ({
    page: p,
  }) => {
    await play(p);
    if (fromMenu) {
      await resize(p, 568, 320);
      await p.tap("#more");
    }
    await p.focus("#profiles");
    await p.keyboard.press("Enter");
    await expect(p.locator("#picker")).toBeVisible();
    if (fromMenu) await resize(p, 844, 390);
    else await resize(p, 568, 320);
    await p.keyboard.press("Escape");
    await expect(p.locator(fromMenu ? "#done" : "#more")).toBeFocused();
    await p.keyboard.press("Tab");
    await expect(p.locator(fromMenu ? "#status" : "#full")).toBeFocused();
    await p.keyboard.press("Shift+Tab");
    await expect(p.locator(fromMenu ? "#done" : "#more")).toBeFocused();
  });

test("compact paused Save keeps More scroll, target, focus and screen stable", async ({
  page: p,
}) => {
  await play(p);
  await p.tap("#play");
  await expect(p.locator("#play")).toHaveText("Play");
  await resize(p, 480, 232);
  await p.tap("#full");
  await p.tap("#more");
  const before = await box(p, "canvas");
  const scroll = () => p.locator("#options").evaluate((e) => e.scrollTop);
  await p.focus("#save");
  const position = await scroll();
  await p.keyboard.press("Enter");
  await expect(p.locator("#target")).not.toHaveText("New state");
  await expect(p.locator("#save")).toBeFocused();
  await expect(p.locator("#play")).toHaveText("Play");
  expect(await scroll()).toBe(position);
  expect(await box(p, "canvas")).toEqual(before);
  await p.tap("#states");
  await expect(p.locator("#items img")).toHaveCount(1);
  await p.keyboard.press("Escape");
  await expect(p.locator("#states")).toBeFocused();
  await p.tap("#done");
  await p.tap("#full");
  await resize(p, 844, 390);
  await p.focus("#profiles");
  await resize(p, 568, 320);
  await expect(p.locator("#more")).toBeFocused();
  await p.tap("#more");
  await p.focus("#profiles");
  await resize(p, 844, 390);
  await expect(p.locator("#done")).toBeFocused();
});

test("legacy v1 import and v2 quick Save stay separately loadable across reload", async ({
  page: p,
}) => {
  await play(p);
  await p.tap("#play");
  await expect(p.locator("#play")).toHaveText("Play");
  await p.tap("#states");
  const legacy = gunzipSync(fs.readFileSync("../scripts/dmg-v1.gbstate.gz"));
  await p.locator("#items input").setInputFiles({
    name: "v1.gbstate",
    mimeType: "application/octet-stream",
    buffer: legacy,
  });
  await expect(p.locator("#status")).toHaveText("State imported");
  await p.tap("#load");
  await expect(p.locator("#status")).toHaveText("State loaded");
  await p.tap("#states");
  await p.locator("#items button").first().click();
  await expect(p.locator("#load")).toBeDisabled();
  await p.tap("#save");
  await expect(p.locator("#load")).toBeEnabled();
  await p.reload();
  await expect(p.locator("#load")).toBeEnabled();
  await p.tap("#states");
  await expect(p.locator("#items img")).toHaveCount(2);
  for (const [i, version] of [2, 1].entries()) {
    const pending = p.waitForEvent("download");
    await p.getByText("Export", { exact: true }).nth(i).click();
    const bytes = fs.readFileSync(await (await pending).path());
    expect(bytes[7]).toBe(version);
    if (version === 1) expect(bytes.equals(legacy)).toBe(true);
  }
  await p.tap("#close");
  await p.tap("#load");
  await expect(p.locator("#status")).toHaveText("State loaded");
});

test("all styles in compact portrait and landscape retain geometry across CSS fullscreen", async ({
  page: p,
}) => {
  await p.addInitScript(
    () => (Element.prototype.requestFullscreen = undefined),
  );
  const touch = await play(p);
  for (const [width, height] of [
    [320, 568],
    [568, 320],
  ]) {
    await resize(p, width, height);
    const before = await box(p, "#directions");
    for (const style of modes) {
      await mode(p, style);
      for (const full of [false, true]) {
        if (full) await p.tap("#full");
        const origin = await point(p, "#directions", 1);
        await touch("touchStart", origin);
        await touch("touchMove", {
          ...origin,
          x: origin.x + 32,
          y: origin.y - 28,
        });
        await expect.poll(() => p.evaluate(() => window.mask)).toBe(5);
        expect(await box(p, "#directions")).toEqual(before);
        await p.screenshot({
          path:
            "../target/screens/" +
            style +
            "-" +
            width +
            (full ? "-full" : "") +
            ".png",
        });
        await touch("touchEnd");
        if (full) await p.tap("#full");
      }
    }
  }
});

test("long drags switch face buttons while direction and speed keep their own holds", async ({
  page: p,
}) => {
  const touch = await play(p);
  const released = async () => {
    await expect(p.locator(".pressed")).toHaveCount(0);
    await expect(p.locator("#menu")).toBeHidden();
    expect(await p.evaluate(() => getSelection().isCollapsed)).toBe(true);
  };
  for (const style of modes) {
    await mode(p, style);
    const pad = await point(p, "#directions", 1);
    const right = { ...pad, x: pad.x + 45 };
    const a = await point(p, '[data-key="16"]', 2);
    const fast = await point(p, "#fast", 3);
    await touch("touchStart", pad);
    await touch("touchMove", right);
    await touch("touchStart", right, a, fast);
    await p.waitForTimeout(650);
    await touch(
      "touchMove",
      right,
      await point(p, '[data-key="32"]', 2),
      await point(p, "#back", 3),
    );
    await expect.poll(() => p.evaluate(() => window.mask)).toBe(1 | 32);
    await expect(p.locator("#fast")).toHaveAttribute("aria-pressed", "true");
    await expect(p.locator("#back")).toHaveAttribute("aria-pressed", "false");
    await touch("touchCancel");
    await released();
  }
  const start = await box(p, "#start");
  const gap = { id: 1, x: start.x + 30, y: start.y - 12 };
  for (const selector of ["#back", "canvas", null]) {
    const origin = selector ? await point(p, selector, 1) : gap;
    await touch("touchStart", origin);
    await p.waitForTimeout(650);
    await expect(p.locator("#back")).toHaveAttribute(
      "aria-pressed",
      String(selector === "#back"),
    );
    await touch("touchMove", await point(p, "#more", 1));
    await touch("touchEnd");
    await released();
  }
});

test("rewind and directional capture end independently across interruptions", async ({
  page: p,
}) => {
  const touch = await play(p);
  await mode(p, "floating");
  const center = await point(p, "#directions", 1);
  const right = { ...center, x: center.x + 42 };
  const rewind = await point(p, "#back", 2);
  const hold = async () => {
    await touch("touchStart", center);
    await touch("touchMove", right);
    await expect(p.locator('[data-key="1"]')).toHaveClass(/pressed/);
  };
  await hold();
  await touch("touchStart", right, rewind);
  await expect(p.locator("#back")).toHaveAttribute("aria-pressed", "true");
  await expect(p.locator('[data-key="1"]')).toHaveClass(/pressed/);
  await touch("touchEnd", rewind);
  await expect.poll(() => p.evaluate(() => window.mask)).toBe(1);
  await touch("touchEnd");
  for (const event of [
    "blur",
    "gamepaddisconnected",
    "visibilitychange",
    "pagehide",
    "orientation",
    "menu",
    "fullscreen",
  ]) {
    await hold();
    if (event === "menu") await p.click("#more");
    else if (event === "fullscreen") await p.click("#full");
    else
      await p.evaluate((event) => {
        if (event === "orientation")
          screen.orientation.dispatchEvent(new Event("change"));
        else if (event === "pagehide") {
          window.dispatchEvent(new PageTransitionEvent(event));
          window.dispatchEvent(
            new PageTransitionEvent("pageshow", { persisted: true }),
          );
        } else if (event === "visibilitychange") {
          Object.defineProperty(document, "hidden", {
            value: true,
            configurable: true,
          });
          document.dispatchEvent(new Event(event));
          delete document.hidden;
          document.dispatchEvent(new Event(event));
        } else window.dispatchEvent(new Event(event));
      }, event);
    await expect(p.locator("#directions")).not.toHaveClass(/engaged/);
    await touch("touchMove", { ...right, x: center.x - 42 });
    await touch("touchEnd");
    await expect(p.locator(".pressed")).toHaveCount(0);
    if (event === "menu") await p.tap("#done");
    if (event === "fullscreen") await p.tap("#full");
  }
});

test("GB and SGB geometry tracks model, border and both rotations", async ({
  page: p,
}) => {
  await play(p);
  await p.tap("#more");
  await p.tap("#settings");
  await p.selectOption("#model", "4");
  await expect(p.locator("#picker")).toBeHidden();
  await p.tap("#done");
  await expect(p.locator("canvas")).toHaveAttribute("width", "256");
  for (const [width, height] of [
    [844, 390],
    [375, 812],
    [812, 375],
  ]) {
    await resize(p, width, height);
    const r = await box(p, "canvas");
    expect(r.width / r.height).toBeCloseTo(256 / 224, 3);
    expect(r.width).toBeCloseTo(Math.min(width, (height * 256) / 224), 1);
  }
  await p.tap("#more");
  await p.tap("#settings");
  await p.uncheck("#border");
  await p.tap("#close");
  await p.tap("#done");
  await expect(p.locator("canvas")).toHaveAttribute("width", "160");
  expect((await box(p, "canvas")).width).toBeCloseTo((375 * 10) / 9, 1);
});
