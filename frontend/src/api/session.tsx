import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  fetchHealth,
  isMockModeEnabled,
  setMockModeEnabled,
} from "./client";
import { SessionContext } from "./sessionContext";
import type { HealthResponse, StoredLearnerSession } from "./types";

const SESSIONS_STORAGE_KEY = "adaptgraph.learner_sessions";
const ACTIVE_LEARNER_KEY = "adaptgraph.active_learner_id";

function readStoredSessions(): StoredLearnerSession[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(SESSIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is StoredLearnerSession =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as StoredLearnerSession).learner_id === "string" &&
        typeof (item as StoredLearnerSession).name === "string" &&
        typeof (item as StoredLearnerSession).session_token === "string",
    );
  } catch {
    return [];
  }
}

function writeStoredSessions(sessions: StoredLearnerSession[]): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
}

function readActiveLearnerId(sessions: StoredLearnerSession[]): string | null {
  if (typeof window === "undefined") return null;
  const saved = window.localStorage.getItem(ACTIVE_LEARNER_KEY);
  if (saved && sessions.some((s) => s.learner_id === saved)) {
    return saved;
  }
  return sessions[0]?.learner_id ?? null;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [sessions, setSessions] = useState<StoredLearnerSession[]>(() => readStoredSessions());
  const [activeId, setActiveId] = useState<string | null>(() =>
    readActiveLearnerId(readStoredSessions()),
  );
  const [mockMode, setMockMode] = useState<boolean>(() => isMockModeEnabled());
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState<boolean>(true);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [healthNonce, setHealthNonce] = useState<number>(0);

  const refreshHealth = useCallback(() => {
    setHealthLoading(true);
    setHealthNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchHealth(controller.signal)
      .then((data) => {
        setHealth(data);
        setHealthError(null);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setHealth(null);
        setHealthError(err instanceof Error ? err.message : "Backend API unreachable");
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setHealthLoading(false);
        }
      });
    return () => controller.abort();
  }, [mockMode, healthNonce]);

  const addSession = useCallback((session: StoredLearnerSession) => {
    setSessions((prev) => {
      const filtered = prev.filter((item) => item.learner_id !== session.learner_id);
      const next = [session, ...filtered];
      writeStoredSessions(next);
      return next;
    });
    setActiveId(session.learner_id);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(ACTIVE_LEARNER_KEY, session.learner_id);
    }
  }, []);

  const selectSession = useCallback((learnerId: string) => {
    setActiveId(learnerId);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(ACTIVE_LEARNER_KEY, learnerId);
    }
  }, []);

  const removeSession = useCallback((learnerId: string) => {
    setSessions((prev) => {
      const next = prev.filter((item) => item.learner_id !== learnerId);
      writeStoredSessions(next);
      setActiveId((current) => {
        const nextActive = current === learnerId ? (next[0]?.learner_id ?? null) : current;
        if (typeof window !== "undefined") {
          if (nextActive) {
            window.localStorage.setItem(ACTIVE_LEARNER_KEY, nextActive);
          } else {
            window.localStorage.removeItem(ACTIVE_LEARNER_KEY);
          }
        }
        return nextActive;
      });
      return next;
    });
  }, []);

  const toggleMockMode = useCallback((enabled: boolean) => {
    setMockModeEnabled(enabled);
    setMockMode(enabled);
    setHealthLoading(true);
  }, []);

  const activeSession = sessions.find((s) => s.learner_id === activeId) ?? null;

  return (
    <SessionContext.Provider
      value={{
        sessions,
        activeSession,
        addSession,
        selectSession,
        removeSession,
        mockMode,
        toggleMockMode,
        health,
        healthLoading,
        healthError,
        refreshHealth,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}
