import { Link, useLocation } from "@tanstack/react-router";
import { BarChart3, CalendarClock, LayoutDashboard, LogOut, Package, PackageCheck, ReceiptText, Settings as SettingsIcon } from "lucide-react";
import { useAccess } from "@/lib/access";
import { ROLE_LABELS } from "@/lib/staff";
import { LOGO_URL, initials } from "@/lib/format";
import { cn } from "@/lib/utils";

export const NAV = [
  { to: "/", label: "Overview", icon: LayoutDashboard },
  { to: "/prep", label: "Prep", icon: PackageCheck },
  { to: "/inventory", label: "Inventory", icon: Package },
  { to: "/sales", label: "Sales", icon: ReceiptText },
  { to: "/meetups", label: "Meetups", icon: CalendarClock },
  { to: "/reports", label: "Reports", icon: BarChart3 },
  { to: "/settings", label: "Settings", icon: SettingsIcon },
];

function isActive(pathname, to) {
  if (to === "/") return pathname === "/";
  return pathname === to || pathname.startsWith(`${to}/`);
}

export default function MgmtShell({ children }) {
  const { person, lock } = useAccess();
  const location = useLocation();

  if (!person) return null;

  return (
    <div className="min-h-[100dvh] bg-muted/30">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-border bg-white lg:flex">
        <div className="flex h-20 items-center border-b border-border px-5">
          <Link to="/" className="flex items-center gap-2">
            <img src={LOGO_URL} alt="MidMo Sneakers" className="h-9 w-auto object-contain" />
          </Link>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4">
          <div className="space-y-1">
            {NAV.map((item) => (
              <SidebarLink key={item.to} item={item} active={isActive(location.pathname, item.to)} />
            ))}
          </div>
        </nav>

        <div className="border-t border-border p-3">
          <div className="flex items-center gap-2.5 rounded-xl px-2 py-2">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary">
              {initials(person.name)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{person.name}</p>
              <p className="text-[11px] text-muted-foreground">{ROLE_LABELS[person.role] || "Partner"}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => lock()}
            className="mt-1 flex h-10 w-full items-center gap-2 rounded-xl px-3 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            <LogOut className="h-4 w-4" /> Lock app
          </button>
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-border bg-white/90 px-4 backdrop-blur lg:hidden">
          <Link to="/">
            <img src={LOGO_URL} alt="MidMo Sneakers" className="h-8 w-auto object-contain" />
          </Link>
          <button
            type="button"
            onClick={() => lock()}
            className="grid h-10 w-10 place-items-center rounded-full border border-border text-muted-foreground"
            aria-label="Lock app"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </header>

        <main className="mx-auto w-full max-w-6xl px-4 pb-safe-nav pt-5 sm:px-6 lg:pb-12 lg:pt-8">{children}</main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
        <div className="grid grid-cols-7">
          {NAV.map((item) => {
            const active = isActive(location.pathname, item.to);
            const Icon = item.icon;
            return (
              <Link key={item.to} to={item.to} className="flex min-w-0 flex-col items-center px-0.5 py-2.5">
                <Icon className={cn("h-[18px] w-[18px] shrink-0", active ? "text-primary" : "text-muted-foreground")} strokeWidth={active ? 2.4 : 1.9} />
                <span className={cn("mt-1 max-w-full truncate text-[9px] font-semibold tracking-tight", active ? "text-primary" : "text-muted-foreground")}>
                  {item.label}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

function SidebarLink({ item, active }) {
  return (
    <Link
      to={item.to}
      className={cn(
        "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition",
        active ? "bg-primary/10 text-primary" : "text-foreground/70 hover:bg-muted hover:text-foreground",
      )}
    >
      <item.icon className={cn("h-4 w-4", active ? "text-primary" : "text-muted-foreground")} strokeWidth={active ? 2.4 : 1.9} />
      {item.label}
    </Link>
  );
}