# gb-rust

Play local Game Boy games in a browser or run deterministic replays from the
command line. Both use the same Rust machine. Games, firmware and saves stay
on the device. The [Pages player](https://takahirox.github.io/gb-rust/) is the
intended public URL once the main branch has been published.

![Star Trail running in the browser](docs/player-ui/color-1280x800.png)

## Build and play locally

Use rustup with Rust 1.100.1, Node 26.12.1 and npm 11. Run from the repository
root with rustup's Cargo and rustc first on PATH. Dependencies are locked.

```sh
rustup toolchain install 1.100.1 --profile minimal --component rustfmt,clippy --target wasm32-unknown-unknown
export RUSTUP_TOOLCHAIN=1.100.1
export PATH="$(rustup run 1.100.1 rustc --print sysroot)/bin:$PATH"
cargo build --locked -p gb-runner --release
node scripts/check.mjs
cargo build --locked -p gb-wasm --target wasm32-unknown-unknown --release
npm --prefix web ci
npm --prefix web run build
PORT=49823 npm --prefix web start
```

Open [the local player](http://127.0.0.1:49823/gb-rust/). Choose **Open game**
then **Open local game…** and select `target/fixtures/dmg.gb`, `color.gb` or
`super.gb`. These are original builds of Star Trail. Move the ship to the star
and press A to collect it. Watch the score along the top edge. You can also
choose your own supported .gb, .gbc or .sgb file. Tap or press a key for sound.

**Change game** lists remembered games by file name and a short SHA-256 prefix.
Removing one forgets its file and automatic session. Reopening the same bytes
finds your saved progress. **Reset** restarts using the current save.

## Controls

| Action | Keyboard | Standard controller |
| --- | --- | --- |
| Move | Arrow keys | D-pad or left stick |
| A / B | X / Z | Right / lower face buttons |
| Start / Select | Enter / either Shift | Start / Back |
| Hold for speed | F | RB |
| Hold to rewind | R | LB |

On a phone, tap **Open game** on the empty screen. In portrait the controls
sit below the picture. Rotate to put them on either side. Use the left thumb
for directions, Select and saves. Use the right for B/A, Start, rewind,
speed, audio and fullscreen. Tap the expand icon to enter fullscreen and
**Exit** or Escape to return. The layout also works when the browser only
allows a full-window view.

**More** holds the tools that don't fit, plus Display, Settings, controls
and messages. Choose **Hide touch pads** for a physical controller and
**Show touch pads** in the same menu to bring them back. Scroll below the
ordinary player for Current game, Change game, Settings and Help. Desktop
keeps its toolbar and the Save data button beside Current game.

Choose **Settings → Controls → Directional input**, or open **More**.

You can start on the directional pad or in the empty space just around it.

- **Fixed joystick** (default) waits until you enter the pad, then measures
  your thumb from the ring's center.
- **D-pad** lets you slide across the pad for diagonals. Slide to the center
  or off the pad to release, then back onto a direction to press again.
- **Floating joystick** uses your first contact as its center, even just
  outside the outline. Lift and touch again to choose a new center.

Both sticks send eight digital directions. Move 12 CSS pixels to engage and
return inside 8 to release. A 5° margin at each sector edge reduces jitter.
A drag can continue outside the pad. Moving the controls, changing style or
opening a menu releases active touches. The player remembers style and pad
visibility on this browser when local preferences are available. Controller
connection never hides the pads.

Two independent options in **Controls** start on. The player remembers
both along with your directional choice.

- **Slide input** lets you start in or just around the B/A cluster. Slide onto
  a button to press, stay there to hold, or slide into empty space to
  release. Slide back to repeat at your own pace. Turn this off to keep
  the initial press until you lift your finger.
- **Adjacent button combinations** lets you press both buttons with one
  thumb on **A+B** between them. With Slide input on, moving from B through
  A+B to A releases just B. Turn combinations off to leave the gap neutral.
  You can still use two fingers.

SGB games can use up to four standard controllers in connection order.
All directions also control MBC7 tilt without sensor permissions.

Choose a multiplier (¼, ½, ¾, 1½, 2, 3, 4 or 8×). Hold the right arrows to
use it and release for normal speed. Hold the left arrows to rewind, even
while paused. Rewind takes priority over speed. Releasing it keeps the
displayed progress, including cartridge memory.

**Keep screen awake while playing** is on by default in **More** and
**Settings**. The player remembers your choice locally. It requests a
[screen wake lock](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API)
while a visible game advances or rewinds, even when muted. Pausing, opening
a menu that suspends play, or leaving the app releases the lock. Check
**Current game** for the lock status. Your browser or device can refuse
or revoke the lock, and you can still lock the screen manually.

The speaker toggles mute. Adjusting volume restores sound. Scale uses the
native picture at 1×, 2× or 3× when space permits. **Fit** uses the available
space. Mobile landscape and fullscreen fit automatically and retain your
normal scale for later. Choose **LCD** for a light pixel grid or **Pixel**
for the plain picture. Defaults are 2× while held, 100% volume, 3× scale
and LCD.

## Models and firmware

Open **Settings** in the header to change hardware, choose a green or
grayscale monochrome palette, toggle the SGB border or request persistent
storage. Video, speed and sound preferences apply across games.

Auto selects CGB for dual-mode or color-only media, then SGB for enhanced
media, otherwise DMG. Settings remembers model choice per game and restarts
when it changes. CGB and AGB can also run monochrome games. SGB2 has its own
clock and initialization. AGB models GB backward compatibility only.
Pocket and Light software uses DMG mode.

Bootless startup is the default. To use a local boot ROM, first select the
model, then use **Choose boot ROM…** in Settings. Supply 256 bytes for
DMG/SGB/SGB2 or 2304 for CGB/AGB. Check the displayed digest. **Use bootless
start** removes that association. Original fixtures omit proprietary logo
data and are intended for bootless play or their synthetic boot stubs.

ROM, ROM+RAM, MBC1/1M, MBC2, MBC3/30 with RTC, MBC5 with optional rumble,
HuC1 and MBC7 are implemented. See [compatibility and architecture](docs/hardware.md)
for exact limits, test coverage, unsupported boards and timing approximations.
No commercial library or hardware revision is claimed to be fully verified.

## Save, back up and install

**Save data** opens profiles. Start with Save 1, duplicate it before rewinding
or loading a state, and export current progress regularly. Import creates a
separate profile. Use **Save state** to select New state or a timestamp, then
press **Save** or **Load**. Save overwrites the selected entry. Import creates
a separate state. The automatic resume checkpoint is separate.
Quick Save keeps held input and the current playback setting. For an amber
**More!** warning, open More and review the error. Retry opens a failed game
selection again or writes the current checkpoint. Repeat a failed manual
save after storage recovers.

The player automatically checks for persistent storage on a game open or
manual Save, at most once per page load. A grant can reduce eviction across
the entire origin, including other projects on the same host. It cannot
protect against clearing data or losing the device. Keep exported backups.
See [storage and recovery](docs/saves.md) for formats, failure handling and
what survives closing the app.

Open over HTTPS or localhost while online and allow the app shell to finish
caching before going offline. On a supported desktop browser use the address
bar install icon or Install in the browser menu. On Android choose Install app
or Add to Home screen. On iPhone or iPad use Safari's Share menu, Add to Home
Screen and Add. Launch from the new icon. Storage may be separate across
browsers and installed apps. Keep exports and the original game files.
Close all player tabs and installed windows to activate a downloaded update.

## Development

- [gb-core](crates/gb-core/src/lib.rs) owns machine state, video and PCM.
- [gb-runner](crates/gb-runner/src/main.rs) handles deterministic native I/O.
- [gb-wasm](crates/gb-wasm/src/lib.rs) exposes the same machine to [the player](web/src).
- [Scripts](scripts) generate fixtures and compare diagnostics. [Verification](docs/verification.md)
  covers commands, hashes, public suites, CI and publication checks.
- [Mobile controls and validation](docs/mobile.md) covers touch layout, captures and recovery checks.
- [UI parity](docs/parity.md) links real screenshots and the pinned reference.

Stop the local server before Playwright takes over the port. After the build above run

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo test --workspace --locked
web/node_modules/.bin/playwright install chromium --only-shell
npm --prefix web test
npm --prefix web run audit
git diff --check
```

### Checking screen timeout on a phone

The [browser tests](web/test/wake-lock.spec.js) simulate wake locks. Physical
Android and iOS devices were unavailable for Issue #15, so actual display
timeout behavior remains unverified.

On a supported phone, use HTTPS and a short display timeout. Test both a
browser tab and the installed app. For iOS and iPadOS Home Screen apps, use
18.4 or later for the [WebKit fix](https://webkit.org/blog/16574/webkit-features-in-safari-18-4/).
In portrait, landscape and fullscreen, leave a muted game playing without
input past the timeout. Check that the screen stays on. Repeat after Pause,
backgrounding and switching the option off, checking that the screen can
sleep normally. Relaunch to verify the saved choice, then restore the
original device timeout.

## Contributing

Start with the [development flow](docs/development-flow.md) to plan an Issue,
implement a change, and open a pull request against `main`. Use the
[review guidelines](docs/review-guidelines.md) to evaluate the change.
Coding agents should also read [AGENTS.md](AGENTS.md).
