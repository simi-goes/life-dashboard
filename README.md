# Life dashboard

A personal data platform, presented as a portfolio. Training data from a COROS watch flows through a small, tested pipeline into DuckDB and out to a static dashboard on GitHub Pages. Books, music and photography are next.

```
COROS export ──► pipeline.ingest ──► data/activities.csv ──► pipeline.build (DuckDB SQL) ──► site/data.json ──► site/index.html
 (local only)     parse + anonymise      committed, no GPS        weekly / monthly models         static, no backend       GitHub Pages
```

## What it shows

- Weekly training hours by discipline (swim, bike, run, strength, other)
- Running volume with a 4-week rolling average
- Monthly aerobic efficiency of outdoor runs (speed per heartbeat)
- Race results and running personal bests

## Design decisions

- **Privacy by construction.** The raw export contains GPS start coordinates, which point at my home. `ingest` drops them and only the cleaned CSV is committed; `data/raw/` is gitignored and a test asserts coordinates never leak.
- **SQL does the modelling.** Aggregations live in DuckDB SQL (`pipeline/build.py`), not in the front end, so the page only renders.
- **No backend, no framework.** The site is one HTML file with hand-written SVG charts and works offline once loaded.
- **CI gates deploys.** Every push runs the tests, rebuilds the JSON and deploys to Pages.

## Known limitations

- The first and last weeks of the window are partial, so they look lighter than they were.
- "Aerobic efficiency" is descriptive. It ignores weather, terrain and fatigue, so it is not a fitness estimate.
- Refreshing data is a manual step for now (see below). The COROS API is not reachable from CI.

## Run it

```bash
pip install -r requirements.txt
python -m pytest
python -m pipeline.ingest data/raw/sport_records.txt data/activities.csv   # local export only
python -m pipeline.build data/activities.csv data/personal_records.json site/data.json
python -m http.server -d site 8000
```

## Roadmap

1. Reading: StoryGraph export, genre and pace models, recommender
2. Music: Last.fm listening history
3. Photography: EXIF-driven gallery and location map
4. Data science: does training load predict next-week pace? Regression with controls and uncertainty bands
5. AI: natural-language questions over the warehouse (text-to-SQL) with an evaluation set
6. Scheduled refresh
