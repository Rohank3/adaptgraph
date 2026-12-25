"""Unit tests for data/scripts/validate_course_pack.py."""

from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(REPO_ROOT / "data" / "scripts"))

from validate_course_pack import validate_course_pack  # noqa: E402

DS_PACK = REPO_ROOT / "data" / "courses" / "ds"


def _copy_ds(tmp_path: Path) -> Path:
    dst = tmp_path / "ds"
    shutil.copytree(DS_PACK, dst)
    return dst


def test_real_ds_dag_passes_structure_check() -> None:
    assert validate_course_pack(DS_PACK, require_complete=False) == []


def test_real_ds_pack_passes_complete_check() -> None:
    assert validate_course_pack(DS_PACK, require_complete=True) == []


def test_missing_question_file_fails_complete_check(tmp_path: Path) -> None:
    pack = _copy_ds(tmp_path)
    (pack / "questions" / "prog_basics.json").unlink()

    assert validate_course_pack(pack) == []
    errors = validate_course_pack(pack, require_complete=True)
    assert any("Incomplete question bank" in err for err in errors)


def test_cycle_and_tier_violation_fail(tmp_path: Path) -> None:
    pack = _copy_ds(tmp_path)
    edges_path = pack / "edges.json"
    edges = json.loads(edges_path.read_text(encoding="utf-8"))
    edges.append({"prereq_id": "avl_balanced_trees", "concept_id": "prog_basics"})
    edges_path.write_text(json.dumps(edges), encoding="utf-8")

    errors = validate_course_pack(pack)
    assert any("cycle detected" in err for err in errors)
    assert any("strict tier ordering" in err for err in errors)


def test_invalid_mcq_answer_key_and_missing_code_language_fail(tmp_path: Path) -> None:
    pack = _copy_ds(tmp_path)
    qdir = pack / "questions"
    qdir.mkdir(exist_ok=True)
    bad_file = {
        "concept_id": "prog_basics",
        "questions": [
            {
                "id": "prog_basics_01",
                "concept_id": "prog_basics",
                "difficulty": "easy",
                "format": "mcq",
                "prompt": "Which type stores a whole number in C++17?",
                "options": [
                    {"id": "a", "text": "int"},
                    {"id": "b", "text": "double"},
                ],
                "correct_option_id": "z",
                "code_snippet": "int x = 5;",
                "solution_explanation": "int stores signed integer values.",
                "co_ids": ["CO1"],
            }
        ],
    }
    (qdir / "prog_basics.json").write_text(json.dumps(bad_file), encoding="utf-8")

    errors = validate_course_pack(pack)
    assert any("code_language" in err for err in errors)

    bad_file["questions"][0]["code_language"] = "cpp17"
    (qdir / "prog_basics.json").write_text(json.dumps(bad_file), encoding="utf-8")
    errors = validate_course_pack(pack)
    assert any("correct_option_id" in err for err in errors)
