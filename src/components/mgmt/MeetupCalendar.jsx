import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import CalendarDayList from "@/components/mgmt/CalendarDayList";
import { todayISO } from "@/lib/format";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];
const OPEN_STATUSES = ["Scheduled", "Confirmed"];

const monthLabel = (month) => {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber - 1, 1)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
};

// Month math on plain ISO strings, so no date ever shifts a day.
const shiftMonth = (month, delta) => {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber - 1 + delta, 1)).toISOString().slice(0, 7);
};

// Empty cells in front of the 1st so every date sits under its real weekday.
const buildGrid = (month) => {
  const [year, monthNumber] = month.split("-").map(Number);
  const lead = new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay();
  const total = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const cells = Array.from({ length: lead }, () => null);
  for (let day = 1; day <= total; day += 1) {
    cells.push(`${month}-${String(day).padStart(2, "0")}`);
  }
  return cells;
};

export default function MeetupCalendar({ meetups, onOpen, onEdit, onRecordSale, onChanged, onSchedule }) {
  const today = todayISO();
  const thisMonth = today.slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [selected, setSelected] = useState(today);

  const byDate = useMemo(() => {
    const map = new Map();
    for (const meetup of meetups) {
      if (!meetup.date) continue;
      const list = map.get(meetup.date);
      if (list) list.push(meetup);
      else map.set(meetup.date, [meetup]);
    }
    return map;
  }, [meetups]);

  const cells = useMemo(() => buildGrid(month), [month]);

  const go = (delta) => {
    const next = shiftMonth(month, delta);
    setMonth(next);
    setSelected(next === thisMonth ? today : null);
  };

  const jumpToToday = () => {
    setMonth(thisMonth);
    setSelected(today);
  };

  return (
    <>
      <div className="mt-4 rounded-2xl border border-border bg-white p-3 sm:p-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => go(-1)}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-border text-muted-foreground"
            aria-label="Previous month"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <p className="min-w-0 flex-1 text-center text-sm font-bold">{monthLabel(month)}</p>
          <button
            type="button"
            onClick={() => go(1)}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-border text-muted-foreground"
            aria-label="Next month"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={jumpToToday}
            className="h-9 shrink-0 rounded-full border border-border bg-white px-3 text-xs font-semibold"
          >
            Today
          </button>
        </div>

        <div className="mt-3 grid grid-cols-7 gap-1">
          {WEEKDAYS.map((label, index) => (
            <span
              key={`${label}-${index}`}
              className="pb-1 text-center text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
            >
              {label}
            </span>
          ))}

          {cells.map((iso, index) => {
            if (!iso) return <span key={`blank-${index}`} />;
            const list = byDate.get(iso) ?? [];
            const openCount = list.filter((meetup) => OPEN_STATUSES.includes(meetup.status)).length;
            const isSelected = iso === selected;
            const isToday = iso === today;

            return (
              <button
                key={iso}
                type="button"
                onClick={() => setSelected(iso)}
                className={cn(
                  "flex h-10 flex-col items-center justify-center rounded-xl border transition sm:h-11",
                  isSelected
                    ? "border-primary bg-primary text-primary-foreground"
                    : isToday
                      ? "border-primary/40 bg-primary/5 text-primary"
                      : "border-transparent hover:bg-muted",
                )}
                aria-label={`${iso}${list.length ? `, ${list.length} meetup${list.length === 1 ? "" : "s"}` : ""}`}
              >
                <span className="text-sm font-semibold leading-none">{Number(iso.slice(8))}</span>
                {list.length > 0 && (
                  <span
                    className={cn(
                      "mt-0.5 min-w-[14px] rounded-full px-1 text-[9px] font-bold leading-[12px]",
                      isSelected
                        ? "bg-white/25 text-primary-foreground"
                        : openCount > 0
                          ? "bg-primary/15 text-primary"
                          : "bg-muted text-muted-foreground",
                    )}
                  >
                    {list.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <CalendarDayList
        date={selected}
        meetups={selected ? byDate.get(selected) ?? [] : []}
        onOpen={onOpen}
        onEdit={onEdit}
        onRecordSale={onRecordSale}
        onChanged={onChanged}
        onSchedule={onSchedule}
      />
    </>
  );
}