import { useCallback, useEffect, useState } from "react";
import { SessionProvider } from "./api/session";
import { useSession } from "./api/sessionContext";
import type { DiagnosticSubmitResponse } from "./api/types";
import { Layout, NAV_ITEMS, type NavId } from "./components/Layout";
import { DiagnosticView } from "./features/diagnostic/DiagnosticView";
import { OnboardingPanel } from "./features/onboarding/OnboardingPanel";

function navFromPathname(pathname: string): { nav: NavId; practiceSlug?: string } {
  if (pathname.startsWith("/diagnostic")) return { nav: "diagnostic" };
  if (pathname.startsWith("/practice")) {
    const slug = pathname.slice("/practice".length).replace(/^\/+/, "");
    return { nav: "practice", practiceSlug: slug || undefined };
  }
  if (pathname.startsWith("/map")) return { nav: "map" };
  if (pathname.startsWith("/progress")) return { nav: "progress" };
  if (pathname.startsWith("/sandbox")) return { nav: "sandbox" };
  return { nav: "dashboard" };
}

interface ScopedDiagnosticSummary {
  learnerId: string;
  backendMode: "live" | "mock";
  result: DiagnosticSubmitResponse;
}

function AppContent() {
  const { activeSession, mockMode } = useSession();
  const [route, setRoute] = useState<{ nav: NavId; practiceSlug?: string }>(() =>
    navFromPathname(typeof window !== "undefined" ? window.location.pathname : "/"),
  );
  const [lastDiagnostic, setLastDiagnostic] = useState<ScopedDiagnosticSummary | null>(null);

  const currentBackendMode: "live" | "mock" = mockMode ? "mock" : "live";

  const scopedDiagnostic =
    activeSession &&
    lastDiagnostic &&
    lastDiagnostic.learnerId === activeSession.learner_id &&
    lastDiagnostic.backendMode === currentBackendMode
      ? lastDiagnostic.result
      : null;

  useEffect(() => {
    if (!activeSession) {
      setLastDiagnostic(null);
    }
  }, [activeSession]);

  const navigate = useCallback((nav: NavId, practiceSlug?: string) => {
    const item = NAV_ITEMS.find((entry) => entry.id === nav) ?? NAV_ITEMS[0];
    const targetPath =
      nav === "practice" && practiceSlug
        ? `/practice/${encodeURIComponent(practiceSlug)}`
        : item.path;
    if (typeof window !== "undefined" && window.location.pathname !== targetPath) {
      window.history.pushState({}, "", targetPath);
    }
    setRoute({ nav, practiceSlug });
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setRoute(navFromPathname(window.location.pathname));
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    const current = NAV_ITEMS.find((entry) => entry.id === route.nav) ?? NAV_ITEMS[0];
    document.title = `${current.label} | AdaptGraph`;
  }, [route.nav]);

  const currentItem = NAV_ITEMS.find((item) => item.id === route.nav) ?? NAV_ITEMS[0];

  return (
    <Layout activeNav={route.nav} onNavigate={(id) => navigate(id)}>
      {route.nav === "dashboard" ? (
        <div className="space-y-6">
          {activeSession ? (
            <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-semibold text-slate-900">
                    Welcome, {activeSession.name}
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Course: <span className="font-mono font-medium">{activeSession.course_slug}</span>
                    {scopedDiagnostic
                      ? ` · Observed: ${scopedDiagnostic.profile.summary.observed_count}, Inferred: ${scopedDiagnostic.profile.summary.inferred_count}`
                      : " · Ready for Quick or Full Diagnostic."}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => navigate("diagnostic")}
                    className="min-h-10 rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                  >
                    {scopedDiagnostic ? "Retake Diagnostic" : "Start Diagnostic"}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      navigate("practice", scopedDiagnostic?.learnpath.items[0]?.concept_id)
                    }
                    className="min-h-10 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                  >
                    Go to Practice
                  </button>
                </div>
              </div>
            </section>
          ) : null}

          <OnboardingPanel onStartDiagnostic={() => navigate("diagnostic")} />
        </div>
      ) : null}

      {route.nav === "diagnostic" ? (
        <DiagnosticView
          onGoOnboarding={() => navigate("dashboard")}
          onCompleteToDashboard={(result) => {
            if (activeSession) {
              setLastDiagnostic({
                learnerId: activeSession.learner_id,
                backendMode: currentBackendMode,
                result,
              });
            }
            navigate("dashboard");
          }}
          onPracticeConcept={(slug) => navigate("practice", slug)}
        />
      ) : null}

      {route.nav === "practice" ? (
        <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="text-xl font-semibold text-slate-900">
            Practice Workspace{route.practiceSlug ? `: ${route.practiceSlug}` : ""}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Adaptive practice workspace (Issue #7, lane M4) will connect to{" "}
            <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">
              GET /learners/&#123;id&#125;/practice/next
            </code>{" "}
            and{" "}
            <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">
              POST /learners/&#123;id&#125;/assess/answer
            </code>
            .
          </p>
        </section>
      ) : null}

      {route.nav === "map" || route.nav === "progress" || route.nav === "sandbox" ? (
        <section
          aria-labelledby="view-heading"
          className="rounded-lg border border-slate-200 bg-white p-6 shadow-xs"
        >
          <h2 id="view-heading" className="text-xl font-semibold text-slate-900">
            {currentItem.label}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            View slot ready for lane <span className="font-mono font-medium">{currentItem.lane}</span>.
          </p>
        </section>
      ) : null}
    </Layout>
  );
}

export default function App() {
  return (
    <SessionProvider>
      <AppContent />
    </SessionProvider>
  );
}
