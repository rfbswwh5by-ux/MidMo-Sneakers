import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, ListChecks, X } from "lucide-react";
import { getSetupStatus } from "@/lib/server-fns";
import { cn } from "@/lib/utils";

const KEY = "midmo-getting-started";

const readState = () => {
  try {
    return JSON.parse(window.localStorage.getItem(KEY) || "{}") || {};
  } catch {
    return {};
  }
};
const writeState = (value) => {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    // Storage blocked: the checklist just shows again next time.
  }
};

export const isStandalone = () =>
  typeof window !== "undefined" &&
  (window.matchMedia?.("(display-mode: standalone)")?.matches || window.navigator.standalone === true);

// 4-step setup checklist. Steps that are already done are detected automatically.
export default function GettingStarted({ isOwner }) {
  const [state, setState] = useState(null);
  const [openList, setOpenList] = useState(false);
  const { data } = useQuery({ queryKey: ["setup-status"], queryFn: () => getSetupStatus(), staleTime: 30000 });

  useEffect(() => {
    setState(readState());
  }, []);

  if (!state || !data || state.dismissed) {
    return (
      <p className="mb-3 text-right text-xs">
        <Link to="/guide" className="font-semibold text-primary" data-testid="guide-link-home">How to use this app</Link>
      </p>
    );
  }

  const steps = [
    { id: "alert", label: "Set your low stock alert", hint: "Choose when a size counts as low.", done: data.alertSet || state.alert, to: "/settings" },
    ...(isOwner ? [{ id: "helper", label: "Add a helper password", hint: "Let your helper sign in as Partner.", done: data.helperAdded, to: "/settings" }] : []),
    { id: "stock", label: "Add or import your stock", hint: "Import a spreadsheet or add a product.", done: data.hasInventory, to: "/inventory", search: { import: "1" } },
    { id: "home", label: "Add to your Home Screen", hint: "Open it like a real app, full screen.", done: isStandalone() || state.home, action: "home" },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  if (doneCount === steps.length) {
    return (
      <p className="mb-3 text-right text-xs">
        <Link to="/guide" className="font-semibold text-primary" data-testid="guide-link-home">How to use this app</Link>
      </p>
    );
  }

  const dismiss = () => {
    const next = { ...state, dismissed: true };
    writeState(next);
    setState(next);
  };

  return (
    <section className="mb-4 rounded-2xl border border-border bg-white" data-testid="getting-started">
      <div className="flex items-center gap-3 px-4 py-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <ListChecks className="h-4 w-4" />
        </span>
        <button type="button" onClick={() => setOpenList((v) => !v)} className="min-w-0 flex-1 text-left" aria-expanded={openList}>
          <span className="block text-sm font-bold">Getting started</span>
          <span className="block text-xs text-muted-foreground">{doneCount} of {steps.length} done · tap to {openList ? "hide" : "see"} the steps</span>
        </button>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", openList && "rotate-180")} />
        <button type="button" onClick={dismiss} aria-label="Dismiss getting started" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mx-4 mb-3 h-1.5 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: (doneCount / steps.length) * 100 + "%" }} />
      </div>
      {openList && (
        <ul className="divide-y divide-border border-t border-border">
          {steps.map((step) => {
            const body = (
              <>
                <span className={cn("grid h-6 w-6 shrink-0 place-items-center rounded-full border", step.done ? "border-emerald-600 bg-emerald-600 text-white" : "border-border")}>
                  {step.done && <Check className="h-3.5 w-3.5" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-sm font-semibold", step.done && "text-muted-foreground line-through")}>{step.label}</span>
                  <span className="block text-xs text-muted-foreground">{step.hint}</span>
                </span>
              </>
            );
            return (
              <li key={step.id}>
                {step.action === "home" ? (
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-muted/40"
                    onClick={() => window.dispatchEvent(new Event("midmo:home-screen-help"))}
                  >
                    {body}
                  </button>
                ) : (
                  <Link to={step.to} search={step.search} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/40">
                    {body}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="border-t border-border px-4 py-2.5 text-right">
        <Link to="/guide" className="text-xs font-semibold text-primary" data-testid="guide-link-home">New here? Read the How to use guide →</Link>
      </div>
    </section>
  );
}
