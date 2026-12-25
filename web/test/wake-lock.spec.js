import { test, expect } from "@playwright/test";

async function setup(page, mode = "normal") {
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.addInitScript((mode) => {
    const state = (window.locks = {
      requests: [],
      live: 0,
      peak: 0,
      releases: 0,
      mode,
      async delay(operation) {
        if (this.mode !== operation) return;
        this.mode = "normal";
        await new Promise((resolve) => (this.finish = resolve));
      },
    });
    if (mode === "insecure")
      Object.defineProperty(window, "isSecureContext", { value: false });
    Object.defineProperty(navigator, "wakeLock", {
      value:
        mode === "unsupported"
          ? undefined
          : {
              async request(type) {
                state.requests.push(type);
                await state.delay("request");
                if (state.mode === "deny")
                  throw new DOMException("Denied", "NotAllowedError");
                const lock = new EventTarget();
                lock.released = false;
                state.peak = Math.max(state.peak, ++state.live);
                state.revoke = () => {
                  if (lock.released) return;
                  lock.released = true;
                  state.live--;
                  lock.dispatchEvent(new Event("release"));
                };
                const revoke = state.revoke;
                lock.release = async () => {
                  state.releases++;
                  await state.delay("release");
                  if (state.mode === "releaseError") {
                    state.mode = "normal";
                    throw Error("Transient release failure");
                  }
                  revoke();
                };
                return lock;
              },
            },
    });
  }, mode);
  await page.goto("./");
  await expect(page.locator("#open")).toBeEnabled();
}

async function play(page) {
  await page.click("#open");
  await page.locator("#items input").setInputFiles("../target/fixtures/dmg.gb");
  await expect(page.locator("#play")).toHaveText("Pause");
}

async function check(page, count, live, releases) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const { requests, live, peak, releases } = window.locks;
        return { requests, live, peak, releases };
      }),
    )
    .toMatchObject({
      requests: Array(count).fill("screen"),
      live,
      ...(releases === undefined ? {} : { releases }),
    });
  expect(await page.evaluate(() => window.locks.peak)).toBeLessThanOrEqual(1);
  if (live)
    await expect(page.locator("#wakeStatus")).toHaveText(
      "Screen wake lock active",
    );
  else
    await expect(page.locator("#wakeStatus")).not.toHaveText(
      "Screen wake lock active",
    );
}

// Wait for actual animation frames, including when playback is paused.
async function frames(page, n = 8) {
  await page.evaluate(async (n) => {
    while (n-- > 0) await new Promise(requestAnimationFrame);
  }, n);
}

async function visibility(page, hidden) {
  await page.evaluate((hidden) => {
    Object.defineProperty(document, "hidden", {
      value: hidden,
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

async function transition(page, type) {
  await page.evaluate(
    (type) => dispatchEvent(new PageTransitionEvent(type, { persisted: true })),
    type,
  );
}

test("More and Settings share an accessible, default-on preference across session restores", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page);
  const option = page.getByRole("checkbox", {
    name: "Keep screen awake while playing",
  });
  await page.click("#more");
  await expect(option).toBeChecked();
  await page.click("#done");
  await check(page, 0, 0);
  await play(page);
  await check(page, 1, 1);
  await page.click("#more");
  await check(page, 1, 0, 1);
  await option.uncheck();
  await page.click("#done");
  await frames(page);
  await check(page, 1, 0);
  await page.reload();
  await expect(page.locator("#play")).toHaveText("Pause");
  await frames(page);
  await check(page, 0, 0);
  await page.click("#settings");
  await expect(option).not.toBeChecked();
  await option.check();
  await check(page, 0, 0);
  await page.click("#close");
  await check(page, 1, 1);
  await page.evaluate(() =>
    localStorage.setItem("gb-rust:/gb-rust/:wakeLock", "invalid"),
  );
  await page.reload();
  await check(page, 1, 1);
  await page.click("#more");
  await expect(option).toBeChecked();
  await check(page, 1, 0);
});

test("Back honors saved OFF even when history remembers a checked box", async ({
  page,
}) => {
  await setup(page);
  await play(page);
  await check(page, 1, 1);
  // Count only new requests if Back restores this document from the BFCache.
  await page.evaluate(() => (locks.requests.length = 0));
  await page.goto("./index.html");
  await expect(page.locator("#play")).toHaveText("Pause");
  await page.click("#settings");
  await page.uncheck("#wakeLock");
  await page.click("#close");
  await page.goBack();
  await expect(page.locator("#play")).toHaveText("Pause");
  await frames(page);
  await check(page, 0, 0);
  await page.click("#settings");
  await expect(page.locator("#wakeLock")).not.toBeChecked();
  await page.check("#wakeLock");
  await page.click("#close");
  await check(page, 1, 1);
});

test("another tab can disable a hidden player and re-enable visible play", async ({
  page,
  context,
}) => {
  await setup(page);
  const other = await context.newPage();
  await setup(other);
  await other.click("#settings");
  await play(page);
  await check(page, 1, 1);
  await visibility(page, true);
  await check(page, 1, 0);
  await other.uncheck("#wakeLock");
  await expect(page.locator("#wakeLock")).not.toBeChecked();
  await visibility(page, false);
  await frames(page);
  await check(page, 1, 0);
  await other.check("#wakeLock");
  await check(page, 2, 1);
  await other.uncheck("#wakeLock");
  await check(page, 2, 0);
});

test("BFCache restore reads the preference even without a storage event", async ({
  page,
}) => {
  await setup(page);
  await play(page);
  await check(page, 1, 1);
  for (const value of ["off", "on"]) {
    await transition(page, "pagehide");
    // Writing from this document simulates a missed event while frozen.
    await page.evaluate(
      (value) => localStorage.setItem("gb-rust:/gb-rust/:wakeLock", value),
      value,
    );
    await transition(page, "pageshow");
    await frames(page);
    if (value === "off") await check(page, 1, 0);
    else await check(page, 2, 1);
  }
});

test("a failed preference write preserves the live choice on return", async ({
  page,
}) => {
  await setup(page);
  await play(page);
  await check(page, 1, 1);
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("Full", "QuotaExceededError");
    };
  });
  await page.click("#settings");
  await page.uncheck("#wakeLock");
  await page.click("#close");
  await transition(page, "pagehide");
  await transition(page, "pageshow");
  await frames(page);
  await check(page, 1, 0);
  await page.click("#settings");
  await expect(page.locator("#wakeLock")).not.toBeChecked();
  await page.check("#wakeLock");
  await page.click("#close");
  await check(page, 2, 1);
});

test("muted play, speed changes, fullscreen and rotation retain one lock, real paused rewind can acquire it", async ({
  page,
}) => {
  await setup(page);
  await play(page);
  await check(page, 1, 1);
  await page.click("#mute");
  await expect(page.locator("#mute")).toHaveAttribute("aria-pressed", "true");
  for (const speed of ["4", "0.25"]) {
    await page.selectOption("#speed", speed);
    await page.focus("canvas");
    await page.keyboard.down("f");
    await expect(page.locator("#fast")).toHaveClass(/pressed/);
    await frames(page);
    await page.keyboard.up("f");
  }
  await page.click("#full");
  await expect(page.locator("body")).toHaveClass(/immersive/);
  await frames(page);
  await page.click("#full");
  await expect(page.locator("body")).not.toHaveClass(/immersive/);
  await page.setViewportSize({ width: 844, height: 390 });
  await frames(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await frames(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await frames(page, 30);
  await check(page, 1, 1, 0);
  await page.click("#play");
  await expect(page.locator("#play")).toHaveText("Play");
  await check(page, 1, 0);
  await page.keyboard.down("r");
  await check(page, 2, 1);
  await page.keyboard.up("r");
  await check(page, 2, 0);
  await page.keyboard.down("r");
  await check(page, 3, 1);
  // Exhausting history stops emulation even if R is still held.
  await check(page, 3, 0);
  await frames(page);
  await page.keyboard.up("r");
  await check(page, 3, 0, 3);
});

test("visibility, BFCache, picker and help suspend playback without overriding Pause", async ({
  page,
}) => {
  await setup(page);
  await play(page);
  await check(page, 1, 1);
  await visibility(page, true);
  await check(page, 1, 0);
  await visibility(page, false);
  await check(page, 2, 1);
  await transition(page, "pagehide");
  await frames(page);
  await check(page, 2, 0);
  await transition(page, "pageshow");
  await check(page, 3, 1);
  await page.click("#open");
  await check(page, 3, 0);
  await page.click("#close");
  await check(page, 4, 1);
  await page.click("#help");
  await check(page, 4, 0);
  await page.keyboard.press("Escape");
  await check(page, 5, 1);
  await page.click("#play");
  await expect(page.locator("#play")).toHaveText("Play");
  await visibility(page, true);
  await transition(page, "pagehide");
  await transition(page, "pageshow");
  await visibility(page, false);
  await frames(page);
  await check(page, 5, 0, 5);
});

test("a foreground reset and failed frames cannot keep a requested game awake", async ({
  page,
}) => {
  await setup(page);
  await play(page);
  await check(page, 1, 1);
  await page.evaluate(async () => {
    const { Store } = await import("./storage.js");
    const write = Store.prototype.write;
    Store.prototype.write = async function (...args) {
      Store.prototype.write = write;
      await new Promise((resolve) => (window.resumeWrite = resolve));
      return write.apply(this, args);
    };
  });
  await page.click("#reset");
  await frames(page);
  await check(page, 1, 0);
  await page.evaluate(() => window.resumeWrite());
  await check(page, 2, 1);

  await page.evaluate(async () => {
    const { History } = await import("./machine.js");
    const record = History.prototype.record;
    window.recover = () => (History.prototype.record = record);
    window.addEventListener("error", (event) => {
      if (event.error?.message === "Test frame failure") event.preventDefault();
    });
    History.prototype.record = () => {
      throw Error("Test frame failure");
    };
  });
  await frames(page);
  await check(page, 2, 0, 2);
  await page.evaluate(() => window.recover());
  await check(page, 3, 1);
});

test("late requests and delayed releases serialize across pause, resume and departure", async ({
  page,
}) => {
  await setup(page, "request");
  await play(page);
  await check(page, 1, 0);
  await page.click("#play");
  await expect(page.locator("#play")).toHaveText("Play");
  await page.click("#play");
  await expect(page.locator("#play")).toHaveText("Pause");
  await frames(page);
  await check(page, 1, 0);
  await page.evaluate(() => locks.finish());
  await check(page, 2, 1, 1);
  await page.evaluate(() => (locks.mode = "release"));
  await transition(page, "pagehide");
  await transition(page, "pageshow");
  await frames(page);
  await check(page, 2, 1, 2);
  await page.evaluate(() => {
    locks.mode = "request";
    locks.finish();
  });
  await check(page, 3, 0);
  await visibility(page, true);
  await page.evaluate(() => locks.finish());
  await check(page, 3, 0, 3);
  await visibility(page, false);
  await check(page, 4, 1);
  await page.evaluate(() => (locks.mode = "releaseError"));
  await page.click("#play");
  await check(page, 4, 0, 5);
});

test("disabling during a request releases the late sentinel and stays off", async ({
  page,
}) => {
  await setup(page, "request");
  await play(page);
  await check(page, 1, 0);
  await page.click("#settings");
  await page.uncheck("#wakeLock");
  await page.check("#wakeLock");
  await page.uncheck("#wakeLock");
  await page.click("#close");
  await frames(page);
  await page.evaluate(() => locks.finish());
  await frames(page);
  await check(page, 1, 0, 1);
});

test("denial and external release report unavailable until a new gesture or resume", async ({
  page,
}) => {
  await setup(page, "deny");
  await play(page);
  const status = page.locator("#wakeStatus");
  await expect(status).toContainText("unavailable");
  await frames(page);
  await check(page, 1, 0);
  await page.evaluate(() => (locks.mode = "normal"));
  await page.keyboard.press("x");
  await check(page, 2, 1);
  await page.evaluate(() => locks.revoke());
  await expect(status).toContainText("unavailable");
  await frames(page);
  await check(page, 2, 0);
  await visibility(page, true);
  await visibility(page, false);
  await check(page, 3, 1);
});

for (const mode of ["unsupported", "insecure"]) {
  test(
    mode + " context allows playback without screen lock requests",
    async ({ page }) => {
      await setup(page, mode);
      await play(page);
      await expect(page.locator("#wakeStatus")).toContainText("unavailable");
      await page.keyboard.press("x");
      await frames(page);
      await check(page, 0, 0);
      await page.click("#settings");
      await expect(page.locator("#wakeLock")).toHaveAccessibleDescription(
        /unavailable/,
      );
    },
  );
}
