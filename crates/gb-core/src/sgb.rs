use super::*;
const MAX_COMMAND_BYTES: usize = 7 * 16;
#[derive(Serialize, Deserialize)]
pub(crate) struct Adapter {
    packets: Vec<u8>,
    pending: Option<(u8, u8)>,
    signal: Vec<u8>,
    bits: usize,
    receiving: bool,
    scan: u8,
    pub player: usize,
    pub players: usize,
    mask: u8,
    pal: [[u16; 4]; 4],
    attrs: Vec<u8>,
    tiles: Vec<u8>,
    map: Vec<u8>,
    colors: Vec<u8>,
    files: Vec<u8>,
}
fn word(data: &[u8], a: usize) -> u16 {
    u16::from_le_bytes([data[a], data[a + 1]])
}
impl Default for Adapter {
    fn default() -> Self {
        Self {
            packets: vec![],
            pending: None,
            signal: vec![],
            bits: 0,
            receiving: false,
            scan: 0,
            player: 0,
            players: 1,
            mask: 0,
            pal: [[32767, 22197, 10570, 0]; 4],
            attrs: vec![0; 360],
            tiles: vec![0; 8192],
            map: vec![0; 4096],
            colors: vec![0; 4096],
            files: vec![0; 4096],
        }
    }
}
impl Adapter {
    pub fn valid(&self) -> bool {
        self.player < 4
            && (1..=4).contains(&self.players)
            && self.attrs.len() == 360
            && self.attrs.iter().all(|&v| v < 4)
            && self.tiles.len() == 8192
            && self.map.len() == 4096
            && self.colors.len() == 4096
            && self.files.len() == 4096
            && matches!(self.signal.len(), 0 | 4096)
            && self.bits <= 128
            && self.packets.len() <= MAX_COMMAND_BYTES
    }
    pub fn pulse(&mut self, v: u8) {
        // Rising P15 selects the next controller, even during packet transfer.
        if v & 32 != 0 && self.scan & 32 == 0 {
            self.player = (self.player + 1) & (self.players - 1);
        }
        self.scan = v;
        if v == 0 {
            // A packet is incomplete until its stop bit ends reception.
            if self.receiving || self.bits != 128 {
                self.packets.clear()
            }
            self.bits = 0;
            self.receiving = true;
            self.scan = 0;
            return;
        }
        if !self.receiving {
            return;
        }
        if v == 48 {
            return;
        }
        if self.bits < 128 {
            if self.bits.is_multiple_of(8) {
                if self.packets.len() >= MAX_COMMAND_BYTES {
                    self.packets.clear();
                    self.receiving = false;
                    return;
                }
                self.packets.push(0)
            }
            if let Some(last) = self.packets.last_mut() {
                *last |= u8::from(v == 16) << (self.bits % 8)
            }
            self.bits += 1;
            return;
        }
        self.receiving = false;
        if v != 32 || self.packets.is_empty() {
            self.packets.clear();
            return;
        }
        if self.packets.len() >= 16 * (self.packets[0] & 7) as usize {
            let p = std::mem::take(&mut self.packets);
            if p.len() >= 16 {
                self.command(&p)
            }
        }
    }
    fn file(&mut self, v: u8) {
        if v & 64 != 0 {
            self.mask = 0
        }
        let base = (v & 63) as usize * 90;
        if base < 4050 {
            for i in 0..360 {
                self.attrs[i] = self.files[base + i / 4] >> (6 - i % 4 * 2) & 3
            }
        }
    }
    fn command(&mut self, p: &[u8]) {
        let cmd = p[0] >> 3;
        let v = p[1];
        match cmd {
            0..=3 => {
                for a in &mut self.pal {
                    a[0] = word(p, 1)
                }
                for (j, k) in [[0, 1], [2, 3], [0, 3], [1, 2]][cmd as usize]
                    .into_iter()
                    .enumerate()
                {
                    for (i, c) in self.pal[k].iter_mut().enumerate().skip(1) {
                        *c = word(p, 1 + j * 6 + i * 2)
                    }
                }
            }
            4 => {
                for b in p[2..].as_chunks::<6>().0.iter().take(v as usize) {
                    for (i, a) in self.attrs.iter_mut().enumerate() {
                        let (x, y) = ((i % 20) as u8, (i / 20) as u8);
                        let region = if x < b[2] || x > b[4] || y < b[3] || y > b[5] {
                            2
                        } else if x == b[2] || x == b[4] || y == b[3] || y == b[5] {
                            match b[0] & 7 {
                                1 => 0,
                                4 => 2,
                                _ => 1,
                            }
                        } else {
                            0
                        };
                        if b[0] & (1 << region) != 0 {
                            *a = (b[1] >> (2 * region)) & 3
                        }
                    }
                }
            }
            5 => {
                for &line in p[2..].iter().take(v as usize) {
                    for (i, a) in self.attrs.iter_mut().enumerate() {
                        if (if line & 128 != 0 { i / 20 } else { i % 20 }) == (line & 31) as usize {
                            *a = (line >> 5) & 3
                        }
                    }
                }
            }
            6 => {
                for (i, a) in self.attrs.iter_mut().enumerate() {
                    let n = if v & 64 != 0 { i / 20 } else { i % 20 };
                    *a =
                        (v >> (match n.cmp(&(p[2] as usize)) {
                            std::cmp::Ordering::Less => 2,
                            std::cmp::Ordering::Equal => 4,
                            _ => 0,
                        })) & 3
                }
            }
            7 => {
                let mut x = v as usize % 20;
                let mut y = p[2] as usize % 18;
                for i in 0..(word(p, 3) as usize).min((p.len() - 6) * 4) {
                    self.attrs[y * 20 + x] = p[6 + i / 4] >> (6 - 2 * (i % 4)) & 3;
                    if p[5] & 1 == 0 {
                        x = (x + 1) % 20;
                        if x == 0 {
                            y = (y + 1) % 18
                        }
                    } else {
                        y = (y + 1) % 18;
                        if y == 0 {
                            x = (x + 1) % 20
                        }
                    }
                }
            }
            10 => {
                for j in 0..4 {
                    let a = 8 * (word(p, 1 + j * 2) & 511) as usize;
                    for i in 0..4 {
                        self.pal[j][i] = word(&self.colors, a + i * 2)
                    }
                }
                if p[9] & 128 != 0 {
                    self.file(p[9])
                }
                if p[9] & 64 != 0 {
                    self.mask = 0
                }
            }
            11 | 19..=21 => {
                self.pending = Some((cmd, v));
                self.signal.clear()
            }
            17 => {
                // Reserved mask 2 exposes only the high counter bit.
                if v & 3 == 2 && self.players == 4 {
                    self.player += 1
                }
                self.players = (v as usize & 3) + 1;
                self.player &= self.players - 1;
            }
            22 => self.file(v),
            23 => self.mask = v & 3,
            _ => (),
        }
    }
    // Reconstruct the first 256 visible tiles from the two DMG video bits.
    // Capture precedes MASK_EN, so frozen pictures still transfer border data.
    fn capture(&mut self, x: usize, y: usize, shade: u8) {
        if x == 0 && y == 0 {
            self.signal.resize(4096, 0);
            self.signal.fill(0);
        }
        let a = (y / 8 * 20 + x / 8) * 16 + (y % 8) * 2;
        if a >= self.signal.len() {
            return;
        }
        self.signal[a] |= (shade & 1) << (7 - x % 8);
        self.signal[a + 1] |= (shade >> 1) << (7 - x % 8);
        if x == 127 && y == 103 {
            match self.pending.take() {
                Some((11, _)) => self.colors.copy_from_slice(&self.signal),
                Some((19, v)) => {
                    let start = (v & 1) as usize * 4096;
                    self.tiles[start..start + 4096].copy_from_slice(&self.signal)
                }
                Some((20, _)) => self.map.copy_from_slice(&self.signal),
                Some((21, _)) => self.files.copy_from_slice(&self.signal),
                _ => (),
            }
            self.signal.clear()
        }
    }
    pub fn pixel(&mut self, x: usize, y: usize, shade: u8) -> Option<u16> {
        if self.pending.is_some() {
            self.capture(x, y, shade)
        }
        match (self.mask, shade) {
            (1, _) => None,
            (2, _) => Some(0),
            // Color zero is transparent in every game and border palette.
            (3, _) | (_, 0) => Some(self.pal[0][0]),
            _ => Some(self.pal[self.attrs[y / 8 * 20 + x / 8] as usize][shade as usize]),
        }
    }
    pub fn composite(&self, x: usize, y: usize, game: Option<u16>) -> u16 {
        let t = word(&self.map, (y / 8 * 32 + x / 8) * 2) as usize;
        let bit = if t & 0x4000 != 0 { x % 8 } else { 7 - x % 8 };
        let a = (t & 255) * 32 + 2 * (if t & 0x8000 != 0 { 7 - y % 8 } else { y % 8 });
        let mut c = 0;
        for (i, d) in [0, 1, 16, 17].iter().enumerate() {
            c |= (((self.tiles[a + d] >> bit) & 1) as usize) << i
        }
        if c == 0 {
            game.unwrap_or(self.pal[0][0])
        } else {
            word(&self.map, 2048 + ((t >> 10) & 3) * 32 + 2 * c)
        }
    }
}
