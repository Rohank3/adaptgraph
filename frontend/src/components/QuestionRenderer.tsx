import { useId } from "react";
import type { Question } from "../api/types";

interface QuestionRendererProps {
  question: Question;
  value: string;
  onChange: (nextValue: string) => void;
  disabled?: boolean;
  isSkipped?: boolean;
}

const FORMAT_LABELS: Record<Question["format"], string> = {
  mcq: "Multiple Choice",
  trace_output: "C/C++ Output Trace",
  complexity: "Asymptotic Complexity",
  fill_blank: "Short Answer",
};

export function QuestionRenderer({
  question,
  value,
  onChange,
  disabled = false,
  isSkipped = false,
}: QuestionRendererProps) {
  const inputId = useId();
  const hintId = useId();
  const isChoiceFormat = question.format === "mcq" || question.format === "complexity";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
          {FORMAT_LABELS[question.format]}
        </span>
        <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-slate-700">
          {question.concept_id}
        </span>
        <span className="rounded border border-slate-200 px-2 py-0.5 capitalize text-slate-700">
          {question.difficulty}
        </span>
        {question.co_ids.map((co) => (
          <span
            key={co}
            className="rounded bg-indigo-50 px-2 py-0.5 font-medium text-indigo-800"
          >
            {co}
          </span>
        ))}
        {isSkipped ? (
          <span className="rounded bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">
            Marked &ldquo;I don&apos;t know&rdquo;
          </span>
        ) : null}
      </div>

      <p className="text-base font-medium leading-relaxed text-slate-900">{question.prompt}</p>

      {question.code_snippet ? (
        <div className="overflow-hidden rounded-md border border-slate-800 bg-slate-950 text-slate-100">
          <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-slate-300">
            <span className="font-mono uppercase">{question.code_language ?? "cpp17"}</span>
            <span>Read-only snippet</span>
          </div>
          <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed sm:text-sm">
            <code>{question.code_snippet}</code>
          </pre>
        </div>
      ) : null}

      {isChoiceFormat && question.options ? (
        <fieldset disabled={disabled} className="space-y-2">
          <legend className="text-sm font-medium text-slate-700">Select one answer</legend>
          <div className="space-y-2 pt-1">
            {question.options.map((option) => {
              const optionId = `${inputId}-${option.id}`;
              const checked = !isSkipped && value === option.id;
              return (
                <label
                  key={option.id}
                  htmlFor={optionId}
                  className={`flex min-h-12 cursor-pointer items-start gap-3 rounded-md border p-3 text-sm transition-colors ${
                    checked
                      ? "border-slate-900 bg-slate-50 text-slate-950"
                      : "border-slate-300 bg-white text-slate-800 hover:border-slate-400"
                  } ${disabled ? "cursor-not-allowed opacity-70" : ""}`}
                >
                  <input
                    id={optionId}
                    type="radio"
                    name={`question-${question.id}`}
                    value={option.id}
                    checked={checked}
                    onChange={() => onChange(option.id)}
                    className="mt-0.5 h-4 w-4 accent-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                  />
                  <span className="font-mono text-xs font-semibold uppercase text-slate-500">
                    {option.id}.
                  </span>
                  <span className="flex-1 leading-snug">{option.text}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      ) : (
        <div className="space-y-1.5">
          <label htmlFor={inputId} className="block text-sm font-medium text-slate-800">
            {question.format === "trace_output" ? "Expected program output" : "Your answer"}
          </label>
          <p id={hintId} className="text-xs text-slate-600">
            {question.format === "trace_output"
              ? "Enter exact printed output (leading/trailing whitespace is trimmed)."
              : "Enter a short numeric value or identifier."}
          </p>
          <input
            id={inputId}
            type="text"
            name={`question-${question.id}`}
            value={isSkipped ? "" : value}
            onChange={(e) => onChange(e.target.value)}
            disabled={disabled}
            aria-describedby={hintId}
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={question.format === "trace_output" ? "e.g. 7" : "Type your answer"}
            className="min-h-12 w-full rounded-md border border-slate-400 bg-white px-3 py-2 font-mono text-base text-slate-900 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:bg-slate-100"
          />
        </div>
      )}
    </div>
  );
}

