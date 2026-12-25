import { mockApi } from "./mockClient";
import type {
  AssessAnswerRequest,
  AssessAnswerResponse,
  CourseGraphResponse,
  CourseMetadata,
  CreateLearnerRequest,
  CreateLearnerResponse,
  DiagnosticMode,
  DiagnosticQuestionsResponse,
  DiagnosticSubmitRequest,
  DiagnosticSubmitResponse,
  HealthResponse,
  LearnerProfile,
  LearnPathResponse,
  PracticeMode,
  PracticeNextResponse,
  ProgressResponse,
} from "./types";

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";
export const MOCK_MODE_STORAGE_KEY = "adaptgraph.mock_mode";

let inMemoryMockMode: boolean | null = null;

export interface RequestModeOptions {
  mockMode?: boolean;
}

export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;
  readonly code?: string;

  constructor(status: number, detail: string, code?: string) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
    this.code = code;
  }
}

export function isMockModeEnabled(): boolean {
  if (typeof window === "undefined") {
    return inMemoryMockMode ?? import.meta.env.VITE_USE_MOCK_API === "true";
  }
  try {
    const stored = window.localStorage.getItem(MOCK_MODE_STORAGE_KEY);
    if (stored === "true") {
      inMemoryMockMode = true;
      return true;
    }
    if (stored === "false") {
      inMemoryMockMode = false;
      return false;
    }
  } catch {
    // Fall back to in-memory preference when localStorage is blocked.
    if (inMemoryMockMode !== null) {
      return inMemoryMockMode;
    }
  }
  return inMemoryMockMode ?? import.meta.env.VITE_USE_MOCK_API === "true";
}

export function setMockModeEnabled(enabled: boolean): void {
  inMemoryMockMode = enabled;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(MOCK_MODE_STORAGE_KEY, enabled ? "true" : "false");
    } catch {
      // Preserve inMemoryMockMode when storage write is denied.
    }
  }
}

function shouldUseMock(options?: RequestModeOptions): boolean {
  return options?.mockMode ?? isMockModeEnabled();
}

async function requestJson<T>(
  path: string,
  options: {
    method?: "GET" | "POST";
    token?: string;
    body?: unknown;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (options.token) {
    headers["X-Learner-Token"] = options.token;
  }
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });

  if (!response.ok) {
    let detail = `Request failed with status ${response.status}`;
    let code: string | undefined;
    try {
      const payload = (await response.json()) as {
        detail?: unknown;
        code?: unknown;
      };
      if (typeof payload.detail === "string" && payload.detail.trim().length > 0) {
        detail = payload.detail;
      } else if (Array.isArray(payload.detail) && payload.detail.length > 0) {
        const messages = payload.detail
          .map((item: unknown) => {
            if (typeof item === "string") return item;
            if (typeof item === "object" && item !== null) {
              const entry = item as { loc?: unknown; msg?: unknown };
              const msg = typeof entry.msg === "string" ? entry.msg : "";
              const loc = Array.isArray(entry.loc)
                ? entry.loc.filter((part) => typeof part === "string" || typeof part === "number").join(".")
                : "";
              if (loc && msg) return `${loc}: ${msg}`;
              if (msg) return msg;
            }
            return "";
          })
          .filter((text) => text.length > 0);
        if (messages.length > 0) {
          detail = messages.join("; ");
        }
      }
      if (typeof payload.code === "string") {
        code = payload.code;
      }
    } catch {
      // Keep default HTTP status message when error body is not JSON.
    }
    throw new ApiError(response.status, detail, code);
  }

  return (await response.json()) as T;
}

export async function fetchHealth(
  signal?: AbortSignal,
  options?: RequestModeOptions,
): Promise<HealthResponse> {
  if (shouldUseMock(options)) {
    return mockApi.fetchHealth();
  }
  return requestJson<HealthResponse>("/health", { signal });
}

export async function fetchCourse(
  slug: string,
  signal?: AbortSignal,
  options?: RequestModeOptions,
): Promise<CourseMetadata> {
  if (shouldUseMock(options)) {
    return mockApi.fetchCourse();
  }
  return requestJson<CourseMetadata>(`/courses/${encodeURIComponent(slug)}`, { signal });
}

export async function fetchCourseGraph(
  slug: string,
  signal?: AbortSignal,
  options?: RequestModeOptions,
): Promise<CourseGraphResponse> {
  if (shouldUseMock(options)) {
    return mockApi.fetchCourseGraph();
  }
  return requestJson<CourseGraphResponse>(`/courses/${encodeURIComponent(slug)}/graph`, { signal });
}

export async function createLearner(
  payload: CreateLearnerRequest,
  signal?: AbortSignal,
  options?: RequestModeOptions,
): Promise<CreateLearnerResponse> {
  if (shouldUseMock(options)) {
    return mockApi.createLearner(payload);
  }
  return requestJson<CreateLearnerResponse>("/learners", {
    method: "POST",
    body: payload,
    signal,
  });
}

export async function fetchLearnerProfile(
  learnerId: string,
  token: string,
  signal?: AbortSignal,
  options?: RequestModeOptions,
): Promise<LearnerProfile> {
  if (shouldUseMock(options)) {
    return mockApi.fetchProfile(learnerId, token);
  }
  return requestJson<LearnerProfile>(`/learners/${encodeURIComponent(learnerId)}/profile`, {
    token,
    signal,
  });
}

export async function fetchDiagnosticQuestions(
  learnerId: string,
  token: string,
  mode: DiagnosticMode,
  signal?: AbortSignal,
  options?: RequestModeOptions,
): Promise<DiagnosticQuestionsResponse> {
  if (shouldUseMock(options)) {
    return mockApi.fetchDiagnosticQuestions(mode);
  }
  return requestJson<DiagnosticQuestionsResponse>(
    `/learners/${encodeURIComponent(learnerId)}/diagnostic?mode=${encodeURIComponent(mode)}`,
    { token, signal },
  );
}

export async function submitDiagnostic(
  learnerId: string,
  token: string,
  payload: DiagnosticSubmitRequest,
  signal?: AbortSignal,
  options?: RequestModeOptions,
): Promise<DiagnosticSubmitResponse> {
  if (shouldUseMock(options)) {
    return mockApi.submitDiagnostic(learnerId, token, payload);
  }
  return requestJson<DiagnosticSubmitResponse>(
    `/learners/${encodeURIComponent(learnerId)}/diagnostic`,
    {
      method: "POST",
      token,
      body: payload,
      signal,
    },
  );
}

export async function fetchNextPractice(
  learnerId: string,
  token: string,
  conceptSlug: string,
  mode: PracticeMode,
  signal?: AbortSignal,
  options?: RequestModeOptions,
): Promise<PracticeNextResponse> {
  if (shouldUseMock(options)) {
    return mockApi.fetchNextPractice(learnerId, token, conceptSlug, mode);
  }
  const params = new URLSearchParams({
    concept_slug: conceptSlug,
    mode,
  });
  return requestJson<PracticeNextResponse>(
    `/learners/${encodeURIComponent(learnerId)}/practice/next?${params.toString()}`,
    { token, signal },
  );
}

export async function submitPracticeAnswer(
  learnerId: string,
  token: string,
  payload: AssessAnswerRequest,
  signal?: AbortSignal,
  options?: RequestModeOptions,
): Promise<AssessAnswerResponse> {
  if (shouldUseMock(options)) {
    return mockApi.submitPracticeAnswer(learnerId, token, payload);
  }
  return requestJson<AssessAnswerResponse>(
    `/learners/${encodeURIComponent(learnerId)}/assess/answer`,
    {
      method: "POST",
      token,
      body: payload,
      signal,
    },
  );
}

export async function fetchLearnPath(
  learnerId: string,
  token: string,
  signal?: AbortSignal,
  options?: RequestModeOptions,
): Promise<LearnPathResponse> {
  if (shouldUseMock(options)) {
    return mockApi.fetchLearnPath(learnerId, token);
  }
  return requestJson<LearnPathResponse>(`/learners/${encodeURIComponent(learnerId)}/learnpath`, {
    token,
    signal,
  });
}

export async function fetchProgress(
  learnerId: string,
  token: string,
  signal?: AbortSignal,
  options?: RequestModeOptions,
): Promise<ProgressResponse> {
  if (shouldUseMock(options)) {
    return mockApi.fetchProgress(learnerId, token);
  }
  return requestJson<ProgressResponse>(`/learners/${encodeURIComponent(learnerId)}/progress`, {
    token,
    signal,
  });
}
