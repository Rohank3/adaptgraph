# Security Policy

## Scope

AdaptGraph is a TechFiesta'27 hackathon MVP running locally for Round 1 evaluation and the offline Grand Finale. It uses passwordless learner profiles for low-friction demos and does not store real student PII, financial data, or production credentials.

## Controls in Place

- **Secrets:** Keep all credentials in git-ignored `.env` files. Commit empty placeholders only in `.env.example`. CI runs `backend/scripts/check_secrets.py` on tracked files.
- **No arbitrary code execution:** All DS questions use deterministic structured grading (`mcq`, `trace_output`, `complexity`, `fill_blank`). No `eval()`, `exec()`, or backend code-runner containers exist.
- **Upload bounds:** Sandbox JSON/CSV replay endpoints enforce a 1 MB body limit and a 5,000-row cap.
- **Learner session tokens:** Profiles receive opaque tokens (`secrets.token_urlsafe(32)`) stored as SHA-256 hashes. No public endpoint lists all learners.
- **Database safety:** SQLAlchemy parameterized queries only.
- **CORS:** Allowlist configured via `CORS_ORIGINS` environment variable.
- **LLM boundary:** Provider keys remain server-side only; `LLM_PROVIDER=none` sends zero outbound requests.

## Reporting a Vulnerability

Open a private GitHub Security Advisory on `Rohank3/adaptgraph` or contact the team lead (`@Rohank3`) directly rather than posting credentials or exploit details in a public issue. Do not test against external third-party services.
