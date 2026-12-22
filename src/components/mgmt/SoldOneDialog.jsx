import PriceWarning from "@/components/mgmt/PriceWarning";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, Minus, Plus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { recordOrder } from "@/lib/server-fns";
import { PAYMENT_METHODS } from "@/lib/paymentMethods";
import { money, todayISO } from "@/lib/format";
import { friendlyError } from "@/lib/sync";
import { cn } from "@/lib/utils";

const field =
  "h-11 w-full min-w-0 rounded-xl border border-border bg-white px-3 text-[16px] sm:text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15";

// Quick walk-up sale from a size row on the Manage style page. It records a
// normal completed sale through recordOrder, dated today (Central time).
export default function SoldOneDialog({ target, onOpenChange, onSold }) {
  const open = Boolean(target);
  const available = target?.available ?? 0;
  const [qty, setQty] = useState(1);
  const [price, setPrice] = useState("");
  const [method, setMethod] = useState("Cash");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!target) return;
    setQty(1);
    setPrice(Number(target.product.price) > 0 ? String(Number(target.product.price)) : "");
    setMethod("Cash");
    setNote("");
    setError("");
  }, [target]);

  if (!target) return null;
  const { product, variant, label } = target;
  const summary = [product.name, label, "Size " + variant.size].filter(Boolean).join(" · ");
  const unit = Number(price);
  const total = (Number.isFinite(unit) ? unit : 0) * qty;

  const submit = async () => {
    if (price === "" || !Number.isFinite(unit) || unit < 0) return setError("Enter the sale price.");
    if (qty < 1 || qty > available) return setError("Only " + available + " available.");
    setBusy(true);
    setError("");
    try {
      await recordOrder({
        data: {
          items: [{ product_id: product.id, variant_id: variant.id, quantity: qty, sale_price: unit }],
          payment_method: method,
          payment_status: "Paid",
          customer_name: "",
          notes: note.trim(),
          sale_date: todayISO(),
        },
      });
      toast.success("Sold " + qty + " · " + money(total));
      onOpenChange(false);
      await onSold?.("Sold " + qty + " · " + summary + " · " + money(total));
    } catch (err) {
      setError(friendlyError(err, "Could not record that sale."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="max-h-[92dvh] w-[calc(100vw-2rem)] max-w-sm overflow-y-auto rounded-2xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold">Record a sale</DialogTitle>
          <DialogDescription className="break-words">{summary}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-semibold">Quantity</span>
            <div className="flex items-center rounded-xl border border-border bg-white">
              <button
                type="button"
                aria-label="Fewer"
                onClick={() => setQty((q) => Math.max(1, q - 1))}
                disabled={qty <= 1}
                className="grid h-10 w-10 place-items-center text-muted-foreground disabled:opacity-40"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="w-8 text-center text-sm font-bold tabular-nums" aria-live="polite">{qty}</span>
              <button
                type="button"
                aria-label="More"
                onClick={() => setQty((q) => Math.min(available, q + 1))}
                disabled={qty >= available}
                className="grid h-10 w-10 place-items-center text-primary disabled:opacity-40"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>
          <p className="-mt-2 text-right text-[11px] text-muted-foreground">{available} available</p>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold">Sale price (each)</span>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">$</span>
              <input
                value={price}
                onChange={(e) => setPrice(e.target.value.replace(/[^0-9.]/g, ""))}
                inputMode="decimal"
                placeholder="0"
                aria-label="Sale price"
                className={cn(field, "pl-7")}
              />
            </div>
            <PriceWarning price={price} cost={product.cost} />
          </label>

          <div>
            <span className="mb-1 block text-xs font-semibold">Payment method</span>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Payment method">
              {PAYMENT_METHODS.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={method === m}
                  onClick={() => setMethod(m)}
                  className={cn(
                    "inline-flex h-9 items-center rounded-full border px-3 text-xs font-semibold",
                    method === m ? "border-primary bg-primary text-primary-foreground" : "border-border bg-white",
                  )}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold">Buyer / note (optional)</span>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={200}
              placeholder="e.g. Mike, paid at the shop"
              className={field}
            />
          </label>

          {error && <p className="text-xs font-medium text-red-600">{error}</p>}

          <button
            type="button"
            onClick={submit}
            disabled={busy}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-primary-foreground disabled:opacity-60"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Record sale · {money(total)}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
