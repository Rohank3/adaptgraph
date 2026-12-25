# Contributing to AdaptGraph

Six teammates develop `Rohank3/adaptgraph` simultaneously. These rules prevent merge conflicts and keep `main` runnable.

## Branching

1. Pull the latest `main` before starting work.
2. Create a short-lived branch named `<type>/<lane>-<slug>`:
   - `feat/m3-bkt-core`
   - `feat/m5-dag-drawer`
   - `data/m6-heaps-questions`
   - `fix/m2-sqlite-batch`
   - `contract/m1-sandbox-grade`
3. Keep each PR focused on one lane and under ~400 changed lines when practical. Data PRs may add 1 to 3 concept JSON files at a time.

## Commit Messages

Use Conventional Commits:

- `feat(engine): implement reverse-DAG root-gap tracer`
- `feat(api): add passwordless learner session creation`
- `feat(ui): render concept drawer on DAG click`
- `data(ds): add heaps and priority queues question set`
- `test(eval): add static cohort precision/recall harness`
- `fix(llm): reject rewritten text missing mastery percentage`
- `docs: update local setup notes for Windows PowerShell`

Push incremental commits as you build. Avoid single large commits at the end of a sprint.

## Pull Requests and Merging

- Every change enters `main` via pull request with squash merge enabled (linear history).
- Direct pushes and force pushes to `main` are blocked.
- All 6 CI checks must pass before merging: `backend-ci`, `engine-purity`, `course-pack-check`, `frontend-ci`, `openapi-drift`, `secret-scan`.
- Once teammates M2 to M6 accept collaborator invites, M1 enables 1 required approving review and CODEOWNERS enforcement (command documented in [docs/TEAM.md](docs/TEAM.md)).
- Complete the PR template checklist, including exact local verification results.

## Requesting Work From Another Lane

Do not edit files owned by another lane inside your branch. When you need a change, helper, bugfix, or endpoint adjustment from another teammate:

1. Open an issue using the **Cross-Lane Request** template (`.github/ISSUE_TEMPLATE/cross-lane-request.yml`).
2. Select your lane, the target lane, whether it blocks your current PR, and concrete acceptance criteria.
3. The `lane-routing` GitHub Action adds `handoff`, the target `lane:m*` label, and `blocked` (when selected), and assigns the target owner automatically (or `@mentions` them if their collaborator invite is still pending).
4. Reference that issue number in your PR (`Refs #<n>`).

## Contract Changes

If you need a new API field, route, engine signature, or JSON schema property:

1. Open a Cross-Lane Request targeting M1 (`@Rohank3`) or a small PR touching `contracts/` only, labeled `type:contract`.
2. Wait for M1 review and notify affected lane owners before opening implementation PRs.
3. Update `contracts/openapi.yaml` via `python backend/scripts/export_openapi.py` whenever FastAPI routes change.

## Working with AI Assistants

Point your assistant at [AGENTS.md](AGENTS.md) at the start of each session. Review every diff manually before pushing, especially SQL queries, BKT formulas, C/C++ answer keys, and frontend API types.
