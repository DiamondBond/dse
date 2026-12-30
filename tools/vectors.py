#!/usr/bin/env python3
"""Copy synthetic input and reference digests only, from a frozen host suite."""

from pathlib import Path
import json
import hashlib
import shutil
import zlib

base = Path(__file__).resolve().parents[1]
out = base / "tests/vectors"
out.mkdir(exist_ok=True)
suite = base.parent / "libdse/conformance/host-1"
cases = []
for case in json.loads((suite / "manifest.json").read_text())["cases"]:
    if case["id"] not in (
        "first-second-128",
        "studio-44100",
        "peq-spatial",
        "peq-studio",
    ):
        continue
    expected = zlib.decompress((suite / (case["output"] + ".z")).read_bytes())
    assert hashlib.sha256(expected).hexdigest() == case["output"]
    case["raw"] = hashlib.sha256(expected[: 8 * case["frames"]]).hexdigest()
    source = suite / (case["input"] + ".z")
    shutil.copyfile(source, out / source.name)
    cases.append(case)
(out / "cases.json").write_text(json.dumps(cases, indent=2) + "\n")
