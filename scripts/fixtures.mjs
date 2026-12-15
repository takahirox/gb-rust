// Original SM83 program. Collect the star by pressing A within eight pixels.
// Battery bytes are X, Y, target X and score. No boot firmware or logo data.
import fs from "node:fs";
import { createHash } from "node:crypto";
fs.mkdirSync("target/fixtures", { recursive: true });
function game(name, color, sgb, type, ram, size = 0) {
  const rom = Buffer.alloc(32768 << size);
  let pc = 0x150;
  function emit(...data) {
    rom.set(data, pc);
    pc += data.length;
  }
  const pos = type === 0 || type === 6 ? 0xc000 : 0xa000;
  const ld = (addr, v) => emit(0x3e, v, 0xea, addr & 255, addr >> 8);
  const read = (addr) => emit(0xfa, addr & 255, addr >> 8);
  const write = (addr) => emit(0xea, addr & 255, addr >> 8);
  function skip(code, body) {
    emit(code, 0);
    const offset = pc - 1;
    body();
    if (pc - offset > 128) throw Error("branch");
    rom[offset] = pc - offset - 1;
  }
  const io = (i, v) => emit(0x3e, v, 0xe0, i);
  rom.set([0xc3, 0x50, 1], 256);
  rom.write("STAR TRAIL", 308);
  rom[323] = color;
  if (sgb) {
    rom.write("00", 0x144);
    rom[0x14b] = 0x33;
  }
  rom[326] = sgb ? 3 : 0;
  rom[327] = type;
  rom[328] = size;
  rom[329] = ram;
  rom[333] = rom.subarray(308, 333).reduce((a, b) => a - b - 1, 0);
  emit(0xf3, 0x31, 0xfe, 0xff);
  io(64, 0);
  ld(0, 10);
  if (sgb) {
    function packet(cmd, ...args) {
      io(0, 0);
      io(0, 48);
      for (const v of [
        cmd * 8 + 1,
        ...args,
        ...Array(15 - args.length).fill(0),
      ])
        for (let i = 0; i < 8; i++) {
          io(0, v & (1 << i) ? 16 : 32);
          io(0, 48);
        }
      io(0, 32);
      io(0, 48);
    }
    // Send the data through the tile map, with identity shade mapping.
    function transfer(cmd) {
      io(64, 0x91);
      packet(cmd, 0);
      for (let frame = 0; frame < 2; frame++) {
        emit(0xf0, 68, 0xfe, 144, 0x20, 0xfa);
        emit(0xf0, 68, 0xfe, 144, 0x28, 0xfa);
      }
      io(64, 0);
    }
    packet(23, 2);
    io(71, 0xe4);
    for (let i = 0; i < 256; i++)
      ld(0x9800 + Math.floor(i / 20) * 32 + (i % 20), i);
    for (let y = 0; y < 8; y++) {
      ld(0x8000 + y * 2, 0xff);
      ld(0x8001 + y * 2, 0x81 >> y % 4);
    }
    transfer(19);
    for (let i = 0; i < 16; i++) ld(0x8000 + i, 0);
    // Keep patterned tile 0 outside the game and use transparent tile 1 inside.
    for (let y = 5; y < 23; y++)
      for (let x = 6; x < 26; x++) ld(0x8000 + 2 * (y * 32 + x), 1);
    ld(0x8802, 0x0c);
    ld(0x8803, 0x31);
    ld(0x8806, 0xf3);
    ld(0x8807, 0x41);
    transfer(20);
    for (let i = 0; i < 256; i++)
      ld(0x9800 + Math.floor(i / 20) * 32 + (i % 20), 0);
    ld(0x8802, 0);
    ld(0x8803, 0);
    ld(0x8806, 0);
    ld(0x8807, 0);
    packet(
      0,
      0xf8,
      0x6f,
      0x6e,
      0x56,
      0xe3,
      0x26,
      0x85,
      0x14,
      0x9e,
      0x6b,
      0x1f,
      0x02,
      0x2e,
      0x10,
    );
    packet(4, 1, 7, 5, 9, 0, 19, 17);
    packet(23, 0);
    packet(17, 1);
  }
  if (color) {
    // Only access palette RAM when booted on a color machine.
    emit(0xf0, 79, 0xfe, 255);
    skip(0x28, () => {
      for (const port of [104, 106]) {
        io(port, 128);
        for (const b of port === 104
          ? [0x05, 0x21, 0x49, 0x39, 0x90, 0x62, 0xff, 0x7f]
          : [0, 0, 0xff, 0x7f, 0x9f, 0x16, 0x16, 0x76])
          io(port + 1, b);
      }
    });
  }
  const tiles = [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 16, 0, 0, 0, 0],
    [24, 60, 126, 219, 255, 102, 36, 66],
    [8, 8, 28, 127, 62, 28, 54, 34],
    [126, 129, 129, 129, 129, 129, 129, 126],
    [0, 24, 24, 126, 126, 24, 24, 0],
  ];
  emit(0x21, 0, 128);
  for (const [i, rows] of tiles.entries())
    for (let j = 0; j < 8; j++) {
      const row = rows[j];
      emit(
        0x3e,
        i === 3 && j !== 3 ? 0 : row,
        0x22,
        0x3e,
        i === 2 && j === 3 ? 0 : i > 1 ? row : 0,
        0x22,
      );
    }
  for (let y = 0; y < 18; y++)
    for (let x = 0; x < 20; x++) {
      const edge = x === 0 || x === 19 || y === 0 || y === 17;
      if (edge || (x * 11 + y * 7) % 5 === 0)
        ld(0x9800 + y * 32 + x, edge ? 4 : (x * y) % 13 ? 1 : 5);
    }
  io(71, 228);
  io(72, 228);
  io(38, 128);
  io(36, 119);
  io(37, 34);
  io(22, 128);
  io(23, 0x83);
  io(24, 0x60);
  io(25, 0x86);
  read(pos + 0);
  emit(0xfe, 16);
  skip(0x30, () => {
    ld(pos + 0, 68);
    ld(pos + 1, 80);
    ld(pos + 2, 96);
    ld(pos + 3, 0);
  });
  if (type === 6) {
    read(0xa003);
    emit(0xe6, 15);
    write(pos + 3);
  }
  read(pos + 3);
  emit(0xe6, 15, 0x3c, 0x47, 0x21, 2, 0x98, 0x3e, 3, 0x22, 0x05, 0x20, 0xfc);
  ld(0xfe02, 2);
  ld(0xfe04, 80);
  ld(0xfe06, 3);
  io(64, 147);
  const loop = pc;
  emit(0xf0, 68, 0xfe, 144, 0x20, 0xfa);
  io(0, 32);
  emit(0xf0, 0, 0x47);
  for (let d = 0; d < 4; d++) {
    emit(0xcb, 0x40 + d * 8);
    skip(0x20, () => {
      const addr = pos + (d >> 1);
      const dec = d === 1 || d === 2;
      read(addr);
      emit(0xfe, [152, 16, 24, 144][d]);
      skip(0x28, () => {
        emit(dec ? 0x3d : 0x3c);
        write(addr);
      });
    });
  }
  io(0, 16);
  emit(0xf0, 0, 0xcb, 0x47);
  skip(0x20, () => {
    io(24, 0xe0);
    io(25, 0x86);
    read(pos + 0);
    emit(0x47);
    read(pos + 2);
    emit(0x90, 0xc6, 8, 0xfe, 17);
    skip(0x30, () => {
      read(pos + 1);
      emit(0xd6, 72, 0xfe, 17);
      skip(0x30, () => {
        read(pos + 2);
        emit(0xc6, 37, 0xe6, 127, 0xc6, 16);
        write(pos + 2);
        emit(0x21, 3, pos >> 8, 0x34);
        if (type === 6) {
          read(pos + 3);
          write(0xa003);
        }
      });
    });
  });
  if (sgb) {
    io(0, 48);
    io(0, 16);
    io(0, 48);
  }
  read(pos + 0);
  write(0xfe01);
  read(pos + 1);
  write(0xfe00);
  read(pos + 2);
  write(0xfe05);
  read(pos + 3);
  emit(0xe6, 15, 0xc6, 2, 0x6f, 0x26, 152, 0x36, 3);
  emit(0xf0, 68, 0xfe, 144, 0x28, 0xfa, 0xc3, loop & 255, loop >> 8);
  if (pc > 16384) throw Error("too large");
  if (name === "multi") rom.copy(rom, 0x40100, 0x100, 0x150);
  fs.writeFileSync("target/fixtures/" + name + ".gb", rom);
  console.log(name, createHash("sha256").update(rom).digest("hex"));
}
game("dmg", 0, false, 3, 2);
game("color", 192, false, 27, 2);
game("dual", 128, false, 16, 2);
game("super", 0, true, 9, 2);
for (const [name, t, r, s] of [
  ["plain", 0, 0, 0],
  ["multi", 3, 2, 5],
  ["mbc2", 6, 0, 2],
  ["mbc30", 16, 5, 2],
  ["rumble", 30, 2, 1],
  ["huc1", 255, 2, 1],
])
  game(name, 0, false, t, r, s);
// Independent diagnostic. Bank 3 has a marker, then a board-specific
// register test runs, followed by an actual timed serial exchange.
for (const [name, type, ram] of [
  ["one", 3, 3],
  ["two", 6, 0],
  ["clock", 16, 2],
  ["five", 30, 3],
  ["tilt", 34, 0],
  ["huc", 255, 3],
]) {
  const rom = Buffer.alloc(65536);
  rom.set([0xc3, 0x50, 1], 256);
  rom.write("BOARD CHECK", 308);
  rom.set([type, 1, ram], 327);
  rom[333] = rom.subarray(308, 333).reduce((n, v) => n - v - 1, 0);
  rom[0xc000] = 0x6b;
  let pc = 336;
  const emit = (...ops) => {
    rom.set(ops, pc);
    pc += ops.length;
  };
  const store = (addr, value) => emit(0x3e, value, 0xea, addr & 255, addr >> 8);
  const check = (addr, value) =>
    emit(0xfa, addr & 255, addr >> 8, 0xfe, value, 0x20, 0xfe);
  store(0, 10);
  store(0x2100, 3);
  check(0x4000, 0x6b);
  if (type === 34) {
    store(0x4000, 64);
    store(0xa000, 85);
    store(0xa010, 170);
    check(0xa020, 0xd0);
    const bit = (b) => {
      store(0xa080, 128 | (b * 2));
      store(0xa080, 192 | (b * 2));
    };
    const command = (value) => {
      store(0xa080, 0);
      bit(1);
      for (let i = 9; i >= 0; i--) bit((value >> i) & 1);
    };
    command(192);
    command(257);
    for (let i = 15; i >= 0; i--) bit((0x4512 >> i) & 1);
  } else {
    store(0xa000, 0x25);
    check(0xa000, type === 6 ? 245 : 37);
    if (type === 16) {
      store(0x4000, 8);
      store(0xa000, 58);
      store(0x6000, 0);
      store(0x6000, 1);
      check(0xa000, 58);
    } else if (type !== 6) {
      if (type === 3) store(0x6000, 1);
      store(0x4000, type === 30 ? 9 : 1);
      store(0xa000, 77);
      store(0x4000, 0);
      check(0xa000, 37);
    }
  }
  for (const b of [79, 75]) {
    store(0xff01, b);
    store(0xff02, 129);
    emit(0xf0, 2, 0xcb, 0x7f, 0x20, 0xfa);
    check(0xff01, 0x5a);
  }
  emit(0x18, 0xfe);
  fs.writeFileSync("target/fixtures/check-" + name + ".gb", rom);
}
for (const size of [256, 2304]) {
  const boot = Buffer.alloc(size);
  if (size === 2304) {
    boot.set([0xc3, 0, 2]);
    boot.set([0xc3, 0xfc, 0], 512);
  }
  boot.set([62, 1, 224, 80], 252);
  fs.writeFileSync("target/fixtures/boot-" + size + ".bin", boot);
}
