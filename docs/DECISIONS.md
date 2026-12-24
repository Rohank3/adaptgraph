# Architecture Decision Records

Concise record of choices that changed from the Round 1 PPT (`AdaptGraph_EE01_TechFiesta27.pptx`) or `EE_1.docx`, plus key MVP tradeoffs.

## ADR-001: Vite + React + TypeScript instead of Next.js
- **Status:** Accepted (2026-12-25)
- **Context:** The Round 1 PPT lists `Next.js / React`. AdaptGraph is a client-rendered dashboard backed by a FastAPI API.
- **Decision:** Use Vite 6 + React + strict TypeScript.
- **Consequences:** Faster dev/build times, zero SSR hydration mismatches with Recharts and `@xyflow/react`, and fewer version-mismatch errors when teammates use LLMs. No SEO or server rendering needed for an authenticated/local dashboard.

## ADR-002: Contract-First Monorepo with Append-Only Attempts + Pure Replay
- **Status:** Accepted (2026-12-25)
- **Context:** Six students work simultaneously, and the Judge Sandbox must replay arbitrary uploaded logs without touching production learner state.
- **Decision:** Keep one monorepo (`Rohank3/adaptgraph`) with disjoint lane directories, an append-only `attempts` table, indexed `mastery_state` rows for fast reads, and a pure Python `engine/replay.py` module.
- **Consequences:** One `docker compose up`, atomic contract changes when needed, one cohesive commit history for TechFiesta judges, and deterministic replay without full event-sourcing complexity.

## ADR-003: PostgreSQL 16 (Docker) with SQLite Dev Fallback
- **Status:** Accepted (2026-12-25)
- **Context:** Teammates use mixed Windows/macOS laptops, and PICT Finale runs offline.
- **Decision:** Support PostgreSQL 16 in Docker Compose and SQLite 3 locally via `DATABASE_URL` with Alembic `render_as_batch=True`.
- **Consequences:** Fast CI tests without spinning up Postgres containers, reliable offline demo backup, and full Postgres parity for Docker runs.

## ADR-004: Provider-Agnostic Optional LLM Adapter Defaulting to `none`
- **Status:** Accepted (2026-12-25)
- **Context:** Paid API keys, latency, and venue Wi-Fi outages can break live demos; deterministic scoring is a core differentiator.
- **Decision:** Default `LLM_PROVIDER=none`. Optional `gemini` and `openai` providers accept `RationaleFacts` only, cache responses by SHA-256 hash, check that numeric facts persist in the output, and fall back to template text on any failure.
- **Consequences:** Zero external dependencies for core functionality and zero risk of LLM-altered scores.

## ADR-005: C/C++ for DS Code Snippets and Deterministic Grading
- **Status:** Accepted (2026-12-25)
- **Context:** Indian engineering DS labs teach arrays, pointers, linked lists, trees, and graphs in C/C++.
- **Decision:** Author all `code_snippet` and `trace_output` items in C11 or C++17 (tagged via `code_language`), graded deterministically without backend code-execution containers.
- **Consequences:** Familiar syntax for evaluators and students; strict snippet rules required to avoid undefined behavior.

## ADR-006: Static `true_mastery` in Synthetic Benchmarks
- **Status:** Accepted (2026-12-25)
- **Context:** Simulating learning gains with invented transition rates creates circular evidence.
- **Decision:** Hold `true_mastery` static in `simulator.py` and `benchmark.py`. Report weak-concept and root-gap precision, recall, F1, and DAG validity (100% invariant). Real learners still see `pre -> latest` BKT deltas in `/progress`.
- **Consequences:** Honest evaluation numbers defensible during Q&A.

## ADR-007: Passwordless UUID Profiles and Local-Only Round 1
- **Status:** Accepted (2026-12-25)
- **Context:** Round 1 runs via screen-share (Dec 26 to Jan 10). Heavy password auth and cloud deployment add work unrelated to adaptive learning.
- **Decision:** Use passwordless learner profiles with server-issued opaque tokens (`X-Learner-Token`, SHA-256 hashed at rest), non-unique emails, and `localStorage` switching. Defer public hosting, `pgvector`, faculty analytics, and extra subjects to Phase 2.
- **Consequences:** Low-friction demos for judges and zero cloud security surface before shortlist.

## ADR-008: Topological `inferred` Priors and `is_persistent_gap` Auto-Clear
- **Status:** Accepted (2026-12-25)
- **Context:** Builder review flagged that capping `inferred` priors at `p_init=0.30` marks unassessed concepts weak even when prerequisites are mastered, and keeping `is_persistent_gap` strictly on a 5-attempt window allows a `Mastered` node to display a persistent-gap warning.
- **Decision:** Compute `inferred` priors topologically as the mean of direct prerequisites' current scores (fallback `0.30`, clamped to `[0.10, 0.85]` on first direct answer) and exclude inferred nodes from `CO Readiness` averages. Auto-clear `is_persistent_gap` at `mastery >= 0.80`, after 3 consecutive non-repeat correct answers, or after 2 consecutive correct `reassess` answers.
- **Consequences:** Consistent UI states and honest separation of observed vs inferred readiness.
