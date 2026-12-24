"""Parse a COROS activity export (text) into a clean, privacy-safe CSV.

GPS start coordinates and internal IDs are deliberately dropped: the output of
this step is committed to a public repo.
"""
from __future__ import annotations

import csv
import re
import sys
from datetime import date
from pathlib import Path

SPORT_GROUPS = {
    100: "run", 101: "run", 102: "run", 103: "run", 104: "hike",
    200: "bike", 201: "bike", 202: "bike", 203: "bike", 204: "bike",
    300: "swim", 301: "swim",
    400: "gym", 401: "gym", 402: "strength",
    904: "mobility", 905: "mobility",
    900: "walk", 10000: "triathlon",
}
FIELDS = ["date", "sport", "sport_group", "name", "duration_s", "distance_km",
          "avg_hr", "calories", "sets"]


def hms_to_seconds(text: str) -> int:
    parts = [int(p) for p in text.split(":")]
    while len(parts) < 3:
        parts.insert(0, 0)
    h, m, s = parts
    return h * 3600 + m * 60 + s


def _num(pattern: str, block: str):
    m = re.search(pattern, block)
    return float(m.group(1)) if m else None


def parse_block(block: str) -> dict | None:
    head = re.match(r"\s*\d+\. (.+?) — (\d{4}-\d{2}-\d{2})", block)
    dur = re.search(r"Duration: ([\d:]+)", block)
    code = re.search(r"SportType: (\d+)", block)
    if not (head and dur and code):
        return None
    sport_code = int(code.group(1))
    loc = re.search(r"Location: (.+)", block)
    return {
        "date": date.fromisoformat(head.group(2)).isoformat(),
        "sport": head.group(1).strip(),
        "sport_group": SPORT_GROUPS.get(sport_code, "other"),
        # Race names are public information; other locations are not needed.
        "name": loc.group(1).strip() if sport_code == 10000 and loc else "",
        "duration_s": hms_to_seconds(dur.group(1)),
        "distance_km": _num(r"Distance: ([\d.]+) km", block),
        "avg_hr": _num(r"Avg HR: (\d+) bpm", block),
        "calories": _num(r"Calories: (\d+) kcal", block),
        "sets": _num(r"Sets: (\d+)", block),
    }


def parse_export(text: str) -> list[dict]:
    blocks = re.split(r"\n\s*\n(?=\d+\. )", text)
    rows = [r for r in (parse_block(b) for b in blocks) if r]
    return sorted(rows, key=lambda r: r["date"])


def main(src: str, dst: str) -> None:
    rows = parse_export(Path(src).read_text())
    with open(dst, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        w.writerows(rows)
    print(f"wrote {len(rows)} activities to {dst}")


if __name__ == "__main__":
    main(*sys.argv[1:3])
