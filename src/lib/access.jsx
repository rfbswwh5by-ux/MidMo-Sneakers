import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { getSession, lockApp } from "@/lib/access-fns";

// Sign-in lives in an HttpOnly session cookie set by the server, paired with a
// per-launch sessionStorage flag so closing the app (including an iPhone Home
// Screen PWA) or switching away past the auto-lock window always requires the
// password again with zero flash of private data.
const SESSION_UNLOCK_KEY = "midmo_unlocked_session_v1";
const DEFAULT_AUTO_LOCK_SECONDS = 15;
const VALID_AUTO_LOCK = [0, 15, 60, 300];

const normalizeAutoLock = (val) => {
  const n = Number(val);
  return VALID_AUTO_LOCK.includes(n) ? n : DEFAULT_AUTO_LOCK_SECONDS;
};

function hasLaunchUnlockFlag() {
  try {
    return typeof window !== "undefined" && window.sessionStorage.getItem(SESSION_UNLOCK_KEY) === "1";
  } catch {
    return false;
  }
}

function setLaunchUnlockFlag(active) {
  try {
    if (typeof window === "undefined") return;
    if (active) window.sessionStorage.setItem(SESSION_UNLOCK_KEY, "1");
    else window.sessionStorage.removeItem(SESSION_UNLOCK_KEY);
  } catch {
    // ignore storage errors in private contexts
  }
}

const AccessContext = createContext(null);

export function AccessProvider({ children }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [person, setPerson] = useState(null);
  const [autoLockSeconds, setAutoLockSecondsState] = useState(DEFAULT_AUTO_LOCK_SECONDS);
  const [checking, setChecking] = useState(true);
  const hiddenAtRef = useRef(null);
  const hiddenTimerRef = useRef(null);

  const lockNow = useCallback(async () => {
    if (hiddenTimerRef.current) {
      clearTimeout(hiddenTimerRef.current);
      hiddenTimerRef.current = null;
    }
    hiddenAtRef.current = null;
    setLaunchUnlockFlag(false);
    setPerson(null);
    queryClient.clear();
    await lockApp().catch(() => null);
  }, [queryClient]);

  // On fresh app launch / cold open, require PIN if this tab/PWA session hasn't
  // explicitly unlocked yet — even if iOS kept a session cookie alive briefly.
  useEffect(() => {
    let live = true;

    if (!hasLaunchUnlockFlag()) {
      queryClient.clear();
      lockApp()
        .catch(() => null)
        .finally(() => {
          if (live) {
            setPerson(null);
            setChecking(false);
          }
        });
      return () => {
        live = false;
      };
    }

    const load = (attempt = 0) =>
      getSession()
        .then((res) => {
          if (!live) return;
          setPerson(res.person);
          setAutoLockSecondsState(normalizeAutoLock(res.auto_lock_seconds));
        })
        .catch((err) => {
          if (!live) return;
          const status = err?.status ?? err?.response?.status;
          if (status === 401 || status === 403) {
            setLaunchUnlockFlag(false);
            setPerson(null);
            queryClient.clear();
            return;
          }
          if (attempt === 0) return new Promise((resolve) => setTimeout(resolve, 800)).then(() => load(1));
          return undefined;
        });

    load().finally(() => {
      if (live) setChecking(false);
    });
    return () => {
      live = false;
    };
  }, [queryClient]);

  // Lock when leaving the app past the auto-lock window, or on bfcache restore.
  useEffect(() => {
    if (!person) return undefined;

    const clearTimer = () => {
      if (hiddenTimerRef.current) {
        clearTimeout(hiddenTimerRef.current);
        hiddenTimerRef.current = null;
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        hiddenAtRef.current = Date.now();
        clearTimer();
        if (autoLockSeconds > 0) {
          hiddenTimerRef.current = setTimeout(() => {
            lockNow();
          }, autoLockSeconds * 1000);
        }
      } else if (document.visibilityState === "visible") {
        clearTimer();
        if (hiddenAtRef.current != null && autoLockSeconds > 0) {
          const elapsed = Date.now() - hiddenAtRef.current;
          if (elapsed >= autoLockSeconds * 1000) {
            lockNow();
            return;
          }
        }
        hiddenAtRef.current = null;
      }
    };

    const onPageHide = (event) => {
      hiddenAtRef.current = Date.now();
      if (event.persisted) {
        // Page is entering bfcache; clear sensitive state immediately.
        lockNow();
      }
    };

    const onPageShow = (event) => {
      if (event.persisted) {
        lockNow();
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);

    return () => {
      clearTimer();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [person, autoLockSeconds, lockNow]);

  const value = useMemo(() => {
    const isOwner = person?.role === "owner";
    return {
      person,
      checking,
      autoLockSeconds,
      setAutoLockSeconds: (seconds) => setAutoLockSecondsState(normalizeAutoLock(seconds)),
      profile: {
        isOwner,
        canViewFinancials: isOwner || Boolean(person?.can_view_reports),
        canManageTeam: isOwner,
      },
      unlock: (_token, nextPerson, nextAutoLockSeconds) => {
        setLaunchUnlockFlag(true);
        if (nextAutoLockSeconds !== undefined) {
          setAutoLockSecondsState(normalizeAutoLock(nextAutoLockSeconds));
        }
        setPerson(nextPerson);
        queryClient.clear();
        router.invalidate();
      },
      refresh: async () => {
        const res = await getSession();
        setPerson(res.person);
        setAutoLockSecondsState(normalizeAutoLock(res.auto_lock_seconds));
        return res.person;
      },
      lock: lockNow,
    };
  }, [person, checking, autoLockSeconds, queryClient, router, lockNow]);

  return <AccessContext.Provider value={value}>{children}</AccessContext.Provider>;
}

export function useAccess() {
  const ctx = useContext(AccessContext);
  if (!ctx) throw new Error("useAccess must be used inside AccessProvider");
  return ctx;
}
