const keys = {
  ArrowRight: 1,
  ArrowLeft: 2,
  ArrowUp: 4,
  ArrowDown: 8,
  KeyX: 16,
  KeyZ: 32,
  ShiftLeft: 64,
  ShiftRight: 64,
  Enter: 128,
  KeyR: 256,
  KeyF: 512,
};
// Clockwise, starting on the positive X axis. Positive Y points down.
const sectors = [1, 9, 8, 10, 2, 6, 4, 5];
export function joystickMask(x, y, previous = 0) {
  if (Math.hypot(x, y) < (previous ? 8 : 12)) return 0;
  const angle = (Math.atan2(y, x) * 180) / Math.PI + 360;
  const delta = ((angle - 45 * sectors.indexOf(previous) + 540) % 360) - 180;
  if (previous && Math.abs(delta) <= 27.5) return previous;
  return sectors[Math.round(angle / 45) % 8];
}
function inside(r, e, margin = 0) {
  return (
    e.clientX >= r.left - margin &&
    e.clientX < r.right + margin &&
    e.clientY >= r.top - margin &&
    e.clientY < r.bottom + margin
  );
}
// Keep the previous region through 1 CSS pixel of edge jitter. The group
// bounds and a disabled pair's gap are always hard stops.
function faceMask({ rect, singles, pair }, e, previous) {
  const both = 16 | 32;
  if (!inside(rect, e)) return 0;
  if (pair && previous === both && inside(pair, e, 1)) return both;
  for (const { box, bits } of singles) {
    if (!pair && !inside(box, e)) continue;
    const radius = box.width / 2;
    const distance = Math.hypot(
      e.clientX - box.left - radius,
      e.clientY - box.top - radius,
    );
    if (distance <= radius + (previous === bits ? 1 : 0)) return bits;
  }
  return pair && inside(pair, e) ? both : 0;
}
export function controls(enabled) {
  const held = new Map();
  const pointers = new Map();
  const buttons = [...document.querySelectorAll("[data-key]")];
  let shown = 0;
  function pressed(mask) {
    if (shown === mask) return;
    shown = mask;
    for (const b of buttons) {
      const down = !!(mask & +b.dataset.key);
      b.classList.toggle("pressed", down);
      if (b.hasAttribute("aria-pressed") && b.ariaPressed !== String(down))
        b.ariaPressed = String(down);
    }
  }
  function set(id, bits) {
    if (bits) held.set(id, bits);
    else held.delete(id);
    let mask = 0;
    for (const n of held.values()) mask |= n;
    pressed(mask);
  }
  // Delegate to the player so controls moved into More regain native behavior.
  const player = document.getElementById("player");
  function preventGameplayDefault(e) {
    // selectstart can originate on a text node.
    const target =
      e.target instanceof Element ? e.target : e.target.parentElement;
    if (
      !target.closest(
        "#library, #notice, #toast, dialog, #guide, input, textarea, select, [contenteditable]",
      )
    )
      e.preventDefault();
  }
  for (const type of ["selectstart", "dragstart", "contextmenu"])
    player.addEventListener(type, preventGameplayDefault);

  const pad = document.getElementById("directions");
  const face = document.getElementById("actions");
  const pair = document.getElementById("pair");
  const slide = document.getElementById("slide");
  const singles = buttons.filter((b) => face.contains(b));
  let stick;
  const contacts = new Map();
  // Chromium can retarget wide touches to a nearby button. Let each
  // group own its entire surface, including the gaps between buttons.
  const action = (e) =>
    e.target.closest?.("#directions,#actions") ||
    e.target.closest?.("button,select,input,canvas,a,label");
  function resetStick() {
    stick = null;
    pad.classList.remove("engaged");
    for (const name of ["cx", "cy", "dx", "dy"])
      pad.style.removeProperty("--" + name);
  }
  function end(id) {
    if (stick?.id === id) resetStick();
    pointers.delete(id);
    set(id, 0);
  }
  function clear() {
    contacts.clear();
    for (const [id, { node }] of pointers) {
      if (node.hasPointerCapture(id)) node.releasePointerCapture(id);
    }
    resetStick();
    pointers.clear();
    held.clear();
    set("", 0);
  }
  // A change of safe edges can translate every button without resizing it.
  function valid(node, r) {
    const next = node.getBoundingClientRect();
    return ["x", "y", "width", "height"].every((k) => r[k] === next[k]);
  }
  function checkGeometry() {
    for (const [id, { node, rect }] of pointers) {
      // Releasing pending capture before gotpointercapture may issue no
      // lostpointercapture event at all.
      if (!node.hasPointerCapture(id)) end(id);
      else if (!valid(node, rect)) {
        clear();
        break;
      }
    }
  }
  // Give Chromium a clickable target even in the neutral margins.
  for (const group of [pad, face])
    group.parentElement.onclick = (e) => e.preventDefault();
  function reject(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  function landingAt(
    point,
    target = document.elementFromPoint(point.clientX, point.clientY),
  ) {
    const area = target?.closest?.(".landing");
    if (area && inside(area.getBoundingClientRect(), point))
      return area.firstElementChild;
  }
  // Chromium uses the original target's touch-action even after capture.
  // A wide touch can be sent to the picture or a nearby tool. Suppress
  // panning only when the contact actually started in a landing area.
  player.addEventListener(
    "touchstart",
    (e) => {
      if (!e.cancelable || e.target.closest(".landing")) return;
      for (const touch of e.changedTouches)
        if (landingAt(touch)) return e.preventDefault();
    },
    { passive: false },
  );
  addEventListener(
    "pointerdown",
    (e) => {
      const touch = e.pointerType === "touch";
      if (touch) {
        contacts.delete(e.pointerId);
        // A second finger can suppress the first finger's click, even if
        // the second finger lifts before the first one.
        if (!e.isPrimary)
          for (const contact of contacts.values()) contact.multitouch = true;
      }
      // Route before rejecting retargeted touches. A wide contact can land
      // in the neutral margin yet be dispatched to a nearby tool or vice versa.
      const group = touch ? landingAt(e) : landingAt(e, e.target);
      // No gameplay contact should authorize a compatibility click.
      if (group) return down(e, group);
      if (!touch) return;
      const node = action(e);
      if (!node) {
        // Preserve a deliberate tap on the library dialog backdrop.
        if (e.target.id === "picker") contacts.set(e.pointerId, { node: null });
        return;
      }
      const rect = node.getBoundingClientRect();
      if (!inside(rect, e)) return reject(e);
      const captureTool = node.matches("#save,#load,#more,#full");
      if (captureTool) node.setPointerCapture(e.pointerId);
      contacts.set(e.pointerId, {
        node,
        rect,
        captureTool,
        multitouch: !e.isPrimary,
      });
    },
    true,
  );
  // Pending capture can be revoked without a lostpointercapture event.
  function activeContact(e) {
    const contact = contacts.get(e.pointerId);
    if (contact?.captureTool && !contact.node.hasPointerCapture(e.pointerId)) {
      contacts.delete(e.pointerId);
      return;
    }
    return contact;
  }
  addEventListener(
    "pointermove",
    (e) => {
      const contact = activeContact(e);
      if (contact?.rect && !inside(contact.rect, e))
        contacts.delete(e.pointerId);
    },
    true,
  );
  addEventListener("pointercancel", (e) => contacts.delete(e.pointerId), true);
  addEventListener(
    "lostpointercapture",
    (e) => {
      if (contacts.get(e.pointerId)?.captureTool) contacts.delete(e.pointerId);
    },
    true,
  );
  addEventListener(
    "pointerup",
    (e) => {
      const contact = activeContact(e);
      if (!contact) return;
      const { node, rect } = contact;
      if (node) {
        if (!inside(rect, e) || !valid(node, rect))
          return contacts.delete(e.pointerId);
        if (contact.multitouch && contact.captureTool) {
          // Consume the contact first so any native click is rejected below.
          contacts.delete(e.pointerId);
          return node.click();
        }
        // Normal implicit release after pointerup precedes the native click.
        contact.captureTool = false;
      }
      // Drop contacts that produce no compatibility click.
      setTimeout(() => {
        if (contacts.get(e.pointerId) === contact) contacts.delete(e.pointerId);
      }, 800);
    },
    true,
  );
  addEventListener(
    "click",
    (e) => {
      if (e.pointerType !== "touch") return;
      const contact = contacts.get(e.pointerId);
      contacts.delete(e.pointerId);
      if (contact && !contact.node && e.target.id === "picker") return;
      if (
        !contact?.node ||
        contact.node !== action(e) ||
        !inside(contact.rect, e) ||
        !valid(contact.node, contact.rect)
      )
        return reject(e);
      // Chromium forwards a label tap with the same, now consumed, touch
      // ID. Activate its checkbox once, only after validating the label.
      if (
        contact.node.matches("#controls label") &&
        contact.node.control?.type === "checkbox"
      ) {
        e.preventDefault();
        contact.node.control.click();
      }
    },
    true,
  );
  addEventListener("keydown", (e) => {
    if (e.code === "Tab" && e.shiftKey) {
      // Shift may already be holding Select when keyboard navigation starts.
      set("ShiftLeft", 0);
      set("ShiftRight", 0);
      return;
    }
    if (
      !enabled() ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey ||
      e.target.closest?.(
        "dialog,input,select,textarea,#status,[contenteditable]",
      ) ||
      (["Enter", "ShiftLeft", "ShiftRight"].includes(e.code) &&
        e.target.closest?.("button,a"))
    )
      return;
    if (keys[e.code]) {
      e.preventDefault();
      if (!e.repeat) set(e.code, keys[e.code]);
    }
  });
  addEventListener("keyup", (e) => set(e.code, 0));
  function move(e) {
    const id = e.pointerId,
      owner = pointers.get(id);
    if (!owner || !enabled()) return;
    if (!owner.node.hasPointerCapture(id)) return end(id);
    if (!valid(owner.node, owner.rect)) return clear();
    if (owner.node === face) {
      if (slide.checked) set(id, faceMask(owner, e, held.get(id)));
      return;
    }
    if (owner.node !== pad) return;
    const { x, y, width: w, height: h } = owner.rect;
    const px = e.clientX - x,
      py = e.clientY - y;
    if (stick?.id === id) {
      // Clamp the artwork independently of the floating stick's true origin.
      const clamp = (v) => Math.max(0.18 * w, Math.min(0.82 * w, v));
      // A fixed stick owns the contact immediately but only starts steering
      // on entry. After that the thumb is free to leave the pad.
      if (!stick.engaged) {
        if (!stick.floating && !inside(owner.rect, e)) return;
        stick.engaged = true;
        stick.cx = clamp(stick.x);
        stick.cy = clamp(stick.y);
        pad.style.setProperty("--cx", stick.cx + "px");
        pad.style.setProperty("--cy", stick.cy + "px");
        pad.classList.add("engaged");
      }
      const dx = px - stick.x,
        dy = py - stick.y;
      const scale = Math.min(1, w / 4 / Math.hypot(dx, dy));
      const { cx, cy } = stick;
      pad.style.setProperty("--dx", clamp(cx + dx * scale) - cx + "px");
      pad.style.setProperty("--dy", clamp(cy + dy * scale) - cy + "px");
      set(id, joystickMask(dx, dy, held.get(id)));
    } else {
      if (!inside(owner.rect, e)) return set(id, 0);
      set(
        id,
        (px < 0.36 * w ? 2 : px > 0.64 * w ? 1 : 0) |
          (py < 0.36 * h ? 4 : py > 0.64 * h ? 8 : 0),
      );
    }
  }
  function down(e, node) {
    if (!enabled() || (node === pad && stick)) return;
    const rect = node.getBoundingClientRect(),
      id = e.pointerId;
    if (node !== face && node !== pad && !inside(rect, e)) return;
    e.preventDefault();
    const owner = { node, rect };
    let bits;
    if (node === face) {
      owner.singles = singles.map((button) => ({
        box: button.getBoundingClientRect(),
        bits: +button.dataset.key,
      }));
      owner.pair = pair.hidden ? null : pair.getBoundingClientRect();
      bits = faceMask(owner, e);
      if (!slide.checked && !bits) return;
    }
    node.setPointerCapture(id);
    pointers.set(id, owner);
    if (node === face) return set(id, bits);
    if (node !== pad) return set(id, +node.dataset.key);
    if (pad.dataset.input !== "dpad") {
      const floating = pad.dataset.input === "floating";
      const x = floating ? e.clientX - rect.x : rect.width / 2;
      const y = floating ? e.clientY - rect.y : rect.height / 2;
      stick = { id, x, y, floating, engaged: false };
    }
    move(e);
  }
  for (const node of [
    pad,
    face,
    ...buttons.filter((b) => !pad.contains(b) && !face.contains(b)),
  ]) {
    if (node !== pad && node !== face)
      node.onpointerdown = (e) => down(e, node);
    node.onpointermove = move;
    node.onpointerup =
      node.onpointercancel =
      node.onlostpointercapture =
        (e) => {
          if (pointers.get(e.pointerId)?.node === node) end(e.pointerId);
        };
  }
  for (const b of buttons) {
    b.onkeydown = (e) => {
      if (!e.repeat && enabled() && ["Space", "Enter"].includes(e.code)) {
        e.preventDefault();
        set(e.code, +b.dataset.key);
      }
    };
  }
  addEventListener("blur", clear);
  screen.orientation?.addEventListener("change", clear);
  addEventListener("gamepaddisconnected", clear);
  let rumbling = false;
  return {
    clear,
    sample(rumble) {
      checkGeometry();
      let mask = 0;
      for (const n of held.values()) mask |= n;
      let pads = mask & 255,
        back = mask & 256,
        fast = mask & 512;
      const devices = Array.from(navigator.getGamepads?.() || []).filter(
        (g) => g?.connected && g.mapping === "standard",
      );
      if (!document.hasFocus()) devices.length = 0;
      for (const [i, g] of devices.slice(0, 4).entries()) {
        let bits = 0;
        for (const [n, index] of [15, 14, 12, 13, 1, 0, 8, 9].entries())
          if (g.buttons[index]?.pressed) bits |= 1 << n;
        const [x, y] = g.axes;
        bits |=
          (x < -0.5 ? 2 : x > 0.5 ? 1 : 0) | (y < -0.5 ? 4 : y > 0.5 ? 8 : 0);
        pads |= bits << (8 * i);
        if (!i) {
          back ||= g.buttons[4]?.pressed;
          fast ||= g.buttons[5]?.pressed;
          if (rumble && !rumbling)
            g.vibrationActuator
              ?.playEffect?.("dual-rumble", {
                duration: 160,
                strongMagnitude: 0.5,
                weakMagnitude: 0.5,
              })
              ?.catch(() => {});
        }
      }
      pressed((pads & 255) | (back ? 256 : 0) | (fast ? 512 : 0));
      rumbling = rumble;
      return { pads, back: !!back, fast: !!fast };
    },
  };
}
