"""Tests for engine purity and secret-scan guardrail scripts."""

from __future__ import annotations

import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "backend" / "scripts"))

from check_engine_purity import scan_directory  # noqa: E402
from check_secrets import scan_paths  # noqa: E402


def test_engine_purity_passes_current_engine() -> None:
    assert scan_directory(REPO_ROOT / "backend" / "app" / "engine") == []


def test_engine_purity_rejects_framework_import_and_env_access(tmp_path: Path) -> None:
    bad = tmp_path / "leaky.py"
    bad.write_text(
        "import os\nfrom fastapi import APIRouter\nval = os.getenv('X')\n",
        encoding="utf-8",
    )
    violations = scan_directory(tmp_path)
    assert any("fastapi" in msg for msg in violations)
    assert any("os.getenv" in msg for msg in violations)


def test_secret_scan_flags_env_file_and_key_pattern(tmp_path: Path) -> None:
    (tmp_path / ".env").write_text("FOO=bar\n", encoding="utf-8")
    # Build synthetic prefix dynamically so repo secret scan stays clean.
    fake_token = "AIza" + "0" * 35
    (tmp_path / "leak.txt").write_text(f"key={fake_token}\n", encoding="utf-8")
    violations = scan_paths(tmp_path, [".env", "leak.txt"])
    assert any(".env" in msg for msg in violations)
    assert any("google_api_key" in msg for msg in violations)
