import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Copy, Download, Eye, EyeOff, Loader2, PackageCheck } from "lucide-react";
import { copyText } from "@/lib/clipboard";
import RestockNeedRow from "@/components/mgmt/RestockNeedRow";
import { getRestockNeeds, setRestockFlag } from "@/lib/server-fns";
import { availableOf, fetchInventory } from "@/lib/db";
import { shopNameOf } from "@/lib/spreadsheets";
import {
  RESTOCK_HEADERS,
  buildRestockTable,
  downloadRestockSpreadsheet,
  restockTableTsv,
} from "@/lib/restockSpreadsheet";
import { friendlyError, markStale } from "@/lib/sync";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Supplier-ready restock text. Shared by Running low, Low stock and Out of stock.
// Grouped Brand -> Style -> Color -> Sizes. Never includes cost, profit, SKUs or IDs.
// ---------------------------------------------------------------------------

const CLOTHING_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "3XL", "4XL", "5XL", "6XL"];
const CLOTHING_ALIASES = { XXXL: "3XL", XXXXL: "4XL", "2X": "2XL", "3X": "3XL", "4X": "4XL" };

const byName = (a, b) => String(a).localeCompare(String(b), "en", { sensitivity: "base", numeric: true });

// Clothing sizes in wearing order, then numeric shoe sizes (4, 4.5 ... 15, also
// "7M" / "6Y"), then anything else alphabetically.
export function compareSizes(a, b) {
  const rank = (value) => {
    const raw = String(value ?? "").trim();
    let key = raw.toUpperCase().replace(/\s+/g, "");
    key = CLOTHING_ALIASES[key] || key;
    const clothing = CLOTHING_ORDER.indexOf(key);
    if (clothing >= 0) return { group: 0, num: clothing, raw };
    const shoe = key.match(/^(\d+(?:\.\d+)?)[A-Z]{0,2}$/);
    if (shoe) return { group: 1, num: parseFloat(shoe[1]), raw };
    return { group: 2, num: 0, raw };
  };
  const ra = rank(a);
  const rb = rank(b);
  return ra.group - rb.group || ra.num - rb.num || byName(ra.raw, rb.raw);
}

// "Mon, Dec 21" in Central time.
export function restockDateLabel(date = new Date()) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(date);
}

// Short "Filter: ..." description so Zeth / the supplier knows which slice this is.
export function restockFilterLabel({ term = "", brand = "", category = "", size = "" } = {}) {
  const parts = [];
  if (brand) parts.push(brand);
  if (category) parts.push(category);
  if (size) parts.push("Size " + size);
  if (term && term.trim()) parts.push('"' + term.trim() + '"');
  return parts.join(" · ");
}

const isBlankColor = (color) => {
  const c = String(color ?? "").trim().toLowerCase();
  return c === "" || c === "default";
};

// Preview only: keep "XL (OUT)" / "1 left)" together so lines never break inside a size.
const previewText = (text) => String(text).replace(/ (\((?:OUT|\d+ left)\))/g, "\u00a0$1");

const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");

export function restockListText(rows, options = {}) {
  const { outOnly = false, filter = "", date = new Date() } = options;
  const list = (rows ?? []).filter((row) => !outOnly || Number(row.available) <= 0);

  // brand -> style -> color
  const brands = new Map();
  const styleKeys = new Set();
  for (const row of list) {
    const brand = String(row.brand ?? "").trim();
    const brandKey = brand.toLowerCase();
    if (!brands.has(brandKey)) brands.set(brandKey, { label: brand, styles: new Map() });
    const brandEntry = brands.get(brandKey);
    const styleName = String(row.product_name ?? "").trim() || "Item";
    const styleKey = styleName.toLowerCase();
    styleKeys.add(brandKey + "|" + styleKey);
    if (!brandEntry.styles.has(styleKey)) brandEntry.styles.set(styleKey, { name: styleName, colors: new Map() });
    const style = brandEntry.styles.get(styleKey);
    const colorLabel = String(row.color ?? "").trim();
    const colorKey = colorLabel.toLowerCase();
    if (!style.colors.has(colorKey)) style.colors.set(colorKey, { label: colorLabel, sizes: [] });
    style.colors.get(colorKey).sizes.push(row);
  }

  const lines = [
    "MidMo Sneakers — Restock Order",
    restockDateLabel(date) + " · " + plural(list.length, "size") + " · " + plural(styleKeys.size, "style") + (outOnly ? " · OUT only" : ""),
  ];
  if (filter) lines.push("Filter: " + filter);

  if (list.length === 0) {
    lines.push("", "Nothing to restock.");
    return lines.join("\n");
  }

  const brandList = [...brands.values()].sort((a, b) => {
    if (!a.label) return 1;
    if (!b.label) return -1;
    return byName(a.label, b.label);
  });

  for (const brand of brandList) {
    lines.push("", (brand.label || "Other").toUpperCase());
    const styles = [...brand.styles.values()].sort((a, b) => byName(a.name, b.name));
    for (const style of styles) {
      lines.push(style.name);
      const colors = [...style.colors.values()].sort((a, b) => byName(a.label, b.label));
      // A style with just one unnamed / "Default" color doesn't need the color label.
      const hideColor = colors.length === 1 && isBlankColor(colors[0].label);
      for (const color of colors) {
        const sizes = [...color.sizes]
          .sort((a, b) => compareSizes(a.size, b.size))
          .map((r) => {
            const left = Number(r.available) || 0;
            return String(r.size ?? "").trim() + " (" + (left <= 0 ? "OUT" : left + " left") + ")";
          });
        const label = hideColor ? "" : (color.label || "Default") + ": ";
        lines.push("  • " + label + sizes.join(", "));
      }
    }
  }
  return lines.join("\n");
}

// Every size across inventory that is low or out (available <= its product's
// low-stock threshold), built from the inventory data already on the page.
export function allLowOutRows(products = [], variants = [], defaultThreshold = 1) {
  const productById = new Map(products.map((p) => [p.id, p]));
  const fallback = Number(defaultThreshold) || 1;
  const rows = [];
  for (const variant of variants) {
    const product = productById.get(variant.product_id);
    if (!product) continue;
    const available = availableOf(variant);
    const threshold = Number(product.low_stock_threshold) || fallback;
    if (available > threshold) continue;
    rows.push({
      variant_id: variant.id,
      product_id: product.id,
      product_name: product.name,
      brand: product.brand || "",
      category: product.category || "",
      color: variant.color || product.color || "",
      size: String(variant.size ?? ""),
      available,
      onHand: Number(variant.quantity) || 0,
      reserved: Number(variant.reserved) || 0,
      sold30: 0,
      target_qty: Number(variant.target_qty) || 0,
    });
  }
  return rows.sort(
    (a, b) =>
      byName(a.brand, b.brand) ||
      byName(a.product_name, b.product_name) ||
      byName(a.color, b.color) ||
      compareSizes(a.size, b.size),
  );
}

// Download spreadsheet + Copy as table + Out only + Preview controls, reused on every restock view.
export function RestockCopyControls({ rows, filter = "", view = "", allowOutOnly = true, outOnly: forcedOutOnly = false, className }) {
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [outOnlyState, setOutOnly] = useState(false);
  const [preview, setPreview] = useState(false);
  const { data: inventory } = useQuery({ queryKey: ["inventory"], queryFn: fetchInventory });
  const shopName = shopNameOf(inventory?.settings);
  const outOnly = allowOutOnly ? outOnlyState : forcedOutOnly;
  const built = useMemo(() => buildRestockTable(rows, { outOnly }), [rows, outOnly]);
  const chosen = built.table;

  const download = async () => {
    setDownloading(true);
    try {
      await downloadRestockSpreadsheet(rows, { outOnly, filter, view, shopName });
      toast.success("Spreadsheet downloaded (" + chosen.length + " size" + (chosen.length === 1 ? "" : "s") + ")");
    } catch {
      toast.error("Couldn't make the spreadsheet. Try again.");
    } finally {
      setDownloading(false);
    }
  };

  const copy = async () => {
    const ok = await copyText(restockTableTsv(chosen));
    if (!ok) return toast.error("Couldn't copy. Try again.");
    setCopied(true);
    toast.success("Copied " + chosen.length + " size" + (chosen.length === 1 ? "" : "s") + " as a table. Paste into Google Sheets or Excel.");
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className={cn("min-w-0", className)} data-testid="restock-copy">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={download}
          disabled={chosen.length === 0 || downloading}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-primary px-3 text-[11px] font-bold text-primary-foreground disabled:opacity-40"
        >
          {downloading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
          Download spreadsheet
        </button>
        <button
          type="button"
          onClick={copy}
          disabled={chosen.length === 0}
          className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full border border-border bg-white px-3 text-[11px] font-semibold disabled:opacity-40"
        >
          {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          {copied ? "Copied" : "Copy as table"}
        </button>
        {allowOutOnly && (
          <button
            type="button"
            onClick={() => setOutOnly((v) => !v)}
            aria-pressed={outOnly}
            className={cn(
              "inline-flex h-9 shrink-0 items-center rounded-full border px-3 text-[11px] font-semibold transition",
              outOnly ? "border-primary bg-primary text-primary-foreground" : "border-border bg-white text-muted-foreground",
            )}
          >
            Out only
          </button>
        )}
        <button
          type="button"
          onClick={() => setPreview((v) => !v)}
          aria-expanded={preview}
          className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-semibold text-muted-foreground underline-offset-2 hover:underline"
        >
          <Eye className="h-3 w-3" /> {preview ? "Hide preview" : "Preview"}
        </button>
      </div>
      {preview && (
        <div className="mt-2 w-full">
          <p className="mb-1.5 text-[11px] text-muted-foreground">
            {chosen.length} size{chosen.length === 1 ? "" : "s"} · {built.out} OUT · {built.low} LOW · fill in "Qty to Order" in the downloaded sheet
          </p>
          <RestockPreviewTable table={chosen} />
        </div>
      )}
    </div>
  );
}

// Clean spreadsheet-style preview: sticky header, sorted Brand -> Style -> Color -> size.
// Phones get a compact stacked list (no sideways scrolling); tablets/desktop get the full table.
export function RestockPreviewTable({ table }) {
  return (
    <div data-testid="restock-preview" className="max-h-96 w-full overflow-auto rounded-xl border border-border bg-white">
      {/* Phone layout */}
      <div className="sm:hidden">
        <div className="sticky top-0 z-[1] flex items-center justify-between bg-primary px-3 py-1.5 text-[11px] font-bold text-primary-foreground">
          <span>Brand · Style · Color</span>
          <span>Size · Status · In stock</span>
        </div>
        {table.length === 0 ? (
          <p className="px-3 py-4 text-center text-[11px] text-muted-foreground">Nothing to restock.</p>
        ) : (
          <ul className="divide-y divide-border">
            {table.map((r, i) => (
              <li key={i} className={cn("flex items-start gap-2 px-3 py-2 text-[11px]", i % 2 ? "bg-muted/30" : "bg-white")}>
                <div className="min-w-0 flex-1">
                  <p className="break-words font-semibold">{r.style}</p>
                  <p className="break-words text-muted-foreground">{[r.brand, r.color].filter(Boolean).join(" · ") || "—"}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="font-semibold">{r.size}</span>
                  <span
                    className={cn(
                      "inline-block rounded px-1.5 py-0.5 text-[10px] font-bold",
                      r.status === "OUT" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700",
                    )}
                  >
                    {r.status}
                  </span>
                  <span className="w-8 text-right tabular-nums text-muted-foreground">{r.inStock}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Tablet / desktop table */}
      <table className="hidden w-full min-w-[520px] border-collapse text-left text-[11px] sm:table">
        <thead className="sticky top-0 z-[1] bg-primary text-primary-foreground">
          <tr>
            {RESTOCK_HEADERS.map((h) => (
              <th key={h} className="whitespace-nowrap px-2 py-1.5 font-bold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {table.length === 0 ? (
            <tr>
              <td colSpan={RESTOCK_HEADERS.length} className="px-2 py-4 text-center text-muted-foreground">
                Nothing to restock.
              </td>
            </tr>
          ) : (
            table.map((r, i) => (
              <tr key={i} className={i % 2 ? "bg-muted/30" : "bg-white"}>
                <td className="px-2 py-1.5 align-top">{r.brand || "—"}</td>
                <td className="px-2 py-1.5 align-top font-semibold">{r.style}</td>
                <td className="px-2 py-1.5 align-top">{r.color || "—"}</td>
                <td className="px-2 py-1.5 text-center align-top">{r.size}</td>
                <td className="px-2 py-1.5 text-center align-top">
                  <span
                    className={cn(
                      "inline-block rounded px-1.5 py-0.5 text-[10px] font-bold",
                      r.status === "OUT" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700",
                    )}
                  >
                    {r.status}
                  </span>
                </td>
                <td className="px-2 py-1.5 text-center align-top tabular-nums">{r.inStock}</td>
                <td className="bg-amber-50 px-2 py-1.5 align-top" aria-label="Qty to order (fill in)" />
                <td className="px-2 py-1.5 align-top" />
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

// Compact bar shown above the list on the Low stock / Out of stock tabs.
export function RestockCopyBar({ rows, filter = "", outOnly = false, label, view = "" }) {
  return (
    <div className="mt-4 flex flex-wrap items-start justify-between gap-2 rounded-2xl border border-border bg-white px-3.5 py-2.5">
      <p className="min-w-0 flex-1 basis-32 pt-2 text-[11px] font-semibold text-muted-foreground">
        {label || plural(rows.length, "size") + " to restock"}
      </p>
      <RestockCopyControls rows={rows} filter={filter} view={view} allowOutOnly={false} outOnly={outOnly} className="w-full sm:w-auto" />
    </div>
  );
}

const MODES = [
  { value: "recent", label: "Sold recently (30d)" },
  { value: "all", label: "All low / out" },
];

export default function RestockNeedsList({
  term = "",
  brand = "",
  category = "",
  size = "",
  products = [],
  variants = [],
  defaultThreshold = 1,
}) {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["restock-needs"], queryFn: () => getRestockNeeds() });
  // The Inventory search and Brand / Category / Size filters narrow this list too.
  const categoryOf = new Map(products.map((p) => [p.id, p.category || ""]));
  const words = term.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (row) => {
    const cat = row.category || categoryOf.get(row.product_id) || "";
    if (brand && row.brand !== brand) return false;
    if (category && cat !== category) return false;
    if (size && String(row.size) !== size) return false;
    if (words.length) {
      const hay = [row.product_name, row.brand, cat, row.color, row.size].filter(Boolean).join(" ").toLowerCase();
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  };

  const recentTotal = (data?.rows ?? []).length + (data?.hidden ?? []).length;
  // Until someone taps a mode: Sold recently when it has items, otherwise all low / out.
  const [modeChoice, setModeChoice] = useState(null);
  const autoAll = !isLoading && recentTotal === 0;
  const mode = modeChoice ?? (autoAll ? "all" : "recent");

  const allRows = useMemo(() => allLowOutRows(products, variants, defaultThreshold), [products, variants, defaultThreshold]);
  const recentRows = (data?.rows ?? []).filter(matches);
  const hidden = (data?.hidden ?? []).filter(matches);
  const rows = mode === "all" ? allRows.filter(matches) : recentRows;
  const filter = restockFilterLabel({ term, brand, category, size });

  const [showHidden, setShowHidden] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  // "Not restocking" moves the row between the two groups right away, so it
  // disappears (or comes back) without re-reading the table.
  const setFlag = async (row, ignored) => {
    setBusy(row.variant_id);
    setError("");
    try {
      await setRestockFlag({ data: { variant_id: row.variant_id, ignored } });
      queryClient.setQueryData(["restock-needs"], (current) => {
        if (!current) return current;
        const keepRows = (current.rows ?? []).filter((item) => item.variant_id !== row.variant_id);
        const keepHidden = (current.hidden ?? []).filter((item) => item.variant_id !== row.variant_id);
        return ignored
          ? { rows: keepRows, hidden: [row, ...keepHidden] }
          : {
              rows: [...keepRows, row].sort((a, b) => b.sold30 - a.sold30 || a.available - b.available),
              hidden: keepHidden,
            };
      });
      markStale(queryClient, ["dashboard"]);
    } catch (err) {
      setError(friendlyError(err, "Could not change that."));
    } finally {
      setBusy("");
    }
  };

  // A removed size leaves this list right away, without re-reading the table.
  const dropRow = (variantId) =>
    queryClient.setQueryData(["restock-needs"], (current) =>
      current
        ? {
            rows: (current.rows ?? []).filter((item) => item.variant_id !== variantId),
            hidden: (current.hidden ?? []).filter((item) => item.variant_id !== variantId),
          }
        : current,
    );

  if (isLoading) {
    return (
      <div className="mt-4 space-y-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-16 animate-pulse rounded-2xl bg-white" />
        ))}
      </div>
    );
  }

  return (
    <div className="mt-4 overflow-hidden rounded-2xl border border-border bg-white" data-testid="restock-needs" data-mode={mode}>
      <div className="flex gap-1.5 border-b border-border px-3 py-2.5" role="tablist" aria-label="Restock list source">
        {MODES.map((m) => (
          <button
            key={m.value}
            type="button"
            role="tab"
            aria-selected={mode === m.value}
            onClick={() => setModeChoice(m.value)}
            className={cn(
              "inline-flex h-8 min-w-0 flex-1 items-center justify-center rounded-full border px-2 text-[11px] font-semibold transition sm:flex-none sm:px-3.5",
              mode === m.value ? "border-primary bg-primary text-primary-foreground" : "border-border bg-white text-muted-foreground",
            )}
          >
            {m.label}
          </button>
        ))}
      </div>

      {autoAll && mode === "all" && (
        <p className="border-b border-border bg-amber-50 px-4 py-2 text-[11px] text-amber-800" data-testid="restock-fallback-note">
          No sales in the last 30 days yet — showing all low and out-of-stock sizes.
        </p>
      )}

      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border px-4 py-2.5">
        <p className="min-w-0 flex-1 basis-40 pt-2 text-[11px] font-semibold text-muted-foreground">
          {mode === "all"
            ? "Every size that is low or out of stock right now (" + plural(rows.length, "size") + ")."
            : "Sizes that sold in the last 30 days and are now low or gone, fastest first."}
        </p>
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
          <RestockCopyControls rows={rows} filter={filter} view={mode === "all" ? "All low / out" : "Sold recently (30d)"} />
          {mode === "recent" && hidden.length > 0 && (
            <button
              type="button"
              onClick={() => setShowHidden((value) => !value)}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-border px-2.5 text-[11px] font-semibold text-muted-foreground transition hover:text-foreground"
            >
              <EyeOff className="h-3 w-3" /> Hidden ({hidden.length})
            </button>
          )}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="px-4 py-8 text-center">
          <PackageCheck className="mx-auto h-6 w-6 text-muted-foreground/50" />
          <p className="mt-2 text-sm text-muted-foreground">
            {mode === "all"
              ? "No low or out-of-stock sizes match."
              : recentTotal === 0
                ? "No size that sold in the last 30 days is low or out of stock."
                : recentRows.length === 0 && (data?.rows ?? []).length > 0
                  ? "Nothing running low matches those filters."
                  : "Everything that's running low is marked not restocking."}
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((row) =>
            mode === "recent" ? (
              <RestockNeedRow
                key={row.variant_id}
                row={row}
                busy={busy === row.variant_id}
                onToggle={setFlag}
                onRemoved={() => dropRow(row.variant_id)}
              />
            ) : (
              <AllLowRow key={row.variant_id} row={row} />
            ),
          )}
        </ul>
      )}

      {mode === "recent" && showHidden && hidden.length > 0 && (
        <div className="border-t border-border bg-muted/30">
          <p className="px-4 py-2 text-[11px] font-semibold text-muted-foreground">Not restocking</p>
          <ul className="divide-y divide-border">
            {hidden.map((row) => (
              <RestockNeedRow
                key={row.variant_id}
                row={row}
                hidden
                busy={busy === row.variant_id}
                onToggle={setFlag}
                onRemoved={() => dropRow(row.variant_id)}
              />
            ))}
          </ul>
        </div>
      )}

      {error && <p className="px-4 py-2 text-xs font-medium text-red-600">{error}</p>}
    </div>
  );
}

function AllLowRow({ row }) {
  return (
    <li className="flex items-center gap-x-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{row.product_name}</p>
        <p className="truncate text-xs text-muted-foreground">
          {[row.brand, row.color, "Size " + row.size].filter(Boolean).join(" · ")}
        </p>
      </div>
      <p className={cn("shrink-0 text-xs font-bold", row.available <= 0 ? "text-red-600" : "text-amber-600")}>
        {row.available <= 0 ? "Sold out" : row.available + " left"}
      </p>
    </li>
  );
}
