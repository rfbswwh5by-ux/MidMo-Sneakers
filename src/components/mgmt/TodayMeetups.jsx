import { Link } from "@tanstack/react-router";
import { Package, PackageCheck } from "lucide-react";
import TodayMeetupCard from "@/components/mgmt/TodayMeetupCard";

const OPEN_STATUSES = ["Scheduled", "Confirmed"];
const byTime = (a, b) => (a.time || "99:99").localeCompare(b.time || "99:99");

// Today split into what is still ahead and what already happened. Packing has its
// own screen now, linked from here.
export default function TodayMeetups({ meetups, onOpen, onRecordSale, onChanged }) {
  if (meetups.length === 0) {
    return (
      <div className="mt-4 rounded-2xl border border-border bg-white px-4 py-10 text-center">
        <Package className="mx-auto h-6 w-6 text-muted-foreground/50" />
        <p className="mt-2 text-sm font-semibold">Nothing scheduled for today.</p>
        <p className="mt-1 text-xs text-muted-foreground">When a meetup lands on today's date it shows up here.</p>
      </div>
    );
  }

  const open = meetups
    .filter((meetup) => OPEN_STATUSES.includes(meetup.status) && !meetup.sale_order_id)
    .sort(byTime);
  const past = meetups.filter((meetup) => !open.includes(meetup)).sort(byTime);

  return (
    <div className="mt-4 space-y-4">
      <section>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-bold">Still to go</h2>
          <span className="rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-bold text-primary">
            {open.length === 0 ? "All done today" : `${open.length} left today`}
          </span>
        </div>

        {open.length === 0 ? (
          <p className="mt-2 rounded-2xl border border-border bg-white px-4 py-4 text-sm text-muted-foreground">
            Nothing left to meet today. Everything below already happened.
          </p>
        ) : (
          <div className="mt-2 space-y-2">
            {open.map((meetup) => (
              <TodayMeetupCard
                key={meetup.id}
                meetup={meetup}
                onOpen={onOpen}
                onRecordSale={onRecordSale}
                onChanged={onChanged}
              />
            ))}
          </div>
        )}
      </section>

      {open.length > 0 && (
        <Link
          to="/prep"
          className="flex items-center gap-2.5 rounded-2xl border border-primary/25 bg-primary/5 px-3.5 py-3 text-sm font-semibold text-primary"
        >
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary/10">
            <PackageCheck className="h-4 w-4" />
          </span>
          Today's Prep — pack for {open.length} meetup{open.length === 1 ? "" : "s"}
        </Link>
      )}

      {past.length > 0 && (
        <section>
          <h2 className="text-sm font-bold text-muted-foreground">Earlier today</h2>
          <div className="mt-2 space-y-2">
            {past.map((meetup) => (
              <TodayMeetupCard
                key={meetup.id}
                meetup={meetup}
                onOpen={onOpen}
                onRecordSale={onRecordSale}
                onChanged={onChanged}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}