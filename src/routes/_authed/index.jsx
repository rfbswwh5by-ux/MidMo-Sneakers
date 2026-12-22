import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, CalendarPlus, CircleAlert, Package, PackagePlus, ReceiptText, TrendingUp, Wallet } from "lucide-react";
import GettingStarted from "@/components/mgmt/GettingStarted";
import HomeScreenHelp from "@/components/mgmt/HomeScreenHelp";
import StatCard from "@/components/mgmt/StatCard";
import DailyRecapCard from "@/components/mgmt/DailyRecapCard";
import { formatDate, formatTime, money } from "@/lib/format";
import { useAccess } from "@/lib/access";
import { getDashboard } from "@/lib/server-fns";

export const Route = createFileRoute("/_authed/")({
  ssr: false,
  head: () => ({ meta: [{ title: "Overview — MidMo Sneakers" }] }),
  component: OverviewPage,
});

const QUICK = [
  { label: "New meetup", icon: CalendarPlus, to: "/meetups", search: { new: "1" } },
  { label: "Record sale", icon: ReceiptText, to: "/sales", search: { new: "1" } },
  { label: "Receive delivery", icon: PackagePlus, to: "/restock" },
];

function OverviewPage() {
  const { person, profile } = useAccess();
  // Cached in memory, so coming back to Overview is instant and never refetches
  // the whole inventory unless a save marked it stale.
  const { data, isError, refetch } = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => getDashboard(),
    enabled: Boolean(person),
  });

  if (isError && !data) {
    return (
      <div className="rounded-2xl border border-border bg-white p-8 text-center">
        <p className="text-sm font-semibold">Couldn't load your overview.</p>
        <p className="mt-1 text-sm text-muted-foreground">Check your connection and try again.</p>
        <button
          type="button"
          onClick={() => refetch()}
          className="mt-4 inline-flex h-10 items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground"
        >
          Try again
        </button>
      </div>
    );
  }

  if (!data) {
    return (
      <>
        <div className="mb-6 h-14 animate-pulse rounded-2xl bg-white/60" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-white" />
          ))}
        </div>
      </>
    );
  }

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const firstName = (person?.name || "").split(" ")[0];

  return (
    <>
      <div className="mb-4 sm:mb-6">
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-[26px]">
          {greeting}{firstName ? `, ${firstName}` : ""}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {data.todayCount === 0
            ? "No sales recorded today yet."
            : `${data.todayCount} item${data.todayCount === 1 ? "" : "s"} sold today${profile.canViewFinancials ? ` · ${money(data.todayRevenue)} in, ${money(data.todayProfit)} profit` : ""}`}
        </p>
      </div>

      <GettingStarted isOwner={Boolean(profile.isOwner)} />
      {profile.canViewFinancials && <DailyRecapCard />}
      <div className="hidden">
        <HomeScreenHelp compact />
      </div>

      {data.todayMeetups?.count > 0 && (
        <Link
          to="/prep"
          className="mb-3 flex items-center gap-3 rounded-2xl border border-primary/25 bg-primary/5 px-4 py-3.5"
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <CalendarClock className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold">
              {data.todayMeetups.count} left today
              {data.todayMeetups.units > 0
                ? ` · ${data.todayMeetups.units} item${data.todayMeetups.units === 1 ? "" : "s"} to grab`
                : ""}
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {data.todayMeetups.next
                ? `Next: ${data.todayMeetups.next.customer_name}${data.todayMeetups.next.time ? ` at ${formatTime(data.todayMeetups.next.time)}` : ""}`
                : "No times set for today"}
            </span>
          </span>
          <span className="shrink-0 text-xs font-semibold text-primary">Open prep</span>
        </Link>
      )}

      <div className="mb-4 grid grid-cols-3 gap-2 sm:gap-2.5">
        {QUICK.map((action) => (
          <Link
            key={action.label}
            to={action.to}
            search={action.search}
            className="flex min-w-0 flex-col items-center justify-start gap-1.5 rounded-2xl border border-border bg-white px-1.5 py-3 text-center text-[11px] font-semibold transition hover:border-primary/40 hover:bg-primary/5 min-[375px]:px-2 min-[375px]:text-xs sm:flex-row sm:items-center sm:gap-2.5 sm:px-3.5 sm:text-left sm:text-sm"
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <action.icon className="h-4 w-4" />
            </span>
            <span className="leading-tight">{action.label}</span>
          </Link>
        ))}
      </div>

      <div className="mt-1 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        <StatCard
          label="In stock"
          value={data.unitsOnHand}
          hint={`${data.styleCount} styles · ${data.productCount} colors`}
          icon={Package}
          tone="primary"
        />
        <StatCard
          label="Available now"
          value={data.availableUnits}
          hint={`${data.reservedUnits} reserved for meetups`}
          icon={Wallet}
        />
        {profile.canViewFinancials ? (
          <>
            <StatCard
              label="Inventory value"
              value={money(data.inventoryValue)}
              hint={
                data.missingPriceCount > 0
                  ? `${money(data.retailValue)} at retail · ${data.missingPriceCount} missing price`
                  : `${money(data.retailValue)} at retail`
              }
              icon={ReceiptText}
            />
            <StatCard label="Profit" value={money(data.profit30)} hint="last 30 days" icon={TrendingUp} />
          </>
        ) : (
          <>
            <StatCard label="Sales today" value={data.todayCount} hint="items recorded" icon={ReceiptText} />
            <StatCard label="Low stock" value={data.lowStock.length} hint="sizes to restock" icon={CircleAlert} />
          </>
        )}
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="min-w-0 overflow-hidden rounded-2xl border border-border bg-white">
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <h2 className="min-w-0 truncate text-sm font-bold">Recent sales</h2>
            <Link to="/sales" className="shrink-0 text-xs font-semibold text-primary hover:underline">View all</Link>
          </div>
          {data.recentSales.length === 0 ? (
            <div className="px-4 py-7 text-center">
              <p className="text-sm text-muted-foreground">No sales recorded yet.</p>
              <Link to="/sales" search={{ new: "1" }} className="mt-3 inline-flex h-9 items-center rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground">
                Record a sale
              </Link>
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {data.recentSales.map((sale) => (
                <li key={sale.id} className="flex min-w-0 items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{sale.product_name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      Size {sale.size || "—"} · {formatDate(sale.sale_date)}
                    </p>
                  </div>
                  <p className="shrink-0 text-sm font-bold">{money(sale.total)}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="min-w-0 overflow-hidden rounded-2xl border border-border bg-white">
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <h2 className="min-w-0 truncate text-sm font-bold">Running low</h2>
            <Link to="/inventory" className="shrink-0 text-xs font-semibold text-primary hover:underline">Inventory</Link>
          </div>
          {data.lowStock.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">Every size is stocked.</p>
          ) : (
            <ul className="divide-y divide-border">
              {data.lowStock.map((item) => (
                <li key={item.id}>
                  <Link
                    to="/inventory/$productId"
                    params={{ productId: item.product_id }}
                    className="flex items-center gap-3 px-4 py-3 hover:bg-muted/40"
                  >
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-amber-50 text-amber-600">
                      {item.available === 0 ? <CircleAlert className="h-4 w-4" /> : <Package className="h-4 w-4" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{item.name}</p>
                      <p className="truncate text-xs text-muted-foreground">{item.color ? `${item.color} · ` : ""}Size {item.size} · {item.available} available</p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}