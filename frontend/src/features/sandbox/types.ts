import type { AttemptMode, Difficulty, Question } from "../../api/types";

export interface BKTOverrides {
  p_init?: number;
  p_transit?: number;
  p_guess?: number;
  p_slip?: number;
  weak_below?: number;
  mastered_at?: number;
}

export interface SandboxPresetItem {
  id: string;
  label: string;
  description: string;
  true_mastery: Record<string, number>;
}

export interface SandboxPresetsResponse {
  presets: SandboxPresetItem[];
}

export interface SandboxQuestionsRequest {
  concept_slugs: string[];
  limit_per_concept: number;
}

export interface SandboxQuestionsResponse {
  questions: Question[];
}

export interface SandboxGradeAnswerItem {
  question_id: string;
  answer: string | null;
  skipped: boolean;
}

export interface SandboxGradeRequest {
  answers: SandboxGradeAnswerItem[];
  bkt_overrides: BKTOverrides;
}

export interface SandboxGradeResultItem {
  question_id: string;
  concept_id: string;
  difficulty: Difficulty;
  is_correct: boolean;
  skipped: boolean;
  solution_explanation: string;
}

export interface SandboxGradeResponse {
  results: SandboxGradeResultItem[];
  trace: Record<string, unknown>;
  dag_summary: Record<string, unknown>;
}

export interface SandboxReplayAttemptItem {
  learner_id?: string | null;
  concept_id: string;
  difficulty: Difficulty;
  is_correct: boolean;
  skipped?: boolean;
  mode?: AttemptMode;
  timestamp?: string | null;
}

export interface SandboxReplayRequest {
  course_slug: string;
  bkt_overrides: BKTOverrides;
  attempts: SandboxReplayAttemptItem[];
}

export interface SandboxSimulateRequest {
  course_slug: string;
  true_mastery: Record<string, number>;
  attempts_per_concept: number;
  bkt_overrides: BKTOverrides;
  seed: number;
}

export interface DetectionMetrics {
  precision: number | null;
  recall: number | null;
  f1: number | null;
}

export interface TraceEventView {
  index: number;
  concept_id: string;
  difficulty: string;
  mode: string;
  is_correct: boolean | null;
  skipped: boolean | null;
  bkt_before: number | null;
  bkt_after: number | null;
}
