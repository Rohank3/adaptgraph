import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setMockModeEnabled } from "../../api/client";
import { MOCK_DS_COURSE, MOCK_DS_EDGES, MOCK_DS_NODES } from "../../api/mockData";
import { SessionProvider } from "../../api/session";
import {
  buildCoBarData,
  buildMasteryTimeline,
  formatDeltaPct,
  summarizeDeltas,
} from "./progressData";
import { ProgressView } from "./ProgressView";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function mockJsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

function seedLearner() {
  window.localStorage.setItem(
    "adaptgraph.learner_sessions",
    JSON.stringify([
      {
        learner_id: "learner-prog-1",
        name: "Saksham",
        email: "saksham@example.edu",
        course_slug: "ds",
        target_date: null,
        session_token: "tok-prog-1",
        created_at: "2026-12-25T10:00:00Z",
        backend_mode: "live",
      },
    ]),
  );
  window.localStorage.setItem("adaptgraph.active_learner_id.live", "learner-prog-1");
}

describe("progressData helpers", () => {
  it("builds sorted mastery timelines and filters by concept", () => {
    const series = [
      {
        timestamp: "2026-12-25T10:02:00Z",
        concept_id: "arrays_indexing",
        bkt_after: 0.62,
        mode: "practice" as const,
        is_correct: true,
      },
      {
        timestamp: "2026-12-25T10:00:00Z",
        concept_id: "prog_basics",
        bkt_after: 0.72,
        mode: "diagnostic_quick" as const,
        is_correct: true,
      },
      {
        timestamp: "2026-12-25T10:01:00Z",
        concept_id: "arrays_indexing",
        bkt_after: 0.31,
        mode: "diagnostic_quick" as const,
        is_correct: false,
      },
    ];

    const all = buildMasteryTimeline(series, "all");
    expect(all.rows).toHaveLength(3);
    expect(all.rows[0].concept_id).toBe("prog_basics");
    expect(all.conceptIds).toEqual(["arrays_indexing", "prog_basics"]);

    const onlyArrays = buildMasteryTimeline(series, "arrays_indexing");
    expect(onlyArrays.rows).toHaveLength(2);
    expect(onlyArrays.rows[0].bkt_pct).toBe(31);
    expect(onlyArrays.rows[1].bkt_pct).toBe(62);
  });

  it("maps CO accuracy, handles zero-attempt COs, and summarizes deltas", () => {
    const bars = buildCoBarData([
      { code: "CO1", correct_count: 3, total_count: 4, accuracy: 0.75 },
      { code: "CO6", correct_count: 0, total_count: 0, accuracy: null },
    ]);
    expect(bars[0]).toEqual({
      code: "CO1",
      accuracyPct: 75,
      correctCount: 3,
      totalCount: 4,
      hasAttempts: true,
    });
    expect(bars[1].hasAttempts).toBe(false);
    expect(bars[1].accuracyPct).toBe(0);

    const summary = summarizeDeltas([
      { concept_id: "arrays_indexing", pre_bkt: 0.3, latest_bkt: 0.62, delta: 0.32, attempt_count: 3 },
      { concept_id: "recursion", pre_bkt: 0.4, latest_bkt: 0.25, delta: -0.15, attempt_count: 2 },
      { concept_id: "strings", pre_bkt: 0.5, latest_bkt: 0.5, delta: 0, attempt_count: 1 },
    ]);
    expect(summary).toEqual({
      improvedCount: 1,
      declinedCount: 1,
      unchangedCount: 1,
      totalAttempts: 6,
      meanDelta: (0.32 - 0.15) / 3,
    });
    expect(formatDeltaPct(0.32)).toBe("+32.0%");
    expect(formatDeltaPct(-0.15)).toBe("-15.0%");
    expect(formatDeltaPct(0)).toBe("0.0%");
  });
});

describe("ProgressView", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setMockModeEnabled(false);
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows empty state when no learner profile is active", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async () =>
        mockJsonResponse({
          status: "ok",
          version: "0.1.0",
          llm_provider: "none",
          database: "sqlite",
        }),
      ),
    );
    const onStart = vi.fn();
    render(
      <SessionProvider>
        <ProgressView onStartDiagnostic={onStart} />
      </SessionProvider>,
    );
    expect(screen.getByText("No active learner profile")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Go to Diagnostic" }));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("renders KPI summary, CO attainment badges, pre/latest deltas, and sorting", async () => {
    seedLearner();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string) => {
        if (url.endsWith("/health")) {
          return mockJsonResponse({
            status: "ok",
            version: "0.1.0",
            llm_provider: "none",
            database: "sqlite",
          });
        }
        if (url.endsWith("/courses/ds")) {
          return mockJsonResponse(MOCK_DS_COURSE);
        }
        if (url.endsWith("/courses/ds/graph")) {
          return mockJsonResponse({
            course_slug: "ds",
            nodes: MOCK_DS_NODES,
            edges: MOCK_DS_EDGES,
          });
        }
        if (url.endsWith("/progress")) {
          return mockJsonResponse({
            series: [
              {
                timestamp: "2026-12-25T10:00:00Z",
                concept_id: "arrays_indexing",
                bkt_after: 0.3,
                mode: "diagnostic_quick",
                is_correct: false,
              },
              {
                timestamp: "2026-12-25T10:02:00Z",
                concept_id: "arrays_indexing",
                bkt_after: 0.62,
                mode: "practice",
                is_correct: true,
              },
              {
                timestamp: "2026-12-25T10:03:00Z",
                concept_id: "recursion",
                bkt_after: 0.22,
                mode: "practice",
                is_correct: false,
              },
            ],
            deltas: [
              {
                concept_id: "arrays_indexing",
                pre_bkt: 0.3,
                latest_bkt: 0.62,
                delta: 0.32,
                attempt_count: 2,
              },
              {
                concept_id: "recursion",
                pre_bkt: 0.22,
                latest_bkt: 0.22,
                delta: 0,
                attempt_count: 1,
              },
            ],
            co_accuracy: [
              { code: "CO1", correct_count: 1, total_count: 2, accuracy: 0.5 },
              { code: "CO6", correct_count: 0, total_count: 0, accuracy: null },
            ],
          });
        }
        return mockJsonResponse({ detail: "Not found" }, 404);
      }),
    );

    render(
      <SessionProvider>
        <ProgressView />
      </SessionProvider>,
    );

    expect(await screen.findByText("Mastery Over Time")).toBeInTheDocument();
    expect(screen.getByText("50% (1/2)")).toBeInTheDocument();
    expect(screen.getByText("No attempts")).toBeInTheDocument();
    expect(screen.getByText("+32.0%")).toBeInTheDocument();

    // Filter to one concept and change delta sort order.
    fireEvent.change(screen.getByLabelText("Concept filter"), {
      target: { value: "arrays_indexing" },
    });
    fireEvent.change(screen.getByLabelText("Sort by"), {
      target: { value: "concept" },
    });
    expect(screen.getByLabelText("Concept filter")).toHaveValue("arrays_indexing");
    expect(screen.getByLabelText("Sort by")).toHaveValue("concept");
  });

  it("surfaces API errors explicitly without mock fallback", async () => {
    seedLearner();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string) => {
        if (url.endsWith("/health")) {
          return mockJsonResponse({
            status: "ok",
            version: "0.1.0",
            llm_provider: "none",
            database: "sqlite",
          });
        }
        return mockJsonResponse({ detail: "Progress service down" }, 503);
      }),
    );

    render(
      <SessionProvider>
        <ProgressView />
      </SessionProvider>,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(/HTTP 503/);
    expect(screen.getByRole("alert")).toHaveTextContent(/Progress service down/);
  });
});
