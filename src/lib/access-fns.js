import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAccess } from "@/lib/access-middleware";
import { serviceClient } from "@/lib/entities.server";
import {
  assertNotLocked,
  clearFailures,
  clientKey,
  endAllSessions,
  endPersonSessions,
  endSession,
  hasPassword,
  hashPasscode,
  normalizeAutoLockSeconds,
  recordFailure,
  setupKeyConfigured,
  setupKeyProblem,
  startSession,
  verifyPasscode,
} from "@/lib/security.server";

const arr = (res) => (Array.isArray(res) ? res : res?.items ?? []);
const svc = () => serviceClient;

const Passcode = z.string().regex(/^\d{6,}$/, "The password needs at least 6 numbers.");

const publicPerson = (person) => ({
  id: person.id,
  name: person.name || "",
  role: person.role || "partner",
  can_view_reports: Boolean(person.can_view_reports),
});

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

async function readAutoLockSeconds() {
  try {
    const page = await svc().entities.Settings.list({ sort: "-created_date", limit: 1 });
    const settings = arr(page)[0];
    return normalizeAutoLockSeconds(settings?.auto_lock_seconds);
  } catch {
    return normalizeAutoLockSeconds(undefined);
  }
}

async function checkSetupKey(setupKey) {
  const key = await clientKey("setup");
  await assertNotLocked(key);
  const problem = await setupKeyProblem(setupKey);
  if (problem) {
    await recordFailure(key);
    throw fail(problem, 403);
  }
  await clearFailures(key);
}

// Does any password already belong to someone else?
async function passwordTaken(people, passcode, exceptId) {
  for (const person of people) {
    if (person.id === exceptId) continue;
    if (await verifyPasscode(person, passcode)) return true;
  }
  return false;
}

export const getAccessState = createServerFn({ method: "GET" }).handler(async () => {
  const people = arr(await svc().entities.AccessPerson.list({ limit: 5 }));
  return {
    hasPeople: people.length > 0,
    setupKeyConfigured: setupKeyConfigured(),
    // Branding is fixed to MidMo Sneakers; any leftover DB values are ignored.
    shop_name: "MidMo Sneakers",
    shop_tagline: "Buy, Sell, Trade",
    shop_logo: "",
    accent_color: "",
  };
});

export const setupOwner = createServerFn({ method: "POST" })
  .validator(z.object({ name: z.string().min(1), passcode: Passcode, setup_key: z.string().optional() }))
  .handler(async ({ data }) => {
    const client = svc();
    const existing = arr(await client.entities.AccessPerson.list({ limit: 1 }));
    if (existing.length > 0) throw new Error("This app already has an owner.");
    await checkSetupKey(data.setup_key);

    const person = await client.entities.AccessPerson.create({
      name: data.name.trim(),
      passcode_hash: await hashPasscode(data.passcode),
      passcode: "",
      role: "owner",
      can_view_reports: true,
      active: true,
    });
    await startSession(person.id);

    return { person: publicPerson(person), auto_lock_seconds: await readAutoLockSeconds() };
  });

export const unlockWithPasscode = createServerFn({ method: "POST" })
  .validator(z.object({ passcode: z.string().min(1) }))
  .handler(async ({ data }) => {
    const client = svc();
    const passcode = data.passcode.trim();
    const attemptKey = await clientKey("unlock");
    await assertNotLocked(attemptKey);
    const people = arr(await client.entities.AccessPerson.list({ limit: 300 }));

    let match = null;
    for (const person of people) {
      const result = await verifyPasscode(person, passcode);
      if (result) {
        match = person;
        if (result === "legacy") {
          // Upgrade older records to the salted hash on first use.
          await client.entities.AccessPerson.update(person.id, {
            passcode_hash: await hashPasscode(passcode),
            passcode: "",
          });
        }
        break;
      }
    }

    if (!match || match.active === false) {
      await recordFailure(attemptKey);
      throw fail("That password isn't right.", 403);
    }
    await clearFailures(attemptKey);
    await startSession(match.id);

    return { person: publicPerson(match), auto_lock_seconds: await readAutoLockSeconds() };
  });

// Lost owner password: the setup key lets the owner choose a new one. Every
// session is signed out, then the owner is signed in with the new password.
export const recoverOwner = createServerFn({ method: "POST" })
  .validator(z.object({ setup_key: z.string().optional(), passcode: Passcode }))
  .handler(async ({ data }) => {
    const client = svc();
    const people = arr(await client.entities.AccessPerson.list({ sort: "created_date", limit: 300 }));
    const owner = people.find((person) => person.role === "owner");
    if (!owner) throw new Error("This app has no owner yet.");
    await checkSetupKey(data.setup_key);

    if (await passwordTaken(people, data.passcode, owner.id)) {
      throw new Error("Someone already uses that password. Pick another.");
    }
    await client.entities.AccessPerson.update(owner.id, {
      passcode_hash: await hashPasscode(data.passcode),
      passcode: "",
      active: true,
    });
    await endAllSessions();
    await startSession(owner.id);
    return { person: publicPerson({ ...owner, active: true }), auto_lock_seconds: await readAutoLockSeconds() };
  });

export const lockApp = createServerFn({ method: "POST" }).handler(async () => {
  await endSession();
  return { ok: true };
});

export const getSession = createServerFn({ method: "GET" })
  .middleware([requireAccess])
  .handler(async ({ context }) => ({
    person: publicPerson(context.person),
    auto_lock_seconds: await readAutoLockSeconds(),
  }));

export const getPeople = createServerFn({ method: "GET" })
  .middleware([requireAccess])
  .handler(async ({ context }) => {
    if (!context.user.can_manage_team) throw fail("Only the owner can view the team list.", 403);
    const people = arr(await svc().entities.AccessPerson.list({ sort: "created_date", limit: 200 }));
    return people.map((person) => ({
      ...publicPerson(person),
      active: person.active !== false,
      has_password: hasPassword(person),
    }));
  });

export const savePerson = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(
    z.object({
      id: z.string().optional(),
      name: z.string().min(1),
      passcode: Passcode,
      can_view_reports: z.boolean().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    if (!context.user.can_manage_team) throw fail("Only the owner can add people.", 403);
    const client = svc();
    const people = arr(await client.entities.AccessPerson.list({ limit: 300 }));
    if (await passwordTaken(people, data.passcode, data.id)) {
      throw new Error("Someone already uses that password. Pick another.");
    }

    const body = {
      name: data.name.trim(),
      passcode_hash: await hashPasscode(data.passcode),
      passcode: "",
      can_view_reports: Boolean(data.can_view_reports),
    };

    if (data.id) {
      const updated = await client.entities.AccessPerson.update(data.id, body);
      await endPersonSessions(data.id);
      return publicPerson(updated);
    }

    const created = await client.entities.AccessPerson.create({
      ...body,
      role: "partner",
      active: true,
    });
    return publicPerson(created);
  });

export const changePasscode = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(z.object({ id: z.string(), passcode: Passcode }))
  .handler(async ({ data, context }) => {
    if (!context.user.can_manage_team) throw fail("Only the owner can change passwords.", 403);
    const client = svc();
    const people = arr(await client.entities.AccessPerson.list({ limit: 300 }));
    if (await passwordTaken(people, data.passcode, data.id)) {
      throw new Error("Someone already uses that password. Pick another.");
    }
    await client.entities.AccessPerson.update(data.id, { passcode_hash: await hashPasscode(data.passcode), passcode: "" });
    // The old password stops working right away, including on devices already open.
    await endPersonSessions(data.id, { exceptSessionId: data.id === context.person.id ? context.session?.id : undefined });
    return { ok: true };
  });

export const transferOwnership = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    if (!context.user.can_manage_team) throw fail("Only the owner can transfer ownership.", 403);
    if (data.id === context.person.id) throw new Error("You already own this app.");
    const client = svc();
    const target = await client.entities.AccessPerson.get(data.id).catch(() => null);
    if (!target) throw new Error("That person is no longer on the list.");

    // The new owner first, so the app is never left without one.
    await client.entities.AccessPerson.update(data.id, { role: "owner", can_view_reports: true, active: true });
    await client.entities.AccessPerson.update(context.person.id, { role: "partner" });
    return { ok: true, name: target.name || "" };
  });

export const removePerson = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    if (!context.user.can_manage_team) throw fail("Only the owner can remove people.", 403);
    if (data.id === context.person.id) throw new Error("You can't remove yourself.");
    const target = await svc().entities.AccessPerson.get(data.id).catch(() => null);
    if (target?.role === "owner") throw new Error("The owner can't be removed. Transfer ownership first.");
    await svc().entities.AccessPerson.delete(data.id);
    await endPersonSessions(data.id);
    return { ok: true };
  });
