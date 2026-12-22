import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Download, Loader2, ShieldCheck, Smartphone } from "lucide-react";
import PageHeader from "@/components/mgmt/PageHeader";
import PeopleSection from "@/components/mgmt/PeopleSection";
import HomeScreenHelp from "@/components/mgmt/HomeScreenHelp";
import { downloadInventoryWorkbook, inventoryCsvRows } from "@/components/mgmt/ImportDialog";
import { exportInventorySheet, exportSalesBackup, getBusinessSettings, saveBusinessSettings } from "@/lib/server-fns";
import { downloadCsv } from "@/lib/db";
import { ctDateStamp, shopSlug } from "@/lib/spreadsheets";
import { useAccess } from "@/lib/access";
import { markStale } from "@/lib/sync";
import { Link } from "@tanstack/react-router";
import { BookOpen } from "lucide-react";
import { TrashSection } from "@/components/mgmt/OwnerTools";

export const Route = createFileRoute("/_authed/settings")({
  head: () => ({ meta: [{ title: "Settings — MidMo Sneakers" }] }),
  component: SettingsPage,
});

const inputClass =
  "h-11 w-full rounded-xl border border-border bg-white px-3.5 text-[16px] sm:text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15";

function SettingsPage() {
  const queryClient = useQueryClient();
  const { profile, setAutoLockSeconds } = useAccess();
  const { data, isLoading } = useQuery({ queryKey: ["settings"], queryFn: () => getBusinessSettings() });
  const [threshold, setThreshold] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  const [autoLock, setAutoLock] = useState("15");
  const [lockSaving, setLockSaving] = useState(false);
  const [lockSaved, setLockSaved] = useState(false);
  const [lockError, setLockError] = useState("");

  const [backupBusy, setBackupBusy] = useState("");
  const [backupError, setBackupError] = useState("");

  useEffect(() => {
    if (data) {
      setThreshold(String(data.low_stock_threshold ?? 1));
      setAutoLock(String(data.auto_lock_seconds ?? 15));
    }
  }, [data]);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setSaved(false);
    const value = Number(threshold);
    if (!Number.isInteger(value) || value < 0) return setError("Enter a whole number, 0 or higher.");
    setSaving(true);
    try {
      await saveBusinessSettings({ data: { low_stock_threshold: value } });
      queryClient.invalidateQueries({ queryKey: ["settings"] });
      markStale(queryClient, ["inventory", "dashboard"]);
      setSaved(true);
    } catch (err) {
      setError(err?.message || "Could not save your settings.");
    } finally {
      setSaving(false);
    }
  };

  const saveSecurity = async (e) => {
    e.preventDefault();
    setLockError("");
    setLockSaved(false);
    const value = Number(data?.low_stock_threshold ?? 1);
    const secs = Number(autoLock);
    setLockSaving(true);
    try {
      await saveBusinessSettings({ data: { low_stock_threshold: value, auto_lock_seconds: secs } });
      setAutoLockSeconds(secs);
      await queryClient.invalidateQueries({ queryKey: ["settings"] });
      setLockSaved(true);
    } catch (err) {
      setLockError(err?.message || "Could not save lock setting.");
    } finally {
      setLockSaving(false);
    }
  };

  const lockLabel = (s) =>
    s === 15 ? "When leaving the app (15 sec)" : s === 60 ? "After 1 minute away" : s === 300 ? "After 5 minutes away" : "Only when closed";

  const backup = async (kind) => {
    setBackupBusy(kind);
    setBackupError("");
    try {
      if (kind === "sales") {
        const sales = await exportSalesBackup();
        const header = ["Date", "Order", "Buyer", "Product", "Brand", "Color", "Size", "Quantity", "Sale price", "Cost", "Profit", "Payment", "Status", "Notes"];
        downloadCsv("sales-backup-" + ctDateStamp() + ".csv", [
          header,
          ...sales.map((s) => [s.sale_date, s.order_id, s.customer_name, s.product_name, s.brand, s.color, s.size, s.quantity, s.sale_price, s.cost_at_sale, s.gross_profit, s.payment_method, s.status, s.notes]),
        ]);
      } else {
        const sheet = await exportInventorySheet();
        if (kind === "inventory-csv") downloadCsv(shopSlug(sheet.shop_name) + "-inventory-backup-" + ctDateStamp() + ".csv", inventoryCsvRows(sheet));
        else await downloadInventoryWorkbook(sheet, "inventory-backup");
      }
    } catch (err) {
      setBackupError(err?.message || "Couldn't make the backup. Try again.");
    } finally {
      setBackupBusy("");
    }
  };

  return (
    <>
      <PageHeader title="Settings" subtitle="Stock alerts, backups and who can get in" />

      <Link
        to="/guide"
        data-testid="guide-link-settings"
        className="mb-4 flex items-center gap-3 rounded-2xl border border-primary/25 bg-primary/5 px-4 py-3"
      >
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <BookOpen className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold">How to use</span>
          <span className="block truncate text-xs text-muted-foreground">Short plain-English guide to the whole app</span>
        </span>
        <span className="shrink-0 text-xs font-semibold text-primary">Open</span>
      </Link>

      {isLoading ? (
        <div className="mt-4 h-40 animate-pulse rounded-2xl bg-white" />
      ) : (
        <div className="space-y-4">
          <form onSubmit={submit} className="rounded-2xl border border-border bg-white p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary">
                <BellRing className="h-4 w-4" />
              </span>
              <h2 className="text-sm font-bold">Low stock alert</h2>
            </div>

            {profile.isOwner ? (
              <>
                <label className="mt-4 block">
                  <span className="mb-1.5 block text-xs font-semibold">Notify me when a size is at or below</span>
                  <input
                    value={threshold}
                    onChange={(e) => {
                      setThreshold(e.target.value.replace(/[^0-9]/g, ""));
                      setSaved(false);
                    }}
                    inputMode="numeric"
                    placeholder="1"
                    className={inputClass}
                  />
                </label>

                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  Any size with this many (or fewer) available shows up under Low stock on your overview and as Low stock in
                  inventory. Products with their own threshold use that number instead.
                </p>

                {error && <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}

                <div className="mt-4 flex items-center gap-3">
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-primary-foreground disabled:opacity-60"
                  >
                    {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                    Save settings
                  </button>
                  {saved && <span className="text-xs font-semibold text-emerald-700">Saved</span>}
                </div>
              </>
            ) : (
              <p className="mt-3 rounded-xl bg-muted/50 px-3.5 py-2.5 text-xs font-medium text-foreground">
                Low stock alert: {Number(data?.low_stock_threshold ?? 1)} or fewer available (managed by owner)
              </p>
            )}
          </form>

          {profile?.isOwner && (
            <section className="rounded-2xl border border-border bg-white p-4 sm:p-5" data-testid="backup">
              <div className="flex items-center gap-2">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary">
                  <Download className="h-4 w-4" />
                </span>
                <h2 className="text-sm font-bold">Backup my data</h2>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                Download a copy of your inventory and sales anytime. Keep it somewhere safe.
              </p>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                <button type="button" disabled={Boolean(backupBusy)} onClick={() => backup("inventory")} className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-primary px-4 text-xs font-bold text-primary-foreground disabled:opacity-60">
                  {backupBusy === "inventory" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  Inventory backup (.xlsx)
                </button>
                <button type="button" disabled={Boolean(backupBusy)} onClick={() => backup("inventory-csv")} className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-border bg-white px-4 text-xs font-semibold disabled:opacity-60">
                  {backupBusy === "inventory-csv" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  Inventory backup (.csv)
                </button>
                <button type="button" disabled={Boolean(backupBusy)} onClick={() => backup("sales")} className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-border bg-white px-4 text-xs font-semibold disabled:opacity-60">
                  {backupBusy === "sales" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  Sales backup (.csv)
                </button>
              </div>
              {backupError && <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{backupError}</p>}
            </section>
          )}

          <form onSubmit={saveSecurity} className="rounded-2xl border border-border bg-white p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary">
                <ShieldCheck className="h-4 w-4" />
              </span>
              <h2 className="text-sm font-bold">App lock &amp; security</h2>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              The app always asks for your password when you close and reopen it (including from your iPhone Home Screen).
            </p>
            {profile.isOwner ? (
              <>
                <label className="mt-4 block">
                  <span className="mb-1.5 block text-xs font-semibold">Also auto-lock when switching apps</span>
                  <select
                    value={autoLock}
                    onChange={(e) => {
                      setAutoLock(e.target.value);
                      setLockSaved(false);
                    }}
                    className={inputClass}
                  >
                    <option value="15">When leaving the app (15 sec — safest)</option>
                    <option value="60">After 1 minute away</option>
                    <option value="300">After 5 minutes away</option>
                    <option value="0">Only when closed</option>
                  </select>
                  <span className="mt-1.5 block text-xs text-muted-foreground">
                    15 seconds locks fast when you leave, while still letting you pick photos from your phone.
                  </span>
                </label>
                {lockError && <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{lockError}</p>}
                {lockSaved && <p className="mt-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">Lock setting saved.</p>}
                <button type="submit" disabled={lockSaving} className="mt-4 inline-flex h-11 items-center gap-2 rounded-full bg-primary px-6 text-sm font-bold text-primary-foreground disabled:opacity-60">
                  {lockSaving && <Loader2 className="h-4 w-4 animate-spin" />}
                  Save lock setting
                </button>
              </>
            ) : (
              <p className="mt-3 rounded-xl bg-muted/50 px-3.5 py-2.5 text-xs font-medium text-foreground">
                Auto-lock: {lockLabel(Number(data?.auto_lock_seconds ?? 15))}
              </p>
            )}
          </form>

          <section className="rounded-2xl border border-border bg-white p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary">
                <Smartphone className="h-4 w-4" />
              </span>
              <h2 className="text-sm font-bold">Use it like an app</h2>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              Add this app to your phone's Home Screen so it opens full screen with one tap.
            </p>
            <div className="mt-3">
              <HomeScreenHelp />
            </div>
          </section>
        </div>
      )}

      {profile?.isOwner && (
        <div className="mt-4 space-y-4">
          <TrashSection />
        </div>
      )}

      {profile.canManageTeam ? (
        <PeopleSection />
      ) : (
        <section className="mt-4 rounded-2xl border border-border bg-white p-4 sm:p-5">
          <h2 className="text-sm font-bold">Team access</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Only the owner can add or remove people.
          </p>
        </section>
      )}
    </>
  );
}
