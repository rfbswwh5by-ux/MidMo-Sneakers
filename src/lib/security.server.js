// Server-only security helpers: password hashing, session cookies, brute-force
// lockouts and the ADMIN_SETUP_KEY check.
import { deleteCookie, getCookie, getRequest, setCookie } from "@tanstack/react-start/server";
import { serviceClient } from "@/lib/entities.server";

const ITERATIONS = 210000;
const MAX_FAILURES = 5;
const WINDOW_MS = 10 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12h server cap; session cookie + lock-on-close end it sooner
export const AUTO_LOCK_OPTIONS = [15, 60, 300, 0];
export const DEFAULT_AUTO_LOCK_SECONDS = 15;

export function normalizeAutoLockSeconds(value) {
  const n = Number(value);
  return AUTO_LOCK_OPTIONS.includes(n) ? n : DEFAULT_AUTO_LOCK_SECONDS;
}
export const SESSION_COOKIE = "midmo_session";

const encoder = new TextEncoder();
const db = serviceClient.entities;

const toHex = (buffer) =>
  Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

function fromHex(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
  return bytes;
}

export function randomHex(bytes = 32) {
  const buffer = new Uint8Array(bytes);
  crypto.getRandomValues(buffer);
  return toHex(buffer.buffer);
}

export async function sha256Hex(value) {
  return toHex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}

function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function pbkdf2Hex(passcode, salt, iterations) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(String(passcode)), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: fromHex(salt), iterations, hash: "SHA-256" }, key, 256);
  return toHex(bits);
}

// Passwords are never stored as plain text: salted PBKDF2-SHA256.
export async function hashPasscode(passcode) {
  const salt = randomHex(16);
  const hash = await pbkdf2Hex(String(passcode).trim(), salt, ITERATIONS);
  return `pbkdf2$${ITERATIONS}$${salt}$${hash}`;
}

// Older records may carry the earlier unsalted hash ("midmo:" + password,
// SHA-256) or, for the oldest ones, the plain password. Both still open the
// app once and are upgraded to the salted hash.
async function legacyHash(passcode) {
  return sha256Hex(`midmo:${passcode}`);
}

export async function verifyPasscode(person, passcode) {
  const stored = String(person?.passcode_hash || "");
  const value = String(passcode ?? "").trim();
  if (stored.startsWith("pbkdf2$")) {
    const [, iterations, salt, hash] = stored.split("$");
    return timingSafeEqual(await pbkdf2Hex(value, salt, Number(iterations) || ITERATIONS), hash || "");
  }
  if (stored) return timingSafeEqual(await legacyHash(value), stored) ? "legacy" : false;
  if (person?.passcode) return person.passcode === value ? "legacy" : false;
  return false;
}

export const hasPassword = (person) => Boolean(person?.passcode_hash || person?.passcode);

// ---- sessions (HttpOnly cookie) ------------------------------------------

function isSecureRequest() {
  try {
    const request = getRequest();
    const proto = request.headers.get("x-forwarded-proto") || new URL(request.url).protocol.replace(":", "");
    return proto === "https";
  } catch {
    return false;
  }
}

export async function startSession(personId) {
  const token = randomHex(32);
  const expires = Date.now() + SESSION_TTL_MS;
  await db.AccessSession.create({ token_hash: await sha256Hex(token), person_id: personId, expires_at_ms: expires });
  // True session cookie (no maxAge/expires) so closing the browser or PWA drops it.
  setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureRequest(),
    path: "/",
  });
  return token;
}

export function readSessionToken() {
  try {
    return getCookie(SESSION_COOKIE) || "";
  } catch {
    return "";
  }
}

export async function findSession(token) {
  if (!token || typeof token !== "string" || token.length < 40) return null;
  const session = (await db.AccessSession.filter({ token_hash: await sha256Hex(token) }, { limit: 1 })).items[0];
  if (!session) return null;
  if (Number(session.expires_at_ms) <= Date.now()) {
    await db.AccessSession.delete(session.id).catch(() => null);
    return null;
  }
  return session;
}

export async function endSession() {
  const token = readSessionToken();
  if (token) await db.AccessSession.deleteMany({ token_hash: await sha256Hex(token) }).catch(() => null);
  try {
    deleteCookie(SESSION_COOKIE, {
      httpOnly: true,
      sameSite: "lax",
      secure: isSecureRequest(),
      path: "/",
    });
  } catch {
    // nothing to clear
  }
}

// Signs a person out everywhere (removed, deactivated, password changed by the owner).
export async function endPersonSessions(personId, { exceptSessionId } = {}) {
  const sessions = (await db.AccessSession.filter({ person_id: personId }, { limit: 500 })).items;
  const ids = sessions.filter((s) => s.id !== exceptSessionId).map((s) => s.id);
  if (ids.length) await db.AccessSession.deleteMany({ id: { $in: ids } });
}

export async function endAllSessions() {
  await db.AccessSession.deleteMany({});
}

// ---- brute-force lockouts -------------------------------------------------

export async function clientKey(scope) {
  let ip = "";
  try {
    const headers = getRequest().headers;
    ip =
      headers.get("x-forwarded-for")?.split(",")[0].trim() ||
      headers.get("x-real-ip") ||
      "";
  } catch {
    ip = "";
  }
  return `${scope}:${await sha256Hex(ip || "unknown-caller")}`;
}

function lockedError(until) {
  const minutes = Math.max(1, Math.ceil((until - Date.now()) / 60000));
  return Object.assign(
    new Error(`Too many wrong tries. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`),
    { status: 429, code: "LOCKED" },
  );
}

export async function assertNotLocked(key) {
  const row = (await db.AccessAttempt.filter({ key }, { limit: 1 })).items[0];
  if (row && Number(row.locked_until_ms) > Date.now()) throw lockedError(Number(row.locked_until_ms));
}

export async function recordFailure(key) {
  const row = (await db.AccessAttempt.filter({ key }, { limit: 1 })).items[0];
  const now = Date.now();
  if (!row || now - Number(row.window_start_ms || 0) > WINDOW_MS) {
    const body = { key, fail_count: 1, window_start_ms: now, locked_until_ms: 0 };
    if (row) await db.AccessAttempt.update(row.id, body);
    else await db.AccessAttempt.create(body);
    return;
  }
  const failCount = Number(row.fail_count || 0) + 1;
  const lockedUntil = failCount >= MAX_FAILURES ? now + LOCK_MS : 0;
  await db.AccessAttempt.update(row.id, { fail_count: failCount, locked_until_ms: lockedUntil });
  if (lockedUntil) throw lockedError(lockedUntil);
}

export async function clearFailures(key) {
  await db.AccessAttempt.deleteMany({ key }).catch(() => null);
}

// ---- setup key ------------------------------------------------------------

export function setupKeyConfigured() {
  return Boolean(String(globalThis.process?.env?.ADMIN_SETUP_KEY || "").trim());
}

// ADMIN_SETUP_KEY (environment variable) is needed to set up the owner the
// first time and to recover the owner's password. Returns an error message,
// or null when the key matches.
export async function setupKeyProblem(given) {
  const expected = String(globalThis.process?.env?.ADMIN_SETUP_KEY || "").trim();
  if (!expected) {
    return "This app has no setup key yet. Add ADMIN_SETUP_KEY in the Vercel project's environment variables, then redeploy.";
  }
  const value = String(given ?? "").trim();
  if (!value) return "Enter the setup key.";
  const [a, b] = await Promise.all([sha256Hex(value), sha256Hex(expected)]);
  return timingSafeEqual(a, b) ? null : "That setup key is not correct.";
}
