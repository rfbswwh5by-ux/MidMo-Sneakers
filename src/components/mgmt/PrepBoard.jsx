import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { CalendarClock, CalendarPlus, CheckCircle2, PackageCheck } from "lucide-react";
import PrepRow from "@/components/mgmt/PrepRow";
import { formatDate } from "@/lib/format";
import { prepLines, readGrabbed, readReady, writeGrabbed, writeReady } from "@/lib/packing";
import { cn } from "@/lib/utils";
import { useQueryClient } from "@tanstack/react-query";
import MeetupQuickActions from "@/components/mgmt/MeetupQuickActions";
import SaleDialog from "@/components/mgmt/SaleDialog";
import { formatTime, todayISO } from "@/lib/format";
import { markStale } from "@/lib/sync";

// Today's pulls, checked off one unit at a time. Everything still to grab stays
// at the top and what's already in the bag drops into its own group below.
export default function PrepBoard({ meetups, day, loading }) {
  const [grabbed, setGrabbed] = useState(() => readGrabbed(day));
  const [handoff, setHandoff] = useState(() => readReady(day));
  const lines = useMemo(() => prepLines(meetups), [meetups]);

  const got = (line) => Math.min(Number(grabbed[line.key]) || 0, line.needed);
  const needed = lines.reduce((sum, line) => sum + line.needed, 0);
  const packed = lines.reduce((sum, line) => sum + got(line), 0);
  const pending = lines.filter((line) => got(line) < line.needed);
  const ready = lines.filter((line) => got(line) >= line.needed);
  const percent = needed === 0 ? 0 : Math.round((packed / needed) * 100);

  const setCount = (line, value) => {
    const next = { ...grabbed, [line.key]: Math.max(0, Math.min(value, line.needed)) };
    writeGrabbed(day, next);
    setGrabbed(next);
  };

  const queryClient = useQueryClient();
  const [saleMeetup, setSaleMeetup] = useState(null);
  const salePrefill = saleMeetup
    ? {
        meetup_id: saleMeetup.id,
        customer_name: saleMeetup.customer_name,
        notes: saleMeetup.notes || "",
        date: todayISO(),
        payment_method: saleMeetup.payment_method || "",
        meetup_location: saleMeetup.location || "",
        meetup_time: saleMeetup.time || "",
        payment_status: "Paid",
        lines: (saleMeetup.items ?? []).map((item) => ({
          product_id: item.product_id,
          variant_id: item.variant_id,
          product_name: item.product_name,
          size: item.size,
          color: item.color || "",
          quantity: Number(item.quantity) || 1,
          price: Number(item.price) || 0,
        })),
      }
    : null;
  const saleDialog = (
    <SaleDialog
      open={Boolean(saleMeetup)}
      onOpenChange={(open) => !open && setSaleMeetup(null)}
      prefill={salePrefill}
      onRecorded={() => {
        setSaleMeetup(null);
        queryClient.invalidateQueries({ queryKey: ["meetups"] });
        markStale(queryClient, ["inventory", "dashboard", "sales", "reports"]);
      }}
    />
  );
  const meetupCards = meetups.length > 0 && (
    <section className="mt-5" data-testid="prep-meetups">
      <h2 className="text-sm font-bold">Today's meetups</h2>
      <div className="mt-2 space-y-2">
        {[...meetups]
          .sort((a, b) => String(a.time || "99").localeCompare(String(b.time || "99")))
          .map((meetup) => {
            const units = (meetup.items ?? []).reduce((n, i) => n + (Number(i.quantity) || 1), 0);
            return (
            <article key={meetup.id} className="rounded-2xl border border-border bg-white p-3.5" data-testid="prep-meetup-card">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="break-words text-sm font-bold">{meetup.customer_name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {[meetup.time ? formatTime(meetup.time) : "", meetup.location].filter(Boolean).join(" · ") || "No time or spot set"}
                  </p>
                </div>
                <span className="shrink-0 text-[11px] font-semibold text-muted-foreground">
                  {units} item{units === 1 ? "" : "s"}
                </span>
              </div>
              <MeetupQuickActions meetup={meetup} onCompleteSale={setSaleMeetup} className="mt-2.5" />
            </article>
            );
          })}
      </div>
    </section>
  );

  const toggleHandoff = () => {
    const next = !handoff;
    writeReady(day, next);
    setHandoff(next);
  };

  if (loading) {
    return (
      <div className="space-y-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-16 animate-pulse rounded-2xl bg-white" />
        ))}
      </div>
    );
  }

  if (lines.length === 0) {
    return (
      <div className="rounded-2xl border border-border bg-white px-4 py-10 text-center" data-testid="prep-empty">
        <PackageCheck className="mx-auto h-7 w-7 text-muted-foreground/50" />
        <p className="mt-2 text-sm font-semibold">Nothing to pack for {formatDate(day)}.</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {meetups.length === 0
            ? "Schedule a meetup for today and its items will show up right here."
            : "Today's open meetups don't have any items picked yet."}
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          <Link
            to="/meetups"
            search={{ new: "1" }}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground"
          >
            <CalendarPlus className="h-4 w-4" /> New meetup
          </Link>
          <Link
            to="/meetups"
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-border bg-white px-4 text-xs font-semibold text-foreground"
          >
            <CalendarClock className="h-4 w-4" /> View all meetups
          </Link>
        </div>
        {meetupCards}
        {saleDialog}
      </div>
    );
  }

  return (
    <>
      <section className="rounded-2xl border border-border bg-white p-4">
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Packed</p>
            <p className="mt-0.5 text-2xl font-extrabold tracking-tight tabular-nums">
              {packed}{" "}
              <span className="text-sm font-semibold text-muted-foreground">of {needed} items grabbed</span>
            </p>
          </div>
          <span className="shrink-0 text-sm font-bold tabular-nums text-primary">{percent}%</span>
        </div>

        <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
          <div className="h-2 rounded-full bg-primary transition-all" style={{ width: `${percent}%` }} />
        </div>

        <p className="mt-2 text-xs text-muted-foreground">
          {pending.length === 0
            ? "Everything's in the bag."
            : `${needed - packed} unit${needed - packed === 1 ? "" : "s"} left to pull · ${pending.length} line${
                pending.length === 1 ? "" : "s"
              }`}
        </p>
      </section>

      {needed > 0 && pending.length === 0 && (
        <button
          type="button"
          onClick={toggleHandoff}
          className={cn(
            "mt-3 flex w-full items-center gap-2.5 rounded-2xl border px-4 py-3.5 text-left transition",
            handoff ? "border-emerald-300 bg-emerald-50" : "border-primary/30 bg-primary/5",
          )}
        >
          <span
            className={cn(
              "grid h-9 w-9 shrink-0 place-items-center rounded-xl",
              handoff ? "bg-emerald-600 text-white" : "bg-primary/10 text-primary",
            )}
          >
            <PackageCheck className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className={cn("block text-sm font-bold", handoff && "text-emerald-900")}>
              {handoff ? "Bag packed & ready" : "Everything's in the bag?"}
            </span>
            <span className={cn("block text-xs", handoff ? "text-emerald-800" : "text-muted-foreground")}>
              {handoff ? "Marked ready for today — tap to undo." : "Tap once to signal the gear is ready to grab."}
            </span>
          </span>
        </button>
      )}

      <section className="mt-4">
        <h2 className="text-sm font-bold">Still to grab</h2>
        <div className="mt-2 space-y-2">
          {pending.map((line) => (
            <PrepRow key={line.key} line={line} got={got(line)} onGrab={() => setCount(line, got(line) + 1)} />
          ))}
          {pending.length === 0 && (
            <p className="rounded-2xl border border-border bg-white px-4 py-4 text-sm text-muted-foreground">
              All packed. Nothing left to pull.
            </p>
          )}
        </div>
      </section>

      {ready.length > 0 && (
        <section className="mt-5">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-muted-foreground">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Grabbed &amp; ready
            <span className="text-xs font-semibold">({ready.length})</span>
          </h2>
          <div className="mt-2 space-y-1.5">
            {ready.map((line) => (
              <PrepRow
                key={line.key}
                line={line}
                got={got(line)}
                done
                onUndo={() => setCount(line, got(line) - 1)}
              />
            ))}
          </div>
        </section>
      )}
      {meetupCards}
      {saleDialog}
    </>
  );
}
