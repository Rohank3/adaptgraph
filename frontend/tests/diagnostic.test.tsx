import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setMockModeEnabled } from "../src/api/client";
import { SessionProvider } from "../src/api/session";
import { DiagnosticView } from "../src/features/diagnostic/DiagnosticView";

describe("DiagnosticView", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setMockModeEnabled(true);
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
        },
      ]),
    );
    window.localStorage.setItem("adaptgraph.active_learner_id", "learner-mock-1");

    render(
      <SessionProvider>
        <DiagnosticView
          onGoOnboarding={vi.fn()}
          onCompleteToDashboard={vi.fn()}
          onPracticeConcept={vi.fn()}
        />
      </SessionProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Start Quick \(12-Item\) Diagnostic/i }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Question 1 of 12" })).toBeInTheDocument();
    });

    expect(screen.getByText("C/C++ Output Trace")).toBeInTheDocument();
    expect(screen.getByText("cpp17")).toBeInTheDocument();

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

    expect(screen.getByText(/1 of 12 correct/i)).toBeInTheDocument();
    expect(screen.getByText(/12 concepts Observed, 8 Inferred/i)).toBeInTheDocument();
  });
});
