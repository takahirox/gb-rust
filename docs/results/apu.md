# APU resampling checks

[Issue #7](https://github.com/takahirox/gb-rust/issues/7) measurements on
macOS arm64 with Rust 1.100.1. Run the [core tests](../../crates/gb-core/src/tests.rs)
from the repository root.

```sh
cargo test -p gb-core --locked --release pulse -- --nocapture
cargo test -p gb-core --locked --release full_scale_mix
```

The idle machine routes CH2 to both sides at volume 13. The tests discard
10 frames, then measure the left channel over 60 frames. DMG and CGB gave
the same RMS around the mean in i16 units.

| Frequency register | Tone (Hz) | Point sampling at `69fbaed` | Filtered |
| --- | ---: | ---: | ---: |
| 0x7FF | 131,072 | 6,239.978 | 0.171 |
| 0x7FE | 65,536 | 6,239.978 | 0.153 |
| 0x7FC | 32,768 | 6,239.978 | 0.000 |
| 0x700 | 512 | 6,239.965 | 6,206.142 |

The ultrasonic test failed on `69fbaed` with the new tests applied.
All six filtered cases passed the RMS limit of 62. The strongest non-DC
bin in the first second of the audible control was 512 Hz on both models.
The all-channel test reached both signed 16-bit limits and settled to zero
within 32 samples after power-off. Restoring a mid-tone snapshot reproduced
three frames of stereo PCM exactly.

## Runner and legacy state

```sh
cargo build --locked -p gb-runner --release
node scripts/check.mjs
time target/release/gb-runner target/fixtures/dmg.gb --model dmg --frames 6000 --audio target/game.pcm
```

Elapsed time was 2.010 s at `69fbaed` and 2.691 s with the filter, below
the 12.5 s budget. Both runs wrote 19,287,596 bytes. The [replay checks](replay.txt)
also restore a [compressed version 1 snapshot](../../scripts/dmg-v1.gbstate.gz)
and verify the next frame's dot count, video digest and nonzero audio.
To reproduce the snapshot, build the runner at `69fbaed` and use the
original Star Trail fixture.

```sh
node scripts/fixtures.mjs
target/release/gb-runner target/fixtures/dmg.gb --model dmg --frames 10 --state-out target/dmg-v1.gbstate
gzip -n -9 -c target/dmg-v1.gbstate > scripts/dmg-v1.gbstate.gz
```

## Cross-platform and hardware checks

After the [production build](../../README.md#build-and-play-locally),
`npm --prefix web test` passed all 36 tests, including identical native and
WASM stereo PCM hashes for all seven model and fixture combinations.

The [pinned diagnostics](../verification.md#public-diagnostics) reproduced
[hardware.txt](hardware.txt) byte for byte. All 24 Blargg sound cases passed.
SameSuite APU had 64 passes and the same six unsupported early CGB cases.
Both [acid2 images](acid.txt) still matched all 23,040 pixels. Only the
reported audio peaks changed in those two runs.
