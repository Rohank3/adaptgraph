import type { AttemptMode, Difficulty } from "../../api/types";
import type {
  BKTOverrides,
  DetectionMetrics,
  SandboxGradeRequest,
  SandboxGradeResponse,
  SandboxPresetsResponse,
  SandboxQuestionsRequest,
  SandboxQuestionsResponse,
  SandboxReplayAttemptItem,
  SandboxReplayRequest,
  SandboxSimulateRequest,
  TraceEventView,
} from "./types";

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

export const MAX_UPLOAD_BYTES = 1_048_576; // 1 MB
export const MAX_REPLAY_ROWS = 5_000;

export const DEFAULT_BKT_OVERRIDES: Required<BKTOverrides> = {
  p_init: 0.3,
  p_transit: 0.1,
  p_guess: 0.2,
  p_slip: 0.1,
  weak_below: 0.6,
  mastered_at: 0.8,
};

const VALID_DIFFICULTIES = new Set<Difficulty>(["easy", "medium", "hard"]);
const VALID_MODES = new Set<AttemptMode>([
  "diagnostic_quick",
  "diagnostic_full",
  "practice",
  "reassess",
]);
const SLUG_PATTERN = /^[a-z][a-z0-9_]*$/;

const BKT_BOUNDS: Record<keyof BKTOverrides, readonly [number, number]> = {
  p_init: [0.01, 0.99],
  p_transit: [0.0, 1.0],
  p_guess: [0.0, 0.49],
  p_slip: [0.0, 0.49],
  weak_below: [0.1, 0.9],
  mastered_at: [0.5, 0.99],
};

export class SandboxApiError extends Error {
  readonly status: number;
  readonly detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = "SandboxApiError";
    this.status = status;
    this.detail = detail;
  }
}

export function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === "AbortError") ||
    (err instanceof Error && err.name === "AbortError")
  );
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readErrorDetail(payload: unknown, fallback: string): string {
  if (!isRecord(payload)) return fallback;
  const detail = payload.detail;
  if (typeof detail === "string" && detail.trim().length > 0) {
    return detail;
  }
  if (Array.isArray(detail) && detail.length > 0) {
    const parts = detail
      .map((entry) => {
        if (typeof entry === "string") return entry;
        if (isRecord(entry)) {
          const msg = typeof entry.msg === "string" ? entry.msg : "";
          const loc = Array.isArray(entry.loc)
            ? entry.loc.filter((v) => typeof v === "string" || typeof v === "number").join(".")
            : "";
          if (loc && msg) return `${loc}: ${msg}`;
          if (msg) return msg;
        }
        return "";
      })
      .filter((text) => text.length > 0);
    if (parts.length > 0) return parts.join("; ");
  }
  return fallback;
}

async function requestJson<T>(
  path: string,
  options: { method?: "GET" | "POST"; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });

  if (!response.ok) {
    let detail = `Request failed with status ${response.status}`;
    try {
      const payload: unknown = await response.json();
      detail = readErrorDetail(payload, detail);
    } catch {
      // Keep default status message when error body is not JSON.
    }
    throw new SandboxApiError(response.status, detail);
  }

  return (await response.json()) as T;
}

export async function fetchSandboxPresets(signal?: AbortSignal): Promise<SandboxPresetsResponse> {
  return requestJson<SandboxPresetsResponse>("/sandbox/presets", { signal });
}

export async function fetchSandboxQuestions(
  payload: SandboxQuestionsRequest,
  signal?: AbortSignal,
): Promise<SandboxQuestionsResponse> {
  return requestJson<SandboxQuestionsResponse>("/sandbox/questions", {
    method: "POST",
    body: payload,
    signal,
  });
}

export async function gradeSandboxAnswers(
  payload: SandboxGradeRequest,
  signal?: AbortSignal,
): Promise<SandboxGradeResponse> {
  return requestJson<SandboxGradeResponse>("/sandbox/grade", {
    method: "POST",
    body: payload,
    signal,
  });
}

export async function replaySandboxJson(
  payload: SandboxReplayRequest,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  return requestJson<Record<string, unknown>>("/sandbox/replay", {
    method: "POST",
    body: payload,
    signal,
  });
}

export async function replaySandboxCsv(
  file: File,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const formData = new FormData();
  formData.append("file", file);

  const response = await fetch(`${API_BASE}/sandbox/replay`, {
    method: "POST",
    headers: { Accept: "application/json" },
    body: formData,
    signal,
  });

  if (!response.ok) {
    let detail = `Upload failed with status ${response.status}`;
    try {
      const payload: unknown = await response.json();
      detail = readErrorDetail(payload, detail);
    } catch {
      // Keep default status message when error body is not JSON.
    }
    throw new SandboxApiError(response.status, detail);
  }

  return (await response.json()) as Record<string, unknown>;
}

export async function simulateSandboxLearner(
  payload: SandboxSimulateRequest,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  return requestJson<Record<string, unknown>>("/sandbox/simulate", {
    method: "POST",
    body: payload,
    signal,
  });
}

export function validateThresholdOrder(overrides: BKTOverrides): string | null {
  const weakBelow = overrides.weak_below ?? DEFAULT_BKT_OVERRIDES.weak_below;
  const masteredAt = overrides.mastered_at ?? DEFAULT_BKT_OVERRIDES.mastered_at;
  if (weakBelow >= masteredAt) {
    return `weak_below (${weakBelow.toFixed(2)}) must be strictly less than mastered_at (${masteredAt.toFixed(2)}).`;
  }
  return null;
}

export function validateBKTOverrides(value: unknown): { data?: BKTOverrides; error?: string } {
  if (!isRecord(value)) {
    return { error: "bkt_overrides must be a JSON object." };
  }
  const allowedKeys = Object.keys(BKT_BOUNDS) as Array<keyof BKTOverrides>;
  const result: BKTOverrides = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!allowedKeys.includes(key as keyof BKTOverrides)) {
      return { error: `Unknown key '${key}' in bkt_overrides.` };
    }
    if (typeof raw !== "number" || !Number.isFinite(raw)) {
      return { error: `bkt_overrides.${key} must be a finite number.` };
    }
    const [min, max] = BKT_BOUNDS[key as keyof BKTOverrides];
    if (raw < min || raw > max) {
      return { error: `bkt_overrides.${key} must be between ${min} and ${max}.` };
    }
    result[key as keyof BKTOverrides] = raw;
  }
  const thresholdError = validateThresholdOrder(result);
  if (thresholdError) {
    return { error: thresholdError };
  }
  return { data: result };
}

export function validateReplayJsonText(
  rawText: string,
  overrideControls?: BKTOverrides,
): { payload?: SandboxReplayRequest; error?: string } {
  const byteLength = new TextEncoder().encode(rawText).byteLength;
  if (byteLength === 0) {
    return { error: "Paste a JSON replay payload or upload a CSV file." };
  }
  if (byteLength > MAX_UPLOAD_BYTES) {
    return { error: "JSON payload exceeds the 1 MB size limit." };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return {
      error: `Invalid JSON: ${err instanceof Error ? err.message : "parse error"}.`,
    };
  }

  if (!isRecord(parsed)) {
    return { error: "Replay payload must be a JSON object with an 'attempts' array." };
  }

  for (const key of Object.keys(parsed)) {
    if (key !== "course_slug" && key !== "bkt_overrides" && key !== "attempts") {
      return { error: `Unexpected top-level property '${key}'.` };
    }
  }

  const courseSlug = parsed.course_slug === undefined ? "ds" : parsed.course_slug;
  if (typeof courseSlug !== "string" || !SLUG_PATTERN.test(courseSlug)) {
    return { error: "course_slug must match ^[a-z][a-z0-9_]*$." };
  }

  let payloadOverrides: BKTOverrides = {};
  if (parsed.bkt_overrides !== undefined) {
    const validated = validateBKTOverrides(parsed.bkt_overrides);
    if (validated.error || !validated.data) {
      return { error: validated.error };
    }
    payloadOverrides = validated.data;
  }

  if (overrideControls !== undefined) {
    const validatedControls = validateBKTOverrides(overrideControls);
    if (validatedControls.error) {
      return { error: validatedControls.error };
    }
  }

  const mergedOverrides: BKTOverrides = { ...payloadOverrides, ...overrideControls };
  const mergedThresholdError = validateThresholdOrder(mergedOverrides);
  if (mergedThresholdError) {
    return { error: mergedThresholdError };
  }

  if (!Array.isArray(parsed.attempts) || parsed.attempts.length === 0) {
    return { error: "attempts must be a non-empty array." };
  }
  if (parsed.attempts.length > MAX_REPLAY_ROWS) {
    return { error: `attempts exceeds the maximum limit of ${MAX_REPLAY_ROWS} rows.` };
  }

  const attempts: SandboxReplayAttemptItem[] = [];
  for (let i = 0; i < parsed.attempts.length; i += 1) {
    const row = parsed.attempts[i];
    const rowLabel = `attempts[${i}]`;
    if (!isRecord(row)) {
      return { error: `${rowLabel} must be an object.` };
    }
    const allowedRowKeys = new Set([
      "learner_id",
      "concept_id",
      "difficulty",
      "is_correct",
      "skipped",
      "mode",
      "timestamp",
    ]);
    for (const key of Object.keys(row)) {
      if (!allowedRowKeys.has(key)) {
        return { error: `${rowLabel} has unexpected property '${key}'.` };
      }
    }
    if (typeof row.concept_id !== "string" || !SLUG_PATTERN.test(row.concept_id)) {
      return { error: `${rowLabel}.concept_id must match ^[a-z][a-z0-9_]*$.` };
    }
    if (
      typeof row.difficulty !== "string" ||
      !VALID_DIFFICULTIES.has(row.difficulty as Difficulty)
    ) {
      return { error: `${rowLabel}.difficulty must be easy, medium, or hard.` };
    }
    if (typeof row.is_correct !== "boolean") {
      return { error: `${rowLabel}.is_correct must be a boolean.` };
    }
    if (row.skipped !== undefined && typeof row.skipped !== "boolean") {
      return { error: `${rowLabel}.skipped must be a boolean.` };
    }
    if (
      row.mode !== undefined &&
      (typeof row.mode !== "string" || !VALID_MODES.has(row.mode as AttemptMode))
    ) {
      return {
        error: `${rowLabel}.mode must be diagnostic_quick, diagnostic_full, practice, or reassess.`,
      };
    }
    if (row.learner_id !== undefined) {
      if (typeof row.learner_id !== "string" || row.learner_id.trim().length === 0) {
        return { error: `${rowLabel}.learner_id must be a non-empty string.` };
      }
      if (row.learner_id.length > 120) {
        return { error: `${rowLabel}.learner_id must be at most 120 characters.` };
      }
    }
    if (row.timestamp !== undefined) {
      if (typeof row.timestamp !== "string" || row.timestamp.length > 64) {
        return { error: `${rowLabel}.timestamp must be a string up to 64 characters.` };
      }
    }

    attempts.push({
      concept_id: row.concept_id,
      difficulty: row.difficulty as Difficulty,
      is_correct: row.is_correct,
      skipped: row.skipped ?? false,
      mode: (row.mode as AttemptMode | undefined) ?? "practice",
      learner_id: typeof row.learner_id === "string" ? row.learner_id : undefined,
      timestamp: typeof row.timestamp === "string" ? row.timestamp : undefined,
    });
  }

  return {
    payload: {
      course_slug: courseSlug,
      bkt_overrides: mergedOverrides,
      attempts,
    },
  };
}

export function validateCsvFile(file: File | null): string | null {
  if (!file) {
    return "Select a CSV file before uploading.";
  }
  if (file.size === 0) {
    return "Selected CSV file is empty.";
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return "CSV file exceeds the 1 MB size limit.";
  }
  const lower = file.name.toLowerCase();
  if (!lower.endsWith(".csv") && file.type !== "text/csv") {
    return "Upload must be a .csv file.";
  }
  return null;
}

export function extractNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function extractStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

export function extractMetrics(value: unknown): DetectionMetrics | null {
  if (!isRecord(value)) return null;
  const precision = extractNumber(value.precision);
  const recall = extractNumber(value.recall);
  const f1 = extractNumber(value.f1);
  if (precision === null && recall === null && f1 === null) return null;
  return { precision, recall, f1 };
}

export function extractTraceEvents(data: Record<string, unknown>): TraceEventView[] {
  const candidates = data.events ?? data.trace ?? data.steps ?? data.history;
  if (!Array.isArray(candidates)) return [];
  return candidates
    .filter(isRecord)
    .map((entry, idx) => ({
      index: idx + 1,
      concept_id: typeof entry.concept_id === "string" ? entry.concept_id : "unknown",
      difficulty: typeof entry.difficulty === "string" ? entry.difficulty : "-",
      mode: typeof entry.mode === "string" ? entry.mode : "-",
      is_correct: typeof entry.is_correct === "boolean" ? entry.is_correct : null,
      skipped: typeof entry.skipped === "boolean" ? entry.skipped : null,
      bkt_before: extractNumber(entry.bkt_before),
      bkt_after: extractNumber(entry.bkt_after),
    }));
}

export function formatScore(value: number | null, digits = 3): string {
  return value === null ? "N/A" : value.toFixed(digits);
}

export function formatPercent(value: number | null): string {
  return value === null ? "N/A" : `${Math.round(value * 100)}%`;
}
