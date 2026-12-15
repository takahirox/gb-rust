export async function machine() {
  const {
    instance: { exports: api },
  } = await WebAssembly.instantiateStreaming(fetch("./gb.wasm"));
  function call(op, arg = 0, data, stage = false) {
    if (data) {
      const ptr = api.reserve(data.length);
      new Uint8Array(api.memory.buffer, ptr, data.length).set(data);
    }
    const len = api.command(op, arg, stage);
    const bytes = new Uint8Array(
      api.memory.buffer,
      api.output(),
      Math.abs(len),
    ).slice();
    if (len < 0) throw Error(new TextDecoder().decode(bytes));
    return bytes;
  }
  return {
    stage(rom, model, boot) {
      call(0, 0, boot || new Uint8Array());
      call(1, model, rom);
      return call(9, 0, null, true);
    },
    commit: () => call(2),
    frame: (pads) => new Int16Array(call(3, pads).buffer),
    video: (mode, stage) => call(4, mode, null, stage),
    save: (now, stage) => call(5, now, null, stage),
    native: (data, now) => call(6, now, data, true),
    snapshot: (stage) => call(7, 0, null, stage),
    restore: (data, stage) => call(8, 0, data, stage),
    info: () => call(9),
    elapsed: (s, stage = true) => call(10, s, null, stage),
  };
}
export class Sound {
  sources = new Set();
  end = 0;
  unlock() {
    if (!window.AudioContext) return;
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.gain = this.ctx.createGain();
      this.gain.connect(this.ctx.destination);
      this.volume(this.level ?? 1);
    }
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
  }
  volume(level) {
    this.level = level;
    if (this.gain) this.gain.gain.value = level;
  }
  stop() {
    for (const s of this.sources) s.stop();
    this.sources.clear();
    this.end = 0;
  }
  play(pcm, speed, reverse = false) {
    const ctx = this.ctx;
    if (
      ctx?.state !== "running" ||
      !pcm.length ||
      this.end - ctx.currentTime > 0.26
    )
      return;
    const n = pcm.length / 2,
      buf = ctx.createBuffer(2, n, 48000);
    for (let c = 0; c < 2; c++) {
      const a = buf.getChannelData(c);
      for (let i = 0; i < n; i++)
        a[i] = pcm[(reverse ? n - 1 - i : i) * 2 + c] / 32768;
    }
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.playbackRate.value = speed;
    s.connect(this.gain);
    this.sources.add(s);
    s.onended = () => this.sources.delete(s);
    this.end = Math.max(ctx.currentTime + 0.012, this.end);
    s.start(this.end);
    this.end += buf.duration / speed;
  }
}
export class History {
  limit = 64 * 1024 * 1024;
  constructor() {
    this.clear();
  }
  clear() {
    this.bytes = 0;
    this.groups = [];
  }
  record(core, pads) {
    let g = this.groups.at(-1);
    if (!g || g.audio.length === 8) {
      const state = core.snapshot();
      g = { state, audio: [] };
      this.groups.push(g);
      this.bytes += state.byteLength;
    }
    const pcm = core.frame(pads);
    g.audio.push(pcm);
    this.bytes += pcm.byteLength;
    while (this.bytes > this.limit) {
      const old = this.groups.shift();
      this.bytes -=
        old.state.byteLength + old.audio.reduce((n, a) => n + a.byteLength, 0);
    }
    return pcm;
  }
  pop(core, sound) {
    const g = this.groups.at(-1);
    if (!g) return 0;
    core.restore(g.state);
    this.groups.pop();
    this.bytes -= g.state.length;
    for (const pcm of g.audio.reverse()) {
      this.bytes -= pcm.byteLength;
      sound.play(pcm, 1, true);
    }
    return g.audio.length;
  }
}
