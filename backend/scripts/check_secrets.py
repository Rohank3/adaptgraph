"""Scan tracked repository files for accidental .env commits or API key literals."""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

KEY_PATTERNS = [
    ("google_api_key", re.compile(r"AIza[0-9A-Za-z\-_]{35}")),
    ("openai_api_key", re.compile(r"sk-[0-9A-Za-z\-_]{24,}")),
    ("github_pat", re.compile(r"gh[pousr]_[0-9A-Za-z]{30,}")),
    ("aws_access_key", re.compile(r"AKIA[0-9A-Z]{16}")),
    ("private_key_block", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----")),
]

IGNORED_SUFFIXES = {".png", ".jpg", ".jpeg", ".webp", ".pdf", ".pptx", ".docx", ".ico", ".woff2"}
IGNORE_MARKER = "secret-scan:ignore"


def scan_paths(root: Path, relative_paths: list[str]) -> list[str]:
    violations: list[str] = []
    for rel in relative_paths:
        normalized = rel.replace("\\", "/")
        name = Path(normalized).name
        if name == ".env" or (name.startswith(".env.") and name != ".env.example"):
            violations.append(f"{normalized}: tracked environment file is forbidden")
            continue
        if Path(normalized).suffix.lower() in IGNORED_SUFFIXES:
            continue
        if normalized == "backend/scripts/check_secrets.py":
            continue
        file_path = root / rel
        if not file_path.is_file():
            continue
        try:
            content = file_path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        for lineno, line in enumerate(content.splitlines(), start=1):
            if IGNORE_MARKER in line:
                continue
            for label, pattern in KEY_PATTERNS:
                if pattern.search(line):
                    violations.append(f"{normalized}:{lineno}: potential {label} detected")
    return violations


def list_tracked_files(root: Path) -> list[str]:
    proc = subprocess.run(
        ["git", "ls-files"],
        cwd=root,
        check=True,
        capture_output=True,
        text=True,
    )
    return [line.strip() for line in proc.stdout.splitlines() if line.strip()]


def main() -> int:
    root = Path(__file__).resolve().parents[2]
    try:
        files = list_tracked_files(root)
    except subprocess.CalledProcessError:
        files = [
            str(p.relative_to(root))
            for p in root.rglob("*")
            if p.is_file()
            and not any(
                part in {".git", ".venv", "venv", "node_modules", "dist", "__pycache__"}
                for part in p.parts
            )
        ]
    violations = scan_paths(root, files)
    if violations:
        for item in violations:
            print(f"ERROR: {item}", file=sys.stderr)
        return 1
    print(f"Secret scan passed ({len(files)} file(s) checked).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
