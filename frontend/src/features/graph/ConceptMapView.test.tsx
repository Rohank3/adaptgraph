import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setMockModeEnabled } from "../../api/client";
import { MOCK_DS_COURSE, MOCK_DS_EDGES, MOCK_DS_NODES } from "../../api/mockData";
import { SessionProvider } from "../../api/session";
import type { ConceptMastery } from "../../api/types";
import { ConceptMapView } from "./ConceptMapView";
import {
  buildAdjacencyMaps,
  buildTieredFlowElements,
  classifyNodeState,
  computeConceptAccuracy,
} from "./graphLayout";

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
        learner_id: "learner-map-1",
        name: "Saksham",
        email: "saksham@example.edu",
        course_slug: "ds",
        target_date: null,
        session_token: "tok-map-1",
        created_at: "2026-12-25T10:00:00Z",
        backend_mode: "live",
      },
    ]),
  );
  window.localStorage.setItem("adaptgraph.active_learner_id.live", "learner-map-1");
}

function makeMastery(overrides: Partial<ConceptMastery>): ConceptMastery {
  return {
    mastery_score: 0.5,
    status: "observed",
    target_difficulty: "easy",
    is_persistent_gap: false,
    recent_misses_last_5: 0,
    attempt_count: 1,
    ...overrides,
  };
}

describe("graphLayout helpers", () => {
  it("classifies all 6 visual node states accurately", () => {
    const roots = new Set(["arrays_indexing"]);
    expect(classifyNodeState("prog_basics", undefined, roots)).toBe("unseen");
    expect(
      classifyNodeState("prog_basics", makeMastery({ status: "unseen" }), roots),
    ).toBe("unseen");
    expect(
      classifyNodeState("tries", makeMastery({ status: "inferred", mastery_score: 0.4 }), roots),
    ).toBe("inferred");
    expect(
      classifyNodeState("prog_basics", makeMastery({ mastery_score: 0.85 }), roots),
    ).toBe("mastered");
    expect(
      classifyNodeState("strings", makeMastery({ mastery_score: 0.65 }), roots),
    ).toBe("developing");
    expect(
      classifyNodeState("arrays_indexing", makeMastery({ mastery_score: 0.35 }), roots),
    ).toBe("root_gap");
    expect(
      classifyNodeState("binary_search", makeMastery({ mastery_score: 0.35 }), roots),
    ).toBe("weak");
  });

  it("lays out all 20 DS concepts monotonically by tier with directional edges", () => {
    const elements = buildTieredFlowElements(MOCK_DS_NODES, MOCK_DS_EDGES, {
      masteryByConcept: {},
      rootGapIds: new Set(),
      selectedId: "arrays_indexing",
    });

    expect(elements.nodes).toHaveLength(20);
    expect(elements.edges).toHaveLength(MOCK_DS_EDGES.length);

    const byId = new Map(elements.nodes.map((node) => [node.id, node]));
    for (const edge of MOCK_DS_EDGES) {
      const source = byId.get(edge.prereq_id);
      const target = byId.get(edge.concept_id);
      expect(source).toBeDefined();
      expect(target).toBeDefined();
      expect((target?.position.y ?? 0) > (source?.position.y ?? 0)).toBe(true);
    }

    const connectedEdges = elements.edges.filter((edge) => edge.animated);
    expect(connectedEdges.length).toBeGreaterThan(0);
  });

  it("computes adjacency maps and per-concept accuracy", () => {
    const { prereqsByConcept, dependentsByConcept } = buildAdjacencyMaps(MOCK_DS_EDGES);
    expect(prereqsByConcept.get("binary_search")).toEqual(["complexity_basics", "linear_search"]);
    expect(dependentsByConcept.get("prog_basics")).toContain("arrays_indexing");

    const acc = computeConceptAccuracy(
      [
        {
          timestamp: "2026-12-25T10:00:00Z",
          concept_id: "arrays_indexing",
          bkt_after: 0.5,
          mode: "practice",
          is_correct: true,
        },
        {
          timestamp: "2026-12-25T10:01:00Z",
          concept_id: "arrays_indexing",
          bkt_after: 0.3,
          mode: "practice",
          is_correct: false,
        },
        {
          timestamp: "2026-12-25T10:02:00Z",
          concept_id: "arrays_indexing",
          bkt_after: 0.62,
          mode: "reassess",
          is_correct: true,
        },
      ],
      "arrays_indexing",
    );
    expect(acc).toEqual({ correct: 2, total: 3, pct: 67 });
  });
});

describe("ConceptMapView", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setMockModeEnabled(false);
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders legend, opens inspector drawer with prereqs/downstream/rationale, navigates, and jumps to practice", async () => {
    seedLearner();
    const onPractice = vi.fn();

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
        if (url.endsWith("/profile")) {
          return mockJsonResponse({
            learner_id: "learner-map-1",
            name: "Saksham",
            course_slug: "ds",
            concepts: {
              prog_basics: makeMastery({ mastery_score: 0.88, attempt_count: 2 }),
              arrays_indexing: makeMastery({
                mastery_score: 0.31,
                is_persistent_gap: true,
                attempt_count: 3,
              }),
              binary_search: makeMastery({ mastery_score: 0.42, attempt_count: 2 }),
              tries: makeMastery({ status: "inferred", mastery_score: 0.38, attempt_count: 0 }),
              strings: makeMastery({ status: "unseen", mastery_score: 0.3, attempt_count: 0 }),
            },
            summary: {
              observed_count: 3,
              inferred_count: 1,
              mastered_count: 1,
              persistent_gap_count: 1,
            },
            co_readiness: [],
          });
        }
        if (url.endsWith("/learnpath")) {
          return mockJsonResponse({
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
                rationale_text: "Arrays and Indexing sits at 31% mastery with 1/3 recent accuracy.",
                rationale_source: "template",
              },
            ],
          });
        }
        if (url.endsWith("/progress")) {
          return mockJsonResponse({
            series: [
              {
                timestamp: "2026-12-25T10:00:00Z",
                concept_id: "arrays_indexing",
                bkt_after: 0.25,
                mode: "diagnostic_quick",
                is_correct: false,
              },
              {
                timestamp: "2026-12-25T10:01:00Z",
                concept_id: "arrays_indexing",
                bkt_after: 0.31,
                mode: "practice",
                is_correct: true,
              },
              {
                timestamp: "2026-12-25T10:02:00Z",
                concept_id: "arrays_indexing",
                bkt_after: 0.31,
                mode: "practice",
                is_correct: false,
              },
            ],
            deltas: [],
            co_accuracy: [],
          });
        }
        return mockJsonResponse({ detail: "Not found" }, 404);
      }),
    );

    render(
      <SessionProvider>
        <ConceptMapView onPracticeConcept={onPractice} />
      </SessionProvider>,
    );

    const legend = await screen.findByLabelText("Mastery state legend");
    expect(legend).toHaveTextContent(/Root Gap\s*\(1\)/);
    expect(legend).toHaveTextContent(/Weak\s*\(1\)/);
    expect(legend).toHaveTextContent(/Developing\s*\(0\)/);
    expect(legend).toHaveTextContent(/Mastered\s*\(1\)/);
    expect(legend).toHaveTextContent(/Inferred\s*\(1\)/);
    expect(legend).toHaveTextContent(/Unseen\s*\(16\)/);

    const jumpSelect = screen.getByLabelText("Jump to concept");
    // Unseen concept initialized with mastery_score 0.3 must display "Unseen", not "30%".
    fireEvent.change(jumpSelect, { target: { value: "strings" } });
    const unseenDrawer = await screen.findByRole("dialog", {
      name: /Concept inspector: Strings and Manipulation/i,
    });
    expect(unseenDrawer).not.toHaveTextContent("30%");
    expect(unseenDrawer).toHaveTextContent("Unseen");

    fireEvent.change(jumpSelect, { target: { value: "arrays_indexing" } });

    const drawer = await screen.findByRole("dialog", {
      name: /Concept inspector: Arrays and Indexing/i,
    });
    expect(drawer).toHaveTextContent("31%");
    expect(drawer).toHaveTextContent("1/3 (33%)");
    expect(drawer).toHaveTextContent("Persistent gap");
    expect(drawer).toHaveTextContent("Template");
    expect(drawer).toHaveTextContent(/31% mastery/);

    // Escape pressed inside the <select> does not close the drawer.
    fireEvent.keyDown(jumpSelect, { key: "Escape" });
    expect(
      screen.getByRole("dialog", { name: /Concept inspector: Arrays and Indexing/i }),
    ).toBeInTheDocument();

    // Jump to prerequisite inside the drawer.
    fireEvent.click(screen.getByRole("button", { name: "Programming Basics" }));
    expect(
      await screen.findByRole("dialog", { name: /Concept inspector: Programming Basics/i }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Practice Programming Basics" }));
    expect(onPractice).toHaveBeenCalledWith("prog_basics");

    // Escape closes the drawer.
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("renders anonymous notice and Unseen (20) legend when signed out", async () => {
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
        return mockJsonResponse({ detail: "Not found" }, 404);
      }),
    );

    render(
      <SessionProvider>
        <ConceptMapView />
      </SessionProvider>,
    );

    const notice = await screen.findByText(/No active learner session/i);
    expect(notice.closest("[role='status']")).toBeInTheDocument();
    expect(screen.getByLabelText("Mastery state legend")).toHaveTextContent(/Unseen\s*\(20\)/);
  });

  it("surfaces API errors explicitly without mock fallback", async () => {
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
        return mockJsonResponse({ detail: "Course graph offline" }, 503);
      }),
    );

    render(
      <SessionProvider>
        <ConceptMapView />
      </SessionProvider>,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(/HTTP 503/);
    expect(screen.getByRole("alert")).toHaveTextContent(/Course graph offline/);
  });
});
