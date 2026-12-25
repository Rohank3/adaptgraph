import { useId } from "react";
import { DEFAULT_BKT_OVERRIDES } from "./sandboxApi";
import type { BKTOverrides } from "./types";

interface SliderSpec {
  key: keyof BKTOverrides;
  label: string;
  min: number;
  max: number;
  step: number;
}

const SLIDERS: readonly SliderSpec[] = [
  { key: "p_init", label: "Prior P(L0)", min: 0.01, max: 0.99, step: 0.01 },
  { key: "p_transit", label: "Transit P(T)", min: 0, max: 1, step: 0.01 },
  { key: "p_guess", label: "Guess P(G)", min: 0, max: 0.49, step: 0.01 },
  { key: "p_slip", label: "Slip P(S)", min: 0, max: 0.49, step: 0.01 },
  { key: "weak_below", label: "Weak below", min: 0.1, max: 0.9, step: 0.01 },
  { key: "mastered_at", label: "Mastered at", min: 0.5, max: 0.99, step: 0.01 },
];

interface BktOverridesPanelProps {
  value: Required<BKTOverrides>;
  onChange: (next: Required<BKTOverrides>) => void;
  disabled?: boolean;
  title?: string;
}

export function BktOverridesPanel({
  value,
  onChange,
  disabled = false,
  title = "BKT & Threshold Overrides",
}: BktOverridesPanelProps) {
  const baseId = useId();
  const hasChanges = SLIDERS.some((spec) => value[spec.key] !== DEFAULT_BKT_OVERRIDES[spec.key]);

  return (
    <fieldset
      disabled={disabled}
      className="rounded-lg border border-slate-200 bg-slate-50 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <legend className="text-sm font-semibold text-slate-900">{title}</legend>
        <button
          type="button"
          onClick={() => onChange({ ...DEFAULT_BKT_OVERRIDES })}
          disabled={disabled || !hasChanges}
          className="min-h-8 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Reset defaults
        </button>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {SLIDERS.map((spec) => {
          const id = `${baseId}-${spec.key}`;
          const current = value[spec.key];
          return (
            <div key={spec.key} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor={id} className="font-medium text-slate-700">
                  {spec.label}
                </label>
                <span className="font-mono text-slate-900">{current.toFixed(2)}</span>
              </div>
              <input
                id={id}
                type="range"
                min={spec.min}
                max={spec.max}
                step={spec.step}
                value={current}
                onChange={(e) =>
                  onChange({
                    ...value,
                    [spec.key]: Number(e.target.value),
                  })
                }
                className="w-full accent-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              />
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
