use super::*;

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum PaletteMode {
    Monochrome,
    Compatibility,
    Native,
}

#[derive(Serialize, Deserialize)]
pub(crate) struct Ppu {
    pub vram: Vec<u8>,
    pub oam: Vec<u8>,
    pub palette: Vec<u8>,
    pixels: Vec<u16>,
    pub mode: u8,
    line: u8,
    dot: u16,
    end: u16,
    window: u8,
    wy: bool,
    stat: bool,
}
impl Default for Ppu {
    fn default() -> Self {
        Self {
            vram: vec![0; 16384],
            oam: vec![0; 160],
            palette: vec![255; 128],
            pixels: vec![0; 160 * 144],
            mode: 0,
            line: 0,
            dot: 0,
            end: 252,
            window: 0,
            wy: false,
            stat: false,
        }
    }
}
impl Ppu {
    pub fn oam_gap(&self) -> bool {
        self.mode == 2 && self.dot == 76
    }
    pub fn pre_line(&self) -> bool {
        self.line < 143 && self.dot >= 452
    }
    pub fn valid(&self) -> bool {
        self.vram.len() == 16384
            && self.oam.len() == 160
            && self.palette.len() == 128
            && self.pixels.len() == 160 * 144
            && self.line < 154
            && self.dot < 456
            && self.mode < 4
    }
    fn tile(&self, base: usize, x: usize, y: usize, attr: u8) -> u8 {
        let addr = base
            + if attr & 8 != 0 { 8192 } else { 0 }
            + 2 * if attr & 64 != 0 { 7 - y % 8 } else { y % 8 };
        let shift = if attr & 32 != 0 { x % 8 } else { 7 - x % 8 };
        (self.vram[addr] >> shift & 1) | ((self.vram[addr + 1] >> shift & 1) << 1)
    }
    fn objects(&self, lcd: u8) -> impl Iterator<Item = &[u8]> {
        let y = self.line as usize + 16;
        let h = if lcd & 4 == 0 { 8 } else { 16 };
        self.oam
            .as_chunks::<4>()
            .0
            .iter()
            .map(|s| s.as_slice())
            .filter(move |s| lcd & 2 != 0 && y.wrapping_sub(s[0] as usize) < h)
            .take(10)
    }
    fn palette_color(&self, object: bool, palette: u8, index: u8) -> u16 {
        let i = (object as usize) * 64 + palette as usize * 8 + 2 * index as usize;
        u16::from_le_bytes([self.palette[i], self.palette[i + 1]])
    }
    fn render(&mut self, io: &[u8], palettes: PaletteMode, mut adapter: Option<&mut sgb::Adapter>) {
        let color = palettes == PaletteMode::Native;
        let y = self.line as usize;
        let lcd = io[64];
        let bg = color || lcd & 1 != 0;
        let window = bg && lcd & 32 != 0 && self.wy && io[75] < 167;
        let mut sprites: [Option<(u8, u8)>; 160] = [None; 160];
        let mut objects = [&[0u8; 4][..]; 10];
        let mut count = 0;
        for s in self.objects(lcd) {
            objects[count] = s;
            count += 1
        }
        if !color || io[108] & 1 != 0 {
            objects[..count].sort_by_key(|s| s[1])
        }
        for s in &objects[..count] {
            let mut row = y + 16 - s[0] as usize;
            let mut id = s[2];
            if lcd & 4 != 0 {
                id = (id & 254) | (((row / 8) as u8 ^ (s[3] >> 6)) & 1);
                row %= 8
            }
            for dx in 0..8 {
                let x = (s[1] as usize + dx).wrapping_sub(8);
                if x >= 160 || sprites[x].is_some() {
                    continue;
                }
                let c = self.tile(
                    id as usize * 16,
                    dx,
                    row,
                    if color { s[3] } else { s[3] & !8 },
                );
                if c != 0 {
                    sprites[x] = Some((c, s[3]))
                }
            }
        }
        for (x, obj) in sprites.into_iter().enumerate() {
            let win = window && x + 7 >= io[75] as usize;
            let (tx, ty, map) = if win {
                (x + 7 - io[75] as usize, self.window as usize, lcd & 64)
            } else {
                (
                    (x + io[67] as usize) & 255,
                    (y + io[66] as usize) & 255,
                    lcd & 8,
                )
            };
            let index = if map == 0 { 0x1800 } else { 0x1c00 } + ty / 8 * 32 + tx / 8;
            let id = self.vram[index] as usize;
            let attr = if color { self.vram[index + 8192] } else { 0 };
            let base = if lcd & 16 == 0 && id < 128 {
                256 + id
            } else {
                id
            };
            let c = if bg {
                self.tile(base * 16, tx, ty, attr)
            } else {
                0
            };
            let (n, p, sp) = match obj {
                Some((o, a)) if c == 0 || lcd & 1 == 0 || (a | attr) & 128 == 0 => (o, a, true),
                _ => (c, attr, false),
            };
            let pixel = if color {
                Some(self.palette_color(sp, p & 7, n))
            } else {
                let palette = if sp { (p >> 4) & 1 } else { 0 };
                let shade = if !sp && !bg {
                    0
                } else {
                    io[if sp { 72 + palette as usize } else { 71 }] >> (2 * n) & 3
                };
                match adapter.as_deref_mut() {
                    Some(s) => s.pixel(x, y, shade),
                    None if palettes == PaletteMode::Compatibility => {
                        Some(self.palette_color(sp, palette, shade))
                    }
                    None => Some(shade as u16),
                }
            };
            if let Some(v) = pixel {
                self.pixels[y * 160 + x] = v
            }
        }
        if window {
            self.window = self.window.wrapping_add(1)
        }
    }
    pub fn stat(&mut self, io: &mut [u8]) {
        if io[64] & 128 == 0 {
            io[65] &= 252;
            self.stat = io[65] & 68 == 68;
            return;
        }
        let eq = io[68] == io[69];
        io[65] = io[65] & 248 | self.mode | ((eq as u8) << 2);
        let line = (eq && io[65] & 64 != 0) || (self.mode != 3 && io[65] & (8 << self.mode) != 0);
        self.drive_stat(io, line)
    }
    fn drive_stat(&mut self, io: &mut [u8], line: bool) {
        if !self.stat && line {
            io[15] |= 2
        }
        self.stat = line
    }
    pub fn lcd(&mut self, io: &mut [u8], sgb: bool) {
        self.dot = 0;
        self.line = 0;
        self.window = 0;
        self.wy = false;
        self.mode = 0;
        io[68] = 0;
        if io[64] & 128 != 0 {
            // The first line skips the initial OAM search.
            self.dot = 4;
            self.wy = io[74] == 0
        } else if !sgb {
            // The SGB retains its displayed picture while the LCD is off.
            self.pixels.fill(0)
        }
        self.stat(io)
    }
    pub fn tick(
        &mut self,
        io: &mut [u8],
        dots: u16,
        palettes: PaletteMode,
        advanced: bool,
        adapter: Option<&mut sgb::Adapter>,
    ) -> bool {
        if io[64] & 128 == 0 {
            return false;
        }
        self.dot += dots;
        // The mode 2 pulse at VBlank shares the STAT line with HBlank,
        // coincidence and mode 1. On CGB it arrives four dots earlier.
        let pulse_dot = if advanced { 452 } else { 456 };
        if self.line == 143 && self.dot == pulse_dot && io[65] & 32 != 0 {
            self.drive_stat(io, true)
        }
        let mut hblank = false;
        if self.dot >= 456 {
            self.dot -= 456;
            self.line = (self.line + 1) % 154;
            io[68] = self.line;
            if self.line == 0 {
                self.window = 0;
                self.wy = false
            }
            if self.line < 144 {
                self.mode = 2;
                self.wy |= self.line == io[74]
            } else if self.line == 144 {
                self.mode = 1;
                io[15] |= 1;
            }
        } else if self.line == 153 && self.dot >= 4 && io[68] != 0 {
            io[68] = 0
        } else if (self.mode == 2 || self.mode == 0 && self.line == 0 && self.dot < 84)
            && self.dot >= 80
        {
            self.mode = 3;
            self.end = 252
                + (io[67] & 7) as u16
                + 6 * u16::from(self.wy && io[64] & 32 != 0 && io[75] < 167);
            // Objects sharing a tile pay the alignment penalty just once.
            let mut penalties = [0u16; 22];
            let mut fetch = 0;
            for s in self.objects(io[64]).filter(|s| s[1] < 168) {
                let x = s[1] as usize + (io[67] & 7) as usize;
                penalties[x / 8] = penalties[x / 8].max(5u16.saturating_sub((x % 8) as u16));
                fetch += 6;
            }
            self.end += (fetch + penalties.iter().sum::<u16>()) & !3;
        } else if self.mode == 3 && self.dot >= self.end && self.line < 144 {
            self.render(io, palettes, adapter);
            self.mode = 0;
            hblank = true
        } else {
            return false;
        }
        self.stat(io);
        hblank
    }
}
impl Machine {
    pub(crate) fn palette_mode(&self) -> PaletteMode {
        if self.color() {
            PaletteMode::Native
        } else if self.model.advanced() && !self.boot.is_empty() {
            // After FF50, DMG registers index the palettes left by the firmware.
            PaletteMode::Compatibility
        } else {
            PaletteMode::Monochrome
        }
    }
    pub fn video(&self, border: bool, green: bool) -> Vec<u8> {
        let border = self.adapter.as_ref().filter(|_| border);
        let rgb = self.adapter.is_some() || self.palette_mode() != PaletteMode::Monochrome;
        let (w, h) = if border.is_some() {
            (256, 224)
        } else {
            (160, 144)
        };
        let mut result = Vec::with_capacity(w * h * 4);
        for y in 0..h {
            for x in 0..w {
                let v = if let Some(s) = border {
                    let game = ((48..208).contains(&x) && (40..184).contains(&y))
                        .then(|| self.ppu.pixels[(y - 40) * 160 + x - 48]);
                    s.composite(x, y, game)
                } else {
                    self.ppu.pixels[y * 160 + x]
                };
                if rgb {
                    for shift in [0, 5, 10] {
                        let c = ((v >> shift) & 31) as u8;
                        result.push(c << 3 | c >> 2)
                    }
                } else if green {
                    result.extend(
                        [[224, 240, 182], [155, 188, 111], [55, 98, 74], [17, 43, 42]]
                            [(v & 3) as usize],
                    )
                } else {
                    result.extend([255 - 85 * (v & 3) as u8; 3])
                }
                result.push(255)
            }
        }
        result
    }
}
