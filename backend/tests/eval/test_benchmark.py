"""Verify the benchmark's aggregation and API requests with a contract test double."""

import json
from collections.abc import Iterator
from typing import Any

import httpx
import pytest
from benchmark import benchmark, latency_summary, probability


def test_benchmark_submits_the_static_cohort_and_keeps_preset_results_separate() -> None:
    simulations: list[dict[str, Any]] = []
    root_f1: Iterator[float] = iter([0.25] * 50 + [0.75] * 50 + [0.0] * 3)

    def handle(request: httpx.Request) -> httpx.Response:
        route = request.url.path.removeprefix("/api/v1/")
        if route == "health":
            return httpx.Response(200, json={"llm_provider": "none"})
        if route == "learners":
            assert request.method == "POST"
            return httpx.Response(201, json={"learner_id": "fixture", "session_token": "test"})
        if route.startswith("learners/fixture/"):
            assert request.headers["X-Learner-Token"] == "test"
        if route == "sandbox/simulate":
            simulations.append(json.loads(request.content))
            score = next(root_f1)
            return httpx.Response(
                200,
                json={
                    "weak_detection": {"precision": 0.8, "recall": 0.8, "f1": 0.8},
                    "root_gap_detection": {"precision": score, "recall": score, "f1": score},
                    "dag_validity_rate": 0.0 if len(simulations) == 1 else 1.0,
                },
            )
        return httpx.Response(200, json={})

    with httpx.Client(
        base_url="http://adaptgraph.test/api/v1/", transport=httpx.MockTransport(handle)
    ) as client:
        result = benchmark(client, learners=100, seed=42, attempts_per_concept=3, latency_samples=2)

    assert len(simulations) == 103
    assert all(
        len(payload["true_mastery"]) == 20 and payload["attempts_per_concept"] == 3
        for payload in simulations
    )
    assert simulations[0]["true_mastery"]["prog_basics"] == pytest.approx(0.6394267985)
    assert result["root_gap_detection"]["f1"] == 0.5
    assert result["weak_detection"]["f1"] == 0.8
    assert result["invalid_dag_runs"] == ["random_001"]
    assert {row["id"] for row in result["sanity_presets"]} == {"alice", "bob", "carol"}
    assert result["api_latency"]["POST /sandbox/simulate"]["samples"] == 103
    assert result["api_latency"]["POST /sandbox/replay"]["samples"] == 2


def test_p95_uses_nearest_rank_and_rejects_the_boundary() -> None:
    summary = latency_summary([500.0, 999.0, *([100.0] * 18)])
    assert summary == {
        "samples": 20,
        "p50_ms": 100.0,
        "p95_ms": 500.0,
        "passes_p95_target": False,
    }


@pytest.mark.parametrize("bad_value", [True, "0.5", -0.1, 1.1, float("nan")])
def test_invalid_api_metric_fails_explicitly(bad_value: object) -> None:
    with pytest.raises(ValueError, match="dag_validity_rate must be"):
        probability(bad_value, "dag_validity_rate")
