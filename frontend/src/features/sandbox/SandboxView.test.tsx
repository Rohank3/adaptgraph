import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setMockModeEnabled } from "../../api/client";
import { MOCK_DS_EDGES, MOCK_DS_NODES } from "../../api/mockData";
import { SessionProvider } from "../../api/session";
import {
  MAX_REPLAY_ROWS,
  MAX_UPLOAD_BYTES,
  validateCsvFile,
  validateReplayJsonText,
} from "./sandboxApi";
import { SandboxView } from "./SandboxView";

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
  it("accepts a valid replay payload and applies slider overrides", () => {
    const raw = JSON.stringify({
      course_slug: "ds",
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
    const res = validateReplayJsonText(raw, { p_init: 0.4 });
    expect(res.error).toBeUndefined();
    expect(res.payload?.course_slug).toBe("ds");
    expect(res.payload?.bkt_overrides.p_init).toBe(0.4);
    expect(res.payload?.attempts).toHaveLength(1);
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

describe("SandboxView", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setMockModeEnabled(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("runs Tab 1 JSON replay and renders single-learner trace and DAG gaps", async () => {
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
                bkt_before: 0.3,
                bkt_after: 0.14,
              },
            ],
          });
        }
        return mockJsonResponse({ detail: "Not found" }, 404);
      }),
    );

    renderSandbox();
    fireEvent.click(screen.getByRole("button", { name: "Run Replay" }));

    expect(await screen.findByText("Replay Trace & DAG Summary")).toBeInTheDocument();
    expect(screen.getByText("arrays_indexing", { selector: "span" })).toBeInTheDocument();
    expect(screen.getByText("binary_search <- arrays_indexing")).toBeInTheDocument();
    expect(screen.getByText("0.140")).toBeInTheDocument();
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

  it("runs Tab 2 static simulator with fetched presets and renders P/R/F1 metrics", async () => {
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
          return mockJsonResponse({
            weak_detection: { precision: 0.85, recall: 0.9, f1: 0.874 },
            root_gap_detection: { precision: 0.8, recall: 0.75, f1: 0.774 },
            dag_validity_rate: 1.0,
            root_gaps: ["recursion"],
            downstream_gaps: [],
          });
        }
        return mockJsonResponse({ detail: "Not found" }, 404);
      }),
    );

    renderSandbox();
    fireEvent.click(await screen.findByRole("tab", { name: "Static Mastery Simulator" }));
    fireEvent.click(await screen.findByRole("button", { name: "Preset Alpha" }));
    fireEvent.click(screen.getByRole("button", { name: "Run Static Simulation" }));

    expect(await screen.findByText("0.874")).toBeInTheDocument();
    expect(screen.getByText("0.774")).toBeInTheDocument();
    expect(screen.getByText("100%")).toBeInTheDocument();
  });

  it("runs Tab 3 live scenario builder across questions and stateless grading", async () => {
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
    fireEvent.click(await screen.findByRole("button", { name: "Load Questions" }));

    expect(await screen.findByText("What is pointer size context?")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/Address value/i));
    fireEvent.click(screen.getByRole("button", { name: "Grade Statelessly" }));

    await waitFor(() => {
      expect(screen.getByText("Grading Feedback")).toBeInTheDocument();
    });
    expect(screen.getByText("A pointer holds a memory address.")).toBeInTheDocument();
    expect(screen.getByText("0.680")).toBeInTheDocument();
  });
});
