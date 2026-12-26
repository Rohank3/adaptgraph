import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ApiError,
  fetchCourse,
  fetchCourseGraph,
  fetchLearnerProfile,
  fetchLearnPath,
  fetchNextPractice,
  submitPracticeAnswer,
} from "../../api/client";
import { useSession } from "../../api/sessionContext";
import type {
  AssessAnswerResponse,
  ConceptEdge,
  ConceptMastery,
  ConceptNode,
  LearnPathResponse,
  LearnerProfile,
  PracticeMode,
  PracticeNextResponse,
} from "../../api/types";
import { QuestionRenderer } from "../../components/QuestionRenderer";
import { EmptyState, ErrorBanner, LoadingSkeleton } from "../../components/StatusStates";

interface PracticeViewProps {
  conceptSlug?: string;
  onSelectConcept: (slug: string) => void;
  onGoOnboarding: () => void;
  onGoDashboard: () => void;
}

type ErrorSource = "context" | "question" | "submit";

interface PracticeError {
  source: ErrorSource;
  message: string;
  code?: string;
  status?: number;
}

function renderInlineCode(text: string): ReactNode[] {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, index) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
      return (
        <code
          key={index}
          className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-xs text-slate-900"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={index}>{part}</span>;
  });
}

function renderStudyNote(markdown: string): ReactNode {
  const lines = markdown
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) return null;

  const blocks: ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keyPrefix: string) => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul key={keyPrefix} className="list-disc space-y-1 pl-5">
        {listItems.map((item, idx) => (
          <li key={idx}>{renderInlineCode(item)}</li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  lines.forEach((line, idx) => {
    if (line.startsWith("- ") || line.startsWith("* ")) {
      listItems.push(line.slice(2).trim());
      return;
    }
    flushList(`list-${idx}`);
    if (line.startsWith("### ") || line.startsWith("## ") || line.startsWith("# ")) {
      const headingText = line.replace(/^#{1,3}\s+/, "");
      blocks.push(
        <p key={`h-${idx}`} className="font-semibold text-slate-900">
          {renderInlineCode(headingText)}
        </p>,
      );
      return;
    }
    blocks.push(<p key={`p-${idx}`}>{renderInlineCode(line)}</p>);
  });
  flushList("list-end");

  return <div className="mt-1 space-y-2 leading-relaxed">{blocks}</div>;
}

export function PracticeView({
  conceptSlug,
  onSelectConcept,
  onGoOnboarding,
  onGoDashboard,
}: PracticeViewProps) {
  const { activeSession, mockMode } = useSession();
  const selectId = useId();
  const studyNotePanelId = useId();

  const contextGenRef = useRef<number>(0);
  const questionGenRef = useRef<number>(0);
  const submitGenRef = useRef<number>(0);
  const contextAbortRef = useRef<AbortController | null>(null);
  const questionAbortRef = useRef<AbortController | null>(null);
  const submitAbortRef = useRef<AbortController | null>(null);
  const conceptSlugRef = useRef<string | undefined>(conceptSlug);
  conceptSlugRef.current = conceptSlug;

  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [edges, setEdges] = useState<ConceptEdge[]>([]);
  const [weakBelow, setWeakBelow] = useState<number>(0.6);
  const [profile, setProfile] = useState<LearnerProfile | null>(null);
  const [learnpath, setLearnpath] = useState<LearnPathResponse | null>(null);
  const [activeConcept, setActiveConcept] = useState<string>(conceptSlug ?? "");
  const [mode, setMode] = useState<PracticeMode>("practice");

  const [practiceNext, setPracticeNext] = useState<PracticeNextResponse | null>(null);
  const [answer, setAnswer] = useState<string>("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [assessResult, setAssessResult] = useState<AssessAnswerResponse | null>(null);
  const [showStudyNote, setShowStudyNote] = useState<boolean>(true);

  const [loadingContext, setLoadingContext] = useState<boolean>(false);
  const [loadingQuestion, setLoadingQuestion] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<PracticeError | null>(null);
  const [contextNonce, setContextNonce] = useState<number>(0);
  const [questionNonce, setQuestionNonce] = useState<number>(0);

  useEffect(() => {
    if (conceptSlug) {
      setActiveConcept(conceptSlug);
    }
  }, [conceptSlug]);

  useEffect(() => {
    contextGenRef.current += 1;
    questionGenRef.current += 1;
    submitGenRef.current += 1;
    contextAbortRef.current?.abort();
    questionAbortRef.current?.abort();
    submitAbortRef.current?.abort();
    contextAbortRef.current = null;
    questionAbortRef.current = null;
    submitAbortRef.current = null;

    setNodes([]);
    setEdges([]);
    setWeakBelow(0.6);
    setProfile(null);
    setLearnpath(null);
    setMode("practice");
    setPracticeNext(null);
    setAssessResult(null);
    setAnswer("");
    setValidationError(null);
    setSubmitting(false);
    setLoadingQuestion(false);
    setError(null);
    setActiveConcept(conceptSlugRef.current ?? "");

    if (!activeSession) {
      setLoadingContext(false);
      return;
    }

    const gen = contextGenRef.current;
    const controller = new AbortController();
    contextAbortRef.current = controller;
    const runMockMode = mockMode;
    setLoadingContext(true);

    Promise.all([
      fetchCourse(activeSession.course_slug, controller.signal, { mockMode: runMockMode }),
      fetchCourseGraph(activeSession.course_slug, controller.signal, { mockMode: runMockMode }),
      fetchLearnerProfile(
        activeSession.learner_id,
        activeSession.session_token,
        controller.signal,
        { mockMode: runMockMode },
      ),
      fetchLearnPath(activeSession.learner_id, activeSession.session_token, controller.signal, {
        mockMode: runMockMode,
      }),
    ])
      .then(([courseData, graphData, profileData, learnpathData]) => {
        if (contextGenRef.current !== gen) return;
        setWeakBelow(courseData.thresholds.weak_below);
        setNodes(graphData.nodes);
        setEdges(graphData.edges);
        setProfile(profileData);
        setLearnpath(learnpathData);

        const defaultSlug =
          conceptSlugRef.current ||
          learnpathData.items[0]?.concept_id ||
          graphData.nodes[0]?.concept_id ||
          "";
        if (defaultSlug) {
          setActiveConcept(defaultSlug);
        }
      })
      .catch((err: unknown) => {
        if (contextGenRef.current !== gen) return;
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setError({
          source: "context",
          message: err instanceof ApiError ? err.detail : "Could not load practice context.",
          code: err instanceof ApiError ? err.code : undefined,
          status: err instanceof ApiError ? err.status : undefined,
        });
      })
      .finally(() => {
        if (contextGenRef.current === gen && !controller.signal.aborted) {
          setLoadingContext(false);
        }
      });

    return () => {
      contextGenRef.current += 1;
      controller.abort();
    };
  }, [activeSession, mockMode, contextNonce]);

  const contextReady = nodes.length > 0 && error?.source !== "context";

  useEffect(() => {
    questionGenRef.current += 1;
    questionAbortRef.current?.abort();
    questionAbortRef.current = null;
    submitGenRef.current += 1;
    submitAbortRef.current?.abort();
    submitAbortRef.current = null;
    setSubmitting(false);

    if (!activeSession || !activeConcept || !contextReady) {
      setPracticeNext(null);
      setLoadingQuestion(false);
      return;
    }

    const gen = questionGenRef.current;
    const controller = new AbortController();
    questionAbortRef.current = controller;
    const runMockMode = mockMode;

    setLoadingQuestion(true);
    setPracticeNext(null);
    setAssessResult(null);
    setAnswer("");
    setValidationError(null);
    setError((prev) => (prev?.source === "context" ? prev : null));

    fetchNextPractice(
      activeSession.learner_id,
      activeSession.session_token,
      activeConcept,
      mode,
      controller.signal,
      { mockMode: runMockMode },
    )
      .then((nextData) => {
        if (questionGenRef.current !== gen) return;
        setPracticeNext(nextData);
      })
      .catch((err: unknown) => {
        if (questionGenRef.current !== gen) return;
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setPracticeNext(null);
        setError((prev) =>
          prev?.source === "context"
            ? prev
            : {
                source: "question",
                message: err instanceof ApiError ? err.detail : "Could not fetch next question.",
                code: err instanceof ApiError ? err.code : undefined,
                status: err instanceof ApiError ? err.status : undefined,
              },
        );
      })
      .finally(() => {
        if (questionGenRef.current === gen && !controller.signal.aborted) {
          setLoadingQuestion(false);
        }
      });

    return () => {
      questionGenRef.current += 1;
      controller.abort();
    };
  }, [activeSession, activeConcept, mode, questionNonce, mockMode, contextReady]);

  useEffect(() => {
    return () => {
      submitGenRef.current += 1;
      submitAbortRef.current?.abort();
    };
  }, []);

  const loadNextQuestion = useCallback((nextMode: PracticeMode) => {
    setMode(nextMode);
    setQuestionNonce((n) => n + 1);
  }, []);

  const handleRetryError = useCallback(() => {
    if (error?.source === "context") {
      setContextNonce((n) => n + 1);
      return;
    }
    setQuestionNonce((n) => n + 1);
  }, [error?.source]);

  const handleConceptChange = (slug: string) => {
    setActiveConcept(slug);
    setMode("practice");
    onSelectConcept(slug);
  };

  if (!activeSession) {
    return (
      <EmptyState
        title="No active learner profile"
        description="Create or select a learner profile first to practice DS concepts and track mastery deltas."
        action={
          <button
            type="button"
            onClick={onGoOnboarding}
            className="min-h-11 rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            Create Learner Profile
          </button>
        }
      />
    );
  }

  if (loadingContext && nodes.length === 0) {
    return <LoadingSkeleton label="Loading adaptive practice workspace..." />;
  }

  const currentNode = nodes.find((n) => n.concept_id === activeConcept);
  const currentMastery: ConceptMastery | undefined = profile?.concepts[activeConcept];
  const currentLearnPathItem = learnpath?.items.find((item) => item.concept_id === activeConcept);
  const directPrereqs = edges
    .filter((e) => e.concept_id === activeConcept)
    .map((e) => e.prereq_id);
  const weakPrereqs = directPrereqs.filter(
    (prereqId) => (profile?.concepts[prereqId]?.mastery_score ?? 0.3) < weakBelow,
  );

  const isPersistentGap =
    assessResult?.is_persistent_gap ?? currentMastery?.is_persistent_gap ?? false;
  const displayedMastery = assessResult?.bkt_after ?? currentMastery?.mastery_score ?? 0.3;
  const displayedDifficulty =
    assessResult?.target_difficulty ??
    practiceNext?.target_difficulty ??
    currentMastery?.target_difficulty ??
    "easy";

  const nodeTitle = (slug: string): string =>
    nodes.find((n) => n.concept_id === slug)?.title ?? slug;

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!practiceNext || !activeSession) return;
    if (answer.trim().length === 0) {
      setValidationError("Select or enter an answer before submitting.");
      return;
    }

    const gen = ++submitGenRef.current;
    const contextGenAtStart = contextGenRef.current;
    const questionGenAtStart = questionGenRef.current;
    const runMockMode = mockMode;
    submitAbortRef.current?.abort();
    const controller = new AbortController();
    submitAbortRef.current = controller;

    setValidationError(null);
    setError(null);
    setSubmitting(true);
    try {
      const result = await submitPracticeAnswer(
        activeSession.learner_id,
        activeSession.session_token,
        {
          question_id: practiceNext.question.id,
          answer: answer.trim(),
          mode: practiceNext.mode,
          is_repeat: practiceNext.is_repeat,
        },
        controller.signal,
        { mockMode: runMockMode },
      );
      if (
        submitGenRef.current !== gen ||
        contextGenRef.current !== contextGenAtStart ||
        questionGenRef.current !== questionGenAtStart
      ) {
        return;
      }
      setAssessResult(result);
      setLearnpath(result.learnpath);

      try {
        const refreshedProfile = await fetchLearnerProfile(
          activeSession.learner_id,
          activeSession.session_token,
          controller.signal,
          { mockMode: runMockMode },
        );
        if (
          submitGenRef.current === gen &&
          contextGenRef.current === contextGenAtStart &&
          questionGenRef.current === questionGenAtStart
        ) {
          setProfile(refreshedProfile);
        }
      } catch {
        if (
          submitGenRef.current === gen &&
          contextGenRef.current === contextGenAtStart &&
          questionGenRef.current === questionGenAtStart
        ) {
          setProfile((prev) => {
            if (!prev) return prev;
            const prevConcept = prev.concepts[result.concept_id];
            return {
              ...prev,
              concepts: {
                ...prev.concepts,
                [result.concept_id]: {
                  mastery_score: result.bkt_after,
                  status: "observed",
                  target_difficulty: result.target_difficulty,
                  is_persistent_gap: result.is_persistent_gap,
                  recent_misses_last_5: prevConcept?.recent_misses_last_5 ?? 0,
                  attempt_count: (prevConcept?.attempt_count ?? 0) + 1,
                },
              },
            };
          });
        }
      }
    } catch (err: unknown) {
      if (
        submitGenRef.current !== gen ||
        contextGenRef.current !== contextGenAtStart ||
        questionGenRef.current !== questionGenAtStart
      ) {
        return;
      }
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setError({
        source: "submit",
        message: err instanceof ApiError ? err.detail : "Failed to grade answer.",
        code: err instanceof ApiError ? err.code : undefined,
        status: err instanceof ApiError ? err.status : undefined,
      });
    } finally {
      if (
        submitGenRef.current === gen &&
        contextGenRef.current === contextGenAtStart &&
        questionGenRef.current === questionGenAtStart
      ) {
        setSubmitting(false);
      }
    }
  };

  const isAuthError = error?.status === 401 || error?.status === 403;

  return (
    <div className="space-y-5">
      {nodes.length > 0 && error?.source !== "context" ? (
        <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="w-full space-y-1 sm:w-auto">
              <label
                htmlFor={selectId}
                className="block text-xs font-semibold uppercase text-slate-600"
              >
                Practice Concept
              </label>
              <select
                id={selectId}
                value={activeConcept}
                onChange={(e) => handleConceptChange(e.target.value)}
                className="min-h-11 w-full max-w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 sm:w-auto sm:max-w-md"
              >
                {nodes.map((node) => {
                  const score = profile?.concepts[node.concept_id]?.mastery_score;
                  const pctLabel = score !== undefined ? ` (${Math.round(score * 100)}%)` : "";
                  return (
                    <option key={node.concept_id} value={node.concept_id}>
                      {node.title}
                      {pctLabel}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800">
                Mastery: {Math.round(displayedMastery * 100)}% ·{" "}
                <span className="capitalize">{currentMastery?.status ?? "unseen"}</span>
              </span>
              <span className="rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold capitalize text-slate-800">
                Difficulty: {displayedDifficulty}
              </span>
              <button
                type="button"
                onClick={() => loadNextQuestion("reassess")}
                className={`min-h-11 rounded-md border px-3 py-1.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                  mode === "reassess"
                    ? "border-indigo-700 bg-indigo-50 text-indigo-900"
                    : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                }`}
              >
                Reassess Concept
              </button>
            </div>
          </div>

          {currentNode ? (
            <div className="mt-4 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-slate-900">{currentNode.title}</h2>
                <button
                  type="button"
                  aria-expanded={showStudyNote}
                  aria-controls={studyNotePanelId}
                  onClick={() => setShowStudyNote((prev) => !prev)}
                  className="min-h-11 rounded border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                >
                  {showStudyNote ? "Hide Study Note" : "Show Study Note"}
                </button>
              </div>
              <p className="mt-1 text-sm text-slate-600">{currentNode.description}</p>

              {currentLearnPathItem ? (
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
                  <span className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                    {currentLearnPathItem.rationale_source === "llm" ? "LLM-phrased" : "Template"}
                  </span>
                  <span>{currentLearnPathItem.rationale_text}</span>
                </div>
              ) : null}

              {showStudyNote ? (
                <div
                  id={studyNotePanelId}
                  className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-4 text-sm text-slate-800"
                >
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Study Note
                  </p>
                  {currentNode.study_note_md ? (
                    renderStudyNote(currentNode.study_note_md)
                  ) : (
                    <p className="mt-1 leading-relaxed">
                      Focus on core invariants, base cases, and time/space bounds before attempting
                      harder items.
                    </p>
                  )}
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {isPersistentGap && error?.source !== "context" ? (
        <div
          role="status"
          className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
        >
          <p className="font-semibold">Persistent Gap Flagged</p>
          <p className="mt-1">
            {currentMastery !== undefined
              ? `Recent misses: ${currentMastery.recent_misses_last_5} of last 5 practice/reassess attempts across ${currentMastery.attempt_count} total attempts. `
              : ""}
            Reach 80% mastery or answer 3 consecutive non-repeat items (or 2 reassess items)
            correctly to clear.
          </p>
          {weakPrereqs.length > 0 ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold">Weak prerequisites to revisit:</span>
              {weakPrereqs.map((prereq) => (
                <button
                  key={prereq}
                  type="button"
                  onClick={() => handleConceptChange(prereq)}
                  className="min-h-10 rounded border border-amber-400 bg-white px-2.5 py-1 text-xs font-semibold text-amber-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-900"
                >
                  Practice {nodeTitle(prereq)}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <div className="space-y-3">
          <ErrorBanner
            title={
              isAuthError
                ? "Session token rejected"
                : error.source === "context"
                  ? "Could not load practice workspace"
                  : "Practice request failed"
            }
            message={error.message}
            code={error.code}
            onRetry={error.source === "submit" ? undefined : handleRetryError}
          />
          {isAuthError ? (
            <button
              type="button"
              onClick={onGoOnboarding}
              className="min-h-11 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              Switch or Create Profile
            </button>
          ) : null}
        </div>
      ) : null}

      {loadingQuestion ? (
        <LoadingSkeleton label="Loading next adaptive question..." />
      ) : error?.source !== "context" && practiceNext ? (
        <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-slate-900 px-2.5 py-0.5 text-xs font-semibold uppercase text-white">
                {practiceNext.mode}
              </span>
              {practiceNext.is_repeat ? (
                <span className="rounded border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-950">
                  Review repeat
                </span>
              ) : null}
            </div>
            {practiceNext.is_repeat ? (
              <span className="text-xs text-slate-600">
                Repeat item: updates BKT without advancing promotion streak.
              </span>
            ) : null}
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <QuestionRenderer
              question={practiceNext.question}
              value={answer}
              onChange={(val) => {
                setAnswer(val);
                if (validationError) setValidationError(null);
              }}
              disabled={submitting || assessResult !== null}
            />

            {validationError ? (
              <p role="alert" className="text-sm font-medium text-red-700">
                {validationError}
              </p>
            ) : null}

            {assessResult === null ? (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={onGoDashboard}
                  className="min-h-11 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                >
                  Back to Dashboard
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-11 rounded-md bg-slate-900 px-5 py-2 text-sm font-semibold text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:opacity-60"
                >
                  {submitting ? "Grading..." : "Check Answer"}
                </button>
              </div>
            ) : null}
          </form>

          {assessResult ? (
            <div
              role="status"
              className={`space-y-3 rounded-lg border p-5 ${
                assessResult.is_correct
                  ? "border-emerald-300 bg-emerald-50 text-emerald-950"
                  : "border-red-300 bg-red-50 text-red-950"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold">
                  {assessResult.is_correct ? "Correct Answer" : "Incorrect Answer"}
                </h3>
                <span className="font-mono text-sm font-semibold">
                  BKT: {Math.round(assessResult.bkt_before * 100)}% &rarr;{" "}
                  {Math.round(assessResult.bkt_after * 100)}%
                </span>
              </div>

              <p className="text-sm leading-relaxed">{assessResult.solution_explanation}</p>

              {assessResult.should_revisit_prereq ? (
                <div className="rounded-md border border-amber-300 bg-white p-3 text-xs text-amber-950">
                  <p className="font-semibold">
                    Recommended: Revisit weak prerequisite concepts before advancing.
                  </p>
                  {weakPrereqs.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {weakPrereqs.map((prereq) => (
                        <button
                          key={prereq}
                          type="button"
                          onClick={() => handleConceptChange(prereq)}
                          className="min-h-10 rounded border border-amber-300 bg-amber-50 px-2.5 py-1 font-semibold hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-900"
                        >
                          Switch to {nodeTitle(prereq)}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => loadNextQuestion("practice")}
                  className="min-h-11 rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                >
                  Next Practice Question
                </button>
                <button
                  type="button"
                  onClick={() => loadNextQuestion("reassess")}
                  className="min-h-11 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                >
                  Reassess Concept
                </button>
                {learnpath?.items[0] && learnpath.items[0].concept_id !== activeConcept ? (
                  <button
                    type="button"
                    onClick={() => handleConceptChange(learnpath.items[0].concept_id)}
                    className="min-h-11 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                  >
                    Switch to Top Recommendation: {nodeTitle(learnpath.items[0].concept_id)}
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
