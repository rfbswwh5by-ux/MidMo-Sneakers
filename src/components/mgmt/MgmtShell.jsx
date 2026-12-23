import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  BarChart3,
  CalendarClock,
  CalendarPlus,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  PackageCheck,
  PackagePlus,
  ReceiptText,
  Search,
  Settings as SettingsIcon,
  Upload,
  X,
  BookOpen,
} from "lucide-react";
import { useAccess } from "@/lib/access";
import { ROLE_LABELS } from "@/lib/staff";
import { LOGO_URL, initials } from "@/lib/format";
import GlobalSearch from "@/components/mgmt/GlobalSearch";
import { cn } from "@/lib/utils";

export const NAV = [
  { to: "/", label: "Overview", icon: LayoutDashboard },
  { to: "/prep", label: "Prep", icon: PackageCheck },
  { to: "/inventory", label: "Inventory", icon: Package },
  { to: "/sales", label: "Sales", icon: ReceiptText },
  { to: "/meetups", label: "Meetups", icon: CalendarClock },
  { to: "/reports", label: "Reports", icon: BarChart3, ownerOnly: true },
  { to: "/settings", label: "Settings", icon: SettingsIcon },
];

// Phone bottom bar: 5 big tabs. Everything else lives under "More".
const MOBILE_TABS = [
  { to: "/", label: "Home", icon: LayoutDashboard },
  { to: "/prep", label: "Prep", icon: PackageCheck },
  { to: "/inventory", label: "Stock", icon: Package },
  { to: "/meetups", label: "Meetups", icon: CalendarClock },
];

const MORE_PATHS = ["/sales", "/reports", "/restock", "/settings", "/guide"];

function isActive(pathname, to) {
  if (to === "/") return pathname === "/";
  return pathname === to || pathname.startsWith(to + "/");
}

export default function MgmtShell({ children }) {
  const { person, profile, lock } = useAccess();
  const location = useLocation();
  const navigate = useNavigate();
  const [moreOpen, setMoreOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  // Branding is locked to MidMo Sneakers.
  const shopName = "MidMo Sneakers";

  // Cmd/Ctrl + K opens search anywhere.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Close sheets when the page changes.
  useEffect(() => {
    setMoreOpen(false);
    setQuickOpen(false);
  }, [location.pathname, location.searchStr]);

  // Other screens (like the Getting Started card) can open Import stock.
  useEffect(() => {
    const openImport = () => navigate({ to: "/inventory", search: { import: "1" } });
    window.addEventListener("midmo:open-import", openImport);
    return () => window.removeEventListener("midmo:open-import", openImport);
  }, [navigate]);

  if (!person) return null;

  const canSeeReports = Boolean(profile?.canViewFinancials);
  const desktopNav = NAV.filter((item) => !item.ownerOnly || canSeeReports);
  const moreActive = MORE_PATHS.some((p) => isActive(location.pathname, p));

  const moreItems = [
    { to: "/sales", label: "Sales", hint: "Past sales and refunds", icon: ReceiptText },
    ...(canSeeReports ? [{ to: "/reports", label: "Reports", hint: "Revenue and profit", icon: BarChart3 }] : []),
    { to: "/restock", label: "Receive delivery", hint: "Add boxes that arrived", icon: PackagePlus },
    { action: "import", label: "Import stock", hint: "Upload or download a spreadsheet", icon: Upload },
    { to: "/settings", label: "Settings", hint: "Alerts, people, backups", icon: SettingsIcon },
    { to: "/guide", label: "How to use", hint: "Plain-English guide to the whole app", icon: BookOpen },
  ];

  const quickActions = [
    { to: "/meetups", search: { new: "1" }, label: "New meetup", hint: "Schedule a meetup with a buyer", icon: CalendarPlus },
    { to: "/sales", search: { new: "1" }, label: "Record sale", hint: "Someone bought something", icon: ReceiptText },
    { to: "/restock", label: "Receive delivery", hint: "Add stock that arrived", icon: PackagePlus },
  ];

  return (
    <div className="min-h-[100dvh] bg-muted/30">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-border bg-white lg:flex">
        <div className="flex h-20 items-center border-b border-border px-5">
          <Link to="/" className="flex min-w-0 items-center gap-2" data-testid="sidebar-brand">
            <img src={LOGO_URL} alt={shopName} className="h-9 w-auto object-contain" />
          </Link>
        </div>

        <div className="px-3 pt-3">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="flex h-10 w-full items-center gap-2 rounded-xl border border-border bg-muted/40 px-3 text-sm text-muted-foreground transition hover:bg-muted"
          >
            <Search className="h-4 w-4" />
            <span className="flex-1 text-left">Search…</span>
            <kbd className="rounded border border-border bg-white px-1.5 text-[10px] font-semibold">⌘K</kbd>
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4">
          <div className="space-y-1">
            {desktopNav.map((item) => (
              <SidebarLink key={item.to} item={item} active={isActive(location.pathname, item.to)} />
            ))}
            <SidebarLink item={{ to: "/guide", label: "How to use", icon: BookOpen }} active={isActive(location.pathname, "/guide")} />
            <Link
              to="/restock"
              className={cn(
                "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition",
                isActive(location.pathname, "/restock") ? "bg-primary/10 text-primary" : "text-foreground/70 hover:bg-muted hover:text-foreground",
              )}
            >
              <PackagePlus className={cn("h-4 w-4", isActive(location.pathname, "/restock") ? "text-primary" : "text-muted-foreground")} />
              Receive delivery
            </Link>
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
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-2 border-b border-border bg-white/90 px-4 backdrop-blur lg:hidden">
          <Link to="/" className="min-w-0" data-testid="mobile-brand">
            <img src={LOGO_URL} alt={shopName} className="h-8 w-auto object-contain" />
          </Link>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="grid h-10 w-10 place-items-center rounded-full border border-border text-muted-foreground"
              aria-label="Search"
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => lock()}
              className="grid h-10 w-10 place-items-center rounded-full border border-border text-muted-foreground"
              aria-label="Lock app"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl px-3.5 pb-36 pt-4 sm:px-6 sm:pt-5 lg:pb-12 lg:pt-8">{children}</main>
      </div>

      {/* Floating quick-action button (phones and tablets; hidden on form, settings, and guide pages) */}
      {!(
        location.pathname === "/restock" ||
        location.pathname === "/settings" ||
        location.pathname === "/guide" ||
        (location.pathname.startsWith("/inventory/") && !location.pathname.startsWith("/inventory/style"))
      ) && (
      <button
        type="button"
        onClick={() => setQuickOpen(true)}
        aria-label="Quick actions"
        className="fixed bottom-[calc(4.15rem+env(safe-area-inset-bottom))] right-3 z-30 grid h-11 w-11 sm:right-4 sm:h-13 sm:w-13 place-items-center rounded-full bg-primary/95 text-primary-foreground shadow-md shadow-primary/25 transition active:scale-95 lg:hidden"
      >
        <span className="text-2xl font-light leading-none">+</span>
      </button>
      )}

      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
        <div className="grid grid-cols-5">
          {MOBILE_TABS.map((item) => {
            const active = isActive(location.pathname, item.to) && !(item.to === "/inventory" && isActive(location.pathname, "/restock"));
            const Icon = item.icon;
            return (
              <Link key={item.to} to={item.to} className="flex min-w-0 flex-col items-center px-1 py-2">
                <Icon className={cn("h-[22px] w-[22px] shrink-0", active ? "text-primary" : "text-muted-foreground")} strokeWidth={active ? 2.4 : 1.9} />
                <span className={cn("mt-1 max-w-full truncate text-[11px] font-semibold tracking-tight", active ? "text-primary" : "text-muted-foreground")}>
                  {item.label}
                </span>
              </Link>
            );
          })}
          <button type="button" onClick={() => setMoreOpen(true)} className="flex min-w-0 flex-col items-center px-1 py-2" aria-label="More">
            <Menu className={cn("h-[22px] w-[22px] shrink-0", moreActive ? "text-primary" : "text-muted-foreground")} strokeWidth={moreActive ? 2.4 : 1.9} />
            <span className={cn("mt-1 text-[11px] font-semibold tracking-tight", moreActive ? "text-primary" : "text-muted-foreground")}>More</span>
          </button>
        </div>
      </nav>

      {moreOpen && (
        <BottomSheet title="More" onClose={() => setMoreOpen(false)} testId="more-sheet">
          <div className="space-y-1.5">
            {moreItems.map((item) => {
              const Icon = item.icon;
              const inner = (
                <>
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{item.label}</span>
                    <span className="block truncate text-xs text-muted-foreground">{item.hint}</span>
                  </span>
                </>
              );
              const cls = "flex w-full items-center gap-3 rounded-2xl border border-border bg-white px-3 py-2.5 text-left transition hover:bg-muted/40";
              if (item.action === "import") {
                return (
                  <button
                    key={item.label}
                    type="button"
                    className={cls}
                    onClick={() => {
                      setMoreOpen(false);
                      navigate({ to: "/inventory", search: { import: "1" } });
                    }}
                  >
                    {inner}
                  </button>
                );
              }
              return (
                <Link key={item.label} to={item.to} className={cls} onClick={() => setMoreOpen(false)}>
                  {inner}
                </Link>
              );
            })}
            <button
              type="button"
              onClick={() => lock()}
              className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-full border border-border bg-white text-sm font-semibold text-muted-foreground"
            >
              <LogOut className="h-4 w-4" /> Lock app
            </button>
          </div>
        </BottomSheet>
      )}

      {quickOpen && (
        <BottomSheet title="What do you want to do?" onClose={() => setQuickOpen(false)} testId="quick-sheet">
          <div className="space-y-2">
            {quickActions.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.label}
                  to={item.to}
                  search={item.search}
                  onClick={() => setQuickOpen(false)}
                  className="flex w-full items-center gap-3 rounded-2xl border border-border bg-white px-3.5 py-3.5 text-left transition hover:border-primary/40 hover:bg-primary/5"
                >
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-bold">{item.label}</span>
                    <span className="block truncate text-xs text-muted-foreground">{item.hint}</span>
                  </span>
                </Link>
              );
            })}
          </div>
        </BottomSheet>
      )}

      <GlobalSearch open={searchOpen} onOpenChange={setSearchOpen} />
    </div>
  );
}

function BottomSheet({ title, onClose, children, testId }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label={title} data-testid={testId}>
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/40" />
      <div className="absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-3xl bg-neutral-50 p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-border" />
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-extrabold tracking-tight">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full border border-border bg-white text-muted-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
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
