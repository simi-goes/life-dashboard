"""Model activities in DuckDB and emit the JSON the static site renders."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import duckdb

GROUPS = ["swim", "bike", "indoor_bike", "run", "strength", "other"]
WINDOW_DAYS = 365  # rolling window ending on the latest activity

SETUP_PLACES = """
CREATE OR REPLACE TABLE places AS
SELECT place, country_code, country, lpad(CAST(country_id AS VARCHAR), 3, '0') AS country_id,
       lat, lon
FROM read_csv(?, header = true, types = {'country_id': 'VARCHAR'})
"""

SETUP_RULES = """
CREATE OR REPLACE TABLE rules AS
SELECT * FROM read_csv(?, header = true, types = {
    'match_sport': 'VARCHAR', 'min_duration_min': 'INTEGER', 'new_sport': 'VARCHAR',
    'new_group': 'VARCHAR', 'reason': 'VARCHAR'})
"""

SETUP_OVERRIDES = """
CREATE OR REPLACE TABLE overrides AS
SELECT * FROM read_csv(?, header = true, types = {
    'date': 'DATE', 'sport': 'VARCHAR', 'duration_s': 'INTEGER', 'new_sport': 'VARCHAR',
    'new_group': 'VARCHAR', 'reason': 'VARCHAR'})
"""

# Staging: activities exactly as recorded, with a coarse discipline group.
SETUP_ACTIVITIES = """
CREATE OR REPLACE TABLE recorded AS
SELECT
    CAST(date AS DATE) AS day,
    sport,
    CASE WHEN sport_group IN ('swim','bike','run','triathlon') THEN sport_group
         WHEN sport_group = 'strength' THEN 'strength'
         ELSE 'other' END AS grp,
    coalesce(place, '') AS place,
    duration_s,
    distance_km
FROM read_csv_auto(?, header = true, types = {'place': 'VARCHAR'})
"""

# Cleansing: a per-activity override wins over a rule; otherwise as recorded.
CLEANSE = """
CREATE OR REPLACE TABLE all_activities AS
SELECT a.day,
       coalesce(o.new_sport, r.new_sport, a.sport) AS sport,
       coalesce(o.new_group, r.new_group, a.grp)   AS grp,
       a.place, a.duration_s, a.distance_km,
       (o.new_group IS NOT NULL OR r.new_group IS NOT NULL) AS cleansed
FROM recorded a
LEFT JOIN overrides o ON a.day = o.date AND a.sport = o.sport AND a.duration_s = o.duration_s
LEFT JOIN rules r ON a.sport = r.match_sport AND a.duration_s >= r.min_duration_min * 60
"""

WINDOW = """
CREATE OR REPLACE TABLE activities AS
SELECT * FROM all_activities
WHERE day > (SELECT max(day) FROM all_activities) - INTERVAL (%d) DAY
""" % WINDOW_DAYS


def build(activities_csv: str, places_csv: str, rules_csv: str, overrides_csv: str) -> dict:
    con = duckdb.connect()
    con.execute(SETUP_PLACES, [places_csv])
    con.execute(SETUP_RULES, [rules_csv])
    con.execute(SETUP_OVERRIDES, [overrides_csv])
    con.execute(SETUP_ACTIVITIES, [activities_csv])
    con.execute(CLEANSE)
    con.execute(WINDOW)

    as_of = con.execute("SELECT max(day) FROM activities").fetchone()[0]
    weeks_in_window = WINDOW_DAYS / 7

    total_hours = con.execute(
        "SELECT round(sum(duration_s) / 3600.0, 0) FROM activities").fetchone()[0]

    # Average sessions per week. Indoor rides count as rides.
    counts = dict(con.execute("""
        SELECT CASE WHEN grp = 'indoor_bike' THEN 'bike' ELSE grp END AS g, count(*)
        FROM activities WHERE grp IN ('swim','bike','indoor_bike','run') GROUP BY 1
    """).fetchall())
    per_week = {g: round(n / weeks_in_window, 1) for g, n in counts.items()}
    cleansed = con.execute(
        "SELECT count(*) FROM activities WHERE cleansed").fetchone()[0]

    weekly_rows = con.execute("""
        SELECT CAST(date_trunc('week', day) AS DATE) AS wk, grp,
               sum(duration_s) / 3600.0 AS hours
        FROM activities WHERE grp <> 'triathlon'
        GROUP BY 1, 2 ORDER BY 1
    """).fetchall()
    weeks: dict[str, dict] = {}
    for wk, grp, hours in weekly_rows:
        w = weeks.setdefault(str(wk), {"week": str(wk), **{g: 0.0 for g in GROUPS}})
        w[grp] = round(w[grp] + hours, 2)

    places = [
        dict(zip(["place", "country", "country_id", "lat", "lon", "sessions", "hours"], r))
        for r in con.execute("""
            SELECT p.place, p.country, p.country_id, p.lat, p.lon,
                   count(*) AS sessions, round(sum(a.duration_s) / 3600.0, 1) AS hours
            FROM activities a JOIN places p ON a.place = p.place
            GROUP BY ALL ORDER BY sessions DESC
        """).fetchall()
    ]
    countries = sorted({p["country"] for p in places})

    return {
        "as_of": str(as_of),
        "window_days": WINDOW_DAYS,
        "hours_trained": int(total_hours),
        "cleansed_sessions": cleansed,
        "sessions_per_week": {g: per_week.get(g, 0.0) for g in ("run", "bike", "swim")},
        "weekly": list(weeks.values()),
        "places": places,
        "countries": countries,
        "country_ids": sorted({p["country_id"] for p in places}),
    }


def main(activities_csv: str, places_csv: str, rules_csv: str, overrides_csv: str,
         out_path: str) -> None:
    data = build(activities_csv, places_csv, rules_csv, overrides_csv)
    Path(out_path).write_text(json.dumps(data, indent=1))
    print(f"wrote {out_path}: {len(data['weekly'])} weeks, {len(data['places'])} places "
          f"in {len(data['countries'])} countries, {data['cleansed_sessions']} sessions reclassified")


if __name__ == "__main__":
    main(*sys.argv[1:6])
