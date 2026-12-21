import { AlertTriangle, Repeat, Ruler } from "lucide-react";
import { formatDayLabel, money } from "@/lib/format";

// A quick read on who you're about to meet: a regular, or someone who has stood
// you up before.
export default function BuyerHistoryCard({ history, canViewFinancials }) {
  if (!history || history.meetups === 0) return null;

  const footer = [
    history.last ? `Last met ${formatDayLabel(history.last)}` : "",
    canViewFinancials && history.spent > 0 ? `${money(history.spent)} spent with you` : "",
    history.canceled > 0 ? `${history.canceled} canceled before` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="rounded-xl border border-border bg-muted/40 px-3.5 py-2.5">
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
      </div>
      {footer && <p className="mt-1.5 text-[11px] text-muted-foreground">{footer}</p>}
    </div>
  );
}