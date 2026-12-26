import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  createLearner,
  fetchDiagnosticQuestions,
  fetchLearnerProfile,
  fetchProgress,
  isMockModeEnabled,
  setMockModeEnabled,
  submitDiagnostic,
  submitPracticeAnswer,
} from "../src/api/client";
import { MOCK_DS_NODES, MOCK_QUICK_CONCEPT_IDS } from "../src/api/mockData";

describe("Typed API client", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setMockModeEnabled(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sends X-Learner-Token and throws ApiError without silent mock fallback on 403", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ detail: "Learner token mismatch", code: "forbidden" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchLearnerProfile("learner-1", "bad-token")).rejects.toMatchObject({
      name: "ApiError",
      status: 403,
      detail: "Learner token mismatch",
      code: "forbidden",
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/learners/learner-1/profile",
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({
          "X-Learner-Token": "bad-token",
        }),
      }),
    );
  });

  it("throws ApiError instance on non-JSON error responses and parses FastAPI 422 array detail", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 502,
        json: async () => {
          throw new Error("Unexpected token");
        },
      }),
    );

    await expect(
      createLearner({ name: "Test", email: "test@example.edu", course_slug: "ds" }),
    ).rejects.toBeInstanceOf(ApiError);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 422,
        json: async () => ({
          detail: [{ loc: ["body", "email"], msg: "value is not a valid email address" }],
        }),
      }),
    );

    await expect(
      createLearner({ name: "Test", email: "bad", course_slug: "ds" }),
    ).rejects.toMatchObject({
      status: 422,
      detail: "body.email: value is not a valid email address",
    });
  });

  it("persists mock seenQuestionIds as JSON array without Set serialization crash", async () => {
    setMockModeEnabled(true);
    const learner = await createLearner({
      name: "Mock Persisted",
      email: "mock@example.edu",
      course_slug: "ds",
    });

    await submitDiagnostic(learner.learner_id, learner.session_token, {
      mode: "quick",
      answers: [{ question_id: "prog_basics_01", answer: "7", skipped: false }],
    });

    const rawStates = window.localStorage.getItem("adaptgraph.mock_learner_states");
    expect(rawStates).toContain("prog_basics_01");

    const parsed = JSON.parse(rawStates ?? "{}") as Record<
      string,
      { seenQuestionIds?: unknown }
    >;
    expect(Array.isArray(parsed[learner.learner_id]?.seenQuestionIds)).toBe(true);
  });

  it("covers all 7 tiers (0..6) in Quick Diagnostic and traces recursive root gaps", async () => {
    const tiers = new Set(
      MOCK_QUICK_CONCEPT_IDS.map(
        (id) => MOCK_DS_NODES.find((n) => n.concept_id === id)?.tier,
      ),
    );
    expect(tiers).toEqual(new Set([0, 1, 2, 3, 4, 5, 6]));

    setMockModeEnabled(true);
    const learner = await createLearner({
      name: "Nilanjan",
      email: "nilanjan@example.edu",
      course_slug: "ds",
      target_date: "2027-02-20",
    });

    const quick = await fetchDiagnosticQuestions(
      learner.learner_id,
      learner.session_token,
      "quick",
    );
    expect(quick.mode).toBe("quick");
    expect(quick.questions).toHaveLength(12);

    const submitted = await submitDiagnostic(learner.learner_id, learner.session_token, {
      mode: "quick",
      answers: quick.questions.map((q) => ({
        question_id: q.id,
        answer: null,
        skipped: true,
      })),
    });

    expect(submitted.profile.summary.observed_count).toBe(12);
    expect(submitted.profile.summary.inferred_count).toBe(8);
    expect(submitted.learnpath.root_gaps).toEqual(["prog_basics"]);
    const complexityDownstream = submitted.learnpath.downstream_gaps.find(
      (d) => d.concept_id === "complexity_basics",
    );
    expect(complexityDownstream?.root_gaps).toEqual(["prog_basics"]);

    const persistedProfile = await fetchLearnerProfile(
      learner.learner_id,
      learner.session_token,
    );
    expect(persistedProfile.summary.observed_count).toBe(12);

    await submitPracticeAnswer(learner.learner_id, learner.session_token, {
      question_id: "prog_basics_01",
      answer: "7",
      mode: "practice",
      is_repeat: true,
    });

    const progress = await fetchProgress(learner.learner_id, learner.session_token);
    expect(progress.series).toHaveLength(13);
    expect(progress.deltas).toHaveLength(12);
    const progDelta = progress.deltas.find((d) => d.concept_id === "prog_basics");
    expect(progDelta).toBeDefined();
    expect(progDelta?.attempt_count).toBe(2);
    expect(progDelta?.delta).toBeCloseTo(
      (progDelta?.latest_bkt ?? 0) - (progDelta?.pre_bkt ?? 0),
      4,
    );
    expect(progress.co_accuracy).toHaveLength(6);
    const co1 = progress.co_accuracy.find((c) => c.code === "CO1");
    expect(co1?.total_count).toBeGreaterThan(0);
    expect(co1?.correct_count).toBe(1);
    const co5 = progress.co_accuracy.find((c) => c.code === "CO5");
    expect(co5?.total_count).toBe(1);
    expect(co5?.accuracy).toBe(0);
  });

  it("falls back to in-memory mock preference when localStorage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Storage denied", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Storage denied", "SecurityError");
    });

    setMockModeEnabled(true);
    expect(isMockModeEnabled()).toBe(true);
    setMockModeEnabled(false);
    expect(isMockModeEnabled()).toBe(false);
  });
});
