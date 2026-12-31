import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setMockModeEnabled } from "../src/api/client";
import { SessionProvider } from "../src/api/session";
import { useSession } from "../src/api/sessionContext";
import { DiagnosticView } from "../src/features/diagnostic/DiagnosticView";

vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children?: ReactNode }) => (
      <div style={{ width: 240, height: 208 }}>
        {isValidElement(children)
          ? cloneElement(children as ReactElement<{ width?: number; height?: number }>, {
              width: 240,
              height: 208,
            })
          : children}
      </div>
    ),
  };
});

function SwitchControls() {
  const { selectSession, mockMode, toggleMockMode } = useSession();
  return (
    <div>
      <button type="button" onClick={() => selectSession("learner-b")}>
        Switch to B
      </button>
      <button type="button" onClick={() => toggleMockMode(!mockMode)}>
        Toggle Mock
      </button>
    </div>
  );
}

describe("DiagnosticView", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setMockModeEnabled(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows empty state when no learner profile is active", async () => {
    const onGoOnboarding = vi.fn();
    render(
      <SessionProvider>
        <DiagnosticView
          onGoOnboarding={onGoOnboarding}
          onCompleteToDashboard={vi.fn()}
          onPracticeConcept={vi.fn()}
        />
      </SessionProvider>,
    );
    await act(async () => {});

    expect(screen.getByText("No active learner profile")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Create Learner Profile" }));
    expect(onGoOnboarding).toHaveBeenCalledTimes(1);
  });

  it("runs Quick 12-item diagnostic with trace_output, skip, and BKT results", async () => {
    window.localStorage.setItem(
      "adaptgraph.learner_sessions",
      JSON.stringify([
        {
          learner_id: "learner-mock-1",
          name: "Test Student",
          email: "student@example.edu",
          course_slug: "ds",
          target_date: null,
          session_token: "mock_tok_123",
          created_at: "2026-12-25T10:00:00Z",
          backend_mode: "mock",
        },
      ]),
    );
    window.localStorage.setItem("adaptgraph.active_learner_id.mock", "learner-mock-1");

    render(
      <SessionProvider>
        <DiagnosticView
          onGoOnboarding={vi.fn()}
          onCompleteToDashboard={vi.fn()}
          onPracticeConcept={vi.fn()}
        />
      </SessionProvider>,
    );
    await act(async () => {});

    fireEvent.click(screen.getByRole("button", { name: /Start Quick \(12-Item\) Diagnostic/i }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Question 1 of 12" })).toBeInTheDocument();
    });

    expect(screen.getByText("C/C++ Output Trace")).toBeInTheDocument();
    expect(screen.getByText("cpp17")).toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveTextContent("00:00");

    fireEvent.change(screen.getByLabelText(/Expected program output/i), {
      target: { value: "7" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Next Question" }));

    expect(screen.getByRole("heading", { name: "Question 2 of 12" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /I don't know \(Skip\)/i }));
    expect(screen.getByRole("heading", { name: "Question 3 of 12" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Go to question 12" }));
    fireEvent.click(screen.getByRole("button", { name: /Review & Submit/i }));

    expect(screen.getByRole("heading", { name: "Review Before Submitting" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Confirm & Submit Diagnostic/i }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Diagnostic Complete" })).toBeInTheDocument();
    });

    expect(screen.getByText("Local Mock Preview")).toBeInTheDocument();
    expect(screen.getByText("Diagnostic Score")).toBeInTheDocument();
    expect(screen.getAllByText("1/12").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Time taken:/i)).toBeInTheDocument();
    expect(screen.getByText(/1 of 12 correct/i)).toBeInTheDocument();
    expect(screen.getByText(/12 concepts Observed, 8 Inferred/i)).toBeInTheDocument();
    await waitFor(
      () => {
        expect(screen.getByText(/8% correct/i)).toBeInTheDocument();
      },
      { timeout: 5000 },
    );
  });

  it("renders EmptyState when backend returns zero diagnostic questions", async () => {
    setMockModeEnabled(false);
    window.localStorage.setItem(
      "adaptgraph.learner_sessions",
      JSON.stringify([
        {
          learner_id: "learner-live-1",
          name: "Live Student",
          email: "live@example.edu",
          course_slug: "ds",
          target_date: null,
          session_token: "live_tok",
          created_at: "2026-12-25T10:00:00Z",
          backend_mode: "live",
        },
      ]),
    );
    window.localStorage.setItem("adaptgraph.active_learner_id.live", "learner-live-1");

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
        return {
          ok: true,
          json: async () => ({ mode: "quick", questions: [] }),
        };
      }),
    );

    render(
      <SessionProvider>
        <DiagnosticView
          onGoOnboarding={vi.fn()}
          onCompleteToDashboard={vi.fn()}
          onPracticeConcept={vi.fn()}
        />
      </SessionProvider>,
    );
    await act(async () => {});

    fireEvent.click(screen.getByRole("button", { name: /Start Quick \(12-Item\) Diagnostic/i }));

    await waitFor(() => {
      expect(screen.getByText("No diagnostic questions returned")).toBeInTheDocument();
    });
  });

  it("discards stale in-flight question load when active learner or mock mode changes", async () => {
    setMockModeEnabled(false);
    window.localStorage.setItem(
      "adaptgraph.learner_sessions",
      JSON.stringify([
        {
          learner_id: "learner-a",
          name: "Learner A",
          email: "a@example.edu",
          course_slug: "ds",
          target_date: null,
          session_token: "tok-a",
          created_at: "2026-12-25T10:00:00Z",
          backend_mode: "live",
        },
        {
          learner_id: "learner-b",
          name: "Learner B",
          email: "b@example.edu",
          course_slug: "ds",
          target_date: null,
          session_token: "tok-b",
          created_at: "2026-12-25T10:01:00Z",
          backend_mode: "live",
        },
      ]),
    );
    window.localStorage.setItem("adaptgraph.active_learner_id.live", "learner-a");

    let resolveQuestions!: (val: unknown) => void;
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
        return new Promise((resolve) => {
          resolveQuestions = resolve;
        });
      }),
    );

    render(
      <SessionProvider>
        <SwitchControls />
        <DiagnosticView
          onGoOnboarding={vi.fn()}
          onCompleteToDashboard={vi.fn()}
          onPracticeConcept={vi.fn()}
        />
      </SessionProvider>,
    );
    await act(async () => {});

    fireEvent.click(screen.getByRole("button", { name: /Start Quick \(12-Item\) Diagnostic/i }));
    fireEvent.click(screen.getByRole("button", { name: "Switch to B" }));

    await act(async () => {
      resolveQuestions({
        ok: true,
        json: async () => ({
          mode: "quick",
          questions: [
            {
              id: "prog_basics_01",
              concept_id: "prog_basics",
              difficulty: "easy",
              format: "fill_blank",
              prompt: "Stale question for A",
              co_ids: ["CO1"],
            },
          ],
        }),
      });
    });

    expect(screen.queryByText("Stale question for A")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "DS Diagnostic Assessment" })).toBeInTheDocument();
  });
});
