import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import OrderItemPicker from "@/components/mgmt/OrderItemPicker";
import { fetchInventory } from "@/lib/db";
import { getMeetupsData } from "@/lib/data-fns";
import { formatDayLabel, formatTime, money, todayISO } from "@/lib/format";
import { PAYMENT_METHODS } from "@/lib/paymentMethods";
import { recordOrder } from "@/lib/server-fns";
import { friendlyError, markStale, patchList, patchVariants, queueWrite, upsertRecord, withRetry } from "@/lib/sync";
import { cn } from "@/lib/utils";
import PriceWarning from "@/components/mgmt/PriceWarning";
import { DATE_FIELD, DATE_INPUT } from "@/lib/inputClasses";

const METHODS = PAYMENT_METHODS;

const inputClass =
  "h-11 w-full rounded-xl border border-border bg-white px-3.5 text-[16px] sm:text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15";

export default function SaleDialog({ open, onOpenChange, prefill, onRecorded }) {
  const queryClient = useQueryClient();
  // Only asked for while the dialog is open, so a closed dialog never reloads
  // inventory behind the page you're on.
  const { data: inventory } = useQuery({ queryKey: ["inventory"], queryFn: fetchInventory, enabled: open });
  const { data: meetups = [] } = useQuery({
    queryKey: ["meetups"],
    queryFn: () => getMeetupsData(),
    enabled: open,
  });

  const lockedMeetupId = prefill?.meetup_id || "";

  const [lines, setLines] = useState([]);
  const [meetupOn, setMeetupOn] = useState(false);
  const [meetupLink, setMeetupLink] = useState("");
  const [meetupLocation, setMeetupLocation] = useState("");
  const [meetupTime, setMeetupTime] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [method, setMethod] = useState("Cash");
  const [paymentStatus, setPaymentStatus] = useState("Paid");
  const [date, setDate] = useState(todayISO());
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setLines((prefill?.lines ?? []).map((line) => ({ ...line })));
    setCustomerName(prefill?.customer_name ?? "");
    setNotes(prefill?.notes ?? "");
    setDate(prefill?.date || todayISO());
    setMethod(prefill?.payment_method || "Cash");
    setPaymentStatus(prefill?.payment_status || "Paid");
    setMeetupOn(Boolean(prefill?.meetup_id || prefill?.meetup_location));
    setMeetupLink(prefill?.meetup_id || "");
    setMeetupLocation(prefill?.meetup_location || "");
    setMeetupTime(prefill?.meetup_time || "");
    setError("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, prefill?.meetup_id]);

  const setLinePrice = (index, value) =>
    setLines((list) => list.map((line, i) => (i === index ? { ...line, price: value } : line)));

  const total = lines.reduce((sum, line) => sum + (Number(line.price) || 0) * line.quantity, 0);
  const units = lines.reduce((sum, line) => sum + line.quantity, 0);
  const future = Boolean(date) && date > todayISO();
  const scheduledMeetups = meetups.filter(
    (m) => ["Scheduled", "Confirmed"].includes(m.status) && !m.sale_order_id && m.id !== lockedMeetupId,
  );

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (lines.length === 0) return setError("Add at least one item to this order.");
    if (meetupOn && !meetupLink && !customerName.trim()) {
      return setError("Add the buyer's name so the meetup has a name.");
    }

    setSaving(true);
    try {
      const saved = await queueWrite(() =>
        withRetry(() =>
          recordOrder({
            data: {
              items: lines.map((line) => ({
                product_id: line.product_id,
                variant_id: line.variant_id,
                quantity: line.quantity,
                sale_price: Number(line.price) || 0,
              })),
              payment_method: method,
              payment_status: paymentStatus,
              customer_name: customerName.trim(),
              notes,
              sale_date: date,
              meetup: meetupOn
                ? { id: meetupLink || undefined, location: meetupLocation, time: meetupTime }
                : undefined,
            },
          }),
        ),
      );

      // The new order goes straight into the cached lists; the tables it touched
      // are marked out of date instead of being reloaded here.
      if (saved?.sales?.length) {
        patchList(queryClient, "sales", (list) => (Array.isArray(list) ? [...saved.sales, ...list] : list));
        patchVariants(
          queryClient,
          Object.fromEntries(
            saved.sales.map((sale) => [
              sale.variant_id,
              (variant) => ({
                quantity: Math.max(0, (Number(variant.quantity) || 0) - (Number(sale.quantity) || 0)),
              }),
            ]),
          ),
        );
      }
      if (saved?.meetup) upsertRecord(queryClient, "meetups", saved.meetup);
      markStale(queryClient, ["inventory", "dashboard", "reports", "meetups"]);
      setLines([]);
      setCustomerName("");
      setNotes("");
      setDate(todayISO());
      setMeetupOn(false);
      setMeetupLink("");
      setMeetupLocation("");
      setMeetupTime("");
      setError("");
      onOpenChange(false);
      onRecorded?.();
    } catch (err) {
      setError(friendlyError(err, "Could not record this order."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">{lockedMeetupId ? "Confirm the sale" : "Record a sale"}</DialogTitle>
          <DialogDescription>
            {lockedMeetupId
              ? "Check the items and prices, pick how they paid, then finish."
              : "Add every item in the order. Stock and profit update together."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div>
            <p className="mb-1.5 text-xs font-semibold">Items *</p>
            {lines.length > 0 && (
              <div className="mb-2 space-y-1.5">
                {lines.map((line, index) => (
                  <div key={`${line.variant_id}-${index}`} className="rounded-xl border border-border px-3 py-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{line.product_name}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {[line.color, `Size ${line.size}`].filter(Boolean).join(" · ")} · {line.quantity} each
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setLines((list) => list.filter((_, i) => i !== index))}
                        className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-muted-foreground transition hover:text-red-600"
                        aria-label="Remove item"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <input
                        value={line.price}
                        onChange={(e) => setLinePrice(index, e.target.value)}
                        inputMode="decimal"
                        aria-label={`Price for ${line.product_name}`}
                        className="h-9 w-24 rounded-lg border border-border bg-white px-2.5 text-[16px] outline-none focus:border-primary sm:text-sm"
                      />
                      <span className="text-[11px] font-semibold text-muted-foreground">each</span>
                      <span className="ml-auto text-sm font-bold">
                        {money((Number(line.price) || 0) * line.quantity)}
                      </span>
                    </div>
                    <PriceWarning
                      price={line.price}
                      cost={inventory?.products?.find((p) => p.id === line.product_id)?.cost}
                    />
                  </div>
                ))}
              </div>
            )}
            {!lockedMeetupId && (
              <OrderItemPicker
                inventory={inventory}
                loading={!inventory}
                lines={lines}
                onAdd={(line) => setLines((list) => [...list, line])}
                addLabel="Add to order"
              />
            )}
          </div>

          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold">Buyer name (optional)</span>
            <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Walk-in" className={inputClass} />
          </label>

          {lockedMeetupId ? (
            <div className="rounded-xl border border-primary/30 bg-primary/5 px-3.5 py-3">
              <p className="text-xs font-semibold">Linked meetup</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {[formatDayLabel(date), formatTime(meetupTime), meetupLocation].filter(Boolean).join(" · ")}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Completing this marks the meetup completed and frees the held stock.
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-border p-3.5">
              <button
                type="button"
                onClick={() => setMeetupOn((value) => !value)}
                className="flex w-full items-center justify-between gap-3 text-left"
              >
                <span>
                  <span className="block text-xs font-semibold">Add meetup details</span>
                  <span className="text-[11px] text-muted-foreground">Log who you met and where, without leaving this sale</span>
                </span>
                <span className={cn("relative h-5 w-9 shrink-0 rounded-full transition", meetupOn ? "bg-primary" : "bg-muted")}>
                  <span
                    className={cn(
                      "absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform",
                      meetupOn && "translate-x-4",
                    )}
                  />
                </span>
              </button>

              {meetupOn && (
                <div className="mt-3">
                  {scheduledMeetups.length > 0 && (
                    <label className="block">
                      <span className="mb-1.5 block text-xs font-semibold">Scheduled meetup</span>
                      <select value={meetupLink} onChange={(e) => setMeetupLink(e.target.value)} className={inputClass}>
                        <option value="">Create a new one</option>
                        {scheduledMeetups.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.customer_name} · {formatDayLabel(m.date)}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {!meetupLink && (
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="block">
                        <span className="mb-1.5 block text-xs font-semibold">Meeting spot</span>
                        <input
                          value={meetupLocation}
                          onChange={(e) => setMeetupLocation(e.target.value)}
                          placeholder="Where you met"
                          className={inputClass}
                        />
                      </label>
                      <label className={`block ${DATE_FIELD}`}>
                        <span className="mb-1.5 block text-xs font-semibold">Time</span>
                        <input type="time" value={meetupTime} onChange={(e) => setMeetupTime(e.target.value)} className={`${inputClass} ${DATE_INPUT}`} />
                      </label>
                    </div>
                  )}

                  <p className="mt-2 text-[11px] text-muted-foreground">
                    {meetupLink
                      ? "That meetup will be marked completed and paid."
                      : "A completed meetup with these items is added to Meetups."}
                  </p>
                </div>
              )}
            </div>
          )}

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
            <div className={`block ${DATE_FIELD}`}>
              <span className="mb-1.5 block text-xs font-semibold">Sale date</span>
              {lockedMeetupId ? (
                <p className="flex h-11 items-center rounded-xl border border-border bg-muted/40 px-3.5 text-sm font-semibold">
                  Today · {formatDayLabel(todayISO())}
                </p>
              ) : (
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${inputClass} ${DATE_INPUT}`} />
              )}
            </div>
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

          <div className="flex items-center justify-between rounded-xl bg-muted/60 px-4 py-3">
            <p className="text-xs font-semibold text-muted-foreground">
              {units} item{units === 1 ? "" : "s"}
            </p>
            <p className="text-lg font-bold">{money(total)}</p>
          </div>

          {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-primary-foreground disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            {saving ? "Saving…" : `Complete sale${lines.length > 1 ? ` · ${lines.length} items` : ""}`}
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}