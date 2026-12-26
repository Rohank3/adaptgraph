import {
  MOCK_DS_COURSE,
  MOCK_DS_EDGES,
  MOCK_DS_NODES,
  MOCK_PRACTICE_EXTRAS,
  MOCK_QUESTION_BANK,
  MOCK_QUICK_CONCEPT_IDS,
  type MockQuestionEntry,
} from "./mockData";
import type {
  AssessAnswerRequest,
  AssessAnswerResponse,
  ConceptMastery,
  CourseGraphResponse,
  CourseMetadata,
  CreateLearnerRequest,
  CreateLearnerResponse,
  DiagnosticMode,
  DiagnosticQuestionsResponse,
  DiagnosticResultItem,
  DiagnosticSubmitRequest,
  DiagnosticSubmitResponse,
  Difficulty,
  HealthResponse,
  LearnerProfile,
  LearnPathItem,
  LearnPathResponse,
  PracticeMode,
  PracticeNextResponse,
  ProgressResponse,
  ProgressSeriesPoint,
} from "./types";

interface MockLearnerState {
  learnerId: string;
  name: string;
  courseSlug: string;
  targetDate: string | null;
  token: string;
  concepts: Record<string, ConceptMastery>;
  series: ProgressSeriesPoint[];
  seenQuestionIds: string[];
  practiceHistory: Record<string, boolean[]>;
  streaks: Record<string, { correct: number; wrong: number }>;
}

const MOCK_LEARNERS_STORAGE_KEY = "adaptgraph.mock_learner_states";
const mockLearners = new Map<string, MockLearnerState>();
const ALL_MOCK_QUESTIONS: MockQuestionEntry[] = [...MOCK_QUESTION_BANK, ...MOCK_PRACTICE_EXTRAS];

function normalizeMockState(entry: Partial<MockLearnerState>): MockLearnerState | null {
  if (
    typeof entry.learnerId !== "string" ||
    typeof entry.concepts !== "object" ||
    entry.concepts === null ||
    Array.isArray(entry.concepts)
  ) {
    return null;
  }
  return {
    learnerId: entry.learnerId,
    name: typeof entry.name === "string" ? entry.name : "Local Mock Learner",
    courseSlug: typeof entry.courseSlug === "string" ? entry.courseSlug : "ds",
    targetDate: typeof entry.targetDate === "string" ? entry.targetDate : null,
    token: typeof entry.token === "string" ? entry.token : "",
    concepts: entry.concepts,
    series: Array.isArray(entry.series) ? entry.series : [],
    seenQuestionIds: Array.isArray(entry.seenQuestionIds)
      ? entry.seenQuestionIds.filter((id): id is string => typeof id === "string")
      : [],
    practiceHistory:
      typeof entry.practiceHistory === "object" &&
      entry.practiceHistory !== null &&
      !Array.isArray(entry.practiceHistory)
        ? entry.practiceHistory
        : {},
    streaks:
      typeof entry.streaks === "object" &&
      entry.streaks !== null &&
      !Array.isArray(entry.streaks)
        ? entry.streaks
        : {},
  };
}

function loadPersistedMockLearner(learnerId: string): MockLearnerState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(MOCK_LEARNERS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, Partial<MockLearnerState>>;
    const normalized = parsed[learnerId] ? normalizeMockState(parsed[learnerId]) : null;
    if (normalized) {
      mockLearners.set(learnerId, normalized);
      return normalized;
    }
  } catch {
    // Ignore storage denial or malformed JSON.
  }
  return null;
}

function persistMockLearner(state: MockLearnerState): void {
  mockLearners.set(state.learnerId, state);
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(MOCK_LEARNERS_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, MockLearnerState>) : {};
    const next = typeof parsed === "object" && parsed !== null ? parsed : {};
    next[state.learnerId] = state;
    window.localStorage.setItem(MOCK_LEARNERS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Keep in-memory state when storage is unavailable.
  }
}

function clamp(val: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, val));
}

function updateBkt(prior: number, isCorrect: boolean, skipped: boolean): number {
  const { p_transit, p_guess, p_slip } = MOCK_DS_COURSE.bkt_defaults;
  const guess = skipped ? 0.0 : p_guess;
  const effectiveCorrect = skipped ? false : isCorrect;
  const posterior = effectiveCorrect
    ? (prior * (1 - p_slip)) / (prior * (1 - p_slip) + (1 - prior) * guess)
    : (prior * p_slip) / (prior * p_slip + (1 - prior) * (1 - guess));
  const next = posterior + (1 - posterior) * p_transit;
  return Number(clamp(next, 0.01, 0.99).toFixed(4));
}

function difficultyFromMastery(score: number): Difficulty {
  if (score < 0.5) return "easy";
  if (score < 0.8) return "medium";
  return "hard";
}

function promoteDifficulty(current: Difficulty): Difficulty {
  if (current === "easy") return "medium";
  return "hard";
}

function demoteDifficulty(current: Difficulty): Difficulty {
  if (current === "hard") return "medium";
  return "easy";
}

function normalizeAnswer(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function gradeEntry(entry: MockQuestionEntry, answer: string | null): boolean {
  if (answer === null) return false;
  const { question } = entry;
  if (question.format === "mcq" || question.format === "complexity") {
    return answer.trim() === entry.correctOptionId;
  }
  if (question.format === "trace_output") {
    return normalizeAnswer(answer) === normalizeAnswer(entry.expectedAnswer ?? "");
  }
  const normalized = normalizeAnswer(answer);
  return (entry.acceptedAnswers ?? []).some((item) => normalizeAnswer(item) === normalized);
}

function prereqsFor(conceptId: string): string[] {
  return MOCK_DS_EDGES.filter((e) => e.concept_id === conceptId).map((e) => e.prereq_id);
}

function downstreamCountFor(conceptId: string): number {
  return MOCK_DS_EDGES.filter((e) => e.prereq_id === conceptId).length;
}

function traceRootGaps(
  conceptId: string,
  isWeak: (id: string) => boolean,
  visited = new Set<string>(),
): string[] {
  const directWeak = prereqsFor(conceptId).filter(isWeak);
  if (directWeak.length === 0) {
    return [];
  }
  const roots = new Set<string>();
  for (const prereqId of directWeak) {
    if (visited.has(prereqId)) continue;
    visited.add(prereqId);
    const upstreamWeak = prereqsFor(prereqId).filter(isWeak);
    if (upstreamWeak.length === 0) {
      roots.add(prereqId);
    } else {
      for (const rootId of traceRootGaps(prereqId, isWeak, visited)) {
        roots.add(rootId);
      }
    }
  }
  return Array.from(roots).sort();
}

function computeInferredPriors(concepts: Record<string, ConceptMastery>): void {
  const ordered = [...MOCK_DS_NODES].sort((a, b) => a.tier - b.tier);
  for (const node of ordered) {
    const current = concepts[node.concept_id];
    if (current && current.status === "observed") continue;
    const prereqs = prereqsFor(node.concept_id);
    const prereqScores = prereqs
      .map((id) => concepts[id])
      .filter((state): state is ConceptMastery => Boolean(state && state.status !== "unseen"))
      .map((state) => state.mastery_score);
    const inferred =
      prereqScores.length > 0
        ? prereqScores.reduce((acc, s) => acc + s, 0) / prereqScores.length
        : MOCK_DS_COURSE.bkt_defaults.p_init;
    concepts[node.concept_id] = {
      mastery_score: Number(inferred.toFixed(4)),
      status: "inferred",
      target_difficulty: difficultyFromMastery(inferred),
      is_persistent_gap: false,
      recent_misses_last_5: 0,
      attempt_count: 0,
    };
  }
}

function buildProfile(state: MockLearnerState): LearnerProfile {
  let observedCount = 0;
  let inferredCount = 0;
  let masteredCount = 0;
  let persistentGapCount = 0;

  for (const c of Object.values(state.concepts)) {
    if (c.status === "observed") {
      observedCount += 1;
      if (c.mastery_score >= MOCK_DS_COURSE.thresholds.mastered_at) masteredCount += 1;
    } else if (c.status === "inferred") {
      inferredCount += 1;
    }
    if (c.is_persistent_gap) persistentGapCount += 1;
  }

  const coReadiness = MOCK_DS_COURSE.course_outcomes.map((co) => {
    const matching = MOCK_DS_NODES.filter((n) => n.co_ids.includes(co.code));
    const observedScores = matching
      .map((n) => state.concepts[n.concept_id])
      .filter((m): m is ConceptMastery => Boolean(m && m.status === "observed"))
      .map((m) => m.mastery_score);
    return {
      code: co.code,
      observed_mean:
        observedScores.length > 0
          ? Number((observedScores.reduce((a, b) => a + b, 0) / observedScores.length).toFixed(3))
          : null,
      observed_count: observedScores.length,
      total_count: matching.length,
    };
  });

  return {
    learner_id: state.learnerId,
    name: state.name,
    course_slug: state.courseSlug,
    concepts: { ...state.concepts },
    summary: {
      observed_count: observedCount,
      inferred_count: inferredCount,
      mastered_count: masteredCount,
      persistent_gap_count: persistentGapCount,
    },
    co_readiness: coReadiness,
  };
}

function buildLearnPath(state: MockLearnerState): LearnPathResponse {
  const weakBelow = MOCK_DS_COURSE.thresholds.weak_below;
  const masteredAt = MOCK_DS_COURSE.thresholds.mastered_at;

  const isWeak = (id: string) => (state.concepts[id]?.mastery_score ?? 0.3) < weakBelow;
  const rootGaps: string[] = [];
  const downstreamGaps: { concept_id: string; root_gaps: string[] }[] = [];
  const tracedRootsByConcept = new Map<string, string[]>();

  for (const node of MOCK_DS_NODES) {
    if (!isWeak(node.concept_id)) continue;
    const tracedRoots = traceRootGaps(node.concept_id, isWeak);
    if (tracedRoots.length === 0) {
      rootGaps.push(node.concept_id);
    } else {
      tracedRootsByConcept.set(node.concept_id, tracedRoots);
      downstreamGaps.push({ concept_id: node.concept_id, root_gaps: tracedRoots });
    }
  }

  const bucketRank = {
    observed_root_gap: 0,
    observed_downstream_gap: 1,
    inferred_weak: 2,
    developing: 3,
  } as const;

  const candidates: LearnPathItem[] = [];
  for (const node of MOCK_DS_NODES) {
    const mastery = state.concepts[node.concept_id];
    if (!mastery) continue;
    if (mastery.status === "observed" && mastery.mastery_score >= masteredAt) continue;

    let bucket: LearnPathItem["bucket"] | null = null;
    if (mastery.status === "observed" && mastery.mastery_score < weakBelow) {
      bucket = rootGaps.includes(node.concept_id) ? "observed_root_gap" : "observed_downstream_gap";
    } else if (mastery.status !== "observed" && mastery.mastery_score < weakBelow) {
      bucket = "inferred_weak";
    } else if (mastery.mastery_score < masteredAt) {
      bucket = "developing";
    }
    if (!bucket) continue;

    const itemRoots = tracedRootsByConcept.get(node.concept_id) ?? [];
    const pct = Math.round(mastery.mastery_score * 100);
    candidates.push({
      concept_id: node.concept_id,
      bucket,
      mastery_score: mastery.mastery_score,
      status: mastery.status,
      target_difficulty: mastery.target_difficulty,
      root_gaps: itemRoots,
      co_ids: node.co_ids,
      rationale_text:
        itemRoots.length > 0
          ? `${node.title} is at ${pct}% mastery with upstream root prerequisite gaps (${itemRoots.join(", ")}).`
          : `${node.title} sits at ${pct}% mastery across ${mastery.attempt_count} attempt(s) in ${node.co_ids.join(", ")}.`,
      rationale_source: "template",
    });
  }

  candidates.sort((a, b) => {
    const br = bucketRank[a.bucket] - bucketRank[b.bucket];
    if (br !== 0) return br;
    const nodeA = MOCK_DS_NODES.find((n) => n.concept_id === a.concept_id);
    const nodeB = MOCK_DS_NODES.find((n) => n.concept_id === b.concept_id);
    const tierDiff = (nodeA?.tier ?? 0) - (nodeB?.tier ?? 0);
    if (tierDiff !== 0) return tierDiff;
    if (a.mastery_score !== b.mastery_score) return a.mastery_score - b.mastery_score;
    const fanDiff = downstreamCountFor(b.concept_id) - downstreamCountFor(a.concept_id);
    if (fanDiff !== 0) return fanDiff;
    return a.concept_id.localeCompare(b.concept_id);
  });

  const allMastered = MOCK_DS_NODES.every((n) => {
    const m = state.concepts[n.concept_id];
    return m && m.status === "observed" && m.mastery_score >= masteredAt;
  });

  return {
    status: allMastered ? "all_mastered" : "active",
    root_gaps: rootGaps,
    downstream_gaps: downstreamGaps,
    items: allMastered ? [] : candidates.slice(0, 5),
  };
}

function getOrSeedMockLearner(learnerId: string, token: string): MockLearnerState {
  const existing = loadPersistedMockLearner(learnerId) ?? mockLearners.get(learnerId);
  if (existing) return existing;
  const concepts: Record<string, ConceptMastery> = {};
  for (const node of MOCK_DS_NODES) {
    concepts[node.concept_id] = {
      mastery_score: MOCK_DS_COURSE.bkt_defaults.p_init,
      status: "unseen",
      target_difficulty: "easy",
      is_persistent_gap: false,
      recent_misses_last_5: 0,
      attempt_count: 0,
    };
  }
  const created: MockLearnerState = {
    learnerId,
    name: "Local Mock Learner",
    courseSlug: "ds",
    targetDate: null,
    token,
    concepts,
    series: [],
    seenQuestionIds: [],
    practiceHistory: {},
    streaks: {},
  };
  persistMockLearner(created);
  return created;
}

export const mockApi = {
  async fetchHealth(): Promise<HealthResponse> {
    return {
      status: "ok",
      version: "0.1.0-mock",
      llm_provider: "none",
      database: "sqlite",
    };
  },

  async fetchCourse(): Promise<CourseMetadata> {
    return MOCK_DS_COURSE;
  },

  async fetchCourseGraph(): Promise<CourseGraphResponse> {
    return {
      course_slug: "ds",
      nodes: MOCK_DS_NODES,
      edges: MOCK_DS_EDGES,
    };
  },

  async createLearner(payload: CreateLearnerRequest): Promise<CreateLearnerResponse> {
    const learnerId = crypto.randomUUID();
    const token = `mock_tok_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const concepts: Record<string, ConceptMastery> = {};
    for (const node of MOCK_DS_NODES) {
      concepts[node.concept_id] = {
        mastery_score: MOCK_DS_COURSE.bkt_defaults.p_init,
        status: "unseen",
        target_difficulty: "easy",
        is_persistent_gap: false,
        recent_misses_last_5: 0,
        attempt_count: 0,
      };
    }
    const created: MockLearnerState = {
      learnerId,
      name: payload.name.trim(),
      courseSlug: payload.course_slug,
      targetDate: payload.target_date ?? null,
      token,
      concepts,
      series: [],
      seenQuestionIds: [],
      practiceHistory: {},
      streaks: {},
    };
    persistMockLearner(created);
    return {
      learner_id: learnerId,
      name: payload.name.trim(),
      course_slug: payload.course_slug,
      target_date: payload.target_date ?? null,
      session_token: token,
    };
  },

  async fetchProfile(learnerId: string, token: string): Promise<LearnerProfile> {
    const state = getOrSeedMockLearner(learnerId, token);
    return buildProfile(state);
  },

  async fetchDiagnosticQuestions(mode: DiagnosticMode): Promise<DiagnosticQuestionsResponse> {
    const questions =
      mode === "full"
        ? MOCK_QUESTION_BANK.map((e) => e.question)
        : MOCK_QUESTION_BANK.filter((e) =>
            MOCK_QUICK_CONCEPT_IDS.includes(e.question.concept_id),
          ).map((e) => e.question);
    return { mode, questions };
  },

  async submitDiagnostic(
    learnerId: string,
    token: string,
    payload: DiagnosticSubmitRequest,
  ): Promise<DiagnosticSubmitResponse> {
    const state = getOrSeedMockLearner(learnerId, token);
    const results: DiagnosticResultItem[] = [];

    for (const item of payload.answers) {
      const entry = ALL_MOCK_QUESTIONS.find((e) => e.question.id === item.question_id);
      if (!entry) continue;
      if (!state.seenQuestionIds.includes(item.question_id)) {
        state.seenQuestionIds.push(item.question_id);
      }
      const conceptId = entry.question.concept_id;
      const prev = state.concepts[conceptId] ?? {
        mastery_score: MOCK_DS_COURSE.bkt_defaults.p_init,
        status: "unseen",
        target_difficulty: "easy",
        is_persistent_gap: false,
        recent_misses_last_5: 0,
        attempt_count: 0,
      };
      const prior =
        prev.status === "inferred"
          ? clamp(prev.mastery_score, 0.1, 0.85)
          : prev.mastery_score;
      const isCorrect = !item.skipped && gradeEntry(entry, item.answer);
      const nextScore = updateBkt(prior, isCorrect, item.skipped);

      state.concepts[conceptId] = {
        mastery_score: nextScore,
        status: "observed",
        target_difficulty: difficultyFromMastery(nextScore),
        is_persistent_gap: false,
        recent_misses_last_5: prev.recent_misses_last_5,
        attempt_count: prev.attempt_count + 1,
      };

      state.series.push({
        timestamp: new Date().toISOString(),
        concept_id: conceptId,
        bkt_after: nextScore,
        mode: payload.mode === "quick" ? "diagnostic_quick" : "diagnostic_full",
        is_correct: isCorrect,
      });

      results.push({
        question_id: item.question_id,
        concept_id: conceptId,
        is_correct: isCorrect,
        skipped: item.skipped,
        solution_explanation: entry.solutionExplanation,
        bkt_before: prior,
        bkt_after: nextScore,
      });
    }

    if (payload.mode === "quick") {
      computeInferredPriors(state.concepts);
    }

    persistMockLearner(state);

    return {
      profile: buildProfile(state),
      results,
      learnpath: buildLearnPath(state),
    };
  },

  async fetchNextPractice(
    learnerId: string,
    token: string,
    conceptSlug: string,
    mode: PracticeMode,
  ): Promise<PracticeNextResponse> {
    const state = getOrSeedMockLearner(learnerId, token);
    const matching = ALL_MOCK_QUESTIONS.filter((e) => e.question.concept_id === conceptSlug);
    const pool = matching.length > 0 ? matching : [MOCK_QUESTION_BANK[0]];
    const unseen = pool.filter((e) => !state.seenQuestionIds.includes(e.question.id));
    const chosen =
      unseen.find((e) =>
        mode === "reassess" ? e.question.difficulty === "medium" : true,
      ) ??
      unseen[0] ??
      pool[0];
    const isRepeat = unseen.length === 0;
    const concept = state.concepts[conceptSlug];

    return {
      question: chosen.question,
      mode,
      is_repeat: isRepeat,
      target_difficulty:
        mode === "reassess" ? "medium" : (concept?.target_difficulty ?? "easy"),
    };
  },

  async submitPracticeAnswer(
    learnerId: string,
    token: string,
    payload: AssessAnswerRequest,
  ): Promise<AssessAnswerResponse> {
    const state = getOrSeedMockLearner(learnerId, token);
    const entry =
      ALL_MOCK_QUESTIONS.find((e) => e.question.id === payload.question_id) ??
      MOCK_QUESTION_BANK[0];
    if (!state.seenQuestionIds.includes(entry.question.id)) {
      state.seenQuestionIds.push(entry.question.id);
    }
    const conceptId = entry.question.concept_id;
    const prev = state.concepts[conceptId] ?? {
      mastery_score: MOCK_DS_COURSE.bkt_defaults.p_init,
      status: "unseen",
      target_difficulty: "easy",
      is_persistent_gap: false,
      recent_misses_last_5: 0,
      attempt_count: 0,
    };
    const prior =
      prev.status === "inferred" ? clamp(prev.mastery_score, 0.1, 0.85) : prev.mastery_score;
    const isCorrect = gradeEntry(entry, payload.answer);
    const nextScore = updateBkt(prior, isCorrect, false);

    const history = [...(state.practiceHistory[conceptId] ?? []), isCorrect].slice(-5);
    state.practiceHistory[conceptId] = history;
    const missesLast5 = history.filter((ok) => !ok).length;

    const prevStreak = state.streaks[conceptId] ?? { correct: 0, wrong: 0 };
    const nextCorrectStreak = isCorrect
      ? payload.is_repeat
        ? prevStreak.correct
        : prevStreak.correct + 1
      : 0;
    const nextWrongStreak = isCorrect ? 0 : prevStreak.wrong + 1;

    let nextDifficulty = prev.target_difficulty;
    let finalCorrectStreak = nextCorrectStreak;
    let finalWrongStreak = nextWrongStreak;
    let shouldRevisitPrereq = false;

    if (nextCorrectStreak >= 3) {
      nextDifficulty = promoteDifficulty(nextDifficulty);
      finalCorrectStreak = 0;
    } else if (nextWrongStreak >= 2) {
      nextDifficulty = demoteDifficulty(nextDifficulty);
      finalWrongStreak = 0;
      shouldRevisitPrereq = prereqsFor(conceptId).some(
        (p) => (state.concepts[p]?.mastery_score ?? 0.3) < MOCK_DS_COURSE.thresholds.weak_below,
      );
    }

    state.streaks[conceptId] = { correct: finalCorrectStreak, wrong: finalWrongStreak };

    let isPersistent = missesLast5 >= 2 || nextWrongStreak >= 2;
    if (
      nextScore >= MOCK_DS_COURSE.thresholds.mastered_at ||
      nextCorrectStreak >= 3 ||
      (payload.mode === "reassess" && nextCorrectStreak >= 2)
    ) {
      isPersistent = false;
    }

    state.concepts[conceptId] = {
      mastery_score: nextScore,
      status: "observed",
      target_difficulty: nextDifficulty,
      is_persistent_gap: isPersistent,
      recent_misses_last_5: missesLast5,
      attempt_count: prev.attempt_count + 1,
    };

    state.series.push({
      timestamp: new Date().toISOString(),
      concept_id: conceptId,
      bkt_after: nextScore,
      mode: payload.mode,
      is_correct: isCorrect,
    });

    persistMockLearner(state);

    return {
      is_correct: isCorrect,
      solution_explanation: entry.solutionExplanation,
      concept_id: conceptId,
      bkt_before: prior,
      bkt_after: nextScore,
      target_difficulty: nextDifficulty,
      is_persistent_gap: isPersistent,
      should_revisit_prereq: shouldRevisitPrereq,
      learnpath: buildLearnPath(state),
    };
  },

  async fetchLearnPath(learnerId: string, token: string): Promise<LearnPathResponse> {
    const state = getOrSeedMockLearner(learnerId, token);
    return buildLearnPath(state);
  },

  async fetchProgress(learnerId: string, token: string): Promise<ProgressResponse> {
    const state = getOrSeedMockLearner(learnerId, token);
    const orderedSeries = [...state.series].sort(
      (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp),
    );

    const perConcept = new Map<string, number[]>();
    const coTotal = new Map<string, number>();
    const coCorrect = new Map<string, number>();

    for (const point of orderedSeries) {
      const scores = perConcept.get(point.concept_id) ?? [];
      scores.push(point.bkt_after);
      perConcept.set(point.concept_id, scores);

      const node = MOCK_DS_NODES.find((n) => n.concept_id === point.concept_id);
      for (const coCode of node?.co_ids ?? []) {
        coTotal.set(coCode, (coTotal.get(coCode) ?? 0) + 1);
        if (point.is_correct) {
          coCorrect.set(coCode, (coCorrect.get(coCode) ?? 0) + 1);
        }
      }
    }

    const deltas = Array.from(perConcept.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([conceptId, scores]) => {
        const pre = Number(scores[0].toFixed(4));
        const latest = Number(scores[scores.length - 1].toFixed(4));
        return {
          concept_id: conceptId,
          pre_bkt: pre,
          latest_bkt: latest,
          delta: Number((latest - pre).toFixed(4)),
          attempt_count: scores.length,
        };
      });

    const coAccuracy = [...MOCK_DS_COURSE.course_outcomes]
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((outcome) => {
        const total = coTotal.get(outcome.code) ?? 0;
        const correct = coCorrect.get(outcome.code) ?? 0;
        return {
          code: outcome.code,
          correct_count: correct,
          total_count: total,
          accuracy: total > 0 ? Number((correct / total).toFixed(4)) : null,
        };
      });

    return {
      series: orderedSeries,
      deltas,
      co_accuracy: coAccuracy,
    };
  },
};
