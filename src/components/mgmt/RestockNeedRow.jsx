import { Link } from "@tanstack/react-router";
import { EyeOff, Loader2, Undo2 } from "lucide-react";
import RemoveSizeButton from "@/components/mgmt/RemoveSizeButton";

export default function RestockNeedRow({ row, hidden, busy, onToggle, onRemoved }) {
  const empty = row.onHand === 0 && row.reserved === 0;

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <Link to="/inventory/$productId" params={{ productId: row.product_id }} className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{row.product_name}</p>
        <p className="truncate text-xs text-muted-foreground">
          {[row.brand, row.color, `Size ${row.size}`].filter(Boolean).join(" · ")}
        </p>
      </Link>

      <div className="shrink-0 text-right">
        <p className={row.available <= 0 ? "text-xs font-bold text-red-600" : "text-xs font-bold text-amber-600"}>
          {row.available <= 0 ? "Sold out" : `${row.available} left`}
        </p>
        <p className="text-[11px] text-muted-foreground">{row.sold30} sold · 30d</p>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {empty && (
          <RemoveSizeButton
            variantId={row.variant_id}
            productId={row.product_id}
            productName={row.product_name}
            size={row.size}
            onRemoved={onRemoved}
          />
        )}
        <button
          type="button"
          onClick={() => onToggle(row, !hidden)}
          disabled={busy}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-border bg-white px-2.5 text-[11px] font-semibold text-muted-foreground transition hover:text-foreground disabled:opacity-60"
        >
          {busy ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : hidden ? (
            <Undo2 className="h-3 w-3" />
          ) : (
            <EyeOff className="h-3 w-3" />
          )}
          {hidden ? "Unhide" : "Not restocking"}
        </button>
      </div>
    </li>
  );
}