"""Races, build-up and maintenance.

`data/races.csv` is the one place races are entered by hand:

    date,name,type,buildup_weeks
    2026-08-30,Zell am See Triathlon,70.3,12

`buildup_weeks` is optional (default 12). 0 means "no build-up", for a race I only trained through.
Every day then belongs to one phase:

    race         the race day itself
    build        the buildup_weeks * 7 days before a race (up to the day before it)
    maintenance  everything else

If build-up windows overlap, a day belongs to the nearest race that follows it. The race session is
left out of build and maintenance averages because a 7 hour race would distort "race week".
"""
from __future__ import annotations

import csv
from datetime import date, timedelta
from pathlib import Path

DEFAULT_BUILDUP_WEEKS = 12
MAX_BUILDUP_WEEKS = 52


def load_races(path: str | Path | None) -> list[dict]:
    """Read the optional races file. Raises ValueError with the line number on a bad row."""
    if not path or not Path(path).exists():
        return []
    out = []
    with Path(path).open(newline="", encoding="utf-8") as f:
        for n, row in enumerate(csv.DictReader(f), start=2):
            row = {(k or "").strip().lower(): (v or "").strip() for k, v in row.items()}
            if not any(row.values()):
                continue
            try:
                day = date.fromisoformat(row.get("date", ""))
            except ValueError:
                raise ValueError(f"races.csv line {n}: date must look like 2026-08-30, got {row.get('date')!r}")
            if not row.get("name"):
                raise ValueError(f"races.csv line {n}: name is empty")
            raw = row.get("buildup_weeks", "")
            if raw == "":
                weeks = DEFAULT_BUILDUP_WEEKS
            elif raw.isdigit() and int(raw) <= MAX_BUILDUP_WEEKS:
                weeks = int(raw)
            else:
                raise ValueError(f"races.csv line {n}: buildup_weeks must be a whole number from 0 to "
                                 f"{MAX_BUILDUP_WEEKS}, got {raw!r}")
            out.append({"date": day, "name": row["name"], "type": row.get("type", ""), "weeks": weeks})
    out.sort(key=lambda r: (r["date"], r["name"]))
    for i, r in enumerate(out):
        r["id"] = i
    return out


PHASE_SQL = """
CREATE OR REPLACE TABLE phase AS
WITH cal AS (
    SELECT CAST(d AS DATE) AS day FROM generate_series(CAST(? AS DATE), CAST(? AS DATE), INTERVAL 1 DAY) t(d)
), win AS (
    SELECT c.day, r.id, r.day AS race_day
    FROM cal c JOIN races r ON r.weeks > 0 AND c.day BETWEEN r.day - 7 * r.weeks AND r.day - 1
), nearest AS (
    SELECT day, arg_min(id, race_day) AS id FROM win GROUP BY day
)
SELECT c.day,
       CASE WHEN r.id IS NOT NULL THEN 'race' WHEN n.id IS NOT NULL THEN 'build' ELSE 'maintenance' END AS phase,
       coalesce(r.id, n.id) AS race_id
FROM cal c
LEFT JOIN races r ON r.day = c.day
LEFT JOIN nearest n ON n.day = c.day
"""


def build_races(con, races: list[dict], as_of: date, first_day: date) -> dict:
    """Create the `races` and `phase` tables and return the race facts the site draws."""
    con.execute("CREATE OR REPLACE TABLE races(id INTEGER, day DATE, name VARCHAR, type VARCHAR, weeks INTEGER)")
    for r in races:
        con.execute("INSERT INTO races VALUES (?, ?, ?, ?, ?)", [r["id"], r["date"], r["name"], r["type"], r["weeks"]])
    start = min([first_day] + [r["date"] - timedelta(days=7 * r["weeks"]) for r in races])
    con.execute(PHASE_SQL, [start, max(as_of, *(r["date"] for r in races)) if races else as_of])

    out = []
    for r in races:
        item = {"id": r["id"], "date": str(r["date"]), "name": r["name"], "type": r["type"],
                "weeks": r["weeks"], "upcoming": r["date"] > as_of}
        if r["weeks"] == 0:
            item.update(start=None, weekly=[])
            out.append(item)
            continue
        first = r["date"] - timedelta(days=7 * r["weeks"])
        last = r["date"] - timedelta(days=1)
        item["start"] = str(first)
        # k = 0 is the final week before the race, k = weeks - 1 the first week of the build-up
        blocks = {(k, g): (h, n, m) for k, g, h, n, m in con.execute("""
            SELECT (date_diff('day', day, ?) - 1) // 7 AS k, grp, sum(duration_s) / 3600.0,
                   count(*), max(duration_s) / 60.0
            FROM activities WHERE day BETWEEN ? AND ? GROUP BY 1, 2""", [r["date"], first, last]).fetchall()}
        weekly, sessions, longest = [], 0, 0.0
        for k in range(r["weeks"] - 1, -1, -1):
            block_end = r["date"] - timedelta(days=7 * k + 1)
            state = "done" if block_end <= as_of else ("partial" if block_end - timedelta(days=6) <= as_of else "future")
            by = {g: round(h, 2) for (kk, g), (h, _, _) in blocks.items() if kk == k and h}
            weekly.append({"k": k, "state": state, "hours": round(sum(by.values()), 2) if state != "future" else None,
                           "by": by if state != "future" else {}})
            sessions += sum(n for (kk, _), (_, n, _) in blocks.items() if kk == k)
            longest = max([longest] + [m for (kk, _), (_, _, m) in blocks.items() if kk == k])
        done = [w["hours"] for w in weekly if w["state"] == "done"]
        item.update(weekly=weekly, weeks_done=len(done), sessions=sessions, longest_min=round(longest),
                    hours=round(sum(w["hours"] or 0 for w in weekly), 1),
                    avg=round(sum(done) / len(done), 1) if done else None,
                    peak=round(max(done), 1) if done else None)
        out.append(item)
    return {"races": out}


def phase_window(con, start: date, end: date) -> dict:
    """Days and hours in each phase over a window, race days excluded from the averages."""
    rows = con.execute("""
        SELECT p.phase, count(DISTINCT p.day), coalesce(sum(a.duration_s) / 3600.0, 0)
        FROM phase p LEFT JOIN activities a ON a.day = p.day
        WHERE p.day BETWEEN ? AND ? GROUP BY p.phase""", [start, end]).fetchall()
    got = {ph: (d, h) for ph, d, h in rows}
    return {ph: {"days": got.get(ph, (0, 0))[0], "hours": round(got.get(ph, (0, 0))[1], 1)}
            for ph in ("build", "maintenance", "race")}
