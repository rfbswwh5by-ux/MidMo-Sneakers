// Keeps the app's cached data in step after a save. A save patches the record it
// changed instead of reloading every table, and a busy server is waited out
// quietly rather than reported to the person using the app.
export const BUSY_MESSAGE = "MidMo is catching up on saves. That'll finish in a moment.";

export function isRateLimitError(error) {
  const status = error?.status ?? error?.response?.status;
  if (status === 429) return true;
  return /rate.?limit|too many requests|\b429\b/i.test(String(error?.message || ""));
}

// What a failed save says on screen. A rate limit is never shown as an error.
export function friendlyError(error, fallback = "That didn't save.") {
  if (isRateLimitError(error)) return BUSY_MESSAGE;
  return error?.message || fallback;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A 429 means "not now", not "failed": wait it out and send the same write again.
export async function withRetry(run, attempts = 5) {
  let last;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      last = error;
      if (!isRateLimitError(error)) throw error;
      await sleep(Math.min(900 * 2 ** attempt, 9000) + Math.random() * 250);
    }
  }
  throw last;
}

// One write at a time across the whole app, so a burst of taps queues up instead
// of firing a request each and walking straight into the limit.
let tail = Promise.resolve();

export function queueWrite(run) {
  const next = tail.then(() => run());
  tail = next.then(
    () => {},
    () => {},
  );
  return next;
}

export function patchList(queryClient, key, updater) {
  queryClient.setQueryData([key], (current) => (current === undefined ? current : updater(current)));
}

// Puts a created or edited record into a cached list without a network round trip.
export function upsertRecord(queryClient, key, record, idField = "id") {
  if (!record?.[idField]) return;
  patchList(queryClient, key, (list) => {
    if (!Array.isArray(list)) return list;
    return list.some((row) => row[idField] === record[idField])
      ? list.map((row) => (row[idField] === record[idField] ? { ...row, ...record } : row))
      : [record, ...list];
  });
}

export function removeRecord(queryClient, key, value, field = "id") {
  patchList(queryClient, key, (list) => (Array.isArray(list) ? list.filter((row) => row[field] !== value) : list));
}

// Marks a table out of date without asking for it again: the next visit to that
// page fetches once, and nothing is reloaded in the background while you work.
export function markStale(queryClient, keys) {
  for (const key of keys) {
    queryClient.invalidateQueries({ queryKey: [key], refetchType: "none" });
  }
}

// Moves stock inside the cached inventory so a tap shows up before the server
// answers. updates: { [variantId]: partial record or (variant) => partial }.
export function patchVariants(queryClient, updates) {
  if (Object.keys(updates).length === 0) return;
  queryClient.setQueryData(["inventory"], (current) => {
    if (!current?.variants) return current;
    return {
      ...current,
      variants: current.variants.map((variant) => {
        const change = updates[variant.id];
        if (!change) return variant;
        return { ...variant, ...(typeof change === "function" ? change(variant) : change) };
      }),
    };
  });
}