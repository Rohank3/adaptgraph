import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";

interface DiagnosticResultsChartProps {
  correct: number;
  incorrect: number;
  skipped: number;
}

interface SliceDatum {
  name: string;
  value: number;
  color: string;
}

export function DiagnosticResultsChart({
  correct,
  incorrect,
  skipped,
}: DiagnosticResultsChartProps) {
  const total = correct + incorrect + skipped;
  const pct = total > 0 ? Math.round((correct / total) * 100) : 0;

  const slices: SliceDatum[] = [
    { name: "Correct", value: correct, color: "#047857" },
    { name: "Incorrect", value: incorrect, color: "#b91c1c" },
    { name: "Skipped", value: skipped, color: "#d97706" },
  ].filter((entry) => entry.value > 0);

  return (
    <div className="relative h-52 w-full min-w-0 max-w-xs justify-self-center">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={slices}
            dataKey="value"
            nameKey="name"
            cx="50%"
            cy="50%"
            innerRadius={56}
            outerRadius={82}
            paddingAngle={slices.length > 1 ? 2 : 0}
            isAnimationActive={false}
          >
            {slices.map((slice) => (
              <Cell key={slice.name} fill={slice.color} />
            ))}
          </Pie>
          <Tooltip
            formatter={(value, name) => {
              const count = Number(value ?? 0);
              const share = total > 0 ? Math.round((count / total) * 100) : 0;
              return [`${count} (${share}%)`, String(name)];
            }}
          />
        </PieChart>
      </ResponsiveContainer>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"
      >
        <span className="font-mono text-2xl font-semibold text-slate-900">
          {correct}/{total}
        </span>
        <span className="text-xs font-medium text-slate-600">{pct}% correct</span>
      </div>
    </div>
  );
}
