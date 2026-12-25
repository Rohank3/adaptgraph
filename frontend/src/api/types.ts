export type Difficulty = "easy" | "medium" | "hard";
export type MasteryStatus = "unseen" | "inferred" | "observed";
export type QuestionFormat = "mcq" | "trace_output" | "complexity" | "fill_blank";
export type CodeLanguage = "cpp17" | "c11";
export type DiagnosticMode = "quick" | "full";
export type PracticeMode = "practice" | "reassess";
export type AttemptMode = "diagnostic_quick" | "diagnostic_full" | "practice" | "reassess";
export type LearnPathBucket =
  | "observed_root_gap"
  | "observed_downstream_gap"
  | "inferred_weak"
  | "developing";
export type RationaleSource = "template" | "llm";

export interface HealthResponse {
  status: "ok";
  version: string;
  llm_provider: "none" | "gemini" | "openai";
  database: "sqlite" | "postgres" | "configured";
}

export interface ApiErrorPayload {
  detail: string;
  code?: string;
}

export interface BKTDefaults {
  p_init: number;
  p_transit: number;
  p_guess: number;
  p_slip: number;
}

export interface CourseThresholds {
  weak_below: number;
  mastered_at: number;
}

export interface CourseOutcome {
  code: string;
  description: string;
}

export interface CourseMetadata {
  slug: string;
  title: string;
  version: string;
  description: string;
  default_code_language?: CodeLanguage;
  bkt_defaults: BKTDefaults;
  thresholds: CourseThresholds;
  course_outcomes: CourseOutcome[];
}

export interface ConceptNode {
  concept_id: string;
  title: string;
  description: string;
  tier: number;
  co_ids: string[];
  study_note_md?: string | null;
}

export interface ConceptEdge {
  prereq_id: string;
  concept_id: string;
}

export interface CourseGraphResponse {
  course_slug: string;
  nodes: ConceptNode[];
  edges: ConceptEdge[];
}

export interface CreateLearnerRequest {
  name: string;
  email: string;
  course_slug: string;
  target_date?: string | null;
}

export interface CreateLearnerResponse {
  learner_id: string;
  name: string;
  course_slug: string;
  target_date: string | null;
  session_token: string;
}

export interface StoredLearnerSession {
  learner_id: string;
  name: string;
  email: string;
  course_slug: string;
  target_date: string | null;
  session_token: string;
  created_at: string;
  backend_mode?: "live" | "mock";
}

export interface ConceptMastery {
  mastery_score: number;
  status: MasteryStatus;
  target_difficulty: Difficulty;
  is_persistent_gap: boolean;
  recent_misses_last_5: number;
  attempt_count: number;
}

export interface ProfileSummary {
  observed_count: number;
  inferred_count: number;
  mastered_count: number;
  persistent_gap_count: number;
}

export interface CoReadiness {
  code: string;
  observed_mean: number | null;
  observed_count: number;
  total_count: number;
}

export interface LearnerProfile {
  learner_id: string;
  name: string;
  course_slug: string;
  concepts: Record<string, ConceptMastery>;
  summary: ProfileSummary;
  co_readiness: CoReadiness[];
}

export interface QuestionOption {
  id: string;
  text: string;
}

export interface Question {
  id: string;
  concept_id: string;
  difficulty: Difficulty;
  format: QuestionFormat;
  prompt: string;
  code_snippet?: string | null;
  code_language?: CodeLanguage | null;
  options?: QuestionOption[] | null;
  co_ids: string[];
  tags?: string[];
}

export interface DiagnosticQuestionsResponse {
  mode: DiagnosticMode;
  questions: Question[];
}

export interface DiagnosticAnswerItem {
  question_id: string;
  answer: string | null;
  skipped: boolean;
}

export interface DiagnosticSubmitRequest {
  mode: DiagnosticMode;
  answers: DiagnosticAnswerItem[];
}

export interface DiagnosticResultItem {
  question_id: string;
  concept_id: string;
  is_correct: boolean;
  skipped: boolean;
  solution_explanation: string;
  bkt_before: number;
  bkt_after: number;
}

export interface DownstreamGap {
  concept_id: string;
  root_gaps: string[];
}

export interface LearnPathItem {
  concept_id: string;
  bucket: LearnPathBucket;
  mastery_score: number;
  status: MasteryStatus;
  target_difficulty: Difficulty;
  root_gaps: string[];
  co_ids: string[];
  rationale_text: string;
  rationale_source: RationaleSource;
}

export interface LearnPathResponse {
  status: "active" | "all_mastered";
  root_gaps: string[];
  downstream_gaps: DownstreamGap[];
  items: LearnPathItem[];
}

export interface DiagnosticSubmitResponse {
  profile: LearnerProfile;
  results: DiagnosticResultItem[];
  learnpath: LearnPathResponse;
}

export interface PracticeNextResponse {
  question: Question;
  mode: PracticeMode;
  is_repeat: boolean;
  target_difficulty: Difficulty;
}

export interface AssessAnswerRequest {
  question_id: string;
  answer: string;
  mode: PracticeMode;
  is_repeat: boolean;
}

export interface AssessAnswerResponse {
  is_correct: boolean;
  solution_explanation: string;
  concept_id: string;
  bkt_before: number;
  bkt_after: number;
  target_difficulty: Difficulty;
  is_persistent_gap: boolean;
  should_revisit_prereq: boolean;
  learnpath: LearnPathResponse;
}

export interface ProgressSeriesPoint {
  timestamp: string;
  concept_id: string;
  bkt_after: number;
  mode: AttemptMode;
  is_correct: boolean;
}

export interface ProgressDelta {
  concept_id: string;
  pre_bkt: number;
  latest_bkt: number;
  delta: number;
  attempt_count: number;
}

export interface CoAccuracyItem {
  code: string;
  correct_count: number;
  total_count: number;
  accuracy: number | null;
}

export interface ProgressResponse {
  series: ProgressSeriesPoint[];
  deltas: ProgressDelta[];
  co_accuracy: CoAccuracyItem[];
}

