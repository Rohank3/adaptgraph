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
});
