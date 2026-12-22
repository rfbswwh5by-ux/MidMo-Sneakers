import { AlertTriangle, Repeat, Ruler, Wallet } from "lucide-react";
import { formatDayLabel, money } from "@/lib/format";

// A quick read on who you're about to meet: a regular, or someone who has stood
// you up before. "Alex · 2 past orders · 1 no-show · usually Cash".
export default function BuyerHistoryCard({ history, canViewFinancials, name = "" }) {
  if (!history) return null;
  const hasHistory = history.meetups > 0 || history.orders > 0;
  if (!hasHistory) {
    if (!history.checked) return null;
    return (
      <p className="rounded-xl border border-dashed border-border px-3.5 py-2 text-[11px] text-muted-foreground" data-testid="buyer-history">
        New buyer — no past orders or meetups yet.
      </p>
    );
  }

  const footer = [
    history.last ? "Last met " + formatDayLabel(history.last) : "",
    canViewFinancials && history.spent > 0 ? money(history.spent) + " spent with you" : "",
    history.canceled > 0 ? history.canceled + " canceled before" : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="rounded-xl border border-border bg-muted/40 px-3.5 py-2.5" data-testid="buyer-history">
      {name && <p className="mb-1.5 truncate text-xs font-bold">{name}</p>}
      <div className="flex flex-wrap items-center gap-1.5">
        {history.noShows > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700">
            <AlertTriangle className="h-3 w-3" />
            {history.noShows} no-show{history.noShows === 1 ? "" : "s"}
          </span>
        )}
        {history.orders > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
            <Repeat className="h-3 w-3" />
            {history.orders} past order{history.orders === 1 ? "" : "s"}
          </span>
        )}
        {history.usualSize && (
          <span className="inline-flex items-center gap-1 rounded-full border border-border bg-white px-2 py-0.5 text-[11px] font-bold">
            <Ruler className="h-3 w-3" /> Usually size {history.usualSize}
          </span>
        )}
        {history.usualPayment && (
          <span className="inline-flex items-center gap-1 rounded-full border border-border bg-white px-2 py-0.5 text-[11px] font-bold">
            <Wallet className="h-3 w-3" /> Usually {history.usualPayment}
          </span>
        )}
      </div>
      {Array.isArray(history.sizes) && history.sizes.length > 1 && (
        <p className="mt-1.5 text-[11px] text-muted-foreground">Sizes bought: {history.sizes.join(", ")}</p>
      )}
      {history.lastItem && <p className="mt-0.5 truncate text-[11px] text-muted-foreground">Last bought: {history.lastItem}</p>}
      {footer && <p className="mt-1.5 text-[11px] text-muted-foreground">{footer}</p>}
    </div>
  );
}
