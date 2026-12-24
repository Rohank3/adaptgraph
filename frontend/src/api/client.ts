export interface HealthResponse {
  status: "ok";
  version: string;
  llm_provider: "none" | "gemini" | "openai";
  database: "sqlite" | "postgres" | "configured";
}

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const response = await fetch(`${API_BASE}/health`, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });
  if (!response.ok) {
    throw new Error(`Health check failed with status ${response.status}`);
  }
  return (await response.json()) as HealthResponse;
}
