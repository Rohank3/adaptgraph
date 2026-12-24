"""Fail if backend/app/engine/ imports non-stdlib frameworks or reads os.environ."""

from __future__ import annotations

import ast
import sys
from pathlib import Path

FORBIDDEN_TOP_LEVEL = frozenset(
    {
        "fastapi",
        "sqlalchemy",
        "alembic",
        "httpx",
        "requests",
        "urllib3",
        "openai",
        "google",
        "dotenv",
        "pydantic_settings",
        "psycopg",
    }
)


def scan_file(path: Path) -> list[str]:
    source = path.read_text(encoding="utf-8")
    tree = ast.parse(source, filename=str(path))
    violations: list[str] = []

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                root = alias.name.split(".")[0]
                if root in FORBIDDEN_TOP_LEVEL:
                    violations.append(f"{path}:{node.lineno}: forbidden import '{alias.name}'")
        elif isinstance(node, ast.ImportFrom):
            if node.module:
                root = node.module.split(".")[0]
                if root in FORBIDDEN_TOP_LEVEL:
                    violations.append(
                        f"{path}:{node.lineno}: forbidden import from '{node.module}'"
                    )
                if node.module == "os" and any(a.name == "environ" for a in node.names):
                    violations.append(f"{path}:{node.lineno}: forbidden import 'os.environ'")
        elif isinstance(node, ast.Attribute):
            if (
                isinstance(node.value, ast.Name)
                and node.value.id == "os"
                and node.attr in ("environ", "getenv")
            ):
                violations.append(f"{path}:{node.lineno}: forbidden access 'os.{node.attr}'")

    return violations


def scan_directory(engine_dir: Path) -> list[str]:
    if not engine_dir.is_dir():
        return [f"Engine directory not found: {engine_dir}"]
    violations: list[str] = []
    for py_file in sorted(engine_dir.rglob("*.py")):
        violations.extend(scan_file(py_file))
    return violations


def main() -> int:
    repo_root = Path(__file__).resolve().parents[2]
    engine_dir = (
        Path(sys.argv[1]) if len(sys.argv) > 1 else repo_root / "backend" / "app" / "engine"
    )
    violations = scan_directory(engine_dir)
    if violations:
        for item in violations:
            print(f"ERROR: {item}", file=sys.stderr)
        return 1
    print(f"Engine purity check passed for '{engine_dir}'.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
