// Call on playback transitions or a fresh user gesture, never on a timer.
export function screenWakeLock(report) {
  let api;
  try {
    if (
      window.isSecureContext &&
      typeof navigator.wakeLock?.request === "function"
    )
      api = navigator.wakeLock;
  } catch {
    // Access to the API itself can be restricted.
  }
  let sentinel = null,
    wanted = false,
    busy = false,
    generation = 0,
    unavailable = !api;

  function status() {
    report({ held: !!sentinel, unavailable, wanted });
  }
  status();

  function released(event) {
    if (event.target !== sentinel) return;
    sentinel = null;
    // A revocation is not a reason to immediately request another lock.
    unavailable = wanted && !busy;
    status();
  }

  return async function update(next) {
    const changed = wanted !== next;
    wanted = next;
    if (changed) generation++;
    if (busy) return;
    if (!api || wanted === !!sentinel) {
      if (sentinel) unavailable = false;
      if (changed) status();
      return;
    }
    busy = true;
    const start = generation;
    if (wanted) {
      try {
        const lock = await api.request("screen");
        unavailable = lock.released;
        if (!lock.released) {
          sentinel = lock;
          lock.addEventListener("release", released, { once: true });
        }
      } catch {
        unavailable = true;
      }
    }
    // Even a quick pause/resume invalidates an outstanding request. Finish
    // releasing the old sentinel before starting a new generation.
    if (sentinel && (!wanted || start !== generation)) {
      const lock = sentinel;
      // Retry a transient release failure once. Track a persistent failure
      // so we can try cleanup again without acquiring a duplicate.
      for (let attempt = 0; sentinel && attempt < 2; attempt++) {
        try {
          await lock.release();
          sentinel = null;
        } catch {
          if (lock.released) sentinel = null;
        }
      }
      unavailable = !!sentinel && !wanted;
    }
    busy = false;
    status();
    if (start !== generation && wanted !== !!sentinel) return update(wanted);
  };
}
