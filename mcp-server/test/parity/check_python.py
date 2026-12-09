#!/usr/bin/env python3
"""Parity check, Python side.

Runs the skill's make_review_ics.py on every fixture in test/fixtures/*.json and
compares the result with the committed golden file test/fixtures/<name>.ics.
The TypeScript tool is checked against the same golden files in
test/parity.test.ts, so both paths must produce the same calendar.

UID and DTSTAMP lines are generated per run and are left out of the goldens.

Usage:
    python3 test/parity/check_python.py            # check
    python3 test/parity/check_python.py --update   # rewrite the goldens
"""
import json
import pathlib
import subprocess
import sys
import tempfile

HERE = pathlib.Path(__file__).resolve().parent
FIXTURES = HERE.parent / "fixtures"
SCRIPT = (HERE.parents[2] / "plugin" / "finland-homework-coach" / "skills"
          / "finland-homework-coach" / "scripts" / "make_review_ics.py")


def strip_generated(ics: bytes) -> bytes:
    lines = ics.split(b"\r\n")
    return b"\r\n".join(l for l in lines if not l.startswith((b"UID:", b"DTSTAMP:")))


def run_python(fixture: dict) -> bytes:
    with tempfile.TemporaryDirectory() as tmp:
        cards = pathlib.Path(tmp) / "cards.json"
        out = pathlib.Path(tmp) / "out.ics"
        cards.write_text(json.dumps(fixture["cards"], ensure_ascii=False), encoding="utf-8")
        subprocess.run([sys.executable, "-I", str(SCRIPT), str(cards), "-o", str(out),
                        "--start", fixture["start"], "--time", fixture["time"]],
                       check=True, capture_output=True)
        return out.read_bytes()


def main() -> int:
    update = "--update" in sys.argv[1:]
    failed = 0
    paths = sorted(FIXTURES.glob("*.json"))
    if not paths:
        print("no fixtures found", file=sys.stderr)
        return 1
    for path in paths:
        fixture = json.loads(path.read_text(encoding="utf-8"))
        got = strip_generated(run_python(fixture))
        golden = path.with_suffix(".ics")
        if update:
            golden.write_bytes(got)
            print(f"updated {golden.name}")
        elif not golden.exists() or golden.read_bytes() != got:
            failed += 1
            print(f"MISMATCH {path.name}: Python output differs from {golden.name}")
        else:
            print(f"ok {path.name}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
