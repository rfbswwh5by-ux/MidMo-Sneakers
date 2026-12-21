import { CalendarPlus } from "lucide-react";
import CalendarMeetupRow from "@/components/mgmt/CalendarMeetupRow";
import { formatDayLabel } from "@/lib/format";

const byTime = (a, b) => (a.time || "99:99").localeCompare(b.time || "99:99");

// Everything booked on the tapped date, plus the way to add another one there.
export default function CalendarDayList({ date, meetups, onOpen, onEdit, onRecordSale, onChanged, onSchedule }) {
  if (!date) {
    return (
      <p className="mt-4 rounded-2xl border border-dashed border-border bg-white px-4 py-6 text-center text-sm text-muted-foreground">
        Tap a date to see that day's meetups.
      </p>
    );
  }

  const sorted = [...meetups].sort(byTime);

  return (
    <section className="mt-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-bold">{formatDayLabel(date)}</h2>
        <span className="rounded-full bg-muted px-2.5 py-1 text-[11px] font-bold text-muted-foreground">
          {sorted.length === 0 ? "Nothing booked" : `${sorted.length} meetup${sorted.length === 1 ? "" : "s"}`}
        </span>
      </div>

      {sorted.length === 0 ? (
        <p className="mt-2 rounded-2xl border border-dashed border-border bg-white px-4 py-6 text-center text-sm text-muted-foreground">
          No meetups on this day yet.
        </p>
      ) : (
        <div className="mt-2 space-y-2">
          {sorted.map((meetup) => (
            <CalendarMeetupRow
              key={meetup.id}
              meetup={meetup}
              onOpen={onOpen}
              onEdit={onEdit}
              onRecordSale={onRecordSale}
              onChanged={onChanged}
            />
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={() => onSchedule(date)}
        className="mt-2 inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-full border border-primary/30 bg-primary/5 text-sm font-semibold text-primary"
      >
        <CalendarPlus className="h-4 w-4" /> Schedule meetup on this day
      </button>
    </section>
  );
}