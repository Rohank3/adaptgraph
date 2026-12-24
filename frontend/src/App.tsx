import { useEffect, useState } from "react";
import { fetchHealth, type HealthResponse } from "./api/client";

const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", lane: "M4" },
  { id: "diagnostic", label: "Diagnostic", lane: "M4" },
  { id: "practice", label: "Practice", lane: "M4" },
  { id: "map", label: "Concept Map", lane: "M5" },
  { id: "progress", label: "Progress", lane: "M5" },
  { id: "sandbox", label: "Sandbox", lane: "M5" },
] as const;

type NavId = (typeof NAV_ITEMS)[number]["id"];

export default function App() {
  const [active, setActive] = useState<NavId>("dashboard");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchHealth(controller.signal)
      .then((data) => {
        setHealth(data);
        setError(null);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setError(err instanceof Error ? err.message : "Backend API unreachable");
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, []);

  const currentItem = NAV_ITEMS.find((item) => item.id === active) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded bg-slate-900 text-sm font-semibold text-white">
              AG
            </span>
            <div>
              <h1 className="text-base font-semibold leading-tight text-slate-900">AdaptGraph</h1>
              <p className="text-xs text-slate-600">Data Structures · EE-01</p>
            </div>
          </div>

          <nav aria-label="Primary" className="flex flex-wrap gap-1">
            {NAV_ITEMS.map((item) => {
              const isSelected = item.id === active;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActive(item.id)}
                  aria-current={isSelected ? "page" : undefined}
                  className={`rounded px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                    isSelected
                      ? "bg-slate-900 text-white"
                      : "text-slate-700 hover:bg-slate-100 active:bg-slate-200"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8">
        <section
          aria-labelledby="view-heading"
          className="rounded-lg border border-slate-200 bg-white p-6 shadow-xs"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 id="view-heading" className="text-xl font-semibold text-slate-900">
                {currentItem.label}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Day-0 shell ready for lane <span className="font-mono font-medium">{currentItem.lane}</span>.
                See <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">docs/TEAM.md</code> and{" "}
                <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">contracts/api-contract.md</code>{" "}
                for feature ownership and endpoint payloads.
              </p>
            </div>

            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
              <div className="font-semibold text-slate-700">API Status</div>
              {loading && <p className="mt-0.5 text-slate-500">Checking /api/v1/health...</p>}
              {!loading && error && (
                <p className="mt-0.5 text-amber-800" role="status">
                  Offline: {error}
                </p>
              )}
              {!loading && health && (
                <p className="mt-0.5 text-emerald-800" role="status">
                  Online (v{health.version}) · DB: {health.database} · LLM: {health.llm_provider}
                </p>
              )}
            </div>
          </div>

          <dl className="mt-6 grid grid-cols-1 gap-4 border-t border-slate-100 pt-6 sm:grid-cols-3">
            <div className="rounded-md bg-slate-50 p-4">
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Course Pack
              </dt>
              <dd className="mt-1 text-lg font-semibold text-slate-900">20 DS Concepts</dd>
              <dd className="text-xs text-slate-600">Tiers 0 to 6 · CO1 to CO6</dd>
            </div>
            <div className="rounded-md bg-slate-50 p-4">
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Scoring Engine
              </dt>
              <dd className="mt-1 text-lg font-semibold text-slate-900">Deterministic BKT</dd>
              <dd className="text-xs text-slate-600">Pure Python stdlib in backend/app/engine</dd>
            </div>
            <div className="rounded-md bg-slate-50 p-4">
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                LLM Mode Default
              </dt>
              <dd className="mt-1 text-lg font-semibold text-slate-900">none (Templates)</dd>
              <dd className="text-xs text-slate-600">Optional Gemini or OpenAI phrasing</dd>
            </div>
          </dl>
        </section>
      </main>
    </div>
  );
}
