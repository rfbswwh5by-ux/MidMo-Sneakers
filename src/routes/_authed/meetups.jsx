import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, CalendarPlus, List, MapPin, Wallet } from "lucide-react";
import PageHeader from "@/components/mgmt/PageHeader";
import EmptyState from "@/components/mgmt/EmptyState";
import MeetupDialog from "@/components/mgmt/MeetupDialog";
import MeetupDetailDialog from "@/components/mgmt/MeetupDetailDialog";
import TodayMeetups from "@/components/mgmt/TodayMeetups";
import MeetupCalendar from "@/components/mgmt/MeetupCalendar";
import RescheduleButton from "@/components/mgmt/RescheduleButton";
import CopyMeetupButton from "@/components/mgmt/CopyMeetupButton";
import MeetupQuickActions from "@/components/mgmt/MeetupQuickActions";
import { CheckCircle2, X } from "lucide-react";
import { downloadMeetupIcs } from "@/lib/calendar-ics";
import { getBusinessSettings } from "@/lib/server-fns";
import { shopNameOf } from "@/lib/spreadsheets";
import SaleDialog from "@/components/mgmt/SaleDialog";
import StatusPill from "@/components/shared/StatusPill";
import { getMeetupsData } from "@/lib/data-fns";
import { markStale } from "@/lib/sync";
import { formatDayLabel, formatTime, todayISO } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authed/meetups")({
  validateSearch: (search) => ({ open: search.open || undefined, filter: search.filter || undefined, new: search.new || undefined }),
  head: () => ({ meta: [{ title: "Meetups — MidMo Sneakers" }] }),
  component: MeetupsPage,
});

const FILTERS = [
  { value: "upcoming", label: "Upcoming" },
  { value: "today", label: "Today" },
  { value: "all", label: "All" },
  { value: "completed", label: "Completed" },
  { value: "canceled", label: "Canceled" },
];

const OPEN_STATUSES = ["Scheduled", "Confirmed"];

const VIEWS = [
  { value: "list", label: "List", icon: List },
  { value: "calendar", label: "Calendar", icon: CalendarDays },
];

export default function MeetupsPage() {
  const search = Route.useSearch();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState(search.filter || "upcoming");
  const [view, setView] = useState("list");
  const [defaultDate, setDefaultDate] = useState(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [selected, setSelected] = useState(null);
  const [saleOpen, setSaleOpen] = useState(false);
  const [salePrefill, setSalePrefill] = useState(null);
  const [justSaved, setJustSaved] = useState(null);
  const { data: settings } = useQuery({ queryKey: ["settings"], queryFn: () => getBusinessSettings() });

  const { data: meetups = [], isLoading } = useQuery({
    queryKey: ["meetups"],
    queryFn: () => getMeetupsData(),
  });

  const today = todayISO();

  // The Overview summary links straight into today's tab.
  useEffect(() => {
    setFilter(search.filter || "upcoming");
  }, [search.filter]);

  // Quick action "+ → New meetup" opens the new-meetup form right away.
  useEffect(() => {
    if (!search.new) return;
    setEditing(null);
    setDefaultDate(null);
    setDialogOpen(true);
  }, [search.new]);

  // Opening a meetup from a reserved badge deep-links straight into its details.
  const openedRef = useRef("");
  useEffect(() => {
    if (!search.open || openedRef.current === search.open) return;
    const match = meetups.find((meetup) => meetup.id === search.open);
    if (match) {
      openedRef.current = search.open;
      setSelected(match);
    }
  }, [search.open, meetups]);

  const filtered = useMemo(() => {
    const rows = meetups.filter((meetup) => {
      if (filter === "today") return meetup.date === today;
      if (filter === "upcoming") return ["Scheduled", "Confirmed"].includes(meetup.status) && meetup.date >= today;
      if (filter === "completed") return meetup.status === "Completed";
      if (filter === "canceled") return ["Canceled", "No-show"].includes(meetup.status);
      return true;
    });
    return [...rows].sort((a, b) =>
      filter === "upcoming" || filter === "today"
        ? `${a.date}${a.time || ""}`.localeCompare(`${b.date}${b.time || ""}`)
        : `${b.date}${b.time || ""}`.localeCompare(`${a.date}${a.time || ""}`),
    );
  }, [meetups, filter, today]);

  // The calendar passes the tapped day, so the form opens on that date.
  const openNew = (date) => {
    setEditing(null);
    setDefaultDate(typeof date === "string" ? date : null);
    setDialogOpen(true);
  };

  const openEdit = (meetup) => {
    setSelected(null);
    setEditing(meetup);
    setDialogOpen(true);
  };

  // The card and the packing list read from this cache, so patching it first
  // makes an edit show up before the refetch comes back.
  const patchMeetup = (updated) => {
    if (!updated?.id) return;
    queryClient.setQueryData(["meetups"], (current) => {
      const list = Array.isArray(current) ? current : [];
      return list.some((meetup) => meetup.id === updated.id)
        ? list.map((meetup) => (meetup.id === updated.id ? { ...meetup, ...updated } : meetup))
        : [updated, ...list];
    });
  };

  // The changed meetup goes into the cache itself, so the list updates without
  // reloading the table.
  const refresh = (updated) => {
    patchMeetup(updated);
    markStale(queryClient, ["inventory", "dashboard"]);
    if (updated) setSelected(updated);
  };

  // A deleted meetup leaves the list right away instead of waiting on a reload,
  // and Inventory drops its hold so the reserved badges stay true.
  const removeMeetup = (id) => {
    queryClient.setQueryData(["meetups"], (current) =>
      Array.isArray(current) ? current.filter((meetup) => meetup.id !== id) : current,
    );
    queryClient.setQueryData(["inventory"], (current) =>
      current?.meetups
        ? { ...current, meetups: current.meetups.filter((meetup) => meetup.id !== id) }
        : current,
    );
    markStale(queryClient, ["dashboard"]);
    setSelected(null);
  };

  const applySaved = (saved) => {
    // Right after creating a meetup, offer Copy text + Add to Calendar.
    if (!editing && saved?.id) setJustSaved(saved);
    patchMeetup(saved);
    setSelected(null);
    markStale(queryClient, ["inventory", "dashboard"]);
  };

  const startSale = (meetup) => {
    setSelected(null);
    setSalePrefill({
      meetup_id: meetup.id,
      customer_name: meetup.customer_name,
      notes: meetup.notes || "",
      // The sale is rung up today, whatever day the meetup was booked for.
      date: todayISO(),
      payment_method: meetup.payment_method || "",
      meetup_location: meetup.location || "",
      meetup_time: meetup.time || "",
      payment_status: "Paid",
      lines: (meetup.items ?? []).map((item) => ({
        product_id: item.product_id,
        variant_id: item.variant_id,
        product_name: item.product_name,
        size: item.size,
        color: item.color || "",
        quantity: Number(item.quantity) || 1,
        price: Number(item.price) || 0,
      })),
    });
    setSaleOpen(true);
  };

  const afterSale = () => {
    setSalePrefill(null);
    // A recorded sale changes the meetup itself, so this one list is re-read.
    queryClient.invalidateQueries({ queryKey: ["meetups"] });
    markStale(queryClient, ["inventory", "dashboard", "sales", "reports"]);
  };

  const count = view === "calendar" ? meetups.length : filtered.length;

  return (
    <>
      <PageHeader
        title="Meetups"
        subtitle={isLoading ? "Loading…" : `${count} meetup${count === 1 ? "" : "s"}`}
        action={
          <button type="button" onClick={openNew} className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground">
            <CalendarPlus className="h-4 w-4" /> New meetup
          </button>
        }
      />

      {justSaved && (
        <div className="mb-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5" data-testid="meetup-saved-banner">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            <p className="min-w-0 flex-1 break-words text-sm font-bold text-emerald-900">
              Meetup saved for {justSaved.customer_name}
            </p>
            <button type="button" onClick={() => setJustSaved(null)} aria-label="Dismiss" className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-emerald-800">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <CopyMeetupButton meetup={justSaved} />
            <button
              type="button"
              data-testid="banner-calendar"
              onClick={() => downloadMeetupIcs(justSaved, shopNameOf(settings))}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-white px-3 text-xs font-semibold"
            >
              Add to Calendar
            </button>
          </div>
        </div>
      )}

      <div className="mb-3 flex w-full max-w-sm gap-1 rounded-full border border-border bg-white p-1">
        {VIEWS.map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={() => setView(item.value)}
            className={cn(
              "inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition",
              view === item.value ? "bg-primary text-primary-foreground" : "text-muted-foreground",
            )}
          >
            <item.icon className="h-3.5 w-3.5" /> {item.label}
          </button>
        ))}
      </div>

      {view === "list" && (
        <div className="flex flex-wrap gap-1.5 pb-1">
          {FILTERS.map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={() => setFilter(item.value)}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition",
              filter === item.value ? "border-primary bg-primary text-primary-foreground" : "border-border bg-white text-foreground",
            )}
          >
            {item.label}
          </button>
        ))}
        </div>
      )}

      {isLoading ? (
        <div className="mt-4 space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-white" />)}</div>
      ) : view === "calendar" ? (
        <MeetupCalendar
          meetups={meetups}
          onOpen={setSelected}
          onEdit={openEdit}
          onRecordSale={startSale}
          onChanged={applySaved}
          onSchedule={openNew}
        />
      ) : filter === "today" ? (
        <TodayMeetups meetups={filtered} onOpen={setSelected} onRecordSale={startSale} onChanged={patchMeetup} />
      ) : filtered.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            icon={MapPin}
            title={meetups.length === 0 ? "No meetups yet." : "Nothing here right now."}
            description={
              meetups.length === 0
                ? "Schedule a meetup to track who you're meeting, what they're buying and where."
                : "Try another filter or schedule a new meetup."
            }
            action={
              <button type="button" onClick={openNew} className="inline-flex h-11 items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground">
                Schedule meetup
              </button>
            }
          />
        </div>
      ) : (
        <div className="mt-4 overflow-hidden rounded-2xl border border-border bg-white">
          <ul className="divide-y divide-border">
            {filtered.map((meetup) => {
              const items = meetup.items ?? [];
              return (
                <li key={meetup.id} className="pr-3">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:gap-2">
                  <button type="button" onClick={() => setSelected(meetup)} className="flex min-w-0 flex-1 items-start gap-3 px-4 pb-2 pt-3 text-left transition hover:bg-muted/40 sm:py-3">
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-semibold">{meetup.customer_name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {formatDayLabel(meetup.date)}
                        {meetup.time ? ` · ${formatTime(meetup.time)}` : ""}
                        {meetup.location ? ` · ${meetup.location}` : ""}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {items.length === 0
                          ? "Nothing picked yet"
                          : items.map((item) => `${item.product_name} ${item.color || ""} ${item.size || ""}`.replace(/\s+/g, " ").trim()).join(", ")}
                      </p>
                      {meetup.payment_method && (
                        <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                          <Wallet className="h-2.5 w-2.5" /> {meetup.payment_method}
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <StatusPill status={meetup.status} />
                      {meetup.sale_order_id && (
                        <span className="text-[10px] font-semibold text-emerald-700">in sales</span>
                      )}
                    </div>
                  </button>
                  <div className="flex flex-wrap items-center gap-2 px-4 pb-3 sm:shrink-0 sm:px-0 sm:pb-0">
                    <CopyMeetupButton meetup={meetup} />
                    <MeetupQuickActions meetup={meetup} />
                    {OPEN_STATUSES.includes(meetup.status) && !meetup.sale_order_id && (
                      <RescheduleButton meetup={meetup} onSaved={patchMeetup} compact />
                    )}
                  </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <MeetupDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        meetup={editing}
        defaultDate={defaultDate}
        onSaved={applySaved}
      />
      <MeetupDetailDialog
        meetup={selected}
        onOpenChange={(open) => !open && setSelected(null)}
        onEdit={openEdit}
        onChanged={refresh}
        onDeleted={removeMeetup}
        onRecordSale={startSale}
      />
      <SaleDialog
        open={saleOpen}
        onOpenChange={(open) => {
          setSaleOpen(open);
          if (!open) setSalePrefill(null);
        }}
        prefill={salePrefill}
        onRecorded={afterSale}
      />
    </>
  );
}