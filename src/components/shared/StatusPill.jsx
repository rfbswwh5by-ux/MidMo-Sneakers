import { cn } from "@/lib/utils";

const TONES = {
  blue: "bg-primary/10 text-primary ring-primary/15",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-600/15",
  amber: "bg-amber-50 text-amber-700 ring-amber-600/15",
  red: "bg-red-50 text-red-700 ring-red-600/15",
  gray: "bg-muted text-muted-foreground ring-black/5",
};

const MAP = {
  available: ["Available", "green"],
  reserved: ["Reserved", "amber"],
  sold: ["Sold", "gray"],
  hidden: ["Hidden", "gray"],
  public: ["Public", "green"],
  Scheduled: ["Scheduled", "blue"],
  Confirmed: ["Confirmed", "green"],
  Completed: ["Completed", "gray"],
  Canceled: ["Canceled", "red"],
  "No-show": ["No-show", "red"],
  New: ["New", "blue"],
  Contacted: ["Contacted", "amber"],
  Interested: ["Interested", "blue"],
  Closed: ["Closed", "gray"],
  "Planning to Order": ["Planning", "gray"],
  Ordered: ["Ordered", "blue"],
  Shipped: ["Shipped", "amber"],
  Received: ["Received", "green"],
  completed: ["Completed", "green"],
  reversed: ["Reversed", "red"],
  Paid: ["Paid", "green"],
  Unpaid: ["Unpaid", "amber"],
  Pending: ["Pending", "amber"],
};

export default function StatusPill({ status, tone, className, dot = false }) {
  const entry = MAP[status];
  const label = entry?.[0] ?? status ?? "—";
  const resolved = tone ?? entry?.[1] ?? "gray";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset whitespace-nowrap",
        TONES[resolved] ?? TONES.gray,
        className,
      )}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />}
      {label}
    </span>
  );
}