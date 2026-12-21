import { Link } from "@tanstack/react-router";
import { Check, Undo2, Wallet } from "lucide-react";
import { formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";

// One pull from storage: what to grab, who it's for, and how many are already
// in the bag out of how many that buyer needs.
export default function PrepRow({ line, got, done, onGrab, onUndo }) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-2xl border bg-white px-3 py-2.5",
        done ? "border-border/60" : "border-border",
      )}
    >
      <div className="min-w-0 flex-1">
        <p className={cn("truncate text-sm font-semibold", done && "text-muted-foreground line-through")}>
          {line.product_name}
          {line.color ? <span className="font-normal text-muted-foreground"> · {line.color}</span> : null}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          Size {line.size || "—"}
          {line.needed > 1 ? ` · ${line.needed} needed` : ""}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-1">
          <Link
            to="/meetups"
            search={{ open: line.meetupId }}
            className="inline-block max-w-full truncate rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground transition hover:text-primary"
          >
            {line.buyer}
            {line.time ? ` · ${formatTime(line.time)}` : ""}
          </Link>
          {line.payment_method && (
            <span className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
              <Wallet className="h-2.5 w-2.5" /> {line.payment_method}
            </span>
          )}
        </div>
      </div>

      <div className="shrink-0 text-right">
        <p className={cn("text-xs font-bold tabular-nums", done ? "text-emerald-700" : "text-muted-foreground")}>
          {got} / {line.needed}
        </p>
        {done ? (
          <button
            type="button"
            onClick={onUndo}
            className="mt-1 inline-flex h-8 items-center gap-1 rounded-full border border-border bg-white px-2.5 text-[11px] font-semibold text-muted-foreground"
          >
            <Undo2 className="h-3 w-3" /> Undo
          </button>
        ) : (
          <button
            type="button"
            onClick={onGrab}
            className="mt-1 inline-flex h-8 items-center gap-1 rounded-full bg-primary px-3 text-[11px] font-bold text-primary-foreground"
          >
            <Check className="h-3 w-3" /> Got it
          </button>
        )}
      </div>
    </div>
  );
}