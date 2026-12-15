# Verification for [Issue #3](https://github.com/takahirox/gb-rust/issues/3)

Local run on macOS arm64 with rustc 1.100.1, Node 26.12.1, npm 11.20.0,
Playwright 1.66.0 Chromium headless shell and Python 3.13.13. Use the
[build and test instructions](../README.md#build-and-play-locally) from the
repository root. Cargo and npm lockfiles are committed. No game download or
firmware is required for the workspace, fixture or browser checks.

## Pre-merge evidence

| Criterion | Procedure and expected result | Observed locally |
| --- | --- | --- |
| AC1 | Run the README formatter, strict Clippy, workspace tests, release WASM and runner builds, npm ci, build and git diff checks. Expect clean exits | PASS. 20 Rust tests, both release targets, locked installs, production build and whitespace checks succeeded |
| AC2 | Run core tests and the public suite procedure below. Expect applicable signatures and exact RGBA | PASS on pinned inputs. 208 passes, 11 unsupported silicon cases and two exact acid2 comparisons |
| AC3 | Run `node scripts/check.mjs` and component tests for media geometry, boot mapping, clock, multiplayer and mapper registers | PASS. [Replays](results/replay.txt) and [board matrix](hardware.md#cartridge-matrix) include six self-checking cartridge programs, synthetic boot programs and expected rejection cases |
| AC4 | Compare replay state bytes, movement, score, audio and final frames across native and WASM | PASS. 15 native paths and seven browser/native pairs. Same final RGBA and full stereo PCM hashes for each pair. Restored continuation repeated identically |
| AC5 | Inspect screenshots and assert aspect, containment, stationary controls, video and panel separation | PASS. [62 captures](parity.md) from the local production build, including color, monochrome, SGB, picker and quota cases |
| AC6 | Run Chromium input and playback tests. Expect release on blur, tab suspension, rate and audio changes, bounded reverse history and persistent preferences | PASS. [Player tests](../web/test/player.spec.js) include simulated controller, simultaneous touch, keyboard and touch transitions during delayed autosaves, all eight speeds, gain, reversed samples, paused rewind, model settings, native fullscreen and fallback |
| AC7 | Exercise user data operations, invalid inputs and failed commits without crossing profiles or losing the current game | PASS. File cancel, same-name library entries, state selection during delayed removal, overwrite, import/export, version, length, game, model and firmware checks, native retention, running and halted RTC across repeated departures, stale checkpoint, rejected Play/Pause writes and retries, quota, denied storage and concurrent writer covered |
| AC8 | Run `npm --prefix web test` and `npm --prefix web run audit` against dist | PASS. [Browser log](results/browser.txt), 13 allowed files and 12 shell digests. Offline reload, local import, save/load, resume, request origin, [bad and interrupted installs, two clients and independent caches](../web/test/update.spec.js) checked |
| AC9 | Inspect commands, links, artifacts and workflow. Require a passing hosted PR run on the reviewed revision | Local inspection and actionlint PASS. Hosted run PENDING. No PR or deployment performed here |

## Native replay and diagnosis

[Star Trail and board checks](../scripts/fixtures.mjs) are original SM83
programs assembled from source by Node into `target/fixtures`. Run
`node scripts/fixtures.mjs` to generate them alone, or run the complete checks
with the release binary built. The tests use synthetic programs in place of
proprietary startup firmware. The board checks emit OK only after their bank,
register and peer checks. The CLI exits nonzero on an invalid option, media
or failed assertion.

```sh
cargo build --locked -p gb-runner --release
node scripts/check.mjs
target/release/gb-runner target/fixtures/dmg.gb --model dmg --frames 60 \
  --input scripts/replay.txt --checkpoints target/trace --video target/frame.rgba \
  --audio target/game.pcm --save-out target/game.sav --state-out target/game.gbstate \
  --expect 118495d907d3a81ad42ad4695ee845a1b70d48f4293cf9573b8afe586be27609
target/release/gb-runner target/fixtures/dmg.gb --state-in target/game.gbstate --frames 10
target/release/gb-runner target/fixtures/dmg.gb --save-in target/game.sav --cycles 702240
target/release/gb-runner target/fixtures/check-clock.gb --peer 5a --frames 2 --expect-serial OK
```

- `--model` accepts auto (default), dmg, cgb, agb, sgb or sgb2. `--boot FILE`
  overrides bootless initialization. `--now N` sets the Unix time for native
  save input and output, default zero for deterministic runs.
- Choose a frame count (default 60) or a dot budget. The final instruction
  completes even if it crosses the deadline. Checkpoint lines give zero-based
  frame, absolute dots and video SHA-256.
- [Replay input](../scripts/replay.txt) has a decimal frame number followed by
  one to four hexadecimal held masks. Bits 0 through 7 are Right, Left, Up,
  Down, A, B, Select and Start. Each row replaces all pads until the next.
  This replay moves right at frame 10, collects with A at 38, moves down
  at 40 and releases at 52. On the ordinary RAM builds the first four
  bytes finish at `60 5c 15 01` (X, Y, next star X, score). Plain ROM uses
  work RAM and MBC2 retains only a score nibble.
- `--video` writes row-major RGBA8, grayscale for DMG, 160×144 or 256×224
  on SGB. `--audio` writes 48 kHz signed little-endian i16 stereo.
  `--dump` writes a 64 KiB bus view. `--serial` writes up to 64 KiB of
  transmitted bytes. `--peer` selects the repeated incoming byte in hex.
  `--expect` and `--expect-save` take SHA-256 hex, `--expect-regs` takes
  BC/DE/HL hex, and `--expect-serial` takes a substring.
- [Recorded results](results/replay.txt) include each ROM hash, model, color
  flag, player count, dots, PC, registers, PCM peak, frame hash and save
  hash. [Browser tests](../web/test/player.spec.js) compare DMG, DMG on CGB,
  dual on DMG, native CGB, SGB, SGB2 and AGB with identical inputs.

## Public diagnostics

These optional downloads reproduce the local hardware review. They never run
in the shipped app. No third-party ROM is tracked or published. Install
[WLA-DX v10.6](https://github.com/vhelin/wla-dx/releases/tag/v10.6)
and [RGBDS 0.6.1](https://github.com/gbdev/rgbds/releases/tag/v0.6.1).
Set WLA_BIN and RGBDS6_BIN to their respective binary directories. Use Git,
curl, make and Python 3. Run after building the runner and installing web
dependencies. Use a fresh `target/research` when changing assemblers.

```sh
python3 scripts/prepare-public.py
python3 scripts/external.py
node scripts/acid.mjs
```

[Preparation](../scripts/prepare-public.py) fetches exact revisions, checks
tracked inputs and verifies acid release hashes. [The harness](../scripts/external.py)
prints status, selected model, frame budget, binary and actual marker per
case. It exits nonzero for a failing applicable test. [Full pinned results](results/hardware.txt)
cover the listed suites. Interactive, manual-only and madness directories
are outside this automated run.

| Source and license | Scope and expected result | Actual |
| --- | --- | --- |
| [Blargg collection c240dd7d](https://github.com/retrio/gb-test-roms/tree/c240dd7d700e5c0b00a7bbba52b53e4ee67b5f15), no blanket redistribution license assumed | DMG and CGB CPU instructions, instruction and memory timing via serial Passed, each model's 12 sound singles via A000–A003 = 00 DE B0 61 | PASS 30, including all 11 CPU groups per model |
| [Mooneye 31510e12](https://github.com/Gekkio/mooneye-test-suite/tree/31510e12eea6286d36eea060a6adde755e1067aa), MIT | acceptance, emulator-only and misc, BC/DE/HL = 0305080D1522 | PASS 106. UNSUPPORTED 5 for DMG0, MGB startup or CGB0 |
| [SameSuite f15645fb](https://github.com/LIJI32/SameSuite/tree/f15645fb049a47ea235f6d2c9a033e72d8087901), X11 | All 78 generated ROMs, same Fibonacci signature, later CGB, AGB and SGB paths | PASS 72 including both HDMA cancellation cases. UNSUPPORTED 6 for revision-specific early CGB APU cases |
| [dmg-acid2 8a98ce73](https://github.com/mattcurrie/dmg-acid2/tree/8a98ce731f96dde032ffb22ec36dc985d78fdb18), MIT | Release v1.0, DMG, 60 frames, reference-dmg.png | PASS 23,040 of 23,040 pixels |
| [cgb-acid2 04c6ca40](https://github.com/mattcurrie/cgb-acid2/tree/04c6ca40cf75b6a93513fe596de4ab797efaff97), MIT | Release v1.0, CGB, 60 frames, reference.png | PASS 23,040 of 23,040 pixels |

[Acid output](results/acid.txt) contains the ROM and RGBA hashes. The
[comparison](../scripts/acid.mjs) checks all four bytes of every decoded
reference pixel. Unsupported rows report the actual registers observed on
the nearest available model. They are excluded from pass counts.

### HDMA cancellation

The [original SameSuite commit](https://github.com/LIJI32/SameSuite/commit/40f608914f965116e7b6f37637b56572e3b28004)
reports confirmation on CGB-B, CGB-D and AGS-001. The core follows that
evidence where it conflicts with the [pinned Pan Docs FF55 rule](https://github.com/gbdev/pandocs/blob/728441ad545534989550d3f6c39782af43800b3b/src/VDMA.md).
Both [LCD off](https://github.com/LIJI32/SameSuite/blob/f15645fb049a47ea235f6d2c9a033e72d8087901/dma/hdma_lcd_off.asm#L22)
and [mode 0](https://github.com/LIJI32/SameSuite/blob/f15645fb049a47ea235f6d2c9a033e72d8087901/dma/hdma_mode0.asm#L22)
write `0x83`, read `0x02` after one block, then write `0x00` to cancel.
The runner's `--model cgb --frames 180 --dump target/hdma.bin` now shows
`02 80` at `$8820–8821` in both tests. The core uses the low seven bits of
the cancellation write with bit 7 set. The nonzero write in the Rust test
checks this interpretation separately from the two hardware-tested cases.

### Alternate assembler experiment (before the HDMA fix)

Set RGBDS1_BIN to the directory containing [RGBDS 1.0.4](https://github.com/gbdev/rgbds/releases/tag/v1.0.4)
and run `python3 scripts/prepare-public.py --rgbds1` then
`python3 scripts/external.py --rgbds1`. This second command **exits 1**.
[Full alternate results](results/rgbds1.txt) show 66 PASS, 6 UNSUPPORTED
and 6 FAIL. Both pulse channels fail stop_div and volume_div. Channel 1
also fails sweep and sweep_restart.

The same source produces different timing in these six binaries. For
example, the DIV write in channel_1_stop_div is `E0 04` at $0612 with
0.6.1 and `EA 04 FF` at $0615 with 1.0.4. The latter takes one more
M-cycle. All six switch from short to long DIV writes while retaining the
test's expected tables. Use the recorded 0.6.1 build to reproduce the
baseline. The alternate binaries have no independent physical result here.
A controlled check isolates this difference. After the alternate build, run
`python3 scripts/compare-div.py`. It makes separate copies under target,
changes only `ld [rDIV], a` to explicit `ldh [rDIV], a` and rebuilds with
1.0.4, leaving upstream sources and expected tables untouched. [All six
copies pass](results/div.txt) with the short instruction. The rebuilt
binaries differ from the pinned files elsewhere. This experiment separates
the effect of DIV timing from assembler version alone. It does not count
the original alternate failures as passes.

## Release gate

The [workflow](../.github/workflows/ci-pages.yml) verifies pull requests
to main and pushes to main. Local workflow validation used
`go run github.com/rhysd/actionlint/cmd/actionlint@v1.7.9 .github/workflows/ci-pages.yml`.
The verify job has read access to repository contents. Only a main push
uploads the tested and audited web/dist. The dependent publish job has
Pages write and OIDC permissions. It deploys that artifact without rebuilding.

The [build](../web/build.js) hashes every shell asset and the worker source
into a release ID. The [worker](../web/sw.js) installs one integrity-checked
batch. New versions wait for old clients to close. Activation cleans only
obsolete caches with the same scope prefix. Fetches are restricted to the
shell list and never add user data to the cache. The [audit](../web/audit.js)
checks the file allowlist, hashes, WASM, manifest, icon dimensions, CSP and
network references.

Use Refs #3 while AC9 is pending. Resume release review when hosted checks
for the updated commit are available. Record the actual PR head and run
links, reconfirm the assembler distinction and rerun affected checks on
changes. No Pages settings or device installation are required for local
verification.

After complete merge and Issue closure, verify the published SHA at
[the player URL](https://takahirox.github.io/gb-rust/), HTTPS asset paths,
console, desktop and mobile layouts, sound, input, save/resume, service
worker scope, offline reopening and standalone installation on available
devices. Record results and unavailable devices on the merged PR or closed
Issue. Publication and physical installation remain unverified here.
