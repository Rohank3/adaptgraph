# AdaptGraph MVP Design Specification

**Event:** PICT TechFiesta'27 International Hackathon (Problem Statement EE-01: AI-Powered Personalized Engineering Learning)
**Team:** Low_Cortisol (`DMEE441_Low_Cortisol`), 6 members
**Repository:** `https://github.com/Rohank3/adaptgraph` (public)
**Date:** 2026-12-25

---

## 1. Intent and Context

Engineering students enter Data Structures (DS) courses with uneven backgrounds in programming basics, recursion, arrays, and mathematical analysis. A fixed lecture sequence misses upstream gaps until exams arrive. AdaptGraph closes those gaps through a continuous `DIAGNOSE -> RECOMMEND -> ASSESS -> ADAPT` loop backed by a prerequisite Directed Acyclic Graph (DAG) and Bayesian Knowledge Tracing (BKT).

This specification covers the MVP implementation plan, system architecture, 20-node full-semester DS course pack, 6-member parallel workflow, and GitHub guardrails for `Rohank3/adaptgraph`. The team builds toward the Round 1 online evaluation window (Dec 26 to Jan 10, 10-minute pitch + 5-minute Q&A), followed by hardening for the Round 1 shortlist (~Jan 20), Build Sprint (Jan 20 to Feb 19), and the 24-hour offline Grand Finale at PICT Pune (Feb 20 to Feb 21, 2027).

The Round 1 PPT (`AdaptGraph_EE01_TechFiesta27.pptx`) and project plan (`EE_1.docx`) agree on deterministic mastery scoring, prerequisite gap tracing, and optional LLM phrasing. They diverge on `pgvector`, faculty analytics, and timeline. This design resolves those conflicts in favor of a generalized DS-only MVP with offline-safe defaults.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- Ship a working DS-only MVP where any learner creates a profile, completes a stratified or full diagnostic quiz, inspects mastery and root gaps on the DS DAG, practices adaptively, and tracks progress over time.
- Generalize learner profiling, replay, and benchmarking beyond fixed Alice, Bob, and Carol scripts. Treat Alice, Bob, and Carol as optional seed fixtures only.
- Represent the full-semester DS curriculum as a schema-validated 20-node DAG (`data/courses/ds/`) with Course Outcome (`CO1` to `CO6`) mappings and 120 graded questions (6 per concept: 2 easy, 2 medium, 2 hard).
- Keep all mastery probabilities, gap flags, difficulty shifts, and path ordering inside deterministic pure Python (`backend/app/engine/`).
- Run out of the box with zero paid API keys, zero internet calls, and a SQLite local dev mode alongside PostgreSQL 16 in Docker Compose.
- Isolate 6 parallel team lanes behind explicit contracts, `CODEOWNERS`, CI checks, and `AGENTS.md` guardrails so simultaneous LLM-assisted coding avoids broken builds and merge conflicts.

### Non-Goals (Deferred to Phase 2 Issues)
- Multi-subject authoring UI or additional engineering course packs (OS, DBMS, Signals, Math). The schema supports them, while the MVP loads DS only.
- `pgvector` semantic similarity search and embeddings pipelines.
- Faculty/admin class-wide analytics and cohort heatmaps.
- Real-time video content, peer forums, or full LMS grading.
- Arbitrary code execution containers (Judge0, Docker-in-Docker, or Pyodide runners).
- Password-based authentication, OAuth, or RBAC beyond learner session tokens.
- Mobile native apps (responsive web 360px+ only).

### Anti-Goals (Failure Even If Code Runs)
- Letting an LLM set or alter mastery scores, difficulty levels, or recommended concepts.
- Hardcoding demo outputs, Alice/Bob/Carol branches, or fake progress numbers in UI or backend code.
- Requiring external API keys or live internet access to run the core app during the offline Grand Finale at PICT Pune.
- Monolithic single-commit dumps or AI-generated boilerplate prose in `README.md`, docs, or PR descriptions.

---

## 3. Constraints and TechFiesta Compliance

- **Open-source attribution:** TechFiesta guidelines require teams to credit open-source libraries in both docs and slides. Maintain `THIRD_PARTY_NOTICES.md` with package names, licenses, and roles.
- **Collaborative git history:** TechFiesta judges inspect commit history for steady team contribution. Use small feature branches, descriptive commits, and pull requests rather than late code dumps.
- **Offline Grand Finale readiness:** Round 1 runs locally via screen-share (Docker Compose or SQLite fallback). Public cloud deployment is deferred to the Build Sprint if shortlisted. Venue Wi-Fi can fail during the 24-hour offline round, so default `LLM_PROVIDER=none` and bundle local fonts/assets.
- **Credential hygiene:** Keep secrets in git-ignored `.env` files. Commit empty placeholder keys only in `.env.example`.
- **Cross-platform local setup:** Team laptops mix Windows (PowerShell) and Unix shells. Keep CI scripts and setup commands Python- or npm-driven without bash-only assumptions.

---

## 4. Approaches Considered

| Approach | Description | Tradeoff | Decision |
| --- | --- | --- | --- |
| **1. Contract-first monorepo with immutable attempts + pure replay** | Single repo `Rohank3/adaptgraph` with disjoint lane folders, `contracts/` specs, append-only `attempts` table, indexed `mastery_state` reads, and `engine/replay.py` for Sandbox simulations. | Requires upfront contracts, validators, and CI before parallel coding. Eliminates cross-lane conflicts, keeps single-command startup, and shows one unified commit graph to judges. | **Selected** |
| **2. Pure event-sourced monorepo** | Same repo layout, no mutable `mastery_state` table; every API read replays all learner attempts through BKT on demand. | Guarantees zero drift between history and state. Adds snapshot/caching complexity for M2 and slows timeline reads as cohorts scale. | Rejected |
| **3. Multi-repo split** | Separate repos for frontend, backend, and DS course data with versioned releases. | Isolates git histories. Triples CI and ruleset overhead, breaks atomic contract updates, complicates judge setup, and fragments commit evidence. | Rejected |

Approach 1 captures the main benefit of event sourcing (exact reproducibility and custom log replay in the Judge Sandbox) through an append-only `attempts` table and pure `engine/replay.py`, without forcing full event-sourcing infrastructure onto M2.

---

## 5. System Architecture and Stack

### Stack Change from Round 1 PPT
The Round 1 PPT lists `Next.js / React`. This MVP uses **Vite + React + TypeScript** instead. AdaptGraph is a client-rendered interactive dashboard talking to a FastAPI REST API, so Next.js SSR and App Router add hydration pitfalls (notably with Recharts and graph canvases), slower builds, and LLM hallucination errors across Next.js versions. Document this rationale in `README.md` and `docs/DECISIONS.md` for evaluators who read the Round 1 deck.

### Selected Stack
- **Frontend:** Vite 6, React 18+, TypeScript (strict mode), Tailwind CSS, React Router, TanStack Query (or clean fetch hooks), Recharts, `@xyflow/react` (interactive DAG), Zod (runtime boundary checks where helpful), Vitest + React Testing Library.
- **Backend API:** Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2.0, Alembic, Uvicorn, pytest, httpx, Ruff, mypy.
- **Adaptive Engine:** Pure Python 3.12 standard library only inside `backend/app/engine/` (zero FastAPI, SQLAlchemy, or network imports; enforced by CI).
- **Database:** PostgreSQL 16 (primary, via Docker Compose) with SQLite 3 dev fallback controlled by `DATABASE_URL`. Both run against identical SQLAlchemy models and Alembic migrations (`render_as_batch=True` for SQLite compatibility).
- **Optional LLM Adapter:** Provider-agnostic module (`backend/app/llm/`) controlled by `LLM_PROVIDER=none|gemini|openai`, defaulting to `none`.
- **Container & CI:** Docker Compose (`db`, `api`, `web`), GitHub Actions CI, GitHub Rulesets on `main`.

### Architecture Flow

```mermaid
flowchart LR
    U["Student or Judge Browser"] --> W["Vite + React SPA (TypeScript)"]
    W -->|"JSON REST (/api/v1)"| A["FastAPI Backend (Pydantic v2)"]
    A --> E["Adaptive Engine (Pure Python BKT + DAG)"]
    A --> L["Optional LLM Adapter (default: none)"]
    L -.->|"template fallback on error"| E
    A --> D["PostgreSQL 16 or SQLite Dev DB"]
    C["DS Course Pack (JSON + Schema)"] -->|"validated seed load"| D
    E -->|"facts payload only"| L
```

### Repository Layout (Disjoint Ownership Boundaries)

```text
adaptgraph/
├── .github/
│   ├── CODEOWNERS
│   ├── PULL_REQUEST_TEMPLATE.md
│   ├── ISSUE_TEMPLATE/
│   │   ├── task.yml
│   │   └── bug.yml
│   └── workflows/
│       ├── ci.yml
│       └── contract-check.yml
├── contracts/
│   ├── openapi.yaml                  # Generated from FastAPI; checked in CI
│   ├── course-pack.schema.json       # Validates data/courses/*
│   ├── cohort-log.schema.json        # Validates Sandbox JSON/CSV uploads
│   └── engine-interface.md           # Pure Python input/output signatures
├── backend/
│   ├── Dockerfile
│   ├── pyproject.toml
│   ├── alembic/
│   │   └── alembic.ini
│   ├── app/
│   │   ├── main.py                   # M1: app assembly, CORS, router wiring
│   │   ├── config.py                 # M1: Pydantic Settings from .env
│   │   ├── engine/                   # M3: PURE PYTHON ONLY (no DB/HTTP/LLM SDK)
│   │   │   ├── bkt.py
│   │   │   ├── dag.py
│   │   │   ├── diagnostic.py
│   │   │   ├── difficulty.py
│   │   │   ├── persistence.py
│   │   │   ├── rationales.py
│   │   │   ├── replay.py
│   │   │   └── simulator.py
│   │   ├── llm/                      # M1: optional phrasing adapter + cache
│   │   │   ├── base.py
│   │   │   ├── gemini.py
│   │   │   ├── openai.py
│   │   │   └── service.py
│   │   ├── db/                       # M2: engine/session, seed loader
│   │   ├── models/                   # M2: SQLAlchemy ORM models
│   │   ├── schemas/                  # M2: Pydantic request/response schemas
│   │   └── api/                      # M2: FastAPI routes under /api/v1
│   └── tests/
│       ├── engine/                   # M3: unit tests for pure engine
│       ├── api/                      # M2: route & DB tests (SQLite test DB)
│       └── eval/                     # M6: cohort benchmark & latency checks
├── frontend/
│   ├── Dockerfile
│   ├── package.json
│   ├── tsconfig.json
│   ├── src/
│   │   ├── api/                      # M4: generated/typed API client + hooks
│   │   ├── components/               # M4: shared UI primitives, layout, nav
│   │   ├── features/
│   │   │   ├── onboarding/           # M4
│   │   │   ├── diagnostic/           # M4
│   │   │   ├── practice/             # M4
│   │   │   ├── profile/              # M4
│   │   │   ├── graph/                # M5: interactive DS DAG canvas
│   │   │   ├── analytics/            # M5: Recharts timelines & CO breakdown
│   │   │   └── sandbox/              # M5: generalized cohort/log replay UI
│   │   └── App.tsx                   # M4: top-level route registration
│   └── tests/
├── data/
│   ├── courses/
│   │   └── ds/                       # M6: DS course pack
│   │       ├── course.json
│   │       ├── course_outcomes.json
│   │       ├── concepts.json
│   │       ├── edges.json
│   │       └── questions/
│   │           ├── prog_basics.json
│   │           └── ... (20 files, 1 per concept)
│   ├── fixtures/                     # M6: optional seed cohorts (Alice/Bob/Carol + random seeds)
│   └── scripts/
│       └── validate_course_pack.py   # M6: schema + DAG + answer validator
├── tests/
│   └── e2e/                          # M6: Playwright vertical-slice smoke tests
├── docs/
│   ├── DECISIONS.md
│   ├── TEAM.md
│   ├── EVALUATION.md
│   └── superpowers/specs/
├── docker-compose.yml
├── .env.example
├── .gitignore
├── AGENTS.md
├── CONTRIBUTING.md
├── SECURITY.md
├── THIRD_PARTY_NOTICES.md
└── README.md
```

---

## 6. Adaptive Engine and DS Course Pack

### 6.1 Bayesian Knowledge Tracing (`backend/app/engine/bkt.py`)
Each `(learner, concept)` carries a mastery probability $P(L_t) \in [0.01, 0.99]$. Default parameters (overridable in `course.json` or per Sandbox simulation run):
- $P(L_0) = 0.30$ (prior mastery)
- $P(T) = 0.10$ (learning transition probability per opportunity)
- $P(G) = 0.20$ (guess probability)
- $P(S) = 0.10$ (slip probability)

Update after an attempt:
- On correct answer:

$$P(L_t \mid \text{correct}) = \frac{P(L_t)(1 - P(S))}{P(L_t)(1 - P(S)) + (1 - P(L_t))P(G)}$$

- On wrong answer:

$$P(L_t \mid \text{wrong}) = \frac{P(L_t)P(S)}{P(L_t)P(S) + (1 - P(L_t))(1 - P(G))}$$

- Transition step:

$$P(L_{t+1}) = P(L_t \mid \text{obs}) + (1 - P(L_t \mid \text{obs})) \cdot P(T)$$

Clamp $P(L_{t+1})$ to $[0.01, 0.99]$. Difficulty optionally scales $P(G)$ and $P(S)$ conservatively in a documented config map (for example, `hard` lowers guess slightly, `easy` raises guess slightly) only when enabled; default parameters remain standard textbook BKT for transparent grading.

### 6.2 Full-Semester DS Concept DAG (20 Nodes, Strictly Tiered)
Every edge goes from a lower tier to a higher tier, guaranteeing acyclicity by construction while `validate_course_pack.py` verifies it algorithmically via Kahn's algorithm.

| Tier | `concept_id` | Title | Direct Prerequisites | Course Outcomes |
| --- | --- | --- | --- | --- |
| 0 | `prog_basics` | Programming Basics | None | CO1 |
| 1 | `loops_iteration` | Loops and Iteration | `prog_basics` | CO1 |
| 1 | `recursion` | Recursion | `prog_basics` | CO1, CO2 |
| 1 | `arrays_indexing` | Arrays and Indexing | `prog_basics` | CO1, CO2 |
| 1 | `strings` | Strings and Manipulation | `prog_basics` | CO2 |
| 2 | `complexity_basics` | Asymptotic Complexity | `loops_iteration` | CO1 |
| 2 | `linear_search` | Linear Search | `loops_iteration`, `arrays_indexing` | CO2 |
| 2 | `linked_lists` | Linked Lists | `arrays_indexing` | CO2, CO3 |
| 3 | `binary_search` | Binary Search | `linear_search`, `complexity_basics` | CO2 |
| 3 | `sorting_basics` | Basic Sorting (Bubble/Selection/Insertion) | `arrays_indexing`, `complexity_basics` | CO3 |
| 3 | `stacks_queues` | Stacks and Queues | `arrays_indexing`, `linked_lists` | CO3 |
| 3 | `hashing` | Hashing and Hash Tables | `arrays_indexing`, `complexity_basics` | CO4 |
| 4 | `sorting_advanced` | Divide-and-Conquer Sorting (Merge/Quick) | `sorting_basics`, `recursion`, `complexity_basics` | CO3 |
| 4 | `trees_binary` | Binary Trees and Traversals | `linked_lists`, `recursion` | CO4 |
| 5 | `bst` | Binary Search Trees | `trees_binary`, `binary_search` | CO4, CO5 |
| 5 | `heaps_priority_queues` | Heaps and Priority Queues | `trees_binary`, `arrays_indexing` | CO5 |
| 5 | `tries` | Tries (Prefix Trees) | `trees_binary`, `strings` | CO5 |
| 5 | `graphs_representations` | Graph Representations | `arrays_indexing`, `linked_lists`, `hashing` | CO6 |
| 6 | `avl_balanced_trees` | AVL and Balanced Trees | `bst` | CO5 |
| 6 | `graph_traversals_bfs_dfs` | Graph Traversals (BFS and DFS) | `graphs_representations`, `stacks_queues`, `recursion` | CO6 |

`CO1` covers foundations and complexity analysis; `CO2` covers linear structures and searching; `CO3` covers sorting, stacks, and queues; `CO4` covers hashing and tree structures; `CO5` covers ordered, heap, balanced, and prefix trees; `CO6` covers graph modeling and traversal.

Each concept owns one file (`data/courses/ds/questions/<concept_id>.json`) with **6 questions** (2 `easy`, 2 `medium`, 2 `hard`), yielding **120 graded questions** across the pack. Editing one topic never touches other topics, eliminating merge conflicts.

### 6.3 Question Formats and Deterministic Grading
All 120 questions use structured deterministic grading (no `eval()` or code runners):
- `mcq`: single-choice question (`options[]`, `correct_option_id`).
- `trace_output`: code snippet + exact normalized expected output string (`expected_answer`, `normalize: "trim_collapse_ws" | "exact_case_insensitive"`).
- `complexity`: asymptotic time/space answer (structured choice from canonical Big-O options, preventing `O(n log n)` vs `O(nlogn)` formatting false negatives).
- `fill_blank`: short numeric or identifier answer with optional accepted aliases array (`accepted_answers[]`).

Every question stores `prompt`, optional `code_snippet`, `code_language` (`"cpp17"` or `"c11"`, optional when no snippet is attached), `concept_id`, `difficulty`, `format`, `solution_explanation`, `tags[]`, and `co_ids[]`.

**Code-snippet convention (user decision):** All `code_snippet` and `trace_output` items use **C/C++** (matching Indian engineering DS labs: pointers, arrays, structs). `validate_course_pack.py` flags snippets missing `code_language`, and M6 authors snippets under strict determinism rules: explicit `int` division, 0-based indexing, explicit `NULL`/`nullptr`, no undefined behavior, no compiler-dependent evaluation order, and explicit `#include`/type context when relevant.

### 6.4 Diagnostic Modes (`backend/app/engine/diagnostic.py`)
- **`quick` (default, 12 questions):** stratified sample spanning Tiers 0 to 6 so a student finishes in ~4 to 6 minutes. Picks one `easy`/`medium` item per selected anchor concept across all branches (foundations, recursion, arrays, complexity, linked lists, stacks/queues, binary search, sorting, hashing, binary trees, heaps/BST, graphs). Unassessed concepts receive an `inferred` prior computed topologically (Tier 0 to Tier 6) as the unweighted mean of their direct prerequisites' current scores, falling back to `p_init = 0.30` when no direct prerequisite is observed (builder call: removes any cap at `p_init` so mastering prerequisites raises downstream priors instead of falsely flagging unassessed nodes as weak). When a learner later answers an `inferred` concept, `bkt_before` starts from `clamp(inferred_score, 0.10, 0.85)`. UI marks every concept explicitly as `Observed` or `Inferred`.
- **`full` (20 questions):** 1 question per concept across all 20 nodes so every concept starts `Observed`.
- **Skip, retake, and baseline semantics (builder call):**
  - Diagnostic items accept `skipped: true` ("I don't know"). A skipped item updates BKT using the wrong-answer rule with `p_guess = 0.0`, recording honest low signal without random-guess noise.
  - Retaking a diagnostic updates existing `mastery_state` forward from current scores while preserving all prior rows in the append-only `attempts` table.
  - Diagnostic answers initialize `target_difficulty` (`easy` if `< 0.50`, `medium` if `0.50-0.79`, `hard` if `>= 0.80`). They do not set `is_persistent_gap`, which requires repeated misses during `practice` or `reassess`.
  - In `/progress`, a learner's `pre` baseline per concept is their first recorded `bkt_after` on that concept, compared against the latest `bkt_after`.

### 6.5 Prerequisite Root-Gap Tracing (`backend/app/engine/dag.py`)
Define **root gap** explicitly as a weak concept (`mastery < MASTERY_THRESHOLD`, default `0.60`) with **no weak direct prerequisites** (builder call). Define **downstream gap** as a weak concept that has one or more weak ancestors, attaching its traced `root_gaps[]`.

Rank candidate recommended concepts in `GET /learnpath` deterministically (builder call):
1. Bucket priority: (a) observed root gaps (`< 0.60`), (b) observed downstream gaps (`< 0.60`), (c) inferred weak concepts (`< 0.60`), (d) developing concepts (`0.60-0.79`) so learners retain a clear path to mastery once weak gaps close.
2. Within the same bucket: lowest tier first, then lowest mastery score first, then highest downstream fan-out count first, then lexicographic `concept_id` tie-break.

Exclude mastered concepts (`mastery >= 0.80`, observed) from recommendation queues. Return an empty queue with status `"all_mastered"` only when all 20 concepts are observed at `>= 0.80`. Return top `N` (default 5) next concepts with their prerequisite chain, CO tags, and suggested difficulty.

### 6.6 Difficulty Rules, Persistence Flag, and `reassess` Mode
- **Difficulty adjustment (`difficulty.py`):** 3 consecutive correct non-repeat answers on a concept promote `target_difficulty` (`easy -> medium -> hard`); 2 consecutive wrong answers demote `target_difficulty` (`hard -> medium -> easy`) and trigger a prerequisite revisit recommendation when any direct prerequisite sits below `0.60`.
- **Persistence detection (`persistence.py`):** Set `is_persistent_gap = true` when a concept has `>= 2` incorrect `practice`/`reassess` attempts in the last 5 `practice`/`reassess` attempts (or `>= 2` consecutive misses). Attach cited evidence: `attempt_ids[]`, `recent_accuracy`, `streak_wrong`, and `weak_prereqs[]`. **Auto-clear rule (builder call):** clear `is_persistent_gap` once `mastery_score >= 0.80` or the learner answers 3 consecutive non-repeat items correctly (or 2 consecutive `reassess` items correctly), while retaining raw `recent_misses_last_5` in history.
- **`reassess` mode and 6-question pool exhaustion (builder call):** Clicking "Reassess" serves 1 unseen (or least-recently-seen) `medium` item (falling back to nearest difficulty) tagged `attempts.mode = "reassess"`. For `practice/next`, serve unseen items at `target_difficulty` first, then unseen items at adjacent difficulty, and only repeat the least-recently-seen item once all 6 items are exhausted. Return `is_repeat: true` on repeats so the UI renders a "Review repeat" badge; repeated items still update BKT transparently but do not advance the 3-correct promotion streak.

### 6.7 Deterministic Rationales and Optional LLM Adapter
`engine/rationales.py` generates a plain, evidence-backed rationale string from structured facts (`concept_title`, `mastery_pct`, `recent_correct`, `recent_total`, `weak_prereqs`, `is_persistent_gap`, `co_ids`).

`backend/app/llm/service.py` accepts that facts dict and the template string:
- When `LLM_PROVIDER=none` (default), it returns the template string with `source: "template"` instantly.
- When `LLM_PROVIDER=gemini` or `openai` and the corresponding env key is configured, it requests a 1 to 2 sentence phrasing rewrite under a strict timeout (`5s`), checks that the response keeps key numeric facts intact (regex verification against mastery percentages / accuracy counts) and stays under length limits, caches responses in memory by SHA-256 hash of the facts payload, and falls back immediately to the template string on any error, timeout, or guardrail failure.

### 6.8 Generalized Replay Engine (`backend/app/engine/replay.py`)
`replay_attempts(course_dag, attempts, bkt_params, mastery_threshold)` executes the exact same BKT, difficulty, persistence, DAG gap tracer, and rationale functions on any list of attempts (`{learner_id?, concept_id, difficulty, is_correct, skipped?, timestamp?}`) without touching database rows. When input rows omit `learner_id` or share one value, it returns a single-learner trace; when multiple `learner_id` values appear, `replay_cohort(...)` groups by `learner_id` and returns per-learner traces plus aggregate cohort statistics (builder call). This single module powers:
- Judge Sandbox uploaded JSON/CSV attempt logs (single learner or multi-learner cohort).
- Static-ground-truth synthetic learner evaluations (custom mastery vectors or randomized Monte Carlo profiles; user decision: `true_mastery` stays static so evaluations measure gap-detection accuracy honestly without fabricated learning-gain deltas).
- Optional Alice/Bob/Carol sanity fixtures.
- M6's automated evaluation suite (`backend/tests/eval/`).

---

## 7. Data Model and REST API Contracts

### Database Tables (`backend/app/models/`)
- `courses`: `id`, `slug`, `title`, `version`, `config_json` (default BKT params, thresholds).
- `course_outcomes`: `id`, `course_id`, `code` (`CO1`..`CO6`), `description`.
- `concepts`: `id`, `course_id`, `slug`, `title`, `description`, `tier`, `study_note_md`, `co_ids_json`.
- `prerequisites`: `concept_id`, `prereq_id` (composite PK, check `concept_id != prereq_id`).
- `questions`: `id`, `course_id`, `concept_id`, `difficulty`, `format`, `prompt`, `code_snippet`, `options_json`, `answer_key_json`, `solution_explanation`, `co_ids_json`, `tags_json`.
- `learners`: `id` (UUID), `name`, `email`, `target_date`, `course_id`, `session_token_hash`, `created_at`.
- `attempts` (**append-only**): `id`, `learner_id`, `question_id`, `concept_id`, `mode` (`diagnostic_quick` | `diagnostic_full` | `practice` | `reassess`), `submitted_answer_json`, `is_correct`, `difficulty`, `bkt_before`, `bkt_after`, `created_at`.
- `mastery_state`: `(learner_id, concept_id)` PK, `mastery_score`, `status` (`unseen` | `inferred` | `observed`), `target_difficulty`, `consecutive_correct`, `consecutive_wrong`, `is_persistent_gap`, `attempt_count`, `updated_at`.
- `recommendations`: `id`, `learner_id`, `ranked_concepts_json`, `rationale_text`, `rationale_source` (`template` | `llm`), `facts_json`, `created_at`.
- `sandbox_runs`: optional saved simulation summaries (`id`, `label`, `params_json`, `summary_json`, `created_at`) kept completely separate from `learners`, `attempts`, and `mastery_state`.

### REST API Endpoints (`/api/v1`)
- `GET /health`: liveness, DB connectivity, active `LLM_PROVIDER` (`none|gemini|openai`, never exposes keys).
- `GET /courses/{slug}`: course metadata, CO definitions, default BKT config.
- `GET /courses/{slug}/graph`: nodes (with tiers and CO tags) and directed edges for DAG visualization.
- `POST /learners`: create passwordless learner profile (`name`, `email`, `course_slug`, `target_date`); returns learner record + server-issued opaque `session_token` (stored hashed in DB).
- `GET /learners/{learner_id}/profile`: mastery map (`mastery_score`, `status`, `is_persistent_gap`, `target_difficulty`), recent attempts, and CO readiness summary (`CO Readiness` averages **observed** concepts only and exposes `coverage: observed/total`, builder call). Requires matching `X-Learner-Token`.
- `GET /learners/{learner_id}/diagnostic?mode=quick|full`: returns stratified (12) or full (20) questions without answer keys.
- `POST /learners/{learner_id}/diagnostic`: submits answers (each accepts `answer` or `skipped: true`), grades deterministically, logs append-only `attempts`, updates `mastery_state` (including topological `inferred` priors in `quick` mode), initializes `target_difficulty`, generates initial learning path.
- `GET /learners/{learner_id}/practice/next?concept_slug=...&mode=practice|reassess`: serves next unseen (or least-recently-seen) question at `target_difficulty` (`medium` for `reassess`), returning `is_repeat: bool`.
- `POST /learners/{learner_id}/assess/answer`: grades single `practice` or `reassess` submission, updates BKT/streak/persistence (skipping promotion streak increment when `is_repeat`), returns feedback, solution explanation, `bkt_before -> bkt_after`, updated flags, and refreshed recommendation when status shifts.
- `GET /learners/{learner_id}/learnpath`: current ranked prerequisite-aware learning path, `root_gaps[]` vs `downstream_gaps[]`, CO tags, and rationale (`template` or `llm`).
- `GET /learners/{learner_id}/progress`: mastery history series derived from `attempts.bkt_after`, accuracy per CO, attempts count, and observed `pre` (first `bkt_after`) vs `latest` delta metrics.
- `GET /sandbox/presets`: lists optional fixture presets (Alice, Bob, Carol, balanced, and novice profiles). Alice, Bob, and Carol exist strictly here rather than as seeded `learners` rows (builder call).
- `POST /sandbox/questions`: returns questions without answer keys for a chosen list of `concept_slug` values (builder call: backs Sandbox Tab 3 without mutating learner tables or leaking keys).
- `POST /sandbox/grade`: statelessly grades submitted answers for Tab 3, runs `replay_attempts`, and returns feedback, `bkt_before -> bkt_after`, and DAG state diff without writing to `learners`, `attempts`, or `mastery_state` (builder call).
- `POST /sandbox/replay`: accepts JSON payload or CSV upload (`multipart/form-data`, capped at 1 MB and 5,000 rows, optional `learner_id` column for multi-learner cohorts) + optional BKT/threshold overrides; returns single trace or per-learner traces + aggregate summary without mutating learner tables.
- `POST /sandbox/simulate`: accepts arbitrary custom static `true_mastery` vector `{concept_slug: float}` + attempts per concept (or preset ID) + optional random seed; generates synthetic Bernoulli responses with guess/slip noise, runs `replay_attempts`, and returns gap-detection precision/recall/F1 (no fabricated learning-gain deltas).

Note on learner identity & switcher (builder call): `learners.email` is non-unique so repeated demo emails never fail. There is no public `GET /learners` listing; the browser persists `{learner_id, name, session_token}` pairs created in that browser via `localStorage` for switching. `session_token` uses `secrets.token_urlsafe(32)`, stored as SHA-256 hash.

---

## 8. Frontend Views and UX Standards

Flat top navigation with 6 routes:
1. **Dashboard (`/`)**: Learner switcher / onboarding form if no session, summary cards (Observed vs Inferred count, Persistent Gaps, CO Readiness), Recharts mastery bar chart, and "Your Learning Path" cards with "Start Next Topic" actions.
2. **Diagnostic (`/diagnostic`)**: Toggle between Quick (12 questions, ~5 min) and Full (20 questions), step progress indicator, question renderer supporting all 4 formats, submit confirmation, redirect to Dashboard + highlighted weak roots.
3. **Practice (`/practice/:conceptSlug?`)**: Concept study note card, difficulty badge (`easy|medium|hard`), persistent-gap banner with cited evidence when active, interactive question card, immediate deterministic grading with step-by-step explanation and live mastery delta (`0.32 -> 0.58`), plus "Reassess" trigger.
4. **Concept Map (`/map`)**: Interactive `@xyflow/react` DAG showing all 20 concepts laid out cleanly by tier (0 to 6). Node color reflects mastery state (`Mastered >= 0.80`, `Developing 0.60-0.79`, `Weak/Gap < 0.60`, `Root Gap Flagged`, `Inferred`, `Unseen`). Clicking a node opens a side drawer showing prerequisites, downstream unlocked concepts, CO tags, accuracy, and rationale.
5. **Progress (`/progress`)**: Recharts mastery-over-time line chart (selectable concepts), Course Outcome (`CO1` to `CO6`) attainment bars, attempts timeline, and honest pre/post comparison stats.
6. **Sandbox (`/sandbox`)**: Generalized evaluation workspace with 3 tabs:
   - *Custom Attempt Log:* paste JSON or upload CSV (`cohort-log.schema.json`), tweak BKT parameters (`p_init`, `p_transit`, `p_guess`, `p_slip`, `mastery_threshold`), run replay, inspect step-by-step trace and DAG impact.
   - *Custom Learner Simulator:* adjust static true mastery sliders for any DS concept (or load optional preset Alice/Bob/Carol), generate synthetic assessment runs with configurable guess/slip noise, and inspect gap-detection precision, recall, and F1 (no modeled learning-gain claim).
   - *Live Scenario Builder:* pick any subset of DS concepts, answer live questions in an isolated session, inspect immediate BKT math breakdown.

UI quality requirements:
- Loading skeletons, empty states, actionable error states, and an API-unreachable banner.
- Keyboard-accessible controls with visible `:focus-visible` outlines and sufficient color contrast.
- Responsive layouts down to 360px with zero horizontal page overflow (DAG canvas pans/zooms inside its own bounded container).
- Visual badges explicitly separate `Observed` vs `Inferred` mastery and `Template` vs `LLM-phrased` rationales.

---

## 9. Team Roles, Ownership, and Delivery Roadmap

### 6-Lane Parallel Split

| Slot | Role | Owned Paths | Primary Deliverables | Consumes / Produces |
| --- | --- | --- | --- | --- |
| **M1** (`Rohank3`) | Lead, Architect, DevOps & LLM Adapter | `.github/`, `contracts/`, `docker-compose.yml`, `.env.example`, `backend/app/main.py`, `backend/app/config.py`, `backend/app/llm/`, root docs (`README.md`, `AGENTS.md`, `CONTRIBUTING.md`, `SECURITY.md`, `THIRD_PARTY_NOTICES.md`) | Repo scaffold, branch protection rulesets, CI checks, Docker Compose, OpenAPI sync, `llm` adapter + cache, PR review & merge coordination | Locks `contracts/` and CI; integrates all lanes |
| **M2** | Backend API & Database Engineer | `backend/app/db/`, `backend/app/models/`, `backend/app/schemas/`, `backend/app/api/`, `backend/alembic/`, `backend/tests/api/` | SQLAlchemy models, Alembic migrations (Postgres + SQLite), idempotent DS seed loader, all `/api/v1` endpoints, CSV/JSON upload validation, API tests | Consumes `engine/` functions and `data/courses/ds/`; produces `contracts/openapi.yaml` |
| **M3** | Adaptive Engine Engineer | `backend/app/engine/`, `backend/tests/engine/` | Pure Python BKT updater, DAG root-gap tracer, stratified diagnostic selector, difficulty & persistence rules, rationale templates, `replay.py`, `simulator.py`, unit tests | Follows `contracts/engine-interface.md`; zero DB/HTTP imports |
| **M4** | Frontend Core & Learner Flow Engineer | `frontend/src/api/`, `frontend/src/components/`, `frontend/src/features/{onboarding,diagnostic,practice,profile}/`, `frontend/src/App.tsx` | Typed API client, shared layout/nav/design tokens, Onboarding, Quick/Full Diagnostic, Practice workspace, Dashboard profile & learning path | Consumes `contracts/openapi.yaml` (uses typed mock adapter until M2 lands) |
| **M5** | Frontend Visualization & Sandbox Engineer | `frontend/src/features/{graph,analytics,sandbox}/` | Interactive 20-node `@xyflow/react` DAG + node inspector drawer, Recharts progress & CO attainment views, generalized JSON/CSV/slider Sandbox UI | Consumes `/courses/ds/graph`, `/progress`, `/sandbox/*` contracts |
| **M6** | DS Content, Validation & QA Engineer | `data/courses/ds/`, `data/fixtures/`, `data/scripts/validate_course_pack.py`, `backend/tests/eval/`, `tests/e2e/` | 20 concepts, DAG edges, CO1–CO6 map, 120 validated questions + study notes, optional Alice/Bob/Carol fixtures, validator CLI, Monte Carlo eval script, Playwright smoke tests, `docs/EVALUATION.md`, demo script | Produces validated DS pack conforming to `contracts/course-pack.schema.json` |

### Timeline Aligned to TechFiesta'27
- **Dec 25 (Day 0: Bootstrap, M1):** Create `Rohank3/adaptgraph`, push scaffold, `contracts/`, `AGENTS.md`, `README.md`, CI workflows, `.github/CODEOWNERS`, and rulesets.
- **Dec 26–27 (Phase 1: Foundation):** M3 finishes pure `bkt.py` + `dag.py` + unit tests; M2 lands DB models, Alembic migration, seed loader stub; M6 finalizes `concepts.json`, `edges.json`, `course_outcomes.json`, validator CLI, and first 36 questions (Tiers 0–2); M4 builds app shell + typed client + mock layer; M5 builds `@xyflow/react` DAG shell against fixture graph.
- **Dec 28–30 (Phase 2: Vertical Slice Checkpoint):** Integrate `create learner -> quick diagnostic -> BKT update -> DAG gap trace -> Dashboard`. M6 completes remaining 84 questions (120 total) with validator passing in CI. Merge early and verify end-to-end on both SQLite and Docker Postgres.
- **Dec 31–Jan 3 (Phase 3: Adaptive Loop & Sandbox):** Wire Practice workspace, difficulty/persistence flags, Progress charts, CO attainment, and all 3 Sandbox tabs (`replay`, `simulate`, live scenario). Wire optional `llm` adapter with `none` default + fallback test.
- **Jan 4–Jan 7 (Phase 4: Evaluation & Hardening):** M6 runs Monte Carlo benchmark + Playwright smoke suite + latency check (`P95 < 500ms`), publishes `docs/EVALUATION.md` with honest failure cases. Bug bash across all 6 lanes, 360px responsive pass, offline run verification.
- **Jan 8–Jan 10 (Phase 5: Round 1 Demo Freeze):** Freeze `main`, tag `v0.1.0-round1`, rehearse 10-minute pitch + 5-minute Q&A using real live app and custom Sandbox input.
- **Jan 20–Feb 19 (Build Sprint, if shortlisted):** Address judge feedback, optionally add Phase 2 backlog items (second course pack, faculty heatmap, `pgvector` similarity lookup) via scoped issues.
- **Feb 20–21 (Grand Finale, PICT Pune):** Run final offline verification checklist (local Docker image pre-pulled, SQLite backup ready, `LLM_PROVIDER=none` fallback verified).

---

## 10. GitHub Workflow, Guardrails, and Anti-Slop Rules

### Anti-Collision Workflow
1. **Branch naming:** `<type>/<lane>-<short-slug>`, e.g., `feat/m3-bkt-core`, `feat/m5-dag-drawer`, `data/m6-heaps-questions`, `fix/m2-sqlite-batch`.
2. **Contract freeze:** Any edit to `contracts/` requires a dedicated small PR approved by M1 (and ping to affected consumers M2/M4/M5) before implementation PRs depend on it.
3. **One topic per JSON file:** Splitting `questions/` into 20 files keeps M6 and reviewers from clashing on large JSON diffs.
4. **No cross-lane edits:** Teammates edit only their owned paths. Cross-lane fixes go into separate small PRs tagged with the owning lane.
5. **Squash merge and linear history:** Keeps `main` clean and revertible. Delete merged branches automatically.
6. **Conventional Commits:** `feat(engine): ...`, `fix(api): ...`, `data(ds): ...`, `test(eval): ...`, `docs: ...`.

### GitHub Ruleset on `main`
Because `Rohank3/adaptgraph` is public, GitHub enforces server-side rulesets on the Free tier:
- Require pull request before merging (`main` blocks direct pushes).
- Require status checks to pass before merging (`backend-ci`, `engine-purity`, `course-pack-check`, `frontend-ci`, `openapi-drift`, `secret-scan`).
- Block force pushes and branch deletion.
- Dismiss stale pull request approvals on new commits.
- **Bootstrap staging:** Start with `required_approving_review_count: 0` while only `Rohank3` has joined so M1 can land bootstrap PRs cleanly; flip to `1` approval + `require_code_owner_review: true` once M2–M6 accept collaborator invites (documented in `docs/TEAM.md`).

### CI Workflows (`.github/workflows/`)
- **`backend-ci`:** Python 3.12, `ruff check`, `mypy app`, `pytest backend/tests/engine backend/tests/api` (runs on SQLite in-memory/temp file, fast and zero-service).
- **`engine-purity`:** AST/import check verifying no file under `backend/app/engine/` imports `fastapi`, `sqlalchemy`, `httpx`, `requests`, `openai`, `google`, `os.environ`, or `dotenv`.
- **`course-pack-check`:** Runs `python data/scripts/validate_course_pack.py`: validates every JSON file against `contracts/course-pack.schema.json`, checks DAG acyclicity (Kahn's algorithm), verifies unique IDs, verifies every concept has `>= 6` questions (2 easy, 2 medium, 2 hard), checks every `correct_option_id` exists in `options[]`, verifies CO references exist, and verifies no orphan concepts or broken prerequisites.
- **`frontend-ci`:** Node 20+, `npm ci`, `npm run lint`, `npm run typecheck` (`tsc --noEmit`), `npm test`, `npm run build`.
- **`openapi-drift`:** Generates OpenAPI JSON from FastAPI (`python -m backend.scripts.export_openapi`) and fails if it differs from `contracts/openapi.yaml`.
- **`secret-scan`:** Scans tracked diff/files for common API key prefixes and accidental `.env` commits.

### `AGENTS.md` (LLM Guardrails for All 6 Members)
Every teammate using coding assistants points their tool at `AGENTS.md`, which specifies:
- Which lane maps to which directories (and asks the agent to refuse editing outside the user's lane without explicit approval).
- Contract-first rules (never alter `/api/v1` response shapes or `data/courses/ds/` schema without updating `contracts/` first).
- Pure engine rule (`backend/app/engine/` uses stdlib only).
- Mandatory pre-PR checks with exact PowerShell/POSIX commands.
- Anti-slop rules for docs, comments, PR descriptions, and UI copy (no placeholder `// TODO`, no mock fallbacks hiding broken APIs, no hardcoded Alice/Bob/Carol branches, no filler prose or em-dash-heavy AI phrasing).
- Security rules (no hardcoded keys, no `eval()`, strict Pydantic/TS types).

### Anti-Slop Standards for GitHub Files
Apply `stop-slop` principles across `README.md`, `CONTRIBUTING.md`, `AGENTS.md`, `docs/*.md`, and PR templates:
- State technical facts plainly with active voice.
- Skip hype adjectives ("revolutionary", "seamless", "cutting-edge", "empowering"), marketing taglines, emojis cluttering headings, and filler openers.
- Name real commands, file paths, limits, and known failure cases.
- Include honest citations in `THIRD_PARTY_NOTICES.md` and academic references (Corbett & Anderson 1995; Doignon & Falmagne 1999; Piech et al. 2015).

---

## 11. Testing, Evaluation, and Known Limitations

### Verification Gates
- **Engine unit tests (`backend/tests/engine/`):** BKT edge clamping, monotonic updates, guess/slip sensitivity, DAG cycle rejection, deterministic tie-breaking, stratified diagnostic coverage, 3-right/2-wrong transitions, persistence flag windowing, template rationale citation checks, replay determinism.
- **API tests (`backend/tests/api/`):** Full vertical slice (`POST /learners -> GET /diagnostic -> POST /diagnostic -> GET /learnpath -> POST /assess/answer -> GET /progress`), cross-learner token rejection (403/401), oversized Sandbox CSV rejection (413/400), malformed upload error details, LLM fallback when provider errors or times out.
- **Generalized evaluation benchmark (`backend/tests/eval/benchmark.py`):** Simulates N=100 randomized synthetic learners with **static** `true_mastery` vectors across all 20 concepts (controlled slip/guess noise) plus Alice, Bob, and Carol sanity fixtures. Reports:
  - Weak-concept detection precision, recall, and F1 against all ground-truth weak concepts (`true_mastery < 0.60`).
  - Root-gap detection precision, recall, and F1 against ground-truth root weak concepts (weak concepts with zero weak direct prerequisites).
  - Recommendation DAG validity rate (must equal 100%).
  - P50 and P95 API latency on core endpoints (target P95 `< 500ms` locally).
  - Note: synthetic benchmarks do not report artificial pre/post learning-gain deltas; real `pre -> latest` BKT delta tracking operates on live learner attempts inside `/progress`.
- **E2E smoke test (`tests/e2e/`):** Playwright run covering onboarding, Quick Diagnostic completion, DAG node click, one Practice answer updating mastery, and one Sandbox JSON upload replay.

### Documented Limitations (Reported Honestly to Judges)
- Synthetic benchmarks test algorithmic correctness and plumbing rather than real classroom learning gains.
- Prerequisite edges and difficulty tags reflect curriculum author judgment; mistagged items can degrade adaptation.
- Repeated random guessing or cheating falls outside EE-01 scope (addressed under EE-03) and adds noise to BKT estimates.
- **LLM phrasing availability:** Optional LLM phrasing improves tone only and may introduce latency when enabled online; `LLM_PROVIDER=none` stays the reliable offline baseline.
- **Round 1 demo scope:** Runs locally via screen-share (Docker Compose or SQLite fallback); public cloud hosting, HTTPS termination, rate limiting, and cloud DB cleanup are deferred until shortlisted for the Build Sprint.
- **6-item per-concept question bank:** Active learners practicing a single concept can exhaust unseen items at a difficulty tier; repeated items display a review badge and do not increment promotion streaks.

---

## 12. Left to the Builder

These minor details do not alter architecture or scope and can be finalized during implementation:
- Visual theme palette, font choices, and spacing tokens (following clean high-contrast responsive dashboard design).
- Exact DAG auto-layout algorithm (`dagre` vs deterministic tier-grid coordinates computed from `concept.tier`).
- Exact CSV column aliases accepted alongside the canonical `concept_id,difficulty,is_correct,timestamp` headers in the Sandbox importer.
- Specific Gemini/OpenAI model ID defaults loaded from `LLM_MODEL` env variable.
- Specific Alembic initial migration revision ID and Docker Compose internal bridge subnet defaults.
