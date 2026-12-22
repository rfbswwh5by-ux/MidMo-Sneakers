import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import BuyerHistoryCard from "@/components/mgmt/BuyerHistoryCard";
import OrderItemPicker from "@/components/mgmt/OrderItemPicker";
import { useAccess } from "@/lib/access";
import { fetchInventory } from "@/lib/db";
import { money, todayISO } from "@/lib/format";
import { PAYMENT_METHODS } from "@/lib/paymentMethods";
import { getBuyerHistory, saveMeetup } from "@/lib/server-fns";
import { friendlyError } from "@/lib/sync";
import { cn } from "@/lib/utils";
import { DATE_FIELD, DATE_INPUT } from "@/lib/inputClasses";

const inputClass =
  "h-11 w-full rounded-xl border border-border bg-white px-3.5 text-[16px] sm:text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15";

const STATUSES = ["Scheduled", "Confirmed", "Completed", "Canceled", "No-show"];

export default function MeetupDialog({ open, onOpenChange, meetup, defaultDate, onSaved }) {
  // Only asked for while the dialog is open.
  const { data: inventory } = useQuery({ queryKey: ["inventory"], queryFn: fetchInventory, enabled: open });

  const [form, setForm] = useState({
    customer_name: "",
    customer_phone: "",
    date: todayISO(),
    time: "",
    location: "",
    notes: "",
    status: "Scheduled",
    payment_method: "",
  });
  const [lines, setLines] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState(null);
  const { profile } = useAccess();

  useEffect(() => {
    if (!open) return;
    setForm({
      customer_name: meetup?.customer_name ?? "",
      customer_phone: meetup?.customer_phone ?? "",
      date: meetup?.date ?? defaultDate ?? todayISO(),
      time: meetup?.time ?? "",
      location: meetup?.location ?? "",
      notes: meetup?.notes ?? "",
      status: meetup?.status ?? "Scheduled",
      payment_method: meetup?.payment_method ?? "",
    });
    setLines(
      (meetup?.items ?? []).map((item) => ({
        product_id: item.product_id,
        variant_id: item.variant_id,
        product_name: item.product_name,
        size: item.size,
        color: item.color || "",
        quantity: Number(item.quantity) || 1,
        price: Number(item.price) || 0,
      })),
    );
    setError("");
  }, [open, meetup, defaultDate]);

  // Who you're about to meet, looked up once the name stops changing.
  useEffect(() => {
    if (!open || meetup) {
      setHistory(null);
      return undefined;
    }
    const name = form.customer_name.trim();
    if (name.length < 2) {
      setHistory(null);
      return undefined;
    }
    let live = true;
    const timer = setTimeout(() => {
      getBuyerHistory({ data: { name } })
        .then((res) => {
          if (live) setHistory(res);
        })
        .catch(() => {});
    }, 450);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [open, meetup, form.customer_name]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const total = lines.reduce((sum, line) => sum + line.price * line.quantity, 0);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (!form.customer_name.trim()) return setError("Add the person's name.");
    if (!form.date) return setError("Pick a date.");
    if (lines.length === 0) return setError("Add at least one item — pick a product and a size.");

    setSaving(true);
    try {
      const saved = await saveMeetup({
        data: {
          id: meetup?.id,
          customer_name: form.customer_name.trim(),
          customer_phone: form.customer_phone,
          items: lines.map((line) => ({
            product_id: line.product_id,
            variant_id: line.variant_id,
            product_name: line.product_name,
            size: line.size,
            color: line.color || "",
            quantity: line.quantity,
            price: line.price,
          })),
          location: form.location,
          date: form.date,
          time: form.time,
          notes: form.notes,
          status: form.status,
          payment_method: form.payment_method,
        },
      });
      // The saved meetup is patched into the list by the page that opened this.
      onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      setError(friendlyError(err, "Could not save this meetup."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">{meetup ? "Edit meetup" : "New meetup"}</DialogTitle>
          <DialogDescription>Who you're meeting, what they want and where.</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold">Name *</span>
              <input value={form.customer_name} onChange={set("customer_name")} placeholder="Jordan B." className={inputClass} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold">Phone</span>
              <input value={form.customer_phone} onChange={set("customer_phone")} placeholder="Optional" inputMode="tel" className={inputClass} />
            </label>
          </div>

          <BuyerHistoryCard history={history} canViewFinancials={profile.canViewFinancials} name={form.customer_name.trim()} />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className={`block ${DATE_FIELD}`}>
              <span className="mb-1.5 block text-xs font-semibold">Date *</span>
              <input type="date" value={form.date} onChange={set("date")} className={`${inputClass} ${DATE_INPUT}`} />
            </label>
            <label className={`block ${DATE_FIELD}`}>
              <span className="mb-1.5 block text-xs font-semibold">Time</span>
              <input type="time" value={form.time} onChange={set("time")} className={`${inputClass} ${DATE_INPUT}`} />
            </label>
          </div>

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold">Meeting spot</span>
            <input value={form.location} onChange={set("location")} placeholder="Where you're meeting" className={inputClass} />
          </label>

          <div>
            <p className="mb-1.5 text-xs font-semibold">What they're buying</p>
            {lines.length > 0 && (
              <div className="mb-2 space-y-1.5">
                {lines.map((line, index) => (
                  <div key={`${line.variant_id}-${index}`} className="flex items-center gap-3 rounded-xl border border-border px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{line.product_name}</p>
                      <p className="text-xs text-muted-foreground">
                        {[line.color, `Size ${line.size}`].filter(Boolean).join(" · ")} · {line.quantity} × {money(line.price)}
                      </p>
                    </div>
                    <p className="text-sm font-bold">{money(line.price * line.quantity)}</p>
                    <button
                      type="button"
                      onClick={() => setLines((list) => list.filter((_, i) => i !== index))}
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted-foreground transition hover:text-red-600"
                      aria-label="Remove item"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <OrderItemPicker
              inventory={inventory}
              loading={!inventory}
              lines={lines}
              onAdd={(line) => setLines((list) => [...list, line])}
              addLabel="Add item"
            />
            {lines.length > 0 && (
              <p className="mt-2 text-right text-xs font-semibold text-muted-foreground">Total {money(total)}</p>
            )}
          </div>

          <div>
            <p className="mb-1.5 text-xs font-semibold">Payment method</p>
            <div className="flex flex-wrap gap-2">
              {PAYMENT_METHODS.map((method) => (
                <button
                  key={method}
                  type="button"
                  onClick={() =>
                    setForm((f) => ({ ...f, payment_method: f.payment_method === method ? "" : method }))
                  }
                  className={cn(
                    "rounded-full border px-3.5 py-1.5 text-xs font-semibold transition",
                    form.payment_method === method
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-white",
                  )}
                >
                  {method}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              Shows on the meetup card and pre-fills the sale when you ring it up.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold">Status</span>
              <select value={form.status} onChange={set("status")} className={inputClass}>
                {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold">Notes</span>
              <input value={form.notes} onChange={set("notes")} placeholder="Optional" className={inputClass} />
            </label>
          </div>

          {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-primary-foreground disabled:opacity-60"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {meetup ? "Save changes" : "Schedule meetup"}
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}