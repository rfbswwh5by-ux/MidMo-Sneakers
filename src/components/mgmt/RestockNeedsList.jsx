import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { EyeOff, PackageCheck } from "lucide-react";
import RestockNeedRow from "@/components/mgmt/RestockNeedRow";
import { getRestockNeeds, setRestockFlag } from "@/lib/server-fns";
import { friendlyError, markStale } from "@/lib/sync";

// Sizes that actually sell but are down to nothing, judged on the last 30 days.
export default function RestockNeedsList() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["restock-needs"], queryFn: () => getRestockNeeds() });
  const rows = data?.rows ?? [];
  const hidden = data?.hidden ?? [];
  const [showHidden, setShowHidden] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  // "Not restocking" moves the row between the two groups right away, so it
  // disappears (or comes back) without re-reading the table.
  const setFlag = async (row, ignored) => {
    setBusy(row.variant_id);
    setError("");
    try {
      await setRestockFlag({ data: { variant_id: row.variant_id, ignored } });
      queryClient.setQueryData(["restock-needs"], (current) => {
        if (!current) return current;
        const keepRows = (current.rows ?? []).filter((item) => item.variant_id !== row.variant_id);
        const keepHidden = (current.hidden ?? []).filter((item) => item.variant_id !== row.variant_id);
        return ignored
          ? { rows: keepRows, hidden: [row, ...keepHidden] }
          : {
              rows: [...keepRows, row].sort((a, b) => b.sold30 - a.sold30 || a.available - b.available),
              hidden: keepHidden,
            };
      });
      markStale(queryClient, ["dashboard"]);
    } catch (err) {
      setError(friendlyError(err, "Could not change that."));
    } finally {
      setBusy("");
    }
  };

  // A removed size leaves this list right away, without re-reading the table.
  const dropRow = (variantId) =>
    queryClient.setQueryData(["restock-needs"], (current) =>
      current
        ? {
            rows: (current.rows ?? []).filter((item) => item.variant_id !== variantId),
            hidden: (current.hidden ?? []).filter((item) => item.variant_id !== variantId),
          }
        : current,
    );

  if (isLoading) {
    return (
      <div className="mt-4 space-y-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-16 animate-pulse rounded-2xl bg-white" />
        ))}
      </div>
    );
  }

  if (rows.length === 0 && hidden.length === 0) {
    return (
      <div className="mt-4 rounded-2xl border border-border bg-white px-4 py-10 text-center">
        <PackageCheck className="mx-auto h-6 w-6 text-muted-foreground/50" />
        <p className="mt-2 text-sm font-semibold">Nothing needs restocking.</p>
        <p className="mt-1 text-xs text-muted-foreground">
          No size that sold in the last 30 days is low or out of stock.
        </p>
      </div>
    );
  }

  return (
    <div className="mt-4 overflow-hidden rounded-2xl border border-border bg-white">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
        <p className="min-w-0 text-[11px] font-semibold text-muted-foreground">
          Sizes that sold in the last 30 days and are now low or gone, fastest first.
        </p>
        {hidden.length > 0 && (
          <button
            type="button"
            onClick={() => setShowHidden((value) => !value)}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-border px-2.5 text-[11px] font-semibold text-muted-foreground transition hover:text-foreground"
          >
            <EyeOff className="h-3 w-3" /> Hidden ({hidden.length})
          </button>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-muted-foreground">
          Everything that's running low is marked not restocking.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((row) => (
            <RestockNeedRow
              key={row.variant_id}
              row={row}
              busy={busy === row.variant_id}
              onToggle={setFlag}
              onRemoved={() => dropRow(row.variant_id)}
            />
          ))}
        </ul>
      )}

      {showHidden && hidden.length > 0 && (
        <div className="border-t border-border bg-muted/30">
          <p className="px-4 py-2 text-[11px] font-semibold text-muted-foreground">Not restocking</p>
          <ul className="divide-y divide-border">
            {hidden.map((row) => (
              <RestockNeedRow
                key={row.variant_id}
                row={row}
                hidden
                busy={busy === row.variant_id}
                onToggle={setFlag}
                onRemoved={() => dropRow(row.variant_id)}
              />
            ))}
          </ul>
        </div>
      )}

      {error && <p className="px-4 py-2 text-xs font-medium text-red-600">{error}</p>}
    </div>
  );
}