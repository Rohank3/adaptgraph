## Summary

State what changed and which lane (`M1` to `M6`) owns the edited files.

- Lane:
- Linked issue: Closes #

## Verification

List commands run locally and their exit status.

- [ ] `python data/scripts/validate_course_pack.py data/courses/ds` (if touching `data/` or `contracts/`)
- [ ] `python backend/scripts/check_engine_purity.py` (if touching `backend/app/engine/`)
- [ ] `python backend/scripts/check_secrets.py`
- [ ] `python backend/scripts/export_openapi.py --check` (if touching FastAPI routes)
- [ ] Backend checks (`ruff check app tests scripts`, `mypy app`, `pytest`)
- [ ] Frontend checks (`npm run lint`, `npm run typecheck`, `npm test`, `npm run build`)

## Guardrail Checklist

- [ ] Edits stay inside my assigned lane (or cross-lane changes have owner approval)
- [ ] No changes to `contracts/` inside a feature PR without M1 review
- [ ] No `.env` files, API keys, or hardcoded secrets
- [ ] No `// TODO` stubs, mock fallbacks hiding broken APIs, or hardcoded Alice/Bob/Carol branches
- [ ] Docs/copy stay direct and free of filler
