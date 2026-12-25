import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  fetchHealth,
  isMockModeEnabled,
  MOCK_MODE_STORAGE_KEY,
  setMockModeEnabled,
} from "./client";
import { SessionContext } from "./sessionContext";
import type { HealthResponse, StoredLearnerSession } from "./types";

const SESSIONS_STORAGE_KEY = "adaptgraph.learner_sessions";
const ACTIVE_LEARNER_KEY_PREFIX = "adaptgraph.active_learner_id";
const LEGACY_ACTIVE_LEARNER_KEY = "adaptgraph.active_learner_id";

type BackendMode = "live" | "mock";

function modeOfSession(session: StoredLearnerSession): BackendMode {
  return session.backend_mode === "mock" ? "mock" : "live";
}

function activeKeyForMode(mode: BackendMode): string {
  return `${ACTIVE_LEARNER_KEY_PREFIX}.${mode}`;
}

function safeGetItem(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetItem(key: string, value: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeRemoveItem(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage access errors.
  }
}

function readStoredSessions(): StoredLearnerSession[] {
  const raw = safeGetItem(SESSIONS_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is StoredLearnerSession =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as StoredLearnerSession).learner_id === "string" &&
          typeof (item as StoredLearnerSession).name === "string" &&
          typeof (item as StoredLearnerSession).session_token === "string",
      )
      .map((item) => ({
        ...item,
        backend_mode: modeOfSession(item),
      }));
  } catch {
    return [];
  }
}

function writeStoredSessions(sessions: StoredLearnerSession[]): void {
  safeSetItem(SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
}

function readActiveLearnerId(sessions: StoredLearnerSession[], mode: BackendMode): string | null {
  const scopedSessions = sessions.filter((s) => modeOfSession(s) === mode);
  const modeSaved = safeGetItem(activeKeyForMode(mode));
  if (modeSaved && scopedSessions.some((s) => s.learner_id === modeSaved)) {
    return modeSaved;
  }
  if (mode === "live") {
    const legacySaved = safeGetItem(LEGACY_ACTIVE_LEARNER_KEY);
    if (legacySaved && scopedSessions.some((s) => s.learner_id === legacySaved)) {
      return legacySaved;
    }
  }
  return scopedSessions[0]?.learner_id ?? null;
}

function readInitialActiveIds(sessions: StoredLearnerSession[]): Record<BackendMode, string | null> {
  return {
    live: readActiveLearnerId(sessions, "live"),
    mock: readActiveLearnerId(sessions, "mock"),
  };
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [allSessions, setAllSessions] = useState<StoredLearnerSession[]>(() => readStoredSessions());
  const allSessionsRef = useRef<StoredLearnerSession[]>(allSessions);
  allSessionsRef.current = allSessions;

  const [mockMode, setMockMode] = useState<boolean>(() => isMockModeEnabled());
  const [activeIds, setActiveIds] = useState<Record<BackendMode, string | null>>(() =>
    readInitialActiveIds(readStoredSessions()),
  );
  const activeIdsRef = useRef<Record<BackendMode, string | null>>(activeIds);
  activeIdsRef.current = activeIds;
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState<boolean>(true);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [healthNonce, setHealthNonce] = useState<number>(0);

  const currentMode: BackendMode = mockMode ? "mock" : "live";

  const refreshHealth = useCallback(() => {
    setHealthLoading(true);
    setHealthNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === SESSIONS_STORAGE_KEY) {
        const latest = readStoredSessions();
        allSessionsRef.current = latest;
        setAllSessions(latest);
        setActiveIds(readInitialActiveIds(latest));
      } else if (
        event.key === activeKeyForMode("live") ||
        event.key === activeKeyForMode("mock") ||
        event.key === LEGACY_ACTIVE_LEARNER_KEY
      ) {
        const latest = readStoredSessions();
        setActiveIds(readInitialActiveIds(latest));
      } else if (event.key === MOCK_MODE_STORAGE_KEY) {
        setMockMode(isMockModeEnabled());
        setHealthLoading(true);
      }
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchHealth(controller.signal, { mockMode })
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

  const saveSession = useCallback(
    (session: StoredLearnerSession, options: { activate?: boolean } = {}) => {
      const shouldActivate = options.activate ?? true;
      const normalized: StoredLearnerSession = {
        ...session,
        backend_mode: session.backend_mode ?? (mockMode ? "mock" : "live"),
      };
      const sessionMode = modeOfSession(normalized);

      const latestStored =
        safeGetItem(SESSIONS_STORAGE_KEY) !== null ? readStoredSessions() : allSessionsRef.current;
      const filtered = latestStored.filter((item) => item.learner_id !== normalized.learner_id);
      const next = [normalized, ...filtered];
      writeStoredSessions(next);
      allSessionsRef.current = next;
      setAllSessions(next);

      if (shouldActivate) {
        safeSetItem(activeKeyForMode(sessionMode), normalized.learner_id);
        const nextIds = { ...activeIdsRef.current, [sessionMode]: normalized.learner_id };
        activeIdsRef.current = nextIds;
        setActiveIds(nextIds);
      }
    },
    [mockMode],
  );

  const addSession = useCallback(
    (session: StoredLearnerSession) => {
      saveSession(session, { activate: true });
    },
    [saveSession],
  );

  const selectSession = useCallback(
    (learnerId: string) => {
      const target = allSessionsRef.current.find((s) => s.learner_id === learnerId);
      const targetMode = target ? modeOfSession(target) : currentMode;
      safeSetItem(activeKeyForMode(targetMode), learnerId);
      const nextIds = { ...activeIdsRef.current, [targetMode]: learnerId };
      activeIdsRef.current = nextIds;
      setActiveIds(nextIds);
    },
    [currentMode],
  );

  const removeSession = useCallback(
    (learnerId: string) => {
      const latestStored =
        safeGetItem(SESSIONS_STORAGE_KEY) !== null ? readStoredSessions() : allSessionsRef.current;
      const removed = latestStored.find((item) => item.learner_id === learnerId);
      const removedMode: BackendMode = removed ? modeOfSession(removed) : currentMode;
      const next = latestStored.filter((item) => item.learner_id !== learnerId);
      writeStoredSessions(next);
      allSessionsRef.current = next;
      setAllSessions(next);

      if (activeIdsRef.current[removedMode] === learnerId) {
        const replacement = next.find((s) => modeOfSession(s) === removedMode)?.learner_id ?? null;
        if (replacement) {
          safeSetItem(activeKeyForMode(removedMode), replacement);
        } else {
          safeRemoveItem(activeKeyForMode(removedMode));
        }
        const nextIds = { ...activeIdsRef.current, [removedMode]: replacement };
        activeIdsRef.current = nextIds;
        setActiveIds(nextIds);
      }
    },
    [currentMode],
  );

  const toggleMockMode = useCallback((enabled: boolean) => {
    setMockModeEnabled(enabled);
    setMockMode(enabled);
    setHealthLoading(true);
  }, []);

  const scopedSessions = allSessions.filter((s) => modeOfSession(s) === currentMode);
  const activeIdForMode = activeIds[currentMode];
  const activeSession =
    scopedSessions.find((s) => s.learner_id === activeIdForMode) ?? scopedSessions[0] ?? null;

  return (
    <SessionContext.Provider
      value={{
        sessions: scopedSessions,
        activeSession,
        addSession,
        saveSession,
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
