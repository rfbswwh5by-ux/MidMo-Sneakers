import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import { quickRestock } from "@/lib/server-fns";
import { friendlyError, markStale, patchVariants, queueWrite, withRetry } from "@/lib/sync";

// Taps are collected for a moment and sent as one change, so a run of +1s is a
// single write instead of one request per tap.
const BURST_MS = 650;

export default function StockStepper({ variant }) {
  const queryClient = useQueryClient();
  const server = Number(variant.quantity) || 0;
  const [shown, setShown] = useState(server);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const shownRef = useRef(server);
  const pending = useRef(0);
  const timer = useRef(null);
  const flight = useRef(false);

  useEffect(() => {
    if (pending.current === 0 && !flight.current) {
      shownRef.current = server;
      setShown(server);
    }
  }, [server]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const schedule = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, BURST_MS);
  };

  const flush = async () => {
    if (flight.current) return;
    const delta = pending.current;
    if (!delta) return;
    pending.current = 0;
    flight.current = true;
    setBusy(true);
    setError("");
    try {
      // Queued so a run of taps on different sizes goes out one write at a time,
      // and retried quietly if the server asks us to slow down.
      const res = await queueWrite(() =>
        withRetry(() => quickRestock({ data: { variant_id: variant.id, delta } })),
      );
      // Only take the server's number when no newer tap is already waiting,
      // otherwise the count would jump back under the user's thumb.
      if (pending.current === 0) {
        shownRef.current = Number(res.quantity) || 0;
        setShown(shownRef.current);
      }
      // This size is the only thing the tap changed, so it is patched in place
      // instead of reloading the whole inventory.
      patchVariants(queryClient, { [variant.id]: { quantity: Number(res.quantity) || 0 } });
      markStale(queryClient, ["dashboard", "restock-needs"]);
      if (delta !== 0) showUndo(delta);
    } catch (err) {
      pending.current = 0;
      shownRef.current = Number(variant.quantity) || 0;
      setShown(shownRef.current);
      setError(friendlyError(err, "Could not change that stock."));
    } finally {
      flight.current = false;
      setBusy(false);
      if (pending.current) schedule();
    }
  };

  // 5-second Undo: puts the size back by the opposite amount.
  const showUndo = (delta) => {
    const label = "Size " + variant.size + ": " + (delta > 0 ? "+" : "") + delta + " (now " + shownRef.current + ")";
    toast(label, {
      duration: 5000,
      action: {
        label: "Undo",
        onClick: () => {
          pending.current -= delta;
          shownRef.current = Math.max(0, shownRef.current - delta);
          setShown(shownRef.current);
          schedule();
        },
      },
    });
  };

  const bump = (amount) => {
    const next = Math.max(0, shownRef.current + amount);
    if (next === shownRef.current) return;
    pending.current += next - shownRef.current;
    shownRef.current = next;
    setShown(next);
    schedule();
  };

  const commit = (value) => {
    const target = Math.max(0, Number(value) || 0);
    setDraft(null);
    const diff = target - shownRef.current;
    if (diff === 0) return;
    pending.current += diff;
    shownRef.current = target;
    setShown(target);
    schedule();
  };

  return (
    <div>
      <div className="flex items-center gap-1.5">
        <div className="flex items-center rounded-lg border border-border bg-white">
          <button
            type="button"
            onClick={() => bump(-1)}
            disabled={shown <= 0}
            className="grid h-8 w-8 place-items-center text-muted-foreground disabled:opacity-40"
            aria-label="Remove one"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>

          {draft === null ? (
            <button
              type="button"
              onClick={() => setDraft(String(shown))}
              className="w-9 text-center text-xs font-bold tabular-nums"
              aria-label="Type the exact quantity"
            >
              {shown}
            </button>
          ) : (
            <input
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, ""))}
              onBlur={() => commit(draft)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commit(draft);
                if (e.key === "Escape") setDraft(null);
              }}
              inputMode="numeric"
              aria-label="Quantity"
              className="h-8 w-9 bg-transparent text-center text-[16px] font-bold tabular-nums outline-none sm:text-xs"
            />
          )}

          <button
            type="button"
            onClick={() => bump(1)}
            className="grid h-8 w-8 place-items-center text-primary"
            aria-label="Add one"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        {[5, 10].map((amount) => (
          <button
            key={amount}
            type="button"
            onClick={() => bump(amount)}
            className="h-8 rounded-lg border border-border bg-white px-2 text-[11px] font-bold text-muted-foreground"
          >
            +{amount}
          </button>
        ))}

        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
      </div>

      {error && <p className="mt-1 text-[11px] font-medium text-red-600">{error}</p>}
    </div>
  );
}