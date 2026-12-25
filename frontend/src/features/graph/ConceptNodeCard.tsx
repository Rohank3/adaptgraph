import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { STATE_META, type ConceptFlowNode } from "./graphLayout";

export const ConceptNodeCard = memo(function ConceptNodeCard({
  data,
}: NodeProps<ConceptFlowNode>) {
  const meta = STATE_META[data.visualState];
  const scoreLabel =
    data.masteryScore !== null && data.status !== "unseen"
      ? `${Math.round(data.masteryScore * 100)}%`
      : "--";

  return (
    <div
      className={`w-48 rounded-lg border-2 px-3 py-2 text-left shadow-xs transition-shadow ${meta.cardClass} ${
        data.isSelected ? "ring-2 ring-slate-900 ring-offset-2" : "hover:shadow-md"
      }`}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!h-2 !w-2 !border-slate-500 !bg-slate-400"
      />

      <div className="flex items-center justify-between gap-1 text-[10px]">
        <span className={`rounded px-1.5 py-0.5 font-semibold ${meta.badgeClass}`}>
          {meta.label}
        </span>
        <span className="font-mono font-semibold text-slate-700">T{data.tier}</span>
      </div>

      <p title={data.title} className="mt-1.5 truncate text-xs font-semibold leading-snug">
        {data.title}
      </p>

      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
        <span className="font-mono font-semibold">{scoreLabel}</span>
        <span className="capitalize text-slate-700">
          {data.isPersistentGap ? "Persistent" : data.status}
        </span>
      </div>

      <Handle
        type="source"
        position={Position.Bottom}
        className="!h-2 !w-2 !border-slate-500 !bg-slate-400"
      />
    </div>
  );
});
