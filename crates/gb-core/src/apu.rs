mod resampler;
use super::*;
#[derive(Default, Serialize, Deserialize)]
struct Voice {
    active: bool,
    started: bool,
    duty: u8,
    arm_envelope: bool,
    length: u16,
    volume: u8,
    envelope: u8,
    phase: u8,
    period: u32,
}
#[derive(Default, Serialize, Deserialize)]
pub(crate) struct Apu {
    ch: [Voice; 4],
    step: u8,
    pub skip_edge: bool,
    phase: u8,
    lfsr: u16,
    noise_counter: u16,
    shadow: u16,
    sweep: u8,
    pending_overflow: u8,
    trigger_delay: u8,
    sweeping: bool,
    negated: bool,
    sample: u32,
    wave_access: bool,
    wave_byte: u8,
    // Appended separately in snapshot v2 to preserve the v1 machine layout.
    #[serde(skip)]
    pub resampler: resampler::Resampler,
}
const BASE: [usize; 4] = [0x10, 0x15, 0x1a, 0x1f];
fn freq(io: &[u8], i: usize) -> u16 {
    let a = BASE[i] + 3;
    io[a] as u16 + ((io[a + 1] & 7) as u16) * 256
}
fn period(io: &[u8], i: usize) -> u32 {
    if i == 3 {
        let v = io[0x22];
        ((v & 7) as u32 * 8).max(4)
    } else {
        (2048 - freq(io, i) as u32) * if i == 2 { 2 } else { 4 }
    }
}
fn dac(io: &[u8], i: usize) -> bool {
    if i == 2 {
        io[26] & 128 != 0
    } else {
        io[BASE[i] + 2] & 248 != 0
    }
}
impl Apu {
    pub fn pitch_high(&mut self, io: &mut [u8], index: usize, v: u8, cgb: bool) {
        let i = (index - 20) / 5;
        let ch = &mut self.ch[i];
        let reload = cgb && io[77] & 128 != 0 && ch.started && ch.period == period(io, i);
        io[index] = io[index] & !7 | v & 7;
        if reload {
            ch.period = period(io, i)
        }
    }
    pub fn read(&self, io: &[u8], a: usize, dmg: bool) -> u8 {
        const MASK: [u8; 22] = [
            128, 63, 0, 255, 191, 255, 63, 0, 255, 191, 127, 255, 159, 255, 191, 255, 255, 0, 0,
            191, 0, 0,
        ];
        match a {
            16..=37 => io[a] | MASK[a - 16],
            38 => self
                .ch
                .iter()
                .enumerate()
                .fold(112 | io[38], |v, (i, c)| v | ((c.active as u8) << i)),
            48..=63 if self.ch[2].active => {
                if !dmg || self.wave_access {
                    io[48 + self.ch[2].phase as usize / 2]
                } else {
                    255
                }
            }
            48..=63 => io[a],
            118 | 119 => {
                let i = (a - 118) * 2;
                self.level(io, i) | self.level(io, i + 1) << 4
            }
            _ => 255,
        }
    }
    pub fn write(&mut self, io: &mut [u8], a: usize, v: u8, dmg: bool) {
        if a >= 48 {
            if self.ch[2].active && dmg && !self.wave_access {
                return;
            }
            io[if self.ch[2].active {
                48 + self.ch[2].phase as usize / 2
            } else {
                a
            }] = v;
            return;
        }
        if a == 38 {
            if v & 128 == 0 {
                io[16..38].fill(0);
                self.step = 0;
                self.wave_byte = 0;
                self.phase = 0;
                self.sweeping = false;
                self.pending_overflow = 0;
                self.trigger_delay = 0;
                self.negated = false;
                for ch in &mut self.ch {
                    let len = ch.length;
                    *ch = Voice::default();
                    if dmg {
                        ch.length = len
                    }
                }
            }
            io[38] = v & 128;
            return;
        }
        if a > 37 || a == 21 || a == 31 {
            return;
        }
        let i = (a - 16) / 5;
        let field = (a - 16) % 5;
        let on = io[38] != 0;
        if !on && !(dmg && field == 1) {
            return;
        }
        let old = io[a];
        let divider_reload = a == 34 && self.ch[3].started && self.ch[3].period == period(io, 3);
        if on {
            io[a] = v
        }
        if divider_reload {
            // A write on a reload edge supplies the new divisor. Leaving
            // the undivided clock also realigns to the half-rate clock.
            self.ch[3].period = period(io, 3);
            if old & 7 == 0 && v & 7 != 0 && self.phase & 4 == 0 {
                self.ch[3].period += 4
            }
        }
        if i >= 4 {
            return;
        }
        let ch = &mut self.ch[i];
        let max = if i == 2 { 256 } else { 64 };
        if field == 1 {
            ch.length = max - (v as u16 & (max - 1))
        }
        // On late CGBs, writes to a running envelope may clock or
        // invert its four-bit counter even without a trigger.
        if field == 2 && i != 2 && !dmg && ch.active {
            let enabling = old & 7 == 0 && v & 7 != 0;
            let mut volume = ch.volume;
            if old & 8 == 0 && v & 8 != 0 {
                volume = 15u8
                    .wrapping_sub(volume)
                    .wrapping_sub(u8::from(old & 7 != 0))
            } else if old & 8 != 0 && v & 8 == 0 {
                volume = 0u8.wrapping_sub(volume).wrapping_sub(u8::from(enabling))
            } else if old & 7 == 0 && v & 8 != 0 {
                volume = volume.wrapping_add(1)
            } else if enabling {
                volume = volume.wrapping_sub(1)
            }
            ch.volume = volume & 15;
            if enabling {
                ch.arm_envelope = true;
                ch.envelope = v & 7
            }
            if v & 7 == 0 {
                ch.envelope = 0;
                ch.arm_envelope = false
            }
        }
        if !dac(io, i) {
            ch.active = false
        }
        if a == 16 && v & 0x77 == 0 {
            self.pending_overflow = 0
        }
        if a == 16 && self.negated && v & 8 == 0 {
            ch.active = false
        }
        if field != 4 {
            return;
        }
        let extra = (self.skip_edge || self.step % 2 == 1) && v & 64 != 0;
        if extra && old & 64 == 0 && ch.length > 0 {
            ch.length -= 1;
            if ch.length == 0 {
                ch.active = false
            }
        }
        if v & 128 == 0 {
            return;
        }
        if ch.length == 0 {
            ch.length = max - extra as u16
        }
        if i == 2 && dmg && ch.active && ch.period == 2 {
            let next = ((ch.phase + 1) & 31) as usize / 2;
            if next < 4 {
                io[48] = io[48 + next]
            } else {
                let start = 48 + (next & !3);
                io.copy_within(start..start + 4, 48)
            }
        }
        let restarting = ch.active;
        ch.active = dac(io, i);
        ch.arm_envelope = false;
        ch.period = period(io, i);
        if i < 2 {
            ch.period += if restarting { 4 } else { 8 } + (self.phase & 2) as u32
        }
        ch.volume = io[a - 2] >> 4;
        ch.envelope = io[a - 2] & 7;
        if i == 3 {
            // First rising edge starts part-way through the divider.
            let delay = match (io[34] & 7, self.phase & 4) {
                (0, _) | (_, 4) => 8,
                (1, _) => 12,
                _ => 4,
            };
            self.noise_counter = 0;
            ch.period = ch.period + delay + (self.phase & 2) as u32 + 4 * u32::from(restarting);
            self.lfsr = 32767
        }
        if i == 2 {
            self.wave_access = false;
            ch.period += 6;
            ch.phase = 0
        }
        if i == 0 {
            self.pending_overflow = 0;
            self.trigger_delay = 8;
            self.shadow = freq(io, 0);
            self.negated = false;
            self.sweep = (io[16] >> 4) & 7;
            self.sweeping = io[16] & 119 != 0;
            if self.sweep == 0 {
                self.sweep = 8
            }
            if io[16] & 7 != 0 {
                self.calculate(io[16]);
            }
        }
    }
    fn calculate(&mut self, nr: u8) -> u16 {
        let d = self.shadow >> (nr & 7);
        let next = if nr & 8 != 0 {
            self.negated = true;
            self.shadow - d
        } else {
            self.shadow + d
        };
        if next >= 2048 {
            // Overflow is reported after the serial shifter finishes.
            self.pending_overflow = 4 * ((nr & 7) + 2)
        }
        next
    }
    pub fn sequence(&mut self, io: &mut [u8]) {
        if io[38] == 0 {
            return;
        }
        if std::mem::take(&mut self.skip_edge) {
            return;
        }
        if self.step & 1 == 0 {
            for (i, ch) in self.ch.iter_mut().enumerate() {
                if io[BASE[i] + 4] & 64 != 0 && ch.length > 0 {
                    ch.length -= 1;
                    if ch.length == 0 {
                        ch.active = false
                    }
                }
            }
        }
        if self.step & 3 == 2 && self.sweeping && self.trigger_delay == 0 {
            self.sweep = self.sweep.saturating_sub(1);
            if self.sweep == 0 {
                let n = io[16];
                self.sweep = (n >> 4) & 7;
                if self.sweep == 0 {
                    self.sweep = 8
                } else {
                    let f = self.calculate(n);
                    if f < 2048 && n & 7 != 0 {
                        self.shadow = f;
                        io[19] = f as u8;
                        io[20] = io[20] & 248 | ((f >> 8) as u8);
                        self.calculate(n);
                    }
                }
            }
        }
        if self.step % 2 == 1 {
            for i in [0, 1, 3] {
                let ch = &mut self.ch[i];
                let env = io[BASE[i] + 2];
                if ch.envelope > 0 && (self.step == 7 || ch.arm_envelope) {
                    if std::mem::take(&mut ch.arm_envelope) {
                        ch.envelope = 1
                    }
                    ch.envelope -= 1;
                    if ch.envelope == 0 {
                        ch.envelope = env & 7;
                        ch.volume = if env & 8 != 0 {
                            (ch.volume + 1).min(15)
                        } else {
                            ch.volume.saturating_sub(1)
                        }
                    }
                }
            }
        }
        self.step = (self.step + 1) & 7
    }
    fn level(&self, io: &[u8], i: usize) -> u8 {
        let c = &self.ch[i];
        if !c.active || (i < 2 && !c.started) {
            return 0;
        }
        match i {
            0 | 1 => {
                let duty = c.duty;
                if [128, 129, 225, 126][duty as usize] & (1 << (c.phase & 7)) != 0 {
                    c.volume
                } else {
                    0
                }
            }
            2 => {
                let shift = (io[28] >> 5) & 3;
                let sample = self.wave_byte >> ((1 - c.phase % 2) * 4);
                if shift == 0 {
                    0
                } else {
                    (sample & 15) >> (shift - 1)
                }
            }
            _ => {
                if self.lfsr & 1 == 0 {
                    c.volume
                } else {
                    0
                }
            }
        }
    }
    pub fn tick(&mut self, io: &[u8], dots: u32, hz: u32, out: &mut Vec<i16>) {
        if io[38] != 0 {
            self.phase = self.phase.wrapping_add(dots as u8)
        }
        self.trigger_delay = self.trigger_delay.saturating_sub(dots as u8);
        if self.pending_overflow != 0 {
            self.pending_overflow = self.pending_overflow.saturating_sub(dots as u8);
            if self.pending_overflow == 0 {
                self.ch[0].active = false
            }
        }
        // A wave RAM sample can last just two dots, even at normal CPU
        // speed. Observe both halves of a four-dot cycle in that case.
        for _ in 0..dots / 2 {
            self.resampler.change(self.mix(io), self.sample, hz);
            self.advance(io, 2);
            self.sample += 2 * 48000;
            if self.sample >= hz {
                self.sample -= hz;
                self.resampler.emit(out);
            }
        }
    }

    fn mix(&self, io: &[u8]) -> [i16; 2] {
        let mut stereo = [0; 2];
        for (i, ch) in self.ch.iter().enumerate() {
            if ch.active {
                let v = i16::from(self.level(io, i)) * 2 - 15;
                if io[37] & (0x10 << i) != 0 {
                    stereo[0] += v;
                }
                if io[37] & (1 << i) != 0 {
                    stereo[1] += v;
                }
            }
        }
        stereo[0] *= (1 + i16::from((io[36] >> 4) & 7)) * 60;
        stereo[1] *= (1 + i16::from(io[36] & 7)) * 60;
        stereo
    }

    fn advance(&mut self, io: &[u8], dots: u32) {
        self.wave_access = false;
        for (i, ch) in self.ch.iter_mut().enumerate() {
            if !ch.active {
                continue;
            }
            let mut left = dots;
            while left >= ch.period {
                left -= ch.period;
                ch.period = period(io, i);
                ch.started = true;
                if i < 2 {
                    ch.duty = io[BASE[i] + 1] >> 6
                }
                ch.phase = (ch.phase + 1) & 31;
                if i == 2 {
                    self.wave_access = left == 0;
                    self.wave_byte = io[48 + ch.phase as usize / 2]
                }
                if i == 3 {
                    // The noise register selects a divider bit, not a
                    // new countdown. NR43 writes retain the counter phase.
                    let before = self.noise_counter;
                    self.noise_counter = before.wrapping_add(1);
                    if (!before & self.noise_counter) & (1 << (io[34] >> 4)) == 0 {
                        continue;
                    }
                    let xor = (self.lfsr ^ (self.lfsr >> 1)) & 1;
                    self.lfsr = self.lfsr >> 1 | xor << 14;
                    if io[34] & 8 != 0 {
                        self.lfsr = self.lfsr & !64 | xor << 6
                    }
                }
            }
            ch.period -= left
        }
    }
    pub fn valid(&self, hz: u32) -> bool {
        self.step < 8
            && self.shadow < 2048
            && self.sample < hz
            && self.resampler.valid()
            && self
                .ch
                .iter()
                .all(|c| c.phase < 32 && c.volume <= 15 && c.duty < 4)
    }
}
