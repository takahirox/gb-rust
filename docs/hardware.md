# Machine architecture and compatibility

The [core](../crates/gb-core/src/lib.rs) owns all emulated time and memory.
It takes input masks and an explicit elapsed time for RTC restoration. It never
reads the filesystem, network, wall clock or browser. The CLI and browser call
the same frame method. The [WASM interface](../crates/gb-wasm/src/lib.rs)
copies bytes through a reusable buffer. A staging slot holds a candidate game
or loaded state until validation and browser storage commit succeed.

## Models

Auto prioritizes header bit 7 at $143, then the $03 enhancement flag at $146.
A $C0 color-only game requires CGB or AGB. These are the bootless settings.
All enter $0100 with SP=$FFFE. Register pairs below are hexadecimal.

| Model | A | BC / DE / HL | Display and timing |
| --- | --- | --- | --- |
| DMG | 01 | 0013 / 00D8 / 014D | DMG ABC class, 4,194,304 dots/s |
| CGB | 11 | 0000 / FF56 / 000D | Native color, later CGB timing |
| CGB with DMG game | 11 | 0000 / 0008 / 007C | Monochrome compatibility, color-only registers gated |
| AGB | 11 | B=01, remaining pairs as CGB | GB Player / GBA backward-compatible startup, changed flags and DIV phase |
| SGB | 01 | 0014 / 0000 / C060 | NTSC clock rounded to 4,295,454 dots/s |
| SGB2 | FF | 0014 / 0000 / C060 | 4,194,304 dots/s |

CGB and AGB use the DMG dot rate with a switchable double-speed CPU in
color mode. A frame spans 70,224 dots, about 59.73 Hz or 61.17 Hz on SGB.
Compare the boot register and divider tests in [the results](results/hardware.txt).
Bootless initialization approximates post-boot registers and RAM. It omits the
startup animation and title-specific BIOS colorization. Pocket and Light
software runs through DMG. Separate MGB, DMG0 and early CGB silicon behavior,
analog display response, ARM execution and GBA ROMs are outside these modes.

A supplied 256-byte boot program maps $0000–00FF. Color models take 2304
bytes and additionally map $0200–08FF. Cartridge headers remain visible.
Writing the disable bit to $FF50 hands control to the cartridge. For DMG
games on CGB and AGB, BGP, OBP0 and OBP1 then index the firmware's
[compatibility palettes](https://github.com/gbdev/pandocs/blob/728441ad545534989550d3f6c39782af43800b3b/src/Power_Up_Sequence.md#compatibility-palettes)
(BG 0, OBJ 0 and OBJ 1). Bootless play keeps the green or grayscale setting.
Size and SHA-256 establish mapping and identity. They cannot verify that an
arbitrary program is functional firmware for a particular revision.

## Execution

- [CPU](../crates/gb-core/src/cpu.rs) decodes base and CB opcodes. Memory
  accesses and idle machine cycles drive the [bus](../crates/gb-core/src/bus.rs).
  An M-cycle spans four CPU clocks, two or four LCD dots. Illegal opcodes
  lock instruction execution. STOP can switch speed or sleep until a joypad
  edge. Oscillator startup transients and exact STOP glitches are approximate.
- The bus models interrupt priority, delayed IME, HALT behavior, WRAM and
  VRAM banks, echo, HRAM and MMIO. DIV falling edges clock TIMA and audio.
  TIMA overflow schedules reload and interrupt for the next M-cycle.
  Serial shifts one bit every 512 CPU clocks, or 16 in CGB fast mode.
  A native peer supplies a repeated byte. External clock users can call
  `link_bit`. The browser has no cable or network link.
- OAM DMA copies one byte per machine cycle after startup. CPU access is
  restricted by source bus and LCD mode. CGB general and HBlank DMA use
  16-byte blocks and CPU stalls. Intra-block races and OAM corruption
  effects are not modeled cycle by cycle.
- [PPU](../crates/gb-core/src/ppu.rs) advances LY, STAT, mode boundaries
  and VBlank. It composes background, window and up to ten objects per line
  with CGB attributes, priority and RGB555 palettes. Mode 3 includes scroll,
  window and object penalties. Rendering at scanline granularity can miss
  mid-line effects. Both acid2 reference images match in the recorded run.
- [APU](../crates/gb-core/src/apu.rs) clocks duty waves, sweep, wave RAM,
  noise LFSR, envelopes and lengths. NR51 routes the four channels and NR50
  scales each side. Every two dots the [resampler](../crates/gb-core/src/apu/resampler.rs)
  checks the stereo mix for changes. Each change contributes a band-limited
  step at its fractional position in the 48 kHz sample clock. A [build script](../crates/gb-core/build.rs)
  integrates a Blackman-windowed sinc with a 20 kHz cutoff. Native and WASM
  interpolate the same fixed-point table across 64 phases. The response lasts
  32 samples with a 16-sample delay. Output saturates to interleaved left/right
  signed 16-bit PCM. See the [audio measurements](results/apu.md).
  DMG wave RAM access and model-specific register behavior differ. The mixer
  omits analog capacitor, speaker and enclosure effects.
- [SGB](../crates/gb-core/src/sgb.rs) and SGB2 accept commands only when
  the [cartridge header](https://github.com/gbdev/pandocs/blob/728441ad545534989550d3f6c39782af43800b3b/src/The_Cartridge_Header.md)
  contains $03 at $0146 and $33 at $014B. The adapter decodes JOYP packets, PAL01/23/03/12,
  ATTR_BLK/LIN/DIV/CHR, PAL_SET/TRN, ATTR_SET/TRN, CHR_TRN, PCT_TRN,
  MASK_EN and MLT_REQ. Transfers reconstruct 256 visible tiles from the LCD
  shade signal before masking. This takes one scan instead of reproducing
  the adapter's multi-frame readout. The 32×28 [border map](https://github.com/gbdev/pandocs/blob/728441ad545534989550d3f6c39782af43800b3b/src/SGB_Command_Border.md)
  overlays the entire display. Border color zero reveals the game inside
  the 160×144 window at (48,40) and the [shared backdrop](https://github.com/gbdev/pandocs/blob/728441ad545534989550d3f6c39782af43800b3b/src/SGB_Color_Palettes.md)
  outside it. Freeze, black and backdrop masks affect the game.
  Unimplemented commands include SNES sound, code execution, object transfers
  and system menu functions. No SNES CPU, PAL adapter or timing-exact packet
  rejection is emulated.

## Cartridge matrix

[Cartridge decoding](../crates/gb-core/src/cart.rs) checks the header checksum,
exact power-of-two file size from 32 KiB through 8 MiB, type and RAM geometry.
Logo and global checksum are intentionally optional for homebrew. Unrecognized
boards and inconsistent sizes fail before the active machine changes.
Maximum capacities below are decoder limits. See the [fixture results](results/replay.txt)
and [component tests](../crates/gb-core/src/tests.rs) for direct evidence.

| Header / family | Result | Behavior and evidence |
| --- | --- | --- |
| 00, 08–09 ROM | PASS | Fixed 32 KiB, up to 8 KiB RAM. Plain and Super fixtures |
| 01–03 MBC1 | PASS | [Up to 32 KiB RAM with ROMs through 512 KiB, up to 8 KiB RAM with 1 or 2 MiB ROMs](https://github.com/gbdev/pandocs/blob/728441ad545534989550d3f6c39782af43800b3b/src/MBC1.md). Mode-dependent lower window. Bank and Mooneye tests |
| MBC1M | PASS | 1 MiB multicart with up to 8 KiB RAM detected by repeated header and matching logo area at $40000, four-bit sub-bank. Multi fixture and Mooneye |
| 05–06 MBC2 | PASS | Address bit 8 gating, 256 KiB ROM, mirrored 512 nibbles. Two diagnostic |
| 0F–13 MBC3 | PASS | 2 MiB ROM, 32 KiB RAM, clock for 0F/10. Latch, halt, elapsed time and sticky 512-day overflow tests |
| MBC30 | PASS | Extended MBC3 layout selected above 2 MiB ROM or 32 KiB RAM. Up to 4 MiB and 64 KiB. Bank tests and MBC30 fixture |
| 19–1E MBC5 | PASS | 9-bit bank, 8 MiB ROM, 128 KiB RAM or 64 KiB with rumble. Five diagnostic and boundary tests. Optional vibration pulse on first standard pad |
| FF HuC1 | PASS | 2 MiB ROM, 32 KiB RAM, register-level IR input/output. HuC diagnostic and simulated pins. No physical IR peer |
| 22 MBC7 | PASS with limits | Up to 2 MiB, [serial EEPROM](../crates/gb-core/src/tilt.rs), write enable, read/write/erase and latched tilt. Tilt diagnostic and pin tests. Immediate programming, digital ±112 input about $81D0, no motion sensor or physical calibration |
| 0B–0D MMM01 | UNSUPPORTED | The reset menu mapping and one-way bank lock require a separate decoder |
| 20 MBC6 | UNSUPPORTED | Split 8 KiB windows and flash programming/erase state have no backing device |
| FC Pocket Camera | UNSUPPORTED | Sensor capture, exposure and tile processing pipeline absent. No camera access or upload |
| FD TAMA5 | UNSUPPORTED | Nibble command protocol and calendar registers differ from MBC3 |
| FE HuC3 | UNSUPPORTED | No command-driven RTC, IR and sound peripheral implementation |
| Other licensed or unlicensed types | UNSUPPORTED | No verified mapping or peripheral fixture. Unknown type returns an error |

The rejection cases for 0B–0D, 20 and FC–FE run in `invalid_and_special_media`.
Passing a fixture establishes the listed behaviors only. These tests use
original programs and public diagnostics. No commercial title was tested.
Hardware references include [Pan Docs at 728441ad](https://github.com/gbdev/pandocs/tree/728441ad545534989550d3f6c39782af43800b3b/src)
(CC0), including its power-up sequence, memory controller and SGB transfer
chapters. [Verification](verification.md) records independent ROM revisions.
