import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Clock, Loader2, MapPin, Pencil, ReceiptText, Wallet, X } from "lucide-react";
import RescheduleButton from "@/components/mgmt/RescheduleButton";
import StatusPill from "@/components/shared/StatusPill";
import { formatTime, money } from "@/lib/format";
import { updateMeetupStatus } from "@/lib/server-fns";
import { friendlyError, markStale } from "@/lib/sync";

const OPEN_STATUSES = ["Scheduled", "Confirmed"];

const pill =
  "inline-flex h-9 items-center justify-center gap-1 rounded-full border border-border bg-white px-3 text-[11px] font-semibold disabled:opacity-50";

// One meetup on a calendar day: what they want, where to meet, and the actions
// you need without leaving the calendar.
export default function CalendarMeetupRow({ meetup, onOpen, onEdit, onRecordSale, onChanged }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const items = meetup.items ?? [];
  const total = items.reduce((sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 1), 0);
  const isOpen = OPEN_STATUSES.includes(meetup.status);
  const paid = meetup.payment_status === "Paid";
  const canRecord = !meetup.sale_order_id && !["Canceled", "No-show"].includes(meetup.status);

  const setStatus = async (key, status, paymentStatus) => {
    setBusy(key);
    setError("");
    try {
      const updated = await updateMeetupStatus({
        data: { id: meetup.id, status, payment_status: paymentStatus },
      });
      markStale(queryClient, ["inventory", "dashboard"]);
      onChanged(updated);
    } catch (err) {
      setError(friendlyError(err, "Could not update this meetup."));
    } finally {
      setBusy("");
    }
  };

  return (
    <article className="rounded-2xl border border-border bg-white p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-bold text-primary">
            <Clock className="h-3.5 w-3.5" />
            {meetup.time ? formatTime(meetup.time) : "No time set"}
          </p>
          <p className="mt-0.5 truncate text-base font-extrabold tracking-tight">{meetup.customer_name}</p>
          {meetup.location && (
            <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted-foreground">
              <MapPin className="h-3 w-3 shrink-0" /> {meetup.location}
            </p>
          )}
          {meetup.payment_method && (
            <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
              <Wallet className="h-2.5 w-2.5" /> {meetup.payment_method}
            </span>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <StatusPill status={meetup.status} />
          {paid && <span className="text-[10px] font-bold text-emerald-700">Paid</span>}
          {isOpen && !meetup.sale_order_id && (
            <RescheduleButton meetup={meetup} onSaved={onChanged} compact />
          )}
        </div>
      </div>

      {items.length > 0 && (
        <ul className="mt-2.5 space-y-1 rounded-xl bg-muted/50 p-2.5">
          {items.map((item, index) => (
            <li key={`${item.variant_id}-${index}`} className="flex items-center justify-between gap-2 text-xs">
              <span className="min-w-0 truncate font-medium">
                {item.product_name}
                <span className="text-muted-foreground">
                  {" · "}
                  {[item.color, item.size ? `size ${item.size}` : ""].filter(Boolean).join(" · ")}
                </span>
              </span>
              <span className="shrink-0 font-bold">×{Number(item.quantity) || 1}</span>
            </li>
          ))}
        </ul>
      )}

      {canRecord && (
        <button
          type="button"
          onClick={() => onRecordSale(meetup)}
          className="mt-2.5 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-full bg-primary text-xs font-bold text-primary-foreground"
        >
          <ReceiptText className="h-3.5 w-3.5" />
          Record sale{total > 0 ? ` · ${money(total)}` : ""}
        </button>
      )}

      <div className="mt-2 flex flex-wrap gap-1.5">
        <button type="button" onClick={() => onOpen(meetup)} className={pill}>
          Open
        </button>
        <button type="button" onClick={() => onEdit(meetup)} className={pill}>
          <Pencil className="h-3 w-3" /> Edit
        </button>
        {meetup.status !== "Canceled" && (
          <button
            type="button"
            onClick={() => setStatus("paid", meetup.status, paid ? "Unpaid" : "Paid")}
            disabled={Boolean(busy)}
            className={pill}
          >
            {busy === "paid" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Wallet className="h-3 w-3" />}
            {paid ? "Mark unpaid" : "Mark paid"}
          </button>
        )}
        {isOpen && (
          <>
            <button
              type="button"
              onClick={() => setStatus("done", "Completed", meetup.payment_status)}
              disabled={Boolean(busy)}
              className={pill}
            >
              {busy === "done" ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />}
              Complete
            </button>
            <button
              type="button"
              onClick={() => setStatus("cancel", "Canceled", meetup.payment_status)}
              disabled={Boolean(busy)}
              className={`${pill} text-muted-foreground`}
            >
              {busy === "cancel" ? <Loader2 className="h-3 w-3 animate-spin" /> : <X className="h-3 w-3" />}
              Cancel
            </button>
          </>
        )}
      </div>

      {error && <p className="mt-1.5 text-[11px] font-medium text-red-600">{error}</p>}
    </article>
  );
}