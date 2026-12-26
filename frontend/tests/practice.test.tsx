import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setMockModeEnabled } from "../src/api/client";
import { MOCK_DS_COURSE, MOCK_DS_EDGES, MOCK_DS_NODES } from "../src/api/mockData";
import { SessionProvider } from "../src/api/session";
import { useSession } from "../src/api/sessionContext";
import { PracticeView } from "../src/features/practice/PracticeView";

function ModeToggleButton() {
  const { mockMode, toggleMockMode } = useSession();
  return (
    <button type="button" onClick={() => toggleMockMode(!mockMode)}>
      Toggle Mode
    </button>
  );
}

function seedStoredLearner() {
  window.localStorage.setItem(
    "adaptgraph.learner_sessions",
    JSON.stringify([
      {
        learner_id: "learner-prac-1",
        name: "Nilanjan",
        email: "nilanjan@example.edu",
        course_slug: "ds",
        target_date: null,
        session_token: "tok-prac-1",
        created_at: "2026-12-25T10:00:00Z",
        backend_mode: "live",
      },
    ]),
  );
  window.localStorage.setItem("adaptgraph.active_learner_id.live", "learner-prac-1");
}

describe("PracticeView", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setMockModeEnabled(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders study note, Review repeat badge, persistent-gap banner, live BKT delta, and Reassess trigger", async () => {
    seedStoredLearner();

    const requestedModes: string[] = [];
    let profileFetchCount = 0;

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
        if (url.endsWith("/courses/ds")) {
          return {
            ok: true,
            json: async () => MOCK_DS_COURSE,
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
        if (url.includes("/profile")) {
          profileFetchCount += 1;
          return {
            ok: true,
            json: async () => ({
              learner_id: "learner-prac-1",
              name: "Nilanjan",
              course_slug: "ds",
              concepts: {
                prog_basics: {
                  mastery_score: 0.25,
                  status: "observed",
                  target_difficulty: "easy",
                  is_persistent_gap: false,
                  recent_misses_last_5: 1,
                  attempt_count: 1,
                },
                arrays_indexing: {
                  mastery_score: profileFetchCount > 1 ? 0.19 : 0.31,
                  status: "observed",
                  target_difficulty: "easy",
                  is_persistent_gap: true,
                  recent_misses_last_5: profileFetchCount > 1 ? 4 : 3,
                  attempt_count: profileFetchCount > 1 ? 5 : 4,
                },
              },
              summary: {
                observed_count: 2,
                inferred_count: 18,
                mastered_count: 0,
                persistent_gap_count: 1,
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
              root_gaps: ["prog_basics"],
              downstream_gaps: [{ concept_id: "arrays_indexing", root_gaps: ["prog_basics"] }],
              items: [
                {
                  concept_id: "arrays_indexing",
                  bucket: "observed_downstream_gap",
                  mastery_score: 0.31,
                  status: "observed",
                  target_difficulty: "easy",
                  root_gaps: ["prog_basics"],
                  co_ids: ["CO1", "CO2"],
                  rationale_text: "Arrays and Indexing sits at 31% mastery.",
                  rationale_source: "template",
                },
              ],
            }),
          };
        }
        if (url.includes("/practice/next")) {
          const parsedUrl = new URL(url, "http://localhost");
          const requestedMode = parsedUrl.searchParams.get("mode") ?? "practice";
          requestedModes.push(requestedMode);
          return {
            ok: true,
            json: async () => ({
              question: {
                id: requestedMode === "reassess" ? "arrays_indexing_02" : "arrays_indexing_01",
                concept_id: "arrays_indexing",
                difficulty: requestedMode === "reassess" ? "medium" : "easy",
                format: "mcq",
                prompt:
                  requestedMode === "reassess"
                    ? "Reassess question prompt"
                    : "Given `int arr[5] = {10, 20, 30, 40, 50};`, what is `*(arr + 3)`?",
                options: [
                  { id: "a", text: "20" },
                  { id: "b", text: "30" },
                  { id: "c", text: "40" },
                  { id: "d", text: "50" },
                ],
                co_ids: ["CO1", "CO2"],
              },
              mode: requestedMode,
              is_repeat: requestedMode === "practice",
              target_difficulty: requestedMode === "reassess" ? "medium" : "easy",
            }),
          };
        }
        if (url.includes("/assess/answer")) {
          return {
            ok: true,
            json: async () => ({
              is_correct: false,
              solution_explanation: "*(arr + 3) evaluates to arr[3] which is 40.",
              concept_id: "arrays_indexing",
              bkt_before: 0.31,
              bkt_after: 0.19,
              target_difficulty: "easy",
              is_persistent_gap: true,
              should_revisit_prereq: true,
              learnpath: {
                status: "active",
                root_gaps: ["prog_basics"],
                downstream_gaps: [],
                items: [
                  {
                    concept_id: "prog_basics",
                    bucket: "observed_root_gap",
                    mastery_score: 0.25,
                    status: "observed",
                    target_difficulty: "easy",
                    root_gaps: [],
                    co_ids: ["CO1"],
                    rationale_text: "Programming Basics needs review.",
                    rationale_source: "template",
                  },
                ],
              },
            }),
          };
        }
        throw new Error(`Unexpected URL ${url}`);
      }),
    );

    render(
      <SessionProvider>
        <PracticeView
          conceptSlug="arrays_indexing"
          onSelectConcept={vi.fn()}
          onGoOnboarding={vi.fn()}
          onGoDashboard={vi.fn()}
        />
      </SessionProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Review repeat")).toBeInTheDocument();
    });

    expect(screen.getByText("Persistent Gap Flagged")).toBeInTheDocument();
    expect(screen.getByText(/Recent misses: 3 of last 5/i)).toBeInTheDocument();
    expect(screen.getByText("Study Note")).toBeInTheDocument();
    expect(screen.getByText("Template")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: /a\./i }));
    fireEvent.click(screen.getByRole("button", { name: "Check Answer" }));

    await waitFor(() => {
      expect(screen.getByText("Incorrect Answer")).toBeInTheDocument();
    });
    expect(screen.getByText(/BKT: 31% → 19%/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Recommended: Revisit weak prerequisite concepts before advancing/i),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText(/Recent misses: 4 of last 5/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByRole("button", { name: "Reassess Concept" })[0]);
    await waitFor(() => {
      expect(screen.getByText("Reassess question prompt")).toBeInTheDocument();
    });
    expect(requestedModes).toContain("reassess");
  });

  it("retries context loading when initial context fetch fails", async () => {
    seedStoredLearner();

    let failOnce = true;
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
        if (failOnce) {
          failOnce = false;
          return {
            ok: false,
            status: 500,
            json: async () => ({ detail: "Database temporarily unavailable" }),
          };
        }
        if (url.endsWith("/courses/ds")) {
          return { ok: true, json: async () => MOCK_DS_COURSE };
        }
        if (url.includes("/graph")) {
          return { ok: true, json: async () => ({ course_slug: "ds", nodes: MOCK_DS_NODES, edges: MOCK_DS_EDGES }) };
        }
        if (url.includes("/profile")) {
          return {
            ok: true,
            json: async () => ({
              learner_id: "learner-prac-1",
              name: "Nilanjan",
              course_slug: "ds",
              concepts: {},
              summary: { observed_count: 0, inferred_count: 0, mastered_count: 0, persistent_gap_count: 0 },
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
        if (url.includes("/practice/next")) {
          return {
            ok: true,
            json: async () => ({
              question: {
                id: "prog_basics_01",
                concept_id: "prog_basics",
                difficulty: "easy",
                format: "fill_blank",
                prompt: "What is printed?",
                co_ids: ["CO1"],
              },
              mode: "practice",
              is_repeat: false,
              target_difficulty: "easy",
            }),
          };
        }
        throw new Error(`Unexpected URL ${url}`);
      }),
    );

    render(
      <SessionProvider>
        <PracticeView
          onSelectConcept={vi.fn()}
          onGoOnboarding={vi.fn()}
          onGoDashboard={vi.fn()}
        />
      </SessionProvider>,
    );
    await act(async () => {});

    await waitFor(() => {
      expect(screen.getByText("Could not load practice workspace")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(screen.getByText("What is printed?")).toBeInTheDocument();
    });
  });

  it("cancels in-flight submit when switching concepts so stale results never overwrite the new concept (Bug A)", async () => {
    seedStoredLearner();

    let resolveSubmit!: (val: unknown) => void;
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
        if (url.endsWith("/courses/ds")) {
          return { ok: true, json: async () => MOCK_DS_COURSE };
        }
        if (url.includes("/graph")) {
          return {
            ok: true,
            json: async () => ({ course_slug: "ds", nodes: MOCK_DS_NODES, edges: MOCK_DS_EDGES }),
          };
        }
        if (url.includes("/profile")) {
          return {
            ok: true,
            json: async () => ({
              learner_id: "learner-prac-1",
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
        if (url.includes("concept_slug=arrays_indexing")) {
          return {
            ok: true,
            json: async () => ({
              question: {
                id: "arrays_indexing_01",
                concept_id: "arrays_indexing",
                difficulty: "easy",
                format: "fill_blank",
                prompt: "Arrays question prompt",
                co_ids: ["CO1"],
              },
              mode: "practice",
              is_repeat: false,
              target_difficulty: "easy",
            }),
          };
        }
        if (url.includes("concept_slug=linked_lists")) {
          return {
            ok: true,
            json: async () => ({
              question: {
                id: "linked_lists_01",
                concept_id: "linked_lists",
                difficulty: "medium",
                format: "fill_blank",
                prompt: "Linked lists question prompt",
                co_ids: ["CO2"],
              },
              mode: "practice",
              is_repeat: false,
              target_difficulty: "medium",
            }),
          };
        }
        if (url.includes("/assess/answer")) {
          return new Promise((resolve) => {
            resolveSubmit = resolve;
          });
        }
        throw new Error(`Unexpected URL ${url}`);
      }),
    );

    render(
      <SessionProvider>
        <PracticeView
          conceptSlug="arrays_indexing"
          onSelectConcept={vi.fn()}
          onGoOnboarding={vi.fn()}
          onGoDashboard={vi.fn()}
        />
      </SessionProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Arrays question prompt")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Your answer/i), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "Check Answer" }));

    fireEvent.change(screen.getByLabelText("Practice Concept"), {
      target: { value: "linked_lists" },
    });

    await waitFor(() => {
      expect(screen.getByText("Linked lists question prompt")).toBeInTheDocument();
    });

    expect(screen.getByRole("button", { name: "Check Answer" })).toBeEnabled();

    await act(async () => {
      resolveSubmit({
        ok: true,
        json: async () => ({
          is_correct: true,
          solution_explanation: "Stale arrays explanation",
          concept_id: "arrays_indexing",
          bkt_before: 0.3,
          bkt_after: 0.65,
          target_difficulty: "medium",
          is_persistent_gap: false,
          should_revisit_prereq: false,
          learnpath: { status: "active", root_gaps: [], downstream_gaps: [], items: [] },
        }),
      });
    });

    expect(screen.queryByText("Stale arrays explanation")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check Answer" })).toBeEnabled();
  });

  it("gates question fetch until context succeeds on /practice/<slug> and resets on mockMode toggle (Bug B)", async () => {
    seedStoredLearner();

    let failContext = true;
    const fetchedUrls: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string) => {
        fetchedUrls.push(url);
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
        if (failContext) {
          return {
            ok: false,
            status: 500,
            json: async () => ({ detail: "Context unavailable" }),
          };
        }
        if (url.endsWith("/courses/ds")) {
          return { ok: true, json: async () => MOCK_DS_COURSE };
        }
        if (url.includes("/graph")) {
          return {
            ok: true,
            json: async () => ({ course_slug: "ds", nodes: MOCK_DS_NODES, edges: MOCK_DS_EDGES }),
          };
        }
        if (url.includes("/profile")) {
          return {
            ok: true,
            json: async () => ({
              learner_id: "learner-prac-1",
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
        if (url.includes("/practice/next")) {
          return {
            ok: true,
            json: async () => ({
              question: {
                id: "arrays_indexing_01",
                concept_id: "arrays_indexing",
                difficulty: "easy",
                format: "fill_blank",
                prompt: "Loaded after retry",
                co_ids: ["CO1"],
              },
              mode: "practice",
              is_repeat: false,
              target_difficulty: "easy",
            }),
          };
        }
        throw new Error(`Unexpected URL ${url}`);
      }),
    );

    render(
      <SessionProvider>
        <ModeToggleButton />
        <PracticeView
          conceptSlug="arrays_indexing"
          onSelectConcept={vi.fn()}
          onGoOnboarding={vi.fn()}
          onGoDashboard={vi.fn()}
        />
      </SessionProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Could not load practice workspace")).toBeInTheDocument();
    });

    expect(fetchedUrls.some((u) => u.includes("/practice/next"))).toBe(false);

    failContext = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(screen.getByText("Loaded after retry")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Toggle Mode" }));
    await waitFor(() => {
      expect(screen.getByText("No active learner profile")).toBeInTheDocument();
    });
  });
});
