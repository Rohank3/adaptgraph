import { useEffect, useId, useRef, useState } from "react";
import { fetchCourseGraph } from "../../api/client";
import type { ConceptNode } from "../../api/types";
import { EmptyState, ErrorBanner, LoadingSkeleton } from "../../components/StatusStates";
import { BktOverridesPanel } from "./BktOverridesPanel";
import {
  DEFAULT_BKT_OVERRIDES,
  extractMetrics,
  extractNumber,
  fetchSandboxPresets,
  formatPercent,
  formatScore,
  isAbortError,
  SandboxApiError,
  simulateSandboxLearner,
  validateThresholdOrder,
} from "./sandboxApi";
import { TraceSummaryView } from "./TraceSummaryView";
import type { BKTOverrides, SandboxPresetItem } from "./types";

const DEFAULT_MASTERY = 0.5;

export function SimulatorTab() {
  const attemptsId = useId();
  const seedId = useId();

  const simAbortRef = useRef<AbortController | null>(null);
  const simSeqRef = useRef(0);

  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [presets, setPresets] = useState<SandboxPresetItem[]>([]);
  const [initLoading, setInitLoading] = useState(true);
  const [presetError, setPresetError] = useState<string | null>(null);
  const [graphError, setGraphError] = useState<string | null>(null);

  const [trueMastery, setTrueMastery] = useState<Record<string, number>>({});
  const [attemptsPerConcept, setAttemptsPerConcept] = useState<number>(3);
  const [seed, setSeed] = useState<number>(42);
  const [overrides, setOverrides] = useState<Required<BKTOverrides>>({
    ...DEFAULT_BKT_OVERRIDES,
  });

  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [runErrorCode, setRunErrorCode] = useState<string | undefined>(undefined);
  const [result, setResult] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function loadInitial() {
      setInitLoading(true);
      setGraphError(null);
      setPresetError(null);

      try {
        const graph = await fetchCourseGraph("ds", controller.signal);
        if (!active) return;
        const sorted = [...graph.nodes].sort(
          (a, b) => a.tier - b.tier || a.concept_id.localeCompare(b.concept_id),
        );
        setNodes(sorted);
        const initial: Record<string, number> = {};
        for (const node of sorted) {
          initial[node.concept_id] = DEFAULT_MASTERY;
        }
        setTrueMastery(initial);
      } catch (err) {
        if (!active || controller.signal.aborted) return;
        setGraphError(err instanceof Error ? err.message : "Failed to load DS concepts.");
        setInitLoading(false);
        return;
      }

      try {
        const presetResp = await fetchSandboxPresets(controller.signal);
        if (!active) return;
        setPresets(presetResp.presets);
      } catch (err) {
        if (!active || controller.signal.aborted) return;
        setPresetError(
          err instanceof SandboxApiError
            ? `Presets unavailable (HTTP ${err.status}): ${err.detail}`
            : "Presets unavailable. Adjust sliders manually.",
        );
      } finally {
        if (active) setInitLoading(false);
      }
    }

    void loadInitial();
    return () => {
      active = false;
      controller.abort();
      simAbortRef.current?.abort();
    };
  }, []);

  const applyPreset = (preset: SandboxPresetItem) => {
    if (running) return;
    simAbortRef.current?.abort();
    setTrueMastery((prev) => {
      const next: Record<string, number> = { ...prev };
      for (const [slug, val] of Object.entries(preset.true_mastery)) {
        next[slug] = Math.min(1, Math.max(0, val));
      }
      return next;
    });
    setResult(null);
    setRunError(null);
    setRunErrorCode(undefined);
  };

  const handleRunSimulation = async () => {
    simAbortRef.current?.abort();
    const seq = simSeqRef.current + 1;
    simSeqRef.current = seq;

    setRunError(null);
    setRunErrorCode(undefined);
    setResult(null);

    const thresholdError = validateThresholdOrder(overrides);
    if (thresholdError) {
      setRunError(thresholdError);
      return;
    }

    const controller = new AbortController();
    simAbortRef.current = controller;
    setRunning(true);
    try {
      const data = await simulateSandboxLearner(
        {
          course_slug: "ds",
          true_mastery: trueMastery,
          attempts_per_concept: attemptsPerConcept,
          bkt_overrides: overrides,
          seed,
        },
        controller.signal,
      );
      if (simSeqRef.current !== seq) return;
      setResult(data);
    } catch (err) {
      if (isAbortError(err) || simSeqRef.current !== seq) return;
      if (err instanceof SandboxApiError) {
        setRunError(err.detail);
        setRunErrorCode(`HTTP ${err.status}`);
      } else {
        setRunError(err instanceof Error ? err.message : "Failed to run static simulation.");
      }
    } finally {
      if (simSeqRef.current === seq) {
        setRunning(false);
      }
    }
  };

  if (initLoading) {
    return <LoadingSkeleton label="Loading simulator concepts and presets..." />;
  }

  if (graphError) {
    return <ErrorBanner title="Failed to load concepts" message={graphError} />;
  }

  const weakMetrics = result ? extractMetrics(result.weak_detection) : null;
  const rootMetrics = result ? extractMetrics(result.root_gap_detection) : null;
  const dagValidity = result ? extractNumber(result.dag_validity_rate) : null;
  const thresholdError = validateThresholdOrder(overrides);

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
        Static-ground-truth evaluation: <code className="font-mono">true_mastery</code> stays fixed
        while responses are sampled with guess/slip noise. Metrics measure weak-concept and root-gap
        detection accuracy without modeled learning-gain deltas.
      </div>

      {presetError ? (
        <ErrorBanner title="Optional presets unavailable" message={presetError} />
      ) : presets.length > 0 ? (
        <div className="space-y-2">
          <p className="text-sm font-medium text-slate-800">Optional presets</p>
          <div className="flex flex-wrap gap-2">
            {presets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={running}
                title={preset.description}
                onClick={() => applyPreset(preset)}
                className="min-h-9 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor={attemptsId} className="block text-xs font-medium text-slate-700">
            Attempts per concept (1 to 20)
          </label>
          <input
            id={attemptsId}
            type="number"
            min={1}
            max={20}
            step={1}
            disabled={running}
            value={attemptsPerConcept}
            onChange={(e) =>
              setAttemptsPerConcept(Math.min(20, Math.max(1, Number(e.target.value) || 1)))
            }
            className="min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:bg-slate-100"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor={seedId} className="block text-xs font-medium text-slate-700">
            Random seed
          </label>
          <input
            id={seedId}
            type="number"
            step={1}
            disabled={running}
            value={seed}
            onChange={(e) => setSeed(Number(e.target.value) || 0)}
            className="min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:bg-slate-100"
          />
        </div>
      </div>

      <fieldset disabled={running} className="rounded-lg border border-slate-200 bg-white p-4">
        <legend className="text-sm font-semibold text-slate-900">
          Static True Mastery ({nodes.length} concepts)
        </legend>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {nodes.map((node) => {
            const val = trueMastery[node.concept_id] ?? DEFAULT_MASTERY;
            const sliderId = `sim-mastery-${node.concept_id}`;
            return (
              <div key={node.concept_id} className="space-y-1 rounded border border-slate-100 p-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <label htmlFor={sliderId} className="truncate font-medium text-slate-800">
                    {node.title}
                  </label>
                  <span className="shrink-0 font-mono text-slate-900">{val.toFixed(2)}</span>
                </div>
                <input
                  id={sliderId}
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={val}
                  onChange={(e) =>
                    setTrueMastery((prev) => ({
                      ...prev,
                      [node.concept_id]: Number(e.target.value),
                    }))
                  }
                  className="w-full accent-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                />
                <p className="font-mono text-[11px] text-slate-500">
                  T{node.tier} · {node.concept_id}
                </p>
              </div>
            );
          })}
        </div>
      </fieldset>

      <BktOverridesPanel value={overrides} onChange={setOverrides} disabled={running} />

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void handleRunSimulation()}
          disabled={running || nodes.length === 0 || Boolean(thresholdError)}
          className="min-h-10 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {running ? "Running simulation..." : "Run Static Simulation"}
        </button>
      </div>

      {runError ? (
        <ErrorBanner title="Simulation error" message={runError} code={runErrorCode} />
      ) : null}

      {result ? (
        <div className="space-y-4">
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-700">
                <tr>
                  <th className="px-4 py-2 font-semibold">Metric Group</th>
                  <th className="px-4 py-2 font-semibold">Precision</th>
                  <th className="px-4 py-2 font-semibold">Recall</th>
                  <th className="px-4 py-2 font-semibold">F1</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono text-xs text-slate-900">
                <tr>
                  <td className="px-4 py-2 font-sans font-medium">Weak concept detection</td>
                  <td className="px-4 py-2">{formatScore(weakMetrics?.precision ?? null)}</td>
                  <td className="px-4 py-2">{formatScore(weakMetrics?.recall ?? null)}</td>
                  <td className="px-4 py-2">{formatScore(weakMetrics?.f1 ?? null)}</td>
                </tr>
                <tr>
                  <td className="px-4 py-2 font-sans font-medium">Root gap detection</td>
                  <td className="px-4 py-2">{formatScore(rootMetrics?.precision ?? null)}</td>
                  <td className="px-4 py-2">{formatScore(rootMetrics?.recall ?? null)}</td>
                  <td className="px-4 py-2">{formatScore(rootMetrics?.f1 ?? null)}</td>
                </tr>
                <tr>
                  <td className="px-4 py-2 font-sans font-medium">DAG validity rate</td>
                  <td className="px-4 py-2" colSpan={3}>
                    {formatPercent(dagValidity)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <TraceSummaryView data={result} heading="Simulated Trace & DAG Summary" />
        </div>
      ) : !runError && !running ? (
        <EmptyState
          title="No simulation run yet"
          description="Set static mastery sliders or load a preset, then run the simulation to measure weak-concept and root-gap precision, recall, and F1."
        />
      ) : null}
    </div>
  );
}
