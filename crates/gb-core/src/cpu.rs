use super::*;

const Z: u8 = 128;
const N: u8 = 64;
const H: u8 = 32;
const C: u8 = 16;

#[derive(Default, Serialize, Deserialize)]
pub struct Cpu {
    // Encoded register order. Slot 6 holds flags, accessed indirectly as (HL) by the decoder.
    pub r: [u8; 8],
    pub pc: u16,
    pub sp: u16,
    pub ime: bool,
    pub halted: bool,
    pub stopped: bool,
    pub locked: bool,
    pending: bool,
    bug: bool,
}
impl Cpu {
    pub fn post_boot(model: Model, native: bool, checksum: u8) -> Self {
        let r = match model {
            Model::Sgb | Model::Sgb2 => [
                0,
                20,
                0,
                0,
                192,
                96,
                0,
                if model == Model::Sgb { 1 } else { 255 },
            ],
            Model::Cgb | Model::Agb => {
                let b = (model == Model::Agb) as u8;
                if native {
                    [b, 0, 255, 86, 0, 13, if b == 1 { 0 } else { 128 }, 17]
                } else {
                    [b, 0, 0, 8, 0, 124, if b == 1 { 0 } else { 128 }, 17]
                }
            }
            _ => [
                0,
                19,
                0,
                216,
                1,
                77,
                if checksum == 0 { 128 } else { 176 },
                1,
            ],
        };
        Self {
            r,
            pc: 256,
            sp: 65534,
            ..Self::default()
        }
    }
    fn pair(&self, p: usize) -> u16 {
        if p == 3 {
            self.sp
        } else {
            u16::from_be_bytes([self.r[p * 2], self.r[p * 2 + 1]])
        }
    }
    fn set_pair(&mut self, p: usize, v: u16) {
        if p == 3 {
            self.sp = v
        } else {
            self.r[p * 2..p * 2 + 2].copy_from_slice(&v.to_be_bytes())
        }
    }
    fn cond(&self, i: usize) -> bool {
        (self.r[6] & if i < 2 { Z } else { C } != 0) == (i & 1 == 1)
    }
    fn flags(&mut self, z: bool, n: bool, h: bool, c: bool) {
        self.r[6] = (Z * z as u8) | (N * n as u8) | (H * h as u8) | (C * c as u8)
    }
    fn alu(&mut self, y: usize, v: u8) {
        let a = self.r[7];
        let c = u8::from(y & 1 == 1 && self.r[6] & C != 0);
        let out = match y {
            0 | 1 => {
                let o = a.wrapping_add(v).wrapping_add(c);
                self.flags(
                    o == 0,
                    false,
                    (a & 15) + (v & 15) + c > 15,
                    a as u16 + v as u16 + c as u16 > 255,
                );
                o
            }
            2 | 3 | 7 => {
                let c = if y == 7 { 0 } else { c };
                let o = a.wrapping_sub(v).wrapping_sub(c);
                self.flags(
                    o == 0,
                    true,
                    (a & 15) < (v & 15) + c,
                    (a as u16) < v as u16 + c as u16,
                );
                if y == 7 { a } else { o }
            }
            _ => {
                let o = match y {
                    4 => a & v,
                    5 => a ^ v,
                    _ => a | v,
                };
                self.flags(o == 0, false, y == 4, false);
                o
            }
        };
        self.r[7] = out
    }
    fn rotate(&mut self, y: usize, v: u8, cb: bool) -> u8 {
        let carry = (self.r[6] & C) >> 4;
        let o = match y {
            0 => v.rotate_left(1),
            1 => v.rotate_right(1),
            2 => v << 1 | carry,
            3 => v >> 1 | carry << 7,
            4 => v << 1,
            5 => v >> 1 | v & 128,
            6 => v.rotate_left(4),
            _ => v >> 1,
        };
        self.flags(
            cb && o == 0,
            false,
            false,
            y != 6 && v & (if y & 1 == 0 { 128 } else { 1 }) != 0,
        );
        o
    }
    fn misc(&mut self, y: usize) {
        let f = self.r[6];
        let mut a = self.r[7];
        match y {
            0..=3 => a = self.rotate(y, a, false),
            4 => {
                let sub = f & N != 0;
                let c = f & C != 0 || (!sub && a > 0x99);
                let h = f & H != 0 || (!sub && a & 15 > 9);
                let adj = 96 * c as u8 + 6 * h as u8;
                a = if sub {
                    a.wrapping_sub(adj)
                } else {
                    a.wrapping_add(adj)
                };
                self.flags(a == 0, sub, false, c)
            }
            5 => {
                a = !a;
                self.r[6] |= N | H
            }
            _ => self.flags(f & Z != 0, false, false, y == 6 || f & C == 0),
        }
        self.r[7] = a
    }
}
impl Machine {
    fn read(&mut self, addr: u16) -> u8 {
        // STAT and the LCD bus grants are sampled before the next dot boundary.
        let lcd = matches!(addr,0xff41|0x8000..=0x9fff|0xfe00..=0xfe9f) && self.dma == 0;
        let value = if lcd && self.ppu.pre_line() && addr == 0xff41 {
            self.peek_cpu(addr) & !4
        } else if lcd
            && ((self.ppu.pre_line() && (0xfe00..=0xfe9f).contains(&addr))
                || (self.ppu.oam_gap() && (0x8000..=0x9fff).contains(&addr)))
        {
            255
        } else if lcd {
            self.peek_cpu(addr)
        } else {
            0
        };
        self.cycle();
        if lcd { value } else { self.peek_cpu(addr) }
    }
    fn write(&mut self, addr: u16, v: u8) {
        // Monochrome STAT enables all sources for the write M-cycle,
        // before the requested enables take effect.
        if addr == 0xff41 && !self.model.advanced() {
            self.poke_cpu(addr, 0xff);
        }
        // The high pitch bits are sampled at timer reload, before the
        // length/trigger strobes at the end of the write.
        if matches!(addr, 0xff14 | 0xff19) && self.model.advanced() {
            let index = addr as usize & 255;
            self.apu
                .pitch_high(&mut self.io, index, v, self.model == Model::Cgb);
        }
        if matches!(addr,0x8000..=0x9fff|0xfe00..=0xfe9f) && self.dma == 0 {
            self.poke_cpu(addr, v);
            self.cycle();
        } else {
            self.cycle();
            self.poke_cpu(addr, v)
        }
    }
    fn next(&mut self) -> u8 {
        let addr = self.cpu.pc;
        self.cpu.pc = addr.wrapping_add(1);
        self.read(addr)
    }
    fn word(&mut self) -> u16 {
        u16::from_le_bytes([self.next(), self.next()])
    }
    fn get(&mut self, i: usize) -> u8 {
        if i == 6 {
            self.read(self.cpu.pair(2))
        } else {
            self.cpu.r[i]
        }
    }
    fn put(&mut self, i: usize, v: u8) {
        if i == 6 {
            self.write(self.cpu.pair(2), v)
        } else {
            self.cpu.r[i] = v
        }
    }
    fn push(&mut self, v: u16) {
        self.cycle();
        for b in v.to_be_bytes() {
            self.cpu.sp = self.cpu.sp.wrapping_sub(1);
            self.write(self.cpu.sp, b)
        }
    }
    fn pop(&mut self) -> u16 {
        let a = self.cpu.sp;
        self.cpu.sp = a.wrapping_add(2);
        u16::from_le_bytes([self.read(a), self.read(a.wrapping_add(1))])
    }
    fn cb(&mut self) {
        let op = self.next() as usize;
        let y = op / 8 % 8;
        let z = op % 8;
        let v = self.get(z);
        let result = match op >> 6 {
            0 => self.cpu.rotate(y, v, true),
            1 => {
                self.cpu
                    .flags(v & (1 << y) == 0, false, true, self.cpu.r[6] & C != 0);
                return;
            }
            2 => v & !(1 << y),
            _ => v | (1 << y),
        };
        self.put(z, result)
    }
    pub fn step(&mut self) {
        if self.cpu.stopped {
            // Keep the host time budget and battery clock running with
            // the system oscillator stopped.
            self.dots += 4;
            self.cart.tick(4, self.model.hz());
            return;
        }
        if self.cpu.locked || self.stall > 0 || self.speed_switch > 0 {
            self.cycle();
            return;
        }
        let irq = self.io[15] & self.io[255] & 31;
        if irq != 0 {
            self.cpu.halted = false;
            if self.cpu.ime {
                self.cpu.ime = false;
                self.cpu.pending = false;
                if std::mem::take(&mut self.cpu.bug) {
                    self.cpu.pc = self.cpu.pc.wrapping_sub(1)
                }
                self.cycle();
                self.cycle();
                let [high, low] = self.cpu.pc.to_be_bytes();
                self.cpu.sp = self.cpu.sp.wrapping_sub(1);
                self.write(self.cpu.sp, high);
                // IE can be overwritten by the high byte before priority is sampled.
                let bit = (self.io[15] & self.io[255] & 31).trailing_zeros();
                self.cpu.sp = self.cpu.sp.wrapping_sub(1);
                self.write(self.cpu.sp, low);
                self.cpu.pc = if bit == 8 {
                    0
                } else {
                    self.io[15] &= !(1 << bit);
                    64 + 8 * bit as u16
                };
                self.cycle();
                return;
            }
        }
        if self.cpu.halted {
            self.cycle();
            return;
        }
        let op = self.next() as usize;
        if self.cpu.bug {
            self.cpu.pc = self.cpu.pc.wrapping_sub(1);
            self.cpu.bug = false
        }
        let enable = std::mem::take(&mut self.cpu.pending);
        let y = op / 8 % 8;
        let z = op % 8;
        let p = y / 2;
        let odd = y % 2 == 1;
        match op >> 6 {
            0 => match z {
                0 => match y {
                    0 => (),
                    1 => {
                        let addr = self.word();
                        let [l, h] = self.cpu.sp.to_le_bytes();
                        self.write(addr, l);
                        self.write(addr.wrapping_add(1), h)
                    }
                    2 => {
                        self.cpu.pc = self.cpu.pc.wrapping_add(1);
                        self.reset_div();
                        if self.color() && self.io[0x4d] & 1 != 0 {
                            self.io[0x4d] = (self.io[0x4d] ^ 128) & 128;
                            self.speed_switch = SPEED_SWITCH_CYCLES
                        } else {
                            self.cpu.stopped = true
                        }
                    }
                    _ => {
                        let offset = self.next() as i8;
                        if y == 3 || self.cpu.cond(y - 4) {
                            self.cycle();
                            self.cpu.pc = self.cpu.pc.wrapping_add_signed(offset as i16)
                        }
                    }
                },
                1 if !odd => {
                    let v = self.word();
                    self.cpu.set_pair(p, v)
                }
                1 => {
                    let a = self.cpu.pair(2);
                    let b = self.cpu.pair(p);
                    self.cycle();
                    let (v, c) = a.overflowing_add(b);
                    self.cpu.flags(
                        self.cpu.r[6] & Z != 0,
                        false,
                        (a & 4095) + (b & 4095) > 4095,
                        c,
                    );
                    self.cpu.set_pair(2, v)
                }
                2 => {
                    let a = self.cpu.pair(p.min(2));
                    if odd {
                        self.cpu.r[7] = self.read(a)
                    } else {
                        self.write(a, self.cpu.r[7])
                    }
                    if p >= 2 {
                        self.cpu
                            .set_pair(2, a.wrapping_add_signed(if p == 2 { 1 } else { -1 }))
                    }
                }
                3 => {
                    self.cycle();
                    self.cpu.set_pair(
                        p,
                        self.cpu
                            .pair(p)
                            .wrapping_add_signed(if odd { -1 } else { 1 }),
                    )
                }
                4 | 5 => {
                    let v = self.get(y);
                    let dec = z == 5;
                    let o = v.wrapping_add_signed(if dec { -1 } else { 1 });
                    self.cpu.flags(
                        o == 0,
                        dec,
                        v & 15 == if dec { 0 } else { 15 },
                        self.cpu.r[6] & C != 0,
                    );
                    self.put(y, o)
                }
                6 => {
                    let v = self.next();
                    self.put(y, v)
                }
                _ => self.cpu.misc(y),
            },
            1 if op == 0x76 => {
                if !self.cpu.ime && self.io[15] & self.io[255] & 31 != 0 {
                    self.cpu.bug = true
                } else {
                    self.cpu.halted = true
                }
            }
            1 => {
                let v = self.get(z);
                self.put(y, v)
            }
            2 => {
                let v = self.get(z);
                self.cpu.alu(y, v)
            }
            _ => match z {
                0 if y < 4 => {
                    self.cycle();
                    if self.cpu.cond(y) {
                        self.cpu.pc = self.pop();
                        self.cycle()
                    }
                }
                0 if odd => {
                    let a = self.cpu.sp;
                    let b = self.next() as u16;
                    let v = a.wrapping_add_signed(b as i8 as i16);
                    self.cpu
                        .flags(false, false, (a & 15) + (b & 15) > 15, (a & 255) + b > 255);
                    self.cycle();
                    if y == 5 {
                        self.cycle();
                        self.cpu.sp = v
                    } else {
                        self.cpu.set_pair(2, v)
                    }
                }
                0 | 2 if y >= 4 => {
                    let addr = if z == 0 {
                        0xff00 + self.next() as u16
                    } else if odd {
                        self.word()
                    } else {
                        0xff00 + self.cpu.r[1] as u16
                    };
                    if y >= 6 {
                        self.cpu.r[7] = self.read(addr)
                    } else {
                        self.write(addr, self.cpu.r[7])
                    }
                }
                1 if !odd => {
                    let v = self.pop();
                    if p == 3 {
                        self.cpu.r[7] = (v >> 8) as u8;
                        self.cpu.r[6] = v as u8 & 240
                    } else {
                        self.cpu.set_pair(p, v)
                    }
                }
                1 => match p {
                    0 | 1 => {
                        self.cpu.pc = self.pop();
                        self.cycle();
                        if p == 1 {
                            self.cpu.ime = true
                        }
                    }
                    2 => self.cpu.pc = self.cpu.pair(2),
                    _ => {
                        self.cycle();
                        self.cpu.sp = self.cpu.pair(2)
                    }
                },
                2 | 4 if y < 4 => {
                    let v = self.word();
                    if self.cpu.cond(y) {
                        if z == 4 {
                            self.push(self.cpu.pc)
                        } else {
                            self.cycle()
                        }
                        self.cpu.pc = v
                    }
                }
                3 if y == 0 => {
                    self.cpu.pc = self.word();
                    self.cycle()
                }
                3 if y == 1 => self.cb(),
                3 if y == 6 => self.cpu.ime = false,
                3 if y == 7 => self.cpu.pending = true,
                5 if !odd => self.push(if p == 3 {
                    u16::from_be_bytes([self.cpu.r[7], self.cpu.r[6]])
                } else {
                    self.cpu.pair(p)
                }),
                5 if p == 0 => {
                    let v = self.word();
                    self.push(self.cpu.pc);
                    self.cpu.pc = v
                }
                6 => {
                    let v = self.next();
                    self.cpu.alu(y, v)
                }
                7 => {
                    self.push(self.cpu.pc);
                    self.cpu.pc = y as u16 * 8
                }
                _ => self.cpu.locked = true,
            },
        }
        if enable && op != 0xf3 {
            self.cpu.ime = true
        }
    }
}
