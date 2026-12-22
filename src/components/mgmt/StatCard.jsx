import { cn } from "@/lib/utils";

export default function StatCard({ label, value, hint, icon: Icon, tone = "default", onClick }) {
  const Wrapper = onClick ? "button" : "div";
  return (
    <Wrapper
      onClick={onClick}
      className={cn(
        "min-w-0 rounded-2xl border border-border bg-white p-3.5 text-left transition sm:p-4",
        onClick && "hover:border-foreground/15 hover:shadow-sm",
      )}
    >
      <div className="flex items-start justify-between gap-1.5 sm:gap-2">
        <p className="min-w-0 text-[10px] font-semibold uppercase leading-tight tracking-wider text-muted-foreground min-[375px]:text-[11px]">
          {label}
        </p>
        {Icon && (
          <span
            className={cn(
              "grid h-7 w-7 shrink-0 place-items-center rounded-lg sm:h-8 sm:w-8",
              tone === "warn" ? "bg-amber-50 text-amber-600" : tone === "primary" ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
            )}
          >
            <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
          </span>
        )}
      </div>
      <p className="mt-2 truncate text-xl font-bold tabular-nums tracking-tight min-[375px]:text-2xl">{value}</p>
      {hint && <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-muted-foreground min-[375px]:text-xs">{hint}</p>}
    </Wrapper>
  );
}
