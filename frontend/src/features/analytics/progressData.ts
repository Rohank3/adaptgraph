import type {
  CoAccuracyItem,
  ProgressDelta,
  ProgressSeriesPoint,
} from "../../api/types";

export interface CoBarPoint {
  code: string;
  accuracyPct: number;
  correctCount: number;
  totalCount: number;
  hasAttempts: boolean;
}

export interface DeltaSummary {
  improvedCount: number;
  declinedCount: number;
  unchangedCount: number;
  totalAttempts: number;
  meanDelta: number | null;
}

function parseTimestampMs(raw: string): number {
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function buildMasteryTimeline(
  series: readonly ProgressSeriesPoint[],
  selectedConcept: string,
): { rows: Record<string, string | number | boolean>[]; conceptIds: string[] } {
  const sorted = [...series].sort((a, b) => parseTimestampMs(a.timestamp) - parseTimestampMs(b.timestamp));
  const filtered =
    selectedConcept === "all"
      ? sorted
      : sorted.filter((point) => point.concept_id === selectedConcept);

  const conceptSet = new Set<string>();
  const rows: Record<string, string | number | boolean>[] = filtered.map((point, index) => {
    conceptSet.add(point.concept_id);
    const pct = Number((point.bkt_after * 100).toFixed(1));
    return {
      step: index + 1,
      label: `#${index + 1}`,
      timestamp: point.timestamp,
      concept_id: point.concept_id,
      bkt_pct: pct,
      mode: point.mode,
      is_correct: point.is_correct,
      [point.concept_id]: pct,
    };
  });

  return {
    rows,
    conceptIds: [...conceptSet].sort(),
  };
}

export function buildCoBarData(coAccuracy: readonly CoAccuracyItem[]): CoBarPoint[] {
  return coAccuracy.map((item) => ({
    code: item.code,
    accuracyPct: item.accuracy !== null ? Number((item.accuracy * 100).toFixed(1)) : 0,
    correctCount: item.correct_count,
    totalCount: item.total_count,
    hasAttempts: item.total_count > 0 && item.accuracy !== null,
  }));
}

export function summarizeDeltas(deltas: readonly ProgressDelta[]): DeltaSummary {
  let improvedCount = 0;
  let declinedCount = 0;
  let unchangedCount = 0;
  let totalAttempts = 0;
  let deltaSum = 0;

  for (const item of deltas) {
    totalAttempts += item.attempt_count;
    deltaSum += item.delta;
    if (item.delta > 0.0005) {
      improvedCount += 1;
    } else if (item.delta < -0.0005) {
      declinedCount += 1;
    } else {
      unchangedCount += 1;
    }
  }

  return {
    improvedCount,
    declinedCount,
    unchangedCount,
    totalAttempts,
    meanDelta: deltas.length > 0 ? deltaSum / deltas.length : null,
  };
}

export function formatPct(score: number): string {
  return `${(score * 100).toFixed(1)}%`;
}

export function formatDeltaPct(delta: number): string {
  const pct = delta * 100;
  if (Math.abs(pct) < 0.05) {
    return "0.0%";
  }
  const prefix = pct > 0 ? "+" : "";
  return `${prefix}${pct.toFixed(1)}%`;
}

export function formatCompactUtc(raw: string): string {
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) return raw;
  const iso = new Date(ms).toISOString();
  return `${iso.slice(5, 10)} ${iso.slice(11, 16)} UTC`;
}

export function isAnalyticsAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === "AbortError") ||
    (err instanceof Error && err.name === "AbortError")
  );
}
