import {
  extractStringArray,
  extractTraceEvents,
  formatScore,
  isRecord,
} from "./sandboxApi";

interface TraceSummaryViewProps {
  data: Record<string, unknown>;
  heading?: string;
}

function renderSingleTrace(data: Record<string, unknown>, keyPrefix: string) {
  const dagSummary = isRecord(data.dag_summary) ? data.dag_summary : data;
  const rootGaps = extractStringArray(dagSummary.root_gaps ?? data.root_gaps);
  const downstreamRaw = dagSummary.downstream_gaps ?? data.downstream_gaps;
  const downstreamList = Array.isArray(downstreamRaw)
    ? downstreamRaw.map((entry) => {
        if (typeof entry === "string") return entry;
        if (isRecord(entry) && typeof entry.concept_id === "string") {
          const roots = extractStringArray(entry.root_gaps);
          return roots.length > 0 ? `${entry.concept_id} <- ${roots.join(", ")}` : entry.concept_id;
        }
        return "";
      }).filter((item) => item.length > 0)
    : isRecord(downstreamRaw)
      ? Object.entries(downstreamRaw).map(([cid, roots]) => {
          const rootList = extractStringArray(roots);
          return rootList.length > 0 ? `${cid} <- ${rootList.join(", ")}` : cid;
        })
      : [];

  const events = extractTraceEvents(data);

  return (
    <div key={keyPrefix} className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
            Root Gaps ({rootGaps.length})
          </p>
          {rootGaps.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {rootGaps.map((slug) => (
                <span
                  key={slug}
                  className="rounded bg-red-100 px-2 py-0.5 font-mono text-xs font-medium text-red-900"
                >
                  {slug}
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-xs text-slate-600">None detected.</p>
          )}
        </div>

        <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
            Downstream Gaps ({downstreamList.length})
          </p>
          {downstreamList.length > 0 ? (
            <ul className="mt-2 space-y-1 font-mono text-xs text-amber-900">
              {downstreamList.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-xs text-slate-600">None detected.</p>
          )}
        </div>
      </div>

      {events.length > 0 ? (
        <div className="overflow-x-auto rounded-md border border-slate-200">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-slate-700">
              <tr>
                <th className="px-3 py-2 font-semibold">#</th>
                <th className="px-3 py-2 font-semibold">Concept</th>
                <th className="px-3 py-2 font-semibold">Difficulty</th>
                <th className="px-3 py-2 font-semibold">Mode</th>
                <th className="px-3 py-2 font-semibold">Outcome</th>
                <th className="px-3 py-2 font-semibold">BKT Before</th>
                <th className="px-3 py-2 font-semibold">BKT After</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {events.map((ev) => (
                <tr key={ev.index}>
                  <td className="px-3 py-2 font-mono text-slate-600">{ev.index}</td>
                  <td className="px-3 py-2 font-mono text-slate-900">{ev.concept_id}</td>
                  <td className="px-3 py-2 capitalize text-slate-700">{ev.difficulty}</td>
                  <td className="px-3 py-2 font-mono text-slate-600">{ev.mode}</td>
                  <td className="px-3 py-2">
                    {ev.skipped ? (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-900">
                        Skipped
                      </span>
                    ) : ev.is_correct === true ? (
                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-medium text-emerald-900">
                        Correct
                      </span>
                    ) : ev.is_correct === false ? (
                      <span className="rounded bg-red-100 px-1.5 py-0.5 font-medium text-red-900">
                        Wrong
                      </span>
                    ) : (
                      "-"
                    )}
                  </td>
                  <td className="px-3 py-2 font-mono text-slate-700">{formatScore(ev.bkt_before)}</td>
                  <td className="px-3 py-2 font-mono font-medium text-slate-900">
                    {formatScore(ev.bkt_after)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

export function TraceSummaryView({ data, heading = "Replay Output" }: TraceSummaryViewProps) {
  const learnersRaw = data.learners;
  const isCohort = Array.isArray(learnersRaw) || isRecord(learnersRaw);
  const aggregateSummary = isRecord(data.aggregate_summary) ? data.aggregate_summary : null;

  const learnerEntries: Array<[string, Record<string, unknown>]> = Array.isArray(learnersRaw)
    ? learnersRaw
        .filter(isRecord)
        .map((entry, idx) => [
          typeof entry.learner_id === "string" ? entry.learner_id : `learner_${idx + 1}`,
          entry,
        ])
    : isRecord(learnersRaw)
      ? Object.entries(learnersRaw).filter((pair): pair is [string, Record<string, unknown>] =>
          isRecord(pair[1]),
        )
      : [];

  return (
    <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
      <h3 className="text-sm font-semibold text-slate-900">{heading}</h3>

      {isCohort ? (
        <div className="space-y-4">
          {aggregateSummary ? (
            <div className="rounded-md border border-indigo-200 bg-indigo-50 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-indigo-900">
                Cohort Aggregate Summary
              </p>
              <dl className="mt-2 grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
                {Object.entries(aggregateSummary).map(([k, v]) => (
                  <div key={k} className="min-w-0 rounded bg-white px-2.5 py-1.5">
                    <dt className="truncate font-mono text-slate-600">{k}</dt>
                    <dd className="break-all font-mono font-semibold text-slate-900">
                      {v === null ? "N/A" : typeof v === "object" ? JSON.stringify(v) : String(v)}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}

          {learnerEntries.map(([learnerId, trace]) => (
            <div key={learnerId} className="space-y-2 rounded-md border border-slate-200 p-3">
              <p className="font-mono text-xs font-semibold text-slate-900">
                Learner: {learnerId}
              </p>
              {renderSingleTrace(trace, learnerId)}
            </div>
          ))}
        </div>
      ) : (
        renderSingleTrace(data, "single")
      )}

      <details className="rounded-md border border-slate-200 bg-slate-50">
        <summary className="cursor-pointer px-3 py-2 text-xs font-medium text-slate-700 hover:text-slate-900">
          Inspect raw JSON response
        </summary>
        <pre className="max-h-80 overflow-auto border-t border-slate-200 p-3 font-mono text-xs text-slate-800">
          {JSON.stringify(data, null, 2)}
        </pre>
      </details>
    </div>
  );
}
