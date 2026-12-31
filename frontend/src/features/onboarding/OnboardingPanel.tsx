import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ApiError, createLearner } from "../../api/client";
import { useSession } from "../../api/sessionContext";
import type { StoredLearnerSession } from "../../api/types";

interface OnboardingPanelProps {
  onCreated?: (session: StoredLearnerSession) => void;
  onStartDiagnostic?: () => void;
}

interface FieldErrors {
  name?: string;
  email?: string;
  targetDate?: string;
}

function getLocalTodayIso(): string {
  const now = new Date();
  const year = String(now.getFullYear());
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function validateTargetDate(value: string, todayIso: string): string | undefined {
  if (!value) {
    return undefined;
  }
  if (value < todayIso) {
    return "Choose today or a future date.";
  }
  return undefined;
}

function validateName(value: string): string | undefined {
  if (value.trim().length < 2) {
    return "Enter your name (at least 2 characters).";
  }
  return undefined;
}

function validateEmail(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) {
    return "Enter an email address.";
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return "Enter an email address in the format you@example.edu.";
  }
  return undefined;
}

export function OnboardingPanel({ onCreated, onStartDiagnostic }: OnboardingPanelProps) {
  const { sessions, activeSession, saveSession, selectSession, removeSession, mockMode } =
    useSession();

  const headingId = useId();
  const nameId = useId();
  const nameHintId = useId();
  const nameErrorId = useId();
  const emailId = useId();
  const emailHintId = useId();
  const emailErrorId = useId();
  const dateId = useId();
  const dateHintId = useId();
  const dateErrorId = useId();

  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const dateRef = useRef<HTMLInputElement>(null);
  const isMountedRef = useRef<boolean>(true);
  const mockModeRef = useRef<boolean>(mockMode);
  mockModeRef.current = mockMode;
  const todayIso = getLocalTodayIso();

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [touched, setTouched] = useState<{ name: boolean; email: boolean; targetDate: boolean }>({
    name: false,
    email: false,
    targetDate: false,
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleNameBlur = () => {
    setTouched((prev) => ({ ...prev, name: true }));
    setErrors((prev) => ({ ...prev, name: validateName(name) }));
  };

  const handleEmailBlur = () => {
    setTouched((prev) => ({ ...prev, email: true }));
    setErrors((prev) => ({ ...prev, email: validateEmail(email) }));
  };

  const handleDateBlur = () => {
    setTouched((prev) => ({ ...prev, targetDate: true }));
    setErrors((prev) => ({ ...prev, targetDate: validateTargetDate(targetDate, todayIso) }));
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmitError(null);

    const nextErrors: FieldErrors = {
      name: validateName(name),
      email: validateEmail(email),
      targetDate: validateTargetDate(targetDate, todayIso),
    };
    setTouched({ name: true, email: true, targetDate: true });
    setErrors(nextErrors);

    if (nextErrors.name) {
      nameRef.current?.focus();
      return;
    }
    if (nextErrors.email) {
      emailRef.current?.focus();
      return;
    }
    if (nextErrors.targetDate) {
      dateRef.current?.focus();
      return;
    }

    const requestMockMode = mockMode;
    const trimmedEmail = email.trim();
    setSubmitting(true);
    try {
      const response = await createLearner(
        {
          name: name.trim(),
          email: trimmedEmail,
          course_slug: "ds",
          target_date: targetDate ? targetDate : null,
        },
        undefined,
        { mockMode: requestMockMode },
      );
      const session: StoredLearnerSession = {
        learner_id: response.learner_id,
        name: response.name,
        email: trimmedEmail,
        course_slug: response.course_slug,
        target_date: response.target_date,
        session_token: response.session_token,
        created_at: new Date().toISOString(),
        backend_mode: requestMockMode ? "mock" : "live",
      };
      const shouldActivate = isMountedRef.current && mockModeRef.current === requestMockMode;
      saveSession(session, { activate: shouldActivate });
      if (!isMountedRef.current) {
        return;
      }
      setName("");
      setEmail("");
      setTargetDate("");
      setTouched({ name: false, email: false, targetDate: false });
      setErrors({});
      if (shouldActivate) {
        onCreated?.(session);
      }
    } catch (err: unknown) {
      if (!isMountedRef.current) {
        return;
      }
      if (err instanceof ApiError) {
        setSubmitError(err.detail);
      } else {
        setSubmitError(err instanceof Error ? err.message : "Could not create learner profile.");
      }
    } finally {
      if (isMountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  const showNameError = Boolean(touched.name && errors.name);
  const showEmailError = Boolean(touched.email && errors.email);
  const showDateError = Boolean(touched.targetDate && errors.targetDate);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
      <section
        aria-labelledby={headingId}
        className="rounded-lg border border-slate-200 bg-white p-6 shadow-xs lg:col-span-3"
      >
        <h2 id={headingId} className="text-lg font-semibold text-slate-900">
          Create Learner Profile
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Passwordless local session for Data Structures (<span className="font-mono">ds</span>).
          Your browser stores the session token so you can switch profiles anytime.
        </p>
        {mockMode ? (
          <p className="mt-2 rounded border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-900">
            Mock API preview mode: profiles and mastery progress stay in browser storage and are
            kept separate from live backend enrollments.
          </p>
        ) : null}

        <form onSubmit={handleSubmit} noValidate aria-labelledby={headingId} className="mt-5 space-y-5">
          <div className="space-y-1">
            <label htmlFor={nameId} className="block text-sm font-medium text-slate-900">
              Full name <span aria-hidden="true">*</span>
            </label>
            <p id={nameHintId} className="text-xs text-slate-600">
              Display name for your diagnostic and learning path.
            </p>
            <input
              ref={nameRef}
              id={nameId}
              name="name"
              type="text"
              required
              maxLength={120}
              autoComplete="name"
              value={name}
              onChange={(e) => {
                const val = e.target.value;
                setName(val);
                if (errors.name) {
                  setErrors((prev) => ({ ...prev, name: validateName(val) }));
                }
              }}
              onBlur={handleNameBlur}
              aria-invalid={showNameError ? "true" : "false"}
              aria-describedby={showNameError ? `${nameHintId} ${nameErrorId}` : nameHintId}
              className="min-h-12 w-full rounded-md border border-slate-400 bg-white px-3 py-2 text-base text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 aria-[invalid=true]:border-red-600 aria-[invalid=true]:bg-red-50"
            />
            {showNameError ? (
              <p id={nameErrorId} className="text-xs font-medium text-red-700">
                {errors.name}
              </p>
            ) : null}
          </div>

          <div className="space-y-1">
            <label htmlFor={emailId} className="block text-sm font-medium text-slate-900">
              Email address <span aria-hidden="true">*</span>
            </label>
            <p id={emailHintId} className="text-xs text-slate-600">
              Format: you@example.edu (non-unique; repeated test emails are allowed).
            </p>
            <input
              ref={emailRef}
              id={emailId}
              name="email"
              type="email"
              required
              maxLength={255}
              autoComplete="email"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              onChange={(e) => {
                const val = e.target.value;
                setEmail(val);
                if (errors.email) {
                  setErrors((prev) => ({ ...prev, email: validateEmail(val) }));
                }
              }}
              onBlur={handleEmailBlur}
              aria-invalid={showEmailError ? "true" : "false"}
              aria-describedby={showEmailError ? `${emailHintId} ${emailErrorId}` : emailHintId}
              className="min-h-12 w-full rounded-md border border-slate-400 bg-white px-3 py-2 text-base text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 aria-[invalid=true]:border-red-600 aria-[invalid=true]:bg-red-50"
            />
            {showEmailError ? (
              <p id={emailErrorId} className="text-xs font-medium text-red-700">
                {errors.email}
              </p>
            ) : null}
          </div>

          <div className="space-y-1">
            <label htmlFor={dateId} className="block text-sm font-medium text-slate-900">
              Target exam or completion date (optional)
            </label>
            <p id={dateHintId} className="text-xs text-slate-600">
              Choose today or a future date for your study plan timeline.
            </p>
            <input
              ref={dateRef}
              id={dateId}
              name="target_date"
              type="date"
              min={todayIso}
              value={targetDate}
              onChange={(e) => {
                const val = e.target.value;
                setTargetDate(val);
                if (touched.targetDate || errors.targetDate) {
                  setErrors((prev) => ({
                    ...prev,
                    targetDate: validateTargetDate(val, todayIso),
                  }));
                }
              }}
              onBlur={handleDateBlur}
              aria-invalid={showDateError ? "true" : "false"}
              aria-describedby={showDateError ? `${dateHintId} ${dateErrorId}` : dateHintId}
              className="min-h-12 w-full rounded-md border border-slate-400 bg-white px-3 py-2 text-base text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 aria-[invalid=true]:border-red-600 aria-[invalid=true]:bg-red-50"
            />
            {showDateError ? (
              <p id={dateErrorId} className="text-xs font-medium text-red-700">
                {errors.targetDate}
              </p>
            ) : null}
          </div>

          {submitError ? (
            <div role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800">
              {submitError}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={submitting}
              className="min-h-11 rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:opacity-60"
            >
              {submitting ? "Creating profile..." : "Create Learner Profile"}
            </button>
          </div>
        </form>
      </section>

      <section
        aria-label="Saved browser profiles"
        className="rounded-lg border border-slate-200 bg-white p-6 shadow-xs lg:col-span-2"
      >
        <h3 className="text-base font-semibold text-slate-900">
          Browser Profiles ({mockMode ? "Mock Preview" : "Live API"})
        </h3>
        <p className="mt-1 text-xs text-slate-600">
          Sessions created in this browser for the active backend mode. Switching updates your active{" "}
          <code className="rounded bg-slate-100 px-1 py-0.5">X-Learner-Token</code>.
        </p>

        {sessions.length === 0 ? (
          <p className="mt-4 rounded-md border border-dashed border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
            No {mockMode ? "mock preview" : "live"} profiles saved yet. Create one to run your
            diagnostic.
          </p>
        ) : (
          <ul className="mt-4 space-y-2.5">
            {sessions.map((session) => {
              const isActive = session.learner_id === activeSession?.learner_id;
              return (
                <li
                  key={session.learner_id}
                  className={`rounded-md border p-3 ${
                    isActive ? "border-slate-900 bg-slate-50" : "border-slate-200 bg-white"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">{session.name}</p>
                      <p className="truncate text-xs text-slate-600">{session.email}</p>
                      <p className="mt-1 font-mono text-[11px] text-slate-500">
                        ID: {session.learner_id.slice(0, 8)}...
                      </p>
                    </div>
                    {isActive ? (
                      <span className="shrink-0 rounded bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-white">
                        Active
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {!isActive ? (
                      <button
                        type="button"
                        onClick={() => selectSession(session.learner_id)}
                        className="min-h-9 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                      >
                        Switch to profile
                      </button>
                    ) : onStartDiagnostic ? (
                      <button
                        type="button"
                        onClick={onStartDiagnostic}
                        className="min-h-9 rounded bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                      >
                        Take Diagnostic
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => removeSession(session.learner_id)}
                      aria-label={`Remove saved profile for ${session.name}`}
                      className="min-h-9 rounded border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:border-red-300 hover:bg-red-50 hover:text-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                    >
                      Remove
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
