#!/usr/bin/env python3
"""Build a deterministic player source archive without recursively embedding downloads."""
from pathlib import Path
import gzip,hashlib,json,tarfile

root=Path(__file__).resolve().parents[1]
name="dse-"+json.loads((root/"package.json").read_text())["version"]
out=root/"docs"/(name+".tar.gz")
with out.open("wb") as file,gzip.GzipFile(fileobj=file,mode="wb",filename="",mtime=0) as gz,tarfile.open(fileobj=gz,mode="w|") as tar:
    for part in ("app","assets","vendor","tests","tools","package.json","index.html","docs/notices.html","README.md","LICENSE"):
        base=root/part
        for p in sorted(base.rglob("*") if base.is_dir() else [base]):
            if not p.is_file() or "__pycache__" in p.parts: continue
            info=tar.gettarinfo(str(p),name+"/"+p.relative_to(root).as_posix())
            info.uid=info.gid=info.mtime=0
            info.uname=info.gname=""
            info.mode=0o644
            with p.open("rb") as data: tar.addfile(info,data)
(root/"docs/SHA256SUMS").write_text(hashlib.sha256(out.read_bytes()).hexdigest()+"  "+out.name+"\n")
