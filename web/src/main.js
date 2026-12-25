import { machine, Sound, History } from "./machine.js";
import { layout } from "./layout.js";
import { controls } from "./controls.js";
import { screenWakeLock } from "./wake-lock.js";
import { Store, identify } from "./storage.js";

const $ = (id) => document.getElementById(id);
const models = ["Auto", "DMG", "CGB", "SGB", "SGB2", "AGB"];
const db = new Store(),
  sound = new Sound(),
  history = new History();
const picker = $("picker"),
  guide = $("guide"),
  canvas = document.querySelector("canvas"),
  ctx = canvas.getContext("2d", { alpha: false });
const now = () => Math.floor(Date.now() / 1000);
const uid = () => crypto.randomUUID();
let core,
  active,
  playing = false,
  operation = null,
  away = null,
  settings = {
    volume: 100,
    muted: false,
    scale: "3",
    filter: "LCD",
    speed: 2,
    palette: "Green",
    border: true,
  };
let last = 0,
  debt = 0,
  rate = 1,
  dirty = false;
const canPlay = () =>
  !!active &&
  operation !== "foreground" &&
  !picker.open &&
  !$("menu").open &&
  !guide.matches(":popover-open") &&
  !document.hidden &&
  away === null;
const input = controls(canPlay);
const updateLayout = layout($, release);
const menu = $("menu");
const prefKey = "gb-rust:" + new URL(".", location.href).pathname + ":";
function preference(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(prefKey + key);
    localStorage.setItem(prefKey + key, value);
    return true;
  } catch {
    // Private browsing or a full store must not disable live controls.
  }
}
const wakeOption = $("wakeLock");
let savedWake = preference("wakeLock");
let wakeEnabled = savedWake !== "off";
wakeOption.checked = wakeEnabled;
const wake = screenWakeLock(({ held, unavailable, wanted }) => {
  let status = "";
  if (held)
    status = wanted
      ? "Screen wake lock active"
      : "Screen wake lock release failed";
  else if (unavailable && wanted) status = "Screen wake lock unavailable";
  $("wakeStatus").textContent = status;
  $("wakeHint").textContent = unavailable
    ? "Screen wake lock unavailable. Your screen may turn off."
    : "Your browser or device can still turn the screen off.";
});
let running = false;
function setRunning(next) {
  if (running === next) return;
  running = next;
  wake(running && wakeEnabled);
}
wakeOption.onchange = () => {
  wakeEnabled = wakeOption.checked;
  const value = wakeEnabled ? "on" : "off";
  if (preference("wakeLock", value)) savedWake = value;
  wake(running && wakeEnabled);
};
function refreshWakePreference() {
  // History can restore an old checkbox. Keep a live choice after a failed
  // write until the stored value actually changes.
  const value = preference("wakeLock");
  if (value !== undefined && value !== savedWake) {
    savedWake = value;
    wakeEnabled = value !== "off";
    wake(running && wakeEnabled);
  }
  wakeOption.checked = wakeEnabled;
}
addEventListener("storage", (e) => {
  if (e.key === prefKey + "wakeLock" || e.key === null) refreshWakePreference();
});
function directions(style) {
  const valid = ["dpad", "floating"].includes(style) ? style : "fixed";
  $("directional").value = valid;
  $("directions").dataset.input = valid;
  $("directions").ariaLabel =
    valid === "dpad"
      ? "Directional pad"
      : $("directional").selectedOptions[0].text;
}
function touchPreference(key, value) {
  input.clear();
  if (key === "directional") return directions(value);
  $(key).checked = value !== "off";
  if (key === "combinations") $("pair").hidden = !$(key).checked;
}
for (const key of ["directional", "slide", "combinations"]) {
  touchPreference(key, preference(key));
  $(key).onchange = ({ target }) => {
    const value =
      key === "directional" ? target.value : target.checked ? "on" : "off";
    touchPreference(key, value);
    preference(key, value);
  };
  addEventListener("storage", (e) => {
    if (e.key === prefKey + key) touchPreference(key, e.newValue);
  });
}
function pads(hidden) {
  $("player").classList.toggle("padsOff", hidden);
  $("togglePads").textContent = hidden ? "Show touch pads" : "Hide touch pads";
  updateLayout();
}
pads(preference("pads") === "hidden");
$("togglePads").onclick = () => {
  const hidden = !$("player").classList.contains("padsOff");
  preference("pads", hidden ? "hidden" : "shown");
  pads(hidden);
  menu.close();
};
let requested = false,
  storageStatus = "",
  requestId = 0;
async function persistence(manual = false) {
  if (!manual && requested) return;
  requested = true;
  const id = ++requestId;
  let message = "Storage persistence unavailable. Keep backups.";
  try {
    const storage = navigator.storage;
    if (!manual && (await storage?.persisted?.()))
      message = "Persistent storage granted. Keep backups.";
    else if (storage?.persist)
      message = (await storage.persist())
        ? "Persistent storage granted. Keep backups."
        : "Not granted. Export backups regularly.";
  } catch {
    /* A permission error never blocks emulation or a save. */
  }
  if (id !== requestId) return;
  storageStatus = message;
  if ($("storageInfo")) $("storageInfo").textContent = message;
}
// The RTC stays frozen until return, even if pagehide triggers another write.
const sessionTime = () => away ?? now();
const game = (meta = db.meta) => meta.games[active.hash];
const profile = (g) => g.profiles.find((p) => p.id === g.selected);
const key = (hash, g) => "native/" + hash + "/" + g.selected;
function modelOf(rom, choice) {
  if (choice) return choice;
  if (rom[0x143] & 128) return 2;
  return rom[0x146] === 3 && rom[0x14b] === 0x33 ? 3 : 1;
}
const isSgb = (m) => m === 3 || m === 4;
const mode = (info) =>
  (settings.border && isSgb(info[0]) ? 1 : 0) |
  (settings.palette === "Green" ? 2 : 0);

const failures = new Map();
// Library removals are retried by game, independently of session checkpoints.
const removalFailures = new Map();
const writeFailures = () => [...failures.values(), ...removalFailures.values()];
let toastTimer, pendingOpen, pendingLoad;
let pickerWarnings = [];
function showPickerWarnings(warnings) {
  pickerWarnings = warnings;
  const error = $("error");
  if (!warnings.length && document.activeElement === error)
    $("close").focus({ preventScroll: true });
  error.textContent = warnings.map((w) => w.message).join(" ");
}
function say(text = "", current) {
  // An overwrite can retire the focused retry while More is still modal.
  if (
    (!pendingLoad && document.activeElement === $("retryLoad")) ||
    (!failures.size &&
      document.activeElement ===
        (pendingOpen ? $("retryCheckpoint") : $("retry")))
  )
    (menu.open ? $("done") : canvas).focus({ preventScroll: true });
  // Announce the latest result first, keeping other recovery actions available.
  const warnings = [...writeFailures(), pendingLoad, pendingOpen].filter(
    Boolean,
  );
  // Retire resolved warnings in place, leaving unrelated picker errors alone.
  if (picker.open && !current && pickerWarnings.length) {
    const remaining = pickerWarnings.filter((w) => warnings.includes(w));
    if (remaining.length !== pickerWarnings.length)
      showPickerWarnings(remaining);
  }
  const message = [
    text,
    ...warnings.filter((w) => w !== current).map((w) => w.message),
  ]
    .filter(Boolean)
    .join(" ");
  const status = $("status");
  if (status.textContent !== message) {
    status.textContent = message;
    status.scrollTop = 0;
  }
  status.tabIndex = message ? 0 : -1;
  status.title = message;
  $("retry").hidden = !pendingOpen && !failures.size;
  $("retry").textContent = pendingOpen
    ? "Retry open"
    : db.meta
      ? "Retry checkpoint"
      : "Retry";
  $("retryCheckpoint").hidden = !pendingOpen || !failures.size;
  $("retryLoad").hidden = !pendingLoad;
  $("tryOpen").hidden = !pendingOpen || picker.dataset.view !== "library";
  $("retry").title = pendingOpen
    ? "Retry opening " + pendingOpen.name
    : "Retry current checkpoint";
  $("notice").classList.toggle("warn", !!warnings.length);
  $("more").classList.toggle("warning", !!warnings.length);
  $("more").textContent = warnings.length ? "More!" : "More";
  if (menu.open || picker.open) $("toast").textContent = "";
  else if (text) {
    clearTimeout(toastTimer);
    $("toast").textContent = current ? "Open More! to retry" : text;
    toastTimer = setTimeout(() => ($("toast").textContent = ""), 2000);
  }
}
function problem(e) {
  const current = [pendingOpen, pendingLoad, ...writeFailures()].find(
    (w) => w?.error === e,
  );
  const msg = current?.message || e.message || String(e);
  say(msg, current);
  $("notice").classList.add("warn");
  const opening = pendingOpen && current === pendingOpen;
  if (picker.open) {
    pickerWarnings = current ? [current] : [];
    $("error").textContent = msg;
    $("error").scrollTop = 0;
    if ($("model") && active) $("model").value = game().model;
    (opening && !$("tryOpen").hidden ? $("tryOpen") : $("error")).focus();
  } else if (menu.open) {
    if (opening) $("retry").focus();
    else if (pendingLoad && current === pendingLoad) $("retryLoad").focus();
    else if (current) (pendingOpen ? $("retryCheckpoint") : $("retry")).focus();
  } else if (opening) {
    revealGame();
    (document.body.classList.contains("mobile") ? $("more") : $("retry")).focus(
      { preventScroll: true },
    );
  }
}
function revealGame() {
  if (
    document.body.classList.contains("mobile") &&
    !document.body.classList.contains("immersive")
  )
    window.scrollTo(0, 0);
}
// Keep the attempted selection separate from checkpoint recovery. No failed
// read, stage or transaction replaces the live machine.
async function openGame(fn, name, hash) {
  try {
    await fn();
    pendingOpen = null;
    failures.clear();
    menu.close("game");
    revealGame();
    canvas.focus({ preventScroll: true });
  } catch (e) {
    pendingOpen = {
      fn,
      name,
      hash,
      session: active,
      error: e,
      message: "Could not open " + name + ". " + e.message,
    };
    throw e;
  }
}
function release() {
  if (!canPlay() || !playing) setRunning(false);
  input.clear();
  sound.stop();
  last = 0;
  debt = 0;
  rate = 1;
}
function bindSelection(fn) {
  // A flush always checkpoints the live session. User actions belong to
  // the game, profile and state the player saw when clicking.
  if (fn === flush) return fn;
  const session = active;
  const origin = active && profile(game());
  return () => {
    const current = active && profile(game());
    if (
      session !== active ||
      origin?.id !== current?.id ||
      origin?.target !== current?.target
    )
      throw Error("Game, profile or state changed. Check selection and retry.");
    return fn();
  };
}
// Serialize actions, including autosaves, to avoid losing a quick second
// change while the previous transaction is still in flight.
const pending = [];
async function run(fn, background = false) {
  if (operation) {
    if (pending.length >= 24) {
      problem(Error("Storage busy. Try again."));
      return;
    }
    pending.push([bindSelection(fn), background]);
    return;
  }
  operation = background ? "background" : "foreground";
  if (!background) release();
  try {
    await fn();
  } catch (e) {
    problem(e);
  } finally {
    operation = null;
    if (!background) last = 0;
    sync();
    if (pending.length) run(...pending.shift());
  }
}
async function write(meta, changes, action, target) {
  meta.settings = { ...settings };
  const errors = action === "Remove" ? removalFailures : failures;
  // New state (null) is a distinct target for both selection and Save.
  const failureKey = target === undefined ? action : action + "/" + target;
  try {
    await db.write(meta, changes);
  } catch (e) {
    // Open and Load own their staged transactions and retry warnings.
    if (action !== "Load" && action !== "Open")
      errors.set(failureKey, {
        error: e,
        message: action + " failed. " + e.message,
      });
    throw e;
  }
  // Retire only the warning for the operation and target that committed.
  let recovered = errors.delete(action === "Load" ? "Checkpoint" : failureKey);
  if (action === "Delete state") {
    // Neither an overwrite nor a selection can be retried after deletion.
    for (const operation of ["Save", "Select state"])
      if (failures.delete(operation + "/" + target)) recovered = true;
  }
  // Only a committed change of target or slot contents invalidates Retry.
  const replaced =
    pendingLoad &&
    (profile(game()).target !== pendingLoad.target ||
      changes.some(([key]) => key === "state/" + pendingLoad.target));
  if (replaced) pendingLoad = null;
  if (
    recovered ||
    replaced ||
    (!failures.size &&
      !removalFailures.size &&
      !pendingOpen &&
      !pendingLoad &&
      !menu.open)
  )
    say();
}
function checkpoint(
  meta,
  changes,
  session = active,
  stage = false,
  play = playing,
) {
  const { hash } = session,
    g = meta.games[hash],
    time = sessionTime();
  changes.push([key(hash, g), core.save(time, stage)]);
  profile(g).saved = true;
  if (meta.library[hash]) {
    meta.last = {
      hash,
      profile: g.selected,
      play,
      time,
      model: g.model,
      token: uid(),
    };
    changes.push(["auto", { ...meta.last, bytes: core.snapshot(stage) }]);
  }
}
async function flush(play = playing) {
  if (!db.meta) throw Error("Storage unavailable");
  const meta = structuredClone(db.meta),
    changes = [];
  if (active) checkpoint(meta, changes, active, false, play);
  // Frames played during the write belong to the next checkpoint.
  dirty = false;
  try {
    await write(meta, changes, "Checkpoint");
  } catch (e) {
    dirty = true;
    throw e;
  }
}
function sync() {
  const g = active && game(),
    p = g && profile(g),
    target = p?.states.find((s) => s.id === p.target);
  for (const id of [
    "play",
    "reset",
    "full",
    "profiles",
    "states",
    "back",
    "fast",
    "save",
  ])
    $(id).disabled = !active;
  for (const b of document.querySelectorAll("[data-key]")) b.disabled = !active;
  $("load").disabled = !target;
  $("play").textContent = playing ? "Pause" : "Play";
  $("launch").hidden = !!active;
  $("launch").disabled = $("open").disabled = !db.meta || !core;
  $("openVerb").textContent = active ? "Change" : "Open";
  for (const id of ["profiles", "states", "save", "load"])
    $(id).hidden = !active;
  $("name").textContent = $("name").title = active?.name || "None";
  $("hardware").textContent = active
    ? models[active.info[0]] +
      (active.info[1] ? " · Color" : "") +
      " · " +
      active.hash.slice(0, 8)
    : "";
  $("profile").textContent = $("profiles").title = p?.name || "";
  $("target").textContent = $("states").title = active
    ? target?.label || "New state"
    : "";
  $("prompt").hidden = !!active;
  $("speed").value = settings.speed;
  $("fast").title = "Hold for " + settings.speed + "× (F or RB)";
  $("mute").ariaPressed = String(settings.muted);
  $("mute").title = settings.muted ? "Unmute" : "Mute";
  $("volume").value = settings.volume;
  $("scale").value = settings.scale;
  $("filter").value = settings.filter;
  sound.volume(settings.muted ? 0 : settings.volume / 100);
  const bordered = active && settings.border && isSgb(active.info[0]);
  const width = bordered ? 256 : 160;
  const height = bordered ? 224 : 144;
  const player = $("player");
  player.style.setProperty("--ratio", width / height);
  player.style.setProperty(
    "--width",
    settings.scale === "Fit" ? "100vw" : width * Number(settings.scale) + "px",
  );
  $("picture").style.setProperty(
    "--grid",
    100 / width + "% " + 100 / height + "%",
  );
  $("picture").classList.toggle("lcd", !!active && settings.filter === "LCD");
  if (canvas.width !== width) {
    canvas.width = width;
    canvas.height = height;
  }
  updateLayout();
  if (active) paint();
}
function paint() {
  const flags = mode(active.info);
  const { width, height } = canvas;
  ctx.putImageData(
    new ImageData(
      new Uint8ClampedArray(core.video(flags).buffer),
      width,
      height,
    ),
    0,
    0,
  );
}
function newProfile(g) {
  const p = { id: uid(), name: "Save " + g.next++, states: [], target: null };
  g.profiles.push(p);
  g.selected = p.id;
  return p;
}
async function start({
  rom: openRom,
  name = active?.name,
  model,
  firmware,
  select,
  create,
  resume = false,
  remember = false,
  reset = false,
} = {}) {
  const rom = openRom ?? active.rom;
  const hash = await identify(rom);
  if (resume && hash !== db.meta.last.hash)
    throw Error("Remembered game changed");
  if (active) await flush();
  const meta = structuredClone(db.meta),
    changes = [];
  let g = meta.games[hash];
  if (!g) {
    g = meta.games[hash] = { next: 1, profiles: [], model: 0, boots: {} };
    newProfile(g);
  }
  if (select) g.selected = select;
  if (create) newProfile(g);
  g.model = model ?? g.model;
  const chosen = modelOf(rom, g.model);
  if (firmware?.length === 0) throw Error("Boot ROM file is empty");
  if (firmware !== undefined) g.boots[chosen] = firmware;
  const boot = g.boots[chosen];
  const info = core.stage(rom, g.model, boot);
  const session = {
    hash,
    name,
    rom,
    info,
    boot,
    bootId: boot ? await identify(boot) : null,
  };
  const p = profile(g);
  if (!p) throw Error("Unknown profile");
  const time = sessionTime();
  if (create instanceof Uint8Array) core.native(create, time);
  else if (p.saved) core.native(await db.required(key(hash, g)), time);
  let message = models[info[0]] + (info[1] ? " · Color" : "") + " · " + name;
  if (rom[327] === 34)
    message = "Tilt with directions. No sensor permission needed.";
  if (resume) {
    // A failed read is retryable. Only fall back to native progress when
    // we could read the store and the checkpoint itself is unusable.
    const checkpoint = await db.get("auto");
    const last = meta.last;
    try {
      if (
        last.profile !== g.selected ||
        last.model !== g.model ||
        !Number.isSafeInteger(last.time) ||
        last.time > time
      )
        throw Error("Stale checkpoint");
      if (
        !checkpoint?.token ||
        !["hash", "profile", "time", "model", "token"].every(
          (k) => last[k] === checkpoint[k],
        ) ||
        !(checkpoint.bytes instanceof Uint8Array)
      )
        throw Error("Stale checkpoint");
      core.restore(checkpoint.bytes, true);
      core.elapsed(Math.max(0, time - last.time));
      message = "Resumed " + name;
    } catch {
      message = "Checkpoint unavailable. Opened native save.";
    }
  }
  if (remember) {
    meta.library[hash] = { name };
    changes.push(["rom/" + hash, rom]);
  }
  const play = resume ? meta.last.play : reset ? playing : true;
  if (!resume) {
    checkpoint(meta, changes, session, true, play);
    await write(meta, changes, openRom ? "Open" : "Restart");
  }
  core.commit();
  active = session;
  pendingOpen = null;
  pendingLoad = null;
  failures.clear();
  playing = play;
  history.clear();
  dirty = false;
  const returnFocus = picker.open && picker.dataset.view !== "library";
  picker.close();
  sync();
  if (!returnFocus) canvas.focus({ preventScroll: true });
  say(message);
}
function dialog(title, view = "saves") {
  setRunning(false);
  release();
  picker.dataset.view = view;
  $("heading").textContent = title;
  showPickerWarnings(
    view === "library" && pendingOpen ? [pendingOpen] : writeFailures(),
  );
  $("tryOpen").hidden = !pendingOpen || view !== "library";
  picker.querySelector(".local")?.remove();
  $("options").insertBefore($("controls"), $("togglePads"));
  $("items").replaceChildren();
  $("items").scrollTop = 0;
  if (!picker.open) picker.showModal();
  $("close").focus();
}
$("close").onclick = () => picker.close();
picker.onclick = (e) => {
  if (picker.dataset.view !== "library" || e.target !== picker) return;
  const r = picker.getBoundingClientRect();
  if (
    e.clientX < r.left ||
    e.clientX > r.right ||
    e.clientY < r.top ||
    e.clientY > r.bottom
  )
    picker.close();
};
guide.onbeforetoggle = () => {
  setRunning(false);
  release();
};
// Keep native pointer dismissal and let Tab continue to the next visible control.
document.addEventListener("focusin", (e) => {
  if (
    guide.matches(":popover-open") &&
    !guide.contains(e.target) &&
    e.target.matches(":focus-visible")
  )
    guide.hidePopover();
});
function choice(button, selected) {
  button.classList.toggle("chosen", selected);
  button.ariaPressed = String(selected);
}
function add(tag, text, parent = $("items")) {
  const e = document.createElement(tag);
  e.textContent = text;
  parent.append(e);
  return e;
}
function button(label, fn, parent) {
  const b = add("button", label, parent);
  b.onclick = () => run(fn);
  return b;
}
function line() {
  const row = add("div", "");
  row.className = "line";
  return row;
}
function file(label, accept, fn, max = 524288) {
  const input = add("input", "");
  input.hidden = true;
  input.type = "file";
  input.accept = accept;
  input.onchange = () => {
    const f = input.files[0];
    input.value = "";
    if (!f) return;
    const read = async () => {
      if (f.size > max) throw Error("File too large");
      await fn(new Uint8Array(await f.arrayBuffer()), f.name);
    };
    run(
      picker.dataset.view === "library" ? () => openGame(read, f.name) : read,
    );
  };
  const b = typeof label === "string" ? add("button", label) : label;
  b.onclick = () => input.click();
  return b;
}
function download(data, ext) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([data]));
  link.download = active.hash.slice(0, 10) + "-" + profile(game()).name + ext;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 15000);
}
function library() {
  dialog(active ? "Change game" : "Open game", "library");
  const entries = Object.entries(db.meta.library);
  if (active && !db.meta.library[active.hash])
    add("p", "Playing " + active.name);
  if (entries.length) add("h3", "My games");
  else add("p", "Games you open on this device appear here.");
  for (const [hash, { name }] of entries) {
    const row = line();
    const entry = button(
      name,
      async () => {
        void persistence();
        await openGame(
          async () => {
            if (!db.meta.library[hash])
              throw Error("Game removed. Open a local copy.");
            const rom = await db.required("rom/" + hash);
            if ((await identify(rom)) !== hash)
              throw Error("Remembered file is corrupt");
            await start({ rom, name });
          },
          name,
          hash,
        );
      },
      row,
    );
    add("small", hash.slice(0, 8), entry);
    button(
      "Remove",
      async () => {
        if (
          !confirm(
            "Forget " +
              name +
              " (" +
              hash.slice(0, 8) +
              ") and its automatic session? Saves and states stay on this device.",
          )
        )
          return;
        const m = structuredClone(db.meta);
        delete m.library[hash];
        const changes = [["rom/" + hash, null]];
        if (m.last?.hash === hash) {
          m.last = null;
          changes.push(["auto", null]);
        }
        await write(m, changes, "Remove", hash);
        if (pendingOpen?.hash === hash) {
          pendingOpen = null;
          say();
        }
        library();
      },
      row,
    );
  }
  const local = file(
    "Open local game…",
    ".gb,.gbc,.sgb",
    (rom, name) => {
      void persistence();
      return start({ rom, name, remember: true });
    },
    8388608,
  );
  local.className = "local";
  picker.append(local);
  local.focus({ preventScroll: true });
}
$("launch").onclick = $("open").onclick = library;
$("play").onclick = () =>
  run(async () => {
    const next = !playing;
    await flush(next);
    playing = next;
    if (!menu.open) canvas.focus({ preventScroll: true });
  });
$("reset").onclick = () => run(() => start({ reset: true }));
function retryOpen() {
  const attempt = pendingOpen;
  run(() => {
    if (!attempt || pendingOpen !== attempt || attempt.session !== active)
      throw Error("Game changed. Choose again.");
    return openGame(attempt.fn, attempt.name, attempt.hash);
  });
}
function retryCheckpoint() {
  run(async () => {
    const savingGame = !!db.meta && !!active;
    // A Save can fail while this retry is queued. Let write() clear only
    // the checkpoint warning and init() handle storage initialization.
    if (!db.meta) await init();
    else await flush();
    const result = savingGame ? "Checkpoint saved." : "Storage ready.";
    say(result + " Repeat any failed action.");
    (menu.open ? $("done") : canvas).focus({ preventScroll: true });
  });
}
$("tryOpen").onclick = retryOpen;
$("retry").onclick = () => (pendingOpen ? retryOpen() : retryCheckpoint());
$("retryCheckpoint").onclick = retryCheckpoint;
function profiles() {
  dialog("Save data");
  for (const p of game().profiles) {
    const row = line();
    const select = button(p.name, () => start({ select: p.id }), row);
    choice(select, p.id === game().selected);
    if (p.id === game().selected) {
      select.disabled = true;
    } else {
      const remove = button(
        "Remove",
        async () => {
          if (!confirm("Permanently delete save profile " + p.name + "?"))
            return;
          const m = structuredClone(db.meta),
            g = game(m);
          g.profiles = g.profiles.filter((item) => item.id !== p.id);
          await write(
            m,
            [["native/" + active.hash + "/" + p.id, null]],
            "Delete profile",
            p.id,
          );
          profiles();
        },
        row,
      );
      remove.disabled = !!p.states.length;
      if (remove.disabled) remove.title = "Remove attached states first";
    }
  }
  button("New save", () => start({ create: true }));
  button("Duplicate current", () => start({ create: core.save(now()) }));
  button("Export current save data", () =>
    download(core.save(now()), active.info[2] ? ".gbrtc" : ".sav"),
  );
  file("Import as new save…", ".sav,.gbrtc", (data) => start({ create: data }));
  add(
    "p",
    "Selecting a profile restarts the game. Remove attached states before deleting a profile.",
  );
}
$("profiles").onclick = profiles;
async function setTarget(id) {
  const m = structuredClone(db.meta),
    p = profile(game(m));
  // A queued click can outlive the entry even if the selection never changed.
  if (id !== null && !p.states.some((s) => s.id === id))
    throw Error("State removed. Check selection and retry.");
  p.target = id;
  await write(m, [], "Select state", id);
  picker.close();
}
function preview(data) {
  const c = document.createElement("canvas");
  c.width = data.length === 160 * 144 * 4 ? 160 : 256;
  c.height = data.length / (4 * c.width);
  c.getContext("2d").putImageData(
    new ImageData(new Uint8ClampedArray(data.buffer), c.width, c.height),
    0,
    0,
  );
  return c.toDataURL();
}
async function storeState(imported) {
  const meta = structuredClone(db.meta),
    p = profile(game(meta));
  const target = imported ? undefined : p.target;
  const id = target || uid();
  if (imported) {
    core.stage(active.rom, game().model, active.boot);
    core.restore(imported, true);
  }
  const image = preview(core.video(mode(active.info), !!imported));
  p.states = p.states.filter((s) => s.id !== id);
  // An overwrite can keep both the slot ID and the displayed timestamp.
  const state = { id, token: uid(), label: new Date().toLocaleString(), image };
  p.states.unshift(state);
  p.target = id;
  await write(
    meta,
    [["state/" + id, imported || core.snapshot()]],
    imported ? "Import state" : "Save",
    target,
  );
  if (imported) picker.close();
  else if (picker.open && picker.dataset.view === "states") {
    // The picker may have opened during this background write. Leave the
    // other rows, scroll position and file chooser intact.
    const old = $("state-" + id);
    const row = stateRow(p, state);
    if (old) {
      const focused = [...old.children].indexOf(document.activeElement);
      old.replaceWith(row);
      row.children[focused]?.focus({ preventScroll: true });
    } else {
      choice($("newState"), false);
      $("newState").after(row);
    }
  }
  say(imported ? "State imported" : "State saved");
}
function checkStateVersion(state) {
  const current = profile(game()).states.find((s) => s.id === state.id);
  if (!current || current.token !== state.token)
    throw Error("State changed. Check selection and retry.");
}
function stateRow(p, s) {
  const row = line();
  row.id = "state-" + s.id;
  const b = button(s.label, () => setTarget(s.id), row);
  choice(b, s.id === p.target);
  const img = new Image();
  img.src = s.image;
  img.alt = "";
  b.prepend(img);
  button(
    "Export",
    async () => {
      checkStateVersion(s);
      download(await db.required("state/" + s.id), ".gbstate");
    },
    row,
  );
  button(
    "Remove",
    async () => {
      checkStateVersion(s);
      if (
        !confirm("Delete the state saved " + s.label + " from " + p.name + "?")
      )
        return;
      const m = structuredClone(db.meta),
        q = profile(game(m));
      q.states = q.states.filter((item) => item.id !== s.id);
      if (q.target === s.id) q.target = null;
      await write(m, [["state/" + s.id, null]], "Delete state", s.id);
      states();
    },
    row,
  );
  return row;
}
function states() {
  dialog("Save states", "states");
  const p = profile(game());
  const create = button("New state", () => setTarget(null));
  create.id = "newState";
  choice(create, !p.target);
  for (const s of p.states) stateRow(p, s);
  file("Import state…", ".gbstate", storeState);
  add(
    "p",
    "Save replaces the selected entry. Loading or rewinding rolls back native progress. Duplicate your save data first.",
  );
}
$("states").onclick = states;
$("save").onclick = () => {
  void persistence();
  run(() => storeState(), true);
};
async function loadState() {
  const target = profile(game()).target;
  try {
    const bytes = await db.required("state/" + target);
    core.stage(active.rom, game().model, active.boot);
    core.restore(bytes, true);
    const meta = structuredClone(db.meta),
      changes = [];
    checkpoint(meta, changes, active, true);
    await write(meta, changes, "Load");
  } catch (e) {
    pendingLoad = { target, error: e, message: "Load failed. " + e.message };
    throw e;
  }
  core.commit();
  history.clear();
  pendingLoad = null;
  say("State loaded");
}
$("load").onclick = () => {
  const p = profile(game());
  const selected = p.states.find((s) => s.id === p.target);
  run(() => {
    checkStateVersion(selected);
    return loadState();
  });
};
$("retryLoad").onclick = () => {
  const attempt = pendingLoad;
  run(() => {
    if (!attempt || attempt !== pendingLoad)
      throw Error("State changed. Check selection and retry.");
    return loadState();
  });
};
function change(k, v) {
  settings[k] = v;
  sync();
  dirty = true;
  if (db.meta) run(flush, k === "muted" || k === "speed");
}
$("mute").onclick = () => change("muted", !settings.muted);
$("volume").oninput = (e) => {
  settings.volume = +e.target.value;
  settings.muted = false;
  sync();
  dirty = true;
};
$("volume").onchange = () => run(flush, true);
for (const id of ["scale", "filter"])
  $(id).onchange = (e) => change(id, e.target.value);
for (const value of [0.25, 0.5, 0.75, 1.5, 2, 3, 4, 8])
  $("speed").add(new Option(value + "×", value));
$("speed").onchange = (e) => change("speed", +e.target.value);
$("settings").onclick = () => {
  dialog("Settings", "settings");
  $("items").append($("preferences").content.cloneNode(true));
  $("items").prepend($("controls"));
  $("palette").value = settings.palette;
  $("palette").onchange = (e) => change("palette", e.target.value);
  $("border").checked = settings.border;
  $("border").onchange = (e) => change("border", e.target.checked);
  models.forEach((name, i) => {
    const o = new Option(name, i);
    o.disabled = active?.rom[323] === 192 && [1, 3, 4].includes(i);
    $("model").add(o);
  });
  $("model").value = active ? game().model : 0;
  $("model").onchange = (e) => {
    const model = +e.target.value;
    run(() => start({ model, reset: true }));
  };
  $("model").disabled = $("firmware").disabled = !active;
  $("clearBoot").disabled = !active?.boot;
  $("clearBoot").onclick = () =>
    run(() => start({ firmware: null, reset: true }));
  file(
    $("firmware"),
    ".bin,.rom,.gb",
    (firmware) => start({ firmware, reset: true }),
    2304,
  );
  $("bootInfo").textContent = active
    ? models[active.info[0]] +
      (active.boot ? " · Firmware SHA-256 " + active.bootId : " · Bootless")
    : "Open a game to select hardware.";
  $("storageInfo").textContent = storageStatus;
  $("persist").onclick = () => persistence(true);
};
picker.onclose = () => {
  if (!picker.open) $("togglePads").before($("controls"));
};
function immersive(on) {
  if (on === document.body.classList.contains("immersive")) return;
  document.body.classList.toggle("immersive", on);
  const label = on ? "Exit fullscreen" : "Fullscreen";
  $("full").ariaLabel = $("full").title = label;
  $("full").querySelector("span").textContent = on ? "Exit" : label;
  updateLayout();
  if (!menu.open && !picker.open) $("full").focus({ preventScroll: true });
  release();
}
$("full").onclick = async () => {
  if (document.fullscreenElement) await document.exitFullscreen();
  else if (document.body.classList.contains("immersive")) immersive(false);
  else {
    immersive(true);
    try {
      await document.documentElement.requestFullscreen?.();
    } catch {
      /* CSS fallback remains active */
    }
  }
};
document.onfullscreenchange = () => immersive(!!document.fullscreenElement);
addEventListener("keydown", (e) => {
  if (
    e.key === "Escape" &&
    !picker.open &&
    !menu.open &&
    document.body.classList.contains("immersive")
  ) {
    if (document.fullscreenElement) document.exitFullscreen();
    else immersive(false);
  }
});
for (const type of ["pointerdown", "keydown"])
  addEventListener(
    type,
    (e) => {
      sound.unlock();
      if (!e.repeat && running && canPlay() && wakeEnabled) wake(true);
    },
    true,
  );
function depart() {
  away ??= now();
  // Also retry cleanup if an earlier release failed while paused.
  if (!running) wake(false);
  release();
  sound.ctx?.suspend().catch(() => {});
  if (active) run(flush);
}
function returnToGame() {
  refreshWakePreference();
  if (active && away !== null && active.info[2]) {
    core.elapsed(Math.max(0, now() - away), false);
    dirty = true;
  }
  away = null;
  last = 0;
  sound.ctx?.resume().catch(() => {});
}
document.onvisibilitychange = () => {
  if (document.hidden) depart();
  else returnToGame();
};
addEventListener("pageshow", (e) => {
  if (e.persisted) returnToGame();
  else refreshWakePreference();
});
addEventListener("pagehide", depart);
addEventListener("blur", release);
setInterval(() => {
  if (
    !operation &&
    dirty &&
    db.meta &&
    !failures.has("Checkpoint") &&
    !document.hidden
  )
    run(flush, true);
}, 5000);
function loop(t) {
  requestAnimationFrame(loop);
  try {
    setRunning(step(t));
  } catch (error) {
    setRunning(false);
    throw error;
  }
}
function step(t) {
  if (!canPlay()) {
    last = 0;
    return false;
  }
  const elapsed = last ? Math.min(80, t - last) : 0;
  last = t;
  const { pads, back, fast } = input.sample(core.info()[3]);
  const next = back ? -1 : fast ? settings.speed : 1;
  if (next !== rate) {
    rate = next;
    debt = back ? 1 : 0;
    sound.stop();
  }
  if (!back && !playing) return false;
  const fps = (active.info[0] === 3 ? 4295454 : 4194304) / 70224;
  debt = Math.min(36, debt + (elapsed * fps * Math.abs(rate)) / 1000);
  // Between frames keep the last successful result. A held rewind button
  // alone doesn't mean the machine is moving through history.
  if (debt < 1) return running;
  let advanced = false;
  while (debt >= 1) {
    if (back) {
      const frames = history.pop(core, sound);
      if (!frames) {
        debt = 0;
        break;
      }
      debt -= frames;
    } else {
      sound.play(history.record(core, pads), rate);
      debt--;
    }
    advanced = true;
    dirty = true;
  }
  paint();
  return advanced;
}
async function init() {
  core ??= await machine();
  await db.open();
  Object.assign(settings, db.meta.settings);
  failures.clear();
  say();
  const entry = db.meta.last;
  if (entry && db.meta.library[entry.hash]) {
    const name = db.meta.library[entry.hash].name;
    await openGame(
      async () => {
        if (db.meta.last?.token !== entry.token)
          throw Error("Session changed. Choose the game again.");
        const rom = await db.required("rom/" + entry.hash);
        await start({ rom, name, resume: true });
      },
      name,
      entry.hash,
    );
  }
}
run(async () => {
  try {
    await init();
  } catch (e) {
    if (!db.meta) {
      failures.set("Init", {
        error: e,
        message: "Player or storage unavailable. " + e.message,
      });
    }
    throw e;
  }
});
requestAnimationFrame(loop);
if ("serviceWorker" in navigator)
  navigator.serviceWorker
    .register("./sw.js")
    .catch(() => say("Offline cache unavailable"));
