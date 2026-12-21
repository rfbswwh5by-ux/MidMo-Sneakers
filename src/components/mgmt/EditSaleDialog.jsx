import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { updateOrder } from "@/lib/server-fns";
import { friendlyError, markStale } from "@/lib/sync";
import { money, todayISO } from "@/lib/format";
import { cn } from "@/lib/utils";
import { PAYMENT_METHODS } from "@/lib/paymentMethods";
import { DATE_FIELD, DATE_INPUT } from "@/lib/inputClasses";

const METHODS = PAYMENT_METHODS;

const inputClass =
  "h-11 w-full rounded-xl border border-border bg-white px-3.5 text-[16px] sm:text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15";

export default function EditSaleDialog({ order, open, onOpenChange, onSaved }) {
  const queryClient = useQueryClient();
  const [customer, setCustomer] = useState("");
  const [notes, setNotes] = useState("");
  const [method, setMethod] = useState("Cash");
  const [paymentStatus, setPaymentStatus] = useState("Paid");
  const [date, setDate] = useState("");
  const [prices, setPrices] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || !order) return;
    const first = order.sales[0] ?? {};
    setCustomer(first.customer_name || "");
    setNotes(first.notes || "");
    setMethod(first.payment_method || "Cash");
    setPaymentStatus(first.payment_status || "Paid");
    setDate(first.sale_date || "");
    setPrices(Object.fromEntries(order.sales.map((sale) => [sale.id, String(sale.sale_price ?? "")])));
    setError("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, order?.key]);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      await updateOrder({
        data: {
          order_id: order.sales[0]?.order_id || "",
          customer_name: customer.trim(),
          notes,
          payment_method: method,
          payment_status: paymentStatus,
          sale_date: date,
          prices: order.sales
            .filter((sale) => sale.status !== "reversed")
            .map((sale) => ({ id: sale.id, sale_price: Number(prices[sale.id]) || 0 })),
        },
      });
      queryClient.invalidateQueries({ queryKey: ["sales"] });
      markStale(queryClient, ["inventory", "dashboard", "reports", "meetups"]);
      onOpenChange(false);
      onSaved?.();
    } catch (err) {
      setError(friendlyError(err, "Could not save this order."));
    } finally {
      setSaving(false);
    }
  };

  if (!order) return null;

  const future = Boolean(date) && date > todayISO();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">Edit sale</DialogTitle>
          <DialogDescription>Fix a price, change how they paid, or move the date.</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold">Buyer name</span>
            <input value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Walk-in" className={inputClass} />
          </label>

          <div className="space-y-2">
            <p className="text-xs font-semibold">Prices</p>
            {order.sales.map((sale) => (
              <div key={sale.id} className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{sale.product_name}</p>
                  <p className="text-[11px] text-muted-foreground">
                    Size {sale.size || "—"} · {sale.quantity} unit{sale.quantity === 1 ? "" : "s"}
                    {sale.status === "reversed" ? " · reversed" : ""}
                  </p>
                </div>
                <input
                  value={prices[sale.id] ?? ""}
                  onChange={(e) => setPrices((map) => ({ ...map, [sale.id]: e.target.value }))}
                  inputMode="decimal"
                  disabled={sale.status === "reversed"}
                  aria-label={`Price for ${sale.product_name}`}
                  className="h-10 w-24 rounded-lg border border-border bg-white px-2.5 text-[16px] outline-none focus:border-primary disabled:opacity-50 sm:text-sm"
                />
              </div>
            ))}
            <p className="text-right text-xs font-semibold text-muted-foreground">
              New total {money(
                order.sales
                  .filter((sale) => sale.status !== "reversed")
                  .reduce((sum, sale) => sum + (Number(prices[sale.id]) || 0) * (Number(sale.quantity) || 0), 0),
              )}
            </p>
          </div>

          <div>
            <p className="mb-1.5 text-xs font-semibold">Payment method</p>
            <div className="flex flex-wrap gap-2">
              {METHODS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMethod(m)}
                  className={cn(
                    "rounded-full border px-3.5 py-1.5 text-xs font-semibold transition",
                    method === m ? "border-primary bg-primary/10 text-primary" : "border-border bg-white",
                  )}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold">Payment status</span>
              <select value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)} className={inputClass}>
                <option value="Paid">Paid</option>
                <option value="Pending">Pending</option>
              </select>
            </label>
            <label className={`block ${DATE_FIELD}`}>
              <span className="mb-1.5 block text-xs font-semibold">Sale date</span>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${inputClass} ${DATE_INPUT}`} />
            </label>
          </div>

          {future && (
            <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-[11px] font-medium leading-relaxed text-amber-800">
              That date is in the future. The sale saves, but it stays out of All Time totals until that day.
            </p>
          )}

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold">Notes</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" className={inputClass} />
          </label>

          {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-primary-foreground disabled:opacity-60"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Save changes
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}