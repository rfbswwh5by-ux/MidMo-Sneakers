import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Banknote, Loader2, Smartphone, Wallet } from "lucide-react";
import { money } from "@/lib/format";
import { getSettleUp } from "@/lib/server-fns";

// The nightly close-out: what came in, by how it was paid, and what is still owed.
export default function SettleUpCard() {
  const { data, isLoading } = useQuery({ queryKey: ["settle-up"], queryFn: () => getSettleUp() });

  return (
    <section className="mt-4 rounded-2xl border border-border bg-white p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-bold">Tonight's settle-up</h2>
        <span className="text-[11px] font-semibold text-muted-foreground">Today</span>
      </div>

      {isLoading || !data ? (
        <div className="grid place-items-center py-8 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : data.total === 0 && data.pendingCount === 0 && data.unpaid.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">Nothing recorded today yet.</p>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-emerald-50 px-3 py-2.5">
              <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                <Banknote className="h-3 w-3" /> Cash
              </p>
              <p className="mt-0.5 text-lg font-extrabold tabular-nums text-emerald-900">{money(data.cash)}</p>
            </div>
            <div className="rounded-xl bg-primary/5 px-3 py-2.5">
              <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-primary">
                <Smartphone className="h-3 w-3" /> Apps &amp; card
              </p>
              <p className="mt-0.5 text-lg font-extrabold tabular-nums">{money(data.digital)}</p>
            </div>
          </div>

          <div className="mt-2 flex items-baseline justify-between gap-3 rounded-xl border border-border px-3 py-2.5">
            <span className="text-xs font-semibold">Collected today</span>
            <span className="text-base font-extrabold tabular-nums">
              {money(data.total)}
              <span className="ml-1 text-[11px] font-semibold text-muted-foreground">
                · {data.units} unit{data.units === 1 ? "" : "s"}
              </span>
            </span>
          </div>

          {data.methods.length > 1 && (
            <ul className="mt-2 divide-y divide-border">
              {data.methods.map((method) => (
                <li key={method.method} className="flex items-center justify-between gap-3 py-1.5 text-xs">
                  <span className="min-w-0 truncate text-muted-foreground">
                    {method.method} · {method.units} unit{method.units === 1 ? "" : "s"}
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">{money(method.amount)}</span>
                </li>
              ))}
            </ul>
          )}

          {(data.pendingCount > 0 || data.unpaid.length > 0) && (
            <div className="mt-3 rounded-xl bg-amber-50 px-3 py-2.5">
              <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-amber-800">
                <Wallet className="h-3 w-3" /> Still owed
              </p>
              {data.pendingCount > 0 && (
                <p className="mt-0.5 text-sm font-semibold text-amber-900">
                  {money(data.pendingTotal)} on {data.pendingCount} pending sale{data.pendingCount === 1 ? "" : "s"}
                </p>
              )}
              {data.unpaid.length > 0 && (
                <ul className="mt-1.5 space-y-1">
                  {data.unpaid.map((meetup) => (
                    <li key={meetup.id}>
                      <Link
                        to="/meetups"
                        search={{ open: meetup.id }}
                        className="flex items-center justify-between gap-2 text-xs text-amber-900"
                      >
                        <span className="min-w-0 truncate">
                          {meetup.customer_name}
                          {meetup.time ? ` · ${meetup.time}` : ""}
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums">
                          {meetup.total > 0 ? money(meetup.total) : "unpaid"}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}