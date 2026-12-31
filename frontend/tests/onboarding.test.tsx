import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setMockModeEnabled } from "../src/api/client";
import { SessionProvider } from "../src/api/session";
import { useSession } from "../src/api/sessionContext";
import { OnboardingPanel } from "../src/features/onboarding/OnboardingPanel";

function ActiveLearnerProbe() {
  const { activeSession, sessions, mockMode, toggleMockMode } = useSession();
  return (
    <div>
      <span data-testid="active-id">{activeSession?.learner_id ?? "none"}</span>
      <span data-testid="session-count">{sessions.length}</span>
      <button type="button" onClick={() => toggleMockMode(!mockMode)}>
        Toggle Mode
      </button>
    </div>
  );
}

describe("OnboardingPanel and SessionProvider", () => {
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

  it("mounts cleanly when browser storage throws SecurityError", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Denied", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Denied", "SecurityError");
    });

    render(
      <SessionProvider>
        <OnboardingPanel />
      </SessionProvider>,
    );
    await act(async () => {});

    expect(screen.getByRole("heading", { name: "Create Learner Profile" })).toBeInTheDocument();
  });

  it("saves profile without activating it if OnboardingPanel unmounts mid-request", async () => {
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
      ]),
    );
    window.localStorage.setItem("adaptgraph.active_learner_id.live", "learner-a");

    let resolveCreate!: (val: unknown) => void;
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
          resolveCreate = resolve;
        });
      }),
    );

    const view = render(
      <SessionProvider>
        <ActiveLearnerProbe />
        <OnboardingPanel />
      </SessionProvider>,
    );
    await act(async () => {});

    fireEvent.change(screen.getByLabelText(/Full name/i), { target: { value: "Learner B" } });
    fireEvent.change(screen.getByLabelText(/Email address/i), { target: { value: "b@example.edu" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Learner Profile" }));

    view.rerender(
      <SessionProvider>
        <ActiveLearnerProbe />
      </SessionProvider>,
    );

    await act(async () => {
      resolveCreate({
        ok: true,
        json: async () => ({
          learner_id: "learner-b",
          name: "Learner B",
          course_slug: "ds",
          target_date: null,
          session_token: "tok-b",
        }),
      });
    });

    expect(screen.getByTestId("active-id").textContent).toBe("learner-a");
    expect(screen.getByTestId("session-count").textContent).toBe("2");
  });

  it("scopes profiles by backend mode and preserves concurrent tab additions", async () => {
    window.localStorage.setItem(
      "adaptgraph.learner_sessions",
      JSON.stringify([
        {
          learner_id: "mock-1",
          name: "Mock User",
          email: "mock@example.edu",
          course_slug: "ds",
          target_date: null,
          session_token: "tok-mock",
          created_at: "2026-12-25T10:00:00Z",
          backend_mode: "mock",
        },
      ]),
    );

    render(
      <SessionProvider>
        <ActiveLearnerProbe />
        <OnboardingPanel />
      </SessionProvider>,
    );
    await act(async () => {});

    expect(screen.getByTestId("active-id").textContent).toBe("mock-1");

    const existing = JSON.parse(window.localStorage.getItem("adaptgraph.learner_sessions") ?? "[]");
    existing.push({
      learner_id: "other-tab-mock",
      name: "Other Tab",
      email: "tab@example.edu",
      course_slug: "ds",
      target_date: null,
      session_token: "tok-tab",
      created_at: "2026-12-25T10:05:00Z",
      backend_mode: "mock",
    });
    window.localStorage.setItem("adaptgraph.learner_sessions", JSON.stringify(existing));

    fireEvent.change(screen.getByLabelText(/Full name/i), { target: { value: "Third User" } });
    fireEvent.change(screen.getByLabelText(/Email address/i), { target: { value: "third@example.edu" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Learner Profile" }));

    await waitFor(() => {
      expect(screen.getByTestId("session-count").textContent).toBe("3");
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: "ok",
          version: "0.1.0",
          llm_provider: "none",
          database: "sqlite",
        }),
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Toggle Mode" }));
    await act(async () => {});
    expect(screen.getByTestId("active-id").textContent).toBe("none");
    expect(screen.getByTestId("session-count").textContent).toBe("0");
  });

  it("rejects a target date before today and accepts today", async () => {
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
      now.getDate(),
    ).padStart(2, "0")}`;
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const yesterdayIso = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(
      2,
      "0",
    )}-${String(yesterday.getDate()).padStart(2, "0")}`;

    render(
      <SessionProvider>
        <OnboardingPanel />
      </SessionProvider>,
    );
    await act(async () => {});

    const dateInput = screen.getByLabelText(/Target exam or completion date/i);
    expect(dateInput).toHaveAttribute("min", todayIso);

    fireEvent.change(screen.getByLabelText(/Full name/i), { target: { value: "Rohan" } });
    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: "rohan@example.edu" },
    });
    fireEvent.change(dateInput, { target: { value: yesterdayIso } });
    fireEvent.blur(dateInput);
    expect(screen.getByText("Choose today or a future date.")).toBeInTheDocument();
    expect(dateInput).toHaveAttribute("aria-invalid", "true");

    fireEvent.click(screen.getByRole("button", { name: "Create Learner Profile" }));
    expect(document.activeElement).toBe(dateInput);

    fireEvent.change(dateInput, { target: { value: todayIso } });
    expect(screen.queryByText("Choose today or a future date.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Create Learner Profile" }));

    await waitFor(() => {
      expect(screen.getByText("Rohan")).toBeInTheDocument();
    });
  });
});
