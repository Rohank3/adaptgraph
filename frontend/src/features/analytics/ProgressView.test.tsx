import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setMockModeEnabled } from "../../api/client";
import { MOCK_DS_COURSE, MOCK_DS_EDGES, MOCK_DS_NODES } from "../../api/mockData";
import { SessionProvider } from "../../api/session";
import {
  buildCoBarData,
  buildMasteryTimeline,
  formatCompactUtc,
  formatDeltaPct,
  summarizeDeltas,
} from "./progressData";
import { ProgressView } from "./ProgressView";

vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children?: ReactNode }) => (
      <div style={{ width: 640, height: 320 }}>
        {isValidElement(children)
          ? cloneElement(children as ReactElement<{ width?: number; height?: number }>, {
              width: 640,
              height: 320,
            })
          : children}
      </div>
    ),
  };
});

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
  it("builds Date.parse-sorted mastery timelines and filters by concept", () => {
    const series = [
      {
        timestamp: "2026-12-25T10:02:00Z",
        concept_id: "arrays_indexing",
        bkt_after: 0.62,
        mode: "practice" as const,
        is_correct: true,
      },
      {
        timestamp: "2026-12-25T15:30:00+05:30",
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

  it("maps CO accuracy, summarizes deltas, and avoids negative zero formatting", () => {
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
    expect(formatDeltaPct(-0.0001)).toBe("0.0%");
    expect(formatDeltaPct(0)).toBe("0.0%");
    expect(formatCompactUtc("2026-12-25T10:02:00Z")).toBe("12-25 10:02 UTC");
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

  it("shows empty state when no learner profile is active", async () => {
    const fetchMock = vi.fn().mockImplementation(async () =>
      mockJsonResponse({
        status: "ok",
        version: "0.1.0",
        llm_provider: "none",
        database: "sqlite",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const onStart = vi.fn();
    render(
      <SessionProvider>
        <ProgressView onStartDiagnostic={onStart} />
      </SessionProvider>,
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByText("No active learner profile")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Go to Diagnostic" }));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("shows empty-attempts state when series is empty and invokes onStartDiagnostic", async () => {
    seedLearner();
    const onStart = vi.fn();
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
          return mockJsonResponse({ course_slug: "ds", nodes: MOCK_DS_NODES, edges: MOCK_DS_EDGES });
        }
        return mockJsonResponse({ series: [], deltas: [], co_accuracy: [] });
      }),
    );

    render(
      <SessionProvider>
        <ProgressView onStartDiagnostic={onStart} />
      </SessionProvider>,
    );
    expect(await screen.findByText("No recorded attempts yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start Diagnostic" }));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("renders KPI summary, falls back gracefully on empty deltas/co_accuracy", async () => {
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
          return mockJsonResponse({ course_slug: "ds", nodes: MOCK_DS_NODES, edges: MOCK_DS_EDGES });
        }
        return mockJsonResponse({
          series: [
            {
              timestamp: "2026-12-25T10:00:00Z",
              concept_id: "arrays_indexing",
              bkt_after: 0.45,
              mode: "diagnostic_quick",
              is_correct: false,
            },
            {
              timestamp: "2026-12-25T10:01:00Z",
              concept_id: "recursion",
              bkt_after: 0.7,
              mode: "practice",
              is_correct: true,
            },
          ],
          deltas: [],
          co_accuracy: [],
        });
      }),
    );

    render(
      <SessionProvider>
        <ProgressView />
      </SessionProvider>,
    );
    expect(await screen.findByText("No Course Outcome accuracy records returned yet.")).toBeInTheDocument();
    expect(screen.getByText("No per-concept delta records returned yet.")).toBeInTheDocument();
    expect(screen.getByText("Total attempts").closest("div")).toHaveTextContent("2");
  });

  it("renders KPI summary, CO attainment badges, filters timeline count, and reorders delta rows", async () => {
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
                concept_id: "recursion",
                pre_bkt: 0.22,
                latest_bkt: 0.5,
                delta: 0.28,
                attempt_count: 1,
              },
              {
                concept_id: "arrays_indexing",
                pre_bkt: 0.3,
                latest_bkt: 0.62,
                delta: 0.32,
                attempt_count: 2,
              },
              {
                concept_id: "binary_search",
                pre_bkt: 0.5,
                latest_bkt: 0.4,
                delta: -0.1,
                attempt_count: 3,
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
    expect(screen.getByText(/3 plotted attempts/)).toBeInTheDocument();
    expect(screen.getByText("50% (1/2)")).toBeInTheDocument();
    expect(screen.getByText("No attempts")).toBeInTheDocument();
    expect(screen.getByText("+32.0%")).toBeInTheDocument();

    const deltaHeading = screen.getByText("Pre to Latest Mastery Deltas");
    const deltaSection = deltaHeading.closest("div")?.parentElement?.parentElement;
    expect(deltaSection).toBeTruthy();

    const getRowIds = () =>
      within(deltaSection as HTMLElement)
        .getAllByRole("row")
        .slice(1)
        .map((row) => row.textContent ?? "");

    // Default sort = largest delta: arrays_indexing (+32%), recursion (+28%), binary_search (-10%).
    let rows = getRowIds();
    expect(rows[0]).toContain("arrays_indexing");
    expect(rows[1]).toContain("recursion");
    expect(rows[2]).toContain("binary_search");

    // Sort by concept ID: arrays_indexing, binary_search, recursion.
    fireEvent.change(screen.getByLabelText("Sort by"), { target: { value: "concept" } });
    rows = getRowIds();
    expect(rows[0]).toContain("arrays_indexing");
    expect(rows[1]).toContain("binary_search");
    expect(rows[2]).toContain("recursion");

    // Sort by most attempts: binary_search (3), arrays_indexing (2), recursion (1).
    fireEvent.change(screen.getByLabelText("Sort by"), { target: { value: "attempts" } });
    rows = getRowIds();
    expect(rows[0]).toContain("binary_search");
    expect(rows[1]).toContain("arrays_indexing");
    expect(rows[2]).toContain("recursion");

    // Filtering narrows timeline plotted attempts count from 3 to 2.
    fireEvent.change(screen.getByLabelText("Concept filter"), {
      target: { value: "arrays_indexing" },
    });
    expect(screen.getByText(/2 plotted attempts/)).toBeInTheDocument();
  });

  it("surfaces API errors explicitly and retries successfully", async () => {
    seedLearner();
    let shouldFail = true;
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
        if (shouldFail) {
          return mockJsonResponse({ detail: "Progress service down" }, 503);
        }
        if (url.endsWith("/courses/ds")) {
          return mockJsonResponse(MOCK_DS_COURSE);
        }
        if (url.endsWith("/courses/ds/graph")) {
          return mockJsonResponse({ course_slug: "ds", nodes: MOCK_DS_NODES, edges: MOCK_DS_EDGES });
        }
        return mockJsonResponse({ series: [], deltas: [], co_accuracy: [] });
      }),
    );

    render(
      <SessionProvider>
        <ProgressView />
      </SessionProvider>,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(/HTTP 503/);
    expect(screen.getByRole("alert")).toHaveTextContent(/Progress service down/);

    shouldFail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No recorded attempts yet")).toBeInTheDocument();
  });
});
