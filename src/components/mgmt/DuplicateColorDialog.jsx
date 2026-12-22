import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { duplicateColorway } from "@/lib/server-fns";
import { money } from "@/lib/format";
import { friendlyError } from "@/lib/sync";

const field =
  "h-11 w-full min-w-0 rounded-xl border border-border bg-white px-3 text-[16px] sm:text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15";

function sizeRange(sizes) {
  const names = sizes.map((v) => String(v.size ?? "").trim()).filter(Boolean);
  if (names.length === 0) return "";
  if (names.length === 1) return names[0];
  return names[0] + "–" + names[names.length - 1];
}

// Makes a new color of the same style from an existing one: same sizes and
// price (and cost, copied on the server). Quantities start at 0 by default.
export default function DuplicateColorDialog({ source, existingNames = [], canViewFinancials, onOpenChange, onDuplicated }) {
  const open = Boolean(source);
  const label = source?.label ?? "";
  const [name, setName] = useState("");
  const [copyQty, setCopyQty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!source) return;
    setName("");
    setCopyQty(false);
    setError("");
  }, [source]);

  if (!source) return null;
  const { product, sizes } = source;
  const n = sizes.length;
  const range = sizeRange(sizes);
  const note =
    "Copies " + n + " size" + (n === 1 ? "" : "s") + (range ? " (" + range + ")" : "") + " and " + money(product.price) + " price" +
    (canViewFinancials ? " · " + money(product.cost) + " cost" : "");

  const submit = async () => {
    const clean = name.trim();
    if (!clean) return setError("Type a name for the new color.");
    if (existingNames.some((x) => String(x).trim().toLowerCase() === clean.toLowerCase())) {
      return setError('This style already has a "' + clean + '" color.');
    }
    setBusy(true);
    setError("");
    try {
      const res = await duplicateColorway({ data: { product_id: product.id, color: clean, copy_quantities: copyQty } });
      onOpenChange(false);
      await onDuplicated?.(res);
    } catch (err) {
      setError(friendlyError(err, "Could not duplicate that color."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="max-h-[92dvh] w-[calc(100vw-2rem)] max-w-sm overflow-y-auto rounded-2xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold">Duplicate color</DialogTitle>
          <DialogDescription className="break-words">New color based on {label}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold">New color name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={"Copy of " + label}
              aria-label="New color name"
              maxLength={200}
              className={field}
            />
          </label>
          <label className="flex min-h-[40px] cursor-pointer items-center gap-2.5 text-sm">
            <input
              type="checkbox"
              checked={copyQty}
              onChange={(e) => setCopyQty(e.target.checked)}
              className="h-5 w-5 accent-[hsl(var(--primary))]"
            />
            <span>
              Copy current quantities
              <span className="block text-[11px] text-muted-foreground">
                {copyQty ? "Each size starts with the same count as " + label + "." : "Every size starts at 0."}
              </span>
            </span>
          </label>
          <p className="rounded-xl bg-muted/60 px-3 py-2 text-[11px] text-muted-foreground">{note}</p>
          {error && <p className="text-xs font-medium text-red-600">{error}</p>}
          <button
            type="button"
            onClick={submit}
            disabled={busy}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-primary-foreground disabled:opacity-60"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Duplicate
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
