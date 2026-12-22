import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import { quickRestock } from "@/lib/server-fns";
import { friendlyError, markStale, patchVariants, queueWrite, withRetry } from "@/lib/sync";

// Taps are collected for a moment and sent as one change, so a run of +1s is a
// single write instead of one request per tap.
const BURST_MS = 650;

export default function StockStepper({ variant, onEnterNext }) {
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
  const suppressUndo = useRef(false);
  const mounted = useRef(true);
  const variantRef = useRef(variant);
  variantRef.current = variant;

  useEffect(() => {
    if (pending.current === 0 && !flight.current) {
      shownRef.current = server;
      setShown(server);
    }
  }, [server]);

  // Flush any unsaved burst if the user navigates away within BURST_MS.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
      const delta = pending.current;
      if (delta && !flight.current) {
        pending.current = 0;
        const vid = variantRef.current.id;
        queueWrite(() => withRetry(() => quickRestock({ data: { variant_id: vid, delta } })))
          .then((res) => {
            patchVariants(queryClient, { [vid]: { quantity: Number(res.quantity) || 0 } });
            markStale(queryClient, ["dashboard", "restock-needs"]);
          })
          .catch(() => null);
      }
    };
  }, [queryClient]);

  const schedule = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, BURST_MS);
  };

  const flush = async () => {
    if (flight.current) return;
    const delta = pending.current;
    if (!delta) return;
    pending.current = 0;
    const isUndo = suppressUndo.current;
    suppressUndo.current = false;
    flight.current = true;
    if (mounted.current) {
      setBusy(true);
      setError("");
    }
    try {
      const res = await queueWrite(() =>
        withRetry(() => quickRestock({ data: { variant_id: variantRef.current.id, delta } })),
      );
      if (mounted.current && pending.current === 0) {
        shownRef.current = Number(res.quantity) || 0;
        setShown(shownRef.current);
      }
      patchVariants(queryClient, { [variantRef.current.id]: { quantity: Number(res.quantity) || 0 } });
      markStale(queryClient, ["dashboard", "restock-needs"]);
      if (mounted.current && delta !== 0 && !isUndo) showUndo(delta);
    } catch (err) {
      pending.current = 0;
      if (mounted.current) {
        shownRef.current = Number(variantRef.current.quantity) || 0;
        setShown(shownRef.current);
        setError(friendlyError(err, "Could not change that stock."));
      }
    } finally {
      flight.current = false;
      if (mounted.current) {
        setBusy(false);
        if (pending.current) schedule();
      }
    }
  };

  // 5-second Undo: puts the size back by the opposite amount without looping another Undo toast.
  const showUndo = (delta) => {
    const label = "Size " + variantRef.current.size + ": " + (delta > 0 ? "+" : "") + delta + " (now " + shownRef.current + ")";
    toast(label, {
      duration: 5000,
      action: {
        label: "Undo",
        onClick: () => {
          suppressUndo.current = true;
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
    suppressUndo.current = false;
    pending.current += next - shownRef.current;
    shownRef.current = next;
    setShown(next);
    schedule();
  };

  const commit = (value, advance = false) => {
    const target = Math.max(0, Number(value) || 0);
    setDraft(null);
    const diff = target - shownRef.current;
    if (diff !== 0) {
      suppressUndo.current = false;
      pending.current += diff;
      shownRef.current = target;
      setShown(target);
      schedule();
    }
    if (advance && onEnterNext) {
      requestAnimationFrame(() => onEnterNext());
    }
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
              data-stock-qty={variant.id}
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
              onBlur={() => commit(draft, false)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commit(draft, true);
                }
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
