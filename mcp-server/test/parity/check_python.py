#!/usr/bin/env python3
"""Parity check, Python side.

Runs the skill's make_review_ics.py on every fixture in test/fixtures/*.json and
compares the result with the committed golden file test/fixtures/<name>.ics.
UID and DTSTAMP lines are generated per run and are left out of the goldens.

Runs the skill's make_worksheet.py on every fixture in test/fixtures/sheets/*.json
and compares the result with test/fixtures/sheets/<name>.html, or, for a sheet the
script refuses, its error message with test/fixtures/sheets/<name>.error.

The TypeScript tools are checked against the same golden files in
test/parity.test.ts, so both paths must produce the same files.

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
SCRIPTS = HERE.parents[2] / "plugin" / "finland-homework-coach" / "skills" / "finland-homework-coach" / "scripts"
SCRIPT = SCRIPTS / "make_review_ics.py"
SHEET_SCRIPT = SCRIPTS / "make_worksheet.py"
SHEETS = FIXTURES / "sheets"


def strip_generated(ics: bytes) -> bytes:
    lines = ics.split(b"\r\n")
    return b"\r\n".join(l for l in lines if not l.startswith((b"UID:", b"DTSTAMP:")))


def run_python(fixture: dict) -> bytes:
    with tempfile.TemporaryDirectory() as tmp:
        cards = pathlib.Path(tmp) / "cards.json"
        out = pathlib.Path(tmp) / "out.ics"
        cards.write_text(json.dumps(fixture["cards"], ensure_ascii=False), encoding="utf-8")
        subprocess.run([sys.executable, "-I", str(SCRIPT), str(cards), "-o", str(out),
                        "--start", fixture["start"], "--time", fixture["time"],
                        "--language", fixture["language"]],
                       check=True, capture_output=True)
        return out.read_bytes()


def run_sheet(path: pathlib.Path) -> tuple[str, bytes]:
    """("html", file bytes) for a built sheet, ("error", message) for a refused one."""
    with tempfile.TemporaryDirectory() as tmp:
        out = pathlib.Path(tmp) / "out.html"
        proc = subprocess.run([sys.executable, "-I", str(SHEET_SCRIPT), str(path), "-o", str(out)],
                              capture_output=True)
        if proc.returncode == 0:
            return "html", out.read_bytes()
        return "error", proc.stderr.rstrip(b"\n")


def check_sheets(update: bool) -> int:
    failed = 0
    paths = sorted(SHEETS.glob("*.json"))
    if not paths:
        print("no sheet fixtures found", file=sys.stderr)
        return 1
    for path in paths:
        kind, got = run_sheet(path)
        golden = path.with_suffix("." + kind)
        other = path.with_suffix(".error" if kind == "html" else ".html")
        if update:
            golden.write_bytes(got)
            other.unlink(missing_ok=True)
            print(f"updated sheets/{golden.name}")
        elif other.exists() or not golden.exists() or golden.read_bytes() != got:
            failed += 1
            print(f"MISMATCH sheets/{path.name}: Python output ({kind}) differs from the golden file")
        else:
            print(f"ok sheets/{path.name}")
    return failed


def main() -> int:
    update = "--update" in sys.argv[1:]
    failed = check_sheets(update)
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
