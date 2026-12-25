"""Check that bundled Sandbox examples agree with the course and replay contracts."""

import csv
import json
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[3]
FIXTURES = ROOT / "data" / "fixtures"
CONCEPT_IDS = {
    concept["concept_id"]
    for concept in json.loads((ROOT / "data/courses/ds/concepts.json").read_text(encoding="utf-8"))
}


def test_presets_cover_exactly_the_ds_concepts() -> None:
    presets = json.loads((FIXTURES / "presets.json").read_text(encoding="utf-8"))
    assert len(presets) == 5
    assert {preset["id"] for preset in presets} == {"alice", "bob", "carol", "balanced", "novice"}
    for preset in presets:
        assert preset["label"] and preset["description"]
        assert set(preset["true_mastery"]) == CONCEPT_IDS
        assert all(
            type(value) in (int, float) and 0 <= value <= 1
            for value in preset["true_mastery"].values()
        )


@pytest.mark.parametrize(
    ("name", "learners"), [("single", {None}), ("cohort", {"sample_a", "sample_b"})]
)
def test_csv_and_json_replay_examples_match(name: str, learners: set[str | None]) -> None:
    path = FIXTURES / f"sample_{name}_replay"
    payload = json.loads(path.with_suffix(".json").read_text(encoding="utf-8"))
    schema = json.loads((ROOT / "contracts/cohort-log.schema.json").read_text(encoding="utf-8"))
    Draft202012Validator(schema).validate(payload)

    with path.with_suffix(".csv").open(encoding="utf-8", newline="") as handle:
        rows = list(csv.DictReader(handle))
    expected = [
        {
            key: str(value).lower() if isinstance(value, bool) else value
            for key, value in attempt.items()
        }
        for attempt in payload["attempts"]
    ]
    assert rows == expected
    assert {attempt.get("learner_id") for attempt in payload["attempts"]} == learners
    assert all(attempt["concept_id"] in CONCEPT_IDS for attempt in payload["attempts"])
