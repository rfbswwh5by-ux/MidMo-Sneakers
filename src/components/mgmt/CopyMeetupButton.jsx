import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Check, Copy } from "lucide-react";
import { copyText } from "@/lib/clipboard";
import { meetupText } from "@/lib/meetupText";
import { cn } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { getBusinessSettings } from "@/lib/server-fns";
import { shopNameOf } from "@/lib/spreadsheets";

// One tap copies a ready-to-paste meetup confirmation for the buyer.
export default function CopyMeetupButton({ meetup, className, full = false }) {
  const [copied, setCopied] = useState(false);
  const { data: settings } = useQuery({ queryKey: ["settings"], queryFn: () => getBusinessSettings() });
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async (e) => {
    e?.preventDefault();
    e?.stopPropagation();
    const ok = await copyText(meetupText(meetup, shopNameOf(settings)));
    if (!ok) {
      toast.error("Couldn't copy. Try again.");
      return;
    }
    setCopied(true);
    toast.success("Meetup text copied");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1800);
  };

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={"Copy meetup text for " + (meetup?.customer_name || "this meetup")}
      className={cn(
        "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition",
        copied ? "border-emerald-600 bg-emerald-50 text-emerald-700" : "border-border bg-white text-foreground",
        full && "h-11 w-full text-sm",
        className,
      )}
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? "Copied" : "Copy text"}
    </button>
  );
}
