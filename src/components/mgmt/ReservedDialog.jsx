import { Link } from "@tanstack/react-router";
import { CalendarClock, MapPin } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatDayLabel, formatTime } from "@/lib/format";

// Tapping a reserved badge shows who the pair is being held for.
export default function ReservedDialog({ open, onOpenChange, variant, product, holds = [] }) {
  const reserved = Number(variant?.reserved) || 0;
  const label = [product?.name, variant?.color || product?.color, variant?.size ? `size ${variant.size}` : ""]
    .filter(Boolean)
    .join(" · ");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold">{reserved} reserved</DialogTitle>
          <DialogDescription>{label}</DialogDescription>
        </DialogHeader>

        {holds.length === 0 ? (
          <p className="rounded-xl bg-muted/60 px-3.5 py-3 text-sm leading-relaxed text-muted-foreground">
            No upcoming meetup claims this size right now. Add it to a meetup to hold it, or it frees up as soon as the
            meetup is completed or canceled.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {holds.map(({ meetup, quantity }) => (
              <li key={meetup.id} className="py-3 first:pt-0 last:pb-0">
                <p className="text-sm font-semibold">{meetup.customer_name}</p>
                <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <CalendarClock className="h-3 w-3 shrink-0" />
                  {[formatDayLabel(meetup.date), meetup.time ? formatTime(meetup.time) : ""].filter(Boolean).join(" · ")}
                </p>
                {meetup.location && (
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <MapPin className="h-3 w-3 shrink-0" /> {meetup.location}
                  </p>
                )}
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-amber-700">{quantity} held</span>
                  <Link
                    to="/meetups"
                    search={{ open: meetup.id }}
                    onClick={() => onOpenChange(false)}
                    className="inline-flex h-8 items-center rounded-full bg-primary px-3 text-[11px] font-bold text-primary-foreground"
                  >
                    Open meetup
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}