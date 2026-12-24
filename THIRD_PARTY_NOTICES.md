# Third-Party Notices

TechFiesta'27 requires open-source components to be credited in documentation and slides. AdaptGraph relies on the following permissive open-source software.

## Backend and Tooling (Python)

| Component | License | Role in AdaptGraph |
| --- | --- | --- |
| Python | PSF | Runtime for API, adaptive engine, and validators |
| FastAPI | MIT | REST API framework and OpenAPI schema generation |
| Uvicorn | BSD-3-Clause | ASGI server |
| Pydantic / pydantic-settings | MIT | Request/response validation and env configuration |
| SQLAlchemy | MIT | Relational ORM and parameterized queries |
| Alembic | MIT | Database schema migrations (Postgres and SQLite) |
| psycopg | LGPL-3.0-or-later | PostgreSQL driver |
| python-multipart | Apache-2.0 | Sandbox CSV upload parsing |
| httpx | BSD-3-Clause | Optional LLM HTTP client with timeouts and API tests |
| jsonschema | MIT | Course-pack and cohort-log JSON Schema validation |
| PyYAML | MIT | OpenAPI YAML serialization |
| pytest | MIT | Unit, API, and evaluation test runner |
| Ruff | MIT | Python linter and formatter |
| mypy | MIT | Static type checking |

## Frontend (JavaScript / TypeScript)

| Component | License | Role in AdaptGraph |
| --- | --- | --- |
| React / React DOM | MIT | UI component rendering |
| Vite | MIT | Dev server and production bundler |
| TypeScript | Apache-2.0 | Static typing across UI and API client |
| Tailwind CSS | MIT | Utility CSS styling |
| React Router | MIT | Client-side navigation (added by M4) |
| Recharts | MIT | Mastery and CO attainment charts (added by M5) |
| `@xyflow/react` | MIT | Interactive 20-node DS prerequisite DAG (added by M5) |
| ESLint / typescript-eslint | MIT | Frontend linting |
| Vitest / Testing Library | MIT | Frontend unit and component tests |
| Playwright | Apache-2.0 | End-to-end smoke tests (added by M6) |

## Infrastructure

| Component | License | Role in AdaptGraph |
| --- | --- | --- |
| PostgreSQL 16 | PostgreSQL License | Primary relational database in Docker Compose |
| SQLite 3 | Public Domain | Local zero-setup development database |
| Nginx | BSD-2-Clause | Static frontend serving and `/api` proxy in Docker |
| Docker / Docker Compose | Apache-2.0 | Reproducible local container orchestration |

## Academic References

- Corbett, A. T., & Anderson, J. R. (1995). Knowledge Tracing: Modeling the Acquisition of Procedural Knowledge. *User Modeling and User-Adapted Interaction*, 4(4), 253-278. DOI: `10.1007/BF01099821`.
- Doignon, J.-P., & Falmagne, J.-C. (1999). *Knowledge Spaces*. Springer Berlin Heidelberg. DOI: `10.1007/978-3-642-58625-5`.
- Piech, C., et al. (2015). Deep Knowledge Tracing. *NeurIPS 2015*. `arXiv:1506.05908`.

*Note: `psycopg` is LGPL-3.0-or-later and dynamically imported as a Python package; verify exact installed versions in lockfiles/metadata before Grand Finale submission.*
