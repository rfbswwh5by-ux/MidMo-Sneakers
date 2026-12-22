import { useState } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, MapPin, Pencil, RotateCcw, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import StatusPill from "@/components/shared/StatusPill";
import ConfirmDialog from "@/components/mgmt/ConfirmDialog";
import EditSaleDialog from "@/components/mgmt/EditSaleDialog";
import { formatDate, formatTime, money } from "@/lib/format";
import { cancelOrder, deleteOrder, deleteReversedOrder, markOrderPaid, reverseOrder, reverseSale } from "@/lib/server-fns";
import { friendlyError, markStale } from "@/lib/sync";
import { cn } from "@/lib/utils";

export default function OrderDetailDialog({ order, onOpenChange, canReverse, canViewFinancials, onChanged }) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState("");
  const [target, setTarget] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [meetupAction, setMeetupAction] = useState("reopen");
  const [confirm, setConfirm] = useState("");

  if (!order) return null;

  const active = order.sales.filter((sale) => sale.status !== "reversed");
  const profit = active.reduce((sum, sale) => sum + (Number(sale.gross_profit) || 0), 0);
  const targetSale = order.sales.find((sale) => sale.id === target);
  const units = order.sales.reduce((sum, sale) => sum + (Number(sale.quantity) || 0), 0);
  const pending = active.some((sale) => sale.payment_status === "Pending");
  const first = order.sales[0] ?? {};
  const spot = [first.meetup_location, first.meetup_time ? formatTime(first.meetup_time) : ""].filter(Boolean).join(" · ");

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["sales"] });
    markStale(queryClient, ["inventory", "dashboard", "reports", "meetups"]);
  };

  const close = () => {
    setMode("");
    setTarget("");
    setReason("");
    setError("");
    onChanged?.();
  };

  const run = async (kind) => {
    if (reason.trim().length < 2) {
      setError("Add a reason first.");
      return;
    }
    setBusy(kind);
    setError("");
    try {
      if (kind === "order") {
        await reverseOrder({
          data: { order_id: first.order_id, reason: reason.trim(), meetup_action: meetupAction },
        });
      } else {
        await reverseSale({
          data: { sale_id: target, reason: reason.trim(), meetup_action: meetupAction },
        });
      }
      refresh();
      close();
    } catch (err) {
      setError(friendlyError(err, "Could not reverse this sale."));
    } finally {
      setBusy("");
    }
  };

  const cancelAndRelease = async () => {
    setBusy("cancel");
    setError("");
    try {
      await cancelOrder({ data: { order_id: first.order_id } });
      setConfirm("");
      refresh();
      close();
    } catch (err) {
      setError(friendlyError(err, "Could not cancel this sale."));
    } finally {
      setBusy("");
    }
  };

  // Gone from the list immediately, restored with a message only if the delete
  // actually fails.
  const removeOrder = async () => {
    const orderId = first.order_id;
    const snapshot = queryClient.getQueryData(["sales"]);
    setError("");
    setConfirm("");
    queryClient.setQueryData(["sales"], (current) =>
      Array.isArray(current) ? current.filter((sale) => sale.order_id !== orderId) : current,
    );
    markStale(queryClient, ["inventory", "dashboard", "reports", "meetups", "settle-up"]);
    onOpenChange(false);
    try {
      await deleteOrder({ data: { order_id: orderId } });
    } catch (err) {
      queryClient.setQueryData(["sales"], snapshot);
      toast.error(friendlyError(err, "Could not delete this sale."));
    }
  };

  const removeReversed = async () => {
    const orderId = first.order_id || "";
    const ids = new Set(order.sales.map((sale) => sale.id));
    const snapshot = queryClient.getQueryData(["sales"]);
    setError("");
    setConfirm("");
    queryClient.setQueryData(["sales"], (current) =>
      Array.isArray(current) ? current.filter((sale) => !ids.has(sale.id)) : current,
    );
    markStale(queryClient, ["dashboard", "reports", "activity", "meetups"]);
    onOpenChange(false);
    try {
      await deleteReversedOrder({ data: { order_id: orderId, sale_id: first.id } });
      queryClient.invalidateQueries({ queryKey: ["sales"] });
    } catch (err) {
      queryClient.setQueryData(["sales"], snapshot);
      toast.error(friendlyError(err, "Could not delete this reversed order."));
    }
  };

  const markPaid = async () => {
    setBusy("paid");
    setError("");
    try {
      await markOrderPaid({ data: { order_id: first.order_id } });
      refresh();
      close();
    } catch (err) {
      setError(friendlyError(err, "Could not mark this order paid."));
    } finally {
      setBusy("");
    }
  };

  return (
    <>
      <Dialog open={Boolean(order) && !editing} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">{order.customer || "Walk-in"}</DialogTitle>
            <DialogDescription>
              {formatDate(order.date)} · {units} item{units === 1 ? "" : "s"} · {order.method || "—"}
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap items-center gap-2">
            <StatusPill status={pending ? "Pending" : "Paid"} />
            {spot && (
              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-[11px] font-semibold text-muted-foreground">
                <MapPin className="h-3 w-3" /> {spot}
              </span>
            )}
          </div>

          <div className="space-y-1.5">
            {order.sales.map((sale) => (
              <div
                key={sale.id}
                className={cn("rounded-xl border border-border px-3 py-2.5", sale.status === "reversed" && "opacity-60")}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{sale.product_name}</p>
                    <p className="text-xs text-muted-foreground">
                      Size {sale.size || "—"} · {sale.quantity} × {money(sale.sale_price)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className={cn("text-sm font-bold", sale.status === "reversed" && "line-through")}>
                      {money((Number(sale.sale_price) || 0) * (Number(sale.quantity) || 0))}
                    </p>
                    {sale.status === "reversed" && <StatusPill status="reversed" />}
                  </div>
                </div>
                {sale.status !== "reversed" && canReverse && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode("item");
                      setTarget(sale.id);
                      setReason("");
                      setError("");
                    }}
                    className="mt-1.5 text-[11px] font-semibold text-muted-foreground underline-offset-2 hover:text-red-600 hover:underline"
                  >
                    Reverse this item
                  </button>
                )}
                {sale.status === "reversed" && sale.reversal_reason && (
                  <p className="mt-1 text-[11px] text-muted-foreground">Reversed: {sale.reversal_reason}</p>
                )}
              </div>
            ))}
          </div>

          <dl className="divide-y divide-border text-sm">
            {[
              ["Total", money(order.total)],
              ...(canViewFinancials ? [["Gross profit", money(profit)]] : []),
              ["Payment", `${first.payment_method || "—"} · ${pending ? "Pending" : "Paid"}`],
              ["Recorded by", first.recorded_by],
              ["Notes", first.notes],
            ]
              .filter(([, value]) => value !== undefined && value !== "" && value !== null)
              .map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-4 py-2.5">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="text-right font-medium">{String(value)}</dd>
                </div>
              ))}
          </dl>

          {pending && active.length > 0 && (
            <button
              type="button"
              onClick={markPaid}
              disabled={Boolean(busy)}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-emerald-600 text-sm font-bold text-white disabled:opacity-60"
            >
              {busy === "paid" ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              Mark as paid
            </button>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full border border-border bg-white text-sm font-semibold"
            >
              <Pencil className="h-4 w-4" /> Edit sale
            </button>
            {canReverse && active.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMode("order");
                  setTarget("");
                  setReason("");
                  setError("");
                }}
                className="h-11 rounded-full border border-red-200 bg-red-50 text-sm font-semibold text-red-700"
              >
                Reverse order
              </button>
            )}
          </div>

          {canReverse && active.length > 0 && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setConfirm("cancel")}
                disabled={Boolean(busy)}
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full border border-border bg-white text-sm font-semibold disabled:opacity-60"
              >
                <RotateCcw className="h-4 w-4" /> Cancel & release
              </button>
              <button
                type="button"
                onClick={() => setConfirm("delete")}
                disabled={Boolean(busy)}
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full border border-red-200 bg-red-50 text-sm font-semibold text-red-700 disabled:opacity-60"
              >
                <Trash2 className="h-4 w-4" /> Delete
              </button>
            </div>
          )}

          {canReverse && active.length === 0 && (
            <button
              type="button"
              onClick={() => setConfirm("delete-reversed")}
              disabled={Boolean(busy)}
              className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-full border border-red-200 bg-red-50 text-sm font-semibold text-red-700 disabled:opacity-60"
            >
              <Trash2 className="h-4 w-4" /> Delete reversed order
            </button>
          )}

          {error && <p className="text-xs font-medium text-red-600">{error}</p>}

          {mode && (
            <div className="rounded-xl border border-border p-3.5">
              <p className="text-xs font-semibold">
                {mode === "order"
                  ? "Reverse the whole order"
                  : `Reverse ${targetSale?.product_name} size ${targetSale?.size}`}
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {mode === "order"
                  ? "Every item goes back into stock. Choose what happens to the meetup it came from."
                  : "The item goes back into stock. The original record stays in your history."}
              </p>

              {mode === "order" && first.meetup_id && (
                <div className="mt-2 space-y-1.5">
                  {[
                    {
                      value: "reopen",
                      label: "Reopen the meetup as Scheduled",
                      hint: "The hold goes back on those pairs, so they show as reserved again.",
                    },
                    {
                      value: "cancel",
                      label: "Cancel the meetup",
                      hint: "The hold is released. Those pairs stay free.",
                    },
                  ].map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setMeetupAction(option.value)}
                      className={cn(
                        "w-full rounded-xl border px-3 py-2 text-left transition",
                        meetupAction === option.value ? "border-primary bg-primary/5" : "border-border bg-white",
                      )}
                    >
                      <span className="block text-[11px] font-bold">{option.label}</span>
                      <span className="block text-[10px] leading-snug text-muted-foreground">{option.hint}</span>
                    </button>
                  ))}
                </div>
              )}
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={2}
                placeholder="Reason (required)"
                className="mt-2 w-full rounded-lg border border-border px-3 py-2 text-[16px] outline-none focus:border-primary sm:text-sm"
              />
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMode("");
                    setTarget("");
                    setReason("");
                    setError("");
                  }}
                  className="h-10 flex-1 rounded-full border border-border bg-white text-sm font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => run(mode)}
                  disabled={Boolean(busy)}
                  className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-full border border-red-200 bg-red-50 text-sm font-semibold text-red-700 disabled:opacity-60"
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  Reverse
                </button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <EditSaleDialog
        order={order}
        open={editing}
        onOpenChange={(open) => {
          setEditing(open);
          if (!open) onChanged?.();
        }}
        onSaved={onChanged}
      />

      <ConfirmDialog
        open={Boolean(confirm)}
        onOpenChange={(open) => !open && setConfirm("")}
        title={
          confirm === "delete-reversed"
            ? "Delete this reversed order?"
            : confirm === "delete"
              ? "Delete this sale?"
              : "Cancel this sale and release the hold?"
        }
        description={
          confirm === "delete-reversed"
            ? "This permanently removes the reversed order from your Sales history. Its items were already put back into stock when it was reversed, so inventory does not change. Any meetup still linked to it is kept and simply unlinked."
            : confirm === "delete"
            ? "The items go back into stock and the order is removed. The linked meetup is canceled too."
            : "The items go back into stock, the order is marked reversed, and the linked meetup is canceled so nothing stays reserved."
        }
        confirmLabel={confirm === "cancel" ? "Cancel sale" : "Delete"}
        tone="danger"
        busy={Boolean(busy)}
        onConfirm={() =>
          confirm === "delete-reversed" ? removeReversed() : confirm === "delete" ? removeOrder() : cancelAndRelease()
        }
      />
    </>
  );
}