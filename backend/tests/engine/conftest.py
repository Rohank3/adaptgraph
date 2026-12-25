"""Shared fixtures loading the canonical 20-node DS DAG and Sandbox fixtures."""

from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path
from typing import Any

import pytest

from app.engine import ConceptNode

REPO_ROOT = Path(__file__).resolve().parents[3]
DS_PACK_DIR = REPO_ROOT / "data" / "courses" / "ds"
FIXTURES_DIR = REPO_ROOT / "data" / "fixtures"


@pytest.fixture(scope="session")
def ds_nodes() -> dict[str, ConceptNode]:
    concepts = json.loads((DS_PACK_DIR / "concepts.json").read_text(encoding="utf-8"))
    edges = json.loads((DS_PACK_DIR / "edges.json").read_text(encoding="utf-8"))

    prereqs: dict[str, list[str]] = defaultdict(list)
    for edge in edges:
        prereqs[edge["concept_id"]].append(edge["prereq_id"])

    return {
        row["concept_id"]: ConceptNode(
            concept_id=row["concept_id"],
            title=row["title"],
            tier=row["tier"],
            co_ids=tuple(row["co_ids"]),
            prereq_ids=tuple(sorted(prereqs.get(row["concept_id"], []))),
        )
        for row in concepts
    }


@pytest.fixture(scope="session")
def sandbox_presets() -> list[dict[str, Any]]:
    data: list[dict[str, Any]] = json.loads(
        (FIXTURES_DIR / "presets.json").read_text(encoding="utf-8")
    )
    return data


@pytest.fixture(scope="session")
def sample_single_log() -> dict[str, Any]:
    data: dict[str, Any] = json.loads(
        (FIXTURES_DIR / "sample_single_replay.json").read_text(encoding="utf-8")
    )
    return data


@pytest.fixture(scope="session")
def sample_cohort_log() -> dict[str, Any]:
    data: dict[str, Any] = json.loads(
        (FIXTURES_DIR / "sample_cohort_replay.json").read_text(encoding="utf-8")
    )
    return data
