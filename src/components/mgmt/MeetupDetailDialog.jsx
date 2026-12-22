import { useState } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, MapPin, Pencil, ReceiptText, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import ConfirmDialog from "@/components/mgmt/ConfirmDialog";
import CopyMeetupButton from "@/components/mgmt/CopyMeetupButton";
import MeetupQuickActions from "@/components/mgmt/MeetupQuickActions";
import StatusPill from "@/components/shared/StatusPill";
import { formatDayLabel, formatTime, money } from "@/lib/format";
import { deleteMeetup, updateMeetupStatus } from "@/lib/server-fns";
import { markStale } from "@/lib/sync";

export default function MeetupDetailDialog({ meetup, onOpenChange, onEdit, onChanged, onDeleted, onRecordSale }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");

  if (!meetup) return null;

  const items = meetup.items ?? [];
  const total = items.reduce((sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 1), 0);
  const open = ["Scheduled", "Confirmed"].includes(meetup.status);
  const hasSale = Boolean(meetup.sale_order_id);
  const canRecordSale = !hasSale && !["Canceled", "No-show"].includes(meetup.status);
  const mapsUrl = meetup.location
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(meetup.location)}`
    : "";

  const setStatus = async (status, paymentStatus, key = status) => {
    setBusy(key);
    setError("");
    try {
      const updated = await updateMeetupStatus({ data: { id: meetup.id, status, payment_status: paymentStatus } });
      markStale(queryClient, ["inventory", "dashboard"]);
      onChanged(updated);
    } catch (err) {
      setError(err?.message || "Could not update this meetup.");
    } finally {
      setBusy("");
    }
  };

  // The meetup leaves the list, the calendar and Today's Prep the moment you
  // confirm, and only comes back if the server refuses the delete.
  const remove = async () => {
    const id = meetup.id;
    const snapshot = queryClient.getQueryData(["meetups"]);
    setConfirmDelete(false);
    setError("");
    onDeleted(id);
    onOpenChange(false);
    try {
      await deleteMeetup({ data: { id } });
      markStale(queryClient, ["inventory", "dashboard"]);
    } catch (err) {
      queryClient.setQueryData(["meetups"], snapshot);
      toast.error(err?.message || "Could not delete this meetup.");
    }
  };

  return (
    <Dialog open={Boolean(meetup)} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">{meetup.customer_name}</DialogTitle>
          <DialogDescription>
            {formatDayLabel(meetup.date)}
            {meetup.time ? ` · ${formatTime(meetup.time)}` : ""}
            {meetup.location ? ` · ${meetup.location}` : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <StatusPill status={meetup.status} dot />
          <StatusPill status={meetup.payment_status || "Unpaid"} />
          {meetup.payment_method && (
            <span className="rounded-full border border-border bg-white px-2.5 py-1 text-[11px] font-semibold">
              {meetup.payment_method}
            </span>
          )}
          {meetup.customer_phone && <span className="text-xs text-muted-foreground">{meetup.customer_phone}</span>}
          {mapsUrl && (
            <a
              href={mapsUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-full border border-border bg-white px-2.5 py-1 text-[11px] font-semibold text-primary"
            >
              <MapPin className="h-3 w-3" /> Maps
            </a>
          )}
        </div>

        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">What they're buying</p>
          {items.length === 0 ? (
            <p className="rounded-xl bg-muted/60 px-3 py-3 text-sm text-muted-foreground">Nothing picked yet.</p>
          ) : (
            <div className="space-y-1.5">
              {items.map((item, index) => (
                <div key={`${item.variant_id}-${index}`} className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{item.product_name}</p>
                    <p className="text-xs text-muted-foreground">
                      {[item.color, `Size ${item.size || "—"}`].filter(Boolean).join(" · ")} · {Number(item.quantity) || 1} × {money(item.price)}
                    </p>
                  </div>
                  <p className="shrink-0 text-sm font-bold">{money((Number(item.price) || 0) * (Number(item.quantity) || 1))}</p>
                </div>
              ))}
              <p className="text-right text-xs font-semibold text-muted-foreground">Total {money(total)}</p>
            </div>
          )}
        </div>

        {meetup.notes && (
          <div className="rounded-xl bg-muted/60 px-3 py-2.5">
            <p className="text-xs font-semibold">Notes</p>
            <p className="mt-0.5 text-sm text-muted-foreground">{meetup.notes}</p>
          </div>
        )}

        {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}

        {canRecordSale && (
          <button
            type="button"
            onClick={() => onRecordSale?.(meetup)}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-primary-foreground"
          >
            <ReceiptText className="h-4 w-4" />
            Record sale{total > 0 ? ` · ${money(total)}` : ""}
          </button>
        )}
        <CopyMeetupButton meetup={meetup} full />
        <MeetupQuickActions meetup={meetup} className="mt-2" />

        {hasSale && (
          <p className="rounded-xl bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
            This meetup is already in Sales. Reverse that sale first if something changed.
          </p>
        )}

        <div className="grid grid-cols-2 gap-2">
          {meetup.status === "Scheduled" && (
            <button
              type="button"
              onClick={() => setStatus("Confirmed")}
              disabled={Boolean(busy)}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-primary text-sm font-semibold text-primary-foreground disabled:opacity-60"
            >
              {busy === "Confirmed" && <Loader2 className="h-4 w-4 animate-spin" />}
              Confirm
            </button>
          )}
          {open && (
            <button
              type="button"
              onClick={() => setStatus("Completed")}
              disabled={Boolean(busy)}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-border bg-white text-sm font-semibold disabled:opacity-60"
            >
              {busy === "Completed" && <Loader2 className="h-4 w-4 animate-spin" />}
              Completed
            </button>
          )}
          {meetup.status !== "Canceled" && (
            <button
              type="button"
              onClick={() => setStatus(meetup.status, meetup.payment_status === "Paid" ? "Unpaid" : "Paid", "paid")}
              disabled={Boolean(busy)}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-border bg-white text-sm font-semibold disabled:opacity-60"
            >
              {busy === "paid" && <Loader2 className="h-4 w-4 animate-spin" />}
              {meetup.payment_status === "Paid" ? "Mark unpaid" : "Mark paid"}
            </button>
          )}
          <button
            type="button"
            onClick={() => onEdit(meetup)}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full border border-border bg-white text-sm font-semibold"
          >
            <Pencil className="h-4 w-4" /> Edit
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1">
          {open && (
            <>
              <button
                type="button"
                onClick={() => setStatus("Canceled")}
                disabled={Boolean(busy)}
                className="inline-flex h-8 items-center text-xs font-semibold text-muted-foreground transition hover:text-foreground disabled:opacity-60"
              >
                {busy === "Canceled" ? "Canceling…" : "Cancel meetup"}
              </button>
              <button
                type="button"
                onClick={() => setStatus("No-show")}
                disabled={Boolean(busy)}
                className="inline-flex h-8 items-center text-xs font-semibold text-muted-foreground transition hover:text-foreground disabled:opacity-60"
              >
                {busy === "No-show" ? "Saving…" : "No-show"}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="inline-flex h-8 items-center gap-1 text-xs font-semibold text-muted-foreground transition hover:text-red-600"
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </button>
        </div>

        <ConfirmDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          title="Delete this meetup?"
          description={`${meetup.customer_name} on ${formatDayLabel(meetup.date)} will be removed.`}
          confirmLabel="Delete"
          tone="danger"
          busy={busy === "delete"}
          onConfirm={remove}
        />
      </DialogContent>
    </Dialog>
  );
}