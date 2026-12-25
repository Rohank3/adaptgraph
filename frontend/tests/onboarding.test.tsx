import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setMockModeEnabled } from "../src/api/client";
import { SessionProvider } from "../src/api/session";
import { OnboardingPanel } from "../src/features/onboarding/OnboardingPanel";

describe("OnboardingPanel", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setMockModeEnabled(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("defers validation errors until submit or blur and creates a saved session", async () => {
    render(
      <SessionProvider>
        <OnboardingPanel />
      </SessionProvider>,
    );
    await act(async () => {});

    expect(screen.queryByText(/Enter your name/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Enter an email address/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Create Learner Profile" }));
    expect(screen.getByText(/Enter your name/i)).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByLabelText(/Full name/i));

    fireEvent.change(screen.getByLabelText(/Full name/i), { target: { value: "Nilanjan Chavan" } });
    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: "nilanjan@example.edu" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Learner Profile" }));

    await waitFor(() => {
      expect(screen.getByText("Nilanjan Chavan")).toBeInTheDocument();
    });
    expect(screen.getByText("Active")).toBeInTheDocument();

    const stored = window.localStorage.getItem("adaptgraph.learner_sessions");
    expect(stored).toContain("Nilanjan Chavan");
    expect(stored).toContain("session_token");
  });
});
