import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, X } from "lucide-react";
import { fetchInventory, productStock, variantsFor } from "@/lib/db";
import { money } from "@/lib/format";
import { updateColorwayPricing } from "@/lib/server-fns";
import { useAccess } from "@/lib/access";
import { friendlyError, markStale } from "@/lib/sync";

const inputClass =
  "h-12 w-full rounded-xl border border-border bg-white px-3.5 text-[16px] font-semibold outline-none focus:border-primary focus:ring-2 focus:ring-primary/15";

// Fast card-by-card pricing for every colorway that has no selling price yet.
export default function PriceQueueDialog({ open, onOpenChange }) {
  const { profile } = useAccess();
  const owner = Boolean(profile?.canViewFinancials);
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ["inventory"], queryFn: fetchInventory, enabled: open });
  // Freeze the queue when it opens so saving an item doesn't reshuffle it.
  const [queue, setQueue] = useState(null);
  const [index, setIndex] = useState(0);
  const [price, setPrice] = useState("");
  const [cost, setCost] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [savedCount, setSavedCount] = useState(0);
  const priceRef = useRef(null);

  useEffect(() => {
    if (!open) {
      setQueue(null);
      return;
    }
    if (queue || !data) return;
    const variants = data.variants ?? [];
    const list = (data.products ?? [])
      .filter((p) => !(Number(p.price) > 0))
      .map((p) => ({ product: p, onHand: productStock(variantsFor(variants, p.id)).onHand }))
      .sort((a, b) => String(a.product.name).localeCompare(String(b.product.name)) || String(a.product.color || "").localeCompare(String(b.product.color || "")));
    setQueue(list);
    setIndex(0);
    setSavedCount(0);
  }, [open, data, queue]);

  const current = queue?.[index] ?? null;

  useEffect(() => {
    if (!current) return;
    setPrice("");
    setCost(Number(current.product.cost) > 0 ? String(Number(current.product.cost)) : "");
    setError("");
    setTimeout(() => priceRef.current?.focus(), 60);
  }, [current]);

  const profit = useMemo(() => {
    const p = Number(price);
    const c = Number(cost);
    if (!(p > 0)) return null;
    return p - (Number.isFinite(c) ? c : 0);
  }, [price, cost]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["inventory"] });
    markStale(queryClient, ["dashboard", "reports"]);
  };

  const next = () => setIndex((i) => i + 1);

  const save = async () => {
    if (!current || busy) return;
    const p = Number(price);
    if (!(p > 0)) {
      setError("Type a price above $0.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const payload = { product_id: current.product.id, price: p };
      if (owner && cost !== "") payload.cost = Number(cost) || 0;
      await updateColorwayPricing({ data: payload });
      setSavedCount((n) => n + 1);
      await refresh();
      next();
    } catch (err) {
      setError(friendlyError(err, "Could not save that price."));
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;
  const total = queue?.length ?? 0;
  const done = queue && index >= total;
  const clean = (v) => v.replace(/[^0-9.]/g, "");

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Price missing items" data-testid="price-queue">
      <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-4 sm:rounded-3xl sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-bold">Price missing items</h2>
            {queue && total > 0 && !done && (
              <p className="text-xs text-muted-foreground" data-testid="price-queue-progress">
                {index + 1} of {total}
              </p>
            )}
          </div>
          <button type="button" onClick={() => onOpenChange(false)} aria-label="Close price queue" className="grid h-10 w-10 place-items-center rounded-full border border-border">
            <X className="h-4 w-4" />
          </button>
        </div>

        {!queue ? (
          <div className="mt-4 h-40 animate-pulse rounded-2xl bg-muted" />
        ) : total === 0 || done ? (
          <div className="mt-6 pb-4 text-center" data-testid="price-queue-done">
            <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-600" />
            <p className="mt-2 text-base font-bold">{total === 0 ? "All items are priced!" : "All done!"}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {savedCount > 0 ? savedCount + " item" + (savedCount === 1 ? "" : "s") + " priced." : "Nothing left to price."}
            </p>
            <button type="button" onClick={() => onOpenChange(false)} className="mt-5 inline-flex h-11 items-center rounded-full bg-primary px-6 text-sm font-bold text-primary-foreground">
              Close
            </button>
          </div>
        ) : (
          <form
            className="mt-3"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-1.5 rounded-full bg-primary transition-all" style={{ width: (index / total) * 100 + "%" }} />
            </div>
            <div className="mt-3 rounded-2xl border border-border bg-muted/30 p-3.5">
              <p className="break-words text-base font-bold" data-testid="price-queue-name">{current.product.name}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {[current.product.brand, current.product.color].filter(Boolean).join(" · ") || "—"} · {current.onHand} in stock
              </p>
            </div>
            <div className={owner ? "mt-3 grid grid-cols-2 gap-2" : "mt-3"}>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold">Price</span>
                <input
                  ref={priceRef}
                  value={price}
                  onChange={(e) => setPrice(clean(e.target.value))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      save();
                    }
                  }}
                  inputMode="decimal"
                  placeholder="0.00"
                  aria-label="Price"
                  data-testid="price-queue-price"
                  className={inputClass}
                />
              </label>
              {owner && (
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold">Cost (optional)</span>
                  <input
                    value={cost}
                    onChange={(e) => setCost(clean(e.target.value))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        save();
                      }
                    }}
                    inputMode="decimal"
                    placeholder="0.00"
                    aria-label="Cost"
                    data-testid="price-queue-cost"
                    className={inputClass}
                  />
                </label>
              )}
            </div>
            {owner && profit !== null && (
              <p className="mt-2 text-xs text-muted-foreground" data-testid="price-queue-profit">
                Profit each: <span className={profit < 0 ? "font-bold text-red-600" : "font-bold text-emerald-700"}>{money(profit)}</span>
              </p>
            )}
            {error && <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</p>}
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={next} disabled={busy} className="h-12 flex-1 rounded-full border border-border bg-white text-sm font-semibold">
                Skip
              </button>
              <button type="submit" disabled={busy} data-testid="price-queue-save" className="inline-flex h-12 flex-[2] items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-primary-foreground disabled:opacity-60">
                {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save &amp; Next
              </button>
            </div>
            <p className="mt-2 text-center text-[11px] text-muted-foreground">Press Enter to save and go to the next one.</p>
          </form>
        )}
      </div>
    </div>
  );
}
