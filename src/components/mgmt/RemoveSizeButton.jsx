import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import ConfirmDialog from "@/components/mgmt/ConfirmDialog";
import { useAccess } from "@/lib/access";
import { deleteProduct, deleteVariant } from "@/lib/server-fns";
import { friendlyError, markStale } from "@/lib/sync";

// Removing an empty size (0 on hand, 0 reserved) is safe: sales keep their own
// copy of the product name and size, so history and reports never change.
export default function RemoveSizeButton({ variantId, productId, productName, size, onRemoved }) {
  const queryClient = useQueryClient();
  const { profile } = useAccess();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [askColorway, setAskColorway] = useState(false);
  const [error, setError] = useState("");
  // Guards the colorway question so closing it only answers it once.
  const asking = useRef(false);

  // The row leaves Inventory straight away; a failed delete puts it back.
  const removeSize = () => {
    const snapshot = queryClient.getQueryData(["inventory"]);
    const siblings = (snapshot?.variants ?? []).filter(
      (item) => item.product_id === productId && item.id !== variantId,
    );
    setError("");
    setConfirmOpen(false);
    queryClient.setQueryData(["inventory"], (current) =>
      current?.variants
        ? { ...current, variants: current.variants.filter((item) => item.id !== variantId) }
        : current,
    );
    markStale(queryClient, ["dashboard", "restock-needs"]);
    onRemoved?.();

    deleteVariant({ data: { variant_id: variantId } }).catch((err) => {
      queryClient.setQueryData(["inventory"], snapshot);
      setError(friendlyError(err, "Could not remove that size."));
    });

    if (siblings.length === 0 && profile.isOwner) {
      asking.current = true;
      setAskColorway(true);
    }
  };

  // Answering the colorway question removes it at once, and puts it back only if
  // the delete fails.
  const answerColorway = (remove) => {
    if (!asking.current) return;
    asking.current = false;
    setAskColorway(false);
    if (!remove) return;

    const snapshot = queryClient.getQueryData(["inventory"]);
    queryClient.setQueryData(["inventory"], (current) =>
      current?.products
        ? { ...current, products: current.products.filter((item) => item.id !== productId) }
        : current,
    );
    markStale(queryClient, ["dashboard", "restock-needs"]);

    deleteProduct({ data: { id: productId } }).catch((err) => {
      queryClient.setQueryData(["inventory"], snapshot);
      setError(friendlyError(err, "Could not remove that colorway."));
    });
  };

  return (
    <span className="inline-flex min-w-0 flex-col items-end">
      <button
        type="button"
        onClick={() => setConfirmOpen(true)}
        className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-muted-foreground transition hover:text-red-600"
      >
        <Trash2 className="h-3 w-3" /> Remove
      </button>

      {error && <span className="max-w-[14rem] text-right text-[11px] font-medium text-red-600">{error}</span>}

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Remove size ${size}?`}
        description={`${productName} has 0 on hand and 0 reserved in this size. Past sales keep their own records, so your reports don't change.`}
        confirmLabel="Remove size"
        tone="danger"
        onConfirm={removeSize}
      />

      <ConfirmDialog
        open={askColorway}
        onOpenChange={(open) => {
          if (!open) answerColorway(false);
        }}
        title="Remove the empty colorway too?"
        description={`That was the last size on ${productName}. Keep it if you might restock it, or remove it to clear it out of Inventory.`}
        confirmLabel="Remove colorway"
        tone="danger"
        onConfirm={() => answerColorway(true)}
      />
    </span>
  );
}