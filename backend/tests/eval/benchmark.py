"""Evaluate the running AdaptGraph API with reproducible static learner profiles."""

from __future__ import annotations

import argparse
import json
import math
import random
import statistics
import sys
from dataclasses import asdict, dataclass
from datetime import date, timedelta
from pathlib import Path
from time import perf_counter
from typing import Any

import httpx

ROOT = Path(__file__).resolve().parents[3]
PACK = ROOT / "data/courses/ds"
FIXTURES = ROOT / "data/fixtures"
P95_LIMIT_MS = 500


@dataclass(frozen=True)
class Scores:
    precision: float
    recall: float
    f1: float


@dataclass(frozen=True)
class LearnerResult:
    id: str
    seed: int
    weak_detection: Scores
    root_gap_detection: Scores
    dag_validity_rate: float


def probability(value: object, name: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not 0.0 <= value <= 1.0:
        raise ValueError(f"{name} must be a finite number between 0 and 1")
    return float(value)


def parse_scores(payload: dict[str, Any], key: str) -> Scores:
    metrics = payload[key]
    return Scores(
        **{
            name: probability(metrics[name], f"{key}.{name}")
            for name in ("precision", "recall", "f1")
        }
    )


def simulate(
    client: httpx.Client,
    measurements: dict[str, list[float]],
    learner_id: str,
    mastery: dict[str, float],
    seed: int,
    attempts_per_concept: int,
) -> LearnerResult:
    payload = request(
        client,
        measurements,
        "POST",
        "sandbox/simulate",
        "POST /sandbox/simulate",
        payload={
            "course_slug": "ds",
            "true_mastery": mastery,
            "attempts_per_concept": attempts_per_concept,
            "seed": seed,
        },
    )
    return LearnerResult(
        id=learner_id,
        seed=seed,
        weak_detection=parse_scores(payload, "weak_detection"),
        root_gap_detection=parse_scores(payload, "root_gap_detection"),
        dag_validity_rate=probability(payload["dag_validity_rate"], "dag_validity_rate"),
    )


def request(
    client: httpx.Client,
    measurements: dict[str, list[float]],
    method: str,
    path: str,
    label: str,
    *,
    payload: dict[str, Any] | None = None,
    headers: dict[str, str] | None = None,
    status: int = 200,
) -> dict[str, Any]:
    started = perf_counter()
    response = client.request(method, path, json=payload, headers=headers)
    elapsed_ms = (perf_counter() - started) * 1_000
    if response.status_code != status:
        raise ValueError(f"{label} returned HTTP {response.status_code}, expected {status}")
    measurements.setdefault(label, []).append(elapsed_ms)
    result = response.json()
    if not isinstance(result, dict):
        raise ValueError(f"{label} must return a JSON object")
    return result


def read_json(directory: Path, filename: str) -> Any:
    return json.loads((directory / filename).read_text(encoding="utf-8"))


def latency_summary(samples: list[float]) -> dict[str, int | float | bool]:
    ordered = sorted(samples)
    p95 = ordered[math.ceil(0.95 * len(ordered)) - 1]
    return {
        "samples": len(samples),
        "p50_ms": round(statistics.median(ordered), 3),
        "p95_ms": round(p95, 3),
        "passes_p95_target": p95 < P95_LIMIT_MS,
    }


def average_scores(scores: list[Scores]) -> dict[str, float]:
    return {
        "precision": statistics.mean(x.precision for x in scores),
        "recall": statistics.mean(x.recall for x in scores),
        "f1": statistics.mean(x.f1 for x in scores),
    }


def benchmark(
    client: httpx.Client, learners: int, seed: int, attempts_per_concept: int, latency_samples: int
) -> dict[str, Any]:
    ids = [row["concept_id"] for row in read_json(PACK, "concepts.json")]
    presets = read_json(FIXTURES, "presets.json")
    replay = read_json(FIXTURES, "sample_single_replay.json")
    measurements: dict[str, list[float]] = {}
    health = request(client, measurements, "GET", "health", "GET /health")
    if health.get("llm_provider") != "none":
        raise ValueError("Set LLM_PROVIDER=none for the offline benchmark")

    # Create one synthetic profile in the disposable benchmark database.
    learner = request(
        client,
        {},
        "POST",
        "learners",
        "POST /learners",
        status=201,
        payload={
            "name": "M6 Benchmark",
            "email": "m6-benchmark@example.test",
            "course_slug": "ds",
            "target_date": (date.today() + timedelta(days=30)).isoformat(),
        },
    )
    learner_path = f"learners/{learner['learner_id']}"
    headers = {"X-Learner-Token": learner["session_token"]}
    for _ in range(latency_samples):
        request(client, measurements, "GET", "courses/ds/graph", "GET /courses/ds/graph")
        for route in ("profile", "diagnostic?mode=quick", "learnpath", "progress"):
            request(
                client,
                measurements,
                "GET",
                f"{learner_path}/{route}",
                f"GET /learners/:id/{route}",
                headers=headers,
            )
        request(
            client, measurements, "POST", "sandbox/replay", "POST /sandbox/replay", payload=replay
        )

    rng = random.Random(seed)
    results = [
        simulate(
            client,
            measurements,
            f"random_{i + 1:03d}",
            {cid: rng.random() for cid in ids},
            rng.randrange(2**31),
            attempts_per_concept,
        )
        for i in range(learners)
    ]
    sanity = [
        simulate(
            client,
            measurements,
            preset["id"],
            preset["true_mastery"],
            seed,
            attempts_per_concept,
        )
        for preset in presets
        if preset["id"] in {"alice", "bob", "carol"}
    ]
    return {
        "seed": seed,
        "learners": learners,
        "course_concepts": len(ids),
        "attempts_per_concept": attempts_per_concept,
        "weak_detection": average_scores([row.weak_detection for row in results]),
        "root_gap_detection": average_scores([row.root_gap_detection for row in results]),
        "dag_validity_rate": statistics.mean(row.dag_validity_rate for row in results),
        "invalid_dag_runs": [row.id for row in results + sanity if row.dag_validity_rate != 1.0],
        "lowest_root_gap_f1_runs": [
            asdict(row) for row in sorted(results, key=lambda row: row.root_gap_detection.f1)[:5]
        ],
        "sanity_presets": [asdict(row) for row in sanity],
        "api_latency": {
            label: latency_summary(samples)
            for label, samples in measurements.items()
            if label != "GET /health"
        },
    }


def positive_int(value: str) -> int:
    number = int(value)
    if number < 1:
        raise argparse.ArgumentTypeError("value must be positive")
    return number


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--base-url",
        default="http://127.0.0.1:8000/api/v1",
        help="API root on an AdaptGraph instance with a disposable database",
    )
    parser.add_argument("--learners", type=positive_int, default=100)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--attempts-per-concept", type=positive_int, default=3)
    parser.add_argument("--latency-samples", type=positive_int, default=30)
    args = parser.parse_args()

    try:
        with httpx.Client(base_url=args.base_url.rstrip("/") + "/", timeout=10.0) as client:
            report = benchmark(
                client,
                args.learners,
                args.seed,
                args.attempts_per_concept,
                args.latency_samples,
            )
    except (httpx.HTTPError, OSError, ValueError, KeyError, TypeError) as error:
        print(f"Benchmark failed: {error}", file=sys.stderr)
        return 1
    print(json.dumps(report, indent=2))
    passed = not report["invalid_dag_runs"] and all(
        latency["passes_p95_target"] for latency in report["api_latency"].values()
    )
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
