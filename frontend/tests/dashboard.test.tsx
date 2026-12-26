import { cloneElement, isValidElement, type ReactElement } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setMockModeEnabled } from "../src/api/client";
import { MOCK_DS_EDGES, MOCK_DS_NODES } from "../src/api/mockData";
import { SessionProvider } from "../src/api/session";
import { useSession } from "../src/api/sessionContext";
import { DashboardView } from "../src/features/profile/DashboardView";

vi.mock("recharts", async () => {
  const actual = await vi.importActual<typeof import("recharts")>("recharts");
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement }) =>
      isValidElement(children)
        ? cloneElement(children as ReactElement<{ width?: number; height?: number }>, {
            width: 640,
            height: 240,
          })
        : children,
  };
});

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function seedStoredLearner() {
  window.localStorage.setItem(
    "adaptgraph.learner_sessions",
    JSON.stringify([
      {
        learner_id: "learner-dash-1",
        name: "Nilanjan",
        email: "nilanjan@example.edu",
        course_slug: "ds",
        target_date: "2027-02-20",
        session_token: "tok-dash-1",
        created_at: "2026-12-25T10:00:00Z",
        backend_mode: "live",
      },
      {
        learner_id: "learner-dash-2",
        name: "Second Student",
        email: "second@example.edu",
        course_slug: "ds",
        target_date: null,
        session_token: "tok-dash-2",
        created_at: "2026-12-25T10:05:00Z",
        backend_mode: "live",
      },
    ]),
  );
  window.localStorage.setItem("adaptgraph.active_learner_id.live", "learner-dash-1");
}

function SwitchButton() {
  const { selectSession, mockMode, toggleMockMode } = useSession();
  return (
    <div>
      <button type="button" onClick={() => selectSession("learner-dash-2")}>
        Switch to Learner 2
      </button>
      <button type="button" onClick={() => toggleMockMode(!mockMode)}>
        Toggle Mode
      </button>
    </div>
  );
}

describe("DashboardView", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setMockModeEnabled(false);
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders Observed vs Inferred counts, CO Readiness coverage, and Learning Path cards", async () => {
    seedStoredLearner();

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string) => {
        if (url.endsWith("/health")) {
          return {
            ok: true,
            json: async () => ({
              status: "ok",
              version: "0.1.0",
              llm_provider: "none",
              database: "sqlite",
            }),
          };
        }
        if (url.includes("/profile")) {
          return {
            ok: true,
            json: async () => ({
              learner_id: "learner-dash-1",
              name: "Nilanjan",
              course_slug: "ds",
              concepts: {
                arrays_indexing: {
                  mastery_score: 0.31,
                  status: "observed",
                  target_difficulty: "easy",
                  is_persistent_gap: true,
                  recent_misses_last_5: 2,
                  attempt_count: 3,
                },
                binary_search: {
                  mastery_score: 0.44,
                  status: "inferred",
                  target_difficulty: "easy",
                  is_persistent_gap: false,
                  recent_misses_last_5: 0,
                  attempt_count: 0,
                },
              },
              summary: {
                observed_count: 12,
                inferred_count: 8,
                mastered_count: 4,
                persistent_gap_count: 1,
              },
              co_readiness: [
                { code: "CO1", observed_mean: 0.72, observed_count: 3, total_count: 4 },
                { code: "CO6", observed_mean: null, observed_count: 0, total_count: 2 },
              ],
            }),
          };
        }
        if (url.includes("/learnpath")) {
          return {
            ok: true,
            json: async () => ({
              status: "active",
              root_gaps: ["arrays_indexing"],
              downstream_gaps: [{ concept_id: "binary_search", root_gaps: ["arrays_indexing"] }],
              items: [
                {
                  concept_id: "arrays_indexing",
                  bucket: "observed_root_gap",
                  mastery_score: 0.31,
                  status: "observed",
                  target_difficulty: "easy",
                  root_gaps: [],
                  co_ids: ["CO1", "CO2"],
                  rationale_text: "Arrays and Indexing sits at 31% mastery across 3 attempts.",
                  rationale_source: "llm",
                },
              ],
            }),
          };
        }
        if (url.includes("/graph")) {
          return {
            ok: true,
            json: async () => ({
              course_slug: "ds",
              nodes: MOCK_DS_NODES,
              edges: MOCK_DS_EDGES,
            }),
          };
        }
        throw new Error(`Unexpected URL ${url}`);
      }),
    );

    const onPracticeConcept = vi.fn();
    render(
      <SessionProvider>
        <DashboardView onStartDiagnostic={vi.fn()} onPracticeConcept={onPracticeConcept} />
      </SessionProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Nilanjan's DS Mastery Dashboard/i)).toBeInTheDocument();
    });

    expect(screen.getByText("Observed Concepts")).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText("8")).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument();

    expect(screen.getByText("Coverage: 3/4 observed")).toBeInTheDocument();
    expect(screen.getByText("72%")).toBeInTheDocument();
    expect(screen.getByText("Coverage: 0/2 observed")).toBeInTheDocument();
    expect(screen.getByText("Not observed")).toBeInTheDocument();

    expect(screen.getByText("Observed Root Gap")).toBeInTheDocument();
    expect(screen.getByText("LLM-phrased")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText("Concept Mastery Overview")).toBeInTheDocument();
    });
    expect(
      screen.getByText("Arrays and Indexing sits at 31% mastery across 3 attempts."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/30% \(Unassessed\)/i)).not.toBeInTheDocument();
    expect(screen.getAllByText("--").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Start Next Topic" }));
    expect(onPracticeConcept).toHaveBeenCalledWith("arrays_indexing");
  });

  it("clears previous learner dashboard immediately while loading the newly selected learner", async () => {
    seedStoredLearner();

    let resolveSecondProfile!: (val: unknown) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string) => {
        if (url.endsWith("/health")) {
          return {
            ok: true,
            json: async () => ({
              status: "ok",
              version: "0.1.0",
              llm_provider: "none",
              database: "sqlite",
            }),
          };
        }
        if (url.includes("/learners/learner-dash-2/profile")) {
          return new Promise((resolve) => {
            resolveSecondProfile = resolve;
          });
        }
        if (url.includes("/profile")) {
          return {
            ok: true,
            json: async () => ({
              learner_id: "learner-dash-1",
              name: "Nilanjan",
              course_slug: "ds",
              concepts: {},
              summary: {
                observed_count: 10,
                inferred_count: 10,
                mastered_count: 2,
                persistent_gap_count: 0,
              },
              co_readiness: [],
            }),
          };
        }
        if (url.includes("/learnpath")) {
          return {
            ok: true,
            json: async () => ({
              status: "active",
              root_gaps: [],
              downstream_gaps: [],
              items: [],
            }),
          };
        }
        if (url.includes("/graph")) {
          return {
            ok: true,
            json: async () => ({
              course_slug: "ds",
              nodes: MOCK_DS_NODES,
              edges: MOCK_DS_EDGES,
            }),
          };
        }
        throw new Error(`Unexpected URL ${url}`);
      }),
    );

    render(
      <SessionProvider>
        <SwitchButton />
        <DashboardView onStartDiagnostic={vi.fn()} onPracticeConcept={vi.fn()} />
      </SessionProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Nilanjan's DS Mastery Dashboard/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Switch to Learner 2" }));
    expect(screen.queryByText(/Nilanjan's DS Mastery Dashboard/i)).not.toBeInTheDocument();
    expect(
      screen.getByRole("status", { name: "Loading learner profile and learning path..." }),
    ).toBeInTheDocument();

    await act(async () => {
      resolveSecondProfile({
        ok: true,
        json: async () => ({
          learner_id: "learner-dash-2",
          name: "Second Student",
          course_slug: "ds",
          concepts: {},
          summary: {
            observed_count: 0,
            inferred_count: 0,
            mastered_count: 0,
            persistent_gap_count: 0,
          },
          co_readiness: [],
        }),
      });
    });

    await waitFor(() => {
      expect(screen.getByText(/Second Student's DS Mastery Dashboard/i)).toBeInTheDocument();
    });
  });

  it("displays all_mastered state when all 20 concepts are observed at >= 80%", async () => {
    seedStoredLearner();

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string) => {
        if (url.endsWith("/health")) {
          return {
            ok: true,
            json: async () => ({
              status: "ok",
              version: "0.1.0",
              llm_provider: "none",
              database: "sqlite",
            }),
          };
        }
        if (url.includes("/profile")) {
          return {
            ok: true,
            json: async () => ({
              learner_id: "learner-dash-1",
              name: "Nilanjan",
              course_slug: "ds",
              concepts: {},
              summary: {
                observed_count: 20,
                inferred_count: 0,
                mastered_count: 20,
                persistent_gap_count: 0,
              },
              co_readiness: [],
            }),
          };
        }
        if (url.includes("/learnpath")) {
          return {
            ok: true,
            json: async () => ({
              status: "all_mastered",
              root_gaps: [],
              downstream_gaps: [],
              items: [],
            }),
          };
        }
        if (url.includes("/graph")) {
          return {
            ok: true,
            json: async () => ({
              course_slug: "ds",
              nodes: MOCK_DS_NODES,
              edges: MOCK_DS_EDGES,
            }),
          };
        }
        throw new Error(`Unexpected URL ${url}`);
      }),
    );

    render(
      <SessionProvider>
        <DashboardView onStartDiagnostic={vi.fn()} onPracticeConcept={vi.fn()} />
      </SessionProvider>,
    );
    await act(async () => {});

    await waitFor(() => {
      expect(screen.getByText("All 20 DS Concepts Mastered")).toBeInTheDocument();
    });
  });

  it("shows error banner with retry and resets when mockMode toggles", async () => {
    seedStoredLearner();

    let shouldFail = true;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string) => {
        if (url.endsWith("/health")) {
          return {
            ok: true,
            json: async () => ({
              status: "ok",
              version: "0.1.0",
              llm_provider: "none",
              database: "sqlite",
            }),
          };
        }
        if (shouldFail) {
          return {
            ok: false,
            status: 500,
            json: async () => ({ detail: "Backend error" }),
          };
        }
        if (url.includes("/profile")) {
          return {
            ok: true,
            json: async () => ({
              learner_id: "learner-dash-1",
              name: "Nilanjan",
              course_slug: "ds",
              concepts: {},
              summary: {
                observed_count: 1,
                inferred_count: 19,
                mastered_count: 0,
                persistent_gap_count: 0,
              },
              co_readiness: [],
            }),
          };
        }
        if (url.includes("/learnpath")) {
          return {
            ok: true,
            json: async () => ({ status: "active", root_gaps: [], downstream_gaps: [], items: [] }),
          };
        }
        if (url.includes("/graph")) {
          return {
            ok: true,
            json: async () => ({ course_slug: "ds", nodes: MOCK_DS_NODES, edges: MOCK_DS_EDGES }),
          };
        }
        throw new Error(`Unexpected URL ${url}`);
      }),
    );

    render(
      <SessionProvider>
        <SwitchButton />
        <DashboardView onStartDiagnostic={vi.fn()} onPracticeConcept={vi.fn()} />
      </SessionProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Dashboard unavailable")).toBeInTheDocument();
    });

    shouldFail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(screen.getByText(/Nilanjan's DS Mastery Dashboard/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Toggle Mode" }));
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Create Learner Profile" })).toBeInTheDocument();
    });
  });
});
