"""Session-level facts and "standout" scoring, computed in DuckDB over the cleansed activities.

A standout is a session that is unusually big or fast for its own discipline. Each metric is compared
with the discipline's typical value using a robust z-score (median and median absolute deviation, so
a few huge days do not distort the baseline). Duration, distance and calories are skewed, so they are
scored on a log scale; speed is scored against sessions of a similar distance, because a 5 km run is
always faster than a half marathon.
"""
from __future__ import annotations

import math

MIN_MINUTES = 10          # shorter sessions are warm-ups or recording glitches
MIN_KM = 0.5
MIN_BAND_N = 15           # fewer sessions than this in a distance band: use the whole discipline
STANDOUT_Z = 2.0          # roughly the top 5% of a sport's sessions
MIN_SPORT_N = 15          # sports with fewer sessions than this are not scored
SPEED_RANGE = {"run": (3, 22), "bike": (8, 55), "swim": (1, 4.0)}   # km/h; outside is treated as a bad record
NOUN = {"run": "run", "bike": "ride", "indoor_bike": "indoor ride", "swim": "swim",
        "strength": "strength session", "triathlon": "triathlon", "other": "session"}
BAND_LABEL = {
    ("run", "a"): "under 5 km", ("run", "b"): "5 to 10 km", ("run", "c"): "10 to 21 km", ("run", "d"): "21 km and over",
    ("bike", "a"): "under 30 km", ("bike", "b"): "30 to 60 km", ("bike", "c"): "60 to 100 km", ("bike", "d"): "100 km and over",
    ("swim", "a"): "under 1.5 km", ("swim", "b"): "1.5 to 3 km", ("swim", "c"): "3 km and over",
}

SESSIONS_SQL = f"""
CREATE OR REPLACE TABLE sess AS
WITH s AS (
    SELECT day, grp, sport, duration_s / 60.0 AS minutes,
           CASE WHEN distance_km >= {MIN_KM} THEN distance_km END AS km,
           avg_hr, calories AS kcal, start_hour AS hour
    FROM activities
), v AS (
    SELECT *, CASE WHEN km IS NOT NULL AND minutes >= {MIN_MINUTES} AND grp IN ('run', 'bike', 'swim')
                   THEN km / (minutes / 60.0) END AS spd
    FROM s
)
SELECT day, grp, sport, minutes, km, avg_hr, kcal, hour,
       CASE WHEN (grp = 'run'  AND spd BETWEEN {SPEED_RANGE['run'][0]}  AND {SPEED_RANGE['run'][1]})
              OR (grp = 'bike' AND spd BETWEEN {SPEED_RANGE['bike'][0]} AND {SPEED_RANGE['bike'][1]})
              OR (grp = 'swim' AND spd BETWEEN {SPEED_RANGE['swim'][0]} AND {SPEED_RANGE['swim'][1]})
            THEN spd END AS speed,
       CASE WHEN km IS NULL THEN NULL
            WHEN grp = 'run'  THEN CASE WHEN km < 5 THEN 'a' WHEN km < 10 THEN 'b' WHEN km < 21 THEN 'c' ELSE 'd' END
            WHEN grp = 'bike' THEN CASE WHEN km < 30 THEN 'a' WHEN km < 60 THEN 'b' WHEN km < 100 THEN 'c' ELSE 'd' END
            WHEN grp = 'swim' THEN CASE WHEN km < 1.5 THEN 'a' WHEN km < 3 THEN 'b' ELSE 'c' END END AS band
FROM v
"""

SCORE_SQL = f"""
CREATE OR REPLACE TABLE scored AS
WITH base AS (
    SELECT sport, count(*) FILTER (WHERE minutes >= {MIN_MINUTES}) AS n,
        median(ln(minutes)) FILTER (WHERE minutes >= {MIN_MINUTES})              AS m_dur,
        mad(ln(minutes))    FILTER (WHERE minutes >= {MIN_MINUTES}) * 1.4826     AS s_dur,
        median(ln(km))      FILTER (WHERE km IS NOT NULL AND minutes >= {MIN_MINUTES}) AS m_km,
        mad(ln(km))         FILTER (WHERE km IS NOT NULL AND minutes >= {MIN_MINUTES}) * 1.4826 AS s_km,
        median(ln(kcal))    FILTER (WHERE kcal > 0 AND minutes >= {MIN_MINUTES})  AS m_kcal,
        mad(ln(kcal))       FILTER (WHERE kcal > 0 AND minutes >= {MIN_MINUTES})  * 1.4826 AS s_kcal,
        median(speed) AS m_spd_g, mad(speed) * 1.4826 AS s_spd_g
    FROM sess GROUP BY sport
), band AS (
    SELECT sport, band, count(speed) AS n, median(speed) AS m_spd, mad(speed) * 1.4826 AS s_spd
    FROM sess WHERE speed IS NOT NULL GROUP BY sport, band
), z AS (
    SELECT s.*, b.m_dur, b.m_km, b.m_kcal,
        CASE WHEN bd.n >= {MIN_BAND_N} THEN bd.m_spd ELSE b.m_spd_g END AS m_spd,
        CASE WHEN s.minutes >= {MIN_MINUTES} THEN (ln(s.minutes) - b.m_dur) / nullif(b.s_dur, 0) END AS z_dur,
        CASE WHEN s.km IS NOT NULL AND s.minutes >= {MIN_MINUTES} THEN (ln(s.km) - b.m_km) / nullif(b.s_km, 0) END AS z_km,
        CASE WHEN s.speed IS NOT NULL THEN
            (s.speed - CASE WHEN bd.n >= {MIN_BAND_N} THEN bd.m_spd ELSE b.m_spd_g END)
            / nullif(CASE WHEN bd.n >= {MIN_BAND_N} THEN bd.s_spd ELSE b.s_spd_g END, 0) END AS z_spd,
        CASE WHEN s.kcal > 0 AND s.minutes >= {MIN_MINUTES} THEN (ln(s.kcal) - b.m_kcal) / nullif(b.s_kcal, 0) END AS z_kcal,
        rank() OVER (PARTITION BY s.sport ORDER BY s.minutes DESC) AS rank_dur,
        rank() OVER (PARTITION BY s.sport ORDER BY s.km DESC NULLS LAST) AS rank_km,
        rank() OVER (PARTITION BY s.sport, s.band ORDER BY s.speed DESC NULLS LAST) AS rank_spd
    FROM sess s LEFT JOIN base b ON s.sport = b.sport AND b.n >= {MIN_SPORT_N} AND s.sport NOT LIKE 'Sport(%'
         LEFT JOIN band bd ON s.sport = bd.sport AND s.band IS NOT DISTINCT FROM bd.band
)
SELECT *, greatest(z_dur, z_km, z_spd, z_kcal) AS score FROM z
"""


def fmt_min(m: float) -> str:
    m = round(m)
    return f"{m // 60}h {m % 60:02d}m" if m >= 60 else f"{m} min"


def ordinal(n: int) -> str:
    return {1: "", 2: "2nd ", 3: "3rd "}.get(n, f"{n}th ")


def fmt_speed(grp: str, kmh: float) -> str:
    if grp == "run":
        s = round(3600 / kmh)
        return f"{s // 60}:{s % 60:02d} /km"
    if grp == "swim":
        s = round(360 / kmh)
        return f"{s // 60}:{s % 60:02d} /100m"
    return f"{kmh:.1f} km/h"


def _why(r: dict, first_year: int) -> list[dict]:
    noun, out = (r["sport"].lower() if r["grp"] == "other" else NOUN[r["grp"]]), []
    if (r["z_dur"] or 0) >= 2:
        head = f"{ordinal(r['rank_dur'])}longest {noun} since {first_year}" if r["rank_dur"] <= 3 else f"Long {noun}"
        out.append({"m": "dur", "z": r["z_dur"], "text": f"{head}: {fmt_min(r['minutes'])} vs typical {fmt_min(math.exp(r['m_dur']))}"})
    if (r["z_km"] or 0) >= 2:
        head = f"{ordinal(r['rank_km'])}longest {noun} by distance" if r["rank_km"] <= 3 else f"Big distance"
        out.append({"m": "km", "z": r["z_km"], "text": f"{head}: {r['km']:.1f} km vs typical {math.exp(r['m_km']):.1f} km"})
    if (r["z_spd"] or 0) >= 2 and r["m_spd"]:
        head = f"{ordinal(r['rank_spd'])}fastest {noun}" if r["rank_spd"] <= 3 else "Fast"
        out.append({"m": "spd", "z": r["z_spd"], "text": f"{head} for {BAND_LABEL.get((r['grp'], r['band']), 'its length')}: "
                    f"{fmt_speed(r['grp'], r['speed'])} vs typical {fmt_speed(r['grp'], r['m_spd'])}"})
    if (r["z_kcal"] or 0) >= 2:
        out.append({"m": "kcal", "z": r["z_kcal"], "text": f"Big burn: {r['kcal']:,.0f} kcal vs typical {math.exp(r['m_kcal']):,.0f}"})
    out.sort(key=lambda w: -w["z"])
    return [{"m": w["m"], "text": w["text"]} for w in out[:3]]


def build_sessions(con) -> dict:
    """Returns the session fact table (compact rows) plus the standouts that point into it."""
    con.execute(SESSIONS_SQL)
    con.execute(SCORE_SQL)
    cur = con.execute("SELECT * FROM scored ORDER BY day, hour NULLS LAST, minutes, grp")
    names = [d[0] for d in cur.description]
    rows = [dict(zip(names, r)) for r in cur.fetchall()]
    first_year = min((r["day"].year for r in rows), default=0)
    top = lambda r: max((k for k in ("dur", "km", "spd", "kcal") if r[f"z_{k}"] is not None),
                        key=lambda k: r[f"z_{k}"], default=None)
    r1 = lambda v: None if v is None else round(v, 1)
    sessions, standouts = [], []
    for i, r in enumerate(rows):
        sessions.append([str(r["day"]), r["grp"], r["sport"], round(r["minutes"], 1), r1(r["km"]), r["avg_hr"], r["kcal"],
                         r["hour"], r1(r["score"]), top(r) if r["score"] is not None else None])
        if r["score"] is not None and r1(r["score"]) >= STANDOUT_Z:   # compare what the page displays
            standouts.append({"i": i, "score": r1(r["score"]), "why": _why(r, first_year)})
    return {
        "sessions_columns": ["date", "grp", "sport", "min", "km", "hr", "kcal", "hour", "score", "top"],
        "sessions": sessions,
        "standout_z": STANDOUT_Z,
        "standouts": standouts,
    }
