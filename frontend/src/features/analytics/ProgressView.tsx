import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ApiError,
  fetchCourse,
  fetchCourseGraph,
  fetchProgress,
} from "../../api/client";
import { useSession } from "../../api/sessionContext";
import type {
  CourseThresholds,
  ProgressResponse,
} from "../../api/types";
import { EmptyState, ErrorBanner, LoadingSkeleton } from "../../components/StatusStates";
import {
  buildCoBarData,
  buildMasteryTimeline,
  formatCompactUtc,
  formatDeltaPct,
  formatPct,
  isAnalyticsAbortError,
  summarizeDeltas,
  type CoBarPoint,
} from "./progressData";

export interface ProgressViewProps {
  onStartDiagnostic?: () => void;
}

type DeltaSortKey = "concept" | "delta" | "attempts";

const DEFAULT_THRESHOLDS: CourseThresholds = {
  weak_below: 0.6,
  mastered_at: 0.8,
};

const LINE_COLORS: readonly string[] = [
  "#0f172a",
  "#4f46e5",
  "#047857",
  "#d97706",
  "#b91c1c",
  "#0369a1",
];

function barColor(pct: number, hasAttempts: boolean, thresholds: CourseThresholds): string {
  if (!hasAttempts) return "#cbd5e1";
  if (pct >= thresholds.mastered_at * 100) return "#047857";
  if (pct >= thresholds.weak_below * 100) return "#d97706";
  return "#b91c1c";
}

export function ProgressView({ onStartDiagnostic }: ProgressViewProps) {
  const { activeSession, mockMode } = useSession();
  const headingId = useId();
  const filterId = useId();
  const sortId = useId();

  const abortRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);

  const [progress, setProgress] = useState<ProgressResponse | null>(null);
  const [titleBySlug, setTitleBySlug] = useState<Record<string, string>>({});
  const [thresholds, setThresholds] = useState<CourseThresholds>(DEFAULT_THRESHOLDS);
  const [selectedConcept, setSelectedConcept] = useState<string>("all");
  const [deltaSort, setDeltaSort] = useState<DeltaSortKey>("delta");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);

  const loadData = useCallback(async () => {
    const runMockMode = mockMode;
    abortRef.current?.abort();
    const seq = seqRef.current + 1;
    seqRef.current = seq;

    setProgress(null);
    setTitleBySlug({});
    setThresholds(DEFAULT_THRESHOLDS);
    setSelectedConcept("all");
    setError(null);

    if (!activeSession) {
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);

    try {
      const [progressData, courseData, graphData] = await Promise.all([
        fetchProgress(
          activeSession.learner_id,
          activeSession.session_token,
          controller.signal,
          { mockMode: runMockMode },
        ),
        fetchCourse(activeSession.course_slug, controller.signal, { mockMode: runMockMode }),
        fetchCourseGraph(activeSession.course_slug, controller.signal, { mockMode: runMockMode }),
      ]);
      if (seqRef.current !== seq) return;

      const titles: Record<string, string> = {};
      for (const node of graphData.nodes) {
        titles[node.concept_id] = node.title;
      }

      setProgress(progressData);
      setThresholds(courseData.thresholds);
      setTitleBySlug(titles);
    } catch (err) {
      if (isAnalyticsAbortError(err) || seqRef.current !== seq) return;
      if (err instanceof ApiError) {
        setError({ message: err.detail, code: `HTTP ${err.status}` });
      } else {
        setError({
          message: err instanceof Error ? err.message : "Failed to load progress analytics.",
        });
      }
    } finally {
      if (seqRef.current === seq) {
        setLoading(false);
      }
    }
  }, [activeSession, mockMode]);

  useEffect(() => {
    void loadData();
    return () => {
      seqRef.current += 1;
      abortRef.current?.abort();
    };
  }, [loadData]);

  const trackedConcepts = useMemo(() => {
    if (!progress) return [];
    const set = new Set<string>();
    for (const point of progress.series) set.add(point.concept_id);
    return [...set].sort();
  }, [progress]);

  const timeline = useMemo(
    () => (progress ? buildMasteryTimeline(progress.series, selectedConcept) : { rows: [], conceptIds: [] }),
    [progress, selectedConcept],
  );

  const coData = useMemo(
    () => (progress ? buildCoBarData(progress.co_accuracy) : []),
    [progress],
  );

  const summary = useMemo(
    () => (progress ? summarizeDeltas(progress.deltas) : null),
    [progress],
  );

  const sortedDeltas = useMemo(() => {
    if (!progress) return [];
    const copy = [...progress.deltas];
    copy.sort((a, b) => {
      if (deltaSort === "delta") return b.delta - a.delta || a.concept_id.localeCompare(b.concept_id);
      if (deltaSort === "attempts") {
        return b.attempt_count - a.attempt_count || a.concept_id.localeCompare(b.concept_id);
      }
      return a.concept_id.localeCompare(b.concept_id);
    });
    return copy;
  }, [progress, deltaSort]);

  const recentAttempts = useMemo(() => {
    if (!progress) return [];
    return [...progress.series].reverse().slice(0, 15);
  }, [progress]);

  if (!activeSession) {
    return (
      <section aria-labelledby={headingId} className="space-y-4 rounded-lg border border-slate-200 bg-white p-6">
        <h2 id={headingId} className="text-xl font-semibold text-slate-900">
          Progress Analytics
        </h2>
        <EmptyState
          title="No active learner profile"
          description="Create or select a learner profile on the Dashboard and complete a diagnostic to inspect mastery trajectories and Course Outcome accuracy."
          action={
            onStartDiagnostic ? (
              <button
                type="button"
                onClick={onStartDiagnostic}
                className="min-h-10 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                Go to Diagnostic
              </button>
            ) : undefined
          }
        />
      </section>
    );
  }

  if (loading) {
    return <LoadingSkeleton label="Loading progress analytics..." />;
  }

  if (error) {
    return (
      <ErrorBanner
        title="Unable to load progress analytics"
        message={error.message}
        code={error.code}
        onRetry={() => void loadData()}
      />
    );
  }

  if (!progress || progress.series.length === 0) {
    return (
      <section aria-labelledby={headingId} className="space-y-4 rounded-lg border border-slate-200 bg-white p-6">
        <h2 id={headingId} className="text-xl font-semibold text-slate-900">
          Progress Analytics
        </h2>
        <EmptyState
          title="No recorded attempts yet"
          description="Complete a diagnostic or practice question to start tracking BKT mastery changes over time and Course Outcome accuracy."
          action={
            onStartDiagnostic ? (
              <button
                type="button"
                onClick={onStartDiagnostic}
                className="min-h-10 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                Start Diagnostic
              </button>
            ) : undefined
          }
        />
      </section>
    );
  }

  const displayTotalAttempts =
    progress.deltas.length > 0 && summary ? summary.totalAttempts : progress.series.length;
  const lineKeys = selectedConcept === "all" ? timeline.conceptIds : [selectedConcept];

  return (
    <section
      aria-labelledby={headingId}
      className="space-y-6 rounded-lg border border-slate-200 bg-white p-4 shadow-xs sm:p-6"
    >
      <header className="space-y-1">
        <h2 id={headingId} className="text-xl font-semibold text-slate-900">
          Progress Analytics
        </h2>
        <p className="text-sm text-slate-600">
          Derived from append-only attempt records for <span className="font-medium text-slate-900">{activeSession.name}</span>.
          Pre-baseline is each concept&apos;s first recorded <code className="font-mono">bkt_after</code> score.
        </p>
      </header>

      {summary ? (
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <dt className="text-xs text-slate-600">Total attempts</dt>
            <dd className="mt-1 font-mono text-lg font-semibold text-slate-900">
              {displayTotalAttempts}
            </dd>
          </div>
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
            <dt className="text-xs text-emerald-800">Improved concepts</dt>
            <dd className="mt-1 font-mono text-lg font-semibold text-emerald-950">
              {summary.improvedCount}
            </dd>
          </div>
          <div className="rounded-lg border border-red-200 bg-red-50 p-3">
            <dt className="text-xs text-red-800">Declined concepts</dt>
            <dd className="mt-1 font-mono text-lg font-semibold text-red-950">
              {summary.declinedCount}
            </dd>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <dt className="text-xs text-slate-600">Mean pre to latest delta</dt>
            <dd className="mt-1 font-mono text-lg font-semibold text-slate-900">
              {summary.meanDelta !== null ? formatDeltaPct(summary.meanDelta) : "N/A"}
            </dd>
          </div>
        </dl>
      ) : null}

      <div className="space-y-3 rounded-lg border border-slate-200 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Mastery Over Time</h3>
            <p className="text-xs text-slate-600">
              Ordered attempt sequence showing posterior BKT mastery (%) per concept ({timeline.rows.length} plotted {timeline.rows.length === 1 ? "attempt" : "attempts"}).
            </p>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor={filterId} className="text-xs font-medium text-slate-700">
              Concept filter
            </label>
            <select
              id={filterId}
              value={selectedConcept}
              onChange={(e) => setSelectedConcept(e.target.value)}
              className="min-h-9 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              <option value="all">All tracked concepts ({trackedConcepts.length})</option>
              {trackedConcepts.map((slug) => (
                <option key={slug} value={slug}>
                  {titleBySlug[slug] ?? slug}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="h-72 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={timeline.rows} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#475569" }} />
              <YAxis
                domain={[0, 100]}
                tick={{ fontSize: 11, fill: "#475569" }}
                tickFormatter={(v: number) => `${v}%`}
              />
              <Tooltip
                formatter={(value, name) => [`${String(value)}%`, String(name)]}
                labelFormatter={(_label, payload) => {
                  const row = payload?.[0]?.payload as Record<string, unknown> | undefined;
                  if (!row) return "";
                  const slug = typeof row.concept_id === "string" ? row.concept_id : "";
                  const mode = typeof row.mode === "string" ? row.mode : "";
                  const title = titleBySlug[slug] ?? slug;
                  return `${title} (${mode})`;
                }}
              />
              <Legend />
              <ReferenceLine
                y={thresholds.weak_below * 100}
                stroke="#b91c1c"
                strokeDasharray="4 4"
                label={{ value: "Weak", position: "insideTopRight", fontSize: 10, fill: "#b91c1c" }}
              />
              <ReferenceLine
                y={thresholds.mastered_at * 100}
                stroke="#047857"
                strokeDasharray="4 4"
                label={{
                  value: "Mastered",
                  position: "insideTopRight",
                  fontSize: 10,
                  fill: "#047857",
                }}
              />
              {lineKeys.map((key, idx) => (
                <Line
                  key={key}
                  type="monotone"
                  dataKey={key}
                  name={titleBySlug[key] ?? key}
                  stroke={LINE_COLORS[idx % LINE_COLORS.length]}
                  strokeWidth={2}
                  connectNulls
                  dot={{ r: 3 }}
                  activeDot={{ r: 5 }}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="space-y-3 rounded-lg border border-slate-200 p-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Course Outcome Attainment</h3>
          <p className="text-xs text-slate-600">
            Attempt accuracy grouped by Course Outcome.
          </p>
        </div>

        {coData.length > 0 ? (
          <>
            <div className="h-64 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={coData} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="code" tick={{ fontSize: 11, fill: "#475569" }} />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fontSize: 11, fill: "#475569" }}
                    tickFormatter={(v: number) => `${v}%`}
                  />
                  <Tooltip
                    formatter={(_value, _name, item) => {
                      const row = item.payload as CoBarPoint | undefined;
                      if (!row || !row.hasAttempts) return ["No attempts", "Accuracy"];
                      return [
                        `${row.accuracyPct}% (${row.correctCount}/${row.totalCount})`,
                        "Accuracy",
                      ];
                    }}
                  />
                  <Bar dataKey="accuracyPct" name="Accuracy %">
                    {coData.map((entry) => (
                      <Cell
                        key={entry.code}
                        fill={barColor(entry.accuracyPct, entry.hasAttempts, thresholds)}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              {coData.map((entry) => (
                <div
                  key={entry.code}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1"
                >
                  <span className="font-semibold text-slate-900">{entry.code}:</span>{" "}
                  <span className="font-mono text-slate-700">
                    {entry.hasAttempts
                      ? `${entry.accuracyPct}% (${entry.correctCount}/${entry.totalCount})`
                      : "No attempts"}
                  </span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="rounded-md border border-dashed border-slate-300 bg-slate-50 px-3 py-4 text-center text-xs text-slate-600">
            No Course Outcome accuracy records returned yet.
          </p>
        )}
      </div>

      <div className="space-y-3 rounded-lg border border-slate-200 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Pre to Latest Mastery Deltas</h3>
            <p className="text-xs text-slate-600">
              Honest comparison between each concept&apos;s first recorded attempt and latest BKT score.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor={sortId} className="text-xs font-medium text-slate-700">
              Sort by
            </label>
            <select
              id={sortId}
              value={deltaSort}
              onChange={(e) => setDeltaSort(e.target.value as DeltaSortKey)}
              className="min-h-9 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              <option value="delta">Largest delta</option>
              <option value="attempts">Most attempts</option>
              <option value="concept">Concept ID</option>
            </select>
          </div>
        </div>

        {sortedDeltas.length > 0 ? (
          <div className="overflow-x-auto rounded-md border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 text-slate-700">
                <tr>
                  <th className="px-3 py-2 font-semibold">Concept</th>
                  <th className="px-3 py-2 font-semibold">Pre BKT</th>
                  <th className="px-3 py-2 font-semibold">Latest BKT</th>
                  <th className="px-3 py-2 font-semibold">Delta</th>
                  <th className="px-3 py-2 font-semibold">Attempts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {sortedDeltas.map((row) => (
                  <tr key={row.concept_id}>
                    <td className="px-3 py-2">
                      <p className="font-medium text-slate-900">
                        {titleBySlug[row.concept_id] ?? row.concept_id}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">{row.concept_id}</p>
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-700">{formatPct(row.pre_bkt)}</td>
                    <td className="px-3 py-2 font-mono font-medium text-slate-900">
                      {formatPct(row.latest_bkt)}
                    </td>
                    <td
                      className={`px-3 py-2 font-mono font-semibold ${
                        row.delta > 0.0005
                          ? "text-emerald-800"
                          : row.delta < -0.0005
                            ? "text-red-800"
                            : "text-slate-600"
                      }`}
                    >
                      {formatDeltaPct(row.delta)}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-700">{row.attempt_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="rounded-md border border-dashed border-slate-300 bg-slate-50 px-3 py-4 text-center text-xs text-slate-600">
            No per-concept delta records returned yet.
          </p>
        )}
      </div>

      <div className="space-y-3 rounded-lg border border-slate-200 p-4">
        <h3 className="text-sm font-semibold text-slate-900">
          Recent Attempts (Latest {recentAttempts.length})
        </h3>
        <div className="overflow-x-auto rounded-md border border-slate-200">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-slate-700">
              <tr>
                <th className="px-3 py-2 font-semibold">Timestamp</th>
                <th className="px-3 py-2 font-semibold">Concept</th>
                <th className="px-3 py-2 font-semibold">Mode</th>
                <th className="px-3 py-2 font-semibold">Outcome</th>
                <th className="px-3 py-2 font-semibold">BKT After</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {recentAttempts.map((attempt, idx) => (
                <tr key={`${attempt.timestamp}-${attempt.concept_id}-${idx}`}>
                  <td
                    title={attempt.timestamp}
                    className="whitespace-nowrap px-3 py-2 font-mono text-slate-600"
                  >
                    {formatCompactUtc(attempt.timestamp)}
                  </td>
                  <td className="px-3 py-2 font-mono text-slate-900">{attempt.concept_id}</td>
                  <td className="px-3 py-2 font-mono text-slate-600">{attempt.mode}</td>
                  <td className="px-3 py-2">
                    {attempt.is_correct ? (
                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-medium text-emerald-900">
                        Correct
                      </span>
                    ) : (
                      <span className="rounded bg-red-100 px-1.5 py-0.5 font-medium text-red-900">
                        Wrong
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 font-mono font-medium text-slate-900">
                    {formatPct(attempt.bkt_after)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
