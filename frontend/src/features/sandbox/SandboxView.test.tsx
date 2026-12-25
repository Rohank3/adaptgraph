import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setMockModeEnabled } from "../../api/client";
import { MOCK_DS_EDGES, MOCK_DS_NODES } from "../../api/mockData";
import { SessionProvider } from "../../api/session";
import {
  MAX_REPLAY_ROWS,
  MAX_UPLOAD_BYTES,
  validateBKTOverrides,
  validateCsvFile,
  validateReplayJsonText,
} from "./sandboxApi";
import { SandboxView } from "./SandboxView";
import { TraceSummaryView } from "./TraceSummaryView";

function mockJsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

function renderSandbox() {
  return render(
    <SessionProvider>
      <SandboxView />
    </SessionProvider>,
  );
}

describe("sandboxApi validation", () => {
  it("preserves JSON bkt_overrides when untouched and applies only modified keys", () => {
    const raw = JSON.stringify({
      course_slug: "ds",
      bkt_overrides: { p_init: 0.55, p_guess: 0.05 },
      attempts: [
        {
          concept_id: "arrays_indexing",
          difficulty: "medium",
          is_correct: false,
          skipped: true,
          mode: "diagnostic_quick",
        },
      ],
    });
    const untouched = validateReplayJsonText(raw, {});
    expect(untouched.error).toBeUndefined();
    expect(untouched.payload?.bkt_overrides).toEqual({ p_init: 0.55, p_guess: 0.05 });

    const selective = validateReplayJsonText(raw, { p_init: 0.42 });
    expect(selective.error).toBeUndefined();
    expect(selective.payload?.bkt_overrides).toEqual({ p_init: 0.42, p_guess: 0.05 });
  });

  it("rejects weak_below >= mastered_at in overrides and merged replay payloads", () => {
    expect(validateBKTOverrides({ weak_below: 0.85, mastered_at: 0.6 }).error).toMatch(
      /strictly less than/i,
    );
    expect(validateBKTOverrides({ weak_below: 0.8 }).error).toMatch(/strictly less than/i);

    const raw = JSON.stringify({
      course_slug: "ds",
      bkt_overrides: { mastered_at: 0.6 },
      attempts: [{ concept_id: "prog_basics", difficulty: "easy", is_correct: true }],
    });
    expect(validateReplayJsonText(raw, { weak_below: 0.7 }).error).toMatch(/strictly less than/i);
  });

  it("rejects null for course_slug, learner_id, and timestamp", () => {
    expect(
      validateReplayJsonText(
        JSON.stringify({
          course_slug: null,
          attempts: [{ concept_id: "prog_basics", difficulty: "easy", is_correct: true }],
        }),
      ).error,
    ).toMatch(/course_slug/i);

    expect(
      validateReplayJsonText(
        JSON.stringify({
          attempts: [
            { concept_id: "prog_basics", difficulty: "easy", is_correct: true, learner_id: null },
          ],
        }),
      ).error,
    ).toMatch(/learner_id/i);

    expect(
      validateReplayJsonText(
        JSON.stringify({
          attempts: [
            { concept_id: "prog_basics", difficulty: "easy", is_correct: true, timestamp: null },
          ],
        }),
      ).error,
    ).toMatch(/timestamp/i);
  });

  it("rejects malformed JSON, unknown fields, and invalid row values", () => {
    expect(validateReplayJsonText("{bad").error).toMatch(/Invalid JSON/i);
    expect(validateReplayJsonText(JSON.stringify({ attempts: [] })).error).toMatch(/non-empty/i);
    expect(
      validateReplayJsonText(JSON.stringify({ extra: 1, attempts: [] })).error,
    ).toMatch(/Unexpected top-level/i);
    expect(
      validateReplayJsonText(
        JSON.stringify({
          attempts: [{ concept_id: "BadSlug", difficulty: "easy", is_correct: true }],
        }),
      ).error,
    ).toMatch(/concept_id/i);
    expect(
      validateReplayJsonText(
        JSON.stringify({
          attempts: [{ concept_id: "prog_basics", difficulty: "extreme", is_correct: true }],
        }),
      ).error,
    ).toMatch(/difficulty/i);
  });

  it("enforces 1 MB byte cap and 5,000-row limit", () => {
    const tooLargeText = "a".repeat(MAX_UPLOAD_BYTES + 10);
    expect(validateReplayJsonText(tooLargeText).error).toMatch(/1 MB/i);

    const manyRows = Array.from({ length: MAX_REPLAY_ROWS + 1 }, () => ({
      concept_id: "prog_basics",
      difficulty: "easy" as const,
      is_correct: true,
    }));
    expect(validateReplayJsonText(JSON.stringify({ attempts: manyRows })).error).toMatch(
      /5000 rows/i,
    );
  });

  it("validates CSV file extension, emptiness, and 1 MB size limit", () => {
    expect(validateCsvFile(null)).toMatch(/Select a CSV/i);
    expect(validateCsvFile(new File([], "empty.csv", { type: "text/csv" }))).toMatch(/empty/i);
    expect(
      validateCsvFile(new File(["x"], "notes.txt", { type: "text/plain" })),
    ).toMatch(/\.csv/i);
    const oversized = new File(["x".repeat(MAX_UPLOAD_BYTES + 1)], "big.csv", {
      type: "text/csv",
    });
    expect(validateCsvFile(oversized)).toMatch(/1 MB/i);
    const valid = new File(["concept_id,difficulty,is_correct\nprog_basics,easy,true"], "ok.csv", {
      type: "text/csv",
    });
    expect(validateCsvFile(valid)).toBeNull();
  });
});

describe("TraceSummaryView", () => {
  it("formats null aggregate values as N/A and wraps long values safely", () => {
    render(
      <TraceSummaryView
        data={{
          learners: [],
          aggregate_summary: {
            missing_metric: null,
            root_gap_frequency: { arrays_indexing: 3, graph_traversals_bfs_dfs: 2 },
          },
        }}
      />,
    );
    const naEl = screen.getByText("N/A");
    expect(naEl).toHaveClass("break-all");
    expect(naEl.closest("div")).toHaveClass("min-w-0");
  });
});

describe("SandboxView", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setMockModeEnabled(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("preserves pasted JSON bkt_overrides on Tab 1 and overrides only moved sliders", async () => {
    const sentBodies: Array<Record<string, unknown>> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
        if (url.endsWith("/health")) {
          return mockJsonResponse({
            status: "ok",
            version: "0.1.0",
            llm_provider: "none",
            database: "sqlite",
          });
        }
        if (url.endsWith("/sandbox/replay")) {
          sentBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
          return mockJsonResponse({
            root_gaps: ["arrays_indexing"],
            downstream_gaps: [{ concept_id: "binary_search", root_gaps: ["arrays_indexing"] }],
            events: [
              {
                concept_id: "arrays_indexing",
                difficulty: "medium",
                mode: "practice",
                is_correct: false,
                skipped: false,
                bkt_before: 0.55,
                bkt_after: 0.14,
              },
            ],
          });
        }
        return mockJsonResponse({ detail: "Not found" }, 404);
      }),
    );

    renderSandbox();
    const textarea = screen.getByLabelText(/Attempt log JSON/i);
    fireEvent.change(textarea, {
      target: {
        value: JSON.stringify({
          course_slug: "ds",
          bkt_overrides: { p_init: 0.55, p_guess: 0.05 },
          attempts: [{ concept_id: "arrays_indexing", difficulty: "medium", is_correct: false }],
        }),
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "Run Replay" }));

    expect(await screen.findByText("Replay Trace & DAG Summary")).toBeInTheDocument();
    expect(sentBodies[0].bkt_overrides).toEqual({ p_init: 0.55, p_guess: 0.05 });

    // Moving only Prior P(L0) overrides p_init while preserving p_guess from JSON.
    const priorSlider = screen.getAllByLabelText("Prior P(L0)")[0];
    fireEvent.change(priorSlider, { target: { value: "0.42" } });
    fireEvent.click(screen.getByRole("button", { name: "Run Replay" }));

    await waitFor(() => expect(sentBodies).toHaveLength(2));
    expect(sentBodies[1].bkt_overrides).toEqual({ p_init: 0.42, p_guess: 0.05 });

    // Switching to CSV mode clears the previous replay result.
    fireEvent.click(screen.getByRole("button", { name: "CSV Upload" }));
    expect(screen.queryByText("Replay Trace & DAG Summary")).not.toBeInTheDocument();
  });

  it("blocks submission when weak_below >= mastered_at", async () => {
    const replaySpy = vi.fn();
    let settledFetches = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string) => {
        if (url.endsWith("/health")) {
          settledFetches += 1;
          return mockJsonResponse({
            status: "ok",
            version: "0.1.0",
            llm_provider: "none",
            database: "sqlite",
          });
        }
        if (url.endsWith("/sandbox/replay")) {
          replaySpy();
          return mockJsonResponse({});
        }
        settledFetches += 1;
        return mockJsonResponse({ detail: "Not found" }, 404);
      }),
    );

    renderSandbox();
    await waitFor(() => expect(settledFetches).toBe(3));
    const weakSlider = screen.getAllByLabelText("Weak below")[0];
    fireEvent.change(weakSlider, { target: { value: "0.85" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/strictly less than/i);
    fireEvent.click(screen.getByRole("button", { name: "Run Replay" }));
    expect(replaySpy).not.toHaveBeenCalled();
  });

  it("surfaces server errors instead of falling back to mocks on replay failure", async () => {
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
        if (url.endsWith("/sandbox/replay")) {
          return mockJsonResponse(
            { detail: "Adaptive engine module 'app.engine.replay' is not yet available." },
            503,
          );
        }
        return mockJsonResponse({ detail: "Not found" }, 404);
      }),
    );

    renderSandbox();
    fireEvent.click(screen.getByRole("button", { name: "Run Replay" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/HTTP 503/);
    expect(screen.getByRole("alert")).toHaveTextContent(/not yet available/i);
  });

  it("runs Tab 2 static simulator, locks controls while running, and skips presets on graph failure", async () => {
    const deferred: { resolve?: (value: unknown) => void } = {};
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
        if (url.endsWith("/courses/ds/graph")) {
          return mockJsonResponse({
            course_slug: "ds",
            nodes: MOCK_DS_NODES,
            edges: MOCK_DS_EDGES,
          });
        }
        if (url.endsWith("/sandbox/presets")) {
          return mockJsonResponse({
            presets: [
              {
                id: "alice",
                label: "Preset Alpha",
                description: "Weak recursion profile",
                true_mastery: { recursion: 0.25, prog_basics: 0.9 },
              },
            ],
          });
        }
        if (url.endsWith("/sandbox/simulate")) {
          return new Promise((resolve) => {
            deferred.resolve = resolve;
          });
        }
        return mockJsonResponse({ detail: "Not found" }, 404);
      }),
    );

    renderSandbox();
    fireEvent.click(await screen.findByRole("tab", { name: "Static Mastery Simulator" }));
    const presetBtn = await screen.findByRole("button", { name: "Preset Alpha" });
    fireEvent.click(presetBtn);
    fireEvent.click(screen.getByRole("button", { name: "Run Static Simulation" }));

    expect(presetBtn).toBeDisabled();
    deferred.resolve?.(
      mockJsonResponse({
        weak_detection: { precision: 0.85, recall: 0.9, f1: 0.874 },
        root_gap_detection: { precision: 0.8, recall: 0.75, f1: 0.774 },
        dag_validity_rate: 1.0,
        root_gaps: ["recursion"],
        downstream_gaps: [],
      }),
    );

    expect(await screen.findByText("0.874")).toBeInTheDocument();
    expect(screen.getByText("0.774")).toBeInTheDocument();
    expect(screen.getByText("100%")).toBeInTheDocument();
    expect(presetBtn).not.toBeDisabled();
  });

  it("skips preset fetch when course graph fails on Tab 2", async () => {
    const presetSpy = vi.fn();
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
        if (url.endsWith("/courses/ds/graph")) {
          return mockJsonResponse({ detail: "Graph unavailable" }, 500);
        }
        if (url.endsWith("/sandbox/presets")) {
          presetSpy();
          return mockJsonResponse({ presets: [] });
        }
        return mockJsonResponse({ detail: "Not found" }, 404);
      }),
    );

    renderSandbox();
    fireEvent.click(screen.getByRole("tab", { name: "Static Mastery Simulator" }));
    const simPanel = screen.getByRole("tabpanel", { name: "Static Mastery Simulator" });
    expect(await within(simPanel).findByText("Failed to load concepts")).toBeInTheDocument();
    expect(presetSpy).not.toHaveBeenCalled();
  });

  it("runs Tab 3 with focus-visible chips, clears stale questions on error, and grades statelessly", async () => {
    let failQuestions = false;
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
        if (url.endsWith("/courses/ds/graph")) {
          return mockJsonResponse({
            course_slug: "ds",
            nodes: MOCK_DS_NODES.slice(0, 3),
            edges: [],
          });
        }
        if (url.endsWith("/sandbox/questions")) {
          if (failQuestions) {
            return mockJsonResponse({ detail: "Question service down" }, 500);
          }
          return mockJsonResponse({
            questions: [
              {
                id: "prog_basics_01",
                concept_id: "prog_basics",
                difficulty: "easy",
                format: "mcq",
                prompt: "What is pointer size context?",
                options: [
                  { id: "a", text: "Address value" },
                  { id: "b", text: "Float literal" },
                ],
                co_ids: ["CO1"],
              },
            ],
          });
        }
        if (url.endsWith("/sandbox/grade")) {
          return mockJsonResponse({
            results: [
              {
                question_id: "prog_basics_01",
                concept_id: "prog_basics",
                difficulty: "easy",
                is_correct: true,
                skipped: false,
                solution_explanation: "A pointer holds a memory address.",
              },
            ],
            trace: {
              events: [
                {
                  concept_id: "prog_basics",
                  difficulty: "easy",
                  mode: "practice",
                  is_correct: true,
                  skipped: false,
                  bkt_before: 0.3,
                  bkt_after: 0.68,
                },
              ],
            },
            dag_summary: {
              root_gaps: [],
              downstream_gaps: [],
            },
          });
        }
        return mockJsonResponse({ detail: "Not found" }, 404);
      }),
    );

    renderSandbox();
    fireEvent.click(screen.getByRole("tab", { name: "Live Scenario Builder" }));
    const scenarioPanel = screen.getByRole("tabpanel", { name: "Live Scenario Builder" });
    const chipLabel = (await within(scenarioPanel).findByText("Programming Basics")).closest(
      "label",
    );
    expect(chipLabel).toHaveClass("focus-within:outline-2");

    fireEvent.click(within(scenarioPanel).getByRole("button", { name: "Load Questions" }));
    expect(
      await within(scenarioPanel).findByText("What is pointer size context?"),
    ).toBeInTheDocument();

    fireEvent.click(within(scenarioPanel).getByLabelText(/Address value/i));
    fireEvent.click(within(scenarioPanel).getByRole("button", { name: "Grade Statelessly" }));

    await waitFor(() => {
      expect(within(scenarioPanel).getByText("Grading Feedback")).toBeInTheDocument();
    });
    expect(within(scenarioPanel).getByText("A pointer holds a memory address.")).toBeInTheDocument();
    expect(within(scenarioPanel).getByText("0.680")).toBeInTheDocument();

    // Failing a subsequent Load Questions clears stale questions.
    failQuestions = true;
    fireEvent.click(within(scenarioPanel).getByRole("button", { name: "Load Questions" }));
    expect(await within(scenarioPanel).findByRole("alert")).toHaveTextContent(
      /Question service down/,
    );
    expect(
      within(scenarioPanel).queryByText("What is pointer size context?"),
    ).not.toBeInTheDocument();
  });
});
