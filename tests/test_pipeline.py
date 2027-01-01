import csv
from datetime import date

from pipeline.build import build
from pipeline.ingest import (PUBLIC_GRID_DEG, assign_places, haversine_km, local_hour,
                             hms_to_seconds, parse_block, parse_export, write_csv,
                             FIELDS, PLACE_FIELDS)


def block(n, title, date, loc, coords, dur, dist, sport):
    xy = f"\n   Start Coordinates: {coords}" if coords else ""
    d = f" | Distance: {dist} km" if dist else ""
    return (f"{n}. {title} — {date}\n   Location: {loc}{xy}\n"
            f"   Time Window: startTimestamp=1 | endTimestamp=2\n   Duration: {dur}{d}\n"
            f" | Avg HR: 135 bpm | Calories: 404 kcal\n   LabelId: 1 | SportType: {sport}")


RUN = block(1, "Outdoor Run", "2026-12-17", "London Run", "51.500700, -0.124600", "38:39", "6.09", 100)
RUN2 = block(2, "Outdoor Run", "2026-12-10", "London Run", "51.497500, -0.135700", "30:00", "5.0", 100)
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
    assert haversine_km((51.5007, -0.1246), (51.4975, -0.1357)) < 30
    assert [r["place"] for r in rows if r["sport"] == "Gym Cardio"] == [""]


def test_published_files_never_contain_raw_coordinates(tmp_path):
    rows = parse_export("\n\n".join([RUN, RUN2, ALPS, GYM]))
    table = assign_places(rows, FAKE_COUNTRIES)
    write_csv(str(tmp_path / "a.csv"), FIELDS, rows)
    write_csv(str(tmp_path / "p.csv"), PLACE_FIELDS, table)
    text = (tmp_path / "a.csv").read_text() + (tmp_path / "p.csv").read_text()
    for raw in ("51.5007", "-0.1246", "51.4975", "-0.1357", "47.27", "11.39", "_lat", "_lon"):
        assert raw not in text
    for t in table:  # coordinates sit on the coarse public grid
        assert round(t["lat"] / PUBLIC_GRID_DEG, 6) % 1 == 0


def isbn_of(title):
    return {"A Book": "9780000000001"}.get(title, "")


def _reading(tmp_path, rows):
    lines = ["Title,Authors,ISBN/UID,Format,Read Status,Dates Read"]
    lines += [f'"{t}",X,{isbn_of(t)},{f},{s},"{d}"' for t, f, s, d in rows]
    (tmp_path / "reading.csv").write_text("\n".join(lines) + "\n")


def _build(tmp_path, blocks, overrides="", reading=None, hours=None):
    rows = parse_export("\n\n".join(blocks))
    for i, r in enumerate(rows):
        if hours:
            r["start_hour"] = hours[i % len(hours)]
    table = assign_places(rows, FAKE_COUNTRIES)
    write_csv(str(tmp_path / "a.csv"), FIELDS, rows)
    write_csv(str(tmp_path / "p.csv"), PLACE_FIELDS, table)
    (tmp_path / "rules.csv").write_text(
        "match_sport,min_duration_min,new_sport,new_group,reason\n"
        "Gym Cardio,15,Indoor Ride,indoor_bike,test\n")
    (tmp_path / "ov.csv").write_text(
        "date,sport,duration_s,new_sport,new_group,reason\n" + overrides)
    _reading(tmp_path, reading or [("A Book", "hardcover", "read", "2026/12/01-2026/12/04")])
    return build(str(tmp_path / "a.csv"), str(tmp_path / "p.csv"), str(tmp_path / "rules.csv"),
                 str(tmp_path / "ov.csv"), str(tmp_path / "reading.csv"))


def win(out, key):
    return next(w for w in out["windows"] if w["key"] == key)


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
    assert haversine_km((51.5007, -0.1246), (51.4975, -0.1357)) < 30
    assert [r["place"] for r in rows if r["sport"] == "Gym Cardio"] == [""]


def test_published_files_never_contain_raw_coordinates(tmp_path):
    rows = parse_export("\n\n".join([RUN, RUN2, ALPS, GYM]))
    table = assign_places(rows, FAKE_COUNTRIES)
    write_csv(str(tmp_path / "a.csv"), FIELDS, rows)
    write_csv(str(tmp_path / "p.csv"), PLACE_FIELDS, table)
    text = (tmp_path / "a.csv").read_text() + (tmp_path / "p.csv").read_text()
    for raw in ("51.5007", "-0.1246", "51.4975", "-0.1357", "47.27", "11.39", "_lat", "_lon"):
        assert raw not in text
    for t in table:  # coordinates sit on the coarse public grid
        assert round(t["lat"] / PUBLIC_GRID_DEG, 6) % 1 == 0


def test_windows_cover_rolling_year_and_each_calendar_year(tmp_path):
    out = _build(tmp_path, [RUN, RUN2, ALPS, GYM, OLD])
    keys = [w["key"] for w in out["windows"]]
    assert keys == ["last12", "2026", "2025"]
    assert win(out, "2026")["partial"] is True and win(out, "2025")["partial"] is False
    # the 2025-01-01 swim is outside the rolling window but inside 2025
    assert win(out, "last12")["training"]["sessions"]["swim"] == 0
    assert win(out, "2025")["training"]["sessions"]["swim"] == 1


def test_rolling_window_aggregates(tmp_path):
    out = _build(tmp_path, [RUN, RUN2, ALPS, GYM, OLD])
    t = win(out, "last12")["training"]
    assert t["per_week"]["run"] == round(2 / (365 / 7), 1)
    assert t["hours_total"] == round((2319 + 1800 + 3600 + 3677) / 3600)
    london = next(p for p in win(out, "last12")["places"] if p["place"] == "London")
    assert london["sessions"] == 2 and london["country"] == "Testland"


def test_daily_facts_match_window_totals(tmp_path):
    out = _build(tmp_path, [RUN, RUN2, ALPS, GYM, OLD])
    w = win(out, "2026")
    s = sum(sum(r[1:]) for r in out["daily"] if w["start"] <= r[0] <= w["end"])
    assert abs(s - sum(w["training"]["hours"].values())) < 0.2   # per-group values are rounded


def test_indoor_rides_reclassified_from_gym_cardio(tmp_path):
    short = block(6, "Gym Cardio", "2026-12-15", "Gym Cardio", None, "5:15", None, 400)
    out = _build(tmp_path, [RUN, GYM, short])
    assert out["cleansed_sessions"] == 1          # the 5-minute session is left alone
    t = win(out, "2026")["training"]
    assert t["sessions"]["indoor_bike"] == 1 and t["sessions"]["other"] == 1
    weeks = ((date(2026, 12, 17) - date(2026, 1, 1)).days + 1) / 7
    assert t["per_week"]["bike"] == round(1 / weeks, 1)


def test_override_beats_rule(tmp_path):
    out = _build(tmp_path, [RUN, GYM],
                 overrides="2026-12-16,Gym Cardio,3677,Elliptical,other,not a ride\n")
    assert out["cleansed_sessions"] == 1
    assert win(out, "2026")["training"]["sessions"]["indoor_bike"] == 0


def test_reading_windows_formats_and_books(tmp_path):
    rows = [
        ("Old", "hardcover", "read", "2024/01/01-2024/01/10"),
        ("A", "hardcover", "read", "2026/01/05-2026/01/09"),           # 5 days
        ("B", "digital", "read", "2026/03/01-2026/03/01"),             # 1 day
        ("Reread", "paperback", "read", "2025/12/01-2025/12/02, 2026/12/10-2026/12/20"),
        ("No dates", "paperback", "read", ""),
        ("Later", "hardcover", "to-read", ""),
        ("Gave up", "", "did-not-finish", ""),
    ]
    out = _build(tmp_path, [RUN], reading=rows)
    r = win(out, "2026")["reading"]
    assert r["books_finished"] == 3
    assert r["formats"] == {"hardcover": 1, "digital": 1, "paperback": 1}
    assert r["median_days_to_finish"] == 5 and r["fastest_days"] == 1
    assert len(r["monthly"]) == 12 and sum(m["books"] for m in r["monthly"]) == 3
    assert win(out, "2024")["reading"]["books_finished"] == 1
    assert win(out, "2025")["reading"]["books_finished"] == 1      # the first read of "Reread"
    assert out["reading_extra"] == {"to_read": 1, "undated_reads": 1}
    assert [b["title"] for b in out["books"]][:2] == ["Old", "Reread"]  # chronological


def test_page_counts_come_from_optional_isbn_file(tmp_path):
    (tmp_path / "book_pages.csv").write_text("isbn,title,pages\n9780000000001,A Book,320\n")
    out = _build(tmp_path, [RUN])
    assert out["books"][0]["pages"] == 320


def test_page_counts_are_null_without_the_file(tmp_path):
    out = _build(tmp_path, [RUN])
    assert out["books"][0]["pages"] is None


def test_fetch_pages_keeps_manual_rows_and_falls_back(tmp_path):
    from pipeline import fetch_pages as fp
    reading = tmp_path / "reading.csv"
    reading.write_text(
        "Title,Authors,ISBN/UID,Format,Read Status,Dates Read\n"
        'One,X,9780000000001,paperback,read,"2026/01/01-2026/01/05"\n'
        'Two,X,9780000000002,paperback,read,"2026/02/01-2026/02/05"\n'
        'Three,X,9780000000003,paperback,read,"2026/03/01-2026/03/05"\n'
        'Four: A Subtitle,Y Z,9780000000004,audio,read,"2026/03/01-2026/03/05"\n'
        'Odd,X,not-an-isbn,paperback,read,"2026/04/01-2026/04/05"\n')
    pages = tmp_path / "book_pages.csv"
    pages.write_text("isbn,title,pages\n9780000000001,One,111\n")           # manual entry must win
    calls = {"ol": [], "gb": [], "bt": []}
    ol = lambda isbns, fetch=None: (calls["ol"].append(isbns), {"9780000000002": 250})[1]
    gb = lambda isbns, fetch=None: (calls["gb"].append(isbns), {"9780000000003": 400})[1]
    bt = lambda books, fetch=None: (calls["bt"].append(books), {"9780000000004": 300})[1]
    orig = fp.lookup
    fp.lookup = lambda isbns, books=None: orig(isbns, books, ol=ol, gb=gb, bt=bt)
    try:
        fp.main(str(reading), str(pages))
    finally:
        fp.lookup = orig
    assert calls["ol"] == [["9780000000002", "9780000000003", "9780000000004"]]   # skips the one we already have
    assert calls["gb"] == [["9780000000003", "9780000000004"]]                     # only the leftovers
    assert calls["bt"] == [{"9780000000004": ("Four: A Subtitle", "Y Z")}]         # title search is last resort
    assert fp.load_existing(pages) == {"9780000000001": ("One", 111, "isbn"), "9780000000002": ("Two", 250, "isbn"),
                                       "9780000000003": ("Three", 400, "isbn"), "9780000000004": ("Four: A Subtitle", 300, "title")}
    assert fp.plausible(5) is None and fp.plausible(5000) is None and fp.plausible(300) == 300
    assert fp.same_title("Four: A Subtitle", "Four") and not fp.same_title("Four", "Five")
    


def test_local_hour_uses_country_time_zone():
    noon_utc = 1782907200  # 2026-07-01 12:00 UTC (British Summer Time)
    assert local_hour(noon_utc, "GB", None) == 13
    assert local_hour(noon_utc, "AT", None) == 14
    assert local_hour(noon_utc, None, None) == 13          # no GPS: home time zone
    assert local_hour(noon_utc, "CA", -123.1) == 5          # Vancouver
    assert local_hour(None, "GB", None) is None


def _many_runs(n, long_day):
    out = []
    for i in range(n):
        d = f"2026-{1 + i // 28:02d}-{1 + i % 28:02d}"
        mins = 30 + (i % 5)
        out.append(block(i + 1, "Outdoor Run", d, "London Run", "51.5, -0.12", f"{mins}:00", f"{mins / 6:.2f}", 100))
    out.append(block(n + 1, "Outdoor Run", long_day, "London Run", "51.5, -0.12", "2:30:00", "25", 100))
    return out


def test_a_much_longer_run_is_flagged_as_standout(tmp_path):
    out = _build(tmp_path, _many_runs(40, "2026-12-05"))
    cols = out["sessions_columns"]
    rows = [dict(zip(cols, r)) for r in out["sessions"]]
    assert len(rows) == 41
    flagged = [out["sessions"][x["i"]] for x in out["standouts"]]
    assert [dict(zip(cols, r))["date"] for r in flagged] == ["2026-12-05"]
    assert any("longest run" in w["text"].lower() or "long run" in w["text"].lower()
               for w in out["standouts"][0]["why"])
    assert all(r["score"] is not None for r in rows)


def test_too_little_history_means_no_score(tmp_path):
    out = _build(tmp_path, [RUN, RUN2])
    assert out["standouts"] == []
    assert all(r[out["sessions_columns"].index("score")] is None for r in out["sessions"])


def test_time_of_day_counts_cover_24_hours_and_match_session_totals(tmp_path):
    out = _build(tmp_path, [RUN, RUN2, ALPS, GYM, OLD], hours=[6])
    w = win(out, "last12")
    by_hour = w["training"]["by_hour"]
    assert all(len(v) == 24 for v in by_hour.values())
    assert sum(sum(v) for v in by_hour.values()) == sum(w["training"]["sessions"].values())
    assert sum(v[6] for v in by_hour.values()) == sum(w["training"]["sessions"].values())


def test_staging_works_without_start_hour_column(tmp_path):
    out = _build(tmp_path, [RUN])
    assert out["sessions"]    # fixtures predate start_hour; sessions still build


# ---- races, build-up and maintenance ----

from pipeline.races import load_races


def _races(tmp_path, body):
    (tmp_path / "races.csv").write_text("date,name,type,buildup_weeks\n" + body)
    return str(tmp_path / "races.csv")


def test_load_races_defaults_and_order(tmp_path):
    r = load_races(_races(tmp_path, "2026-08-30,B,70.3,\n2025-06-01,A,,0\n\n"))
    assert [x["name"] for x in r] == ["A", "B"]
    assert [x["weeks"] for x in r] == [0, 12]
    assert [x["id"] for x in r] == [0, 1]
    assert load_races(str(tmp_path / "missing.csv")) == [] and load_races(None) == []


def test_load_races_rejects_bad_rows_with_line_number(tmp_path):
    import pytest
    for body, msg in [("30/08/2026,X,,\n", "line 2"), ("2026-08-30,,,\n", "name is empty"),
                      ("2026-08-30,X,,-3\n", "buildup_weeks"), ("2026-08-30,X,,99\n", "buildup_weeks")]:
        with pytest.raises(ValueError, match=msg):
            load_races(_races(tmp_path, body))


def _build_races(tmp_path, race_body, blocks=None):
    races = _races(tmp_path, race_body)
    rows = parse_export("\n\n".join(blocks or [RUN, RUN2, ALPS, GYM, OLD]))
    write_csv(str(tmp_path / "a.csv"), FIELDS, rows)
    write_csv(str(tmp_path / "p.csv"), PLACE_FIELDS, assign_places(rows, FAKE_COUNTRIES))
    (tmp_path / "rules.csv").write_text("match_sport,min_duration_min,new_sport,new_group,reason\n"
                                        "Gym Cardio,15,Indoor Ride,indoor_bike,test\n")
    (tmp_path / "ov.csv").write_text("date,sport,duration_s,new_sport,new_group,reason\n")
    _reading(tmp_path, [("A Book", "hardcover", "read", "2026/12/01-2026/12/04")])
    return build(str(tmp_path / "a.csv"), str(tmp_path / "p.csv"), str(tmp_path / "rules.csv"),
                 str(tmp_path / "ov.csv"), str(tmp_path / "reading.csv"), races_csv=races)


def test_phases_split_build_race_and_maintenance(tmp_path):
    # race on 2026-12-17 (the RUN day) with a 1-week build-up: 10 to 16 Dec holds RUN2 (0.5 h) and GYM (1.0 h)
    out = _build_races(tmp_path, "2026-12-17,Test Race,10k,1\n")
    ph = win(out, "last12")["training"]["phase"]
    assert ph["race"]["days"] == 1 and round(ph["race"]["hours"], 1) == 0.6      # RUN itself
    assert ph["build"]["days"] == 7 and round(ph["build"]["hours"], 1) == 1.5
    assert ph["build"]["days"] + ph["maintenance"]["days"] + ph["race"]["days"] == 365
    r = out["races"][0]
    assert r["start"] == "2026-12-10" and len(r["weekly"]) == 1 and r["weekly"][0]["k"] == 0
    assert r["hours"] == 1.5 and r["sessions"] == 2 and r["weeks_done"] == 1


def test_overlapping_buildups_go_to_the_nearest_following_race(tmp_path):
    out = _build_races(tmp_path, "2026-12-12,Early,,1\n2026-12-17,Late,,2\n")
    # Early (12 Dec) builds 5 to 11 Dec. Late (17 Dec) builds 3 to 16 Dec, but 5 to 11 Dec are nearer to Early
    # and 12 Dec is Early's race day, so Late keeps 3 to 4 Dec and 13 to 16 Dec (6 days).
    ph = win(out, "last12")["training"]["phase"]
    assert ph["race"]["days"] == 2
    assert ph["build"]["days"] == 7 + 6


def test_upcoming_race_only_counts_weeks_that_have_happened(tmp_path):
    out = _build_races(tmp_path, "2027-01-20,Future,,6\n")
    r = out["races"][0]
    assert r["upcoming"] is True
    assert [w["state"] for w in r["weekly"]][-1] == "future"
    assert r["weeks_done"] < r["weeks"] and all(w["hours"] is None for w in r["weekly"] if w["state"] == "future")


def test_no_races_file_means_everything_is_maintenance(tmp_path):
    out = _build(tmp_path, [RUN, RUN2])
    assert out["races"] == []
    ph = win(out, "last12")["training"]["phase"]
    assert ph["build"]["days"] == 0 and ph["race"]["days"] == 0
    assert ph["maintenance"]["days"] == 8          # from the first recorded session (10 Dec) to the last day (17 Dec)


def test_every_displayed_standout_has_an_explanation():
    """Regression: a score of 1.96 displays as 2.0, so the flag must use the rounded score the page shows."""
    from pathlib import Path
    root = Path(__file__).resolve().parent.parent / "data"
    out = build(str(root / "activities.csv"), str(root / "places.csv"), str(root / "cleansing_rules.csv"),
                str(root / "cleansing_overrides.csv"), str(root / "reading.csv"))
    si = out["sessions_columns"].index("score")
    shown = {i for i, r in enumerate(out["sessions"]) if r[si] is not None and r[si] >= out["standout_z"]}
    assert shown == {x["i"] for x in out["standouts"]}
