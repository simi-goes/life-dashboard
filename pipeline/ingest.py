"""Parse a COROS activity export (text) into a clean, privacy-safe CSV.

GPS start coordinates and internal IDs are deliberately dropped: the output of
this step is committed to a public repo.
"""
from __future__ import annotations

import csv
import math
import re
import sys
from collections import Counter
from datetime import date, datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

SPORT_GROUPS = {
    100: "run", 101: "run", 102: "run", 103: "run", 104: "hike",
    200: "bike", 201: "bike", 202: "bike", 203: "bike", 204: "bike",
    300: "swim", 301: "swim",
    400: "gym", 401: "gym", 402: "strength",
    904: "mobility", 905: "mobility",
    900: "walk", 10000: "triathlon",
}
FIELDS = ["date", "sport", "sport_group", "name", "place", "duration_s",
          "distance_km", "avg_hr", "calories", "sets", "start_hour"]
PLACE_FIELDS = ["place", "country_code", "country", "country_id", "lat", "lon"]

CLUSTER_KM = 30          # activities within this radius share one "place"
PUBLIC_GRID_DEG = 0.5    # published coordinates are snapped to this grid (~35 km)
SPORT_SUFFIX = re.compile(
    r"\s+(Trail Run|Run|Road Bike|Gravel Bike|Mountain Bike|Open Water|Pool Swim|"
    r"Hike|Triathlon|Ski|Walk)$")
GENERIC_NAMES = {"England", "Scotland", "Wales", "Cornwall"}
LABEL_OVERRIDES = {"Ghajnsielem": "Gozo"}

# Local time of day is published as a whole hour only. Sessions with a GPS fix use the time zone of the
# country they happened in; everything else (gym, pool) is assumed to be at home.
HOME_TZ = "Europe/London"
COUNTRY_TZ = {"GB": "Europe/London", "AT": "Europe/Vienna", "FR": "Europe/Paris", "IT": "Europe/Rome",
              "ES": "Europe/Madrid", "MT": "Europe/Malta", "DK": "Europe/Copenhagen",
              "ZA": "Africa/Johannesburg"}


def local_hour(ts: int | None, country_code: str | None, lon: float | None) -> int | None:
    if ts is None:
        return None
    if country_code == "CA":
        tz = "America/Vancouver" if (lon is not None and lon < -100) else "America/Toronto"
    else:
        tz = COUNTRY_TZ.get(country_code or "", HOME_TZ)
    return datetime.fromtimestamp(ts, timezone.utc).astimezone(ZoneInfo(tz)).hour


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
    xy = re.search(r"Start Coordinates: (-?[\d.]+), (-?[\d.]+)", block)
    ts = re.search(r"startTimestamp=(\d+)", block)
    return {
        "_ts": int(ts.group(1)) if ts else None,
        # Internal only: consumed by assign_places() and never written out.
        "_lat": float(xy.group(1)) if xy else None,
        "_lon": float(xy.group(2)) if xy else None,
        "_loc": SPORT_SUFFIX.sub("", loc.group(1).strip()) if loc and xy else None,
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
        "place": "",
    }


def parse_export(text: str) -> list[dict]:
    blocks = re.split(r"\n\s*\n(?=\d+\. )", text)
    rows = [r for r in (parse_block(b) for b in blocks) if r]
    return sorted(rows, key=lambda r: r["date"])


def haversine_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    la1, lo1, la2, lo2 = map(math.radians, (*a, *b))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


def cluster_places(rows: list[dict]) -> list[dict]:
    """Group geotagged activities into ~30 km places.

    Seeds are taken from the most frequent exact locations, so the busiest
    spot in an area defines the cluster. Returns one dict per place with a
    label (the watch's own city name, majority vote), a centroid and the row
    indices it contains.
    """
    geo = [i for i, r in enumerate(rows) if r["_lat"] is not None]
    freq = Counter((round(rows[i]["_lat"], 2), round(rows[i]["_lon"], 2)) for i in geo)
    seeds: list[tuple[float, float]] = []
    for pt, _ in freq.most_common():
        if not any(haversine_km(pt, s) <= CLUSTER_KM for s in seeds):
            seeds.append(pt)
    places = [{"seed": s, "members": []} for s in seeds]
    for i in geo:
        pt = (rows[i]["_lat"], rows[i]["_lon"])
        best = min(places, key=lambda p: haversine_km(pt, p["seed"]))
        best["members"].append(i)
    for p in places:
        m = p["members"]
        p["lat"] = sum(rows[i]["_lat"] for i in m) / len(m)
        p["lon"] = sum(rows[i]["_lon"] for i in m) / len(m)
        votes = Counter(rows[i]["_loc"] for i in m)
        named = [(n, c) for n, c in votes.most_common() if n not in GENERIC_NAMES
                 and "Province" not in n]
        label = (named or votes.most_common())[0][0]
        p["label"] = LABEL_OVERRIDES.get(label, label)
    return places


def snap(v: float) -> float:
    return round(round(v / PUBLIC_GRID_DEG) * PUBLIC_GRID_DEG, 2)


def assign_places(rows: list[dict], lookup_country) -> list[dict]:
    """Label rows with a place and return the (coarse) places table."""
    places = cluster_places(rows)
    countries = lookup_country([(p["lat"], p["lon"]) for p in places])
    table = []
    for p, (cc, country, cid) in zip(places, countries):
        for i in p["members"]:
            rows[i]["place"] = p["label"]
            rows[i]["_cc"] = cc
        table.append({"place": p["label"], "country_code": cc, "country": country,
                      "country_id": cid, "lat": snap(p["lat"]), "lon": snap(p["lon"])})
    return table


def lookup_country_offline(points):
    import pycountry
    import reverse_geocoder as rg

    out = []
    for hit in rg.search(points, mode=1):
        c = pycountry.countries.get(alpha_2=hit["cc"])
        out.append((hit["cc"], getattr(c, "common_name", c.name), c.numeric))
    return out


def write_csv(path: str, fields: list[str], rows: list[dict]) -> None:
    with open(path, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)


def main(src: str, out_dir: str) -> None:
    rows = parse_export(Path(src).read_text())
    places = assign_places(rows, lookup_country_offline)
    for r in rows:
        r["start_hour"] = local_hour(r["_ts"], r.get("_cc"), r["_lon"])
    write_csv(f"{out_dir}/activities.csv", FIELDS, rows)
    write_csv(f"{out_dir}/places.csv", PLACE_FIELDS, places)
    print(f"wrote {len(rows)} activities and {len(places)} places to {out_dir}")


if __name__ == "__main__":
    main(*sys.argv[1:3])
