# Player layout and interaction checks

For the current mobile player, see [Issue #9 measurements and checks](mobile.md).
The desktop comparison and capture index below still apply. The original
[Issue #5 report](https://github.com/takahirox/gb-rust/blob/763b95b14420636a03ae00b4fc472472db6f8a20/docs/parity.md)
records the earlier mobile layout and test counts.

[Issue #5](https://github.com/takahirox/gb-rust/issues/5) compares the
[previous GB player](https://github.com/takahirox/gb-rust/tree/df56469070c236b173e50342363aa22580cbb0ff)
with [nes-rust-neo at 00a34ecc](https://github.com/takahirox/nes-rust-neo/tree/00a34eccacb7331282f071336bd7913d5d383474).
The reference [HTML and CSS](https://github.com/takahirox/nes-rust-neo/tree/00a34eccacb7331282f071336bd7913d5d383474/web/src),
[layout tests](https://github.com/takahirox/nes-rust-neo/blob/00a34eccacb7331282f071336bd7913d5d383474/web/test/player-layout.spec.js),
[player captures](https://github.com/takahirox/nes-rust-neo/tree/00a34eccacb7331282f071336bd7913d5d383474/docs/player-ui)
and [save captures](https://github.com/takahirox/nes-rust-neo/tree/00a34eccacb7331282f071336bd7913d5d383474/docs/save-ui)
informed the comparison. GB uses its own controls, icons, LCD renderer and
Star Trail fixtures. It ships no reference code, media or network dependency.

## Desktop comparison

At 1280×800, the previous 757×496 surround left about 139 px on either side
of a 480×432 DMG picture. The new surround is 504×456, with 12 px on each
edge, both empty and running. Current game starts 32 px to the right. The
toolbar starts 16 px below the frame and occupies one 44 px row instead of
81 px over two rows. At 1440×960 these gaps and the default GB picture stay
the same. A framed SGB game grows from a 656×574 picture at 1280×800 to
768×672 at 1440×960. Its centered inner game remains 10:9.

The NES reference has a 768×720 picture at 3×, so its toolbar falls below
the fold at 800 px high. The comparison captures show actual viewports.
The NES columns use the published player served locally with an original
synthetic NROM test pattern. Its HTML and CSS matched the pinned Git blobs.
The same loaded reference applies to every GB video mode.

| Mode | 1280×800 before | 1280×800 now | NES | 1440×960 before | 1440×960 now | NES |
| --- | --- | --- | --- | --- | --- | --- |
| Empty | [Before](comparison/before-empty-1280.png) | [Now](player-ui/empty.png) | [NES](comparison/nes-empty-1280.png) | [Before](comparison/before-empty-1440.png) | [Now](player-ui/empty-1440x960.png) | [NES](comparison/nes-empty-1440.png) |
| DMG | [Before](comparison/before-dmg-1280.png) | [Now](player-ui/dmg-1280x800.png) | [NES](comparison/nes-loaded-1280.png) | [Before](comparison/before-dmg-1440.png) | [Now](player-ui/dmg-1440x960.png) | [NES](comparison/nes-loaded-1440.png) |
| CGB | [Before](comparison/before-color-1280.png) | [Now](player-ui/color-1280x800.png) | [NES](comparison/nes-loaded-1280.png) | [Before](comparison/before-color-1440.png) | [Now](player-ui/color-1440x960.png) | [NES](comparison/nes-loaded-1440.png) |
| SGB | [Before](comparison/before-super-1280.png) | [Now](player-ui/super-1280x800.png) | [NES](comparison/nes-loaded-1280.png) | [Before](comparison/before-super-1440.png) | [Now](player-ui/super-1440x960.png) | [NES](comparison/nes-loaded-1440.png) |
| Border off | [Before](comparison/before-borderless-1280.png) | [Now](player-ui/borderless-1280x800.png) | [NES](comparison/nes-loaded-1280.png) | [Before](comparison/before-borderless-1440.png) | [Now](player-ui/borderless-1440x960.png) | [NES](comparison/nes-loaded-1440.png) |

## Mobile, fullscreen and dialogs

Before links marked *archive* use the previous release’s checked-in captures.
Other before images come from a fresh build of that same tree. Reference
screens show the NES interface. The older upstream history images predate
some toolbar changes.

| Workflow | Before | Now | Reference |
| --- | --- | --- | --- |
| Portrait empty / playing | [Empty](https://github.com/takahirox/gb-rust/blob/df56469070c236b173e50342363aa22580cbb0ff/docs/player-ui/empty-390x844.png) · [DMG](https://github.com/takahirox/gb-rust/blob/df56469070c236b173e50342363aa22580cbb0ff/docs/player-ui/dmg-390x844.png) *archive* | [Empty](player-ui/empty-390x844.png) · [DMG](player-ui/dmg-390x844.png) | [Empty](comparison/nes-empty-390.png) · [Loaded](comparison/nes-loaded-390.png) |
| Short landscape | [Empty](https://github.com/takahirox/gb-rust/blob/df56469070c236b173e50342363aa22580cbb0ff/docs/player-ui/empty-568x320.png) · [DMG](https://github.com/takahirox/gb-rust/blob/df56469070c236b173e50342363aa22580cbb0ff/docs/player-ui/dmg-568x320.png) *archive* | [Empty](player-ui/empty-568x320.png) · [DMG](player-ui/dmg-568x320.png) | [Empty](comparison/nes-empty-568.png) · [Loaded](comparison/nes-loaded-568.png) |
| Fullscreen | [Desktop](https://github.com/takahirox/gb-rust/blob/df56469070c236b173e50342363aa22580cbb0ff/docs/player-ui/dmg-1280x800-full.png) · [Portrait](https://github.com/takahirox/gb-rust/blob/df56469070c236b173e50342363aa22580cbb0ff/docs/player-ui/dmg-390x844-full.png) · [Landscape](https://github.com/takahirox/gb-rust/blob/df56469070c236b173e50342363aa22580cbb0ff/docs/player-ui/dmg-568x320-full.png) *archive* | [Desktop](player-ui/dmg-1280x800-full.png) · [Portrait](player-ui/dmg-390x844-full.png) · [Landscape](player-ui/dmg-568x320-full.png) | [Desktop](comparison/nes-full-1280.png) · [Portrait](comparison/nes-full-390.png) · [Landscape](comparison/nes-full-568.png) |
| Game picker | [Desktop](https://github.com/takahirox/gb-rust/blob/df56469070c236b173e50342363aa22580cbb0ff/docs/player-ui/library.png) *archive* · [Portrait](comparison/before-open-390.png) · [Landscape](comparison/before-open-568.png) | [Empty](player-ui/empty-library.png) · [Desktop](player-ui/library.png) · [Portrait](player-ui/long-library-390.png) · [Landscape](player-ui/long-library-568.png) | [Desktop](comparison/nes-picker-1280.png) · [Portrait](comparison/nes-picker-390.png) · [Landscape](comparison/nes-picker-568.png) |
| Help | [Desktop](comparison/before-help.png) · [Portrait](comparison/before-help-390.png) · [Landscape](comparison/before-help-568.png) | [Desktop](player-ui/help-1280.png) · [Portrait](player-ui/help-390.png) · [Landscape](player-ui/help-568.png) | [Disclosure](comparison/nes-help.png) |
| Save states | [Desktop](https://github.com/takahirox/gb-rust/blob/df56469070c236b173e50342363aa22580cbb0ff/docs/player-ui/states.png) · [Portrait](https://github.com/takahirox/gb-rust/blob/df56469070c236b173e50342363aa22580cbb0ff/docs/player-ui/mobile-states.png) *archive* | [Desktop](player-ui/history-1280.png) · [Portrait](player-ui/history-320.png) · [Landscape](player-ui/history-568.png) | [Desktop](https://github.com/takahirox/nes-rust-neo/blob/00a34eccacb7331282f071336bd7913d5d383474/docs/save-ui/desktop-nes.png) · [Portrait](https://github.com/takahirox/nes-rust-neo/blob/00a34eccacb7331282f071336bd7913d5d383474/docs/save-ui/portrait-nes.png) · [Landscape](https://github.com/takahirox/nes-rust-neo/blob/00a34eccacb7331282f071336bd7913d5d383474/docs/save-ui/landscape-nes.png) |
| Save data | [Desktop](https://github.com/takahirox/gb-rust/blob/df56469070c236b173e50342363aa22580cbb0ff/docs/player-ui/profiles.png) *archive* · [Portrait](comparison/before-profiles-390.png) · [Landscape](comparison/before-profiles-568.png) | [Desktop](player-ui/profiles-1280.png) · [Portrait](player-ui/profiles-320.png) · [Landscape](player-ui/profiles-568.png) | [Desktop](comparison/nes-profiles-1280.png) · [Portrait](comparison/nes-profiles-390.png) · [Landscape](comparison/nes-profiles-568.png) |
| Storage failure | [Normal](https://github.com/takahirox/gb-rust/blob/df56469070c236b173e50342363aa22580cbb0ff/docs/player-ui/warning.png) · [Full](https://github.com/takahirox/gb-rust/blob/df56469070c236b173e50342363aa22580cbb0ff/docs/player-ui/warning-full.png) *archive* | [Normal](player-ui/warning.png) · [Fallback](player-ui/warning-full.png) · [Native](player-ui/native-warning-568.png) | [Automatic checkpoint warning](comparison/nes-warning.png) |

### GB choices

Fullscreen requires a game. Desktop keeps its toolbar, while phones share
the [same controls](mobile.md) between ordinary play and fullscreen.
**More** opens a modal dialog. Help remains a nonmodal popover.
[Settings](player-ui/settings.png) and [compact Settings](player-ui/settings-mobile.png)
keep hardware and firmware per game. Palette and border are global.
State and profile removal still require confirmation.
See [formats and recovery](saves.md).

### Geometry captures

Each pair opens the normal player and forced CSS fullscreen. The
[Chromium tests](../web/test/player.spec.js) write the current build’s PNGs
to `target/screens`. Native fullscreen under quota failure is also captured
at [1280](player-ui/native-warning-1280.png), [390](player-ui/native-warning-390.png),
[320](player-ui/native-warning-320.png) and [568](player-ui/native-warning-568.png)
CSS pixels wide. See also the [desktop](player-ui/long-library-1280.png)
and [500 px](player-ui/long-library-500.png) duplicate names, [compact Help](player-ui/help-500.png),
and touch fullscreen at [320×568](player-ui/touch-320.png) and [844×390](player-ui/touch-844.png).

| Viewport | Empty | DMG | CGB | SGB border | SGB without border |
| --- | --- | --- | --- | --- | --- |
| 1280×800 | [Open](player-ui/empty.png) | [Normal](player-ui/dmg-1280x800.png) · [Full](player-ui/dmg-1280x800-full.png) | [Normal](player-ui/color-1280x800.png) · [Full](player-ui/color-1280x800-full.png) | [Normal](player-ui/super-1280x800.png) · [Full](player-ui/super-1280x800-full.png) | [Normal](player-ui/borderless-1280x800.png) · [Full](player-ui/borderless-1280x800-full.png) |
| 1440×960 | [Open](player-ui/empty-1440x960.png) | [Normal](player-ui/dmg-1440x960.png) · [Full](player-ui/dmg-1440x960-full.png) | [Normal](player-ui/color-1440x960.png) · [Full](player-ui/color-1440x960-full.png) | [Normal](player-ui/super-1440x960.png) · [Full](player-ui/super-1440x960-full.png) | [Normal](player-ui/borderless-1440x960.png) · [Full](player-ui/borderless-1440x960-full.png) |
| 390×844 | [Open](player-ui/empty-390x844.png) | [Normal](player-ui/dmg-390x844.png) · [Full](player-ui/dmg-390x844-full.png) | [Normal](player-ui/color-390x844.png) · [Full](player-ui/color-390x844-full.png) | [Normal](player-ui/super-390x844.png) · [Full](player-ui/super-390x844-full.png) | [Normal](player-ui/borderless-390x844.png) · [Full](player-ui/borderless-390x844-full.png) |
| 320×640 | [Open](player-ui/empty-320x640.png) | [Normal](player-ui/dmg-320x640.png) · [Full](player-ui/dmg-320x640-full.png) | [Normal](player-ui/color-320x640.png) · [Full](player-ui/color-320x640-full.png) | [Normal](player-ui/super-320x640.png) · [Full](player-ui/super-320x640-full.png) | [Normal](player-ui/borderless-320x640.png) · [Full](player-ui/borderless-320x640-full.png) |
| 320×568 | [Open](player-ui/empty-320x568.png) | [Normal](player-ui/dmg-320x568.png) · [Full](player-ui/dmg-320x568-full.png) | [Normal](player-ui/color-320x568.png) · [Full](player-ui/color-320x568-full.png) | [Normal](player-ui/super-320x568.png) · [Full](player-ui/super-320x568-full.png) | [Normal](player-ui/borderless-320x568.png) · [Full](player-ui/borderless-320x568-full.png) |
| 844×390 | [Open](player-ui/empty-844x390.png) | [Normal](player-ui/dmg-844x390.png) · [Full](player-ui/dmg-844x390-full.png) | [Normal](player-ui/color-844x390.png) · [Full](player-ui/color-844x390-full.png) | [Normal](player-ui/super-844x390.png) · [Full](player-ui/super-844x390-full.png) | [Normal](player-ui/borderless-844x390.png) · [Full](player-ui/borderless-844x390-full.png) |
| 667×375 | [Open](player-ui/empty-667x375.png) | [Normal](player-ui/dmg-667x375.png) · [Full](player-ui/dmg-667x375-full.png) | [Normal](player-ui/color-667x375.png) · [Full](player-ui/color-667x375-full.png) | [Normal](player-ui/super-667x375.png) · [Full](player-ui/super-667x375-full.png) | [Normal](player-ui/borderless-667x375.png) · [Full](player-ui/borderless-667x375-full.png) |
| 568×320 | [Open](player-ui/empty-568x320.png) | [Normal](player-ui/dmg-568x320.png) · [Full](player-ui/dmg-568x320-full.png) | [Normal](player-ui/color-568x320.png) · [Full](player-ui/color-568x320-full.png) | [Normal](player-ui/super-568x320.png) · [Full](player-ui/super-568x320-full.png) | [Normal](player-ui/borderless-568x320.png) · [Full](player-ui/borderless-568x320-full.png) |
| 500×320 | [Open](player-ui/empty-500x320.png) | [Normal](player-ui/dmg-500x320.png) · [Full](player-ui/dmg-500x320-full.png) | [Normal](player-ui/color-500x320.png) · [Full](player-ui/color-500x320-full.png) | [Normal](player-ui/super-500x320.png) · [Full](player-ui/super-500x320-full.png) | [Normal](player-ui/borderless-500x320.png) · [Full](player-ui/borderless-500x320-full.png) |

## Acceptance evidence

See the [current validation report](mobile.md) and the [archived Issue #5 evidence](https://github.com/takahirox/gb-rust/blob/763b95b14420636a03ae00b4fc472472db6f8a20/docs/parity.md#acceptance-evidence).
