import { useState } from "react";
import { Link } from "@tanstack/react-router";
import RemoveSizeButton from "@/components/mgmt/RemoveSizeButton";
import ReservedDialog from "@/components/mgmt/ReservedDialog";
import StockStepper from "@/components/mgmt/StockStepper";
import { availableOf } from "@/lib/db";
import { holdsFor } from "@/lib/holds";

export default function InventorySizeRow({ variant, product, meetups = [] }) {
  const [holdsOpen, setHoldsOpen] = useState(false);

  const available = availableOf(variant);
  const reserved = Number(variant.reserved) || 0;
  const holds = holdsFor(meetups, variant.id);
  // An empty size with nothing held for it can leave the catalog entirely.
  const empty = (Number(variant.quantity) || 0) === 0 && reserved === 0;

  return (
    <li className="px-3 py-2">
      <div className="flex items-center gap-2">
        <Link to="/inventory/$productId" params={{ productId: product.id }} className="min-w-0 flex-1 text-sm">
          Size {variant.size}
          {available <= 0 && <span className="ml-1.5 text-[11px] font-semibold text-red-600">out</span>}
        </Link>

        <span className="shrink-0 text-[11px] font-semibold">{available} left</span>

        {reserved > 0 && (
          <button
            type="button"
            onClick={() => setHoldsOpen(true)}
            className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 ring-1 ring-inset ring-amber-600/15"
          >
            {reserved} reserved
          </button>
        )}
      </div>

      <div className="mt-1.5 flex items-center gap-2">
        <StockStepper variant={variant} />
        {empty && (
          <span className="ml-auto">
            <RemoveSizeButton
              variantId={variant.id}
              productId={product.id}
              productName={product.name}
              size={variant.size}
            />
          </span>
        )}
      </div>

      <ReservedDialog
        open={holdsOpen}
        onOpenChange={setHoldsOpen}
        variant={variant}
        product={product}
        holds={holds}
      />
    </li>
  );
}