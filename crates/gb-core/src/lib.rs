//! An instruction-stepped machine. One cycle is four CPU clocks or two/four LCD dots.
mod apu;
mod bus;
mod cart;
mod cpu;
mod ppu;
mod sgb;
mod tilt;
use bincode::Options;
pub use cart::Cart;
pub use cpu::Cpu;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
pub const DOTS: u64 = 70224;
const SPEED_SWITCH_CYCLES: u16 = 2050;
pub fn sha(data: &[u8]) -> [u8; 32] {
    Sha256::digest(data).into()
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[repr(u8)]
pub enum Model {
    Auto,
    Dmg,
    Cgb,
    Sgb,
    Sgb2,
    Agb,
}
pub const MODELS: [Model; 6] = [
    Model::Auto,
    Model::Dmg,
    Model::Cgb,
    Model::Sgb,
    Model::Sgb2,
    Model::Agb,
];
impl Model {
    fn advanced(self) -> bool {
        matches!(self, Self::Cgb | Self::Agb)
    }
    pub fn hz(self) -> u32 {
        if self == Self::Sgb { 4295454 } else { 4194304 }
    }
}
#[derive(Serialize, Deserialize)]
pub struct Machine {
    pub cpu: Cpu,
    pub cart: Cart,
    pub model: Model,
    pub dots: u64,
    frame_end: u64,
    #[serde(skip)]
    boot: Vec<u8>,
    boot_hash: [u8; 32],
    mapped: bool,
    native: bool,
    io: Vec<u8>,
    ram: Vec<u8>,
    ppu: ppu::Ppu,
    apu: apu::Apu,
    adapter: Option<sgb::Adapter>,
    div: u16,
    reload: bool,
    reloaded: bool,
    dma: u16,
    restarting: bool,
    source: u16,
    // Split the original little-endian u32 stall slot without moving
    // subsequent snapshot fields. DMA counts dots, STOP counts M-cycles.
    stall: u16,
    speed_switch: u16,
    pads: [u8; 4],
    serial_count: u16,
    serial_bits: u8,
    serial_out: u8,
    pub peer: u8,
    #[serde(skip)]
    pub serial: Vec<u8>,
    #[serde(skip)]
    pub audio: Vec<i16>,
}
impl Machine {
    pub fn new(rom: Vec<u8>, model: Model, boot: Vec<u8>) -> Result<Self, String> {
        let cart = Cart::new(rom)?;
        let cgb = cart.rom[323];
        let model = match model {
            Model::Auto if cgb & 128 != 0 => Model::Cgb,
            Model::Auto if cart.supports_sgb() => Model::Sgb,
            Model::Auto => Model::Dmg,
            m => m,
        };
        if cgb == 192 && !model.advanced() {
            return Err("Color-only game requires CGB or AGB".into());
        }
        let mapped = !boot.is_empty();
        if mapped && boot.len() != if model.advanced() { 2304 } else { 256 } {
            return Err("Boot ROM must be 256 bytes for DMG/SGB or 2304 for CGB/AGB".into());
        }
        let native = cgb & 128 != 0 && model.advanced();
        let adapter = matches!(model, Model::Sgb | Model::Sgb2).then(sgb::Adapter::default);
        let mut io = vec![0; 256];
        io[85] = 255;
        io[70] = if model.advanced() { 0 } else { 255 };
        let mut ppu = ppu::Ppu::default();
        let mut apu = apu::Apu::default();
        let cpu = if mapped {
            Cpu::default()
        } else {
            if model.advanced() {
                io[104] = 136;
                io[106] = 144
            }
            io[0] = if adapter.is_some() || model.advanced() {
                48
            } else {
                0
            };
            io[15] = 1;
            io[64] = 145;
            io[71] = 252;
            io[72] = 255;
            io[73] = 255;
            for (a, v) in [
                (38, 128),
                (17, 128),
                (18, 243),
                (36, 119),
                (37, 243),
                (20, if adapter.is_some() { 0 } else { 128 }),
            ] {
                apu.write(&mut io, a, v, !model.advanced())
            }
            ppu.lcd(&mut io, adapter.is_some());
            Cpu::post_boot(model, native, cart.rom[333])
        };
        let div = if mapped {
            0
        } else {
            match model {
                Model::Cgb => 0x2674,
                Model::Agb => 0x2678,
                Model::Sgb | Model::Sgb2 => {
                    // Sending a one in the SGB header saves one M-cycle.
                    let ones = cart.rom[0x104..0x150]
                        .iter()
                        .map(|b| b.count_ones() as u16)
                        .sum::<u16>();
                    0xdc84 - 4 * ones
                }
                _ => 0xabc8,
            }
        };
        Ok(Self {
            cpu,
            cart,
            model,
            dots: 0,
            frame_end: 0,
            boot_hash: sha(&boot),
            boot,
            mapped,
            native,
            io,
            ram: vec![0; 32768],
            ppu,
            apu,
            adapter,
            div,
            reload: false,
            reloaded: false,
            dma: 0,
            restarting: false,
            source: 0,
            stall: 0,
            speed_switch: 0,
            pads: [0; 4],
            serial_count: div.wrapping_add(4),
            serial_bits: 0,
            serial_out: 0,
            peer: 255,
            serial: vec![],
            audio: vec![],
        })
    }
    pub fn color(&self) -> bool {
        self.native || self.mapped && self.model.advanced()
    }
    pub fn players(&self) -> usize {
        self.adapter.as_ref().map_or(1, |s| s.players)
    }
    pub fn frame(&mut self, pads: [u8; 4]) {
        self.buttons(pads);
        self.audio.clear();
        if self.frame_end + DOTS <= self.dots {
            self.frame_end = self.dots
        }
        self.frame_end += DOTS;
        while self.dots < self.frame_end {
            self.step()
        }
    }
    pub fn snapshot(&self) -> Vec<u8> {
        let mut bytes = b"GBSTATE\x02".to_vec();
        bincode::serialize_into(&mut bytes, &(self, &self.apu.resampler)).unwrap();
        bytes.extend(sha(&bytes));
        bytes
    }
    pub fn restore(&mut self, bytes: &[u8]) -> Result<(), String> {
        if !(40..=524288).contains(&bytes.len())
            || &bytes[..7] != b"GBSTATE"
            || !matches!(bytes[7], 1 | 2)
            || sha(&bytes[..bytes.len() - 32]) != bytes[bytes.len() - 32..]
        {
            return Err("Invalid state version, checksum or length".into());
        }
        let options = bincode::DefaultOptions::new()
            .with_fixint_encoding()
            .with_limit(524288)
            .reject_trailing_bytes();
        let payload = &bytes[8..bytes.len() - 32];
        let mut m: Self = if bytes[7] == 1 {
            options.deserialize(payload)
        } else {
            options
                .deserialize(payload)
                .map(|(mut machine, resampler): (Self, _)| {
                    machine.apu.resampler = resampler;
                    machine
                })
        }
        .map_err(|_| "Malformed state")?;
        // Only a mapped CGB/AGB boot ROM can override the header via SYS.
        let firmware_selects_mode = self.model.advanced() && !self.boot.is_empty();
        if m.model != self.model
            || !firmware_selects_mode && m.native != self.native
            || m.boot_hash != self.boot_hash
            || m.mapped && self.boot.is_empty()
            || !self.cart.compatible(&m.cart)
        {
            return Err("State needs the same game, model and boot ROM".into());
        }
        if m.io.len() != 256
            || m.ram.len() != 32768
            || !m.ppu.valid()
            || !m.apu.valid(m.model.hz())
            || m.adapter.is_some() != self.adapter.is_some()
            || m.adapter.as_ref().is_some_and(|s| !s.valid())
            || m.serial_bits > 8
            || m.dma > 162
            || m.stall > 10000
            || m.speed_switch > SPEED_SWITCH_CYCLES
            || m.dots > u64::MAX / 2
            || m.frame_end > m.dots
        {
            return Err("Invalid component state".into());
        }
        m.cart.rom = std::mem::take(&mut self.cart.rom);
        m.boot = std::mem::take(&mut self.boot);
        *self = m;
        Ok(())
    }
}

#[cfg(test)]
mod tests;
