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
  function clear() {
    for (const [id, b] of pointers) {
      if (b.hasPointerCapture(id)) b.releasePointerCapture(id);
    }
    pointers.clear();
    held.clear();
    set("", 0);
  }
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
  for (const b of buttons) {
    const pad = +b.dataset.key < 16 ? b.parentElement : null;
    function move(e) {
      if (!enabled() || !b.hasPointerCapture(e.pointerId)) return;
      let value = +b.dataset.key;
      if (pad) {
        const r = pad.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5,
          y = (e.clientY - r.top) / r.height - 0.5;
        value =
          (x < -0.14 ? 2 : x > 0.14 ? 1 : 0) |
          (y < -0.14 ? 4 : y > 0.14 ? 8 : 0);
      }
      set(e.pointerId, value);
    }
    b.onpointerdown = (e) => {
      if (!enabled()) return;
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, b);
      move(e);
    };
    b.onpointermove = move;
    b.onpointerup =
      b.onpointercancel =
      b.onlostpointercapture =
        (e) => {
          pointers.delete(e.pointerId);
          set(e.pointerId, 0);
        };
    b.oncontextmenu = (e) => e.preventDefault();
    b.onkeydown = (e) => {
      if (enabled() && ["Space", "Enter"].includes(e.code)) {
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
