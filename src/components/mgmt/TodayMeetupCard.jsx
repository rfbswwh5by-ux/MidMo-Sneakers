import { Clock, MapPin, ReceiptText, Wallet } from "lucide-react";
import RescheduleButton from "@/components/mgmt/RescheduleButton";
import StatusPill from "@/components/shared/StatusPill";
import MeetupQuickActions from "@/components/mgmt/MeetupQuickActions";
import { formatTime, money } from "@/lib/format";

const mapsUrl = (location) =>
  location ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}` : "";

// One of today's meetups: time, buyer, exact colors and sizes, and the way to
// open the meeting spot or record the sale.
export default function TodayMeetupCard({ meetup, onOpen, onRecordSale, onChanged }) {
  const items = meetup.items ?? [];
  const total = items.reduce((sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 1), 0);
  const canRecord = !meetup.sale_order_id && !["Canceled", "No-show"].includes(meetup.status);
  const isOpen = ["Scheduled", "Confirmed"].includes(meetup.status) && !meetup.sale_order_id;

  return (
    <article className="rounded-2xl border border-border bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-sm font-bold">
            <Clock className="h-3.5 w-3.5 text-primary" />
            {meetup.time ? formatTime(meetup.time) : "No time set"}
          </p>
          <p className="mt-0.5 truncate text-base font-extrabold tracking-tight">{meetup.customer_name}</p>
          {meetup.location && (
            <a
              href={mapsUrl(meetup.location)}
              target="_blank"
              rel="noreferrer"
              className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-primary"
            >
              <MapPin className="h-3 w-3" /> {meetup.location}
            </a>
          )}
          {meetup.payment_method && (
            <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
              <Wallet className="h-2.5 w-2.5" /> {meetup.payment_method}
            </span>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <StatusPill status={meetup.status} />
          {isOpen && <RescheduleButton meetup={meetup} onSaved={onChanged} compact />}
        </div>
      </div>

      <div className="mt-3 rounded-xl bg-muted/50 p-2.5">
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Pack this</p>
        {items.length === 0 ? (
          <p className="text-xs text-muted-foreground">Nothing picked yet.</p>
        ) : (
          <ul className="space-y-1">
            {items.map((item, index) => (
              <li key={`${item.variant_id}-${index}`} className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 truncate font-medium">
                  {item.product_name}
                  <span className="text-muted-foreground">
                    {" · "}
                    {[item.color, item.size ? `size ${item.size}` : ""].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="shrink-0 text-xs font-semibold">×{Number(item.quantity) || 1}</span>
              </li>
            ))}
          </ul>
        )}
        {total > 0 && <p className="mt-1.5 text-right text-xs font-bold">{money(total)}</p>}
      </div>

      <MeetupQuickActions meetup={meetup} className="mt-3" />

      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={() => onOpen(meetup)}
          className="h-10 flex-1 rounded-full border border-border bg-white text-xs font-semibold"
        >
          Details
        </button>
        {canRecord && (
          <button
            type="button"
            onClick={() => onRecordSale(meetup)}
            className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-primary text-xs font-bold text-primary-foreground"
          >
            <ReceiptText className="h-3.5 w-3.5" /> Record sale
          </button>
        )}
      </div>
    </article>
  );
}