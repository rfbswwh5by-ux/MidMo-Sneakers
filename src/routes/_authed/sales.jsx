import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Download, Loader2, ReceiptText, RotateCcw, Search, Trash2 } from "lucide-react";
import PageHeader from "@/components/mgmt/PageHeader";
import EmptyState from "@/components/mgmt/EmptyState";
import ConfirmDialog from "@/components/mgmt/ConfirmDialog";
import StatCard from "@/components/mgmt/StatCard";
import SaleDialog from "@/components/mgmt/SaleDialog";
import OrderDetailDialog from "@/components/mgmt/OrderDetailDialog";
import StatusPill from "@/components/shared/StatusPill";
import { downloadCsv } from "@/lib/db";
import { formatDate, formatTime, money } from "@/lib/format";
import { useAccess } from "@/lib/access";
import { getSalesData } from "@/lib/data-fns";
import { friendlyError, markStale } from "@/lib/sync";
import { cancelOrder, deleteOrder, deleteReversedOrder, markOrderPaid } from "@/lib/server-fns";
import { PAYMENT_METHODS } from "@/lib/paymentMethods";
import { DATE_FIELD, DATE_INPUT } from "@/lib/inputClasses";
import { cn } from "@/lib/utils";
import { ctDateStamp, shopNameOf, shopSlug } from "@/lib/spreadsheets";
import { getBusinessSettings, getBuyerHistory } from "@/lib/server-fns";
import BuyerHistoryCard from "@/components/mgmt/BuyerHistoryCard";

export const Route = createFileRoute("/_authed/sales")({
  validateSearch: (search) => ({ new: search.new || undefined, q: typeof search.q === "string" ? search.q : undefined }),
  head: () => ({ meta: [{ title: "Sales — MidMo Sneakers" }] }),
  component: SalesPage,
});

const METHODS = PAYMENT_METHODS;

function SalesPage() {
  const search = Route.useSearch();
  const { profile } = useAccess();
  const queryClient = useQueryClient();
  const [saleOpen, setSaleOpen] = useState(Boolean(search.new));
  // Quick action "+ → Record sale" opens the sale form even if Sales is already open.
  useEffect(() => {
    if (search.new) setSaleOpen(true);
  }, [search.new]);
  useEffect(() => {
    if (search.q) setTerm(search.q);
  }, [search.q]);
  const [term, setTerm] = useState("");
  const [method, setMethod] = useState("");
  const [pay, setPay] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(null);

  const { data: settings } = useQuery({ queryKey: ["settings"], queryFn: () => getBusinessSettings() });
  const [buyerHistory, setBuyerHistory] = useState(null);

  // Repeat-buyer card: shown when the search matches a buyer's name.
  useEffect(() => {
    const name = term.trim();
    if (name.length < 2) {
      setBuyerHistory(null);
      return undefined;
    }
    let live = true;
    const timer = setTimeout(() => {
      getBuyerHistory({ data: { name } })
        .then((res) => {
          if (live) setBuyerHistory(res && (res.orders > 0 || res.meetups > 0) ? { ...res, name } : null);
        })
        .catch(() => {});
    }, 450);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [term]);

  const { data: sales = [], isLoading } = useQuery({
    queryKey: ["sales"],
    queryFn: () => getSalesData(),
  });

  const filtered = useMemo(() => {
    const q = term.trim().toLowerCase();
    return sales.filter((sale) => {
      if (q && ![sale.product_name, sale.customer_name, sale.size, sale.notes].filter(Boolean).some((v) => String(v).toLowerCase().includes(q))) return false;
      if (method && sale.payment_method !== method) return false;
      if (pay === "paid" && sale.payment_status !== "Paid") return false;
      if (pay === "pending" && sale.payment_status !== "Pending") return false;
      if (from && sale.sale_date < from) return false;
      if (to && sale.sale_date > to) return false;
      return true;
    });
  }, [sales, term, method, pay, from, to]);

  const completed = filtered.filter((sale) => sale.status !== "reversed");
  const revenue = completed.reduce((sum, sale) => sum + (Number(sale.sale_price) || 0) * (Number(sale.quantity) || 0), 0);
  const profit = completed.reduce((sum, sale) => sum + (Number(sale.gross_profit) || 0), 0);
  const unitsSold = completed.reduce((sum, sale) => sum + (Number(sale.quantity) || 0), 0);

  const orders = useMemo(() => {
    const map = new Map();
    for (const sale of filtered) {
      const key = sale.order_id || sale.id;
      const group = map.get(key) ?? {
        key,
        sales: [],
        total: 0,
        units: 0,
        active: 0,
        pending: false,
        date: sale.sale_date,
        customer: sale.customer_name || "",
        method: sale.payment_method || "",
      };
      group.sales.push(sale);
      group.units += Number(sale.quantity) || 0;
      if (sale.status !== "reversed") {
        group.active += 1;
        group.total += (Number(sale.sale_price) || 0) * (Number(sale.quantity) || 0);
        if (sale.payment_status === "Pending") group.pending = true;
      }
      map.set(key, group);
    }
    return [...map.values()].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }, [filtered]);

  // Only the list on this screen is re-read; everything else is marked out of
  // date and fetched when it is next opened.
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["sales"] });
    markStale(queryClient, ["inventory", "dashboard", "reports", "meetups"]);
  };

  const markPaid = async (order) => {
    setBusy(order.key);
    setError("");
    try {
      await markOrderPaid({ data: { order_id: order.sales[0].order_id } });
      refresh();
    } catch (err) {
      setError(friendlyError(err, "Could not mark that order paid."));
    } finally {
      setBusy("");
    }
  };

  const release = async (order) => {
    setBusy(order.key);
    setError("");
    try {
      await cancelOrder({ data: { order_id: order.sales[0].order_id } });
      refresh();
      setConfirm(null);
    } catch (err) {
      setError(friendlyError(err, "Could not release that hold."));
    } finally {
      setBusy("");
    }
  };

  // The order leaves the list the moment you confirm, and only comes back if the
  // server refuses the delete.
  const remove = async (order) => {
    const orderId = order.sales[0].order_id;
    const snapshot = queryClient.getQueryData(["sales"]);
    setError("");
    setConfirm(null);
    queryClient.setQueryData(["sales"], (current) =>
      Array.isArray(current) ? current.filter((sale) => sale.order_id !== orderId) : current,
    );
    markStale(queryClient, ["inventory", "dashboard", "reports", "meetups", "settle-up"]);
    try {
      await deleteOrder({ data: { order_id: orderId } });
    } catch (err) {
      queryClient.setQueryData(["sales"], snapshot);
      toast.error(friendlyError(err, "Could not delete that sale."));
    }
  };

  // Reversed orders already gave their stock back, so deleting one only removes
  // it from history. The server refuses anything that is not fully reversed.
  const removeReversed = async (order) => {
    const orderId = order.sales[0].order_id || "";
    const ids = new Set(order.sales.map((sale) => sale.id));
    const snapshot = queryClient.getQueryData(["sales"]);
    setError("");
    setConfirm(null);
    queryClient.setQueryData(["sales"], (current) =>
      Array.isArray(current) ? current.filter((sale) => !ids.has(sale.id)) : current,
    );
    markStale(queryClient, ["dashboard", "reports", "activity", "meetups"]);
    try {
      await deleteReversedOrder({ data: { order_id: orderId, sale_id: order.sales[0].id } });
      queryClient.invalidateQueries({ queryKey: ["sales"] });
    } catch (err) {
      queryClient.setQueryData(["sales"], snapshot);
      toast.error(friendlyError(err, "Could not delete that reversed order."));
    }
  };

  const exportCsv = () => {
    const header = ["Date", "Order", "Customer", "Product", "Size", "Qty", "Price", "Total", "Method", "Payment", "Meetup spot", "Meetup time", "Recorded by", "Status"];
    const body = filtered.map((sale) => [
      sale.sale_date || "",
      sale.order_id || "",
      sale.customer_name || "",
      sale.product_name || "",
      sale.size || "",
      Number(sale.quantity) || 0,
      Number(sale.sale_price) || 0,
      (Number(sale.sale_price) || 0) * (Number(sale.quantity) || 0),
      sale.payment_method || "",
      sale.payment_status || "",
      sale.meetup_location || "",
      sale.meetup_time ? formatTime(sale.meetup_time) : "",
      sale.recorded_by || "",
      sale.status || "",
    ]);
    downloadCsv(shopSlug(shopNameOf(settings)) + "-sales-" + ctDateStamp() + ".csv", [header, ...body]);
  };

  return (
    <>
      <PageHeader
        title="Sales"
        subtitle={
          isLoading
            ? "Loading…"
            : `${orders.length} order${orders.length === 1 ? "" : "s"} · ${completed.length} item${completed.length === 1 ? "" : "s"}`
        }
        action={
          <>
            <button type="button" onClick={exportCsv} className="grid h-10 w-10 place-items-center rounded-full border border-border bg-white" aria-label="Export sales to CSV">
              <Download className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => setSaleOpen(true)} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground">
              <ReceiptText className="h-4 w-4" /> Record sale
            </button>
          </>
        }
      />

      {isLoading ? (
        <div className="grid grid-cols-2 gap-3">
          {[0, 1].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-white" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {profile.canViewFinancials ? (
            <>
              <StatCard label="Revenue" value={money(revenue)} hint="filtered results" />
              <StatCard label="Gross profit" value={money(profit)} hint="revenue minus cost" />
            </>
          ) : (
            <>
              <StatCard label="Units sold" value={unitsSold} hint="filtered results" />
              <StatCard label="Orders" value={orders.length} hint="filtered results" />
            </>
          )}
        </div>
      )}

      <div className="relative mt-4">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder="Search product, buyer or notes"
          className="h-11 w-full rounded-xl border border-border bg-white pl-11 pr-4 text-[16px] sm:text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
        />
      </div>

      <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto pb-1">
        {[
          { value: "", label: "All" },
          { value: "paid", label: "Paid" },
          { value: "pending", label: "Pending" },
        ].map((item) => (
          <button
            key={item.value || "all"}
            type="button"
            onClick={() => setPay(item.value)}
            className={cn(
              "shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition",
              pay === item.value ? "border-primary bg-primary text-primary-foreground" : "border-border bg-white text-foreground",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-4">
        <label className={`block ${DATE_FIELD}`}>
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">From</span>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={`${DATE_INPUT} h-10 rounded-xl border border-border bg-white px-2 text-[16px] sm:text-sm outline-none focus:border-primary`} />
        </label>
        <label className={`block ${DATE_FIELD}`}>
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">To</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={`${DATE_INPUT} h-10 rounded-xl border border-border bg-white px-2 text-[16px] sm:text-sm outline-none focus:border-primary`} />
        </label>
        <label className={`block ${DATE_FIELD}`}>
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Payment</span>
          <select value={method} onChange={(e) => setMethod(e.target.value)} className="h-10 w-full min-w-0 rounded-xl border border-border bg-white px-2 text-[16px] sm:text-sm outline-none focus:border-primary">
            <option value="">All</option>
            {METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        <button
          type="button"
          onClick={() => { setTerm(""); setMethod(""); setPay(""); setFrom(""); setTo(""); }}
          className="h-10 w-full rounded-xl border border-border bg-white px-3 text-xs font-semibold sm:self-end"
        >
          Clear
        </button>
      </div>

      {buyerHistory && (
        <div className="mt-3">
          <BuyerHistoryCard history={buyerHistory} canViewFinancials={Boolean(profile.canViewFinancials)} name={buyerHistory.name} />
        </div>
      )}

      {error && <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}

      {isLoading ? (
        <div className="mt-4 space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-white" />)}</div>
      ) : orders.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            icon={ReceiptText}
            title={sales.length === 0 ? "No sales yet." : "No sales match those filters."}
            description={sales.length === 0 ? "Record an order and every item in it at once." : "Try a wider date range or reset the filters."}
            action={
              sales.length === 0 ? (
                <button type="button" onClick={() => setSaleOpen(true)} className="inline-flex h-11 items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground">
                  Record a sale
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="reset-filters"
                  onClick={() => { setTerm(""); setMethod(""); setPay(""); setFrom(""); setTo(""); }}
                  className="inline-flex h-11 items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground"
                >
                  Reset filters
                </button>
              )
            }
          />
        </div>
      ) : (
        <div className="mt-4 overflow-hidden rounded-2xl border border-border bg-white">
          <ul className="divide-y divide-border">
            {orders.map((order) => {
              const first = order.sales[0];
              const extra = order.sales.length - 1;
              return (
                <li key={order.key} className="px-3 py-2">
                  <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setSelected(order)} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-1 py-1 text-left transition hover:bg-muted/40">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">
                        {first.product_name}{extra > 0 ? ` +${extra} more` : ""}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {order.units} item{order.units === 1 ? "" : "s"} · {order.customer || "Walk-in"} · {formatDate(order.date)}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className={cn("text-sm font-bold", order.active === 0 && "text-muted-foreground line-through")}>
                        {money(order.total)}
                      </p>
                      <p className="text-[11px] text-muted-foreground">{order.method}</p>
                    </div>
                    {order.active === 0 ? (
                      <StatusPill status="reversed" />
                    ) : order.pending ? (
                      <StatusPill status="Pending" />
                    ) : null}
                  </button>
                  </div>

                  {order.pending && order.active > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5 pl-1">
                      <button
                        type="button"
                        onClick={() => markPaid(order)}
                        disabled={Boolean(busy)}
                        className="inline-flex h-8 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 text-[11px] font-bold text-emerald-700 disabled:opacity-60"
                      >
                        {busy === order.key ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />}
                        Mark paid
                      </button>
                      {profile.isOwner && (
                        <>
                          <button
                            type="button"
                            onClick={() => setConfirm({ kind: "release", order })}
                            disabled={Boolean(busy)}
                            className="inline-flex h-8 items-center gap-1 rounded-full border border-border bg-white px-2.5 text-[11px] font-bold text-muted-foreground disabled:opacity-60"
                          >
                            <RotateCcw className="h-3 w-3" /> Release hold
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirm({ kind: "delete", order })}
                            disabled={Boolean(busy)}
                            className="inline-flex h-8 items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 text-[11px] font-bold text-red-700 disabled:opacity-60"
                          >
                            <Trash2 className="h-3 w-3" /> Delete
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  {order.active === 0 && profile.isOwner && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5 pl-1">
                      <button
                        type="button"
                        onClick={() => setConfirm({ kind: "delete-reversed", order })}
                        disabled={Boolean(busy)}
                        className="inline-flex h-8 items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 text-[11px] font-bold text-red-700 disabled:opacity-60"
                      >
                        <Trash2 className="h-3 w-3" /> Delete
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <SaleDialog open={saleOpen} onOpenChange={setSaleOpen} onRecorded={refresh} />
      <OrderDetailDialog
        order={selected}
        onOpenChange={(open) => !open && setSelected(null)}
        canReverse={profile.isOwner}
        canViewFinancials={profile.canViewFinancials}
        onChanged={() => {
          refresh();
          setSelected(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(confirm)}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={
          confirm?.kind === "delete-reversed"
            ? "Delete this reversed order?"
            : confirm?.kind === "delete"
              ? "Delete this sale?"
              : "Cancel this sale and release the hold?"
        }
        description={
          confirm?.kind === "delete-reversed"
            ? "This permanently removes the reversed order from your Sales history. Its items were already put back into stock when it was reversed, so inventory does not change. Any meetup still linked to it is kept and simply unlinked."
            : confirm?.kind === "delete"
            ? "The items go back into stock and the order disappears from Sales. The linked meetup is canceled too."
            : "The items go back into stock, the order is marked reversed, and the linked meetup is canceled so nothing stays reserved."
        }
        confirmLabel={confirm?.kind === "release" ? "Cancel sale" : "Delete"}
        tone="danger"
        busy={Boolean(busy)}
        onConfirm={() =>
          confirm?.kind === "delete-reversed"
            ? removeReversed(confirm.order)
            : confirm?.kind === "delete"
              ? remove(confirm.order)
              : release(confirm.order)
        }
      />
    </>
  );
}