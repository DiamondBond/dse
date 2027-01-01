#!/usr/bin/env python3
"""Exercise the shipped player on a loopback origin with Chromium and ChromeDriver."""

import contextlib
from functools import partial
import http.server
from pathlib import Path
import threading
import time
import json
from driver import Driver

ROOT = Path(__file__).resolve().parents[1]


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@contextlib.contextmanager
def server():
    handler = partial(Handler, directory=ROOT)
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as httpd:
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{httpd.server_port}/"
        finally:
            httpd.shutdown()
            thread.join()


def until(fn, timeout=10):
    start = time.monotonic()
    while time.monotonic() - start < timeout:
        value = fn()
        if value:
            return value
        time.sleep(0.04)
    raise RuntimeError("Timed out waiting for a browser result")


def probes(d, origin):
    d.get(origin + "tests/verify.html")
    result = until(lambda: d.execute_script("return window.probeResults"), 30)
    assert result["ok"], result
    cases = json.loads((ROOT / "tests/vectors/cases.json").read_bytes())
    assert len(cases) == 22 and len({case["id"] for case in cases}) == 22
    assert [(r["id"], r["off"]) for r in result["results"]] == [
        (case["id"], off) for case in cases for off in (False, True)
    ]
    print(f"{2 * len(cases)} worklet comparisons at 44.1 and 48 kHz passed.", flush=True)
    return result["results"]


def stress(d, origin, seconds):
    d.get(origin + "tests/stress.html?seconds=" + str(seconds))
    d.find_element("id", "run").click()
    start = time.monotonic()
    while time.monotonic() - start < seconds * 1.2 + 15:
        result = d.execute_script("return window.stress")
        if result:
            assert result["ok"], result
            (ROOT / "build" / f"stress-{seconds}.json").write_text(
                json.dumps(result, indent=2) + "\n"
            )
            for run in result["results"]:
                assert run["peak"] > 0 and run["renderer"] == run["frames"], run
                assert run["invalid"] == run["clips"] == run["jumps"] == 0, run
            print(result, flush=True)
            return
        time.sleep(min(20, max(0.3, seconds / 20)))
        print(
            d.execute_script(
                "return Object.values(window.progress).map(s=>[s.rate,s.elapsed,s.jumps,s.invalid,s.clips])"
            ),
            flush=True,
        )
    raise RuntimeError("Stream check timed out")


if __name__ == "__main__":
    import argparse

    ap = argparse.ArgumentParser()
    ap.add_argument("--stress", type=int)
    args = ap.parse_args()
    (ROOT / "build").mkdir(exist_ok=True)
    with server() as origin, Driver() as d:
        try:
            if args.stress:
                stress(d, origin, args.stress)
                raise SystemExit(0)
            results = probes(d, origin)
            (ROOT / "build").mkdir(exist_ok=True)
            (ROOT / "build/worklet.json").write_text(
                json.dumps(results, indent=2) + "\n"
            )
        finally:
            print(d.get_log("browser"))
