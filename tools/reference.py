#!/usr/bin/env python3
"""Copy the library's offline reading material and link back to the player."""

from pathlib import Path
import shutil

root = Path(__file__).resolve().parents[1]
out = root / "reference"
shutil.copytree(
    root.parent / "libdse/docs",
    out,
    dirs_exist_ok=True,
    ignore=shutil.ignore_patterns("list.html", "__pycache__"),
)
for page in out.rglob("*.html"):
    path = "../" * len(page.relative_to(out).parts)
    s = page.read_text().replace(
        'href="https://diamondbond.github.io/dse/"', f'href="{path}"'
    )
    page.write_text(s)
