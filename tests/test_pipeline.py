import csv

from pipeline.build import build
from pipeline.ingest import (PUBLIC_GRID_DEG, assign_places, haversine_km,
                             hms_to_seconds, parse_block, parse_export, write_csv,
                             FIELDS, PLACE_FIELDS)


def block(n, title, date, loc, coords, dur, dist, sport):
    xy = f"\n   Start Coordinates: {coords}" if coords else ""
    d = f" | Distance: {dist} km" if dist else ""
    return (f"{n}. {title} — {date}\n   Location: {loc}{xy}\n"
            f"   Time Window: startTimestamp=1 | endTimestamp=2\n   Duration: {dur}{d}\n"
            f" | Avg HR: 135 bpm | Calories: 404 kcal\n   LabelId: 1 | SportType: {sport}")


RUN = block(1, "Outdoor Run", "2026-12-17", "London Run", "51.587002, -0.044000", "38:39", "6.09", 100)
RUN2 = block(2, "Outdoor Run", "2026-12-10", "London Run", "51.560000, -0.100000", "30:00", "5.0", 100)
ALPS = block(3, "Cycling", "2026-11-01", "Innsbruck Road Bike", "47.270000, 11.390000", "1:00:00", "30", 200)
GYM = block(4, "Gym Cardio", "2026-12-16", "Gym Cardio", None, "1:01:17", None, 400)
OLD = block(5, "Pool Swim", "2025-01-01", "Pool Swim", None, "30:00", "1.0", 300)

FAKE_COUNTRIES = lambda pts: [("XX", "Testland", "999")] * len(pts)


def test_hms():
    assert hms_to_seconds("38:39") == 2319
    assert hms_to_seconds("1:01:17") == 3677


def test_parse_run():
    r = parse_block(RUN)
    assert r["sport_group"] == "run" and r["distance_km"] == 6.09
    assert r["avg_hr"] == 135 and r["duration_s"] == 2319 and r["_loc"] == "London"


def test_hr_on_wrapped_line_and_no_gps():
    r = parse_block(GYM)
    assert r["avg_hr"] == 135
    assert r["_lat"] is None and r["_loc"] is None


def test_clustering_groups_nearby_and_separates_far():
    rows = parse_export("\n\n".join([RUN, RUN2, ALPS, GYM]))
    table = assign_places(rows, FAKE_COUNTRIES)
    assert {t["place"] for t in table} == {"London", "Innsbruck"}
    assert haversine_km((51.587, -0.044), (51.56, -0.10)) < 30
    assert [r["place"] for r in rows if r["sport"] == "Gym Cardio"] == [""]


def test_published_files_never_contain_raw_coordinates(tmp_path):
    rows = parse_export("\n\n".join([RUN, RUN2, ALPS, GYM]))
    table = assign_places(rows, FAKE_COUNTRIES)
    write_csv(str(tmp_path / "a.csv"), FIELDS, rows)
    write_csv(str(tmp_path / "p.csv"), PLACE_FIELDS, table)
    text = (tmp_path / "a.csv").read_text() + (tmp_path / "p.csv").read_text()
    for raw in ("51.587", "-0.044", "47.27", "11.39", "_lat", "_lon"):
        assert raw not in text
    for t in table:  # coordinates sit on the coarse public grid
        assert round(t["lat"] / PUBLIC_GRID_DEG, 6) % 1 == 0


def _build(tmp_path, blocks, overrides=""):
    rows = parse_export("\n\n".join(blocks))
    table = assign_places(rows, FAKE_COUNTRIES)
    write_csv(str(tmp_path / "a.csv"), FIELDS, rows)
    write_csv(str(tmp_path / "p.csv"), PLACE_FIELDS, table)
    (tmp_path / "rules.csv").write_text(
        "match_sport,min_duration_min,new_sport,new_group,reason\n"
        "Gym Cardio,15,Indoor Ride,indoor_bike,test\n")
    (tmp_path / "ov.csv").write_text(
        "date,sport,duration_s,new_sport,new_group,reason\n" + overrides)
    return build(str(tmp_path / "a.csv"), str(tmp_path / "p.csv"),
                 str(tmp_path / "rules.csv"), str(tmp_path / "ov.csv"))


def test_indoor_rides_reclassified_from_gym_cardio(tmp_path):
    short = block(6, "Gym Cardio", "2026-12-15", "Gym Cardio", None, "5:15", None, 400)
    out = _build(tmp_path, [RUN, GYM, short])
    assert out["cleansed_sessions"] == 1          # the 5-minute session is left alone
    assert out["sessions_per_week"]["bike"] == round(1 / (365 / 7), 1)
    wk = {k: sum(w[k] for w in out["weekly"]) for k in ("indoor_bike", "other")}
    assert round(wk["indoor_bike"], 2) == round(3677 / 3600, 2)
    assert round(wk["other"], 2) == round(315 / 3600, 2)


def test_override_beats_rule(tmp_path):
    out = _build(tmp_path, [RUN, GYM],
                 overrides="2026-12-16,Gym Cardio,3677,Elliptical,other,not a ride\n")
    assert out["cleansed_sessions"] == 1
    assert sum(w["indoor_bike"] for w in out["weekly"]) == 0


def test_build_rolling_window_and_aggregates(tmp_path):
    out = _build(tmp_path, [RUN, RUN2, ALPS, GYM, OLD])
    # the 2025-01-01 swim is outside the 365-day window
    assert out["sessions_per_week"]["swim"] == 0.0
    assert out["sessions_per_week"]["run"] == round(2 / (365 / 7), 1)
    assert out["hours_trained"] == round((2319 + 1800 + 3600 + 3677) / 3600)
    london = next(p for p in out["places"] if p["place"] == "London")
    assert london["sessions"] == 2 and out["countries"] == ["Testland"]
    assert out["country_ids"] == ["999"]
