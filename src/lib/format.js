export const LOGO_URL = "/logo.jpeg";

export function money(value) {
  const n = Number(value ?? 0);
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n % 1 === 0 ? 0 : 2 });
}

// The shop runs on Central time. Every "today" and every date-only value is read
// in this zone so an evening sale never lands on the next day.
export const APP_TZ = "America/Chicago";

const isDateOnly = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value));

export function formatDate(value, opts) {
  if (!value) return "—";
  if (isDateOnly(value)) {
    const [y, m, d] = String(value).split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
      ...opts,
    });
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: APP_TZ,
    ...opts,
  });
}

export function formatDateTime(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: APP_TZ,
  });
}

// "2026-02-14" -> "Fri, Feb 14" without timezone drift
export function formatDayLabel(value) {
  if (!value) return "—";
  const [y, m, d] = String(value).split("-").map(Number);
  if (!y || !m || !d) return value;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function formatTime(value) {
  if (!value) return "";
  const [h, m] = String(value).split(":").map(Number);
  if (Number.isNaN(h)) return value;
  const suffix = h >= 12 ? "PM" : "AM";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m || 0).padStart(2, "0")} ${suffix}`;
}

export function todayISO() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

// Date-only math that never drifts across time zones.
export function addDaysISO(value, days) {
  const [y, m, d] = String(value).split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d) + days * 86400000);
  return next.toISOString().slice(0, 10);
}

export function initials(name) {
  return String(name || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

export function slugId(value) {
  return String(value ?? "").trim();
}
// White-label accent presets. Values are HSL channels for the Tailwind tokens.
// Every preset keeps white button text at 4.5:1 contrast or better.
export const ACCENT_COLORS = {
  blue: { label: "Royal Blue", hex: "#2563eb", primary: "228 85% 56%", soft: "228 100% 97%", softFg: "228 65% 38%", secondaryFg: "228 55% 32%" },
  emerald: { label: "Emerald", hex: "#047857", primary: "163 94% 24%", soft: "152 60% 95%", softFg: "163 90% 20%", secondaryFg: "163 80% 20%" },
  violet: { label: "Violet", hex: "#6d28d9", primary: "263 70% 50%", soft: "263 80% 96%", softFg: "263 70% 38%", secondaryFg: "263 60% 34%" },
  slate: { label: "Slate", hex: "#334155", primary: "215 25% 27%", soft: "215 25% 95%", softFg: "215 25% 25%", secondaryFg: "215 25% 25%" },
  amber: { label: "Amber Gold", hex: "#92400e", primary: "26 90% 31%", soft: "40 90% 94%", softFg: "26 90% 26%", secondaryFg: "26 80% 26%" },
  crimson: { label: "Crimson", hex: "#be123c", primary: "345 83% 41%", soft: "345 80% 96%", softFg: "345 80% 32%", secondaryFg: "345 70% 30%" },
};

export function applyAccent(key) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const preset = ACCENT_COLORS[key];
  const vars = ["--primary", "--ring", "--sidebar-primary", "--sidebar-ring", "--accent", "--secondary", "--accent-foreground", "--sidebar-accent", "--sidebar-accent-foreground", "--secondary-foreground", "--brand-accent"];
  if (!preset || key === "blue") {
    for (const v of vars) root.style.removeProperty(v);
    root.removeAttribute("data-accent");
    return;
  }
  root.style.setProperty("--primary", preset.primary);
  root.style.setProperty("--ring", preset.primary);
  root.style.setProperty("--sidebar-primary", preset.primary);
  root.style.setProperty("--sidebar-ring", preset.primary);
  root.style.setProperty("--accent", preset.soft);
  root.style.setProperty("--secondary", preset.soft);
  root.style.setProperty("--sidebar-accent", preset.soft);
  root.style.setProperty("--accent-foreground", preset.softFg);
  root.style.setProperty("--sidebar-accent-foreground", preset.softFg);
  root.style.setProperty("--secondary-foreground", preset.secondaryFg);
  root.style.setProperty("--brand-accent", preset.hex);
  root.setAttribute("data-accent", key);
}

