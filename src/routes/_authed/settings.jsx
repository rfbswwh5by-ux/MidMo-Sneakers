import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Download, Loader2, Smartphone, Store } from "lucide-react";
import PageHeader from "@/components/mgmt/PageHeader";
import PeopleSection from "@/components/mgmt/PeopleSection";
import HomeScreenHelp from "@/components/mgmt/HomeScreenHelp";
import { downloadInventoryWorkbook, inventoryCsvRows } from "@/components/mgmt/ImportDialog";
import { exportInventorySheet, exportSalesBackup, getBusinessSettings, saveBusinessSettings } from "@/lib/server-fns";
import { downloadCsv } from "@/lib/db";
import { ctDateStamp, shopSlug } from "@/lib/spreadsheets";
import { useAccess } from "@/lib/access";
import { markStale } from "@/lib/sync";

export const Route = createFileRoute("/_authed/settings")({
  head: () => ({ meta: [{ title: "Settings — MidMo Sneakers" }] }),
  component: SettingsPage,
});

const inputClass =
  "h-11 w-full rounded-xl border border-border bg-white px-3.5 text-[16px] sm:text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15";

function SettingsPage() {
  const queryClient = useQueryClient();
  const { profile } = useAccess();
  const { data, isLoading } = useQuery({ queryKey: ["settings"], queryFn: () => getBusinessSettings() });
  const [threshold, setThreshold] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  const [shopName, setShopName] = useState("");
  const [tagline, setTagline] = useState("");
  const [brandSaving, setBrandSaving] = useState(false);
  const [brandSaved, setBrandSaved] = useState(false);
  const [brandError, setBrandError] = useState("");

  const [backupBusy, setBackupBusy] = useState("");
  const [backupError, setBackupError] = useState("");

  useEffect(() => {
    if (data) {
      setThreshold(String(data.low_stock_threshold ?? 1));
      setShopName(data.shop_name || "");
      setTagline(data.shop_tagline || "");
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

  const saveBranding = async (e) => {
    e.preventDefault();
    setBrandError("");
    setBrandSaved(false);
    const value = Number(data?.low_stock_threshold ?? 1);
    setBrandSaving(true);
    try {
      await saveBusinessSettings({
        data: { low_stock_threshold: value, shop_name: shopName.trim(), shop_tagline: tagline.trim() },
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["settings"] }),
        queryClient.invalidateQueries({ queryKey: ["inventory"] }),
      ]);
      setBrandSaved(true);
    } catch (err) {
      setBrandError(err?.message || "Could not save your shop name.");
    } finally {
      setBrandSaving(false);
    }
  };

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
      <PageHeader title="Settings" subtitle="Stock alerts, shop name, backups and who can get in" />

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
          </form>

          {profile?.isOwner && (
            <form onSubmit={saveBranding} className="rounded-2xl border border-border bg-white p-4 sm:p-5" data-testid="shop-branding">
              <div className="flex items-center gap-2">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary">
                  <Store className="h-4 w-4" />
                </span>
                <h2 className="text-sm font-bold">Shop name</h2>
              </div>
              <label className="mt-4 block">
                <span className="mb-1.5 block text-xs font-semibold">Shop name</span>
                <input
                  value={shopName}
                  onChange={(e) => {
                    setShopName(e.target.value);
                    setBrandSaved(false);
                  }}
                  maxLength={60}
                  placeholder="MidMo Sneakers"
                  className={inputClass}
                />
              </label>
              <label className="mt-3 block">
                <span className="mb-1.5 block text-xs font-semibold">Short tagline (optional)</span>
                <input
                  value={tagline}
                  onChange={(e) => {
                    setTagline(e.target.value);
                    setBrandSaved(false);
                  }}
                  maxLength={80}
                  placeholder="Buy, Sell, Trade"
                  className={inputClass}
                />
              </label>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                Used on copied meetup texts and on restock and inventory spreadsheets. Leave blank to use "MidMo Sneakers".
              </p>
              {brandError && <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{brandError}</p>}
              <div className="mt-4 flex items-center gap-3">
                <button
                  type="submit"
                  disabled={brandSaving}
                  className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-primary-foreground disabled:opacity-60"
                >
                  {brandSaving && <Loader2 className="h-4 w-4 animate-spin" />}
                  Save shop name
                </button>
                {brandSaved && <span className="text-xs font-semibold text-emerald-700">Saved</span>}
              </div>
            </form>
          )}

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

      <PeopleSection />
    </>
  );
}
