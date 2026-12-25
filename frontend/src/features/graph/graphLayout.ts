import { MarkerType, type Edge, type Node } from "@xyflow/react";
import type {
  ConceptEdge,
  ConceptMastery,
  ConceptNode,
  ProgressSeriesPoint,
} from "../../api/types";

export type NodeVisualState =
  | "root_gap"
  | "weak"
  | "developing"
  | "mastered"
  | "inferred"
  | "unseen";

export interface StateMeta {
  label: string;
  description: string;
  cardClass: string;
  badgeClass: string;
  minimapColor: string;
}

export const STATE_ORDER: readonly NodeVisualState[] = [
  "root_gap",
  "weak",
  "developing",
  "mastered",
  "inferred",
  "unseen",
];

export const STATE_META: Record<NodeVisualState, StateMeta> = {
  root_gap: {
    label: "Root Gap",
    description: "Observed weak concept with no weak direct prerequisites",
    cardClass: "border-red-600 bg-red-50 text-red-950",
    badgeClass: "bg-red-700 text-white",
    minimapColor: "#b91c1c",
  },
  weak: {
    label: "Weak",
    description: "Observed below weak threshold with weak upstream prerequisites",
    cardClass: "border-orange-500 bg-orange-50 text-orange-950",
    badgeClass: "bg-orange-600 text-white",
    minimapColor: "#ea580c",
  },
  developing: {
    label: "Developing",
    description: "Observed between weak and mastered thresholds",
    cardClass: "border-amber-500 bg-amber-50 text-amber-950",
    badgeClass: "bg-amber-600 text-white",
    minimapColor: "#d97706",
  },
  mastered: {
    label: "Mastered",
    description: "Observed at or above mastered threshold",
    cardClass: "border-emerald-600 bg-emerald-50 text-emerald-950",
    badgeClass: "bg-emerald-700 text-white",
    minimapColor: "#047857",
  },
  inferred: {
    label: "Inferred",
    description: "Unassessed concept estimated from prerequisite scores",
    cardClass: "border-indigo-400 border-dashed bg-indigo-50 text-indigo-950",
    badgeClass: "bg-indigo-700 text-white",
    minimapColor: "#4f46e5",
  },
  unseen: {
    label: "Unseen",
    description: "No mastery signal recorded yet",
    cardClass: "border-slate-300 bg-white text-slate-900",
    badgeClass: "bg-slate-600 text-white",
    minimapColor: "#64748b",
  },
};

export interface ConceptFlowNodeData extends Record<string, unknown> {
  conceptId: string;
  title: string;
  tier: number;
  coIds: string[];
  visualState: NodeVisualState;
  masteryScore: number | null;
  status: ConceptMastery["status"];
  isPersistentGap: boolean;
  isSelected: boolean;
}

export type ConceptFlowNode = Node<ConceptFlowNodeData, "concept">;

const NODE_WIDTH = 192;
const COL_GAP = 216;
const ROW_GAP = 148;

export function classifyNodeState(
  conceptId: string,
  mastery: ConceptMastery | undefined,
  rootGapSet: ReadonlySet<string>,
  weakBelow = 0.6,
  masteredAt = 0.8,
): NodeVisualState {
  if (!mastery || mastery.status === "unseen") {
    return "unseen";
  }
  if (mastery.status === "inferred") {
    return "inferred";
  }
  if (mastery.mastery_score >= masteredAt) {
    return "mastered";
  }
  if (mastery.mastery_score >= weakBelow) {
    return "developing";
  }
  if (rootGapSet.has(conceptId)) {
    return "root_gap";
  }
  return "weak";
}

export function buildAdjacencyMaps(edges: readonly ConceptEdge[]): {
  prereqsByConcept: Map<string, string[]>;
  dependentsByConcept: Map<string, string[]>;
} {
  const prereqsByConcept = new Map<string, string[]>();
  const dependentsByConcept = new Map<string, string[]>();

  for (const edge of edges) {
    const prereqs = prereqsByConcept.get(edge.concept_id) ?? [];
    prereqs.push(edge.prereq_id);
    prereqsByConcept.set(edge.concept_id, prereqs);

    const deps = dependentsByConcept.get(edge.prereq_id) ?? [];
    deps.push(edge.concept_id);
    dependentsByConcept.set(edge.prereq_id, deps);
  }

  for (const list of prereqsByConcept.values()) list.sort();
  for (const list of dependentsByConcept.values()) list.sort();

  return { prereqsByConcept, dependentsByConcept };
}

export function computeConceptAccuracy(
  series: readonly ProgressSeriesPoint[],
  conceptId: string,
): { correct: number; total: number; pct: number | null } {
  let correct = 0;
  let total = 0;
  for (const point of series) {
    if (point.concept_id !== conceptId) continue;
    total += 1;
    if (point.is_correct) correct += 1;
  }
  return {
    correct,
    total,
    pct: total > 0 ? Math.round((correct / total) * 100) : null,
  };
}

export function buildTieredFlowElements(
  concepts: readonly ConceptNode[],
  edges: readonly ConceptEdge[],
  options: {
    masteryByConcept: Readonly<Record<string, ConceptMastery>>;
    rootGapIds: ReadonlySet<string>;
    selectedId: string | null;
    weakBelow?: number;
    masteredAt?: number;
  },
): { nodes: ConceptFlowNode[]; edges: Edge[] } {
  const tiers = new Map<number, ConceptNode[]>();
  for (const concept of concepts) {
    const bucket = tiers.get(concept.tier) ?? [];
    bucket.push(concept);
    tiers.set(concept.tier, bucket);
  }

  const sortedTiers = [...tiers.keys()].sort((a, b) => a - b);
  let maxTierCount = 1;
  for (const list of tiers.values()) {
    list.sort((a, b) => a.concept_id.localeCompare(b.concept_id));
    if (list.length > maxTierCount) maxTierCount = list.length;
  }

  const canvasWidth = maxTierCount * COL_GAP;
  const flowNodes: ConceptFlowNode[] = [];

  for (const tier of sortedTiers) {
    const list = tiers.get(tier) ?? [];
    const rowWidth = (list.length - 1) * COL_GAP + NODE_WIDTH;
    const offsetX = Math.max(0, (canvasWidth - rowWidth) / 2);
    const y = tier * ROW_GAP;

    list.forEach((concept, idx) => {
      const mastery = options.masteryByConcept[concept.concept_id];
      const visualState = classifyNodeState(
        concept.concept_id,
        mastery,
        options.rootGapIds,
        options.weakBelow,
        options.masteredAt,
      );

      flowNodes.push({
        id: concept.concept_id,
        type: "concept",
        position: { x: Math.round(offsetX + idx * COL_GAP), y },
        draggable: false,
        selectable: true,
        data: {
          conceptId: concept.concept_id,
          title: concept.title,
          tier: concept.tier,
          coIds: concept.co_ids,
          visualState,
          masteryScore: mastery ? mastery.mastery_score : null,
          status: mastery ? mastery.status : "unseen",
          isPersistentGap: mastery ? mastery.is_persistent_gap : false,
          isSelected: options.selectedId === concept.concept_id,
        },
      });
    });
  }

  const flowEdges: Edge[] = edges.map((edge) => {
    const isConnected =
      options.selectedId !== null &&
      (edge.prereq_id === options.selectedId || edge.concept_id === options.selectedId);
    const stroke = isConnected ? "#0f172a" : "#94a3b8";

    return {
      id: `${edge.prereq_id}->${edge.concept_id}`,
      source: edge.prereq_id,
      target: edge.concept_id,
      type: "smoothstep",
      animated: isConnected,
      markerEnd: {
        type: MarkerType.ArrowClosed,
        width: 14,
        height: 14,
        color: stroke,
      },
      style: {
        stroke,
        strokeWidth: isConnected ? 2.2 : 1.3,
      },
    };
  });

  return { nodes: flowNodes, edges: flowEdges };
}

export function isGraphAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === "AbortError") ||
    (err instanceof Error && err.name === "AbortError")
  );
}
