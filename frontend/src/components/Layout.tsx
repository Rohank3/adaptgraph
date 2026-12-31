import type { ReactNode } from "react";
import { useSession } from "../api/sessionContext";

export interface NavItem {
  id: "dashboard" | "diagnostic" | "practice" | "map" | "progress" | "sandbox";
  label: string;
  path: string;
  lane: "M4" | "M5";
}

export const NAV_ITEMS: readonly NavItem[] = [
  { id: "dashboard", label: "Dashboard", path: "/", lane: "M4" },
  { id: "diagnostic", label: "Diagnostic", path: "/diagnostic", lane: "M4" },
  { id: "practice", label: "Practice", path: "/practice", lane: "M4" },
  { id: "map", label: "Concept Map", path: "/map", lane: "M5" },
  { id: "progress", label: "Progress", path: "/progress", lane: "M5" },
  { id: "sandbox", label: "Sandbox", path: "/sandbox", lane: "M5" },
] as const;

export type NavId = NavItem["id"];

interface LayoutProps {
  activeNav: NavId;
  onNavigate: (id: NavId) => void;
  children: ReactNode;
}

export function Layout({ activeNav, onNavigate, children }: LayoutProps) {
  const {
    sessions,
    activeSession,
    selectSession,
    mockMode,
    toggleMockMode,
    health,
    healthLoading,
    healthError,
    refreshHealth,
  } = useSession();

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-slate-900 focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>

      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded bg-slate-900 text-sm font-semibold text-white">
                AG
              </span>
              <div>
                <h1 className="text-base font-semibold leading-tight text-slate-900">AdaptGraph</h1>
                <p className="text-xs text-slate-600">Data Structures · EE-01</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 lg:hidden">
              <button
                type="button"
                aria-pressed={mockMode}
                onClick={() => toggleMockMode(!mockMode)}
                className={`min-h-9 rounded-md border px-2.5 py-1 text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                  mockMode
                    ? "border-indigo-700 bg-indigo-50 text-indigo-900"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                }`}
              >
                Mock API: {mockMode ? "On" : "Off"}
              </button>
            </div>
          </div>

          <nav aria-label="Primary" className="flex flex-wrap items-center gap-1">
            {NAV_ITEMS.map((item) => {
              const isSelected = item.id === activeNav;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  aria-current={isSelected ? "page" : undefined}
                  className={`min-h-10 rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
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

          <div className="flex flex-wrap items-center gap-2">
            {sessions.length > 0 ? (
              <div className="flex items-center gap-1.5">
                <label htmlFor="learner-switcher" className="text-xs font-medium text-slate-600">
                  Learner
                </label>
                <select
                  id="learner-switcher"
                  name="learner_id"
                  value={activeSession?.learner_id ?? ""}
                  onChange={(e) => selectSession(e.target.value)}
                  className="branded-select min-h-9 max-w-44 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 hover:border-slate-400 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                >
                  {sessions.map((s) => (
                    <option key={s.learner_id} value={s.learner_id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <button
              type="button"
              aria-pressed={mockMode}
              onClick={() => toggleMockMode(!mockMode)}
              className={`hidden min-h-9 rounded-md border px-2.5 py-1 text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 lg:inline-flex lg:items-center ${
                mockMode
                  ? "border-indigo-700 bg-indigo-50 text-indigo-900"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
              }`}
            >
              Mock API: {mockMode ? "On" : "Off"}
            </button>

            <div className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs">
              {healthLoading ? (
                <span className="text-slate-600">Checking /api/v1/health...</span>
              ) : healthError ? (
                <span className="text-amber-800" role="status">
                  Offline: {healthError}
                </span>
              ) : health ? (
                <span className="text-emerald-800" role="status">
                  Online (v{health.version}) · DB: {health.database} · LLM: {health.llm_provider}
                </span>
              ) : null}
            </div>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:py-8">
        {!mockMode && !healthLoading && healthError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
          >
            <p>
              <span className="font-semibold">Backend API unreachable:</span> {healthError}. Start
              FastAPI on port 8000 or enable <span className="font-semibold">Mock API</span> for
              contract-backed local preview.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={refreshHealth}
                className="min-h-9 rounded-md border border-amber-400 bg-white px-3 py-1 text-xs font-semibold text-amber-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-900"
              >
                Retry API
              </button>
              <button
                type="button"
                onClick={() => toggleMockMode(true)}
                className="min-h-9 rounded-md bg-amber-900 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-950"
              >
                Enable Mock API
              </button>
            </div>
          </div>
        ) : null}

        {children}
      </main>
    </div>
  );
}
