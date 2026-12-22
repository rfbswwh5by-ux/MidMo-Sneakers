import { useQuery } from "@tanstack/react-query";
import { CalendarPlus, MapPin, MessageSquare, Phone, ReceiptText } from "lucide-react";
import { getBusinessSettings } from "@/lib/server-fns";
import { shopNameOf } from "@/lib/spreadsheets";
import { directionsHref, downloadMeetupIcs, smsHref, telHref } from "@/lib/calendar-ics";
import { cn } from "@/lib/utils";

const chip =
  "inline-flex h-9 shrink-0 items-center gap-1 rounded-full border border-border bg-white px-2.5 text-[11px] font-semibold text-foreground transition hover:bg-muted/50";

// One-tap Text / Call / Directions / Add to Calendar (and optionally Complete
// sale) for a meetup. Wraps cleanly on 320px phones.
export default function MeetupQuickActions({ meetup, onCompleteSale, showCalendar = true, className }) {
  const { data: settings } = useQuery({ queryKey: ["settings"], queryFn: () => getBusinessSettings() });
  if (!meetup) return null;
  const sms = smsHref(meetup.customer_phone);
  const tel = telHref(meetup.customer_phone);
  const maps = directionsHref(meetup.location);
  const who = meetup.customer_name || "buyer";
  const canComplete =
    typeof onCompleteSale === "function" &&
    !meetup.sale_order_id &&
    ["Scheduled", "Confirmed"].includes(meetup.status);

  if (!sms && !maps && !showCalendar && !canComplete) return null;

  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)} data-testid="meetup-quick-actions">
      {sms && (
        <a href={sms} className={chip} aria-label={"Text " + who} data-testid="meetup-text">
          <MessageSquare className="h-3.5 w-3.5 text-primary" /> Text
        </a>
      )}
      {tel && (
        <a href={tel} className={chip} aria-label={"Call " + who} data-testid="meetup-call">
          <Phone className="h-3.5 w-3.5 text-primary" /> Call
        </a>
      )}
      {maps && (
        <a
          href={maps}
          target="_blank"
          rel="noopener noreferrer"
          className={chip}
          aria-label={"Directions to " + meetup.location}
          data-testid="meetup-directions"
        >
          <MapPin className="h-3.5 w-3.5 text-primary" /> Directions
        </a>
      )}
      {showCalendar && meetup.date && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            downloadMeetupIcs(meetup, shopNameOf(settings));
          }}
          className={chip}
          aria-label={"Add meetup with " + who + " to calendar"}
          data-testid="meetup-calendar"
        >
          <CalendarPlus className="h-3.5 w-3.5 text-primary" /> Add to Calendar
        </button>
      )}
      {canComplete && (
        <button
          type="button"
          onClick={() => onCompleteSale(meetup)}
          className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full bg-primary px-3 text-[11px] font-bold text-primary-foreground"
          data-testid="prep-complete-sale"
        >
          <ReceiptText className="h-3.5 w-3.5" /> Complete sale
        </button>
      )}
    </div>
  );
}
