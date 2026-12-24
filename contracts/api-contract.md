# AdaptGraph REST API v1 Contract

Target API specification for M2 (FastAPI backend), M4 (frontend core), and M5 (graph, analytics, sandbox). Live FastAPI schema is exported to `contracts/openapi.yaml` via `python backend/scripts/export_openapi.py` and checked in CI (`openapi-drift`).

All paths are prefixed with `/api/v1`. JSON bodies use `snake_case`.

## Auth Header

Learner-scoped endpoints require:

```text
X-Learner-Token: <opaque token returned by POST /learners>
```

Mismatched or missing tokens return `401` (missing) or `403` (mismatch). No public `GET /learners` listing exists.

## Error Envelope

```json
{
  "detail": "Human-readable error message",
  "code": "optional_machine_code"
}
```

## Endpoints

### 1. `GET /health` (Implemented on Day 0)
Response `200`:
```json
{
  "status": "ok",
  "version": "0.1.0",
  "llm_provider": "none",
  "database": "configured"
}
```

### 2. `GET /courses/{slug}`
Response `200`: course metadata (`slug`, `title`, `version`, `description`, `bkt_defaults`, `thresholds`, `course_outcomes[]`).

### 3. `GET /courses/{slug}/graph`
Response `200`:
```json
{
  "course_slug": "ds",
  "nodes": [
    { "concept_id": "prog_basics", "title": "Programming Basics", "description": "...", "tier": 0, "co_ids": ["CO1"], "study_note_md": "..." }
  ],
  "edges": [
    { "prereq_id": "prog_basics", "concept_id": "loops_iteration" }
  ]
}
```

### 4. `POST /learners`
Request: `{ "name": "Rohan", "email": "rohan@example.edu", "course_slug": "ds", "target_date": "2027-02-20" }` (`email` is non-unique).
Response `201`:
```json
{
  "learner_id": "uuid",
  "name": "Rohan",
  "course_slug": "ds",
  "target_date": "2027-02-20",
  "session_token": "opaque_secret_shown_once"
}
```

### 5. `GET /learners/{learner_id}/profile` (Auth)
Response `200`:
```json
{
  "learner_id": "uuid",
  "name": "Rohan",
  "course_slug": "ds",
  "concepts": {
    "arrays_indexing": {
      "mastery_score": 0.42,
      "status": "observed",
      "target_difficulty": "easy",
      "is_persistent_gap": false,
      "recent_misses_last_5": 1,
      "attempt_count": 2
    }
  },
  "summary": {
    "observed_count": 12,
    "inferred_count": 8,
    "mastered_count": 4,
    "persistent_gap_count": 0
  },
  "co_readiness": [
    { "code": "CO1", "observed_mean": 0.71, "observed_count": 3, "total_count": 4 }
  ]
}
```

### 6. `GET /learners/{learner_id}/diagnostic?mode=quick|full` (Auth)
Response `200`: `{ "mode": "quick", "questions": [ /* question objects WITHOUT answer keys */ ] }`.

### 7. `POST /learners/{learner_id}/diagnostic` (Auth)
Request:
```json
{
  "mode": "quick",
  "answers": [
    { "question_id": "arrays_indexing_01", "answer": "b", "skipped": false },
    { "question_id": "recursion_01", "answer": null, "skipped": true }
  ]
}
```
Response `200`: updated `profile`, `results[]` (correctness + explanation + `bkt_before`/`bkt_after`), and initial `learnpath`.

### 8. `GET /learners/{learner_id}/practice/next?concept_slug=<slug>&mode=practice|reassess` (Auth)
Response `200`: `{ "question": { /* no answer key */ }, "mode": "practice", "is_repeat": false, "target_difficulty": "easy" }`.

### 9. `POST /learners/{learner_id}/assess/answer` (Auth)
Request: `{ "question_id": "arrays_indexing_02", "answer": "c", "mode": "practice", "is_repeat": false }`.
Response `200`:
```json
{
  "is_correct": true,
  "solution_explanation": "...",
  "concept_id": "arrays_indexing",
  "bkt_before": 0.31,
  "bkt_after": 0.62,
  "target_difficulty": "easy",
  "is_persistent_gap": false,
  "should_revisit_prereq": false,
  "learnpath": { /* refreshed learning path */ }
}
```

### 10. `GET /learners/{learner_id}/learnpath` (Auth)
Response `200`:
```json
{
  "status": "active",
  "root_gaps": ["arrays_indexing"],
  "downstream_gaps": [{ "concept_id": "binary_search", "root_gaps": ["arrays_indexing"] }],
  "items": [
    {
      "concept_id": "arrays_indexing",
      "bucket": "observed_root_gap",
      "mastery_score": 0.31,
      "status": "observed",
      "target_difficulty": "easy",
      "root_gaps": [],
      "co_ids": ["CO1", "CO2"],
      "rationale_text": "...",
      "rationale_source": "template"
    }
  ]
}
```
When all 20 concepts are observed at `>= 0.80`, `status` is `"all_mastered"` and `items` is `[]`.

### 11. `GET /learners/{learner_id}/progress` (Auth)
Response `200`: `series[]` (timestamp, concept_id, bkt_after, mode, is_correct), `deltas[]` (concept_id, pre_bkt, latest_bkt, delta, attempt_count), `co_accuracy[]`.

### 12. `GET /sandbox/presets`
Response `200`: optional fixture presets (Alice, Bob, Carol, balanced, novice), each with `id`, `label`, `description`, and `true_mastery` map.

### 13. `POST /sandbox/questions`
Request: `{ "concept_slugs": ["arrays_indexing", "binary_search"], "limit_per_concept": 2 }`.
Response `200`: `{ "questions": [ /* no answer keys */ ] }`.

### 14. `POST /sandbox/grade`
Request: `{ "answers": [{ "question_id": "...", "answer": "..." }], "bkt_overrides": {} }`.
Response `200`: stateless `results[]`, `trace`, and DAG summary without writing to `learners`, `attempts`, or `mastery_state`.

### 15. `POST /sandbox/replay`
Accepts JSON conforming to `contracts/cohort-log.schema.json` OR `multipart/form-data` CSV file (`file`, headers `concept_id,difficulty,is_correct[,learner_id,skipped,mode,timestamp]`). Enforces 1 MB / 5,000-row cap (`413` on oversize, `400` on invalid schema). Returns single trace or `{ "learners": [...], "aggregate_summary": {...} }`.

### 16. `POST /sandbox/simulate`
Request: `{ "course_slug": "ds", "true_mastery": { ... }, "attempts_per_concept": 3, "bkt_overrides": {}, "seed": 42 }`.
Response `200`: static-ground-truth evaluation returning `weak_detection` (`precision`, `recall`, `f1`), `root_gap_detection` (`precision`, `recall`, `f1`), `dag_validity_rate`, and trace. No learning-gain deltas.
