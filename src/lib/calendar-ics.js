import { formatDayLabel, formatTime, money } from "@/lib/format";

// Quick contact + calendar helpers for meetups. Kept dependency-free.

// Keep only digits and a leading "+", so "tel:"/"sms:" links are always safe.
export function cleanPhone(phone) {
  const raw = String(phone ?? "").trim();
  const digits = raw.replace(/[^0-9]/g, "");
  if (digits.length < 7) return "";
  return (raw.startsWith("+") ? "+" : "") + digits;
}

export const smsHref = (phone) => {
  const p = cleanPhone(phone);
  return p ? "sms:" + p : "";
};

export const telHref = (phone) => {
  const p = cleanPhone(phone);
  return p ? "tel:" + p : "";
};

export const directionsHref = (location) => {
  const spot = String(location ?? "").trim();
  return spot ? "https://maps.google.com/?q=" + encodeURIComponent(spot) : "";
};

const pad = (n) => String(n).padStart(2, "0");

// Offset (minutes) of America/Chicago at a given UTC instant.
function chicagoOffsetMinutes(utcMs) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Chicago",
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(new Date(utcMs))
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUtc - utcMs) / 60000);
}

// A Central-time wall clock ("2026-12-22", "15:30") as a UTC Date, DST-aware.
export function chicagoWallToUtc(date, time) {
  const [y, m, d] = String(date).split("-").map(Number);
  const [hh, mi] = String(time || "12:00").split(":").map(Number);
  const wall = Date.UTC(y, (m || 1) - 1, d || 1, hh || 0, mi || 0);
  let utc = wall - chicagoOffsetMinutes(wall) * 60000;
  utc = wall - chicagoOffsetMinutes(utc) * 60000;
  return new Date(utc);
}

const stamp = (date) =>
  date.getUTCFullYear() +
  pad(date.getUTCMonth() + 1) +
  pad(date.getUTCDate()) +
  "T" +
  pad(date.getUTCHours()) +
  pad(date.getUTCMinutes()) +
  "00Z";

const esc = (value) =>
  String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");

// RFC 5545 wants lines folded at 75 octets.
function fold(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out = [];
  let cur = "";
  let bytes = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74;
    if (bytes + b > limit) {
      out.push(cur);
      cur = "";
      bytes = 0;
    }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.join("\r\n ");
}

// Builds a one-event .ics for a meetup: buyer, spot, items, total, 30-min alarm.
export function buildMeetupIcs(meetup, shopName = "") {
  if (!meetup?.date) return "";
  const start = chicagoWallToUtc(meetup.date, meetup.time || "12:00");
  const end = new Date(start.getTime() + 30 * 60000);
  const items = meetup.items ?? [];
  let total = 0;
  const itemLines = items.map((item) => {
    const qty = Number(item.quantity) || 1;
    const price = Number(item.price) || 0;
    total += qty * price;
    const detail = [item.color, item.size ? "Size " + item.size : ""].filter(Boolean).join(", ");
    return "- " + (item.product_name || "Item") + (detail ? " (" + detail + ")" : "") + " x" + qty + " " + money(price);
  });
  const description = [
    shopName ? shopName + " meetup" : "Meetup",
    "Buyer: " + (meetup.customer_name || ""),
    meetup.customer_phone ? "Phone: " + meetup.customer_phone : "",
    ...itemLines,
    items.length ? "Total: " + money(total) + (meetup.payment_method ? " (" + meetup.payment_method + ")" : "") : "",
    meetup.notes ? "Notes: " + meetup.notes : "",
  ]
    .filter(Boolean)
    .join("\n");
  const when = [meetup.date ? formatDayLabel(meetup.date) : "", meetup.time ? formatTime(meetup.time) : ""].filter(Boolean).join(" ");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Shop Manager//Meetups//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    "UID:meetup-" + (meetup.id || Date.now()) + "@shop-manager",
    "DTSTAMP:" + stamp(new Date()),
    "DTSTART:" + stamp(start),
    "DTEND:" + stamp(end),
    "SUMMARY:" + esc("Meetup: " + (meetup.customer_name || "Buyer") + (shopName ? " (" + shopName + ")" : "")),
    meetup.location ? "LOCATION:" + esc(meetup.location) : "",
    "DESCRIPTION:" + esc(description || when),
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "DESCRIPTION:" + esc("Meetup with " + (meetup.customer_name || "buyer") + " in 30 minutes"),
    "TRIGGER:-PT30M",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter(Boolean);
  return lines.map(fold).join("\r\n") + "\r\n";
}

export function meetupIcsFileName(meetup) {
  const who = String(meetup?.customer_name || "meetup").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "meetup";
  return "meetup-" + who + "-" + (meetup?.date || "") + ".ics";
}

// iPhone Safari opens the native "Add to Calendar" sheet for text/calendar files.
export function downloadMeetupIcs(meetup, shopName = "") {
  const text = buildMeetupIcs(meetup, shopName);
  if (!text || typeof document === "undefined") return false;
  const blob = new Blob([text], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = meetupIcsFileName(meetup);
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return true;
}
