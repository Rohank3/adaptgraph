"""Export FastAPI OpenAPI schema to contracts/openapi.yaml or verify no drift."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import yaml

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_ROOT = REPO_ROOT / "backend"
OPENAPI_PATH = REPO_ROOT / "contracts" / "openapi.yaml"

sys.path.insert(0, str(BACKEND_ROOT))
from app.main import app  # noqa: E402


def render_openapi_yaml() -> str:
    schema = app.openapi()
    return str(yaml.safe_dump(schema, sort_keys=False, allow_unicode=True))


def main() -> int:
    parser = argparse.ArgumentParser(description="Export or verify contracts/openapi.yaml.")
    parser.add_argument(
        "--check",
        action="store_true",
        help="Fail with exit code 1 if contracts/openapi.yaml differs from FastAPI output.",
    )
    args = parser.parse_args()
    rendered = render_openapi_yaml()

    if args.check:
        if not OPENAPI_PATH.is_file():
            print(f"ERROR: missing {OPENAPI_PATH}; run export_openapi.py", file=sys.stderr)
            return 1
        existing = OPENAPI_PATH.read_text(encoding="utf-8")
        if existing != rendered:
            print(
                "ERROR: contracts/openapi.yaml is out of date. "
                "Run: python backend/scripts/export_openapi.py",
                file=sys.stderr,
            )
            return 1
        print("OpenAPI drift check passed.")
        return 0

    OPENAPI_PATH.parent.mkdir(parents=True, exist_ok=True)
    OPENAPI_PATH.write_text(rendered, encoding="utf-8")
    print(f"Wrote {OPENAPI_PATH}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
