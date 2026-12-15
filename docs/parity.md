# Web player parity

Compared with [nes-rust-neo at 00a34ecc](https://github.com/takahirox/nes-rust-neo/tree/00a34eccacb7331282f071336bd7913d5d383474), including the README,
[HTML, CSS and player source](https://github.com/takahirox/nes-rust-neo/tree/00a34eccacb7331282f071336bd7913d5d383474/web/src), [player captures](https://github.com/takahirox/nes-rust-neo/tree/00a34eccacb7331282f071336bd7913d5d383474/docs/player-ui),
[save captures](https://github.com/takahirox/nes-rust-neo/tree/00a34eccacb7331282f071336bd7913d5d383474/docs/save-ui) and [browser workflows](https://github.com/takahirox/nes-rust-neo/tree/00a34eccacb7331282f071336bd7913d5d383474/web/test).
The implementation, graphics and fixture game are original.

| Workflow | Review result and deliberate adaptations |
| --- | --- |
| Empty and loaded | PASS. Neutral #f5f5f2 page, system type, dark screen, #306e59 accent, Help, GitHub, disabled gameplay before opening. Side picker on desktop and compact toolbar below |
| Local library | PASS. [Open local game and My games](player-ui/library.png) show digest suffixes for duplicate names. No disk controls or remote game list |
| Video | PASS. 160×144 or 256×224 with centered 160×144 inside. LCD grid fades at small widths. Pixel disables it. Green and grayscale apply to monochrome. Color and SGB use their own palettes |
| Toolbar | PASS. Play, reset, state selection, Save, Load, fullscreen, profile selection, rewind and speed. Settings holds firmware, hardware and border controls. Audio and scale move there on small screens and in fullscreen |
| Portrait | PASS. Video above compact controls and library, sliding pad and two action buttons, then Select and Start. Button sizes shrink in dense toolbars to keep everything reachable |
| Short landscape | PASS. Pad left, game centered, B/A right. Game picker moves into header. Shorter buttons below. The current name remains in the picker |
| Fullscreen | PASS. A black surround, Exit, settings, save controls and status remain. Tested native Chromium and forced CSS fallback. Immersive mode fits available space. Exit restores chosen normal scale |
| Saves | PASS. [Profiles](player-ui/profiles.png), [state history](player-ui/states.png) and [mobile history](player-ui/mobile-states.png) use keyboard-accessible modal dialogs with focus return. Separate explicit Save and Load |
| Errors | PASS. Fixed status area and visible Retry for [storage failure](player-ui/warning.png) including [short immersive layout](player-ui/warning-full.png). Long messages truncate visually with full text in status. Dialog errors appear inline |

## Browser captures

The [Playwright suite](../web/test/player.spec.js) writes these PNGs to
`target/screens` from the running build. Each loaded pair links normal and
CSS immersive mode. The empty player keeps fullscreen disabled.
Geometry assertions check viewport containment, aspect, disjoint panels,
touch availability and stable video and control bounds while status changes.

| Viewport | Empty | DMG | CGB | SGB |
| --- | --- | --- | --- | --- |
| 1280×800 | [Open](player-ui/empty.png) | [Normal](player-ui/dmg-1280x800.png) · [Full](player-ui/dmg-1280x800-full.png) | [Normal](player-ui/color-1280x800.png) · [Full](player-ui/color-1280x800-full.png) | [Normal](player-ui/super-1280x800.png) · [Full](player-ui/super-1280x800-full.png) |
| 390×844 | [Open](player-ui/empty-390x844.png) | [Normal](player-ui/dmg-390x844.png) · [Full](player-ui/dmg-390x844-full.png) | [Normal](player-ui/color-390x844.png) · [Full](player-ui/color-390x844-full.png) | [Normal](player-ui/super-390x844.png) · [Full](player-ui/super-390x844-full.png) |
| 320×640 | [Open](player-ui/empty-320x640.png) | [Normal](player-ui/dmg-320x640.png) · [Full](player-ui/dmg-320x640-full.png) | [Normal](player-ui/color-320x640.png) · [Full](player-ui/color-320x640-full.png) | [Normal](player-ui/super-320x640.png) · [Full](player-ui/super-320x640-full.png) |
| 320×568 | [Open](player-ui/empty-320x568.png) | [Normal](player-ui/dmg-320x568.png) · [Full](player-ui/dmg-320x568-full.png) | [Normal](player-ui/color-320x568.png) · [Full](player-ui/color-320x568-full.png) | [Normal](player-ui/super-320x568.png) · [Full](player-ui/super-320x568-full.png) |
| 844×390 | [Open](player-ui/empty-844x390.png) | [Normal](player-ui/dmg-844x390.png) · [Full](player-ui/dmg-844x390-full.png) | [Normal](player-ui/color-844x390.png) · [Full](player-ui/color-844x390-full.png) | [Normal](player-ui/super-844x390.png) · [Full](player-ui/super-844x390-full.png) |
| 667×375 | [Open](player-ui/empty-667x375.png) | [Normal](player-ui/dmg-667x375.png) · [Full](player-ui/dmg-667x375-full.png) | [Normal](player-ui/color-667x375.png) · [Full](player-ui/color-667x375-full.png) | [Normal](player-ui/super-667x375.png) · [Full](player-ui/super-667x375-full.png) |
| 568×320 | [Open](player-ui/empty-568x320.png) | [Normal](player-ui/dmg-568x320.png) · [Full](player-ui/dmg-568x320-full.png) | [Normal](player-ui/color-568x320.png) · [Full](player-ui/color-568x320-full.png) | [Normal](player-ui/super-568x320.png) · [Full](player-ui/super-568x320-full.png) |
| 500×320 | [Open](player-ui/empty-500x320.png) | [Normal](player-ui/dmg-500x320.png) · [Full](player-ui/dmg-500x320-full.png) | [Normal](player-ui/color-500x320.png) · [Full](player-ui/color-500x320-full.png) | [Normal](player-ui/super-500x320.png) · [Full](player-ui/super-500x320-full.png) |
