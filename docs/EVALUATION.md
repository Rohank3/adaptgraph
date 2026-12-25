# AdaptGraph evaluation

## Verified on the scaffold

The checks used Python 3.14.11, Node 22.23.4, Chromium from Playwright, and the scaffold at `4ebc051` as the integration baseline. The complete course pack lives on `data/m6-complete-question-bank`.

| Check | Result |
| --- | --- |
| Complete DS validator | 120 questions for 20 concepts. Each concept has 2 easy, 2 medium, and 2 hard items. |
| C++17 trace verification | All 32 snippets compiled with strict warnings and undefined-behavior traps enabled. All outputs matched the normalized answer keys. |
| Fixture validation | 5 presets covering all 20 concepts. Both JSON and CSV pairs agree on 6 single-learner and 8 cohort events. |
| Backend tests | 26 passed on the QA branch. 27 passed with the complete question bank and QA changes combined. |
| Frontend checks | 2 unit tests passed. Lint, type checks, and production build passed. |
| Dependency audit | Frontend and Playwright npm audits found 0 vulnerabilities. pip-audit reported `PYSEC-2026-1845` for pytest 8.4.2, a development dependency under the existing `pytest<9.0` constraint. |
| Live benchmark | `POST /api/v1/learners` returned HTTP 404. The run stopped before collecting latency or simulation results. |
| Playwright smoke | Chromium started. `GET /api/v1/courses/ds/graph` returned HTTP 404 at the smoke test’s entry check. |

## Static mastery benchmark

Run against a complete local stack with a seeded disposable database and `LLM_PROVIDER=none`. The benchmark creates one synthetic learner profile for the authenticated endpoint timings.

```text
python backend/tests/eval/benchmark.py --base-url http://127.0.0.1:8000/api/v1
```

With seed 42, the benchmark draws a fixed vector of 20 independent mastery probabilities for each of 100 learners. It asks the Sandbox simulator for three responses per concept using the course defaults and the simulator’s guess and slip model. The three named sanity presets appear separately in the JSON report.

The report averages precision, recall, and F1 across the 100 learners for all weak concepts and root gaps. A weak concept has mastery below 0.60. A root gap also has zero weak direct prerequisites. The report includes the five runs with the lowest root-gap F1 and identifies runs where recommendation DAG validity falls below 100%.

For core read and replay endpoints, the harness makes 30 sequential requests per endpoint. Simulation latency uses the 103 simulation calls. The report uses the median for P50 and nearest rank for P95. The benchmark exits unsuccessfully on an unexpected API response, any invalid DAG run, or any endpoint with P95 at or above 500 ms. The timings apply to the tested stack under sequential load.

### Limitations

- Synthetic mastery remains fixed throughout each run. Gap-detection scores measure agreement with the synthetic labels. Learning impact requires real learner data.
- Independent draws allow strong advanced concepts with weak prerequisites. The named profiles exercise handpicked gap patterns alongside those randomized runs.
- Three responses per concept leave room for guessing and slips. An incorrectly classified prerequisite can change which downstream weakness appears as a root gap.
- SQLite and Docker/Postgres timings should be recorded separately after integration.

## Playwright smoke

Start the seeded stack, then run these commands from `tests/e2e`.

```text
npm ci
npx playwright install chromium
npm run typecheck
npm test
```

The default base URL is `http://127.0.0.1:8080`. Set `E2E_BASE_URL` when using the Vite dev server. The smoke suite uses the checked-in course answers to exercise onboarding, all twelve Quick Diagnostic questions, a Concept Map node, one Practice answer with a visible explanation, and Sandbox JSON replay. Verify the accessible control names once the M4 and M5 views are available.

## Cross-lane handoffs

### M6 → M1 · Complete-pack CI gate

Target `.github/workflows/ci.yml`, job `course-pack-check`. After the full bank merges, add `--require-complete` to the validator command. The job should pass for the complete bank and fail for a pack with any missing question file or difficulty shortfall. This blocks the CI acceptance criterion in [#11](https://github.com/Rohank3/adaptgraph/issues/11).

### M6 → M1 · pytest development dependency

Target `backend/pyproject.toml`, `project.optional-dependencies.dev`. The installed pytest 8.4.2 matches the current constraint and the audit lists 9.0.3 as a fixed release for `PYSEC-2026-1845`. Update the constraint to an audited release and rerun backend CI and pip-audit. M6 content and fixtures can be reviewed independently.

### M6 → M2, M3, M4, and M5 · Live evaluation

The benchmark needs the seeded DS graph, learner routes, and Sandbox replay and simulation to meet the v1 API contract. The smoke test also needs the onboarding, diagnostic, practice, Concept Map, and Sandbox views. Once integrated, run both commands above and record actual P50, P95, weak-detection scores, root-gap scores, DAG validity, and any failing seeds in [#12](https://github.com/Rohank3/adaptgraph/issues/12).

## Round 1 demo script

| Time | Presenter action |
| --- | --- |
| 0:00–1:00 | Explain how a single DS assessment can miss the prerequisite causing a later error. Open the local dashboard. |
| 1:00–3:00 | Create a synthetic profile and complete Quick Diagnostic. Skip one uncertain question and show the observed and inferred counts on the dashboard. |
| 3:00–4:30 | Open the Concept Map. Click a weak node and read its prerequisite chain and course outcome. Compare a root gap with a downstream gap where the learner’s results show both. |
| 4:30–6:00 | Open Practice from the map. Answer an item and show the explanation, mastery update, and difficulty. Open Progress and identify the recorded attempt. |
| 6:00–8:00 | Paste the bundled single-learner JSON in Sandbox and run replay. Show the skip, practice misses, and reassessment steps. Upload the cohort CSV to demonstrate grouping. |
| 8:00–9:00 | Run the static simulator with a named preset. Explain the weak and root-gap scores using the benchmark from the integrated stack, if available. |
| 9:00–10:00 | Recap the prerequisite-aware loop and show that the workflow runs with the template rationale provider. Reserve the remaining time for questions. |
