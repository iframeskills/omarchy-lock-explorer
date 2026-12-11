#!/usr/bin/env python3
# Reads one or more qmllint --json reports on stdin and fails on the files that
# cannot be parsed at all, that import something they do not use, or that name a
# member that another QML file of this repo does not have. Called by
# extras/qml-syntax-check.sh; see there for why the other warnings are left alone.
import json
from pathlib import Path
import re
import sys

expected = sys.argv[1] if len(sys.argv) > 1 else "?"

raw = sys.stdin.read().strip()
decoder = json.JSONDecoder()
entries = []
at = 0
try:
    while True:
        report, at = decoder.raw_decode(raw, at)
        # The shape has moved between Qt versions: {"files": [...]} in 6.x, a
        # bare list in some builds.
        entries += report.get("files", []) if isinstance(report, dict) else report
        while raw[at:at + 1].isspace():
            at += 1
        if at == len(raw):
            break
except json.JSONDecodeError as error:
    head = raw[at:at + 200].replace("\n", " ")
    print(f"FAIL: qmllint report is not JSON ({error})")
    if head:
        print(f"  report started: {head}")
    raise SystemExit(1)

local_types = {file.stem for file in Path(__file__).resolve().parents[1].rglob("*.qml")}


def breaks_contract(category, message):
    if category in ("unresolved-alias", "alias-cycle"):
        return True
    target = re.search(r'not found on type "(\w+)"', message)
    return category == "missing-property" and target is not None and target[1] in local_types


broken = []
unused = []
missing = []
for entry in entries:
    name = entry.get("filename", "?")
    for warning in entry.get("warnings", []):
        severity = str(warning.get("type", warning.get("severity", ""))).lower()
        category = str(warning.get("id", "")).lower()
        place = f"{name}:{warning.get('line', 0)}:{warning.get('column', 0)}: {warning.get('message', '')}"
        if category == "unused-imports":
            unused.append(place)
            continue
        if breaks_contract(category, warning.get("message", "")):
            missing.append(place)
            continue
        # A file that will not parse is reported as an ordinary warning in the
        # `syntax` category, not as a critical, so both have to be caught: the
        # Duplicate names and bindings can also prevent QML object creation
        # even when qmllint reports them as warnings.
        if category not in ("syntax", "duplicated-name", "duplicate-property-binding") and severity not in ("critical", "error"):
            continue
        broken.append(place)

for title, lines in (("QML that will not parse", broken), ("imports that nothing uses", unused), ("members that do not exist", missing)):
    if lines:
        print(f"FAIL: {title}")
        for line in lines:
            print("  " + line)
if broken or unused or missing:
    raise SystemExit(1)

if expected != "?" and len(entries) != int(expected):
    print(f"FAIL: qmllint reported {len(entries)} of {expected} files")
    raise SystemExit(1)

print(f"qml syntax: OK ({len(entries)} of {expected} files reported)")
