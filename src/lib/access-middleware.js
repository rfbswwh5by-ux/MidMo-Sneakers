import { createMiddleware } from "@tanstack/react-start";
import { setResponseStatus } from "@tanstack/react-start/server";
import { serviceClient } from "@/lib/entities.server";
import { findSession, readSessionToken } from "@/lib/security.server";

// The signed-in person is identified by the HttpOnly session cookie the browser
// sends with every request; the server turns it into the same shape the app's
// server functions already expect (`context.user`).
export const requireAccess = createMiddleware({ type: "function" }).server(async ({ next }) => {
  let person = null;
  const session = await findSession(readSessionToken());

  if (session?.person_id) {
    const found = await serviceClient.entities.AccessPerson.get(session.person_id).catch(() => null);
    if (found && found.active !== false) person = found;
  }

  if (!person) {
    setResponseStatus(401);
    throw Object.assign(new Error("Locked"), { status: 401, code: "LOCKED" });
  }

  const role = person.role || "partner";
  const user = {
    id: person.id,
    full_name: person.name,
    email: person.email || "",
    role: "admin",
    staff_role: role,
    account_status: "active",
    can_view_financials: role === "owner" || Boolean(person.can_view_reports),
    can_manage_team: role === "owner",
  };

  return next({ context: { user, person, session } });
});
