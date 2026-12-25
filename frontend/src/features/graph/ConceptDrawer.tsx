import { useEffect } from "react";
import type {
  ConceptMastery,
  ConceptNode,
  LearnPathItem,
} from "../../api/types";
import { STATE_META, type NodeVisualState } from "./graphLayout";

interface ConceptDrawerProps {
  concept: ConceptNode;
  visualState: NodeVisualState;
  mastery: ConceptMastery | undefined;
  accuracy: { correct: number; total: number; pct: number | null };
  learnPathItem: LearnPathItem | undefined;
  prereqNodes: ConceptNode[];
  dependentNodes: ConceptNode[];
  onSelectConcept: (slug: string) => void;
  onClose: () => void;
  onPracticeConcept?: (slug: string) => void;
}

export function ConceptDrawer({
  concept,
  visualState,
  mastery,
  accuracy,
  learnPathItem,
  prereqNodes,
  dependentNodes,
  onSelectConcept,
  onClose,
  onPracticeConcept,
}: ConceptDrawerProps) {
  const meta = STATE_META[visualState];

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.target instanceof HTMLSelectElement) {
        return;
      }
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose]);

  const masteryPct =
    mastery && mastery.status !== "unseen"
      ? `${Math.round(mastery.mastery_score * 100)}%`
      : "Unseen";
  const statusLabel = mastery ? mastery.status : "unseen";

  return (
    <aside
      role="dialog"
      aria-label={`Concept inspector: ${concept.title}`}
      className="flex flex-col gap-4 rounded-lg border border-slate-300 bg-white p-4 shadow-sm sm:p-5"
    >
      <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className={`rounded px-2 py-0.5 font-semibold ${meta.badgeClass}`}>
              {meta.label}
            </span>
            <span className="rounded bg-slate-100 px-2 py-0.5 font-medium capitalize text-slate-700">
              {statusLabel}
            </span>
            <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-slate-700">
              Tier {concept.tier}
            </span>
            {mastery?.is_persistent_gap ? (
              <span className="rounded bg-red-100 px-2 py-0.5 font-semibold text-red-900">
                Persistent gap
              </span>
            ) : null}
          </div>
          <h3 className="mt-2 text-base font-semibold text-slate-900">{concept.title}</h3>
          <p className="font-mono text-xs text-slate-500">{concept.concept_id}</p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close concept inspector"
          className="min-h-9 shrink-0 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
        >
          Close
        </button>
      </div>

      <p className="text-xs leading-relaxed text-slate-700">{concept.description}</p>

      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5">
          <dt className="text-slate-600">Mastery</dt>
          <dd className="mt-0.5 font-mono text-sm font-semibold text-slate-900">{masteryPct}</dd>
        </div>
        <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5">
          <dt className="text-slate-600">Accuracy</dt>
          <dd className="mt-0.5 font-mono text-sm font-semibold text-slate-900">
            {accuracy.total > 0 ? `${accuracy.correct}/${accuracy.total} (${accuracy.pct}%)` : "No attempts"}
          </dd>
        </div>
        <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5">
          <dt className="text-slate-600">Attempts</dt>
          <dd className="mt-0.5 font-mono text-sm font-semibold text-slate-900">
            {mastery ? mastery.attempt_count : 0}
          </dd>
        </div>
        <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5">
          <dt className="text-slate-600">Target difficulty</dt>
          <dd className="mt-0.5 text-sm font-semibold capitalize text-slate-900">
            {mastery ? mastery.target_difficulty : "easy"}
          </dd>
        </div>
      </dl>

      <div className="space-y-1.5">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
          Course Outcomes
        </h4>
        <div className="flex flex-wrap gap-1.5">
          {concept.co_ids.map((co) => (
            <span
              key={co}
              className="rounded bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-800"
            >
              {co}
            </span>
          ))}
        </div>
      </div>

      {learnPathItem ? (
        <div className="space-y-1.5 rounded-md border border-slate-200 bg-slate-50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Recommendation Rationale
            </h4>
            <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-700 border border-slate-200">
              {learnPathItem.rationale_source === "llm" ? "LLM-phrased" : "Template"}
            </span>
          </div>
          <p className="text-xs leading-relaxed text-slate-800">{learnPathItem.rationale_text}</p>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
          Prerequisites ({prereqNodes.length})
        </h4>
        {prereqNodes.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {prereqNodes.map((node) => (
              <button
                key={node.concept_id}
                type="button"
                onClick={() => onSelectConcept(node.concept_id)}
                className="min-h-8 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                {node.title}
              </button>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-500">Root foundation node (no prerequisites).</p>
        )}
      </div>

      <div className="space-y-1.5">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
          Unlocks Downstream ({dependentNodes.length})
        </h4>
        {dependentNodes.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {dependentNodes.map((node) => (
              <button
                key={node.concept_id}
                type="button"
                onClick={() => onSelectConcept(node.concept_id)}
                className="min-h-8 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                {node.title}
              </button>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-500">Terminal topic in this DAG.</p>
        )}
      </div>

      {onPracticeConcept ? (
        <button
          type="button"
          onClick={() => onPracticeConcept(concept.concept_id)}
          className="mt-1 min-h-10 w-full rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
        >
          Practice {concept.title}
        </button>
      ) : null}
    </aside>
  );
}
