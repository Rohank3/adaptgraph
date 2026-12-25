import { useEffect, useId, useRef, useState } from "react";
import { fetchCourseGraph } from "../../api/client";
import type { ConceptNode, Question } from "../../api/types";
import { QuestionRenderer } from "../../components/QuestionRenderer";
import { EmptyState, ErrorBanner, LoadingSkeleton } from "../../components/StatusStates";
import { BktOverridesPanel } from "./BktOverridesPanel";
import {
  DEFAULT_BKT_OVERRIDES,
  fetchSandboxQuestions,
  gradeSandboxAnswers,
  isAbortError,
  SandboxApiError,
  validateThresholdOrder,
} from "./sandboxApi";
import { TraceSummaryView } from "./TraceSummaryView";
import type { BKTOverrides, SandboxGradeResponse } from "./types";

interface DraftAnswer {
  value: string;
  skipped: boolean;
}

export function ScenarioBuilderTab() {
  const limitId = useId();

  const abortRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);

  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [initLoading, setInitLoading] = useState(true);
  const [graphError, setGraphError] = useState<string | null>(null);

  const [selectedSlugs, setSelectedSlugs] = useState<string[]>([]);
  const [limitPerConcept, setLimitPerConcept] = useState<number>(1);
  const [overrides, setOverrides] = useState<Required<BKTOverrides>>({
    ...DEFAULT_BKT_OVERRIDES,
  });

  const [questions, setQuestions] = useState<Question[]>([]);
  const [drafts, setDrafts] = useState<Record<string, DraftAnswer>>({});
  const [loadingQuestions, setLoadingQuestions] = useState(false);
  const [grading, setGrading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);
  const [gradeResult, setGradeResult] = useState<SandboxGradeResponse | null>(null);

  const busy = loadingQuestions || grading;
  const thresholdError = validateThresholdOrder(overrides);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function loadGraph() {
      setInitLoading(true);
      setGraphError(null);
      try {
        const graph = await fetchCourseGraph("ds", controller.signal);
        if (!active) return;
        const sorted = [...graph.nodes].sort(
          (a, b) => a.tier - b.tier || a.concept_id.localeCompare(b.concept_id),
        );
        setNodes(sorted);
        setSelectedSlugs(sorted.slice(0, 2).map((n) => n.concept_id));
      } catch (err) {
        if (!active || controller.signal.aborted) return;
        setGraphError(err instanceof Error ? err.message : "Failed to load DS concepts.");
      } finally {
        if (active) setInitLoading(false);
      }
    }

    void loadGraph();
    return () => {
      active = false;
      controller.abort();
      abortRef.current?.abort();
    };
  }, []);

  const toggleConcept = (slug: string) => {
    if (busy) return;
    setSelectedSlugs((prev) =>
      prev.includes(slug) ? prev.filter((item) => item !== slug) : [...prev, slug],
    );
  };

  const handleLoadQuestions = async () => {
    if (busy) return;
    abortRef.current?.abort();
    const seq = seqRef.current + 1;
    seqRef.current = seq;

    setError(null);
    setErrorCode(undefined);
    setGradeResult(null);

    if (selectedSlugs.length === 0) {
      setError("Select at least one concept.");
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setLoadingQuestions(true);
    try {
      const resp = await fetchSandboxQuestions(
        {
          concept_slugs: selectedSlugs,
          limit_per_concept: limitPerConcept,
        },
        controller.signal,
      );
      if (seqRef.current !== seq) return;
      setQuestions(resp.questions);
      const nextDrafts: Record<string, DraftAnswer> = {};
      for (const q of resp.questions) {
        nextDrafts[q.id] = { value: "", skipped: false };
      }
      setDrafts(nextDrafts);
    } catch (err) {
      if (isAbortError(err) || seqRef.current !== seq) return;
      setQuestions([]);
      setDrafts({});
      if (err instanceof SandboxApiError) {
        setError(err.detail);
        setErrorCode(`HTTP ${err.status}`);
      } else {
        setError(err instanceof Error ? err.message : "Failed to load sandbox questions.");
      }
    } finally {
      if (seqRef.current === seq) {
        setLoadingQuestions(false);
      }
    }
  };

  const handleGrade = async () => {
    if (busy) return;
    abortRef.current?.abort();
    const seq = seqRef.current + 1;
    seqRef.current = seq;

    setError(null);
    setErrorCode(undefined);
    setGradeResult(null);

    if (thresholdError) {
      setError(thresholdError);
      return;
    }

    if (questions.length === 0) {
      setError("Load questions before grading.");
      return;
    }

    const answers = questions.map((q) => {
      const draft = drafts[q.id] ?? { value: "", skipped: false };
      if (draft.skipped) {
        return { question_id: q.id, answer: null, skipped: true };
      }
      return { question_id: q.id, answer: draft.value, skipped: false };
    });

    const controller = new AbortController();
    abortRef.current = controller;
    setGrading(true);
    try {
      const data = await gradeSandboxAnswers(
        {
          answers,
          bkt_overrides: overrides,
        },
        controller.signal,
      );
      if (seqRef.current !== seq) return;
      setGradeResult(data);
    } catch (err) {
      if (isAbortError(err) || seqRef.current !== seq) return;
      if (err instanceof SandboxApiError) {
        setError(err.detail);
        setErrorCode(`HTTP ${err.status}`);
      } else {
        setError(err instanceof Error ? err.message : "Failed to grade sandbox answers.");
      }
    } finally {
      if (seqRef.current === seq) {
        setGrading(false);
      }
    }
  };

  if (initLoading) {
    return <LoadingSkeleton label="Loading DS concepts for scenario builder..." />;
  }

  if (graphError) {
    return <ErrorBanner title="Failed to load concepts" message={graphError} />;
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
        Stateless grading runner: select concepts, answer real DS questions, and inspect BKT math
        and DAG impact without writing to learner tables.
      </div>

      <fieldset disabled={busy} className="rounded-lg border border-slate-200 bg-white p-4">
        <legend className="text-sm font-semibold text-slate-900">
          Select concepts ({selectedSlugs.length} selected)
        </legend>
        <div className="mt-3 flex flex-wrap gap-2">
          {nodes.map((node) => {
            const checked = selectedSlugs.includes(node.concept_id);
            return (
              <label
                key={node.concept_id}
                className={`inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1 text-xs font-medium focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-slate-900 ${
                  checked
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                } ${busy ? "cursor-not-allowed opacity-60" : ""}`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={busy}
                  onChange={() => toggleConcept(node.concept_id)}
                  className="sr-only"
                />
                <span>{node.title}</span>
              </label>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <label htmlFor={limitId} className="block text-xs font-medium text-slate-700">
              Questions per concept (1 to 6)
            </label>
            <input
              id={limitId}
              type="number"
              min={1}
              max={6}
              step={1}
              disabled={busy}
              value={limitPerConcept}
              onChange={(e) =>
                setLimitPerConcept(Math.min(6, Math.max(1, Number(e.target.value) || 1)))
              }
              className="min-h-10 w-28 rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:bg-slate-100"
            />
          </div>

          <button
            type="button"
            onClick={() => void handleLoadQuestions()}
            disabled={busy || selectedSlugs.length === 0}
            className="min-h-10 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loadingQuestions ? "Loading questions..." : "Load Questions"}
          </button>
        </div>
      </fieldset>

      <BktOverridesPanel value={overrides} onChange={setOverrides} disabled={busy} />

      {error ? <ErrorBanner title="Scenario error" message={error} code={errorCode} /> : null}

      {questions.length > 0 ? (
        <div className="space-y-4">
          {questions.map((question, idx) => {
            const draft = drafts[question.id] ?? { value: "", skipped: false };
            return (
              <div
                key={question.id}
                className="space-y-3 rounded-lg border border-slate-200 bg-white p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Item {idx + 1} of {questions.length}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    aria-pressed={draft.skipped}
                    onClick={() =>
                      setDrafts((prev) => {
                        const current = prev[question.id] ?? { value: "", skipped: false };
                        return {
                          ...prev,
                          [question.id]: {
                            value: current.skipped ? current.value : "",
                            skipped: !current.skipped,
                          },
                        };
                      })
                    }
                    className={`min-h-8 rounded-md border px-2.5 py-1 text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-60 ${
                      draft.skipped
                        ? "border-amber-600 bg-amber-50 text-amber-900"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {draft.skipped ? "Undo skip" : "I don't know"}
                  </button>
                </div>

                <QuestionRenderer
                  question={question}
                  value={draft.value}
                  isSkipped={draft.skipped}
                  disabled={busy}
                  onChange={(nextValue) =>
                    setDrafts((prev) => ({
                      ...prev,
                      [question.id]: { value: nextValue, skipped: false },
                    }))
                  }
                />
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => void handleGrade()}
            disabled={busy || Boolean(thresholdError)}
            className="min-h-10 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {grading ? "Grading..." : "Grade Statelessly"}
          </button>
        </div>
      ) : !loadingQuestions && !error ? (
        <EmptyState
          title="No scenario questions loaded"
          description="Pick one or more DS concepts and click Load Questions to test stateless grading and BKT updates."
        />
      ) : null}

      {gradeResult ? (
        <div className="space-y-4">
          <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-4">
            <h3 className="text-sm font-semibold text-slate-900">Grading Feedback</h3>
            <ul className="space-y-2">
              {gradeResult.results.map((item) => (
                <li
                  key={item.question_id}
                  className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-slate-900">
                      {item.question_id}
                    </span>
                    <span className="font-mono text-slate-600">{item.concept_id}</span>
                    {item.skipped ? (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-900">
                        Skipped
                      </span>
                    ) : item.is_correct ? (
                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-medium text-emerald-900">
                        Correct
                      </span>
                    ) : (
                      <span className="rounded bg-red-100 px-1.5 py-0.5 font-medium text-red-900">
                        Incorrect
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-slate-700">{item.solution_explanation}</p>
                </li>
              ))}
            </ul>
          </div>

          <TraceSummaryView
            data={{
              ...gradeResult.trace,
              dag_summary: gradeResult.dag_summary,
            }}
            heading="Stateless BKT Trace & DAG Impact"
          />
        </div>
      ) : null}
    </div>
  );
}
