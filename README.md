# AdaptGraph

Prerequisite-aware adaptive learning engine for Data Structures (DS), built by team `Low_Cortisol` (`DMEE441_Low_Cortisol`) for PICT TechFiesta'27 (Problem Statement EE-01: AI-Powered Personalized Engineering Learning).

AdaptGraph tracks per-concept mastery through Bayesian Knowledge Tracing (BKT), traces failures upstream across a 20-node DS prerequisite Directed Acyclic Graph (DAG), adjusts difficulty from recent streaks, and prints plain-English rationales citing attempt evidence. Deterministic Python computes every score and recommendation. An optional LLM adapter rewrites phrasing only and defaults to `none` so the app runs offline with zero API keys.

> **Project status:** All six lane modules (`M1` to `M6`) are merged on `main`, including the 20-node DS DAG, 120 `cpp17` questions, pure-Python adaptive engine, FastAPI `/api/v1` routes, SQLAlchemy/Alembic schema, and all six React views (with M5 views lazy-loaded in `App.tsx`). Remaining work before the Round 1 freeze (`v0.1.0-round1`) covers Sandbox preset sync (`#36`), live Playwright E2E and updated benchmark docs (`#12`), and optional engine cleanup (`#39`). See [docs/TEAM.md](docs/TEAM.md) and open issues.

## Key Capabilities (MVP Scope)

- **Subject-agnostic schema, DS-only pack:** Loads courses from JSON (`data/courses/ds/`), starting with a 20-node full-semester DS DAG (`CO1` to `CO6`) and 120 structured `cpp17` questions.
- **Deterministic adaptive loop:** `DIAGNOSE -> RECOMMEND -> ASSESS -> ADAPT` using BKT (`p_init=0.30`, `p_transit=0.10`, `p_guess=0.20`, `p_slip=0.10`), reverse-DAG root-gap tracing, 3-right/2-wrong difficulty rules, and persistent-gap detection.
- **Generalized evaluation:** Passwordless learner profiles (`X-Learner-Token`) let any student run Quick (12-item stratified) or Full (20-item) diagnostics. The isolated Judge Sandbox supports uploaded JSON/CSV logs (single or multi-learner), static-ground-truth mastery sliders, and live stateless grading. Optional Alice, Bob, and Carol presets live only under `/sandbox/presets`.
- **Offline-ready defaults:** `LLM_PROVIDER=none` uses evidence-backed rule templates. PostgreSQL 16 runs via Docker Compose; SQLite handles quick local runs without Docker.

## Stack

- **Frontend:** Vite 6, React, TypeScript (strict), Tailwind CSS, Recharts, `@xyflow/react`, Vitest
- **Backend:** Python 3.11+ (3.12 in CI/Docker), FastAPI, Pydantic v2, SQLAlchemy 2.0, Alembic, pytest, Ruff, mypy
- **Engine:** Pure Python standard library (`backend/app/engine/`)
- **Data:** PostgreSQL 16 (Docker Compose) or SQLite 3 (local dev)

The Round 1 pitch deck lists Next.js. We switched to Vite + React + TypeScript because this app is a client-rendered dashboard backed by FastAPI; removing SSR eliminates hydration mismatches and speeds up local builds. See [docs/DECISIONS.md](docs/DECISIONS.md) for all architecture decision records.

## Repository Layout

```text
.github/                  CODEOWNERS, PR/issue templates, Actions CI
contracts/                API spec, OpenAPI export, JSON Schemas, engine interface
backend/app/engine/       Pure Python BKT, DAG, replay, and simulator (M3)
backend/app/llm/          Optional phrasing adapter + facts cache (M1)
backend/app/              FastAPI app, config, DB/models/schemas/routes (M1/M2)
backend/scripts/          Purity, secret, and OpenAPI drift checks
frontend/src/features/    Core learner flows (M4); graph, analytics, sandbox (M5)
data/courses/ds/          20-node DS DAG, CO1-CO6 map, question files (M6)
data/scripts/             Schema, DAG acyclicity, and answer-key validator (M6)
docs/                     Team runbook, ADRs, design spec, implementation plan
```

## Quick Start

### Option 1: Docker Compose (PostgreSQL 16)

```powershell
Copy-Item .env.example .env
# Set POSTGRES_PASSWORD in .env, then:
docker compose up --build -d --wait
docker compose exec -T api alembic -c alembic/alembic.ini upgrade head
docker compose exec -T api python -m app.db.seed
```

Services bind to `http://localhost:8080` (web UI, proxying `/api`) and `http://localhost:8000/api/v1/health` (API). `python -m app.db.seed` is idempotent across repeated runs.

### Option 2: Local Dev (No Docker, SQLite fallback)

**Backend (PowerShell):**

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -e ".[dev]"
alembic -c alembic/alembic.ini upgrade head
python -m app.db.seed
uvicorn app.main:app --reload --port 8000
```

**Frontend (new terminal):**

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`.

On macOS/Linux, replace `Copy-Item` with `cp` and `.\.venv\Scripts\Activate.ps1` with `source .venv/bin/activate`.

## Verification Commands

Run these from the repository root before opening a pull request:

```powershell
python data/scripts/validate_course_pack.py data/courses/ds --require-complete
python backend/scripts/check_engine_purity.py
python backend/scripts/check_secrets.py
python backend/scripts/export_openapi.py --check
cd backend; ruff check app tests scripts; mypy app; pytest; cd ..
cd frontend; npm run lint; npm run typecheck; npm test; npm run build; cd ..
```

## Team and Workflow

Six members work in parallel across disjoint directories (`M1` to `M6`). Read [docs/TEAM.md](docs/TEAM.md) for lane ownership and the Dec 25 to Jan 10 schedule, [CONTRIBUTING.md](CONTRIBUTING.md) for branch/PR rules, and [AGENTS.md](AGENTS.md) when coding with LLM assistants.

## Known Limitations

- Synthetic benchmarks test algorithmic consistency and DAG invariants, not real classroom learning gains.
- Prerequisite edges and difficulty tags depend on curriculum author review.
- Random guessing and cheating detection fall outside EE-01 scope (covered by EE-03).
- Round 1 runs locally via screen-share; public hosting is deferred to the Build Sprint if shortlisted.
- Optional LLM phrasing requires an API key in `.env` and online access; `LLM_PROVIDER=none` remains the baseline.

## References and Credits

- Corbett, A. T., & Anderson, J. R. (1995). *Knowledge Tracing: Modeling the Acquisition of Procedural Knowledge*. User Modeling and User-Adapted Interaction, 4(4), 253-278. DOI: `10.1007/BF01099821`.
- Doignon, J.-P., & Falmagne, J.-C. (1999). *Knowledge Spaces*. Springer. DOI: `10.1007/978-3-642-58625-5`.
- Piech, C., et al. (2015). *Deep Knowledge Tracing*. NeurIPS 2015. `arXiv:1506.05908`.

Open-source dependencies and licenses are credited in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) per TechFiesta'27 rules.
