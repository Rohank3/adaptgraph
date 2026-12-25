import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  ApiError,
  fetchCourse,
  fetchCourseGraph,
  fetchLearnerProfile,
  fetchLearnPath,
  fetchProgress,
} from "../../api/client";
import { useSession } from "../../api/sessionContext";
import type {
  ConceptEdge,
  ConceptMastery,
  ConceptNode,
  CourseThresholds,
  LearnPathItem,
  ProgressSeriesPoint,
} from "../../api/types";
import { EmptyState, ErrorBanner, LoadingSkeleton } from "../../components/StatusStates";
import { ConceptDrawer } from "./ConceptDrawer";
import { ConceptNodeCard } from "./ConceptNodeCard";
import {
  buildAdjacencyMaps,
  buildTieredFlowElements,
  classifyNodeState,
  computeConceptAccuracy,
  isGraphAbortError,
  STATE_META,
  STATE_ORDER,
  type ConceptFlowNode,
} from "./graphLayout";

export interface ConceptMapViewProps {
  onPracticeConcept?: (slug: string) => void;
}

const NODE_TYPES: NodeTypes = {
  concept: ConceptNodeCard,
};

const DEFAULT_THRESHOLDS: CourseThresholds = {
  weak_below: 0.6,
  mastered_at: 0.8,
};

const FIT_VIEW_OPTIONS = { padding: 0.14 };

export function ConceptMapView({ onPracticeConcept }: ConceptMapViewProps) {
  const { activeSession, mockMode } = useSession();
  const headingId = useId();
  const selectId = useId();

  const abortRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);

  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [edges, setEdges] = useState<ConceptEdge[]>([]);
  const [thresholds, setThresholds] = useState<CourseThresholds>(DEFAULT_THRESHOLDS);
  const [masteryByConcept, setMasteryByConcept] = useState<Record<string, ConceptMastery>>({});
  const [rootGapIds, setRootGapIds] = useState<string[]>([]);
  const [learnPathByConcept, setLearnPathByConcept] = useState<Record<string, LearnPathItem>>({});
  const [series, setSeries] = useState<ProgressSeriesPoint[]>([]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);

  const loadData = useCallback(async () => {
    const runMockMode = mockMode;
    const courseSlug = activeSession?.course_slug ?? "ds";
    abortRef.current?.abort();
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    setSelectedId(null);
    setNodes([]);
    setEdges([]);
    setThresholds(DEFAULT_THRESHOLDS);
    setMasteryByConcept({});
    setRootGapIds([]);
    setLearnPathByConcept({});
    setSeries([]);

    try {
      const [course, graph] = await Promise.all([
        fetchCourse(courseSlug, controller.signal, { mockMode: runMockMode }),
        fetchCourseGraph(courseSlug, controller.signal, { mockMode: runMockMode }),
      ]);
      if (seqRef.current !== seq) return;

      setThresholds(course.thresholds);
      setNodes(graph.nodes);
      setEdges(graph.edges);

      if (activeSession) {
        const [profile, learnpath, progress] = await Promise.all([
          fetchLearnerProfile(
            activeSession.learner_id,
            activeSession.session_token,
            controller.signal,
            { mockMode: runMockMode },
          ),
          fetchLearnPath(
            activeSession.learner_id,
            activeSession.session_token,
            controller.signal,
            { mockMode: runMockMode },
          ),
          fetchProgress(
            activeSession.learner_id,
            activeSession.session_token,
            controller.signal,
            { mockMode: runMockMode },
          ),
        ]);
        if (seqRef.current !== seq) return;

        setMasteryByConcept(profile.concepts);
        setRootGapIds(learnpath.root_gaps);
        const bySlug: Record<string, LearnPathItem> = {};
        for (const item of learnpath.items) {
          bySlug[item.concept_id] = item;
        }
        setLearnPathByConcept(bySlug);
        setSeries(progress.series);
      }
    } catch (err) {
      if (isGraphAbortError(err) || seqRef.current !== seq) return;
      if (err instanceof ApiError) {
        setError({ message: err.detail, code: `HTTP ${err.status}` });
      } else {
        setError({
          message: err instanceof Error ? err.message : "Failed to load concept map.",
        });
      }
    } finally {
      if (seqRef.current === seq) {
        setLoading(false);
      }
    }
  }, [activeSession, mockMode]);

  useEffect(() => {
    void loadData();
    return () => {
      seqRef.current += 1;
      abortRef.current?.abort();
    };
  }, [loadData]);

  const rootGapSet = useMemo(() => new Set(rootGapIds), [rootGapIds]);

  const nodeById = useMemo(() => {
    const map = new Map<string, ConceptNode>();
    for (const node of nodes) {
      map.set(node.concept_id, node);
    }
    return map;
  }, [nodes]);

  const { prereqsByConcept, dependentsByConcept } = useMemo(
    () => buildAdjacencyMaps(edges),
    [edges],
  );

  const flowElements = useMemo(
    () =>
      buildTieredFlowElements(nodes, edges, {
        masteryByConcept,
        rootGapIds: rootGapSet,
        selectedId,
        weakBelow: thresholds.weak_below,
        masteredAt: thresholds.mastered_at,
      }),
    [nodes, edges, masteryByConcept, rootGapSet, selectedId, thresholds],
  );

  const stateCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const key of STATE_ORDER) counts[key] = 0;
    for (const node of flowElements.nodes) {
      counts[node.data.visualState] = (counts[node.data.visualState] ?? 0) + 1;
    }
    return counts;
  }, [flowElements.nodes]);

  const sortedNodes = useMemo(
    () =>
      [...nodes].sort(
        (a, b) => a.tier - b.tier || a.concept_id.localeCompare(b.concept_id),
      ),
    [nodes],
  );

  const selectedConcept = selectedId ? nodeById.get(selectedId) : undefined;
  const selectedMastery = selectedId ? masteryByConcept[selectedId] : undefined;
  const selectedVisualState = selectedId
    ? classifyNodeState(
        selectedId,
        selectedMastery,
        rootGapSet,
        thresholds.weak_below,
        thresholds.mastered_at,
      )
    : "unseen";

  const selectedPrereqs = selectedId
    ? (prereqsByConcept.get(selectedId) ?? [])
        .map((id) => nodeById.get(id))
        .filter((item): item is ConceptNode => item !== undefined)
    : [];

  const selectedDependents = selectedId
    ? (dependentsByConcept.get(selectedId) ?? [])
        .map((id) => nodeById.get(id))
        .filter((item): item is ConceptNode => item !== undefined)
    : [];

  const selectedAccuracy = selectedId
    ? computeConceptAccuracy(series, selectedId)
    : { correct: 0, total: 0, pct: null };

  const handleNodeClick = useCallback((_event: unknown, node: ConceptFlowNode) => {
    setSelectedId(node.id);
  }, []);

  if (loading) {
    return <LoadingSkeleton label="Loading 20-node DS concept map..." />;
  }

  if (error) {
    return (
      <ErrorBanner
        title="Unable to load concept map"
        message={error.message}
        code={error.code}
        onRetry={() => void loadData()}
      />
    );
  }

  if (nodes.length === 0) {
    return (
      <EmptyState
        title="No concepts available"
        description="The course graph returned zero concepts."
      />
    );
  }

  return (
    <section
      aria-labelledby={headingId}
      className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 shadow-xs sm:p-6"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={headingId} className="text-xl font-semibold text-slate-900">
            Concept Map
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            20 Data Structures concepts laid out by prerequisite tier (0 to 6). Select any node to
            inspect prerequisites, unlocked topics, and rationale.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor={selectId} className="text-xs font-medium text-slate-700">
            Jump to concept
          </label>
          <select
            id={selectId}
            value={selectedId ?? ""}
            onChange={(e) => setSelectedId(e.target.value || null)}
            className="min-h-9 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            <option value="">Select a concept...</option>
            {sortedNodes.map((node) => (
              <option key={node.concept_id} value={node.concept_id}>
                T{node.tier}: {node.title}
              </option>
            ))}
          </select>
        </div>
      </header>

      {!activeSession ? (
        <div
          role="status"
          className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700"
        >
          No active learner session. Showing the prerequisite DAG structure in Unseen state. Create
          a learner profile and complete a diagnostic to view Observed and Inferred mastery.
        </div>
      ) : null}

      <div
        aria-label="Mastery state legend"
        className="flex flex-wrap gap-2 text-xs"
      >
        {STATE_ORDER.map((stateKey) => {
          const meta = STATE_META[stateKey];
          return (
            <div
              key={stateKey}
              title={meta.description}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1"
            >
              <span className={`inline-block h-2.5 w-2.5 rounded-full ${meta.badgeClass}`} />
              <span className="font-medium text-slate-800">{meta.label}</span>
              <span className="font-mono text-slate-500">({stateCounts[stateKey] ?? 0})</span>
            </div>
          );
        })}
      </div>

      <div className={`grid grid-cols-1 gap-4 ${selectedConcept ? "lg:grid-cols-3" : ""}`}>
        <div
          className={`h-[480px] w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-50 sm:h-[560px] ${
            selectedConcept ? "lg:col-span-2" : ""
          }`}
        >
          <ReactFlow<ConceptFlowNode>
            nodes={flowElements.nodes}
            edges={flowElements.edges}
            nodeTypes={NODE_TYPES}
            onNodeClick={handleNodeClick}
            onPaneClick={() => setSelectedId(null)}
            fitView
            fitViewOptions={FIT_VIEW_OPTIONS}
            minZoom={0.2}
            maxZoom={1.6}
            nodesDraggable={false}
            nodesConnectable={false}
          >
            <Background gap={20} size={1} color="#cbd5e1" />
            <Controls showInteractive={false} />
            <MiniMap
              className="hidden sm:block"
              pannable
              zoomable
              nodeColor={(node) => {
                const rawState = node.data?.visualState;
                if (typeof rawState === "string" && rawState in STATE_META) {
                  return STATE_META[rawState as keyof typeof STATE_META].minimapColor;
                }
                return "#64748b";
              }}
            />
          </ReactFlow>
        </div>

        {selectedConcept ? (
          <ConceptDrawer
            concept={selectedConcept}
            visualState={selectedVisualState}
            mastery={selectedMastery}
            accuracy={selectedAccuracy}
            learnPathItem={selectedId ? learnPathByConcept[selectedId] : undefined}
            prereqNodes={selectedPrereqs}
            dependentNodes={selectedDependents}
            onSelectConcept={setSelectedId}
            onClose={() => setSelectedId(null)}
            onPracticeConcept={onPracticeConcept}
          />
        ) : null}
      </div>
    </section>
  );
}
