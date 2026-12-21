import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Loader2 } from "lucide-react";
import PageHeader from "@/components/mgmt/PageHeader";
import StatCard from "@/components/mgmt/StatCard";
import EmptyState from "@/components/mgmt/EmptyState";
import SettleUpCard from "@/components/mgmt/SettleUpCard";
import { useAccess } from "@/lib/access";
import { addDaysISO, formatDayLabel, money, todayISO } from "@/lib/format";
import { DATE_FIELD, DATE_INPUT } from "@/lib/inputClasses";
import { getReports } from "@/lib/server-fns";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authed/reports")({
  head: () => ({ meta: [{ title: "Reports — MidMo Sneakers" }] }),
  component: ReportsPage,
});

const weekStart = (iso) => {
  const day = new Date(`${iso}T12:00:00Z`).getUTCDay();
  return addDaysISO(iso, -day);
};

function ReportsPage() {
  const { profile } = useAccess();
  const today = todayISO();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [preset, setPreset] = useState("all");
  const [group, setGroup] = useState("day");

  const { data, isLoading } = useQuery({
    queryKey: ["reports", from, to],
    queryFn: () => getReports({ data: { from: from || undefined, to: to || undefined } }),
    enabled: profile.canViewFinancials,
  });

  const series = useMemo(() => {
    const days = (data?.daily ?? []).filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(String(day.date)));
    const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
    if (group === "day") return sorted.slice(-14).reverse();

    // Weekly rolls every day into the week that starts on its Sunday.
    const weeks = new Map();
    for (const day of sorted) {
      const start = weekStart(day.date);
      const current = weeks.get(start) ?? { date: start, revenue: 0, profit: 0, units: 0 };
      current.revenue += Number(day.revenue) || 0;
      current.profit += Number(day.profit) || 0;
      current.units += Number(day.units) || 0;
      weeks.set(start, current);
    }
    return [...weeks.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
  }, [data, group]);

  const peak = Math.max(...series.map((row) => row.revenue), 1);

  const presets = useMemo(
    () => [
      { value: "today", label: "Today", from: today, to: today },
      { value: "week", label: "This Week", from: weekStart(today), to: today },
      { value: "month", label: "This Month", from: `${today.slice(0, 8)}01`, to: today },
      { value: "all", label: "All Time", from: "", to: "" },
    ],
    [today],
  );

  const applyPreset = (item) => {
    setPreset(item.value);
    setFrom(item.from);
    setTo(item.to);
  };

  if (!profile.canViewFinancials) {
    return (
      <>
        <PageHeader title="Reports" />
        <EmptyState
          icon={BarChart3}
          title="Financial reports are restricted."
          description="The owner controls who can see revenue and profit. Ask them to enable financial access for your account."
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Reports"
        subtitle={from || to ? "Filtered by your dates" : "All completed sales, all time"}
      />

      <SettleUpCard />

      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
        {presets.map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={() => applyPreset(item)}
            className={cn(
              "shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition",
              preset === item.value
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-white text-foreground",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className={`block ${DATE_FIELD}`}>
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">From</span>
          <input
            type="date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              setPreset("");
            }}
            className={`${DATE_INPUT} h-10 rounded-xl border border-border bg-white px-2.5 text-[16px] sm:text-sm outline-none focus:border-primary`}
          />
        </label>
        <label className={`block ${DATE_FIELD}`}>
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">To</span>
          <input
            type="date"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              setPreset("");
            }}
            className={`${DATE_INPUT} h-10 rounded-xl border border-border bg-white px-2.5 text-[16px] sm:text-sm outline-none focus:border-primary`}
          />
        </label>
      </div>

      <p className="mt-2 text-[11px] text-muted-foreground">Leave the dates blank to include everything.</p>

      {isLoading || !data ? (
        <div className="mt-6 grid place-items-center py-16 text-muted-foreground">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : data.saleCount === 0 ? (
        <div className="mt-6">
          <EmptyState icon={BarChart3} title="No sales in this range." description="Record a sale and your reports build themselves." />
        </div>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <StatCard label="Revenue" value={money(data.revenue)} hint={`${data.units} units`} />
            <StatCard label="Cost of goods" value={money(data.cogs)} hint="from sale records" />
            <StatCard label="Gross profit" value={money(data.grossProfit)} hint="revenue minus cost" />
            <StatCard
              label="Average order"
              value={money(data.averageOrder ?? 0)}
              hint={`${data.orderCount ?? data.saleCount} order${(data.orderCount ?? data.saleCount) === 1 ? "" : "s"}`}
            />
          </div>

          <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
            Gross profit is revenue minus the cost recorded at the time of each sale. It is not net profit: operating expenses aren't tracked in this app.
          </p>

          <section className="mt-4 rounded-2xl border border-border bg-white p-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-bold">Sales by {group === "day" ? "day" : "week"}</h2>
              <div className="flex shrink-0 gap-0.5 rounded-full bg-muted p-0.5">
                {[{ value: "day", label: "Daily" }, { value: "week", label: "Weekly" }].map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setGroup(option.value)}
                    className={cn(
                      "rounded-full px-3 py-1 text-[11px] font-semibold transition",
                      group === option.value ? "bg-white text-foreground shadow-sm" : "text-muted-foreground",
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            {series.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">Nothing sold in this range.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {series.map((row) => (
                  <li key={row.date}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-xs font-semibold">
                        {group === "day" ? formatDayLabel(row.date) : `Week of ${formatDayLabel(row.date)}`}
                      </span>
                      <span className="shrink-0 text-xs font-bold">{money(row.revenue)}</span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${Math.max(3, Math.round((row.revenue / peak) * 100))}%` }}
                      />
                    </div>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">
                      {row.units} sold · {money(row.profit)} profit
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="mt-3 rounded-2xl border border-border bg-white">
            <h2 className="border-b border-border px-4 py-3 text-sm font-bold">Best sellers</h2>
            <ul className="divide-y divide-border">
              {data.bestSellers.map((item) => (
                <li key={item.name} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  <span className="min-w-0 truncate">{item.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{item.units} sold · {money(item.revenue)}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-3 rounded-2xl border border-border bg-white">
            <h2 className="border-b border-border px-4 py-3 text-sm font-bold">Sales by team member</h2>
            <ul className="divide-y divide-border">
              {data.byMember.map((member) => (
                <li key={member.name} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  <span className="min-w-0 truncate">{member.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{member.sales} items · {money(member.revenue)}</span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </>
  );
}