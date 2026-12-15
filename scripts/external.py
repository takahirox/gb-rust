"""Compare public diagnostics built in target/research. See docs/verification.md."""
from pathlib import Path
import re
import subprocess
import sys

base = Path("target/research")
runner = "target/release/gb-runner"
failed = 0


def check(rom, model, frames, marker="regs=0305080d1522", supported=True):
    global failed
    proc = subprocess.run([runner, base / rom, "--model", model, "--frames", str(frames)],
                          text=True, capture_output=True)
    ok = proc.returncode == 0 and marker in proc.stdout
    failed += supported and not ok
    if marker == "Passed":
        result = proc.stdout.partition("serial=")[2].strip()
    else:
        match = re.search(marker.partition("=")[0] + r"=\w+", proc.stdout)
        result = match[0] if match else proc.stderr.strip()
    status = "PASS" if ok else "FAIL" if supported else "UNSUPPORTED"
    print(status, model, frames, rom, result, flush=True)


def files(folder):
    roms = sorted((base / folder).rglob("*.gb"))
    if not roms:
        raise FileNotFoundError(folder)
    return [rom.relative_to(base) for rom in roms]


def same(folder):
    for rom in files(folder):
        model = "sgb" if "sgb" in rom.parts else "agb" if rom.stem.endswith("-A") else "cgb"
        early = "-cgb0" in rom.stem or "-cgbB" in rom.stem
        check(rom, model, 600 if model == "sgb" else 180, supported=not early)


if "--rgbds1" in sys.argv:
    same("SameSuite")
else:
    for model in ["dmg", "cgb"]:
        for test, frames in [("cpu_instrs", 3400), ("instr_timing", 240), ("mem_timing", 240)]:
            check(f"gb-test-roms/{test}/{test}.gb", model, frames, "Passed")
        for rom in files(f"gb-test-roms/{model}_sound/rom_singles"):
            check(rom, model, 1200, "ram_status=00deb061")
    for suite in ["acceptance", "emulator-only", "misc"]:
        for rom in files(f"mooneye-test-suite/build/{suite}"):
            name = rom.stem
            model = "dmg"
            if suite == "misc":
                model = "agb" if name.endswith("-A") else "cgb"
            elif "sgb" in name or name.endswith("-S"):
                model = "sgb2" if name.endswith("sgb2") else "sgb"
            revision = "dmg0" in name or name.endswith(("-mgb", "-cgb0"))
            long = suite == "emulator-only" or "sprites" in name or model == "sgb"
            check(rom, model, 600 if long else 180, supported=not revision)
    same("Same6")
sys.exit(int(failed > 0))
