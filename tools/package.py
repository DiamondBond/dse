#!/usr/bin/env python3
"""Build a deterministic player source archive without recursively embedding downloads."""

from pathlib import Path
import argparse, gzip, hashlib, json, shutil, tarfile, subprocess, sys

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument(
    "--release", action="store_true", help="Stage the current GitHub Release assets"
)
args = parser.parse_args()

root = Path(__file__).resolve().parents[1]
name = "dse-" + json.loads((root / "package.json").read_text())["version"]
out = root / "docs" / (name + ".tar.gz")
subprocess.run([sys.executable, str(root / "tools/pin.py"), "--check"], check=True)
pin = json.loads(
    (root / "app/pin.mjs").read_text().split("export const pin = ", 1)[1].rstrip(";\n")
)
library = json.loads((root / "reference/release.json").read_bytes())
if (
    library["version"] != pin["version"]
    or library["binaries"]["wasm"] != pin["files"]["dse.wasm"]
    or library["suite_sha256"] != pin["suite"]
):
    raise SystemExit("Mismatched reference docs and engine")
files = [
    root / "index.html",
    root / "player.html",
    *sorted((root / "app").glob("*")),
    root / "assets/cover.svg",
    root / "assets/diamond.svg",
    root / "assets/mark.svg",
]
pin["source_files"] = {
    p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
    for p in files
}
pin["library_manifest"] = hashlib.sha256(
    (root / "reference/release.json").read_bytes()
).hexdigest()
(root / "docs/release.json").write_text(json.dumps(pin, indent=2) + "\n")
with out.open("wb") as file, gzip.GzipFile(
    fileobj=file, mode="wb", filename="", mtime=0
) as gz, tarfile.open(fileobj=gz, mode="w|") as tar:
    for part in (
        "app",
        "assets",
        pin["folder"],
        "reference",
        "tests",
        "tools",
        "package.json",
        "index.html",
        "player.html",
        "docs/notices.html",
        "docs/release.json",
        "README.md",
        "LICENSE",
        "CONTRIBUTING.md",
        "SECURITY.md",
        "CHANGELOG.md",
    ):
        base = root / part
        for p in sorted(base.rglob("*") if base.is_dir() else [base]):
            if not p.is_file() or "downloads" in p.parts or "__pycache__" in p.parts:
                continue
            relative = p.relative_to(root).as_posix()
            if relative in {
                "reference/spec/0.1.html", "reference/spec/dse-0.1.pdf",
                "reference/spec/1.0.html", "reference/spec/dse-1.0.pdf",
            }:
                continue  # Compatibility URLs are only for the website.
            info = tar.gettarinfo(str(p), name + "/" + relative)
            info.uid = info.gid = info.mtime = 0
            info.uname = info.gname = ""
            info.mode = 0o644
            with p.open("rb") as data:
                tar.addfile(info, data)
(root / "docs/SHA256SUMS").write_text(
    "".join(
        hashlib.sha256(p.read_bytes()).hexdigest() + "  " + p.name + "\n"
        for p in sorted(out.parent.glob("dse-*.tar.gz"))
    )
)

if args.release:
    # Website checksums cover the archive history. Each release stands alone.
    stage = root / "build/release" / name
    stage.mkdir(parents=True, exist_ok=True)
    sums = []
    for source in (out, root / "docs/release.json"):
        target = stage / source.name
        shutil.copyfile(source, target)
        sums.append(hashlib.sha256(target.read_bytes()).hexdigest() + "  " + target.name)
    (stage / "SHA256SUMS").write_text("\n".join(sums) + "\n")
