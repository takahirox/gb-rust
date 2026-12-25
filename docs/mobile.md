# Mobile controls and validation for [Issue #9](https://github.com/takahirox/gb-rust/issues/9)

The [player guide](../README.md#controls) covers controls, fullscreen and
recovery. This report compares the [GB baseline](https://github.com/takahirox/gb-rust/tree/763b95b14420636a03ae00b4fc472472db6f8a20)
with the player in this tree. Reference designs were the final
[NES player](https://github.com/takahirox/nes-rust-neo/tree/c7f9c2d4fc9f01d8d94153dbe145156bcd98a91e)
([layout](https://github.com/takahirox/nes-rust-neo/pull/30), [edge touches and saves](https://github.com/takahirox/nes-rust-neo/pull/32),
[persistence](https://github.com/takahirox/nes-rust-neo/pull/20)),
[SNES](https://github.com/takahirox/snes-rust/blob/ea6ce397b855f203f72e6c1d8c8941aadf467e0a/docs/issue-202-validation.md)
and [WonderSwan](https://github.com/takahirox/wonderswan-rust/blob/ed4e7693df8ad74687718da2e63e71ed2b337b99/docs/issue-174-validation.md).
GB uses one directional surface, B to the left of A, its own joypad bits and
its existing fullscreen fallback. The player has no dependency on another
emulator.

## AC1 · Actual picture bounds

Both production builds ran at `/gb-rust/` on loopback in Chromium
160.0.8195.19 with Star Trail DMG, default scale and pads shown. Each cell
links to a viewport capture. The dimensions are the canvas bounding rectangle
in CSS pixels, then area in square CSS pixels rounded from the unrounded
bounds. Native and forced CSS fullscreen measured identically within each
build. The new mobile dimensions also matched ordinary play. The 1280 row
uses a fine pointer. Other rows use mobile touch emulation.

Insets are left, top, right and bottom. The two short cases override CSS safe
edges on both builds. Other rows use default insets (zero device inset).
The old player's internal frame and default padding remain in its captures.
At 480×240 some baseline tools fall below the view. The new picture fits
with both holds and Exit accessible. At 844×390, removing reserved rows
increased the ordinary picture from 58,772 to 168,991 square pixels.

| Viewport | Insets | Before normal | Before full | Current normal | Current full |
| --- | --- | --- | --- | --- | --- |
| 390×844 | 0 | [362×325.8 · 117,938](mobile/before/normal-390.png) | [374×336.59 · 125,886](mobile/before/native-390.png) [CSS](mobile/before/css-390.png) | [390×351 · 136,890](mobile/after/normal-390.png) | [390×351 · 136,890](mobile/after/native-390.png) [CSS](mobile/after/css-390.png) |
| 375×812 | 0 | [347×312.3 · 108,367](mobile/before/normal-375.png) | [359×323.09 · 115,991](mobile/before/native-375.png) [CSS](mobile/before/css-375.png) | [375×337.5 · 126,563](mobile/after/normal-375.png) | [375×337.5 · 126,563](mobile/after/native-375.png) [CSS](mobile/after/css-375.png) |
| 360×640 | 0 | [247.55×222.78 · 55,149](mobile/before/normal-360.png) | [309.78×278.8 · 86,366](mobile/before/native-360.png) [CSS](mobile/before/css-360.png) | [360×324 · 116,640](mobile/after/normal-360.png) | [360×324 · 116,640](mobile/after/native-360.png) [CSS](mobile/after/css-360.png) |
| 320×568 | 0 | [186.22×167.59 · 31,209](mobile/before/normal-320.png) | [248.45×223.59 · 55,553](mobile/before/native-320.png) [CSS](mobile/before/css-320.png) | [320×288 · 92,160](mobile/after/normal-320.png) | [320×288 · 92,160](mobile/after/native-320.png) [CSS](mobile/after/css-320.png) |
| 844×390 | 0 | [255.55×229.98 · 58,772](mobile/before/normal-844.png) | [353.33×317.98 · 112,353](mobile/before/native-844.png) [CSS](mobile/before/css-844.png) | [433.33×389.98 · 168,991](mobile/after/normal-844.png) | [433.33×389.98 · 168,991](mobile/after/native-844.png) [CSS](mobile/after/css-844.png) |
| 812×375 | 0 | [238.88×214.98 · 51,354](mobile/before/normal-812.png) | [336.66×302.98 · 102,002](mobile/before/native-812.png) [CSS](mobile/before/css-812.png) | [416.66×374.98 · 156,240](mobile/after/normal-812.png) | [416.66×374.98 · 156,240](mobile/after/native-812.png) [CSS](mobile/after/css-812.png) |
| 667×375 | 0 | [238.88×214.98 · 51,354](mobile/before/normal-667.png) | [296.66×266.98 · 79,203](mobile/before/native-667.png) [CSS](mobile/before/css-667.png) | [387×348.3 · 134,791](mobile/after/normal-667.png) | [387×348.3 · 134,791](mobile/after/native-667.png) [CSS](mobile/after/css-667.png) |
| 640×360 | 0 | [182.22×163.98 · 29,881](mobile/before/normal-640x360.png) | [280×252 · 70,560](mobile/before/native-640x360.png) [CSS](mobile/before/css-640x360.png) | [360×324 · 116,640](mobile/after/normal-640x360.png) | [360×324 · 116,640](mobile/after/native-640x360.png) [CSS](mobile/after/css-640x360.png) |
| 568×320 | 0 | [137.77×123.98 · 17,081](mobile/before/normal-568.png) | [235.55×211.98 · 49,932](mobile/before/native-568.png) [CSS](mobile/before/css-568.png) | [288×259.19 · 74,646](mobile/after/normal-568.png) | [288×259.19 · 74,646](mobile/after/native-568.png) [CSS](mobile/after/css-568.png) |
| 500×320 | 0 | [137.77×123.98 · 17,081](mobile/before/normal-500.png) | [216×194.39 · 41,988](mobile/before/native-500.png) [CSS](mobile/before/css-500.png) | [220×198 · 43,560](mobile/after/normal-500.png) | [220×198 · 43,560](mobile/after/native-500.png) [CSS](mobile/after/css-500.png) |
| 640×300 | 16 8 16 12 | [133.33×119.98 · 15,997](mobile/before/normal-640.png) | [200×180 · 36,000](mobile/before/native-640.png) [CSS](mobile/before/css-640.png) | [311.11×279.98 · 87,106](mobile/after/normal-640.png) | [311.11×279.98 · 87,106](mobile/after/native-640.png) [CSS](mobile/after/css-640.png) |
| 480×240 | 10 0 10 8 | [133.33×119.98 · 15,997](mobile/before/normal-480.png) | [192×172.8 · 33,177](mobile/before/native-480.png) [CSS](mobile/before/css-480.png) | [196×176.39 · 34,573](mobile/after/normal-480.png) | [196×176.39 · 34,573](mobile/after/native-480.png) [CSS](mobile/after/css-480.png) |
| 1024×768 | 0 | [311.11×279.98 · 87,106](mobile/before/normal-1024.png) | [632×568.8 · 359,480](mobile/before/native-1024.png) [CSS](mobile/before/css-1024.png) | [744×669.59 · 498,178](mobile/after/normal-1024.png) | [744×669.59 · 498,178](mobile/after/native-1024.png) [CSS](mobile/after/css-1024.png) |
| 1280×800 | 0 | [480×432 · 207,360](mobile/before/normal-1280.png) | [784.44×705.98 · 553,801](mobile/before/native-1280.png) [CSS](mobile/before/css-1280.png) | [480×432 · 207,360](mobile/after/normal-1280.png) | [784.44×705.98 · 553,801](mobile/after/native-1280.png) [CSS](mobile/after/css-1280.png) |

For reproduction, use the [local build](../README.md#build-and-play-locally)
on each revision. Open `target/fixtures/dmg.gb`, set the viewport and read
`document.querySelector("canvas").getBoundingClientRect()` after layout.
For native, check `document.fullscreenElement` after pressing Fullscreen.
For fallback, set `Element.prototype.requestFullscreen` to undefined before
loading. Inject the four CSS properties `--left`, `--top`, `--right` and
`--bottom` on the root for the inset cases. The baseline uses a symmetric
`--edge` in place of the horizontal pair. See the [capture index](parity.md#geometry-captures)
for empty, color, SGB and borderless comparisons.

## AC2–AC4 · Layout, input and focus

[Layout](../web/src/layout.js) measures the safe viewport and both tool
stacks. Landscape picture width is the smaller of safe height times aspect
and safe width minus the two minimum gutters. Each gutter needs 132 px for
three 44 px cells, with 4 px on either side when safe width reaches 500 px.
With pads hidden, a single 78 px chooser and margins fit an 86 px gutter.
The frame uses 160×144, or 256×224 for bordered SGB/SGB2 with the game
centered at (48, 40). Model and border changes recompute the ratio.
Portrait reserves space below the picture. Ordinary portrait and desktop
respect normal scale. Both fullscreen paths fit automatically.

- The [mobile suite](../web/test/mobile.spec.js) checks 16 viewport and
  inset combinations plus 20 height boundaries, pads shown and hidden.
  It compares actual rectangles in normal and fallback play, including
  placement, no overlap, containment, side assignment and minimum 44 px
  targets. The [player suite](../web/test/player.spec.js) also exercises
  native fullscreen, rotation, scale restoration, dialog bounds, keyboard
  order, long names and status text.
- Select and Start sit below the main clusters with 24 px clearance for
  control heights of 300 px and up, 16 px at 252–299 and 12 px below that.
  A row needs 44 px plus 4 px between rows. At 844×390 both save pickers,
  Save, Load, playback, audio, speed and fullscreen fit. At 568×320 profiles
  move into More. At 480×240 Save and Load still fit. With 8 px less height
  they move into More too. The holds and fullscreen stay direct. Below
  220 px the face buttons align horizontally. The smallest landscape
  height checked was 200 px. No fit guarantee below that.
- More contains the displaced controls, with the same handlers and state.
  Escape or Close returns focus. Tests cover a focused tool crossing into
  overflow, menu shortcuts, nested Settings, stationary paused Save, focus
  on Retry and return after recovery. Scroll below the normal player to
  change games or use Help. Connecting a controller leaves visibility alone.
- [Input](../web/src/controls.js) checks contact centers against hit rectangles
  and tracks capture per pointer. Chromium can revoke pending capture before
  the first move without a loss event. With two fingers on Speed, revoking
  one and lifting the other originally left Speed pressed during development.
  Checking ownership when sampling fixed that reproduction. The tests also
  exercise wide near-edge taps, independent A, speed and rewind, out-of-pad
  drags, cancellation, dialog entry, hide/show, equal-size inset swaps,
  rotation, blur, visibility and disconnect.
- Fixed uses the pad center, floating the first touch. Both engage at 12 px
  and release below 8. Eight 45° sectors map to Right 1, Left 2, Up 4 and
  Down 8 or adjacent pairs. The previous sector holds through 27.5° from
  center, giving 5° tolerance. Only the artwork is bounded. Movement remains
  digital, including MBC7 tilt. The existing four standard SGB ports and
  keyboard bindings stay independent. Issue #13 changed the default from
  D-pad to Fixed joystick. A failed write keeps the live choice.

| Active control | 320×568 | 568×320 |
| --- | --- | --- |
| D-pad | [Normal](player-ui/dpad-320.png) · [Full](player-ui/dpad-320-full.png) | [Normal](player-ui/dpad-568.png) · [Full](player-ui/dpad-568-full.png) |
| Fixed joystick | [Normal](player-ui/fixed-320.png) · [Full](player-ui/fixed-320-full.png) | [Normal](player-ui/fixed-568.png) · [Full](player-ui/fixed-568-full.png) |
| Floating joystick | [Normal](player-ui/floating-320.png) · [Full](player-ui/floating-320-full.png) | [Normal](player-ui/floating-568.png) · [Full](player-ui/floating-568-full.png) |

## Face input and defaults for [Issue #13](https://github.com/takahirox/gb-rust/issues/13)

The captures above show the earlier layout. The player now uses Fixed
joystick, Slide input on and Adjacent button combinations on for missing
or invalid choices. Each setting has its own key in the player's local
storage scope. A saved D-pad or floating joystick still takes precedence.
Changing a choice releases active input and updates the same Controls
section in Settings and More. Other windows sharing local storage receive
the change through storage events.

The face group accepts contacts in and around its rectangle, including
neutral corners. Each contact selects one of four masks by its center
coordinates. The round B and A targets send 32 and 16, the marked rectangle
between them sends 48 and empty space sends 0. While sliding, the previous
target holds for up to one extra CSS pixel at its edge to absorb jitter.
Leaving the group or entering a disabled gap always releases immediately.
With sliding off, even a neutral start stays fixed until release or cancellation.
Dragging across another control never transfers ownership.

The player ORs independent holds, so lifting one finger leaves any shared
bits held by another. Each animation tick samples the current input for
the forward frames due that tick. Repeated presses require a sampled
release and re-entry. Changes entirely between samples can be missed.
The [mobile tests](../web/test/mobile.spec.js) record masks at the frame
boundary and exercise all four settings combinations, overlapping contacts,
capture loss and interruptions.

Compared with `2464338` using Star Trail DMG in Chromium 160.0.8195.19
with emulated touch and zero safe insets. In normal and native fullscreen
play, the measured canvas, Start and Select rectangles were unchanged.
The B/A gap grew from 10 CSS pixels to the width of the pair below.
Single buttons kept their diameter and 12 px vertical offset, with the
existing horizontal alignment at 200 px height.

| Viewport | Canvas before and after | A+B target |
| --- | --- | --- |
| 390×844 | 390×351 | 30×45 |
| 844×390 | 433.33×389.98 | 29×43.5 |
| 320×568 | 320×288 | 25.33×38 |
| 568×320 | 288×259.19 | 24×33 |
| 480×240 | 216×194.39 | 24×33 |
| 620×200 | 222.22×199.98 | 24×33 |

Chrome for Testing launched the installed app in standalone mode at
390×844 with the defaults. Choosing D-pad and switching both options off
updated the open browser tab. Closing and launching offline at 568×320
retained those settings and the save. Re-enabling combinations restored
the 24×33 target. Changing Slide input in the browser while holding A+B
in the app released both buttons and ended the drag. Physical thumb
comfort, Android and iOS remain unverified.

## Neutral touch starts for [Issue #17](https://github.com/takahirox/gb-rust/issues/17)

Each pad accepts a gesture in the surrounding gap between the last row of
tools and Start or Select. The area extends up to 65% of a button diameter
above the group. Its width is capped at four button diameters and at the
edges of its side of the controller. The margins take no space from the
picture or other controls. The round A and B targets and rectangular A+B
target keep their original sizes.

With Slide input on, an empty start near A or B can slide into either
button or the enabled pair. With it off, only an initial hit can press a
button. The D-pad releases outside its square and accepts re-entry. The
fixed joystick waits for entry into that square, then keeps steering even
outside it. The floating joystick measures from the first touch, including
in the margin. Its indicator stays within the pad. Each joystick reserves
the first contact until release or cancellation.

The [mobile tests](../web/test/mobile.spec.js) check landing areas against
the picture and other controls, including the first game load when the
save buttons appear. They exercise wide touches, independent thumbs,
all eight floating directions, re-entry and cancellation in Chromium.

Compared with the player before Issue #17, the canvas and control rectangles
matched exactly in windowed and native fullscreen Chromium at 844×390,
320×568, 568×320, 390×844, 375×812, 667×375, 480×240 and 620×200, and at
844×390 with 44 px left and 12 px right insets. After an offline reload at
320×568 and 568×320, both thumbs could start in the margins and enter Right
and A together. Blur canceled both starts in windowed and fallback fullscreen
play.

Physical thumb comfort and installed app behavior for this change still
need device testing after publication.

## AC5–AC7 · Recovery, storage and offline use

- On the baseline, holding Right and clicking Save cleared held input. The
  new quick Save runs on the serialized background queue. In all three modes
  the tests held Right, A and Speed through a multitouch Save and an
  aborted overwrite. The selected UUID and stored bytes survived the abort.
  Checkpoint Retry preserved the manual state. Repeating Save replaced the
  selected payload. Tests also cover a queued profile switch, stale tabs,
  paused progress, automatic checkpoints, RTC, import/export and removal.
- A separate upgrade run loaded the baseline at the same URL with service
  workers blocked, saved Star Trail DMG, paused, then reloaded the current
  distribution. ROM hash, profile, target, automatic token and SHA-256 of
  native, manual and automatic payloads all matched. Manual Load worked.
  Repeatable tests seed the original IndexedDB layout and import the
  [version 1 fixture](../scripts/dmg-v1.gbstate.gz) alongside a new version
  2 save. Both loaded and the exported v1 bytes matched the original.
- Aborting a game replacement from the lower page retained the previous
  image and profile. Another save left the warning visible. Retry opened
  the attempted file and returned to the picture. Injected ROM, native and
  checkpoint read failures on startup were retryable. A stale checkpoint
  still falls back to native data. [Normal](player-ui/warning.png),
  [CSS](player-ui/warning-full.png) and [native](player-ui/native-warning-568.png)
  captures show storage feedback.
- Storage stubs checked already granted, request granted, denied, missing,
  thrown and indefinitely pending requests. One automatic attempt per page
  left opening and saving usable. Reload alone made no request. Explicit
  Settings requests and status still worked. See [origin scope and backup
  limits](saves.md#browser-storage).
- Local Chrome for Testing used an isolated temporary profile. CDP reported
  zero installability errors. After PWA.install and setting standalone display
  mode, PWA.launch opened the scoped URL and matched standalone display.
  Saved in portrait, selected floating, hid pads, closed the app window,
  went offline, launched again in landscape, verified the selected save
  and preference, showed pads and reloaded offline. Both launches reported
  standalone. [Update tests](../web/test/update.spec.js) cover interrupted,
  corrupt and waiting releases, old clients and cache isolation. This was
  Chromium automation with emulated touch. Physical controllers, Android,
  iOS Safari, OS launcher integration and proprietary titles were unverified.

## AC8–AC9 · Local verification and review

Local macOS arm64 checks used Rust 1.100.1, Node 26.12.1, npm 11.20.0 and
Playwright 1.66.0. Run from the repository root.

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo test --workspace --locked
cargo build --locked -p gb-runner --release
node scripts/check.mjs
cargo build --locked -p gb-wasm --target wasm32-unknown-unknown --release
npm --prefix web ci
npm --prefix web run build
npm --prefix web test
npm --prefix web run audit
git diff --check
```

The locked formatter, strict Clippy, 28 Rust tests and both release builds
passed. The core regressions include ultrasonic silence, audible pitch,
saturation and restored PCM. The fixture script reported 23 PASS lines.
All four [documented runner invocations](verification.md#native-replay-and-diagnosis)
succeeded, including the expected DMG frame hash, state and native reloads
and serial OK. The [public diagnostics](verification.md#public-diagnostics)
also ran with WLA-DX 10.6 and RGBDS 0.6.1. The preparation script, external
harness and acid comparisons passed with 208 applicable cases and all
23,040 pixels on each acid2 image. The 11 documented silicon exclusions
remain (five Mooneye and six SameSuite).

The locked web install and production build passed. The browser suite
passed 62 tests including seven native/WASM video and stereo comparisons.
The asset audit passed for 14 files and 13 shell digests including the new
layout module. The manifest, service worker policy, core and data formats
are unchanged. The dependency audit reported zero vulnerabilities. Checked
301 local links, captures and diff whitespace.

**Hosted verification.** [PR #10](https://github.com/takahirox/gb-rust/pull/10)
tracks the reviewed head and the result of the
[Verify and publish player workflow](../.github/workflows/ci-pages.yml).
The verify job must pass on that head before merge. Run the published HTTPS,
update and offline checks from Issue #9 after merge and Issue closure.
