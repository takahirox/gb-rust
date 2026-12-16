use std::{env, f64::consts::PI, fs, path::PathBuf};

// Integrate a Blackman-windowed 20 kHz sinc to get the response to a unit
// step. Only the correction to an instantaneous step is needed at runtime.
// Sample each phase interval at its midpoint and normalize to unity DC gain.
fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    const TAPS: usize = 32;
    const PHASES: usize = 64;
    const SCALE: i32 = 1 << 20;
    let mut integral = vec![0.0];
    let mut sum = 0.0;
    for i in 0..TAPS * PHASES {
        let t = (i as f64 + 0.5) / PHASES as f64 - TAPS as f64 / 2.0;
        let x = 2.0 * PI * 20000.0 / 48000.0 * t;
        let w = 2.0 * PI * t / TAPS as f64;
        sum += x.sin() / x * (0.42 + 0.5 * w.cos() + 0.08 * (2.0 * w).cos());
        integral.push(sum);
    }
    let table: Vec<[i32; TAPS]> = (0..=PHASES)
        .map(|phase| {
            std::array::from_fn(|i| {
                let correction = integral[(i + 1) * PHASES - phase] / sum - 1.0;
                (correction * f64::from(SCALE)).round() as i32
            })
        })
        .collect();
    let path = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("step.rs");
    fs::write(
        path,
        format!(
            "const SCALE: i64 = {SCALE};
         const PHASES: usize = {PHASES};
         const TAPS: usize = {TAPS};
         static STEP: [[i32; TAPS]; PHASES + 1] = {table:?};"
        ),
    )
    .unwrap();
}
