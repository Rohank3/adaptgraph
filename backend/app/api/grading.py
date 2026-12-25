"""Deterministic question answer grading without eval() or external execution."""

from __future__ import annotations

from app.models.course import Question


def _normalize_text(value: str, mode: str) -> str:
    if mode == "trim_collapse_ws":
        return " ".join(value.split())
    return value.strip().lower()


def grade_question_answer(
    question: Question,
    submitted_answer: str | None,
    *,
    skipped: bool = False,
) -> bool:
    """Deterministically grade a learner's answer against question.answer_key_json."""
    if skipped or submitted_answer is None:
        return False

    key = question.answer_key_json
    fmt = question.format
    if fmt in {"mcq", "complexity"}:
        correct_id = str(key.get("correct_option_id", ""))
        return submitted_answer.strip() == correct_id

    if fmt == "trace_output":
        expected = str(key.get("expected_answer", ""))
        norm_mode = str(key.get("normalize", "trim_collapse_ws"))
        return _normalize_text(submitted_answer, norm_mode) == _normalize_text(
            expected, norm_mode
        )

    if fmt == "fill_blank":
        accepted = [str(item) for item in key.get("accepted_answers", [])]
        norm_mode = str(key.get("normalize", "exact_case_insensitive"))
        candidate = _normalize_text(submitted_answer, norm_mode)
        return any(candidate == _normalize_text(ans, norm_mode) for ans in accepted)

    raise ValueError(f"Unsupported question format: {fmt}")
