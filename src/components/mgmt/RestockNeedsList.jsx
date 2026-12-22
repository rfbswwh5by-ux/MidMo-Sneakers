import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Copy, EyeOff, PackageCheck } from "lucide-react";
import { copyText } from "@/lib/clipboard";
import RestockNeedRow from "@/components/mgmt/RestockNeedRow";
import { getRestockNeeds, setRestockFlag } from "@/lib/server-fns";
import { friendlyError, markStale } from "@/lib/sync";

// Sizes that actually sell but are down to nothing, judged on the last 30 days.
// Plain-text restock list grouped Style -> Color -> Sizes, ready to paste to a supplier.
export function restockListText(rows) {
  const styles = new Map();
  for (const row of rows) {
    const styleKey = String(row.product_name || "").trim().toLowerCase() + "|" + String(row.brand || "").trim().toLowerCase();
    if (!styles.has(styleKey)) styles.set(styleKey, { name: row.product_name || "Item", colors: new Map() });
    const style = styles.get(styleKey);
    const colorLabel = String(row.color || "Default").trim() || "Default";
    const colorKey = colorLabel.toLowerCase();
    if (!style.colors.has(colorKey)) style.colors.set(colorKey, { label: colorLabel, sizes: [] });
    style.colors.get(colorKey).sizes.push(row);
  }
  const lines = ["MidMo Sneakers — Restock List"];
  for (const style of [...styles.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    lines.push(style.name);
    for (const color of [...style.colors.values()].sort((a, b) => a.label.localeCompare(b.label))) {
      const sizes = [...color.sizes]
        .sort((a, b) => (parseFloat(a.size) || 0) - (parseFloat(b.size) || 0) || String(a.size).localeCompare(String(b.size)))
        .map((r) => r.size + " (" + (r.available <= 0 ? "0" : r.available + " left") + ")");
      lines.push("- " + color.label + ": " + sizes.join(", "));
    }
  }
  return lines.join("\n");
}

export default function RestockNeedsList({ term = "", brand = "", category = "", size = "", products = [] }) {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["restock-needs"], queryFn: () => getRestockNeeds() });
  // The Inventory search and Brand / Category / Size filters narrow this list too.
  const categoryOf = new Map(products.map((p) => [p.id, p.category || ""]));
  const words = term.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (row) => {
    const cat = categoryOf.get(row.product_id) || "";
    if (brand && row.brand !== brand) return false;
    if (category && cat !== category) return false;
    if (size && String(row.size) !== size) return false;
    if (words.length) {
      const hay = [row.product_name, row.brand, cat, row.color, row.size].filter(Boolean).join(" ").toLowerCase();
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  };
  const rows = (data?.rows ?? []).filter(matches);
  const hidden = (data?.hidden ?? []).filter(matches);
  const [copied, setCopied] = useState(false);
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

  const copyList = async () => {
    const ok = await copyText(restockListText(rows));
    if (!ok) return toast.error("Couldn't copy. Try again.");
    setCopied(true);
    toast.success("Copied " + rows.length + " size" + (rows.length === 1 ? "" : "s") + " to clipboard");
    setTimeout(() => setCopied(false), 1800);
  };

  if (isLoading) {
    return (
      <div className="mt-4 space-y-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-16 animate-pulse rounded-2xl bg-white" />
        ))}
      </div>
    );
  }

  const totalAll = (data?.rows ?? []).length + (data?.hidden ?? []).length;
  if (totalAll === 0) {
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
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <p className="min-w-0 flex-1 basis-40 text-[11px] font-semibold text-muted-foreground">
          Sizes that sold in the last 30 days and are now low or gone, fastest first.
        </p>
        <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={copyList}
          disabled={rows.length === 0}
          className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full border border-border bg-white px-3 text-[11px] font-semibold disabled:opacity-40"
        >
          {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          {copied ? "Copied" : "Copy restock list"}
        </button>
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