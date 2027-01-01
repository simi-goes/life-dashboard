"""Model activities and reading in DuckDB and emit the JSON the site renders.

Per-window KPIs (last 12 months and each calendar year) are computed in SQL.
Fact tables the charts slice (daily training hours, the list of books) are
emitted once and filtered by window in the page.
"""
from __future__ import annotations

import csv
import json
import sys
from datetime import date, timedelta
from pathlib import Path

import duckdb

from pipeline.races import build_races, load_races, phase_window
from pipeline.sessions import build_sessions

GROUPS = ["swim", "bike", "indoor_bike", "run", "strength", "triathlon", "other"]
ROLLING_DAYS = 365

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

def setup_activities_sql(activities_csv: str) -> str:
    """Staging: activities exactly as recorded, with a coarse discipline group.

    avg_hr, calories and start_hour are optional columns (older exports lack start_hour).
    """
    with open(activities_csv, newline="", encoding="utf-8") as f:
        have = set(next(csv.reader(f)))
    opt = lambda col: f"try_cast({col} AS INTEGER) AS {col}" if col in have else f"CAST(NULL AS INTEGER) AS {col}"
    return f"""
CREATE OR REPLACE TABLE recorded AS
SELECT
    CAST(date AS DATE) AS day,
    sport,
    CASE WHEN sport_group IN ('swim','bike','run','triathlon','strength') THEN sport_group
         ELSE 'other' END AS grp,
    coalesce(place, '') AS place,
    duration_s,
    distance_km,
    {opt('avg_hr')}, {opt('calories')}, {opt('start_hour')}
FROM read_csv_auto(?, header = true, types = {{'place': 'VARCHAR'}})
"""


# Cleansing: a per-activity override wins over a rule; otherwise as recorded.
CLEANSE = """
CREATE OR REPLACE TABLE activities AS
SELECT a.day,
       coalesce(o.new_sport, r.new_sport, a.sport) AS sport,
       coalesce(o.new_group, r.new_group, a.grp)   AS grp,
       a.place, a.duration_s, a.distance_km, a.avg_hr, a.calories, a.start_hour,
       (o.new_group IS NOT NULL OR r.new_group IS NOT NULL) AS cleansed
FROM recorded a
LEFT JOIN overrides o ON a.day = o.date AND a.sport = o.sport AND a.duration_s = o.duration_s
LEFT JOIN rules r ON a.sport = r.match_sport AND a.duration_s >= r.min_duration_min * 60
"""

SETUP_READING = """
CREATE OR REPLACE TABLE reading AS
SELECT "Title" AS title,
       coalesce(nullif(trim("ISBN/UID"), ''), '') AS isbn,
       coalesce("Authors", '') AS authors,
       coalesce(nullif("Format", ''), 'unknown') AS format,
       "Read Status" AS status,
       coalesce("Dates Read", '') AS dates_read
FROM read_csv(?, header = true, all_varchar = true)
"""

# One row per finished read. "Dates Read" holds one or more "start-end" ranges.
READ_EVENTS = """
CREATE OR REPLACE TABLE read_events AS
SELECT title, isbn, authors, format,
       CAST(strptime(split_part(trim(r), '-', 1), '%Y/%m/%d') AS DATE) AS started,
       CAST(strptime(split_part(trim(r), '-', 2), '%Y/%m/%d') AS DATE) AS finished
FROM reading, unnest(string_split(dates_read, ',')) AS t(r)
WHERE status = 'read' AND dates_read <> ''
"""


def make_windows(as_of: date, years: list[int]) -> list[dict]:
    wins = [{"key": "last12", "label": "Last 12 months",
             "start": as_of - timedelta(days=ROLLING_DAYS - 1), "end": as_of, "partial": False}]
    for y in sorted(years, reverse=True):
        end = min(date(y, 12, 31), as_of)
        wins.append({"key": str(y), "label": str(y), "start": date(y, 1, 1), "end": end,
                     "partial": end < date(y, 12, 31)})
    return wins


def month_range(start: date, end: date) -> list[str]:
    out, (y, m) = [], (start.year, start.month)
    while (y, m) <= (end.year, end.month):
        out.append(f"{y:04d}-{m:02d}")
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return out


def training_window(con, w: dict) -> dict:
    s, e = w["start"], w["end"]
    weeks = ((e - s).days + 1) / 7
    by_grp = {g: (n, h) for g, n, h in con.execute("""
        SELECT grp, count(*), sum(duration_s) / 3600.0 FROM activities
        WHERE day BETWEEN ? AND ? GROUP BY grp""", [s, e]).fetchall()}
    sessions = {g: by_grp.get(g, (0, 0))[0] for g in GROUPS}
    exact = {g: by_grp.get(g, (0, 0))[1] or 0 for g in GROUPS}
    hours = {g: round(h, 1) for g, h in exact.items()}
    rides = sessions["bike"] + sessions["indoor_bike"]
    by_hour = {g: [0] * 24 for g in GROUPS}
    for g, h, n in con.execute("""
        SELECT grp, start_hour, count(*) FROM activities
        WHERE day BETWEEN ? AND ? AND start_hour BETWEEN 0 AND 23 GROUP BY 1, 2""", [s, e]).fetchall():
        by_hour[g][h] = n
    active_days, streak = con.execute("""
        WITH d AS (SELECT DISTINCT day FROM activities WHERE day BETWEEN ? AND ?),
             g AS (SELECT day, day - CAST(row_number() OVER (ORDER BY day) AS INTEGER) AS k FROM d)
        SELECT (SELECT count(*) FROM d), coalesce(max(c), 0)
        FROM (SELECT count(*) AS c FROM g GROUP BY k)""", [s, e]).fetchone()
    return {
        "hours_total": round(sum(exact.values())),
        "sessions_total": sum(sessions.values()),
        "sessions": sessions,
        "hours": hours,
        "per_week": {"run": round(sessions["run"] / weeks, 1),
                     "bike": round(rides / weeks, 1),
                     "swim": round(sessions["swim"] / weeks, 1)},
        "active_days": active_days,
        "longest_streak_days": streak,
        "by_hour": by_hour,
    }


def places_window(con, w: dict) -> list[dict]:
    rows = con.execute("""
        SELECT p.place, p.country, p.country_id, p.lat, p.lon,
               count(*) AS sessions, round(sum(a.duration_s) / 3600.0, 1) AS hours,
               CAST((SELECT min(day) FROM activities b WHERE b.place = p.place) AS VARCHAR) AS first_seen
        FROM activities a JOIN places p ON a.place = p.place
        WHERE a.day BETWEEN ? AND ?
        GROUP BY ALL ORDER BY sessions DESC""", [w["start"], w["end"]]).fetchall()
    keys = ["place", "country", "country_id", "lat", "lon", "sessions", "hours", "first_seen"]
    return [dict(zip(keys, r)) for r in rows]


def reading_window(con, w: dict) -> dict:
    s, e = w["start"], w["end"]
    total, median_days, fastest, slowest = con.execute("""
        SELECT count(*), median(finished - started + 1),
               min(finished - started + 1), max(finished - started + 1)
        FROM read_events WHERE finished BETWEEN ? AND ?""", [s, e]).fetchone()
    formats = dict(con.execute("""
        SELECT format, count(*) FROM read_events WHERE finished BETWEEN ? AND ?
        GROUP BY 1 ORDER BY 2 DESC""", [s, e]).fetchall())
    counts = dict(con.execute("""
        SELECT strftime(finished, '%Y-%m'), count(*) FROM read_events
        WHERE finished BETWEEN ? AND ? GROUP BY 1""", [s, e]).fetchall())
    return {
        "books_finished": total,
        "median_days_to_finish": median_days,
        "fastest_days": fastest,
        "slowest_days": slowest,
        "formats": formats,
        "monthly": [{"month": m, "books": counts.get(m, 0)} for m in month_range(s, e)],
    }


def load_pages(reading_csv: str, pages_csv: str | None) -> dict[str, int]:
    """Optional ISBN -> page count lookup. Defaults to book_pages.csv next to the reading export.

    The StoryGraph export has no page counts, so the file is filled by hand or from another source.
    Columns: isbn, pages (a title column is allowed for readability and ignored).
    """
    path = Path(pages_csv) if pages_csv else Path(reading_csv).with_name("book_pages.csv")
    if not path.exists():
        return {}
    out = {}
    with path.open(newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            isbn, pages = (row.get("isbn") or "").strip(), (row.get("pages") or "").strip()
            if isbn and pages.isdigit() and int(pages) > 0:
                out[isbn] = int(pages)
    return out


def build(activities_csv: str, places_csv: str, rules_csv: str, overrides_csv: str,
          reading_csv: str, pages_csv: str | None = None, races_csv: str | None = None) -> dict:
    page_lookup = load_pages(reading_csv, pages_csv)
    race_rows = load_races(races_csv or Path(reading_csv).with_name("races.csv"))
    con = duckdb.connect()
    con.execute(SETUP_PLACES, [places_csv])
    con.execute(SETUP_RULES, [rules_csv])
    con.execute(SETUP_OVERRIDES, [overrides_csv])
    con.execute(setup_activities_sql(activities_csv), [activities_csv])
    con.execute(CLEANSE)
    con.execute(SETUP_READING, [reading_csv])
    con.execute(READ_EVENTS)

    last_activity = con.execute("SELECT max(day) FROM activities").fetchone()[0]
    last_read = con.execute("SELECT max(finished) FROM read_events").fetchone()[0]
    as_of = max(d for d in (last_activity, last_read) if d)
    years = sorted({r[0] for r in con.execute(
        "SELECT DISTINCT year(day) FROM activities UNION SELECT DISTINCT year(finished) FROM read_events"
    ).fetchall()})

    first_day = con.execute("SELECT min(day) FROM activities").fetchone()[0] or as_of
    race_facts = build_races(con, race_rows, as_of, first_day)

    windows = []
    for w in make_windows(as_of, years):
        training = training_window(con, w)
        training["phase"] = phase_window(con, w["start"], w["end"])
        windows.append({
            "key": w["key"], "label": w["label"], "partial": w["partial"],
            "start": str(w["start"]), "end": str(w["end"]),
            "training": training,
            "places": places_window(con, w),
            "reading": reading_window(con, w),
        })

    cols = ", ".join(
        f"round(sum(CASE WHEN grp = '{g}' THEN duration_s END) / 3600.0, 2) AS {g}" for g in GROUPS)
    daily = [[str(r[0])] + [x or 0 for x in r[1:]] for r in con.execute(
        f"SELECT day, {cols} FROM activities GROUP BY day ORDER BY day").fetchall()]

    books = [
        {"title": t, "author": a, "format": f, "started": str(s), "finished": str(fin),
         "days": (fin - s).days + 1, "pages": page_lookup.get(isbn)}
        for t, isbn, a, f, s, fin in con.execute(
            "SELECT title, isbn, authors, format, started, finished FROM read_events "
            "ORDER BY finished, started, title").fetchall()
    ]

    return {
        **build_sessions(con),
        **race_facts,
        "phase_all": phase_window(con, first_day, as_of),
        "as_of": str(as_of),
        "years": years,
        "groups": GROUPS,
        "windows": windows,
        "daily_columns": ["date"] + GROUPS,
        "daily": daily,
        "books": books,
        "reading_extra": {
            "to_read": con.execute(
                "SELECT count(*) FROM reading WHERE status = 'to-read'").fetchone()[0],
            "undated_reads": con.execute(
                "SELECT count(*) FROM reading WHERE status = 'read' AND dates_read = ''").fetchone()[0],
        },
        "cleansed_sessions": con.execute(
            "SELECT count(*) FROM activities WHERE cleansed").fetchone()[0],
    }


def main(activities_csv: str, places_csv: str, rules_csv: str, overrides_csv: str,
         reading_csv: str, out_path: str) -> None:
    data = build(activities_csv, places_csv, rules_csv, overrides_csv, reading_csv)
    Path(out_path).write_text(json.dumps(data, separators=(",", ":")))
    print(f"wrote {out_path}: {len(data['windows'])} windows, {len(data['daily'])} active days, "
          f"{len(data['books'])} reads, {data['cleansed_sessions']} sessions reclassified")


if __name__ == "__main__":
    main(*sys.argv[1:7])
