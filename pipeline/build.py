"""Model activities in DuckDB and emit the JSON the static site renders."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import duckdb

GROUPS = ["swim", "bike", "run", "strength", "other"]

SETUP = """
CREATE OR REPLACE TABLE activities AS
SELECT
    CAST(date AS DATE)                                  AS day,
    sport,
    CASE WHEN sport_group IN ('swim','bike','run','triathlon') THEN sport_group
         WHEN sport_group IN ('strength','gym') THEN 'strength'
         ELSE 'other' END                                 AS grp,
    name,
    duration_s,
    distance_km,
    avg_hr
FROM read_csv_auto(?, header = true)
"""


def build(csv_path: str, records_path: str) -> dict:
    con = duckdb.connect()
    con.execute(SETUP, [csv_path])

    last_day = con.execute("SELECT max(day) FROM activities").fetchone()[0]

    totals = con.execute("""
        SELECT grp, count(*) AS sessions,
               round(sum(duration_s) / 3600.0, 1) AS hours,
               round(coalesce(sum(distance_km), 0), 0) AS km
        FROM activities GROUP BY grp ORDER BY hours DESC
    """).fetchall()

    weekly_rows = con.execute("""
        SELECT CAST(date_trunc('week', day) AS DATE) AS wk, grp,
               sum(duration_s) / 3600.0 AS hours,
               coalesce(sum(distance_km), 0) AS km
        FROM activities WHERE grp <> 'triathlon'
        GROUP BY 1, 2 ORDER BY 1
    """).fetchall()
    weeks: dict[str, dict] = {}
    for wk, grp, hours, km in weekly_rows:
        w = weeks.setdefault(str(wk), {"week": str(wk), **{g: 0.0 for g in GROUPS},
                                       "run_km": 0.0, "bike_km": 0.0, "swim_km": 0.0})
        w[grp] = round(w[grp] + hours, 2)
        if grp in ("run", "bike", "swim"):
            w[f"{grp}_km"] = round(km, 1)
    weekly = list(weeks.values())
    # 4-week rolling mean of run volume (min_periods = 1)
    for i, w in enumerate(weekly):
        window = [x["run_km"] for x in weekly[max(0, i - 3): i + 1]]
        w["run_km_4wk"] = round(sum(window) / len(window), 1)

    run_monthly = con.execute("""
        SELECT strftime(day, '%Y-%m') AS month, count(*) AS runs,
               round(sum(duration_s) / 60.0 / sum(distance_km), 2) AS pace_min_km,
               round(avg(avg_hr), 0) AS avg_hr,
               round(sum(distance_km), 1) AS km
        FROM activities
        WHERE sport = 'Outdoor Run' AND distance_km >= 3 AND avg_hr IS NOT NULL
        GROUP BY 1 ORDER BY 1
    """).fetchall()
    run_monthly = [
        {"month": m, "runs": n, "pace_min_km": p, "avg_hr": hr, "km": km,
         # metres per minute per heartbeat: higher = more aerobically efficient
         "efficiency": round(1000 / p / hr, 3)}
        for m, n, p, hr, km in run_monthly
    ]

    races = [dict(zip(["date", "name", "duration_s", "distance_km", "avg_hr"], r))
             for r in con.execute("""
        SELECT CAST(day AS VARCHAR), name, duration_s, distance_km, avg_hr
        FROM activities WHERE grp = 'triathlon' ORDER BY day
    """).fetchall()]

    return {
        "as_of": str(last_day),
        "totals": [dict(zip(["group", "sessions", "hours", "km"], t)) for t in totals],
        "weekly": weekly,
        "run_monthly": run_monthly,
        "races": races,
        "personal_records": json.loads(Path(records_path).read_text()),
    }


def main(csv_path: str, records_path: str, out_path: str) -> None:
    data = build(csv_path, records_path)
    Path(out_path).write_text(json.dumps(data, indent=1))
    print(f"wrote {out_path}: {len(data['weekly'])} weeks, {len(data['races'])} races")


if __name__ == "__main__":
    main(*sys.argv[1:4])
