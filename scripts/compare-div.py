"""Isolate the effect of DIV store encoding in the alternate SameSuite run."""
import hashlib
import os
from pathlib import Path
import subprocess

root = Path("target/research")
tools = Path(os.environ.get("RGBDS1_BIN", root / "rgb")).resolve()
output = root / "div-experiment"
output.mkdir(exist_ok=True)
for channel in (1, 2):
    tests = ["stop_div", "volume_div"]
    if channel == 1:
        tests.extend(["sweep", "sweep_restart"])
    for test in tests:
        name = f"channel_{channel}_{test}"
        directory = Path("apu") / f"channel_{channel}"
        source = root / "SameSuite" / directory / (name + ".asm")
        asm = output / source.name
        obj = asm.with_suffix(".o")
        rom = asm.with_suffix(".gb")
        original = source.read_text()
        assert "ld [rDIV], a" in original
        asm.write_text(original.replace("ld [rDIV], a", "ldh [rDIV], a"))
        subprocess.run([tools / "rgbasm", "-I", str(root / "SameSuite/include") + "/",
                        "-o", obj, asm], check=True)
        subprocess.run([tools / "rgblink", "-o", rom, obj], check=True)
        subprocess.run([tools / "rgbfix", "-jv", rom], check=True)
        pinned = (root / "Same6" / directory / rom.name).read_bytes()
        subprocess.check_output(["target/release/gb-runner", rom, "--model", "cgb",
                                          "--frames", "180", "--expect-regs", "0305080d1522"],
                                         text=True)
        print("PASS", name, "pinned_bytes_equal", pinned == rom.read_bytes(),
              "sha256", hashlib.sha256(rom.read_bytes()).hexdigest())
