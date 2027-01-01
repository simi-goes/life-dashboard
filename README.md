# Life dashboard

A personal data platform, presented as a portfolio. Training data from a COROS watch and reading data from StoryGraph flow through a small, tested pipeline into DuckDB and out to an interactive static page (GitHub Pages, or published as a Claude artifact).

```
COROS export ─► pipeline.ingest ─► data/activities.csv + places.csv ─┐
 (local only)   parse, cluster,      committed, no GPS               ├─► pipeline.build (DuckDB SQL) ─► site/data.json ─► site/*.html/js
StoryGraph CSV ─────────────────────► data/reading.csv ──────────────┘   cleanse, window, model          static, no backend
```

## What it shows

An overview with four sections. Each opens a focused page, and a year selector (last 12 months, or any calendar year with data) changes the window everywhere.

- **Time:** training and reading overlaid on one calendar (hours trained as the fill, a ring for a book on the go, a dot for a book finished, a diamond for a race day and a strip above the weeks of a build-up; the same calendar is the Overview tile). Below it an explorer: pick any two measures (hours, run/bike/swim/strength hours, sessions, distance, training days, reading days, books finished, pages), bucket by week or month, optionally pair each period with the *next* one, and see a scatter with a fitted line and 95% band, Pearson and Spearman correlation with a confidence interval, a permutation p-value, and a plain-English verdict. A lowest/middle/highest-third comparison and a split of my days sit underneath.
- **Training:** weekly hours by discipline (build-up weeks shaded, race weeks marked), a races card that separates build-up from maintenance and compares each build-up week by week, discipline mix, weekday pattern, time of day (when sessions start, stacked by discipline), standout sessions, and a year-on-year cumulative comparison.
- **Reading:** a bookshelf of every book finished in the window as outline spines in chronological order (width follows page count once `data/book_pages.csv` is filled; border style shows format) and the days-to-finish distribution.
- **Places:** a map of where I have trained, with places first visited in the window ringed, plus rankings by place and country.

## Design decisions

- **One visual language.** Neutral ink and paper, one hue per subject (teal for training, plum for reading) and a single contrast colour reserved for selection. Clicking a bar, day, book, dot or row fills it in the contrast colour and dims the rest of that chart; selections that share a key (a week in the weekly chart and the scatter, a place on the map and in the list) light up together.

- **Privacy by construction.** The raw export contains GPS start coordinates, which point at my home. `ingest` groups activities into ~30 km places, labels them with city names, snaps the published coordinates to a 0.5° grid and drops everything else. Only cleaned CSVs are committed, `data/raw/` is gitignored, and a test asserts that raw coordinates never reach the output.
- **Cleansing is data, not code.** My watch has no indoor-bike profile, so indoor rides are logged as Gym Cardio. `data/cleansing_rules.csv` reclassifies Gym Cardio sessions of 15+ minutes as Indoor Ride, and `data/cleansing_overrides.csv` fixes individual sessions. The recorded data is never edited.
- **Standout sessions are scored against my own history.** `pipeline/sessions.py` builds one row per session and scores it per sport with robust z-scores (median and MAD) on log duration, log distance and log calories. Speed is scored against sessions of a similar distance, so a fast 5 km is compared with other 5 to 10 km runs rather than with long easy ones. A session's score is its largest z; 2.0 or more is flagged (roughly the top 5% for a sport). Implausible speeds (GPS glitches, mislabelled sports) are excluded, and sports with fewer than 15 sessions are not scored.
- **The explorer does honest statistics in the browser.** `site/stats.js` has no dependencies. The p-value is a seeded permutation test (2,000 shuffles), so it is reproducible. Neighbouring weeks are not independent, so the p-value is optimistic, and the page says so. It describes patterns in my data, not causes.
- **Races are entered by hand in one small file.** `data/races.csv` has `date,name,type,buildup_weeks` (weeks is optional and defaults to 12; 0 means no build-up). `pipeline/races.py` gives every day one phase: the race day, build-up (the `buildup_weeks * 7` days before it) or maintenance (everything else). Overlapping build-ups go to the nearest race that follows. The race day is left out of both averages, because a 7 hour race would distort "race week". Edit the file on GitHub and the site rebuilds.
- **SQL does the modelling.** Per-window KPIs (hours, sessions per week, streaks, books, formats, places) are DuckDB queries in `pipeline/build.py`. The page slices two fact tables (daily hours, list of books) for charts and does no business logic.
- **Same window everywhere.** "Last 12 months" is a rolling 365 days; each year is a calendar year (the current one is year to date).
- **No backend, no framework.** Plain HTML, CSS and JS with hand-written SVG charts. The map uses a Natural Earth projection implemented in a few lines and a 1:50m basemap generated once by `tools/make_basemap.mjs`.
- **CI gates deploys.** Every push runs the tests, rebuilds the JSON and deploys to Pages.

## Known limitations

- Reading: 17 books marked read have no dates in the StoryGraph export and are excluded. The export has no ratings, moods or page counts, so spines share one width until `data/book_pages.csv` (columns `isbn,title,pages`) is filled in; books missing from it use the median. Fill it with `python -m pipeline.fetch_pages data/reading.csv data/book_pages.csv` (run locally; it looks pages up by ISBN on Open Library, then Google Books, and never overwrites rows already in the file).
- Time of day: only the local start *hour* (0 to 23) is published, never a timestamp. Sessions with a GPS fix use the time zone of the country they happened in; gym and pool sessions have no location and are assumed to be on UK time. Fill in the `COUNTRY_TZ` / `HOME_TZ` settings in `pipeline/ingest.py` if that is wrong for some period.
- Races: the week or two of recovery after a race counts as maintenance, and "my maintenance average" on the races card is over all recorded history, not just the selected window. Race names, dates and types in `data/races.csv` are public.
- All Gym Cardio sessions of 15+ minutes are treated as indoor rides across all years. Use the overrides file for exceptions.
- Only outdoor activities with a GPS fix appear on the map. Pool and gym sessions have no location.
- Refreshing data is manual for now. The COROS API is not reachable from CI.

## Run it

```bash
pip install -r requirements.txt
python -m pytest

# local only: needs the raw export and the geocoder
pip install -r requirements-ingest.txt
python -m pipeline.ingest data/raw/all_records.txt data    # re-run after a fresh export; it adds start_hour

python -m pipeline.build data/activities.csv data/places.csv \
  data/cleansing_rules.csv data/cleansing_overrides.csv data/reading.csv site/data.json
python -m http.server -d site 8000
```

## Versions

- `v1` (tag): single static page with training, map and reading sections.
- `v2`: interactive overview with drill-down pages, a bookshelf and year selector.
- `v2.1`: Time page overlaying training and reading, outline spines, harmonised design and selection highlighting.
- `v3`: relationship explorer on the Time page, time-of-day and standout sessions on the Training page, page-count-sized spines, and a leaner Training, Reading and Overview.
- `v3.1`: races, build-up versus maintenance, and a fix for a Training-page crash in some years.

## Roadmap

1. Reading: genre and pace models and a recommender (the export has no ratings or moods yet)
2. Music: Last.fm listening history
3. Photography: EXIF-driven gallery and location map
4. Data science: does training load predict next-week pace? Regression with controls and uncertainty bands
5. AI: natural-language questions over the warehouse (text-to-SQL) with an evaluation set
6. Scheduled refresh
