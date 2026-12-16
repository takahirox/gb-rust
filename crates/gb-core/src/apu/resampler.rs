use serde::{Deserialize, Serialize};

include!(concat!(env!("OUT_DIR"), "/step.rs"));

#[derive(Default, Serialize, Deserialize)]
pub(crate) struct Resampler {
    level: [i16; 2],
    pending: [[i64; 2]; TAPS],
}

impl Resampler {
    // Each edge contributes a delayed, band-limited step. Interpolate between
    // adjacent phases using eight more bits of the fractional sample clock.
    pub fn change(&mut self, level: [i16; 2], sample: u32, hz: u32) {
        if level == self.level {
            return;
        }
        let phase = (u64::from(sample) * PHASES as u64 * 256 / u64::from(hz)) as usize;
        let row = phase >> 8;
        let frac = (phase & 255) as i64;
        let [l, r] = self.level;
        let dl = i64::from(level[0]) - i64::from(l);
        let dr = i64::from(level[1]) - i64::from(r);
        self.level = level;
        for (i, pair) in self.pending.iter_mut().enumerate() {
            let weight =
                i64::from(STEP[row][i]) * (256 - frac) + i64::from(STEP[row + 1][i]) * frac;
            pair[0] += dl * weight;
            pair[1] += dr * weight;
        }
    }

    pub fn emit(&mut self, out: &mut Vec<i16>) {
        if out.len() < 96000 {
            const UNIT: i64 = SCALE * 256;
            for (level, correction) in self.level.into_iter().zip(self.pending[0]) {
                let pcm = i64::from(level) + (correction + UNIT / 2).div_euclid(UNIT);
                out.push(pcm.clamp(i16::MIN.into(), i16::MAX.into()) as i16);
            }
        }
        self.pending.copy_within(1.., 0);
        self.pending[TAPS - 1] = [0; 2];
    }

    pub fn valid(&self) -> bool {
        // At most 45 edges per sample, each below 2^16 PCM units with
        // weights below 2^29. Bound imported history well away from overflow.
        self.pending
            .iter()
            .flatten()
            .all(|v| v.unsigned_abs() < 1 << 56)
    }
}
