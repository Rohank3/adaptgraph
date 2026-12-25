import { createContext, useContext } from "react";
import type { HealthResponse, StoredLearnerSession } from "./types";

export interface SessionContextValue {
  sessions: StoredLearnerSession[];
  activeSession: StoredLearnerSession | null;
  addSession: (session: StoredLearnerSession) => void;
  saveSession: (session: StoredLearnerSession, options?: { activate?: boolean }) => void;
  selectSession: (learnerId: string) => void;
  removeSession: (learnerId: string) => void;
  mockMode: boolean;
  toggleMockMode: (enabled: boolean) => void;
  health: HealthResponse | null;
  healthLoading: boolean;
  healthError: string | null;
  refreshHealth: () => void;
}

export const SessionContext = createContext<SessionContextValue | null>(null);

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error("useSession must be used inside SessionProvider");
  }
  return ctx;
}
