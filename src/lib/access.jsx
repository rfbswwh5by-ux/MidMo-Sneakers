import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { getSession, lockApp } from "@/lib/access-fns";

// Sign-in lives in an HttpOnly session cookie set by the server, so the browser
// keeps no token. Only the explicit "Lock app" action ends it early.

const AccessContext = createContext(null);

export function AccessProvider({ children }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [person, setPerson] = useState(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let live = true;
    const load = (attempt = 0) =>
      getSession()
        .then((res) => {
          if (live) setPerson(res.person);
        })
        .catch((err) => {
          if (!live) return;
          const status = err?.status ?? err?.response?.status;
          // Only a rejected session signs someone out. A busy or rate-limited server
          // must never kick a signed-in person back to the lock screen.
          if (status === 401 || status === 403) {
            setPerson(null);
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
  }, []);

  const value = useMemo(() => {
    const isOwner = person?.role === "owner";
    return {
      person,
      checking,
      profile: {
        isOwner,
        canViewFinancials: isOwner || Boolean(person?.can_view_reports),
        canManageTeam: isOwner,
      },
      unlock: (_token, nextPerson) => {
        setPerson(nextPerson);
        queryClient.clear();
        router.invalidate();
      },
      refresh: async () => {
        const res = await getSession();
        setPerson(res.person);
        return res.person;
      },
      lock: async () => {
        await lockApp().catch(() => null);
        setPerson(null);
        queryClient.clear();
      },
    };
  }, [person, checking, queryClient, router]);

  return <AccessContext.Provider value={value}>{children}</AccessContext.Provider>;
}

export function useAccess() {
  const ctx = useContext(AccessContext);
  if (!ctx) throw new Error("useAccess must be used inside AccessProvider");
  return ctx;
}
