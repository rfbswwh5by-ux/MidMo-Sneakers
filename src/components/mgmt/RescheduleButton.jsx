import { useState } from "react";
import { CalendarClock } from "lucide-react";
import RescheduleDialog from "@/components/mgmt/RescheduleDialog";
import { cn } from "@/lib/utils";

// One tap opens the reschedule sheet for an open meetup, wherever its card sits.
export default function RescheduleButton({ meetup, onSaved, className, compact }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "inline-flex shrink-0 items-center justify-center gap-1 rounded-full border border-border bg-white font-semibold text-muted-foreground transition hover:border-primary/40 hover:text-primary",
          compact ? "h-8 px-2.5 text-[11px]" : "h-9 px-3 text-xs",
          className,
        )}
      >
        <CalendarClock className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} /> Reschedule
      </button>

      <RescheduleDialog open={open} onOpenChange={setOpen} meetup={meetup} onSaved={onSaved} />
    </>
  );
}