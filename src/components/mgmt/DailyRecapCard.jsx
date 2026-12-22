import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, ClipboardList, Copy } from "lucide-react";
import { getDailyRecap } from "@/lib/server-fns";
import { formatDate, money } from "@/lib/format";
import { copyText } from "@/lib/clipboard";
import { shopNameOf } from "@/lib/spreadsheets";

export function recapText(r, shopName) {
  if (!r) return "";
  const lines = [
    (shopName ? shopName + " — " : "") + "Today's recap (" + formatDate(r.date) + ")",
    "Sales: " + money(r.revenue) + " · Profit: " + money(r.profit) + " · " + r.units + " item" + (r.units === 1 ? "" : "s") + " sold",
  ];
  if (r.methods.length) lines.push("Paid by: " + r.methods.map((m) => m.method + " " + money(m.amount)).join(", "));
  lines.push(
    "Meetups: " + r.meetups.completed + " completed, " + r.meetups.scheduled + " still scheduled, " + r.meetups.noShow + " no-show, " + r.meetups.canceled + " canceled",
  );
  lines.push("Restock: " + r.lowStock + " low, " + r.outOfStock + " out of stock");
  return lines.join("\n");
}

// Owner-only end-of-day recap. Partners never see the button and the server
// refuses the request for them.
export default function DailyRecapCard() {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const { data, isLoading, isError } = useQuery({ queryKey: ["daily-recap"], queryFn: () => getDailyRecap(), enabled: open });

  const copy = async () => {
    const ok = await copyText(recapText(data, shopNameOf({ shop_name: data?.shop_name })));
    if (!ok) return toast.error("Couldn't copy. Try again.");
    setCopied(true);
    toast.success("Recap copied");
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <section className="mb-4 rounded-2xl border border-border bg-white" data-testid="daily-recap">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        data-testid="daily-recap-toggle"
        className="flex w-full items-center gap-3 px-4 py-3 text-left"
      >
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <ClipboardList className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold">Today's recap</span>
          <span className="block truncate text-xs text-muted-foreground">Owner only · sales, payments, meetups, restock</span>
        </span>
        <span className="shrink-0 text-xs font-semibold text-primary">{open ? "Hide" : "Show"}</span>
      </button>
      {open && (
        <div className="border-t border-border px-4 py-3" data-testid="daily-recap-body">
          {isLoading ? (
            <div className="h-24 animate-pulse rounded-xl bg-muted" />
          ) : isError || !data ? (
            <p className="text-sm text-muted-foreground">Couldn't load today's recap.</p>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-muted/50 px-2 py-2">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Sales</p>
                  <p className="break-words text-sm font-extrabold tabular-nums">{money(data.revenue)}</p>
                </div>
                <div className="rounded-xl bg-muted/50 px-2 py-2">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Profit</p>
                  <p className="break-words text-sm font-extrabold tabular-nums text-emerald-700">{money(data.profit)}</p>
                </div>
                <div className="rounded-xl bg-muted/50 px-2 py-2">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Items sold</p>
                  <p className="text-sm font-extrabold tabular-nums">{data.units}</p>
                </div>
              </div>
              <div className="mt-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">By payment</p>
                {data.methods.length === 0 ? (
                  <p className="mt-1 text-xs text-muted-foreground">No sales recorded today yet.</p>
                ) : (
                  <ul className="mt-1 space-y-1">
                    {data.methods.map((m) => (
                      <li key={m.method} className="flex items-center justify-between gap-2 text-sm">
                        <span className="min-w-0 truncate">{m.method}</span>
                        <span className="shrink-0 font-semibold tabular-nums">{money(m.amount)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="mt-3 grid grid-cols-4 gap-1.5 text-center">
                {[
                  ["Done", data.meetups.completed],
                  ["Scheduled", data.meetups.scheduled],
                  ["No-show", data.meetups.noShow],
                  ["Canceled", data.meetups.canceled],
                ].map(([label, n]) => (
                  <div key={label} className="rounded-xl border border-border px-1 py-1.5">
                    <p className="text-sm font-extrabold tabular-nums">{n}</p>
                    <p className="truncate text-[10px] font-semibold text-muted-foreground">{label}</p>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Restock: <span className="font-semibold text-foreground">{data.lowStock}</span> low ·{" "}
                <span className="font-semibold text-foreground">{data.outOfStock}</span> out of stock
              </p>
              <button
                type="button"
                onClick={copy}
                data-testid="copy-recap"
                className="mt-3 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-full border border-border bg-white text-xs font-semibold"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Copied" : "Copy recap text"}
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
