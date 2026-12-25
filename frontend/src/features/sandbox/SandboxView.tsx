import { useId, useRef, useState, type KeyboardEvent } from "react";
import { useSession } from "../../api/sessionContext";
import { ReplayTab } from "./ReplayTab";
import { ScenarioBuilderTab } from "./ScenarioBuilderTab";
import { SimulatorTab } from "./SimulatorTab";

type SandboxTabId = "replay" | "simulator" | "scenario";

interface TabDef {
  id: SandboxTabId;
  label: string;
}

const TABS: readonly TabDef[] = [
  { id: "replay", label: "Custom Attempt Log" },
  { id: "simulator", label: "Static Mastery Simulator" },
  { id: "scenario", label: "Live Scenario Builder" },
];

export function SandboxView() {
  const { mockMode } = useSession();
  const [activeTab, setActiveTab] = useState<SandboxTabId>("replay");
  const baseId = useId();
  const tabRefs = useRef<Partial<Record<SandboxTabId, HTMLButtonElement | null>>>({});

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % TABS.length;
    if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + TABS.length) % TABS.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = TABS[nextIndex];
    setActiveTab(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  };

  return (
    <section
      aria-labelledby={`${baseId}-heading`}
      className="space-y-5 rounded-lg border border-slate-200 bg-white p-4 shadow-xs sm:p-6"
    >
      <header className="space-y-1">
        <h2 id={`${baseId}-heading`} className="text-xl font-semibold text-slate-900">
          Judge Sandbox
        </h2>
        <p className="text-sm text-slate-600">
          Test BKT tracing, DAG root-gap detection, and stateless grading without mutating learner
          records.
        </p>
      </header>

      {mockMode ? (
        <div
          role="status"
          className="rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-900"
        >
          Mock API mode is enabled for core views. Sandbox requests always call{" "}
          <code className="font-mono">/api/v1/sandbox/*</code> directly so server errors and
          validation rules stay visible.
        </div>
      ) : null}

      <div
        role="tablist"
        aria-label="Sandbox modes"
        className="flex flex-wrap gap-1 border-b border-slate-200"
      >
        {TABS.map((tab, index) => {
          const isSelected = tab.id === activeTab;
          const tabId = `${baseId}-tab-${tab.id}`;
          const panelId = `${baseId}-panel-${tab.id}`;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[tab.id] = el;
              }}
              id={tabId}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={panelId}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(e) => handleKeyDown(e, index)}
              className={`min-h-10 border-b-2 px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                isSelected
                  ? "border-slate-900 text-slate-950"
                  : "border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {TABS.map((tab) => (
        <div
          key={tab.id}
          id={`${baseId}-panel-${tab.id}`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-${tab.id}`}
          hidden={activeTab !== tab.id}
        >
          {tab.id === "replay" ? <ReplayTab /> : null}
          {tab.id === "simulator" ? <SimulatorTab /> : null}
          {tab.id === "scenario" ? <ScenarioBuilderTab /> : null}
        </div>
      ))}
    </section>
  );
}
