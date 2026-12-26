import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { MasteryStatus } from "../../api/types";

export interface MasteryChartDatum {
  conceptId: string;
  title: string;
  shortLabel: string;
  masteryPct: number;
  status: MasteryStatus;
  score: number;
}

function masteryBarColor(score: number, status: MasteryStatus): string {
  if (status === "inferred") return "#6366f1";
  if (score >= 0.8) return "#047857";
  if (score >= 0.6) return "#0284c7";
  return "#b91c1c";
}

export function MasteryBarChart({ data }: { data: MasteryChartDatum[] }) {
  return (
    <div className="mt-4 h-64 w-full min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 12, left: -12, bottom: 28 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis
            dataKey="shortLabel"
            interval={0}
            angle={-28}
            textAnchor="end"
            height={56}
            tick={{ fontSize: 11, fill: "#334155" }}
          />
          <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11, fill: "#334155" }} />
          <Tooltip
            formatter={(value) => [`${String(value ?? 0)}%`, "Mastery"]}
            labelFormatter={(_, payload) => {
              const row = payload?.[0]?.payload as
                | { title?: string; status?: MasteryStatus }
                | undefined;
              if (!row?.title) return "";
              return `${row.title} (${row.status ?? "observed"})`;
            }}
          />
          <ReferenceLine y={60} stroke="#b91c1c" strokeDasharray="4 4" />
          <ReferenceLine y={80} stroke="#047857" strokeDasharray="4 4" />
          <Bar dataKey="masteryPct" radius={[4, 4, 0, 0]}>
            {data.map((entry) => (
              <Cell key={entry.conceptId} fill={masteryBarColor(entry.score, entry.status)} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

