use super::*;
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
enum Board {
    Plain,
    One,
    Multi,
    Two,
    Three,
    Thirty,
    Five,
    Rumble,
    Huc,
    Seven,
}
use Board::*;

#[derive(Serialize, Deserialize, Default, Clone)]
struct Clock {
    live: [u8; 5],
    latched: Option<[u8; 5]>,
    edge: u8,
    sub: u32,
}
impl Clock {
    fn advance(&mut self, s: u64) {
        let [sec, min, hr, d, hi] = self.live;
        if hi & 64 != 0 || s == 0 {
            return;
        }
        let total = s.saturating_add(
            sec as u64
                + 60 * min as u64
                + 3600 * hr as u64
                + 86400 * (d as u64 + 256 * (hi as u64 & 1)),
        );
        let days = total / 86400;
        self.live = [
            (total % 60) as u8,
            (total / 60 % 60) as u8,
            (total / 3600 % 24) as u8,
            days as u8,
            hi & 128 | ((days >> 8) as u8 & 1) | if days >= 512 { 128 } else { 0 },
        ]
    }
}
#[derive(Serialize, Deserialize)]
pub struct Cart {
    #[serde(skip)]
    pub rom: Vec<u8>,
    pub hash: [u8; 32],
    board: Board,
    bank: u16,
    sel: u8,
    mode: bool,
    enabled: bool,
    ram: Vec<u8>,
    pub rtc: bool,
    clock: Clock,
    pub rumble: bool,
    pub ir_in: bool,
    pub ir_out: bool,
    tilt: tilt::Tilt,
}
fn header(r: &[u8]) -> bool {
    r.len() >= 336
        && r[0x134..=0x14c]
            .iter()
            .fold(0u8, |a, b| a.wrapping_sub(*b).wrapping_sub(1))
            == r[0x14d]
}
impl Cart {
    pub fn new(rom: Vec<u8>) -> Result<Self, String> {
        if !header(&rom) {
            return Err("Invalid cartridge header checksum or truncated file".into());
        }
        let size = rom[0x148];
        if size > 8 || rom.len() != 32768usize << size {
            return Err("ROM size does not match header".into());
        }
        let kind = rom[0x147];
        let ram = *([0, 2048, 8192, 32768, 131072, 65536]
            .get(rom[0x149] as usize)
            .ok_or("Invalid RAM size")?);
        let (board, max_size, max_ram) = match kind {
            0 | 8 | 9 => (Plain, 0, 8192),
            1..=3
                if size == 5
                    && header(&rom[0x40000..])
                    && rom[0x104..0x134] == rom[0x40104..0x40134] =>
            {
                (Multi, 5, 8192)
            }
            // Large MBC1 boards use the RAM bank lines for ROM addressing.
            1..=3 => (One, 6, if size >= 5 { 8192 } else { 32768 }),
            5 | 6 => (Two, 3, 0),
            15..=19 if ram > 32768 || size > 6 => (Thirty, 7, 65536),
            15..=19 => (Three, 6, 32768),
            25..=27 => (Five, 8, 131072),
            28..=30 => (Rumble, 8, 65536),
            34 => (Seven, 6, 0),
            255 => (Huc, 6, 32768),
            _ => return Err(format!("Unsupported cartridge type 0x{kind:02X}")),
        };
        if size > max_size
            || ram > max_ram
            || (ram != 0 && matches!(kind, 0 | 1 | 5 | 6 | 15 | 17 | 25 | 28))
        {
            return Err("Mapper cannot address declared ROM/RAM".into());
        }
        Ok(Self {
            hash: sha(&rom),
            rom,
            board,
            bank: 1,
            sel: 0,
            mode: false,
            enabled: matches!(board, Plain | Huc),
            ram: match board {
                Two => vec![0; 512],
                Seven => vec![255; 256],
                _ => vec![0; ram],
            },
            rtc: matches!(kind, 15 | 16),
            clock: Clock::default(),
            rumble: false,
            ir_in: false,
            ir_out: false,
            tilt: tilt::Tilt::default(),
        })
    }
    pub fn supports_sgb(&self) -> bool {
        self.rom[0x146] == 3 && self.rom[0x14b] == 0x33
    }
    pub fn compatible(&self, other: &Self) -> bool {
        self.hash == other.hash
            && self.ram.len() == other.ram.len()
            && self.board == other.board
            && self.rtc == other.rtc
            && other.clock.sub < 4_295_455
    }
    fn ram_addr(&self, a: usize) -> Option<usize> {
        if self.ram.is_empty() || !self.enabled {
            return None;
        }
        let b = match self.board {
            One | Multi if !self.mode => 0,
            Three if self.sel >= 4 => return None,
            Thirty if self.sel >= 8 => return None,
            _ => self.sel as usize,
        };
        Some((b * 8192 + (a & 8191)) % self.ram.len())
    }
    pub fn read(&self, a: usize) -> u8 {
        if a < 0x8000 {
            let high = match self.board {
                Multi => (self.sel as usize) << 4,
                One => (self.sel as usize) << 5,
                _ => 0,
            };
            let bank = if a < 0x4000 {
                if self.mode { high } else { 0 }
            } else {
                high | self.bank as usize
            };
            return self.rom[(bank * 16384 + (a & 16383)) % self.rom.len()];
        }
        if self.board == Seven {
            return if self.enabled && self.tilt.enabled && a < 0xb000 {
                self.tilt.read(a)
            } else {
                255
            };
        }
        if self.board == Huc && !self.enabled {
            return 0xc0 | u8::from(self.ir_in);
        }
        if self.enabled && self.rtc && (8..=12).contains(&self.sel) {
            return self.clock.latched.unwrap_or(self.clock.live)[self.sel as usize - 8];
        }
        self.ram_addr(a).map_or(255, |i| {
            self.ram[i] | if self.board == Two { 240 } else { 0 }
        })
    }
    pub fn write(&mut self, a: usize, v: u8) {
        if a >= 0xa000 {
            if self.board == Seven {
                if self.enabled && self.tilt.enabled && a < 0xb000 {
                    self.tilt.write(a, v, &mut self.ram)
                }
                return;
            }
            if self.board == Huc && !self.enabled {
                self.ir_out = v & 1 != 0;
                return;
            }
            if let Some(i) = self.ram_addr(a) {
                self.ram[i] = if self.board == Two { v & 15 } else { v }
            } else if self.enabled && self.rtc && (8..=12).contains(&self.sel) {
                let i = self.sel as usize - 8;
                self.clock.live[i] = v & [63, 63, 31, 255, 193][i];
                if i == 0 {
                    self.clock.sub = 0
                }
            }
            return;
        }
        match (self.board, a) {
            (Plain, _) => (),
            (Two, 0..=0x3fff) => {
                if a & 256 == 0 {
                    self.enabled = v & 15 == 10
                } else {
                    self.bank = (v & 15).max(1) as u16
                }
            }
            (Huc, 0..=0x1fff) => self.enabled = v != 14,
            (_, 0..=0x1fff) => self.enabled = v & 15 == 10,
            (Five | Rumble, 0x2000..=0x2fff) => self.bank = self.bank & 256 | v as u16,
            (Five | Rumble, 0x3000..=0x3fff) => self.bank = self.bank & 255 | ((v as u16 & 1) << 8),
            (_, 0x2000..=0x3fff) => {
                self.bank = match self.board {
                    One => (v & 31).max(1),
                    Multi => (v & 31).max(1) & 15,
                    Three => (v & 127).max(1),
                    Thirty => v.max(1),
                    _ => v & 127,
                } as u16
            }
            (Seven, 0x4000..=0x5fff) => self.tilt.enabled = v == 64,
            (_, 0x4000..=0x5fff) => {
                self.sel = match self.board {
                    Rumble => {
                        self.rumble = v & 8 != 0;
                        v & 7
                    }
                    One | Multi | Huc => v & 3,
                    _ => v & 15,
                }
            }
            (One | Multi, _) => self.mode = v & 1 != 0,
            (Three | Thirty, _) if self.rtc => {
                if self.clock.edge == 0 && v == 1 {
                    self.clock.latched = Some(self.clock.live)
                }
                self.clock.edge = v
            }
            _ => (),
        }
    }
    pub fn set_tilt(&mut self, axes: [i16; 2]) {
        self.tilt.axes = axes.map(|n| 0x81d0u16.saturating_add_signed(n));
    }
    pub fn tick(&mut self, dots: u32, hz: u32) {
        if self.rtc && self.clock.live[4] & 64 == 0 {
            self.clock.sub += dots;
            self.clock.advance((self.clock.sub / hz) as u64);
            self.clock.sub %= hz
        }
    }
    pub fn advance(&mut self, seconds: u64) {
        self.clock.advance(seconds)
    }
    pub fn save(&self, now: u64) -> Vec<u8> {
        if !self.rtc {
            return self.ram.clone();
        }
        let mut data = b"GBRTC\x01".to_vec();
        data.extend(self.hash);
        data.extend(now.to_le_bytes());
        data.extend(self.clock.live);
        data.extend(self.clock.sub.to_le_bytes());
        data.extend(&self.ram);
        data.extend(sha(&data));
        data
    }
    pub fn load(&mut self, data: &[u8], now: u64) -> Result<(), String> {
        if data.len() == self.ram.len() && !self.rtc {
            self.ram.copy_from_slice(data);
            return Ok(());
        }
        if !self.rtc
            || data.len() != self.ram.len() + 87
            || &data[..6] != b"GBRTC\x01"
            || data[6..38] != self.hash
            || sha(&data[..data.len() - 32]) != data[data.len() - 32..]
        {
            return Err("Incompatible save length, RTC or cartridge identity".into());
        }
        let sub = u32::from_le_bytes(data[51..55].try_into().unwrap());
        if sub >= 4_295_455 {
            return Err("Invalid RTC phase".into());
        }
        self.clock = Clock {
            live: data[46..51].try_into().unwrap(),
            sub,
            ..Clock::default()
        };
        self.advance(now.saturating_sub(u64::from_le_bytes(data[38..46].try_into().unwrap())));
        self.ram.copy_from_slice(&data[55..data.len() - 32]);
        Ok(())
    }
}
