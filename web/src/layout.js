// Each row has 44px targets and 4px gaps. Plan the two stacks separately:
// the face buttons leave more vertical space than the directional surface.
function budget(rack) {
  const { width, height } = rack.getBoundingClientRect();
  return { width, rows: Math.floor((height + 4) / 48) };
}

function saves({ width: w, rows: n }) {
  const rows = [];
  const quick = w >= 92 ? [["save", "load"]] : [["save"], ["load"]];
  if (n < quick.length) return rows;
  n -= quick.length;
  if (!n && w >= 174) quick[0].push("states");
  if (n) {
    const targets = ["states"];
    if (w >= 158) targets.push("profiles");
    else if (n >= 2) rows.push(["profiles"]);
    rows.push(targets);
  }
  if (n > rows.length && w >= 106) rows.unshift(["play", "reset"]);
  else if (w >= 148 && !quick[0].includes("states")) quick[0].unshift("play");
  else if (w >= 134 && rows[0]?.length === 1) rows[0].push("play");
  return [...rows, ...quick];
}

function playback({ width: w, rows: n }) {
  if (w < 100) {
    const rows = [["more"], ["full"]];
    if (n >= 5) rows.push(["mute"]);
    if (n >= 7) rows.push(["volume"]);
    if (n >= 6) rows.push(["speed"]);
    return [...rows, ["back"], ["fast"]];
  }
  const nav = ["more", "full"],
    holds = ["back", "fast"],
    rows = [nav];
  if (w >= 158) holds.push("speed");
  if (n >= 3) rows.push(["mute", "volume"]);
  else if (w >= 148) {
    nav.splice(1, 0, "mute");
    if (w >= 200) nav.splice(2, 0, "volume");
  }
  if (w < 158 && n >= 4) rows.push(["speed"]);
  else if (w >= 148 && w < 158 && n === 3) {
    nav.splice(1, 0, "mute");
    rows[1] = ["volume", "speed"];
  }
  return [...rows, holds];
}

export function layout($, release) {
  const compact = matchMedia(
    "(max-width: 850px), (pointer: coarse), (max-height: 540px)",
  );
  const player = $("player"),
    menu = $("menu"),
    more = $("more"),
    picker = $("picker");
  const tools = [
    "play",
    "reset",
    "states",
    "profiles",
    "save",
    "load",
    "mute",
    "volume",
    "speed",
  ];
  const ids = [
    ...tools,
    "back",
    "fast",
    "full",
    "display",
    "notice",
    "settings",
    "open",
  ];
  // Anchors preserve the original desktop tab order across rotations.
  const home = new Map();
  for (const id of ids) {
    const marker = document.createComment(id);
    $(id).before(marker);
    home.set(id, marker);
  }
  function restore(id) {
    const marker = home.get(id);
    if (marker.nextSibling !== $(id)) marker.after($(id));
  }
  function place(id, parent) {
    if ($(id).parentElement !== parent) parent.append($(id));
  }
  function render(rack, rows) {
    for (const [i, row] of rows.entries()) {
      if (!rack.children[i]) rack.append(document.createElement("div"));
      const line = rack.children[i];
      for (const [j, id] of row.entries())
        if (line.children[j] !== $(id))
          line.insertBefore($(id), line.children[j] || null);
    }
    // The rack distributes leftover height evenly around its rows. Include
    // the 4px flex gap, stopping at the last occupied row even on short phones.
    const last = rack.children[rows.length - 1];
    const bounds = rack.getBoundingClientRect();
    const bottom = last ? last.getBoundingClientRect().bottom : bounds.top;
    rack.nextElementSibling.style.setProperty(
      "--clearance",
      Math.max(0, bounds.bottom + 4 - bottom) + "px",
    );
  }
  let previous = "";
  function fallbackFocus() {
    if (menu.open) return $("done");
    if (compact.matches) return more;
    return $("full").disabled ? $("open") : $("full");
  }
  // Native dialog focus restoration can fail if the opener moved into a
  // closed menu or out of a still-modal one while the picker was open.
  picker.addEventListener("close", () => {
    const focus = document.activeElement;
    if (!picker.open && (focus === document.body || picker.contains(focus)))
      fallbackFocus().focus({ preventScroll: true });
  });
  function update() {
    const mobile = compact.matches,
      full = document.body.classList.contains("immersive");
    const { width, height, x, y } = $("bounds").getBoundingClientRect();
    const hidden = player.classList.contains("padsOff");
    const ratio = Number(player.style.getPropertyValue("--ratio")) || 160 / 144;
    const key = [
      mobile,
      full,
      width,
      height,
      x,
      y,
      ratio,
      $("scale").value,
      hidden,
      // Loading the first game fills the save rows and changes their clearance.
      $("save").hidden,
      menu.open,
    ].join();
    if (previous === key) return;
    previous = key;
    const focus = document.activeElement;
    release();
    document.body.classList.toggle("mobile", mobile);
    if (!mobile) {
      if (menu.open) menu.close();
      for (const id of ids) restore(id);
      if (full) $("extras").append($("profiles"), $("settings"));
    } else {
      // Remove the desktop notice grid area before measuring. Leaving it
      // here would create an implicit column on the first compact layout.
      place("notice", $("feedback"));
      const landscape = width > height;
      player.classList.toggle("landscape", landscape);
      const tight = landscape && width < 500;
      player.classList.toggle("tight", tight);
      const gutter = hidden ? (height >= 192 ? 86 : 108) : tight ? 132 : 140;
      const video = landscape
        ? Math.min(height * ratio, width - 2 * gutter)
        : Math.min(
            width,
            Math.max(72, height - (hidden ? 108 : 244)) * ratio,
            full || $("scale").value === "Fit"
              ? Infinity
              : parseFloat(
                  getComputedStyle(player).getPropertyValue("--width"),
                ) || width,
          );
      const videoWidth = Math.max(1, video);
      const available = landscape ? height : height - videoWidth / ratio;
      player.classList.toggle("short", available < 220);
      const sideWidth = landscape ? (width - videoWidth) / 2 : width / 2;
      // At 240px, 132 + 44 + 44 leaves 20 for edges and gaps.
      const gap = available < 252 ? 12 : available < 300 ? 16 : 24;
      // Reserve one quick row even on short phones, two or three as soon
      // as they fit. Spend the remaining height on the D-pad.
      const room = available - 44 - gap - 8;
      const rows = Math.max(0, Math.min(3, Math.floor((room - 132 + 4) / 48)));
      // The right side must also fit navigation and both holds, even
      // below the height at which Save and Load move into the menu.
      const faceLimit = room - 92 - (available < 220 ? 0 : 12);
      const size = Math.max(
        132,
        Math.min(
          180,
          sideWidth - 8,
          room - Math.max(0, rows * 48 - 4),
          3 * faceLimit,
        ),
      );
      for (const [name, value] of Object.entries({
        video: videoWidth,
        space: gap,
        key: size / 3,
        deck: available,
      }))
        player.style.setProperty("--mobile-" + name, value + "px");
      const left = saves(budget($("saves"))),
        right = playback(budget($("quick")));
      const direct = new Set([...left.flat(), ...right.flat()]);
      for (const id of tools) {
        if (direct.has(id)) continue;
        const slot =
          id === "speed"
            ? "rateOption"
            : id === "volume"
              ? "volumeOption"
              : "overflow";
        place(id, $(slot));
      }
      render($("saves"), left);
      render($("quick"), right);
      place("display", $("video"));
      for (const id of ["settings", "open"]) {
        if (menu.open) place(id, $("management"));
        else restore(id);
      }
    }
    if (picker.open) return;
    if (
      focus !== document.body &&
      (document.activeElement !== focus || !focus.getClientRects().length)
    ) {
      const visible =
        focus.getClientRects().length && (!menu.open || menu.contains(focus));
      (visible ? focus : fallbackFocus()).focus({ preventScroll: true });
    }
  }
  more.onclick = () => {
    menu.returnValue = "";
    menu.showModal();
    update();
    $("options").scrollTop = 0;
    ($("notice").querySelector("button:not([hidden])") || $("done")).focus();
  };
  $("done").onclick = () => menu.close();
  menu.onclose = () => {
    update();
    if (!picker.open && compact.matches && menu.returnValue !== "game")
      more.focus({ preventScroll: true });
  };
  compact.addEventListener("change", update);
  addEventListener("resize", update);
  new ResizeObserver(update).observe($("bounds"));
  return update;
}
