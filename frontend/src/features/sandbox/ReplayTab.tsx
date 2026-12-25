import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import { EmptyState, ErrorBanner } from "../../components/StatusStates";
import { BktOverridesPanel } from "./BktOverridesPanel";
import {
  DEFAULT_BKT_OVERRIDES,
  isAbortError,
  replaySandboxCsv,
  replaySandboxJson,
  SandboxApiError,
  validateCsvFile,
  validateReplayJsonText,
  validateThresholdOrder,
} from "./sandboxApi";
import { TraceSummaryView } from "./TraceSummaryView";
import type { BKTOverrides } from "./types";

const SAMPLE_SINGLE_JSON = JSON.stringify(
  {
    course_slug: "ds",
    attempts: [
      {
        concept_id: "prog_basics",
        difficulty: "easy",
        is_correct: true,
        skipped: false,
        mode: "diagnostic_quick",
      },
      {
        concept_id: "arrays_indexing",
        difficulty: "medium",
        is_correct: false,
        skipped: true,
        mode: "diagnostic_quick",
      },
      {
        concept_id: "arrays_indexing",
        difficulty: "medium",
        is_correct: false,
        skipped: false,
        mode: "practice",
      },
      {
        concept_id: "arrays_indexing",
        difficulty: "easy",
        is_correct: true,
        skipped: false,
        mode: "reassess",
      },
    ],
  },
  null,
  2,
);

const SAMPLE_COHORT_JSON = JSON.stringify(
  {
    course_slug: "ds",
    attempts: [
      {
        learner_id: "sample_a",
        concept_id: "prog_basics",
        difficulty: "easy",
        is_correct: true,
        mode: "diagnostic_quick",
      },
      {
        learner_id: "sample_b",
        concept_id: "prog_basics",
        difficulty: "easy",
        is_correct: true,
        mode: "diagnostic_quick",
      },
      {
        learner_id: "sample_a",
        concept_id: "recursion",
        difficulty: "medium",
        is_correct: false,
        mode: "practice",
      },
      {
        learner_id: "sample_b",
        concept_id: "graphs_representations",
        difficulty: "medium",
        is_correct: false,
        skipped: true,
        mode: "diagnostic_quick",
      },
    ],
  },
  null,
  2,
);

type InputMode = "json" | "csv";

export function ReplayTab() {
  const jsonInputId = useId();
  const fileInputId = useId();

  const abortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);

  const [inputMode, setInputMode] = useState<InputMode>("json");
  const [jsonText, setJsonText] = useState<string>(SAMPLE_SINGLE_JSON);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [overrides, setOverrides] = useState<Required<BKTOverrides>>({
    ...DEFAULT_BKT_OVERRIDES,
  });
  const [modifiedKeys, setModifiedKeys] = useState<Set<keyof BKTOverrides>>(() => new Set());

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);
  const [result, setResult] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleOverrideChange = (
    next: Required<BKTOverrides>,
    changedKey?: keyof BKTOverrides,
  ) => {
    setOverrides(next);
    if (changedKey) {
      setModifiedKeys((prev) => {
        const updated = new Set(prev);
        updated.add(changedKey);
        return updated;
      });
    }
  };

  const handleOverrideReset = () => {
    setOverrides({ ...DEFAULT_BKT_OVERRIDES });
    setModifiedKeys(new Set());
  };

  const handleModeSwitch = (nextMode: InputMode) => {
    if (loading || nextMode === inputMode) return;
    setInputMode(nextMode);
    setError(null);
    setErrorCode(undefined);
    setResult(null);
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    setSelectedFile(file);
    setError(null);
    setErrorCode(undefined);
  };

  const handleRunReplay = async () => {
    abortRef.current?.abort();
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;

    setError(null);
    setErrorCode(undefined);
    setResult(null);

    if (inputMode === "csv") {
      const csvError = validateCsvFile(selectedFile);
      if (csvError || !selectedFile) {
        setError(csvError ?? "Select a valid CSV file.");
        return;
      }
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);
      try {
        const data = await replaySandboxCsv(selectedFile, controller.signal);
        if (requestSeqRef.current !== seq) return;
        setResult(data);
      } catch (err) {
        if (isAbortError(err) || requestSeqRef.current !== seq) return;
        if (err instanceof SandboxApiError) {
          setError(err.detail);
          setErrorCode(`HTTP ${err.status}`);
        } else {
          setError(err instanceof Error ? err.message : "Failed to upload CSV replay.");
        }
      } finally {
        if (requestSeqRef.current === seq) {
          setLoading(false);
        }
      }
      return;
    }

    const thresholdError = validateThresholdOrder(overrides);
    if (thresholdError && (modifiedKeys.has("weak_below") || modifiedKeys.has("mastered_at"))) {
      setError(thresholdError);
      return;
    }

    const overrideControls: BKTOverrides = {};
    for (const key of modifiedKeys) {
      overrideControls[key] = overrides[key];
    }

    const validated = validateReplayJsonText(jsonText, overrideControls);
    if (validated.error || !validated.payload) {
      setError(validated.error ?? "Invalid JSON replay payload.");
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    try {
      const data = await replaySandboxJson(validated.payload, controller.signal);
      if (requestSeqRef.current !== seq) return;
      setResult(data);
    } catch (err) {
      if (isAbortError(err) || requestSeqRef.current !== seq) return;
      if (err instanceof SandboxApiError) {
        setError(err.detail);
        setErrorCode(`HTTP ${err.status}`);
      } else {
        setError(err instanceof Error ? err.message : "Failed to execute JSON replay.");
      }
    } finally {
      if (requestSeqRef.current === seq) {
        setLoading(false);
      }
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5">
          <button
            type="button"
            disabled={loading}
            onClick={() => handleModeSwitch("json")}
            aria-pressed={inputMode === "json"}
            className={`min-h-9 rounded px-3 py-1 text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-60 ${
              inputMode === "json" ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"
            }`}
          >
            JSON Payload
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => handleModeSwitch("csv")}
            aria-pressed={inputMode === "csv"}
            className={`min-h-9 rounded px-3 py-1 text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-60 ${
              inputMode === "csv" ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"
            }`}
          >
            CSV Upload
          </button>
        </div>

        {inputMode === "json" ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => setJsonText(SAMPLE_SINGLE_JSON)}
              className="min-h-8 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Load single sample
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => setJsonText(SAMPLE_COHORT_JSON)}
              className="min-h-8 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Load cohort sample
            </button>
          </div>
        ) : null}
      </div>

      {inputMode === "json" ? (
        <div className="space-y-1.5">
          <label htmlFor={jsonInputId} className="block text-sm font-medium text-slate-800">
            Attempt log JSON (max 1 MB, 5,000 rows)
          </label>
          <p className="text-xs text-slate-600">
            Conforms to <code className="font-mono">contracts/cohort-log.schema.json</code>. Only
            sliders you move override <code className="font-mono">bkt_overrides</code> inside the
            JSON payload.
          </p>
          <textarea
            id={jsonInputId}
            rows={10}
            value={jsonText}
            disabled={loading}
            onChange={(e) => setJsonText(e.target.value)}
            spellCheck={false}
            className="w-full rounded-md border border-slate-300 bg-white p-3 font-mono text-xs leading-relaxed text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:bg-slate-100"
          />
        </div>
      ) : (
        <div className="space-y-2 rounded-lg border border-dashed border-slate-300 bg-white p-4">
          <label htmlFor={fileInputId} className="block text-sm font-medium text-slate-800">
            Upload CSV attempt log (max 1 MB, 5,000 rows)
          </label>
          <p className="text-xs text-slate-600">
            Required headers: <code className="font-mono">concept_id,difficulty,is_correct</code>.
            Optional: <code className="font-mono">learner_id,skipped,mode,timestamp</code>. File
            size and type are checked client-side; headers and row counts are validated by the
            server.
          </p>
          <input
            id={fileInputId}
            type="file"
            accept=".csv,text/csv"
            disabled={loading}
            onChange={handleFileChange}
            className="block w-full text-xs text-slate-700 file:mr-3 file:rounded-md file:border file:border-slate-300 file:bg-slate-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-900 hover:file:bg-slate-100 disabled:opacity-60"
          />
          {selectedFile ? (
            <p className="text-xs text-slate-700">
              Selected: <span className="font-mono font-medium">{selectedFile.name}</span> (
              {(selectedFile.size / 1024).toFixed(1)} KB)
            </p>
          ) : null}
          <p className="text-xs text-slate-500">
            Note: Multipart CSV uploads use course default BKT parameters on the server; use JSON
            Payload mode to send custom BKT overrides.
          </p>
        </div>
      )}

      {inputMode === "json" ? (
        <BktOverridesPanel
          value={overrides}
          onChange={handleOverrideChange}
          onReset={handleOverrideReset}
          modifiedKeys={modifiedKeys}
          disabled={loading}
        />
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void handleRunReplay()}
          disabled={loading}
          className="min-h-10 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? "Running replay..." : "Run Replay"}
        </button>
      </div>

      {error ? <ErrorBanner title="Replay error" message={error} code={errorCode} /> : null}

      {result ? (
        <TraceSummaryView data={result} heading="Replay Trace & DAG Summary" />
      ) : !error && !loading ? (
        <EmptyState
          title="No replay run yet"
          description="Submit a JSON payload or CSV file to inspect deterministic BKT updates and root-gap tracing without modifying learner records."
        />
      ) : null}
    </div>
  );
}
