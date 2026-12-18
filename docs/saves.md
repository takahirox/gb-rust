# Saves, recovery and rewind

## Choosing what to keep

The game library identifies a file by SHA-256 over the entire ROM. File names
are labels. **Save data** starts with Save 1. Selecting a different profile,
choosing New save or duplicating the current one restarts from that profile.
A duplicate copies native progress only. Import creates another profile.
Removal requires confirmation and is disabled for the active profile or any
profile with attached states. To remove an old profile, switch to it, export
and remove its states, then switch away and remove the profile.

**Save state** selects a target. New state followed by Save creates a dated
entry with a screenshot. Saving again replaces that entry. Load restores
exactly that machine, including cartridge memory, clock and peripheral state.
Imported snapshots become separate entries. Selecting a target or importing
one leaves the machine running from its current position until Load. A model
or firmware change can make an older entry unavailable until you switch back.

**Back up before loading or rewinding.** Duplicate the profile or use Export
current and keep the downloaded file outside browser storage. Export
individual states separately. Keep matching game and boot files. A state
loaded into a different profile of the same game replaces that profile's
native progress. Save data can be portable across emulator versions even
when snapshots are incompatible.

## Browser storage

[Storage](../web/src/storage.js) uses IndexedDB database `gb-rust:<base path>`,
version 1, with one records store. Metadata holds library labels, settings,
per-game model and local firmware associations, profile and selected state IDs,
previews and last session. ROM bytes, native records and state payloads use
separate keys. Native records are indexed by ROM digest and profile UUID.
Manual states use fresh UUIDs referenced from their profile. Only static app
assets enter the service worker cache.

The player refreshes the separate automatic snapshot and native save about
every five seconds of active changes, on Play/Pause, before switching,
and on visibility loss or page departure where possible. Resume verifies
the metadata token, time, ROM, profile, model, firmware and snapshot. A bad
checkpoint falls back to the native record. Resume keeps the Play/Pause
setting and selected target without reading or writing a manual snapshot.
Removing a game deletes its remembered ROM and clears its last session.
Reimporting identical bytes reconnects retained profiles, states and settings.

Writes are queued and atomic. A transaction checks the metadata revision
before updating binary records and metadata together. Another tab's newer
revision blocks a stale writer even for different games. Export current
progress from the stale tab, close it, reopen the latest session and import
the backup as a separate profile. Retry is useful for temporary failures or
after freeing space. A failed flush keeps the previous durable transaction
and live machine. A failed manual save must be repeated after recovery.
A denied database prevents opening games until access is restored.
A failed game selection leaves the staged replacement inactive. Retry in the
picker or More repeats the attempted open. Choose another game to supersede
it. A temporary read failure on startup also allows Retry. Quick Save takes
a preview and snapshot in one turn on the serialized write queue. Input and
emulation continue while IndexedDB commits. A queued action cannot cross a
game, profile or target change.

The browser may evict data. Once per page, a user opening a game or using
Save triggers a best-effort check and request for persistence. Automatic
resume and checkpoints never request it. **Settings → Request persistent
storage** lets you ask explicitly and see the result. Permission applies
to the origin (scheme, host and port), so sibling projects on the same
origin can share it. A grant can reduce eviction. It cannot protect against
data clearing, device loss or interrupted writes. An abrupt shutdown can lose the interval since
the last successful transaction. Private browsing, other origins, other
browser profiles and installed apps may use separate or temporary storage.

## File formats

- **.sav** is the exact raw RAM length for the selected board. MBC2 uses
  512 bytes with meaningful low nibbles. MBC7 uses 128 big-endian EEPROM
  words. A cartridge without native memory has an empty payload. Raw bytes
  have no game identifier. Check the source before importing.
- **.gbrtc** version 1 is mandatory on RTC boards. In order it contains
  ASCII `GBRTC`, byte 1, 32-byte ROM SHA-256, little-endian u64 Unix seconds,
  five live registers (seconds, minutes, hours, day low, day high/flags),
  little-endian u32 fractional dots, RAM, then SHA-256 of all preceding
  bytes. The overhead is 87 bytes. Raw RAM alone is rejected for RTC games.
  Running time uses emulated dots. On native load, automatic resume or
  return from a hidden tab the clock advances by nonnegative elapsed seconds
  unless halted. Manual load and rewind preserve the captured time.
- **.gbstate** version 2 contains ASCII `GBSTATE`, byte 2, the version 1
  [Machine](../crates/gb-core/src/lib.rs) payload, the audio filter state and
  a SHA-256 trailer covering the header and payload. Encoding uses bincode
  1.3.3 in declaration order with fixed-width little-endian fields. The
  machine stores CPU, buses, DMA, serial shift state, timers, input, frame
  deadline, PPU, APU (including sample clock), SGB transfers and cartridge.
  It stores ROM and boot digests and omits media, emitted audio and serial logs.
  The filter adds 516 bytes for the last mixer levels (two i16 values)
  and 32 pending stereo corrections (pairs of i64 values, earliest first).
  Each pair stores left then right. This preserves PCM across load and rewind.

  Version 1 files have byte 1 and omit the filter extension. They still load
  with their original sample clock and an empty filter history. The first
  32 samples can differ from a continuous run while the filter settles.
  Before replacing the machine, the loader checks the game, firmware, model,
  version, checksum and component state. It rejects trailing bytes and files
  over 512 KiB. Incompatible schema changes require a new version.
  Checksums detect corruption and do not authenticate a sender.

## Playback

[History](../web/src/machine.js) captures a pre-frame state and up to eight
frames of stereo PCM per group. It evicts oldest whole groups until the
combined payload is at most 64 MiB. Duration varies with mapper RAM and
model. A group larger than the budget cannot be retained. Object overhead,
the live machine and the short Web Audio scheduling queue are separate.
Rewind pops groups, restores their starts, and plays PCM in reverse frame and
sample order without swapping stereo channels. It stops at the oldest state.
Release discards the traversed future and preserves Play/Pause. Switching
games, profiles, models, firmware, resetting and loading clear history.

The display loop caps elapsed time at 80 ms and pending work at 36 frames.
Speed changes both the emulation rate and audio playback rate. Very high
speeds can be CPU limited. Hidden tabs suspend audio and execution and
discard catch-up debt.
