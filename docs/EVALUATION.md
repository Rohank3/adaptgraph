# AdaptGraph evaluation

## Verified on integrated `main` (`a067b52`)

Checks ran locally on Windows 11 with Python 3.11 (`.venv`), Node 24, Playwright 1.66.1 (Chromium v1260), SQLite 3 (temp database migrated with `alembic -c alembic/alembic.ini upgrade head` and double-seeded with `python -m app.db.seed`), and `LLM_PROVIDER=none`.

| Check | Result |
| --- | --- |
| Complete DS validator (`--require-complete`) | Passed: 20 concepts, 34 edges, 120 `cpp17` questions (2 easy, 2 medium, 2 hard per concept). |
| C++17 trace verification (PR `#18`, `#20`) | All 32 snippets compiled with strict warnings and UB traps; outputs matched answer keys. |
| Fixture validation | 5 presets covering all 20 concepts; JSON and CSV pairs agree on 6 single-learner and 8 cohort events. |
| Backend checks (`ruff`, `mypy`, `pytest`) | Passed on `a067b52`: 84 passed, 1 warning (Alembic warnings cleared), 0 mypy errors in 42 files. |
| Guardrails | `check_engine_purity.py`, `check_secrets.py`, and `export_openapi.py --check` passed. |
| Frontend checks | Passed on `a067b52`: lint, typecheck, 50/50 tests (zero stderr warnings), code-split build (`index` chunk `332.65 kB`), 0 npm audit vulnerabilities. |
| `pytest` advisory (`PYSEC-2026-1845`) | Resolved in PR `#24` (`pytest>=9.0.3,<10.0`). |
| Live static benchmark (SQLite, seed `42`) | Passed (exit `0`): DAG validity `1.0`, weak F1 `0.712`, root-gap F1 `0.451`, all P95 `< 17 ms` (target `< 500 ms`). |
| Sandbox preset parity (`#36`) | Passed live: `GET /api/v1/sandbox/presets` matches `data/fixtures/presets.json` verbatim (5/5 presets). |
| Live Playwright E2E (`tests/e2e`) | Passed (`1 passed in 5.5s`): onboarding, 12-item Quick Diagnostic, React Flow node click and drawer, Practice grading (`bkt_after > bkt_before` + explanation), and Sandbox JSON replay. |
| Postgres 16 `docker-smoke` (CI) | Passed on PR `#46` (run `52125506795`). Local Postgres benchmark remains pending Docker Desktop startup. |

## Static mastery benchmark results

Command run against the seeded disposable SQLite API (`LLM_PROVIDER=none`):

```text
python backend/tests/eval/benchmark.py --base-url http://127.0.0.1:8000/api/v1
```

With seed `42`, `benchmark.py` samples 100 static 20-concept mastery vectors (`attempts_per_concept=3`) through `POST /api/v1/sandbox/simulate` plus the 3 named presets (`alice`, `bob`, `carol`), and runs 30 sequential requests per read/replay endpoint (103 for simulate).

### Detection accuracy (N=100 random learners, `attempts_per_concept=3`)

| Metric | Precision | Recall | F1 |
| --- | --- | --- | --- |
| Weak concept detection (`< 0.60`) | `0.826` | `0.644` | `0.712` |
| Root-gap detection | `0.487` | `0.487` | `0.451` |
| Recommendation DAG validity | `1.000` | `1.000` | `1.000` (`invalid_dag_runs: []`) |

Five runs scored `0.0` on root-gap F1 (`random_005`, `random_006`, `random_007`, `random_032`, `random_035`).

### Named sanity presets (API response, `seed=42`, `attempts_per_concept=3`)

| Preset | Weak P / R / F1 | Root-gap P / R / F1 | DAG validity |
| --- | --- | --- | --- |
| `alice` | `1.000` / `0.500` / `0.667` | `0.000` / `0.000` / `0.000` | `1.000` |
| `bob` | `0.667` / `0.667` / `0.667` | `0.667` / `1.000` / `0.800` | `1.000` |
| `carol` | `0.667` / `0.500` / `0.571` | `0.000` / `0.000` / `0.000` | `1.000` |

*Preset parity verified (`#36`):* `backend/app/api/sandbox.py` loads presets directly from `data/fixtures/presets.json` (verified exact 5/5 match on `a067b52`).

### API latency (SQLite, sequential load)

| Endpoint | Samples | P50 (ms) | P95 (ms) | `< 500 ms` target |
| --- | --- | --- | --- | --- |
| `GET /courses/ds/graph` | 30 | `6.464` | `9.934` | Pass |
| `GET /learners/:id/profile` | 30 | `7.869` | `9.849` | Pass |
| `GET /learners/:id/diagnostic?mode=quick` | 30 | `12.566` | `16.550` | Pass |
| `GET /learners/:id/learnpath` | 30 | `11.621` | `15.162` | Pass |
| `GET /learners/:id/progress` | 30 | `6.723` | `9.268` | Pass |
| `POST /sandbox/replay` | 30 | `8.205` | `11.081` | Pass |
| `POST /sandbox/simulate` | 103 | `12.060` | `16.792` | Pass |

### Limitations

- Synthetic mastery stays fixed throughout each run. Gap-detection scores measure agreement with synthetic labels, not real student learning gains.
- Independent draws allow strong advanced concepts with weak prerequisites. Named profiles test curated patterns alongside random vectors.
- Three responses per concept with `p_guess=0.20` and `p_slip=0.10` allow a single slip or guess on a root node to move root-gap attribution downstream, driving root-gap F1 down to `0.451`.
- Latency numbers reflect a fresh local SQLite database under sequential load; populated-learner and Docker Postgres 16 timings should be appended after `#36` lands.

## Playwright smoke

Start the seeded API (`:8000`) and frontend (`:5173` or nginx `:8080`), then run from `tests/e2e`:

```text
npm ci
npx playwright install chromium
npm run typecheck
npm test
```

Default base URL is `http://127.0.0.1:8080`; set `E2E_BASE_URL=http://127.0.0.1:5173` when using Vite dev server. `learner-flow.spec.ts` selects radio options by `name` and `value` (avoiding short numeric text collisions), clicks the `.react-flow__node[data-id="prog_basics"]` node directly, asserts `Prerequisites` heading and `bkt_after > bkt_before` with visible explanation, and replays `data/fixtures/sample_single_replay.json`.

## Resolved handoffs

- **M6 to M1 (`--require-complete` CI gate):** Completed in PR `#24` (`.github/workflows/ci.yml`).
- **M6 to M1 (`pytest` advisory `PYSEC-2026-1845`):** Completed in PR `#24` (`backend/pyproject.toml`).
- **M2 preset parity (`#36`):** Completed in PR `#46` (`backend/app/api/sandbox.py` loads `data/fixtures/presets.json`).

## Round 1 demo script

| Time | Presenter action |
| --- | --- |
| 0:00 to 1:00 | Explain how a single DS assessment can miss the prerequisite causing a later error. Open the local dashboard. |
| 1:00 to 3:00 | Create a synthetic profile and complete Quick Diagnostic. Skip one uncertain question and show the observed and inferred counts on the dashboard. |
| 3:00 to 4:30 | Open the Concept Map. Click a weak node and read its prerequisite chain and course outcome. Compare a root gap with a downstream gap where results show both. |
| 4:30 to 6:00 | Open Practice from the map. Answer an item and show the explanation, mastery update, and difficulty. Open Progress and identify the recorded attempt. |
| 6:00 to 8:00 | Paste the bundled single-learner JSON in Sandbox and run replay. Show the skip, practice misses, and reassessment steps. Upload the cohort CSV to demonstrate grouping. |
| 8:00 to 9:00 | Run the static simulator with a named preset. Cite the weak and root-gap scores from the live benchmark table above. |
| 9:00 to 10:00 | Recap the prerequisite-aware loop and confirm `LLM_PROVIDER=none` offline template mode. Reserve remaining time for questions. |
