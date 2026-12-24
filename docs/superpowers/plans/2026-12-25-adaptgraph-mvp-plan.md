# AdaptGraph MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the Day-0 GitHub bootstrap (`Rohank3/adaptgraph`) with locked contracts, CI guardrails, anti-slop docs, and a complete 6-lane task plan enabling M1 through M6 to build the DS-only generalized AdaptGraph MVP simultaneously without collisions.

**Architecture:** Contract-first monorepo with disjoint lane directories (`contracts/`, `backend/app/engine/`, `backend/app/{db,models,schemas,api}/`, `backend/app/llm/`, `frontend/src/features/{onboarding,diagnostic,practice,profile}/`, `frontend/src/features/{graph,analytics,sandbox}/`, `data/courses/ds/`, `tests/e2e/`). Database persists append-only `attempts` plus indexed `mastery_state`, while pure Python `engine/replay.py` drives Sandbox log replay and static-ground-truth evaluation.

**Tech Stack:** Python 3.11+ (3.12 in Docker/CI), FastAPI, Pydantic v2, SQLAlchemy 2.0, Alembic, PostgreSQL 16 + SQLite dev fallback, Vite 6, React 19/18, TypeScript strict mode, Tailwind CSS, Recharts, `@xyflow/react`, Vitest, pytest, Ruff, mypy, Docker Compose, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-25-adaptgraph-mvp-design.md`

## Global Constraints

- DS-only course content: 20 strictly tiered nodes (`Tier 0` to `Tier 6`), `CO1` to `CO6`, 6 structured questions per concept (2 `easy`, 2 `medium`, 2 `hard` = 120 total).
- C/C++ (`cpp17` or `c11`) for all `code_snippet` and `trace_output` items; deterministic behavior only (no UB, explicit integer division, 0-based indexing).
- Pure engine rule: `backend/app/engine/` uses Python standard library only (no `fastapi`, `sqlalchemy`, `httpx`, `requests`, `openai`, `google`, `dotenv`, or `os.environ`).
- LLM rule: `LLM_PROVIDER=none|gemini|openai`, defaulting to `none`; LLM never sets scores, difficulties, or rankings and falls back to template text on timeout/error/numeric-fact drift.
- Static `true_mastery` only in `simulator.py` and `benchmark.py`; no fabricated learning-gain deltas.
- Offline-safe local-only Round 1 demo (`docker compose up` or SQLite fallback).
- Zero hardcoded secrets; `.env.example` holds empty placeholders only.
- Python `requires-python = ">=3.11"` (local machine runs 3.11 and 3.14; CI/Docker pins 3.12).
- Prose rules (all docs, README, `AGENTS.md`, PR templates): active voice, no hype adjectives, no em dashes, no placeholder `// TODO`, honest citations and limitations.
- Cross-platform scripts: Python or npm commands only (no bash-only CI helpers).

## Review Focus

1. **Corrupted or cyclic `edges.json` / invalid `correct_option_id`:** `validate_course_pack.py` must catch cycles via Kahn's algorithm, missing prerequisites, orphan references, missing `code_language` on code snippets, and invalid MCQ answer keys before any merge.
2. **Engine purity breach by an LLM-assisted teammate:** `check_engine_purity.py` must parse AST imports (including `from ... import ...` and relative/aliased imports) so `backend/app/engine/` rejects `fastapi`, `sqlalchemy`, `httpx`, `requests`, `openai`, `google`, `dotenv`, and `os.environ` usage.
3. **LLM hallucinated percentages or network failure:** `llm/service.py` must verify that numeric percentages/fractions from the deterministic facts survive into LLM phrasing, enforce timeout, cache by SHA-256 of the facts payload, and fall back to template text on any exception or check failure.
4. **OpenAPI drift between FastAPI and `contracts/openapi.yaml`:** `export_openapi.py --check` must fail CI whenever FastAPI route signatures change without updating `contracts/openapi.yaml`.
5. **Accidental `.env` or API key commit:** `check_secrets.py` must scan tracked files (excluding `.env.example` and tests using explicit synthetic markers) for common key prefixes (`AIza`, `sk-`, `ghp_`, `gho_`, `AKIA`) and tracked `.env` files.

---

## Part A: Day-0 Bootstrap Tasks (Executed by M1 Now)

### Task 1: Governance, Docs, and Anti-Slop Files

**Files:**
- Create: `README.md`
- Create: `AGENTS.md`
- Create: `CONTRIBUTING.md`
- Create: `SECURITY.md`
- Create: `THIRD_PARTY_NOTICES.md`
- Create: `docs/DECISIONS.md`
- Create: `docs/TEAM.md`
- Create: `.gitignore`
- Create: `.env.example`

**Interfaces:**
- Produces: Authoritative lane map, branch/PR conventions, ADR rationale (Next.js -> Vite+React, SQLite fallback, C/C++ snippets, static eval, passwordless tokens, monorepo+replay), TechFiesta open-source attributions, Day-by-day Dec 25–Jan 10 roadmap, and ruleset escalation command.

- [ ] **Step 1: Write `.gitignore` and `.env.example`** (covering `.env`, `.env.*` except `.env.example`, Python/Node/Docker/SQLite artifacts, IDE dirs, Playwright reports; empty placeholders only in `.env.example`).
- [ ] **Step 2: Write `README.md`, `AGENTS.md`, `CONTRIBUTING.md`, `SECURITY.md`, `THIRD_PARTY_NOTICES.md`** adhering strictly to `stop-slop` (zero em dashes, zero filler, concrete commands for Windows PowerShell and POSIX).
- [ ] **Step 3: Write `docs/DECISIONS.md` and `docs/TEAM.md`** (all 6 lanes, owned paths, Day 0–16 schedule, onboarding checklist, exact `gh api` command to require 1 approving review + CODEOWNERS once M2–M6 accept invites).
- [ ] **Step 4: Run anti-slop / secret hygiene check** verifying zero em dashes (`-`) and zero key values in docs or `.env.example`.
- [ ] **Step 5: Commit** (`docs: add repo readme, agents guide, governance, and team plan`).

### Task 2: Frozen Contracts, 20-Node DS DAG Metadata, and Validator CLI

**Files:**
- Create: `contracts/course-pack.schema.json`
- Create: `contracts/cohort-log.schema.json`
- Create: `contracts/engine-interface.md`
- Create: `data/courses/ds/course.json`
- Create: `data/courses/ds/course_outcomes.json`
- Create: `data/courses/ds/concepts.json`
- Create: `data/courses/ds/edges.json`
- Create: `data/fixtures/README.md`
- Create: `data/scripts/validate_course_pack.py`
- Create: `backend/tests/eval/test_validator.py`

**Interfaces:**
- Produces: JSON Schema draft 2020-12 files, exact pure-Python dataclass/function signatures for M3, canonical 20-node tiered DS DAG (`CO1`–`CO6`), and validator CLI supporting `--require-complete` (milestone gate once M6 commits all 120 questions).

- [ ] **Step 1: Author schemas and `contracts/engine-interface.md`** covering BKT params, DAG types, diagnostic modes (`quick`/`full`, `skipped`), root vs downstream gaps, persistence auto-clear, `replay_attempts` / `replay_cohort`, and `simulate_static_learner`.
- [ ] **Step 2: Author `data/courses/ds/{course,course_outcomes,concepts,edges}.json`** with all 20 tiered concepts (`Tier 0`–`Tier 6`) and acyclic prerequisite edges from the spec.
- [ ] **Step 3: Implement `data/scripts/validate_course_pack.py`** checking JSON Schema conformance, Kahn's algorithm acyclicity, strict tier ordering warning/check, unique IDs, CO reference integrity, optional question-file validation (MCQ `correct_option_id`, `code_language` when `code_snippet` present, difficulty balance >= 6 per concept under `--require-complete`), and exit codes (0 pass, 1 fail).
- [ ] **Step 4: Write `backend/tests/eval/test_validator.py`** testing valid DS DAG passes, cyclic edge fails, invalid `correct_option_id` fails, missing `code_language` fails, and incomplete pack passes default mode while failing `--require-complete`.
- [ ] **Step 5: Run validator and pytest** and confirm expected outputs.
- [ ] **Step 6: Commit** (`feat(contracts): add schemas, engine interface, 20-node DS DAG, and validator`).

### Task 3: Backend Skeleton, LLM Adapter, Guardrail Scripts, and OpenAPI Contract

**Files:**
- Create: `backend/pyproject.toml`
- Create: `backend/Dockerfile`
- Create: `backend/app/__init__.py`
- Create: `backend/app/config.py`
- Create: `backend/app/main.py`
- Create: `backend/app/engine/__init__.py`
- Create: `backend/app/llm/__init__.py`
- Create: `backend/app/llm/base.py`
- Create: `backend/app/llm/service.py`
- Create: `backend/app/llm/providers.py`
- Create: `backend/scripts/__init__.py`
- Create: `backend/scripts/check_engine_purity.py`
- Create: `backend/scripts/check_secrets.py`
- Create: `backend/scripts/export_openapi.py`
- Create: `contracts/openapi.yaml`
- Create: `backend/tests/test_health_and_llm.py`
- Create: `backend/tests/test_guardrails.py`

**Interfaces:**
- Produces:
  - `Settings` (`database_url`, `llm_provider`, `llm_api_key`, `llm_model`, `llm_timeout_seconds`, `cors_origins`, `mastery_threshold`)
  - `RationaleFacts`, `RationaleResult`, `LLMService.phrase(facts: RationaleFacts, template_text: str) -> RationaleResult`
  - FastAPI app exposing `GET /api/v1/health` (full contract routes defined in `contracts/openapi.yaml` for M2 to implement against!)
  - CLI checks: `check_engine_purity.py`, `check_secrets.py`, `export_openapi.py [--check]`

- [ ] **Step 1: Write `backend/pyproject.toml` and `backend/Dockerfile`** (`requires-python = ">=3.11"`, pinned-range deps: `fastapi`, `uvicorn[standard]`, `pydantic`, `pydantic-settings`, `sqlalchemy`, `alembic`, `psycopg[binary]`, `python-multipart`, `jsonschema`, `pyyaml`, `httpx`; dev extras: `pytest`, `ruff`, `mypy`).
- [ ] **Step 2: Implement `config.py`, `main.py`, `engine/__init__.py`, and `llm/{base,providers,service}.py`** (`none` default, SHA-256 facts cache, timeout via `httpx.Client`, numeric-fact retention check, automatic template fallback).
- [ ] **Step 3: Implement guardrail scripts** (`check_engine_purity.py` AST import/env scanner, `check_secrets.py` git-tracked secret/env scanner, `export_openapi.py` generating/checking `contracts/openapi.yaml` from the live FastAPI schema). Document the full target v1 REST endpoint contract in `contracts/api-contract.md` so M2 implements routes matching exact JSON payloads while `openapi-drift` stays green from Day 0.
- [ ] **Step 4: Write tests** in `backend/tests/test_health_and_llm.py` (health route, `none` returns template, provider exception falls back, hallucinated percentage falls back, valid rewrite caches by facts hash) and `backend/tests/test_guardrails.py` (AST checker rejects forbidden import & `os.environ`, passes clean stdlib module; secret checker rejects fake key prefix in temp dir).
- [ ] **Step 5: Verify** (`ruff check`, `mypy app`, `pytest`, `check_engine_purity.py`, `check_secrets.py`, `export_openapi.py --check`).
- [ ] **Step 6: Commit** (`feat(backend): add FastAPI skeleton, LLM adapter, OpenAPI export, and guardrail checks`).

### Task 4: Frontend Shell and Docker Compose Setup

**Files:**
- Create: `frontend/package.json`
- Create: `frontend/tsconfig.json`
- Create: `frontend/tsconfig.app.json`
- Create: `frontend/vite.config.ts`
- Create: `frontend/eslint.config.js`
- Create: `frontend/index.html`
- Create: `frontend/Dockerfile`
- Create: `frontend/nginx.conf`
- Create: `frontend/src/index.css`
- Create: `frontend/src/main.tsx`
- Create: `frontend/src/App.tsx`
- Create: `frontend/src/api/client.ts`
- Create: `frontend/src/vite-env.d.ts`
- Create: `frontend/tests/App.test.tsx`
- Create: `docker-compose.yml`

**Interfaces:**
- Produces: Working Vite + React + TypeScript (strict) + Tailwind CSS shell displaying flat top navigation links (`Dashboard`, `Diagnostic`, `Practice`, `Concept Map`, `Progress`, `Sandbox`) and live `/api/v1/health` status indicator with clean loading/error states (responsive 360px+).

- [ ] **Step 1: Author `frontend/` config, Dockerfile, nginx config, and `docker-compose.yml`** (`db`: `postgres:16-alpine` with healthcheck, `api`: FastAPI connecting to `db`, `web`: Nginx serving Vite build and proxying `/api` to `api`).
- [ ] **Step 2: Author `src/api/client.ts`, `src/App.tsx`, and `tests/App.test.tsx`** (fetches `/api/v1/health`, shows online/offline/error state cleanly, keyboard-accessible nav, zero horizontal overflow).
- [ ] **Step 3: Install deps and verify** (`npm ci` / `npm install`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`).
- [ ] **Step 4: Commit** (`feat(frontend): add Vite React TS shell and Docker Compose setup`).

### Task 5: GitHub Workflows, CODEOWNERS, and Templates

**Files:**
- Create: `.github/CODEOWNERS`
- Create: `.github/PULL_REQUEST_TEMPLATE.md`
- Create: `.github/ISSUE_TEMPLATE/task.yml`
- Create: `.github/ISSUE_TEMPLATE/bug.yml`
- Create: `.github/workflows/ci.yml`

**Interfaces:**
- Produces: 6 required CI status checks matching the `main` ruleset verbatim: `backend-ci`, `engine-purity`, `course-pack-check`, `frontend-ci`, `openapi-drift`, `secret-scan`.

- [ ] **Step 1: Write `.github/CODEOWNERS`, PR template, and issue templates** (`@Rohank3` active; M2–M6 commented slots).
- [ ] **Step 2: Write `.github/workflows/ci.yml`** running all 6 jobs cleanly on PRs and pushes to `main`.
- [ ] **Step 3: Commit** (`ci: add GitHub Actions guardrails, CODEOWNERS, and templates`).

### Task 6: Create `Rohank3/adaptgraph`, Configure Ruleset, Labels, Milestones, and Starter Issues

- [ ] **Step 1: Verify full local checks pass** (`ruff`, `mypy`, `pytest`, `validate_course_pack.py`, `check_engine_purity.py`, `check_secrets.py`, `export_openapi.py --check`, frontend `lint`/`typecheck`/`test`/`build`, `docker compose config`).
- [ ] **Step 2: Create public GitHub repo via `gh repo create Rohank3/adaptgraph --public`** with description, topics, squash-merge-only, delete-branch-on-merge, and push `main`.
- [ ] **Step 3: Create GitHub Ruleset on `main`** via `gh api` requiring PRs, all 6 status checks, linear history, blocking force-push/deletion, and `required_approving_review_count: 0` (bootstrap mode; bump command saved in `docs/TEAM.md`).
- [ ] **Step 4: Create labels (`lane:m1`–`lane:m6`, `type:*`, `phase:*`, `phase2-deferred`), milestones (`Round 1 MVP`, `Round 1 Freeze`, `Phase 2 Backlog`), and starter issues** for M2–M6 plus deferred Phase 2 items.
- [ ] **Step 5: Verify live GitHub Actions run passes on `main`** and report exact repo URL + next steps.

---

## Part B: Parallel Team Execution Backlog (M2–M6, Dec 26–Jan 10)

### M2: Backend API & Database (`backend/app/{db,models,schemas,api}/`, `backend/alembic/`, `backend/tests/api/`)
- **B1 (Dec 26–27):** SQLAlchemy 2.0 models (`courses`, `course_outcomes`, `concepts`, `prerequisites`, `questions`, `learners`, append-only `attempts`, `mastery_state`, `recommendations`, `sandbox_runs`), Alembic initial migration (`render_as_batch=True`), idempotent CLI loader importing `data/courses/ds/`.
- **B2 (Dec 28–30):** Implement `/courses/{slug}`, `/courses/{slug}/graph`, `POST /learners`, `GET /learners/{id}/profile` (`X-Learner-Token` SHA-256 check), `GET/POST /learners/{id}/diagnostic` (supports `quick`/`full`, `skipped: true`, topological `inferred` priors). Regenerate `contracts/openapi.yaml`.
- **B3 (Dec 31–Jan 3):** Implement `GET /learners/{id}/practice/next`, `POST /learners/{id}/assess/answer`, `GET /learners/{id}/learnpath`, `GET /learners/{id}/progress`, plus all Sandbox routes (`GET /sandbox/presets`, `POST /sandbox/questions`, `POST /sandbox/grade`, `POST /sandbox/replay` with 1 MB/5,000-row cap, `POST /sandbox/simulate`).
- **B4 (Jan 4–7):** Full API test suite (vertical slice, cross-learner 401/403, malformed CSV, LLM fallback, repeat-question handling) + Postgres Docker Compose smoke test.

### M3: Adaptive Engine (`backend/app/engine/`, `backend/tests/engine/`)
- **E1 (Dec 26–27):** Pure Python `bkt.py` (standard Corbett & Anderson update, `[0.01, 0.99]` clamp, `p_guess=0.0` skip mode) and `dag.py` (reverse ancestor traversal, root vs downstream gap classification, deterministic ranking & tie-break, `all_mastered` handling).
- **E2 (Dec 28–29):** `diagnostic.py` (`quick` 12-item stratified selector across Tiers 0–6, `full` 20-item selector, topological `inferred` prior computation, `[0.10, 0.85]` transition clamp on first observation).
- **E3 (Dec 30–Jan 1):** `difficulty.py` (3-right/2-wrong rules, `is_repeat` exclusion from promotion streak), `persistence.py` (last-5 practice/reassess window, auto-clear at `>= 0.80` or 3 non-repeat / 2 reassess correct), `rationales.py` (structured `RationaleFacts` + deterministic plain-English template).
- **E4 (Jan 2–3):** `replay.py` (`replay_attempts` + multi-learner `replay_cohort`) and `simulator.py` (static `true_mastery` Bernoulli response generator with guess/slip noise, precision/recall/F1 metrics for weak concepts and root gaps, zero fabricated learning gains). Comprehensive pytest suite.

### M4: Frontend Core & Learner Flows (`frontend/src/api/`, `frontend/src/components/`, `frontend/src/features/{onboarding,diagnostic,practice,profile}/`)
- **F1 (Dec 26–27):** Typed API client matching `contracts/api-contract.md`, mock toggle adapter for parallel work before M2 lands, shared design tokens/layout/nav/loading/empty/error states, `localStorage` multi-profile switcher.
- **F2 (Dec 28–30):** Onboarding form (name, email, target date) + Quick/Full Diagnostic UI supporting all 4 formats (`mcq`, `trace_output` C/C++ code block, `complexity`, `fill_blank`) and `"I don't know"` skip button.
- **F3 (Dec 31–Jan 3):** Dashboard summary (Observed vs Inferred count, Persistent Gaps, CO Readiness over observed nodes with `coverage`, learning path cards) and Practice workspace (study note card, `Review repeat` badge, persistent-gap evidence banner, live `bkt_before -> bkt_after` feedback, Reassess button, `Template`/`LLM-phrased` rationale badge).
- **F4 (Jan 4–7):** Keyboard accessibility, focus states, 360px responsive verification, Vitest component tests.

### M5: Frontend Graph, Analytics & Sandbox (`frontend/src/features/{graph,analytics,sandbox}/`)
- **V1 (Dec 26–27):** Interactive 20-node `@xyflow/react` DAG canvas laid out cleanly from `concept.tier` (0–6) using fixture graph data; node colors for `Mastered`, `Developing`, `Weak`, `Root Gap`, `Inferred`, `Unseen`.
- **V2 (Dec 28–30):** Node inspector side drawer (prerequisites, unlocked downstream concepts, CO tags, accuracy, rationale, direct "Practice" jump) + Recharts Progress page (mastery-over-time line chart, CO attainment bars, honest `pre -> latest` delta table).
- **V3 (Dec 31–Jan 3):** Generalized Sandbox with 3 tabs: (1) JSON/CSV Upload Replay (single or multi-learner cohort, live BKT slider overrides, trace table), (2) Static Mastery Simulator (20 concept sliders + optional Alice/Bob/Carol presets + P/R/F1 report), (3) Live Scenario Builder (`/sandbox/questions` + `/sandbox/grade` stateless runner).
- **V4 (Jan 4–7):** Bounded canvas responsiveness on 360px, error handling for malformed uploads, Vitest tests.

### M6: DS Content Pack, Validation & QA (`data/courses/ds/questions/`, `data/fixtures/`, `backend/tests/eval/`, `tests/e2e/`)
- **C1 (Dec 26–27):** Author C/C++ question files for Tiers 0–2 (7 concepts × 6 = 42 questions) + concise `study_note_md` per concept; verify every snippet passes deterministic C/C++ manual/compiler check.
- **C2 (Dec 28–30):** Author remaining 13 concepts (Tiers 3–6: 78 questions, bringing total to 120 validated questions). Flip `--require-complete` on `course-pack-check` in `.github/workflows/ci.yml` via small PR with M1.
- **C3 (Dec 31–Jan 3):** Author `data/fixtures/` (optional Alice/Bob/Carol presets, balanced/novice templates, sample single-learner & multi-learner CSV/JSON logs conforming to `cohort-log.schema.json`).
- **C4 (Jan 4–7):** Build `backend/tests/eval/benchmark.py` (N=100 static-ground-truth Monte Carlo learners + P50/P95 API latency check), Playwright E2E smoke suite (`tests/e2e/`), `docs/EVALUATION.md` (with documented failure cases and limitations), and 10-minute Round 1 demo script.

---

## Self-Review Check
- Spec coverage: Every section (1–12) maps to Part A or Part B tasks, including the builder-review resolutions (`inferred` prior formula, `is_persistent_gap` auto-clear, `/sandbox/questions` + `/sandbox/grade`, root vs downstream gap definition, single/multi-learner replay, non-unique email + `localStorage` switcher, diagnostic skip/retake/baseline, `reassess` + repeats, C/C++ snippets, static `true_mastery`, local-only Round 1).
- Type/route consistency: `contracts/api-contract.md` and `contracts/engine-interface.md` pin every endpoint, field name, and Python signature verbatim; `openapi-drift` verifies live FastAPI routes continuously.
- Review Focus: All 5 failure modes map to explicit tests in Tasks 2 and 3.
