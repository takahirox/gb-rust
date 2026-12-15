//! MBC7 register mirrors and a 93LC56 in 128 × 16 organization.
use super::*;

#[derive(Default, Serialize, Deserialize)]
enum Stream {
    #[default]
    Start,
    Command(u16, u8),
    Write(Option<u8>, u16, u8),
    Read(u8, u8),
    Done,
}
#[derive(Serialize, Deserialize)]
pub(crate) struct Tilt {
    pub enabled: bool,
    armed: bool,
    pub axes: [u16; 2],
    sample: [u16; 2],
    pins: u8,
    writable: bool,
    stream: Stream,
}
impl Default for Tilt {
    fn default() -> Self {
        Self {
            enabled: false,
            armed: false,
            axes: [0x81d0; 2],
            sample: [0x8000; 2],
            pins: 1,
            writable: false,
            stream: Stream::Start,
        }
    }
}
impl Tilt {
    pub fn read(&self, a: usize) -> u8 {
        match a >> 4 & 15 {
            2 => self.sample[0] as u8,
            3 => (self.sample[0] >> 8) as u8,
            4 => self.sample[1] as u8,
            5 => (self.sample[1] >> 8) as u8,
            6 => 0,
            8 => self.pins,
            _ => 255,
        }
    }
    pub fn write(&mut self, a: usize, v: u8, ram: &mut [u8]) {
        match (a >> 4 & 15, v) {
            (0, 85) => {
                self.sample = [0x8000; 2];
                self.armed = true
            }
            (1, 170) if self.armed => {
                self.sample = self.axes;
                self.armed = false
            }
            (8, _) => {
                let rising = self.pins & 64 == 0 && v & 64 != 0;
                self.pins = v & 194 | self.pins & 1;
                if v & 128 == 0 {
                    self.stream = Stream::Start;
                    self.pins |= 1
                } else if rising {
                    self.clock((v >> 1) & 1, ram)
                }
            }
            _ => (),
        }
    }
    fn clock(&mut self, bit: u8, ram: &mut [u8]) {
        use Stream::*;
        self.pins |= 1;
        self.stream = match self.stream {
            Start if bit == 1 => Command(0, 0),
            Start => Start,
            Command(bits, n) => {
                let cmd = bits << 1 | bit as u16;
                if n < 9 {
                    Command(cmd, n + 1)
                } else {
                    let addr = cmd as u8 & 127;
                    match cmd >> 8 {
                        2 => {
                            self.pins &= !1;
                            Read(addr, 0)
                        }
                        1 => Write(Some(addr), 0, 0),
                        3 => {
                            if self.writable {
                                ram[addr as usize * 2..addr as usize * 2 + 2].fill(255)
                            }
                            Done
                        }
                        _ => match cmd >> 6 & 3 {
                            0 => {
                                self.writable = false;
                                Done
                            }
                            1 => Write(None, 0, 0),
                            2 => {
                                if self.writable {
                                    ram.fill(255)
                                }
                                Done
                            }
                            _ => {
                                self.writable = true;
                                Done
                            }
                        },
                    }
                }
            }
            Write(addr, bits, n) => {
                let data = bits << 1 | bit as u16;
                if n < 15 {
                    Write(addr, data, n + 1)
                } else {
                    if self.writable {
                        for (i, word) in ram.as_chunks_mut::<2>().0.iter_mut().enumerate() {
                            if addr.is_none_or(|a| i == a as usize) {
                                *word = data.to_be_bytes()
                            }
                        }
                    }
                    Done
                }
            }
            Read(addr, n) => {
                let at = (addr as usize & 127) * 2 + (n as usize & 15) / 8;
                self.pins = self.pins & !1 | (ram[at] >> (7 - n % 8)) & 1;
                if n >= 15 {
                    Read(addr.wrapping_add(1) & 127, 0)
                } else {
                    Read(addr, n + 1)
                }
            }
            Done => Done,
        }
    }
}
