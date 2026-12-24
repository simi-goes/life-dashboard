import csv
import json

from pipeline.build import build
from pipeline.ingest import hms_to_seconds, parse_block, parse_export

RUN = """1. Outdoor Run — 2026-12-17
   Location: London Run
   Start Coordinates: 51.587002, -0.044000
   Time Window: startTimestamp=1 | endTimestamp=2
   Duration: 38:39 | Distance: 6.09 km
   Average Pace: 6:21 /km | Avg HR: 135 bpm | Calories: 404 kcal
   LabelId: 482511843988897893 | SportType: 100"""

GYM = """2. Gym Cardio — 2026-12-16
   Location: Gym Cardio
   Time Window: startTimestamp=1 | endTimestamp=2
   Duration: 1:01:17
 | Avg HR: 132 bpm | Calories: 564 kcal
   LabelId: 1 | SportType: 400"""


def test_hms():
    assert hms_to_seconds("38:39") == 2319
    assert hms_to_seconds("1:01:17") == 3677


def test_parse_run():
    r = parse_block(RUN)
    assert r["sport_group"] == "run" and r["distance_km"] == 6.09
    assert r["avg_hr"] == 135 and r["duration_s"] == 2319


def test_no_location_or_coordinates_leak():
    r = parse_block(RUN)
    assert "51.587" not in json.dumps(r) and r["name"] == ""


def test_hr_on_wrapped_line():
    r = parse_block(GYM)
    assert r["avg_hr"] == 132 and r["distance_km"] is None


def test_export_sorted():
    rows = parse_export(RUN + "\n\n" + GYM)
    assert [r["date"] for r in rows] == ["2026-12-16", "2026-12-17"]


def test_build_aggregates(tmp_path):
    rows = parse_export(RUN + "\n\n" + GYM)
    p = tmp_path / "a.csv"
    with open(p, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    rec = tmp_path / "r.json"
    rec.write_text("{}")
    out = build(str(p), str(rec))
    run = next(t for t in out["totals"] if t["group"] == "run")
    assert run["sessions"] == 1 and run["km"] == 6.0
    assert out["weekly"][0]["run_km"] == 6.1
