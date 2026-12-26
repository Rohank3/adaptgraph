import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { SessionProvider } from "./api/session";
import { useSession } from "./api/sessionContext";
import { Layout, NAV_ITEMS, type NavId } from "./components/Layout";
import { LoadingSkeleton } from "./components/StatusStates";
import { DiagnosticView } from "./features/diagnostic/DiagnosticView";
import { PracticeView } from "./features/practice/PracticeView";
import { DashboardView } from "./features/profile/DashboardView";

const ConceptMapView = lazy(() =>
  import("./features/graph/ConceptMapView").then((m) => ({ default: m.ConceptMapView })),
);
const ProgressView = lazy(() =>
  import("./features/analytics/ProgressView").then((m) => ({ default: m.ProgressView })),
);
const SandboxView = lazy(() =>
  import("./features/sandbox/SandboxView").then((m) => ({ default: m.SandboxView })),
);

function navFromPathname(pathname: string): { nav: NavId; practiceSlug?: string } {
  const clean = pathname.replace(/\/+$/, "") || "/";
  if (clean === "/diagnostic" || clean.startsWith("/diagnostic/")) return { nav: "diagnostic" };
  if (clean === "/practice" || clean.startsWith("/practice/")) {
    const rawSlug = clean.slice("/practice".length).replace(/^\/+/, "");
    if (!rawSlug) return { nav: "practice" };
    try {
      return { nav: "practice", practiceSlug: decodeURIComponent(rawSlug) };
    } catch {
      return { nav: "practice", practiceSlug: rawSlug };
    }
  }
  if (clean === "/map" || clean.startsWith("/map/")) return { nav: "map" };
  if (clean === "/progress" || clean.startsWith("/progress/")) return { nav: "progress" };
  if (clean === "/sandbox" || clean.startsWith("/sandbox/")) return { nav: "sandbox" };
  return { nav: "dashboard" };
}

function AppContent() {
  const { activeSession, mockMode } = useSession();
  const [route, setRoute] = useState<{ nav: NavId; practiceSlug?: string }>(() =>
    navFromPathname(typeof window !== "undefined" ? window.location.pathname : "/"),
  );
  const viewKey = `${mockMode ? "mock" : "live"}:${activeSession?.learner_id ?? "anonymous"}`;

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

  return (
    <Layout activeNav={route.nav} onNavigate={(id) => navigate(id)}>
      {route.nav === "dashboard" ? (
        <DashboardView
          key={viewKey}
          onStartDiagnostic={() => navigate("diagnostic")}
          onPracticeConcept={(slug) => navigate("practice", slug)}
        />
      ) : null}

      {route.nav === "diagnostic" ? (
        <DiagnosticView
          onGoOnboarding={() => navigate("dashboard")}
          onCompleteToDashboard={() => navigate("dashboard")}
          onPracticeConcept={(slug) => navigate("practice", slug)}
        />
      ) : null}

      {route.nav === "practice" ? (
        <PracticeView
          key={viewKey}
          conceptSlug={route.practiceSlug}
          onSelectConcept={(slug) => navigate("practice", slug)}
          onGoOnboarding={() => navigate("dashboard")}
          onGoDashboard={() => navigate("dashboard")}
        />
      ) : null}

      {route.nav === "map" ? (
        <Suspense fallback={<LoadingSkeleton label="Loading DS Concept Map..." />}>
          <ConceptMapView
            key={viewKey}
            onPracticeConcept={(slug) => navigate("practice", slug)}
          />
        </Suspense>
      ) : null}

      {route.nav === "progress" ? (
        <Suspense fallback={<LoadingSkeleton label="Loading Progress Analytics..." />}>
          <ProgressView
            key={viewKey}
            onStartDiagnostic={() => navigate("diagnostic")}
          />
        </Suspense>
      ) : null}

      {route.nav === "sandbox" ? (
        <Suspense fallback={<LoadingSkeleton label="Loading Judge Sandbox..." />}>
          <SandboxView key={viewKey} />
        </Suspense>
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
