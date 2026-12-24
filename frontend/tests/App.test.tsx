import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../src/App";

describe("App shell", () => {
  afterEach(() => {
    vi.restoreAllMocks();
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
});
