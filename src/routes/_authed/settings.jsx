import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Loader2 } from "lucide-react";
import PageHeader from "@/components/mgmt/PageHeader";
import PeopleSection from "@/components/mgmt/PeopleSection";
import { getBusinessSettings, saveBusinessSettings } from "@/lib/server-fns";
import { markStale } from "@/lib/sync";

export const Route = createFileRoute("/_authed/settings")({
  head: () => ({ meta: [{ title: "Settings — MidMo Sneakers" }] }),
  component: SettingsPage,
});

const inputClass =
  "h-11 w-full rounded-xl border border-border bg-white px-3.5 text-[16px] sm:text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15";

function SettingsPage() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["settings"], queryFn: () => getBusinessSettings() });
  const [threshold, setThreshold] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (data) setThreshold(String(data.low_stock_threshold ?? 1));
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

  return (
    <>
      <PageHeader title="Settings" subtitle="Stock alerts and who can get in" />

      {isLoading ? (
        <div className="mt-4 h-40 animate-pulse rounded-2xl bg-white" />
      ) : (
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
      )}

      <PeopleSection />
    </>
  );
}