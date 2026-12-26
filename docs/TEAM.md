# Team Runbook (6 Parallel Lanes)

Team `Low_Cortisol` (`DMEE441_Low_Cortisol`) builds the DS-only generalized AdaptGraph MVP for TechFiesta'27 EE-01.

## Lane Assignments

Single source of truth for automation lives in [.github/lanes.json](../.github/lanes.json).

| Slot | Role | Member | GitHub | Owned Directories | Key Deliverable |
| --- | --- | --- | --- | --- | --- |
| **M1** | Lead, DevOps & LLM Adapter | Rohan | `@Rohank3` | `.github/`, `contracts/`, `docker-compose.yml`, `.env.example`, `backend/app/{main,config}.py`, `backend/app/llm/`, `backend/scripts/`, root docs | Scaffold, CI, rulesets, contracts, LLM adapter, PR reviews & merges |
| **M2** | Backend API & Database | Arnav Shahare | `@Arnavisnotsane` | `backend/app/{db,models,schemas,api}/`, `backend/alembic/`, `backend/tests/api/` | SQLAlchemy models, Alembic migrations, seed loader, all `/api/v1` endpoints, API tests |
| **M3** | Adaptive Engine (pure Python) | Mayank Singh | `@MayankSingh-07` | `backend/app/engine/`, `backend/tests/engine/` | BKT, DAG root-gap tracer, stratified diagnostic, difficulty/persistence, rationales, `replay.py`, `simulator.py`, unit tests |
| **M4** | Frontend Core & Learner Flows | Nilanjan Chavan | `@nilanjanchavan` | `frontend/src/{api,components}/`, `frontend/src/features/{onboarding,diagnostic,practice,profile}/`, `frontend/src/App.tsx` | Typed API client, mock toggle, layout/nav, Onboarding, Diagnostic, Dashboard, Practice |
| **M5** | Frontend Graph, Analytics & Sandbox | Saksham | `@saksham3100` | `frontend/src/features/{graph,analytics,sandbox}/` | 20-node `@xyflow/react` DAG + drawer, Recharts Progress/CO views, 3-tab generalized Sandbox UI |
| **M6** | DS Pack, Validation & QA | Anuj Parwal | `@anujparwal` | `data/courses/ds/`, `data/fixtures/`, `data/scripts/`, `backend/tests/eval/`, `tests/e2e/`, `docs/EVALUATION.md` | 120 C/C++ graded questions (20 files), fixtures, Monte Carlo benchmark, Playwright E2E, demo script |

*Note on issue assignment:* GitHub blocks assigning issues to users with pending collaborator invites. The `.github/workflows/lane-routing.yml` workflow auto-assigns M2 to M5 open issues the moment each member accepts their invite (and supports manual sync via `workflow_dispatch`).

## Day-by-Day Round 1 Schedule (Dec 25 to Jan 10)

| Dates | Phase | Targets |
| --- | --- | --- |
| **Dec 25** | Day 0: Bootstrap | M1 pushes scaffold, contracts, 20-node DS DAG, CI, ruleset, starter issues. Teammates accept invites and run local setup. |
| **Dec 26 to 27** | Phase 1: Foundation | M3: `bkt.py` + `dag.py` + tests. M2: models + Alembic + seed loader. M6: Tiers 0 to 2 questions (42 items) + study notes. M4: API client + shell + mock mode. M5: DAG canvas with fixture data. |
| **Dec 28 to 30** | Phase 2: Vertical Slice | Wire `create learner -> diagnostic -> BKT/DAG -> Dashboard`. M6 finishes Tiers 3 to 6 (120 items total) and flips `--require-complete` in CI. Test on SQLite and Docker Postgres. |
| **Dec 31 to Jan 3** | Phase 3: Adaptive Loop & Sandbox | Wire Practice, difficulty/persistence flags, Recharts Progress, all 3 Sandbox tabs (`/sandbox/replay`, `/sandbox/simulate`, `/sandbox/questions` + `/sandbox/grade`), and LLM fallback test. |
| **Jan 4 to 7** | Phase 4: Eval & Hardening | M6 runs N=100 static benchmark + latency check (`P95 < 500ms`) + Playwright smoke tests + `docs/EVALUATION.md`. Team fixes bugs, checks 360px layout, tests offline run. |
| **Jan 8 to 10** | Phase 5: Demo Freeze | Freeze `main`, tag `v0.1.0-round1`, rehearse 10-minute pitch + 5-minute Q&A on live local app with custom Sandbox input. |
| **Jan 20 to Feb 19** | Build Sprint (if shortlisted) | Address judge feedback; pick scoped Phase 2 issues (extra course pack, faculty view, `pgvector`). |
| **Feb 20 to 21** | Grand Finale (PICT Pune) | 24-hour offline round. Pre-pull Docker images, keep SQLite DB ready, run `LLM_PROVIDER=none`. |

## Teammate Onboarding Checklist

1. Accept the collaborator invite to `Rohank3/adaptgraph`.
2. Clone the repo and verify local tooling (`python --version` >= 3.11, `node --version` >= 20).
3. Copy `.env.example` to `.env` (leave `LLM_PROVIDER=none` and `LLM_API_KEY=` empty).
4. Pick your lane's starter issues filtered by `lane:m2` to `lane:m6`.
5. Feed `AGENTS.md` and your issue link to your coding assistant before generating code.
6. Push to `<type>/<lane>-<slug>`, verify CI checks turn green, and open a PR into `main`.

## Anti-Collision Rules and Cross-Lane Requests

- Stay inside your owned directories. Need work, a bugfix, or an endpoint change from another lane? Open a **Cross-Lane Request** issue (`.github/ISSUE_TEMPLATE/cross-lane-request.yml`). GitHub Actions labels it `handoff` + `lane:m*` (plus `blocked` if blocking your PR) and assigns the target owner automatically (or `@mentions` them if their invite is still pending).
- Never edit `contracts/` inside a feature PR. Open a Cross-Lane Request targeting M1 (`@Rohank3`) or a dedicated `contract/` PR first.
- M4 and M5 work against fixture data matching `contracts/api-contract.md` until M2 finishes each endpoint; do not wait idle on backend PRs.
- M6 edits one file per concept under `data/courses/ds/questions/<concept_id>.json` so reviewers never collide on monolithic JSON files.

## Branch Protection Status

All 6 collaborators have accepted invites and `.github/CODEOWNERS` lists each lane handle. The `protect-main` ruleset (`id: 30449994`) enforces pull requests, squash-only merges, `required_approving_review_count: 1`, `dismiss_stale_reviews_on_push: true`, strict up-to-date status checks, and all 6 required CI jobs (`backend-ci`, `engine-purity`, `course-pack-check`, `frontend-ci`, `openapi-drift`, `secret-scan`), while `docker-smoke` runs as a 7th workflow check.

`require_code_owner_review` stays `false` because each line in `.github/CODEOWNERS` names one owner; enabling it without co-listing `@Rohank3` on M2 to M6 entries would block single-owner lane PRs. Co-list `@Rohank3` on those entries before flipping `require_code_owner_review` to `true`.

Merged PR branches stay preserved (`delete_branch_on_merge: false`). Do not pass `--delete-branch` to `gh pr merge`.
