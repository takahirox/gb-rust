"""Fetch and build diagnostic inputs outside the distribution. Run at repo root."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys

root = Path("target/research")
root.mkdir(parents=True, exist_ok=True)


def checkout(repo, revision):
    folder = root / repo.split("/")[1]
    if not folder.exists():
        subprocess.run(["git", "init", "-q", folder], check=True)
        subprocess.run(["git", "fetch", "--depth=1", "https://github.com/" + repo,
                        revision], cwd=folder, check=True)
        subprocess.run(["git", "checkout", "--detach", revision], cwd=folder, check=True)
    head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=folder).decode().strip()
    if head != revision:
        raise ValueError(f"Expected {revision} in {folder}, found {head}")
    subprocess.run(["git", "diff", "--exit-code", "--quiet", "HEAD"], cwd=folder, check=True)
    return folder


def build(folder, tools):
    env = dict(os.environ, PATH=str(tools.resolve()) + os.pathsep + os.environ["PATH"])
    subprocess.run(["make", "-r", "-B", "-j4"], cwd=folder, env=env, check=True)


def same_build(folder, tools, version):
    actual = subprocess.check_output([tools / "rgbasm", "--version"], stderr=subprocess.STDOUT)
    if ("v" + version).encode() not in actual:
        raise ValueError(f"Expected RGBDS {version} in {tools}")
    build(folder, tools)


checkout("retrio/gb-test-roms", "c240dd7d700e5c0b00a7bbba52b53e4ee67b5f15")
for name, rev, ext, digest in [
    ("dmg-acid2", "8a98ce731f96dde032ffb22ec36dc985d78fdb18", ".gb",
     "464e14b7d42e7feea0b7ede42be7071dc88913f75b9ffa444299424b63d1dff1"),
    ("cgb-acid2", "04c6ca40cf75b6a93513fe596de4ab797efaff97", ".gbc",
     "d24d6f38478f05567cccb96015b1479b0da6d2f70ef8966896ef0b10cd3062cf"),
]:
    checkout("mattcurrie/" + name, rev)
    rom = root / (name + ".rom")
    if not rom.exists():
        url = f"https://github.com/mattcurrie/{name}/releases/download/v1.0/{name}{ext}"
        subprocess.run(["curl", "-fsSL", "-o", rom, url], check=True)
    if hashlib.sha256(rom.read_bytes()).hexdigest() != digest:
        raise ValueError(f"Unexpected hash for {rom}")

moon = checkout("Gekkio/mooneye-test-suite", "31510e12eea6286d36eea060a6adde755e1067aa")
# Invoke the upstream assembly and link rules explicitly. This also avoids
# platform-dependent make globbing and incremental builds with old objects.
wla = Path(os.environ.get("WLA_BIN", root / "wla-build/binaries")).resolve()
for suite in ("acceptance", "emulator-only", "misc"):
    for source in sorted((moon / suite).rglob("*.s")):
        src = source.relative_to(moon)
        dst = Path("build") / src
        (moon / dst.parent).mkdir(parents=True, exist_ok=True)
        obj = dst.with_suffix(".o")
        link = dst.with_suffix(".link")
        (moon / link).write_text(f"[objects]\n{obj}\n")
        subprocess.run([wla / "wla-gb", "-I", "common", "-o", obj, src], cwd=moon, check=True)
        subprocess.run([wla / "wlalink", "-d", "-S", link, dst.with_suffix(".gb")],
                       cwd=moon, check=True)
same = checkout("LIJI32/SameSuite", "f15645fb049a47ea235f6d2c9a033e72d8087901")
# Use separate build trees to prevent mixing object files from different assemblers.
old = root / "Same6"
for item in subprocess.check_output(["git", "ls-files"], cwd=same, text=True).splitlines():
    dest = old / item
    if dest.exists() and dest.read_bytes() != (same / item).read_bytes():
        raise ValueError(f"Unexpected local source change at {dest}")
    if not dest.exists():
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(same / item, dest)
same_build(old, Path(os.environ.get("RGBDS6_BIN", root / "rgb6")), "0.6.1")
if "--rgbds1" in sys.argv:
    same_build(same, Path(os.environ.get("RGBDS1_BIN", root / "rgb")), "1.0.4")
