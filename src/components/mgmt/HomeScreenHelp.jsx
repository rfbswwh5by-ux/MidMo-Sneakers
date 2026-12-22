import { useEffect, useState } from "react";
import { Share, Smartphone, SquarePlus, X } from "lucide-react";

// "Add to Home Screen" helper. Opens from Settings or the Getting Started card
// (window event "midmo:home-screen-help").
export default function HomeScreenHelp({ compact = false }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener("midmo:home-screen-help", show);
    return () => window.removeEventListener("midmo:home-screen-help", show);
  }, []);

  const markSeen = () => {
    try {
      const key = "midmo-getting-started";
      const state = JSON.parse(window.localStorage.getItem(key) || "{}") || {};
      window.localStorage.setItem(key, JSON.stringify({ ...state, home: true }));
    } catch {
      // ignore
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          compact
            ? "text-xs font-semibold text-primary hover:underline"
            : "inline-flex h-10 items-center gap-2 rounded-full border border-border bg-white px-4 text-sm font-semibold"
        }
      >
        {!compact && <Smartphone className="h-4 w-4" />}
        Add to iPhone Home Screen
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" role="dialog" aria-modal="true" aria-label="Add to Home Screen">
          <button type="button" aria-label="Close" className="absolute inset-0" onClick={() => setOpen(false)} />
          <div className="relative w-full max-w-md rounded-t-3xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold tracking-tight">Add to your Home Screen</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full border border-border text-muted-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">Open it like a real app — full screen, one tap from your Home Screen.</p>
            <ol className="mt-4 space-y-3">
              {[
                { icon: Smartphone, text: "Open this site in Safari on your iPhone." },
                { icon: Share, text: "Tap the Share button (the square with an arrow) at the bottom of Safari." },
                { icon: SquarePlus, text: "Scroll down, tap \"Add to Home Screen\", then tap \"Add\"." },
              ].map((step, i) => (
                <li key={i} className="flex items-center gap-3 rounded-2xl border border-border px-3 py-2.5">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                    <step.icon className="h-4 w-4" />
                  </span>
                  <span className="text-sm">
                    <span className="mr-1.5 font-bold text-primary">{i + 1}.</span>
                    {step.text}
                  </span>
                </li>
              ))}
            </ol>
            <p className="mt-3 text-xs text-muted-foreground">On Android (Chrome): tap the ⋮ menu, then "Add to Home screen" or "Install app".</p>
            <button
              type="button"
              onClick={() => {
                markSeen();
                setOpen(false);
              }}
              className="mt-4 h-11 w-full rounded-full bg-primary text-sm font-bold text-primary-foreground"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
