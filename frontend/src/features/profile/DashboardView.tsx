import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  fetchCourseGraph,
  fetchLearnerProfile,
  fetchLearnPath,
} from "../../api/client";
import type { MasteryChartDatum } from "./MasteryBarChart";

const MasteryBarChart = lazy(() =>
  import("./MasteryBarChart").then((m) => ({ default: m.MasteryBarChart })),
);
import { useSession } from "../../api/sessionContext";
import type {
  ConceptNode,
  LearnPathBucket,
  LearnPathResponse,
  LearnerProfile,
  MasteryStatus,
} from "../../api/types";
import { EmptyState, ErrorBanner, LoadingSkeleton } from "../../components/StatusStates";
import { OnboardingPanel } from "../onboarding/OnboardingPanel";

interface DashboardViewProps {
  onStartDiagnostic: () => void;
  onPracticeConcept: (conceptSlug?: string) => void;
}

const BUCKET_LABELS: Record<LearnPathBucket, { label: string; style: string }> = {
  observed_root_gap: {
    label: "Observed Root Gap",
    style: "border-red-300 bg-red-50 text-red-900",
  },
  observed_downstream_gap: {
    label: "Downstream Gap",
    style: "border-amber-300 bg-amber-50 text-amber-950",
  },
  inferred_weak: {
    label: "Inferred Weak",
    style: "border-orange-300 bg-orange-50 text-orange-950",
  },
  developing: {
    label: "Developing",
    style: "border-sky-300 bg-sky-50 text-sky-900",
  },
};

function statusLabel(status: MasteryStatus): { label: string; style: string } {
  if (status === "observed") {
    return { label: "Observed", style: "bg-slate-900 text-white" };
  }
  if (status === "inferred") {
    return { label: "Inferred", style: "bg-indigo-100 text-indigo-900" };
  }
  return { label: "Unseen", style: "bg-slate-100 text-slate-700" };
}

function masteryBandLabel(score: number, status: MasteryStatus): { label: string; style: string } {
  if (status === "unseen") {
    return { label: "Unseen", style: "text-slate-600" };
  }
  if (score >= 0.8) {
    return { label: "Mastered", style: "text-emerald-800" };
  }
  if (score >= 0.6) {
    return { label: "Developing", style: "text-sky-800" };
  }
  return { label: "Weak / Gap", style: "text-red-800" };
}

export function DashboardView({ onStartDiagnostic, onPracticeConcept }: DashboardViewProps) {
  const { activeSession, mockMode } = useSession();

  const requestGenRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [profile, setProfile] = useState<LearnerProfile | null>(null);
  const [learnpath, setLearnpath] = useState<LearnPathResponse | null>(null);
  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ message: string; code?: string; status?: number } | null>(
    null,
  );
  const [showProfiles, setShowProfiles] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const reload = useCallback(() => {
    setRefreshNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    requestGenRef.current += 1;
    const gen = requestGenRef.current;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;

    setProfile(null);
    setLearnpath(null);
    setNodes([]);
    setError(null);

    if (!activeSession) {
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    const runMockMode = mockMode;
    setLoading(true);

    Promise.all([
      fetchLearnerProfile(
        activeSession.learner_id,
        activeSession.session_token,
        controller.signal,
        { mockMode: runMockMode },
      ),
      fetchLearnPath(activeSession.learner_id, activeSession.session_token, controller.signal, {
        mockMode: runMockMode,
      }),
      fetchCourseGraph(activeSession.course_slug, controller.signal, { mockMode: runMockMode }),
    ])
      .then(([profileData, learnpathData, graphData]) => {
        if (requestGenRef.current !== gen) return;
        setProfile(profileData);
        setLearnpath(learnpathData);
        setNodes(graphData.nodes);
      })
      .catch((err: unknown) => {
        if (requestGenRef.current !== gen) return;
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setError({
          message: err instanceof ApiError ? err.detail : "Could not load learner dashboard.",
          code: err instanceof ApiError ? err.code : undefined,
          status: err instanceof ApiError ? err.status : undefined,
        });
      })
      .finally(() => {
        if (requestGenRef.current === gen && !controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      requestGenRef.current += 1;
      controller.abort();
    };
  }, [activeSession, mockMode, refreshNonce]);

  if (!activeSession) {
    return (
      <div className="space-y-4">
        <OnboardingPanel onStartDiagnostic={onStartDiagnostic} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-4">
        <ErrorBanner
          title={
            error.status === 401 || error.status === 403
              ? "Session token rejected"
              : "Dashboard unavailable"
          }
          message={error.message}
          code={error.code}
          onRetry={reload}
        />
        <OnboardingPanel onStartDiagnostic={onStartDiagnostic} />
      </div>
    );
  }

  if (loading || !profile) {
    return <LoadingSkeleton label="Loading learner profile and learning path..." />;
  }

  const nodeTitle = (conceptId: string): string =>
    nodes.find((n) => n.concept_id === conceptId)?.title ?? conceptId;

  const hasAssessedAnything =
    profile !== null && (profile.summary.observed_count > 0 || profile.summary.inferred_count > 0);

  const orderedNodes = [...nodes].sort(
    (a, b) => a.tier - b.tier || a.concept_id.localeCompare(b.concept_id),
  );

  const masteryChartData: MasteryChartDatum[] = orderedNodes
    .map((node) => {
      const m = profile.concepts[node.concept_id];
      if (!m || m.status === "unseen") return null;
      return {
        conceptId: node.concept_id,
        title: node.title,
        shortLabel:
          node.title.length > 14 ? `${node.title.slice(0, 12)}...` : node.title,
        masteryPct: Math.round(m.mastery_score * 100),
        status: m.status,
        score: m.mastery_score,
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">
              {profile?.name ?? activeSession.name}&apos;s DS Mastery Dashboard
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Course: <span className="font-mono font-medium">{activeSession.course_slug}</span>
              {activeSession.target_date ? ` · Target date: ${activeSession.target_date}` : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onStartDiagnostic}
              className="min-h-10 rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              {hasAssessedAnything ? "Retake Diagnostic" : "Start Diagnostic"}
            </button>
            <button
              type="button"
              aria-expanded={showProfiles}
              aria-controls="profile-manager-panel"
              onClick={() => setShowProfiles((prev) => !prev)}
              className="min-h-10 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              {showProfiles ? "Hide Profiles" : "Manage Profiles"}
            </button>
          </div>
        </div>

          <dl className="mt-6 grid grid-cols-2 gap-3 border-t border-slate-100 pt-5 lg:grid-cols-4">
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 sm:p-4">
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-600">
                Observed Concepts
              </dt>
              <dd className="mt-1 text-2xl font-semibold text-slate-900">
                {profile.summary.observed_count}
              </dd>
              <dd className="text-xs text-slate-600">Directly tested via answers</dd>
            </div>
            <div className="rounded-md border border-indigo-200 bg-indigo-50 p-3 sm:p-4">
              <dt className="text-xs font-medium uppercase tracking-wide text-indigo-800">
                Inferred Concepts
              </dt>
              <dd className="mt-1 text-2xl font-semibold text-indigo-950">
                {profile.summary.inferred_count}
              </dd>
              <dd className="text-xs text-indigo-800">Estimated from prerequisites</dd>
            </div>
            <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 sm:p-4">
              <dt className="text-xs font-medium uppercase tracking-wide text-emerald-800">
                Mastered (&ge; 80%)
              </dt>
              <dd className="mt-1 text-2xl font-semibold text-emerald-950">
                {profile.summary.mastered_count}
              </dd>
              <dd className="text-xs text-emerald-800">Observed mastery threshold met</dd>
            </div>
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3 sm:p-4">
              <dt className="text-xs font-medium uppercase tracking-wide text-amber-900">
                Persistent Gaps
              </dt>
              <dd className="mt-1 text-2xl font-semibold text-amber-950">
                {profile.summary.persistent_gap_count}
              </dd>
              <dd className="text-xs text-amber-900">Repeated misses in practice</dd>
            </div>
          </dl>
      </section>

      {showProfiles ? (
        <div id="profile-manager-panel">
          <OnboardingPanel onStartDiagnostic={onStartDiagnostic} />
        </div>
      ) : null}

      <section
        aria-labelledby="learnpath-heading"
        className="rounded-lg border border-slate-200 bg-white p-6 shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 id="learnpath-heading" className="text-lg font-semibold text-slate-900">
              Your Learning Path
            </h3>
            <p className="mt-0.5 text-sm text-slate-600">
              Ranked deterministically by root prerequisite gaps, DAG tier, and BKT mastery.
            </p>
          </div>
          {learnpath && learnpath.root_gaps.length > 0 ? (
            <span className="rounded-md border border-red-200 bg-red-50 px-3 py-1 text-xs font-semibold text-red-900">
              {learnpath.root_gaps.length} Root Gap{learnpath.root_gaps.length === 1 ? "" : "s"}
            </span>
          ) : null}
        </div>

        {!hasAssessedAnything ? (
          <div className="mt-4">
            <EmptyState
              title="Run a diagnostic to generate your personalized path"
              description="Take a 12-item Quick Diagnostic or 20-item Full Diagnostic to establish your baseline BKT scores across the DS DAG."
              action={
                <button
                  type="button"
                  onClick={onStartDiagnostic}
                  className="min-h-10 rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                >
                  Take Diagnostic Now
                </button>
              }
            />
          </div>
        ) : learnpath?.status === "all_mastered" ? (
          <div className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 p-6 text-emerald-950">
            <h4 className="text-base font-semibold">All 20 DS Concepts Mastered</h4>
            <p className="mt-1 text-sm text-emerald-900">
              Every concept is Observed at 80% or higher. You can still select any topic in Practice
              for extra review or reassess anytime.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onPracticeConcept(orderedNodes[0]?.concept_id)}
                className="min-h-10 rounded-md bg-emerald-900 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-950"
              >
                Review in Practice
              </button>
            </div>
          </div>
        ) : learnpath && learnpath.items.length > 0 ? (
          <ol className="mt-4 space-y-3">
            {learnpath.items.map((item, idx) => {
              const bucketInfo = BUCKET_LABELS[item.bucket];
              const st = statusLabel(item.status);
              const pct = Math.round(item.mastery_score * 100);
              return (
                <li
                  key={item.concept_id}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-slate-500">
                          #{idx + 1}
                        </span>
                        <h4 className="text-base font-semibold text-slate-900">
                          {nodeTitle(item.concept_id)}
                        </h4>
                        <span
                          className={`rounded border px-2 py-0.5 text-xs font-semibold ${bucketInfo.style}`}
                        >
                          {bucketInfo.label}
                        </span>
                        <span className={`rounded px-2 py-0.5 text-xs font-semibold ${st.style}`}>
                          {st.label}
                        </span>
                        <span className="rounded border border-slate-300 bg-white px-2 py-0.5 text-xs capitalize text-slate-700">
                          {item.target_difficulty}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                        <span className="font-semibold text-slate-900">Mastery: {pct}%</span>
                        <span>·</span>
                        <span>COs: {item.co_ids.join(", ")}</span>
                        <span className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                          {item.rationale_source === "llm" ? "LLM-phrased" : "Template"}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onPracticeConcept(item.concept_id)}
                      className="min-h-10 shrink-0 rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                    >
                      {idx === 0 ? "Start Next Topic" : "Practice"}
                    </button>
                  </div>

                  <p className="mt-2 text-sm text-slate-700">{item.rationale_text}</p>

                  {item.root_gaps.length > 0 ? (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-amber-950">
                      <span className="font-semibold">Upstream weak prerequisites:</span>
                      {item.root_gaps.map((rootId) => (
                        <button
                          key={rootId}
                          type="button"
                          onClick={() => onPracticeConcept(rootId)}
                          className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 font-mono font-medium hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-900"
                        >
                          {nodeTitle(rootId)}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="mt-4 text-sm text-slate-600">No learning path items queued right now.</p>
        )}
      </section>

      {profile && masteryChartData.length > 0 ? (
        <section
          aria-labelledby="mastery-chart-heading"
          className="rounded-lg border border-slate-200 bg-white p-6 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 id="mastery-chart-heading" className="text-lg font-semibold text-slate-900">
                Concept Mastery Overview
              </h3>
              <p className="mt-0.5 text-sm text-slate-600">
                Observed and inferred BKT probabilities across assessed DS concepts (weak &lt; 60%,
                mastered &ge; 80%).
              </p>
            </div>
            <div className="flex flex-wrap gap-2 text-xs text-slate-700">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#047857]" aria-hidden="true" />
                Mastered
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#0284c7]" aria-hidden="true" />
                Developing
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#b91c1c]" aria-hidden="true" />
                Weak
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#6366f1]" aria-hidden="true" />
                Inferred
              </span>
            </div>
          </div>

          <Suspense fallback={<div className="mt-4 h-64 animate-pulse rounded-md bg-slate-100" />}>
            <MasteryBarChart data={masteryChartData} />
          </Suspense>
        </section>
      ) : null}

      {profile ? (
        <section
          aria-labelledby="co-heading"
          className="rounded-lg border border-slate-200 bg-white p-6 shadow-xs"
        >
          <h3 id="co-heading" className="text-lg font-semibold text-slate-900">
            Course Outcome Readiness (Observed Only)
          </h3>
          <p className="mt-0.5 text-sm text-slate-600">
            Averages strictly over directly observed concepts; inferred priors are excluded from CO
            readiness.
          </p>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {profile.co_readiness.map((co) => {
              const pct = co.observed_mean !== null ? Math.round(co.observed_mean * 100) : null;
              return (
                <div key={co.code} className="rounded-md border border-slate-200 bg-slate-50 p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900">{co.code}</span>
                    <span className="text-xs font-medium text-slate-600">
                      Coverage: {co.observed_count}/{co.total_count} observed
                    </span>
                  </div>
                  <p className="mt-2 text-2xl font-semibold text-slate-900">
                    {pct !== null ? `${pct}%` : "Not observed"}
                  </p>
                  <progress
                    max={100}
                    value={pct ?? 0}
                    aria-label={`${co.code} readiness`}
                    className="mt-2 h-2 w-full overflow-hidden rounded-full accent-slate-900"
                  />
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {profile && orderedNodes.length > 0 ? (
        <section
          aria-labelledby="concepts-table-heading"
          className="rounded-lg border border-slate-200 bg-white p-6 shadow-xs"
        >
          <h3 id="concepts-table-heading" className="text-lg font-semibold text-slate-900">
            All 20 DS Concepts
          </h3>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[600px] border-collapse text-left text-sm">
              <caption className="sr-only">Per-concept BKT mastery and assessment status</caption>
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-600">
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Concept
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Tier
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Status
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Mastery
                  </th>
                  <th scope="col" className="py-2 pr-4 font-semibold">
                    Difficulty
                  </th>
                  <th scope="col" className="py-2 text-right font-semibold">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orderedNodes.map((node) => {
                  const mastery = profile.concepts[node.concept_id];
                  const status = mastery?.status ?? "unseen";
                  const score = mastery?.mastery_score ?? 0.3;
                  const st = statusLabel(status);
                  const band = masteryBandLabel(score, status);
                  return (
                    <tr key={node.concept_id}>
                      <td className="py-2.5 pr-4">
                        <div className="font-medium text-slate-900">{node.title}</div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                          <span className="font-mono">{node.concept_id}</span>
                          {mastery?.is_persistent_gap ? (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900">
                              Persistent gap
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="py-2.5 pr-4 text-slate-700">T{node.tier}</td>
                      <td className="py-2.5 pr-4">
                        <span className={`rounded px-2 py-0.5 text-xs font-semibold ${st.style}`}>
                          {st.label}
                        </span>
                      </td>
                      <td className="py-2.5 pr-4">
                        <span className={`font-semibold ${band.style}`}>
                          {status === "unseen"
                            ? "--"
                            : `${Math.round(score * 100)}% (${band.label})`}
                        </span>
                      </td>
                      <td className="py-2.5 pr-4 capitalize text-slate-700">
                        {mastery?.target_difficulty ?? "easy"}
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => onPracticeConcept(node.concept_id)}
                          className="min-h-11 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                        >
                          Practice
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
