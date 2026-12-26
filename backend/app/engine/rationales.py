"""Deterministic rationale facts builder and active-voice template renderer."""

from __future__ import annotations

from app.engine.types import DEFAULT_WEAK_BELOW, MasteryStatus

__all__ = [
    "build_rationale_facts",
    "render_template_rationale",
]


def build_rationale_facts(
    *,
    concept_id: str,
    concept_title: str,
    mastery_score: float,
    recent_correct: int = 0,
    recent_total: int = 0,
    weak_prereqs: tuple[str, ...] | list[str] = (),
    co_ids: tuple[str, ...] | list[str] = (),
    is_persistent_gap: bool = False,
    status: MasteryStatus = "observed",
    bucket: str | None = None,
    attempt_ids: tuple[str, ...] | list[str] = (),
    streak_wrong: int = 0,
) -> dict[str, object]:
    """Assemble structured rationale facts safe for template rendering or LLM rewrite."""
    facts: dict[str, object] = {
        "concept_id": concept_id,
        "concept_title": concept_title,
        "mastery_pct": round(mastery_score * 100),
        "recent_correct": max(0, int(recent_correct)),
        "recent_total": max(0, int(recent_total)),
        "weak_prereqs": [str(item) for item in weak_prereqs],
        "co_ids": [str(item) for item in co_ids],
        "is_persistent_gap": bool(is_persistent_gap),
        "status": status,
        "streak_wrong": max(0, int(streak_wrong)),
        "attempt_ids": [str(item) for item in attempt_ids],
    }
    if bucket is not None:
        facts["bucket"] = bucket
    return facts


def _as_int(value: object, default: int = 0) -> int:
    if isinstance(value, int) and not isinstance(value, bool):
        return value
    if isinstance(value, float):
        return round(value)
    return default


def _as_str_list(value: object) -> list[str]:
    if isinstance(value, (list, tuple)):
        return [str(item) for item in value if str(item)]
    return []


def render_template_rationale(
    facts: dict[str, object], *, weak_below: float = DEFAULT_WEAK_BELOW
) -> str:
    """Render plain active-voice explanation from structured RationaleFacts."""
    title = str(facts.get("concept_title") or facts.get("concept_id") or "This concept")
    mastery_pct = _as_int(facts.get("mastery_pct"), 0)
    recent_correct = _as_int(facts.get("recent_correct"), 0)
    recent_total = _as_int(facts.get("recent_total"), 0)
    weak_prereqs = _as_str_list(facts.get("weak_prereqs"))
    co_ids = _as_str_list(facts.get("co_ids"))
    is_persistent_gap = bool(facts.get("is_persistent_gap", False))
    status = str(facts.get("status", "observed"))

    status_suffix = ""
    if status == "inferred":
        status_suffix = " (inferred from prerequisites)"
    elif status == "unseen":
        status_suffix = " (not yet assessed)"

    parts: list[str] = [f"{title} sits at {mastery_pct}% mastery{status_suffix}."]

    if recent_total > 0:
        noun = "attempt" if recent_total == 1 else "attempts"
        parts.append(f"Recent accuracy is {recent_correct}/{recent_total} {noun} correct.")

    if is_persistent_gap:
        parts.append("Repeated misses flagged this concept as a persistent gap.")

    if weak_prereqs:
        label = "Weak prerequisite" if len(weak_prereqs) == 1 else "Weak prerequisites"
        parts.append(f"{label}: {', '.join(weak_prereqs)}.")
    elif status == "observed" and mastery_pct < round(weak_below * 100):
        parts.append("No direct prerequisite is weak, so review this concept directly.")

    if co_ids:
        label = "Course outcome" if len(co_ids) == 1 else "Course outcomes"
        parts.append(f"{label}: {', '.join(co_ids)}.")

    return " ".join(parts)
