import { formatDayLabel, formatTime, money } from "@/lib/format";

// A buyer-friendly confirmation to paste into iMessage / Snap / IG DMs.
// Only what the buyer needs: when, where, what, and how much. Never cost,
// profit, phone numbers or internal notes.
export function meetupText(meetup, shopName = "") {
  if (!meetup) return "";
  const lines = [];
  if (shopName) lines.push(shopName);
  let when = meetup.date ? formatDayLabel(meetup.date) : "";
  if (meetup.time) when += (when ? " at " : "") + formatTime(meetup.time);
  if (meetup.location) when += (when ? " · " : "") + meetup.location;
  if (when) lines.push(when);

  const items = meetup.items ?? [];
  let total = 0;
  for (const item of items) {
    const qty = Number(item.quantity) || 1;
    const price = Number(item.price) || 0;
    total += qty * price;
    const detail = [item.color, item.size ? "Size " + item.size : ""].filter(Boolean).join(", ");
    const priceLabel = qty > 1 ? qty + " × " + money(price) : money(price);
    lines.push("• " + (item.product_name || "Item") + (detail ? " — " + detail : "") + " (" + priceLabel + ")");
  }
  if (items.length > 0) {
    lines.push("Total: " + money(total) + (meetup.payment_method ? " · " + meetup.payment_method : ""));
  } else if (meetup.payment_method) {
    lines.push("Payment: " + meetup.payment_method);
  }
  return lines.join("\n");
}
