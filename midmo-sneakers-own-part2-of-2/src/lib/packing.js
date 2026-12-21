// How many of each pair are already in the bag today. Kept on the device so a
// reload in the middle of a run doesn't lose the count, and it starts empty each
// day.
const keyFor = (day) => `midmo.prep.${day}`;

export function readGrabbed(day) {
  if (typeof window === "undefined" || !day) return {};
  try {
    const raw = window.localStorage.getItem(keyFor(day));
    const saved = raw ? JSON.parse(raw) : {};
    return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  } catch {
    return {};
  }
}

export function writeGrabbed(day, counts) {
  if (typeof window === "undefined" || !day) return;
  try {
    window.localStorage.setItem(keyFor(day), JSON.stringify(counts));
  } catch {
    // A blocked store only means the count doesn't survive a reload.
  }
}

// The one-tap handoff once the bag is full, remembered for the day.
const readyKey = (day) => `midmo.prep.ready.${day}`;

export function readReady(day) {
  if (typeof window === "undefined" || !day) return false;
  try {
    return window.localStorage.getItem(readyKey(day)) === "1";
  } catch {
    return false;
  }
}

export function writeReady(day, ready) {
  if (typeof window === "undefined" || !day) return;
  try {
    if (ready) window.localStorage.setItem(readyKey(day), "1");
    else window.localStorage.removeItem(readyKey(day));
  } catch {
    // A blocked store only means the handoff doesn't survive a reload.
  }
}

// One line per buyer, so two people wanting the same size stay two separate
// pulls and you can never grab too many or too few.
export function prepLines(meetups) {
  const lines = [];
  for (const meetup of meetups ?? []) {
    for (const item of meetup.items ?? []) {
      const key = `${meetup.id}|${item.variant_id || `${item.product_id}-${item.size}`}`;
      const existing = lines.find((line) => line.key === key);
      if (existing) {
        existing.needed += Number(item.quantity) || 1;
        continue;
      }
      lines.push({
        key,
        meetupId: meetup.id,
        buyer: meetup.customer_name || "Buyer",
        time: meetup.time || "",
        location: meetup.location || "",
        product_name: item.product_name || "Item",
        color: item.color || "",
        size: item.size || "",
        payment_method: meetup.payment_method || "",
        needed: Number(item.quantity) || 1,
      });
    }
  }
  return lines;
}