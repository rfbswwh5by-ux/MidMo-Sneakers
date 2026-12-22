import { AlertTriangle } from "lucide-react";
import { useAccess } from "@/lib/access";
import { money } from "@/lib/format";

// Gentle, non-blocking heads-up: a $0 price, or (owner only) selling below cost.
export default function PriceWarning({ price, cost }) {
  const { profile } = useAccess();
  if (price === "" || price === null || price === undefined) return null;
  const value = Number(price);
  if (!Number.isFinite(value) || value < 0) return null;
  let message = "";
  if (value === 0) message = "Price is $0 — this sale will be recorded as free.";
  else if (profile?.canViewFinancials && Number(cost) > 0 && value < Number(cost)) {
    message = "Below cost (" + money(Number(cost)) + ") — you'd lose " + money(Number(cost) - value) + " each.";
  }
  if (!message) return null;
  return (
    <p className="mt-1.5 flex items-start gap-1.5 text-[11px] font-semibold text-amber-700" data-testid="price-warning">
      <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
      <span>{message} You can still save it.</span>
    </p>
  );
}
