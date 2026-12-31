import { lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import { ApiError, fetchDiagnosticQuestions, submitDiagnostic } from "../../api/client";
import { useSession } from "../../api/sessionContext";
import type {
  DiagnosticAnswerItem,
  DiagnosticMode,
  DiagnosticSubmitResponse,
  Question,
} from "../../api/types";
import { QuestionRenderer } from "../../components/QuestionRenderer";
import { EmptyState, ErrorBanner, LoadingSkeleton } from "../../components/StatusStates";

const DiagnosticResultsChart = lazy(() =>
  import("./DiagnosticResultsChart").then((m) => ({ default: m.DiagnosticResultsChart })),
);

function formatElapsed(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  if (hours > 0) {
    return `${String(hours).padStart(2, "0")}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

interface DiagnosticViewProps {
  onGoOnboarding: () => void;
  onCompleteToDashboard: (result: DiagnosticSubmitResponse) => void;
  onPracticeConcept: (conceptSlug: string) => void;
}

interface DraftAnswer {
  answer: string;
  skipped: boolean;
}

interface CompletedSubmission {
  data: DiagnosticSubmitResponse;
  isMockPreview: boolean;
}

export function DiagnosticView({
  onGoOnboarding,
  onCompleteToDashboard,
  onPracticeConcept,
}: DiagnosticViewProps) {
  const { activeSession, mockMode } = useSession();
  const modeGroupId = useId();
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const requestGenRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [mode, setMode] = useState<DiagnosticMode>("quick");
  const [stage, setStage] = useState<
    "setup" | "loading" | "empty" | "quiz" | "review" | "results"
  >("setup");
  const [questions, setQuestions] = useState<Question[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, DraftAnswer>>({});
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submissionResult, setSubmissionResult] = useState<CompletedSubmission | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    requestGenRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setStage("setup");
    setQuestions([]);
    setCurrentIndex(0);
    setDrafts({});
    setError(null);
    setSubmitting(false);
    setSubmissionResult(null);
    setElapsedSeconds(0);
  }, [activeSession?.learner_id, mockMode]);

  useEffect(() => {
    if (stage !== "quiz") {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [stage]);

  useEffect(() => {
    return () => {
      requestGenRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  if (!activeSession) {
    return (
      <EmptyState
        title="No active learner profile"
        description="Create or select a learner profile first so AdaptGraph can record your diagnostic attempts and update concept mastery."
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

  const startDiagnostic = async (selectedMode: DiagnosticMode) => {
    const gen = ++requestGenRef.current;
    const runMockMode = mockMode;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setError(null);
    setStage("loading");
    try {
      const data = await fetchDiagnosticQuestions(
        activeSession.learner_id,
        activeSession.session_token,
        selectedMode,
        controller.signal,
        { mockMode: runMockMode },
      );
      if (requestGenRef.current !== gen) return;
      if (data.questions.length === 0) {
        setQuestions([]);
        setCurrentIndex(0);
        setDrafts({});
        setSubmissionResult(null);
        setStage("empty");
        return;
      }
      setQuestions(data.questions);
      setCurrentIndex(0);
      setDrafts({});
      setSubmissionResult(null);
      setElapsedSeconds(0);
      setStage("quiz");
      queueMicrotask(() => {
        if (requestGenRef.current === gen) {
          stepHeadingRef.current?.focus();
        }
      });
    } catch (err: unknown) {
      if (requestGenRef.current !== gen) return;
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError({
        message: err instanceof ApiError ? err.detail : "Could not load diagnostic questions.",
        code: err instanceof ApiError ? err.code : undefined,
      });
      setStage("setup");
    }
  };

  const currentQuestion = questions[currentIndex];

  const getDraft = (questionId: string): DraftAnswer =>
    drafts[questionId] ?? { answer: "", skipped: false };

  const updateAnswer = (questionId: string, nextAnswer: string) => {
    setDrafts((prev) => ({
      ...prev,
      [questionId]: { answer: nextAnswer, skipped: false },
    }));
  };

  const markSkipped = (questionId: string) => {
    setDrafts((prev) => ({
      ...prev,
      [questionId]: { answer: "", skipped: true },
    }));
    if (currentIndex < questions.length - 1) {
      setCurrentIndex((i) => i + 1);
      queueMicrotask(() => stepHeadingRef.current?.focus());
    } else {
      setStage("review");
    }
  };

  const goToStep = (nextIndex: number) => {
    setCurrentIndex(nextIndex);
    setStage("quiz");
    queueMicrotask(() => stepHeadingRef.current?.focus());
  };

  const answeredCount = questions.filter((q) => {
    const d = drafts[q.id];
    return d && !d.skipped && d.answer.trim().length > 0;
  }).length;
  const skippedCount = questions.filter((q) => drafts[q.id]?.skipped).length;
  const unansweredCount = questions.length - answeredCount - skippedCount;

  const handleSubmitAll = async () => {
    const gen = ++requestGenRef.current;
    const runMockMode = mockMode;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setError(null);
    setSubmitting(true);
    try {
      const payloadAnswers: DiagnosticAnswerItem[] = questions.map((q) => {
        const draft = drafts[q.id];
        if (!draft || draft.skipped || draft.answer.trim().length === 0) {
          return { question_id: q.id, answer: null, skipped: true };
        }
        return { question_id: q.id, answer: draft.answer.trim(), skipped: false };
      });

      const result = await submitDiagnostic(
        activeSession.learner_id,
        activeSession.session_token,
        { mode, answers: payloadAnswers },
        controller.signal,
        { mockMode: runMockMode },
      );
      if (requestGenRef.current !== gen) return;
      setSubmissionResult({ data: result, isMockPreview: runMockMode });
      setStage("results");
    } catch (err: unknown) {
      if (requestGenRef.current !== gen) return;
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError({
        message: err instanceof ApiError ? err.detail : "Failed to submit diagnostic answers.",
        code: err instanceof ApiError ? err.code : undefined,
      });
    } finally {
      if (requestGenRef.current === gen) {
        setSubmitting(false);
      }
    }
  };

  if (stage === "loading") {
    return <LoadingSkeleton label="Loading diagnostic questions..." />;
  }

  if (stage === "empty") {
    return (
      <EmptyState
        title="No diagnostic questions returned"
        description="The backend returned an empty question list for this diagnostic mode. Retry loading or return to mode selection."
        action={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => startDiagnostic(mode)}
              className="min-h-10 rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => setStage("setup")}
              className="min-h-10 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              Back to Mode Setup
            </button>
          </div>
        }
      />
    );
  }

  if (stage === "setup") {
    return (
      <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">DS Diagnostic Assessment</h2>
            <p className="mt-1 text-sm text-slate-600">
              Learner: <span className="font-semibold text-slate-900">{activeSession.name}</span>.
              Initialize per-concept BKT mastery scores and trace upstream prerequisite gaps.
            </p>
          </div>
        </div>

        {error ? (
          <div className="mt-4">
            <ErrorBanner
              title="Diagnostic load failed"
              message={error.message}
              code={error.code}
              onRetry={() => startDiagnostic(mode)}
            />
          </div>
        ) : null}

        <fieldset aria-labelledby={modeGroupId} className="mt-6 space-y-3">
          <legend id={modeGroupId} className="text-sm font-semibold text-slate-900">
            Choose diagnostic mode
          </legend>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label
              className={`flex cursor-pointer flex-col rounded-lg border p-4 transition-colors ${
                mode === "quick"
                  ? "border-slate-900 bg-slate-50"
                  : "border-slate-300 bg-white hover:border-slate-400"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <input
                  type="radio"
                  name="diagnostic-mode"
                  value="quick"
                  checked={mode === "quick"}
                  onChange={() => setMode("quick")}
                  className="h-4 w-4 accent-slate-900"
                />
                <span className="text-sm font-semibold text-slate-900">
                  Quick Diagnostic (Recommended)
                </span>
              </div>
              <p className="mt-2 pl-6 text-xs leading-relaxed text-slate-600">
                12 stratified items across Tiers 0 to 6 (~4 to 6 minutes). Unassessed nodes receive
                topologically inferred priors marked clearly as Inferred.
              </p>
            </label>

            <label
              className={`flex cursor-pointer flex-col rounded-lg border p-4 transition-colors ${
                mode === "full"
                  ? "border-slate-900 bg-slate-50"
                  : "border-slate-300 bg-white hover:border-slate-400"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <input
                  type="radio"
                  name="diagnostic-mode"
                  value="full"
                  checked={mode === "full"}
                  onChange={() => setMode("full")}
                  className="h-4 w-4 accent-slate-900"
                />
                <span className="text-sm font-semibold text-slate-900">Full Diagnostic</span>
              </div>
              <p className="mt-2 pl-6 text-xs leading-relaxed text-slate-600">
                20 questions (1 per concept across the entire DS DAG) so every concept starts as
                Observed.
              </p>
            </label>
          </div>
        </fieldset>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => startDiagnostic(mode)}
            className="min-h-11 rounded-md bg-slate-900 px-5 py-2 text-sm font-semibold text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            Start {mode === "quick" ? "Quick (12-Item)" : "Full (20-Item)"} Diagnostic
          </button>
        </div>
      </section>
    );
  }

  if (stage === "quiz" && currentQuestion) {
    const draft = getDraft(currentQuestion.id);
    const isLast = currentIndex === questions.length - 1;

    return (
      <section className="space-y-5 rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <h2
              ref={stepHeadingRef}
              tabIndex={-1}
              className="text-lg font-semibold text-slate-900 focus:outline-none"
            >
              Question {currentIndex + 1} of {questions.length}
            </h2>
            <p className="text-xs text-slate-600">
              {answeredCount} answered · {skippedCount} skipped · {unansweredCount} remaining
            </p>
          </div>

          <div className="flex w-full flex-col gap-2 sm:w-64 sm:items-end">
            <div
              role="timer"
              aria-live="off"
              aria-label={`Elapsed time ${formatElapsed(elapsedSeconds)}`}
              className="inline-flex w-fit items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs font-semibold tabular-nums text-slate-800"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                className="h-3.5 w-3.5 text-slate-600"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              >
                <circle cx="8" cy="8" r="6" />
                <path d="M8 4.75V8l2.25 1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>{formatElapsed(elapsedSeconds)}</span>
            </div>
            <label htmlFor="diagnostic-progress" className="sr-only">
              Diagnostic progress
            </label>
            <progress
              id="diagnostic-progress"
              max={questions.length}
              value={currentIndex + 1}
              className="h-2 w-full overflow-hidden rounded-full accent-slate-900"
            />
          </div>
        </div>

        <nav aria-label="Diagnostic questions" className="flex flex-wrap gap-1.5">
          {questions.map((q, idx) => {
            const d = drafts[q.id];
            const isCurrent = idx === currentIndex;
            const statusClass = isCurrent
              ? "border-slate-900 bg-slate-900 text-white"
              : d?.skipped
                ? "border-amber-300 bg-amber-50 text-amber-900"
                : d && d.answer.trim().length > 0
                  ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100";
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => goToStep(idx)}
                aria-current={isCurrent ? "step" : undefined}
                aria-label={`Go to question ${idx + 1}`}
                className={`h-8 min-w-8 rounded border px-2 text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${statusClass}`}
              >
                {idx + 1}
              </button>
            );
          })}
        </nav>

        <QuestionRenderer
          question={currentQuestion}
          value={draft.answer}
          onChange={(val) => updateAnswer(currentQuestion.id, val)}
          isSkipped={draft.skipped}
        />

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={currentIndex === 0}
              onClick={() => goToStep(currentIndex - 1)}
              className="min-h-11 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              onClick={() => markSkipped(currentQuestion.id)}
              className="min-h-11 rounded-md border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-900"
            >
              I don&apos;t know (Skip)
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {!isLast ? (
              <button
                type="button"
                onClick={() => goToStep(currentIndex + 1)}
                className="min-h-11 rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                Next Question
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStage("review")}
                className="min-h-11 rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                Review &amp; Submit
              </button>
            )}
          </div>
        </div>
      </section>
    );
  }

  if (stage === "review") {
    return (
      <section className="space-y-5 rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
        <h2 className="text-xl font-semibold text-slate-900">Review Before Submitting</h2>
        <p className="text-sm text-slate-600">
          Any unanswered items will be recorded as skipped (<code className="rounded bg-slate-100 px-1">skipped: true</code>),
          updating BKT conservatively without random-guess noise.
        </p>

        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-md border border-slate-200 bg-slate-50 p-4">
            <dt className="text-xs font-medium uppercase text-slate-500">Answered</dt>
            <dd className="mt-1 text-2xl font-semibold text-slate-900">{answeredCount}</dd>
          </div>
          <div className="rounded-md border border-slate-200 bg-amber-50 p-4">
            <dt className="text-xs font-medium uppercase text-amber-800">Marked Skipped</dt>
            <dd className="mt-1 text-2xl font-semibold text-amber-950">{skippedCount}</dd>
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50 p-4">
            <dt className="text-xs font-medium uppercase text-slate-500">Unanswered</dt>
            <dd className="mt-1 text-2xl font-semibold text-slate-900">{unansweredCount}</dd>
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50 p-4">
            <dt className="text-xs font-medium uppercase text-slate-500">Elapsed Time</dt>
            <dd className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900">
              {formatElapsed(elapsedSeconds)}
            </dd>
          </div>
        </dl>

        {error ? (
          <ErrorBanner
            title="Submission failed"
            message={error.message}
            code={error.code}
            onRetry={handleSubmitAll}
          />
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
          <button
            type="button"
            disabled={submitting}
            onClick={() => goToStep(0)}
            className="min-h-11 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            Back to Questions
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleSubmitAll}
            className="min-h-11 rounded-md bg-slate-900 px-5 py-2 text-sm font-semibold text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:opacity-60"
          >
            {submitting ? "Grading diagnostic..." : "Confirm & Submit Diagnostic"}
          </button>
        </div>
      </section>
    );
  }

  if (stage === "results" && submissionResult) {
    const { data: resultData, isMockPreview } = submissionResult;
    const totalCount = resultData.results.length;
    const correctCount = resultData.results.filter((r) => r.is_correct).length;
    const skippedResultCount = resultData.results.filter((r) => r.skipped).length;
    const incorrectCount = totalCount - correctCount - skippedResultCount;
    const accuracyPct = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;
    const firstRecommended = resultData.learnpath.items[0]?.concept_id;

    return (
      <section className="space-y-6 rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold text-slate-900">Diagnostic Complete</h2>
              {isMockPreview ? (
                <span className="rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-900">
                  Local Mock Preview
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-sm text-slate-600">
              {correctCount} of {totalCount} correct · {incorrectCount} incorrect ·{" "}
              {skippedResultCount} skipped · {resultData.profile.summary.observed_count} concepts
              Observed, {resultData.profile.summary.inferred_count} Inferred.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onCompleteToDashboard(resultData)}
              className="min-h-10 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              View Dashboard
            </button>
            {firstRecommended ? (
              <button
                type="button"
                onClick={() => onPracticeConcept(firstRecommended)}
                className="min-h-10 rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                Practice Next: {firstRecommended}
              </button>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-1 items-center gap-6 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2 sm:p-5">
          <div className="space-y-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-600">
                Diagnostic Score
              </p>
              <p className="mt-1 font-mono text-4xl font-semibold text-slate-900">
                {correctCount}/{totalCount}
              </p>
              <p className="mt-1 text-sm text-slate-600">
                {accuracyPct}% accuracy · Time taken:{" "}
                <span className="font-mono font-semibold tabular-nums text-slate-900">
                  {formatElapsed(elapsedSeconds)}
                </span>
              </p>
            </div>

            <dl className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-md border border-emerald-200 bg-white p-2.5">
                <dt className="text-xs font-medium text-emerald-800">Correct</dt>
                <dd className="mt-0.5 font-mono text-lg font-semibold text-emerald-950">
                  {correctCount}
                </dd>
              </div>
              <div className="rounded-md border border-red-200 bg-white p-2.5">
                <dt className="text-xs font-medium text-red-800">Incorrect</dt>
                <dd className="mt-0.5 font-mono text-lg font-semibold text-red-950">
                  {incorrectCount}
                </dd>
              </div>
              <div className="rounded-md border border-amber-200 bg-white p-2.5">
                <dt className="text-xs font-medium text-amber-800">Skipped</dt>
                <dd className="mt-0.5 font-mono text-lg font-semibold text-amber-950">
                  {skippedResultCount}
                </dd>
              </div>
            </dl>
          </div>

          <Suspense fallback={<div className="h-52 w-full animate-pulse rounded-md bg-slate-200" />}>
            <DiagnosticResultsChart
              correct={correctCount}
              incorrect={incorrectCount}
              skipped={skippedResultCount}
            />
          </Suspense>
        </div>

        {resultData.learnpath.root_gaps.length > 0 ? (
          <div className="rounded-md border border-amber-300 bg-amber-50 p-4">
            <h3 className="text-sm font-semibold text-amber-950">Identified Root Prerequisite Gaps</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              {resultData.learnpath.root_gaps.map((gap) => (
                <span
                  key={gap}
                  className="rounded bg-white px-2.5 py-1 font-mono text-xs font-semibold text-amber-950 shadow-2xs"
                >
                  {gap}
                </span>
              ))}
            </div>
          </div>
        ) : null}

        <div className="space-y-3">
          <h3 className="text-base font-semibold text-slate-900">Item Breakdown</h3>
          <ul className="space-y-3">
            {resultData.results.map((item) => (
              <li
                key={item.question_id}
                className="rounded-md border border-slate-200 bg-slate-50 p-4 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-700">
                      {item.concept_id}
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 text-xs font-semibold ${
                        item.skipped
                          ? "bg-amber-100 text-amber-900"
                          : item.is_correct
                            ? "bg-emerald-100 text-emerald-900"
                            : "bg-red-100 text-red-900"
                      }`}
                    >
                      {item.skipped ? "Skipped" : item.is_correct ? "Correct" : "Incorrect"}
                    </span>
                  </div>
                  <span className="font-mono text-xs text-slate-700">
                    BKT: {Math.round(item.bkt_before * 100)}% &rarr;{" "}
                    {Math.round(item.bkt_after * 100)}%
                  </span>
                </div>
                <p className="mt-2 text-slate-700">{item.solution_explanation}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>
    );
  }

  return null;
}
