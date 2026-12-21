import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { addDaysISO, formatDayLabel, formatTime, todayISO } from "@/lib/format";
import { rescheduleMeetup } from "@/lib/server-fns";
import { friendlyError, markStale } from "@/lib/sync";
import { cn } from "@/lib/utils";
import { DATE_FIELD, DATE_INPUT } from "@/lib/inputClasses";

const inputClass =
  "h-11 w-full rounded-xl border border-border bg-white px-3.5 text-[16px] sm:text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15";

// Moving a meetup takes one tap for today or tomorrow, or an exact date and time.
export default function RescheduleDialog({ open, onOpenChange, meetup, onSaved }) {
  const queryClient = useQueryClient();
  const [date, setDate] = useState(todayISO());
  const [time, setTime] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setDate(meetup?.date || todayISO());
    setTime(meetup?.time || "");
    setError("");
  }, [open, meetup]);

  const today = todayISO();
  const tomorrow = addDaysISO(today, 1);
  const quick = [
    { label: "Today", value: today },
    { label: "Tomorrow", value: tomorrow },
  ];

  const save = async (e) => {
    e.preventDefault();
    if (!meetup?.id || !date) return;
    setSaving(true);
    setError("");
    try {
      const updated = await rescheduleMeetup({ data: { id: meetup.id, date, time } });
      markStale(queryClient, ["dashboard"]);
      onSaved?.(updated);
      onOpenChange(false);
    } catch (err) {
      setError(friendlyError(err, "Could not reschedule this meetup."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold">Reschedule</DialogTitle>
          <DialogDescription>
            {[meetup?.customer_name, formatDayLabel(meetup?.date), meetup?.time ? formatTime(meetup.time) : ""]
              .filter(Boolean)
              .join(" · ")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={save} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {quick.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => setDate(item.value)}
                className={cn(
                  "h-11 rounded-full border text-sm font-semibold transition",
                  date === item.value ? "border-primary bg-primary/10 text-primary" : "border-border bg-white",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className={`block ${DATE_FIELD}`}>
              <span className="mb-1.5 block text-xs font-semibold">Date</span>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${inputClass} ${DATE_INPUT}`} />
            </label>
            <label className={`block ${DATE_FIELD}`}>
              <span className="mb-1.5 block text-xs font-semibold">Time</span>
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={`${inputClass} ${DATE_INPUT}`} />
            </label>
          </div>

          <p className="flex items-center gap-1.5 rounded-xl bg-muted/60 px-3.5 py-2.5 text-xs font-semibold">
            <CalendarClock className="h-3.5 w-3.5 shrink-0 text-primary" />
            Moves to {formatDayLabel(date)}
            {time ? ` at ${formatTime(time)}` : ""}
          </p>

          {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}

          <button
            type="submit"
            disabled={saving || !date}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-primary-foreground disabled:opacity-60"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Save new time
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}