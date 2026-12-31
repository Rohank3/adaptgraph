import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../src/App";

describe("App shell", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState({}, "", "/");
  });

  it("renders navigation and displays online API health", async () => {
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

    render(<App />);
    expect(screen.getByRole("heading", { name: "AdaptGraph" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sandbox" })).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText(/Online \(v0\.1\.0\)/i)).toBeInTheDocument();
    });
  });

  it("shows offline notice when backend health check fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Connection refused")));

    render(<App />);
    await waitFor(() => {
      expect(screen.getByText(/Offline: Connection refused/i)).toBeInTheDocument();
    });
  });

  it("mounts lazy M5 SandboxView when Sandbox nav button is clicked", async () => {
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
          json: async () => ({
            course_slug: "ds",
            nodes: [],
            edges: [],
            presets: [],
          }),
        };
      }),
    );

    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Sandbox" }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Judge Sandbox" })).toBeInTheDocument();
    });
  });

  it("renders branded-select styling hook on the learner switcher", async () => {
    window.localStorage.setItem(
      "adaptgraph.learner_sessions",
      JSON.stringify([
        {
          learner_id: "learner-1",
          name: "Anuj Parwal",
          email: "anuj@example.edu",
          course_slug: "ds",
          target_date: null,
          session_token: "tok-1",
          created_at: "2026-12-25T10:00:00Z",
          backend_mode: "live",
        },
      ]),
    );
    window.localStorage.setItem("adaptgraph.active_learner_id.live", "learner-1");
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
        if (url.endsWith("/profile")) {
          return {
            ok: true,
            json: async () => ({
              learner_id: "learner-1",
              name: "Anuj Parwal",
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
          };
        }
        if (url.endsWith("/learnpath")) {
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
        return {
          ok: true,
          json: async () => ({ course_slug: "ds", nodes: [], edges: [] }),
        };
      }),
    );

    render(<App />);
    const switcher = await screen.findByLabelText("Learner");
    expect(switcher).toHaveClass("branded-select");
    expect(switcher).toHaveAttribute("name", "learner_id");
    await waitFor(() => {
      expect(screen.getByText(/Anuj Parwal's DS Mastery Dashboard/i)).toBeInTheDocument();
    });
    window.localStorage.clear();
  });
});
