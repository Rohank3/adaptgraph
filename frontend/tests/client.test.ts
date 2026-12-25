import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  createLearner,
  fetchDiagnosticQuestions,
  fetchLearnerProfile,
  setMockModeEnabled,
  submitDiagnostic,
} from "../src/api/client";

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

  it("throws ApiError instance on non-JSON error responses", async () => {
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
  });

  it("runs full mock flow when mock mode is enabled", async () => {
    setMockModeEnabled(true);
    const learner = await createLearner({
      name: "Nilanjan",
      email: "nilanjan@example.edu",
      course_slug: "ds",
      target_date: "2027-02-20",
    });

    expect(learner.learner_id).toBeTruthy();
    expect(learner.session_token).toBeTruthy();

    const quick = await fetchDiagnosticQuestions(
      learner.learner_id,
      learner.session_token,
      "quick",
    );
    expect(quick.mode).toBe("quick");
    expect(quick.questions).toHaveLength(12);

    const submitted = await submitDiagnostic(learner.learner_id, learner.session_token, {
      mode: "quick",
      answers: quick.questions.map((q, idx) => ({
        question_id: q.id,
        answer: idx === 0 ? "7" : null,
        skipped: idx !== 0,
      })),
    });

    expect(submitted.profile.summary.observed_count).toBe(12);
    expect(submitted.profile.summary.inferred_count).toBe(8);
    expect(submitted.results[0]?.is_correct).toBe(true);
    expect(submitted.results[1]?.skipped).toBe(true);
    expect(submitted.learnpath.items.length).toBeGreaterThan(0);
  });
});

