# AGENTS.md

Instructions for AI coding assistants used by team `Low_Cortisol` on `Rohank3/adaptgraph`. Follow these rules before editing any file.

## 1. Confirm Your Lane First

Ask the human which lane (`M1` to `M6`) they own before modifying code. Touch only files inside that lane:

- **M1 (Lead, DevOps, LLM - `@Rohank3`):** `.github/`, `contracts/`, `docker-compose.yml`, `.env.example`, `backend/app/main.py`, `backend/app/config.py`, `backend/app/llm/`, `backend/scripts/`, root docs (`README.md`, `AGENTS.md`, `CONTRIBUTING.md`, `SECURITY.md`, `THIRD_PARTY_NOTICES.md`, `docs/DECISIONS.md`, `docs/TEAM.md`).
- **M2 (Backend & DB - `@Arnavisnotsane`):** `backend/app/db/`, `backend/app/models/`, `backend/app/schemas/`, `backend/app/api/`, `backend/alembic/`, `backend/tests/api/`.
- **M3 (Adaptive Engine - `@MayankSingh-07`):** `backend/app/engine/`, `backend/tests/engine/`.
- **M4 (Frontend Core - `@nilanjanchavan`):** `frontend/src/api/`, `frontend/src/components/`, `frontend/src/features/{onboarding,diagnostic,practice,profile}/`, `frontend/src/App.tsx`.
- **M5 (Frontend Graph, Analytics, Sandbox - `@saksham3100`):** `frontend/src/features/{graph,analytics,sandbox}/`.
- **M6 (DS Pack & QA - `@anujparwal`):** `data/courses/ds/`, `data/fixtures/`, `data/scripts/`, `backend/tests/eval/`, `tests/e2e/`, `docs/EVALUATION.md`.

If a task requires changes inside another lane's directory, stop immediately. Do not edit those files. Draft a **Cross-Lane Request** issue body following `.github/ISSUE_TEMPLATE/cross-lane-request.yml` targeting that lane's owner (exact files, requested change, blocking status, and acceptance criteria), and ask the human to submit it on GitHub before proceeding with dependent work (or continue with typed mocks against `contracts/`).

## 2. Read Contracts Before Coding

- API routes and payloads: `contracts/api-contract.md` and `contracts/openapi.yaml`.
- Pure engine dataclasses and signatures: `contracts/engine-interface.md`.
- DS pack schema: `contracts/course-pack.schema.json`.
- Sandbox upload schema: `contracts/cohort-log.schema.json`.
- Design decisions: `docs/superpowers/specs/2026-12-25-adaptgraph-mvp-design.md`.

Never change a field name, route path, status code, or schema property inside an implementation PR. Request a dedicated `contract:` PR approved by M1 first.

## 3. Hard Architecture Rules

- **Pure engine:** Code under `backend/app/engine/` may import Python standard library modules only. Do not import `fastapi`, `sqlalchemy`, `httpx`, `requests`, `openai`, `google`, `dotenv`, or access `os.environ`. CI enforces this via `backend/scripts/check_engine_purity.py`.
- **LLM boundary:** LLMs rewrite phrasing from `RationaleFacts` only. Do not let an LLM compute mastery scores, pick difficulty levels, rank concepts, or grade answers. Default `LLM_PROVIDER` to `none` and preserve automatic template fallback.
- **No hardcoded demo personas:** Alice, Bob, and Carol live in `/sandbox/presets` and `data/fixtures/` only. Never branch UI or backend logic on learner names.
- **Static evaluation only:** `simulator.py` and `benchmark.py` hold `true_mastery` static. Do not fabricate synthetic learning-gain deltas.
- **C/C++ question snippets:** All `code_snippet` and `trace_output` items in `data/courses/ds/questions/` must set `code_language` to `"cpp17"` or `"c11"`. Avoid undefined behavior, uninitialized variables, and compiler-dependent evaluation order.
- **Append-only attempts:** Never mutate or delete rows in `attempts` during normal learner flows or diagnostic retakes.
- **One JSON file per concept:** Add questions under `data/courses/ds/questions/<concept_id>.json`. Do not combine all 120 questions into one file.
- **Strict typing:** Use type hints on Python code (must pass `mypy app`) and strict TypeScript on frontend code (`tsc --noEmit`, no `any`).

## 4. Security and Hygiene

- Never commit `.env` files, API keys, tokens, or passwords.
- Never use `eval()`, `exec()`, shell string interpolation, or raw concatenated SQL.
- Cap Sandbox JSON/CSV uploads at 1 MB and 5,000 rows.
- Escape or render untrusted text via React JSX; avoid `dangerouslySetInnerHTML`.
- Never leave placeholder comments (`// TODO`, `# FIXME`), unimplemented stubs masquerading as finished features, or silent mock fallbacks when an API call fails.

## 5. Prose and Anti-Slop Rules

Apply these rules to comments, docs, UI copy, commit messages, and PR bodies:

- Use active voice and state concrete facts.
- Skip hype adjectives (revolutionary, seamless, cutting-edge, powerful, robust, game-changing).
- Avoid em dashes; use commas, colons, parentheses, or periods.
- Avoid filler openers ("Here's what", "In today's", "It's worth noting") and binary contrasts ("Not X, it's Y").
- Keep commit messages in Conventional Commit format (`feat(engine): add BKT posterior update`).

## 6. Checks Required Before Opening a PR

Run only the suites relevant to your changes (or all before final integration):

```powershell
python data/scripts/validate_course_pack.py data/courses/ds
python backend/scripts/check_engine_purity.py
python backend/scripts/check_secrets.py
python backend/scripts/export_openapi.py --check
cd backend; ruff check app tests scripts; mypy app; pytest; cd ..
cd frontend; npm run lint; npm run typecheck; npm test; npm run build; cd ..
```

When you add or modify FastAPI endpoints in M2, regenerate `contracts/openapi.yaml` in the same PR with:

```powershell
python backend/scripts/export_openapi.py
```

Report the exact command output to the human. Never claim checks pass without running them.
