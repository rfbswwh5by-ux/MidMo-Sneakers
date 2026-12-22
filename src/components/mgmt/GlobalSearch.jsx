import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { CalendarClock, Loader2, Package, ReceiptText, Search, User, X } from "lucide-react";
import { globalSearch } from "@/lib/server-fns";
import { formatDate, formatDayLabel, formatTime } from "@/lib/format";

// Universal search (header icon or Cmd/Ctrl+K): styles, buyers, meetups, sales.
export default function GlobalSearch({ open, onOpenChange }) {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    setQ("");
    setResult(null);
    const t = setTimeout(() => inputRef.current?.focus(), 50);
    const onKey = (e) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) return undefined;
    const term = q.trim();
    if (!term) {
      setResult(null);
      setLoading(false);
      return undefined;
    }
    let live = true;
    setLoading(true);
    const timer = setTimeout(() => {
      globalSearch({ data: { q: term } })
        .then((res) => {
          if (live) setResult(res);
        })
        .catch(() => {
          if (live) setResult({ styles: [], buyers: [], meetups: [], sales: [] });
        })
        .finally(() => {
          if (live) setLoading(false);
        });
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q, open]);

  const go = (opts) => {
    onOpenChange(false);
    navigate(opts);
  };

  const empty = useMemo(
    () => result && result.styles.length + result.buyers.length + result.meetups.length + result.sales.length === 0,
    [result],
  );

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-3 pt-[8dvh] sm:pt-[12dvh]" role="dialog" aria-modal="true" aria-label="Search" data-testid="global-search">
      <button type="button" aria-label="Close search" onClick={() => onOpenChange(false)} className="absolute inset-0" />
      <div className="relative flex max-h-[80dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center gap-2 border-b border-border px-3">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search styles, buyers, meetups, sales…"
            aria-label="Search everything"
            className="h-13 min-w-0 flex-1 bg-transparent py-3.5 text-[16px] outline-none sm:text-sm"
          />
          {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
          <button type="button" onClick={() => onOpenChange(false)} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-muted">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {!q.trim() ? (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">
              Try a style ("sp5der"), a size ("hoodie L"), a buyer's name, or a date ("2026-12-22").
            </p>
          ) : empty ? (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">Nothing matches "{q.trim()}".</p>
          ) : result ? (
            <div className="divide-y divide-border">
              <Group title="Stock" icon={Package}>
                {result.styles.map((s) => (
                  <Row
                    key={s.id}
                    title={s.name}
                    sub={[s.brand, s.category, s.colors + " color" + (s.colors === 1 ? "" : "s")].filter(Boolean).join(" · ")}
                    onClick={() => go({ to: "/inventory/style", search: { id: s.id } })}
                  />
                ))}
              </Group>
              <Group title="Meetups" icon={CalendarClock}>
                {result.meetups.map((m) => (
                  <Row
                    key={m.id}
                    title={m.customer_name || "Meetup"}
                    sub={[m.date ? formatDayLabel(m.date) : "", m.time ? formatTime(m.time) : "", m.status].filter(Boolean).join(" · ")}
                    onClick={() => go({ to: "/meetups", search: { open: m.id, filter: "all" } })}
                  />
                ))}
              </Group>
              <Group title="Buyers" icon={User}>
                {result.buyers.map((name) => (
                  <Row key={name} title={name} sub="See their sales" onClick={() => go({ to: "/sales", search: { q: name } })} />
                ))}
              </Group>
              <Group title="Sales" icon={ReceiptText}>
                {result.sales.map((s) => (
                  <Row
                    key={s.id}
                    title={s.product_name + (s.size ? " · Size " + s.size : "")}
                    sub={[s.customer_name, s.sale_date ? formatDate(s.sale_date) : "", s.status === "reversed" ? "Reversed" : ""].filter(Boolean).join(" · ")}
                    onClick={() => go({ to: "/sales", search: { q: s.customer_name || s.product_name } })}
                  />
                ))}
              </Group>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Group({ title, icon: Icon, children }) {
  const items = Array.isArray(children) ? children : [children];
  if (!items.some(Boolean) || items.length === 0) return null;
  return (
    <div className="py-1.5">
      <p className="flex items-center gap-1.5 px-4 pb-1 pt-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
        <Icon className="h-3 w-3" /> {title}
      </p>
      {children}
    </div>
  );
}

function Row({ title, sub, onClick }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full flex-col items-start px-4 py-2.5 text-left transition hover:bg-muted/50">
      <span className="max-w-full truncate text-sm font-semibold">{title}</span>
      {sub && <span className="max-w-full truncate text-xs text-muted-foreground">{sub}</span>}
    </button>
  );
}
