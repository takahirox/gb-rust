use super::*;

impl Machine {
    fn joy(&self) -> u8 {
        let sel = self.io[0] & 48;
        let p = self.adapter.as_ref().map_or(0, |a| a.player);
        let mut v = 15;
        if sel & 16 == 0 {
            v &= !self.pads[p]
        }
        if sel & 32 == 0 {
            v &= !(self.pads[p] >> 4)
        }
        if sel == 48 {
            v -= p as u8
        }
        192 | sel | v
    }
    fn input_edge(&mut self, old: u8) {
        if old & !self.joy() & 15 != 0 {
            self.io[15] |= 16;
            self.cpu.stopped = false
        }
    }
    pub fn buttons(&mut self, pads: [u8; 4]) {
        let old = self.joy();
        self.pads = pads;
        let pad = pads[0];
        let axis = |pos: u8, neg: u8| 112 * (i16::from(pad & pos != 0) - i16::from(pad & neg != 0));
        self.cart.set_tilt([axis(2, 1), axis(4, 8)]);
        self.input_edge(old)
    }
    fn wram(&self, a: usize) -> usize {
        (a & 4095)
            + if a & 4096 == 0 {
                0
            } else {
                4096 * (self.io[112] as usize & 7).max(1)
            }
    }
    fn vram(&self, a: usize) -> usize {
        (a & 8191) + 8192 * (self.io[79] as usize & 1)
    }
    fn palette(&self, i: usize) -> usize {
        (self.io[i - 1] & 63) as usize + if i == 107 { 64 } else { 0 }
    }
    fn blocked(&self, a: u16) -> bool {
        if (0x8000..=0x9fff).contains(&a) && self.ppu.mode == 3 {
            return true;
        }
        if (0xfe00..=0xfe9f).contains(&a)
            && (self.ppu.mode >= 2 || self.dma > 0 && (self.dma <= 160 || self.restarting))
        {
            return true;
        }
        if self.dma == 0 || self.dma > 160 || a >= 0xfe00 {
            return false;
        }
        fn bus(a: u16) -> u8 {
            match a {
                0x8000..=0x9fff => 1,
                0xc000..=0xffff => 2,
                _ => 0,
            }
        }
        bus(a) == bus(self.source)
            || (!self.model.advanced() && bus(a) != 1 && bus(self.source) != 1)
    }
    pub(crate) fn peek_cpu(&self, a: u16) -> u8 {
        if self.blocked(a) { 255 } else { self.peek(a) }
    }
    pub fn peek(&self, addr: u16) -> u8 {
        let a = addr as usize;
        let i = a & 255;
        match a {
            0..=0x8ff if self.mapped && a < self.boot.len() && !(256..512).contains(&a) => {
                self.boot[a]
            }
            0..=0x7fff | 0xa000..=0xbfff => self.cart.read(a),
            0x8000..=0x9fff => self.ppu.vram[self.vram(a)],
            0xc000..=0xfdff => self.ram[self.wram(a)],
            0xfe00..=0xfe9f => self.ppu.oam[i],
            0xfea0..=0xfeff => {
                if self.ppu.mode >= 2 {
                    255
                } else {
                    0
                }
            }
            _ => match i {
                0 => self.joy(),
                2 => self.io[2] | if self.color() { 124 } else { 126 },
                4 => (self.div >> 8) as u8,
                7 => self.io[7] | 248,
                15 => self.io[15] | 224,
                16..=63 => self.apu.read(&self.io, i, !self.model.advanced()),
                65 => self.io[65] | 128,
                1 | 5 | 6 | 64 | 66..=75 | 128..=255 => self.io[i],
                _ if !self.model.advanced() => 255,
                79 if !self.color() => 254,
                77 | 85 | 105 | 107 | 108 | 112 | 116 if !self.color() => 255,
                77 => self.io[i] | 126,
                79 => self.io[i] | 254,
                85 | 114 | 115 | 116 => self.io[i],
                104 | 106 => self.io[i] | 64,
                105 | 107 if self.ppu.mode != 3 => self.ppu.palette[self.palette(i)],
                108 => self.io[i] | 254,
                112 => self.io[i] | 248,
                117 => self.io[i] | 143,
                118 | 119 => self.apu.read(&self.io, i, false),
                _ => 255,
            },
        }
    }
    pub(crate) fn poke_cpu(&mut self, addr: u16, v: u8) {
        if self.blocked(addr)
            && !(self.dma == 0 && (0xfe00..=0xfe9f).contains(&addr) && self.ppu.oam_gap())
        {
            return;
        }
        let a = addr as usize;
        let i = a & 255;
        match a {
            0..=0x7fff | 0xa000..=0xbfff => self.cart.write(a, v),
            0x8000..=0x9fff => {
                let j = self.vram(a);
                self.ppu.vram[j] = v
            }
            0xc000..=0xfdff => {
                let j = self.wram(a);
                self.ram[j] = v
            }
            0xfe00..=0xfe9f => self.ppu.oam[i] = v,
            0xfea0..=0xfeff => (),
            _ => match i {
                0 => {
                    let old = self.joy();
                    self.io[0] = v & 48;
                    if let Some(s) = &mut self.adapter
                        && self.cart.supports_sgb()
                    {
                        s.pulse(v & 48)
                    }
                    self.input_edge(old)
                }
                2 => {
                    self.io[2] = v;
                    self.serial_bits = if v & 128 != 0 { 8 } else { 0 };

                    self.serial_out = self.io[1]
                }
                4 => self.reset_div(),
                5 => {
                    if !self.reloaded {
                        self.io[5] = v;
                        self.reload = false
                    }
                }
                6 => {
                    self.io[6] = v;
                    if self.reloaded {
                        self.io[5] = v
                    }
                }
                7 => {
                    let old = self.timer();
                    self.io[7] = v;
                    if old && !self.timer() {
                        self.increment();
                        if self.reload {
                            self.io[15] |= 4
                        }
                    }
                }
                16..=63 => {
                    if i == 38 && self.io[38] == 0 && v & 128 != 0 {
                        self.apu.skip_edge =
                            self.div & if self.io[77] & 128 != 0 { 8192 } else { 4096 } != 0
                    }
                    self.apu.write(&mut self.io, i, v, !self.model.advanced())
                }
                64 => {
                    let old = self.io[64];
                    self.io[64] = v;
                    if (old ^ v) & 128 != 0 {
                        self.ppu.lcd(&mut self.io, self.adapter.is_some())
                    }
                }
                65 | 69 => {
                    self.io[i] = if i == 65 { v & 248 | self.io[i] & 7 } else { v };
                    self.ppu.stat(&mut self.io)
                }
                70 => {
                    self.io[70] = v;
                    self.restarting = self.dma > 0;
                    self.source = (v as u16) << 8;
                    self.dma = 162
                }
                // SYS selects the mode for handoff. Firmware retains access
                // to color registers until it unmaps itself with FF50.
                76 if self.mapped && self.model.advanced() => self.native = v & 4 == 0,
                80 if self.mapped && v != 0 => {
                    self.mapped = false;
                    if self.model.advanced() && !self.native {
                        self.io[77] = 0; // Normal speed
                        self.io[79] = 0; // VRAM bank 0
                        self.io[85] = 0xff; // Disable HBlank DMA
                        self.io[112] = 0; // WRAM bank 1
                    }
                }
                1 | 15 | 66 | 67 | 71..=75 | 128..=255 => self.io[i] = v,
                104 | 106 | 114 | 115 | 117 if self.model.advanced() => self.io[i] = v,
                _ if !self.color() => (),
                77 => self.io[i] = (self.io[i] & 128) | (v & 1),
                79 | 81..=84 | 108 | 112 | 116 => self.io[i] = v,
                85 => {
                    if self.io[i] < 128 && v < 128 {
                        // Cancelling HDMA latches the written length and sets the idle bit.
                        self.io[i] = v | 0x80;
                        return;
                    }
                    self.io[i] = v & 127;
                    if v < 128 {
                        while self.io[85] < 128 {
                            self.block()
                        }
                    } else if self.ppu.mode == 0 {
                        self.block()
                    }
                }
                105 | 107 => {
                    if self.ppu.mode != 3 {
                        let j = self.palette(i);
                        self.ppu.palette[j] = v
                    }
                    if self.io[i - 1] & 128 != 0 {
                        self.io[i - 1] = 128 | (self.io[i - 1].wrapping_add(1) & 63)
                    }
                }
                _ => (),
            },
        }
    }
    fn block(&mut self) {
        let src = u16::from_be_bytes([self.io[81], self.io[82] & 240]);
        let dest = u16::from_be_bytes([self.io[83] & 31, self.io[84] & 240]);
        for offset in 0..16 {
            let i = self.vram((dest + offset) as usize);
            self.ppu.vram[i] = self.peek(src + offset)
        }
        self.io[81..83].copy_from_slice(&src.wrapping_add(16).to_be_bytes());
        self.io[83..85].copy_from_slice(&(dest + 16).to_be_bytes());
        self.io[85] = self.io[85].wrapping_sub(1);
        self.stall += 32
    }
    fn timer(&self) -> bool {
        let t = self.io[7];
        t & 4 != 0 && self.div & [512, 8, 32, 128][(t & 3) as usize] != 0
    }
    fn increment(&mut self) {
        self.io[5] = self.io[5].wrapping_add(1);
        self.reload = self.io[5] == 0
    }
    fn set_div(&mut self, v: u16) {
        let old = self.timer();
        let edge = if self.io[77] & 128 != 0 { 8192 } else { 4096 };
        if self.div & !v & edge != 0 {
            self.apu.sequence(&mut self.io)
        }
        self.div = v;
        if old && !self.timer() {
            self.increment()
        }
    }
    pub(crate) fn reset_div(&mut self) {
        self.set_div(0)
    }
    pub fn link_bit(&mut self, input: u8) -> u8 {
        let bit = self.io[1] >> 7;
        if self.serial_bits > 0 {
            self.io[1] = self.io[1] << 1 | input & 1;
            self.serial_bits -= 1;
            if self.serial_bits == 0 {
                self.io[2] &= 127;
                self.io[15] |= 8;
                if self.serial.len() < 65536 {
                    self.serial.push(self.serial_out)
                }
            }
        }
        bit
    }
    pub(crate) fn cycle(&mut self) {
        let dots = if self.io[77] & 128 != 0 { 2 } else { 4 };
        self.dots += dots;
        self.stall = self.stall.saturating_sub(dots as u16);
        if self.speed_switch > 0 {
            // STOP freezes DIV, including its timer and APU sequencer edges.
            self.speed_switch -= 1;
        } else {
            self.reloaded = std::mem::take(&mut self.reload);
            if self.reloaded {
                self.io[5] = self.io[6];
                self.io[15] |= 4
            }
            self.set_div(self.div.wrapping_add(4));
        }
        let color = self.color();
        self.serial_count = self.serial_count.wrapping_add(4);
        let mask = if color && self.io[2] & 2 != 0 {
            15
        } else {
            511
        };
        if self.serial_bits > 0 && self.io[2] & 1 != 0 && self.serial_count & mask == 0 {
            self.link_bit(self.peer >> (self.serial_bits - 1));
        }
        if self.dma != 0 {
            if self.dma <= 160 {
                let i = 160 - self.dma;
                let a = self.source.wrapping_add(i);
                self.ppu.oam[i as usize] = self.peek(if a >= 0xe000 { a - 8192 } else { a })
            }
            self.dma -= 1;
            if self.dma <= 160 {
                self.restarting = false
            }
        }
        let palettes = self.palette_mode();
        if self.ppu.tick(
            &mut self.io,
            dots as u16,
            palettes,
            self.model.advanced(),
            self.adapter.as_mut(),
        ) && self.io[85] < 128
            && !self.cpu.halted
        {
            self.block()
        }
        let hz = self.model.hz();
        self.apu.tick(&self.io, dots as u32, hz, &mut self.audio);
        self.cart.tick(dots as u32, hz)
    }
}
