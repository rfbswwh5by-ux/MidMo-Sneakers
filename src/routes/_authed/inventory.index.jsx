import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckSquare, Download, Package, PackagePlus, Plus, Search, Tag, Trash2, Upload } from "lucide-react";
import PageHeader from "@/components/mgmt/PageHeader";
import EmptyState from "@/components/mgmt/EmptyState";
import ImportDialog from "@/components/mgmt/ImportDialog";
import InventoryGroupCard, { groupProductIds } from "@/components/mgmt/InventoryGroupCard";
import ConfirmDialog from "@/components/mgmt/ConfirmDialog";
import RestockNeedsList, { RestockCopyBar, allLowOutRows, restockFilterLabel } from "@/components/mgmt/RestockNeedsList";
import { availableOf, downloadCsv, fetchInventory, productStock, variantsFor } from "@/lib/db";
import { buildGroups } from "@/lib/inventoryGroups";
import { readUi, writeUi } from "@/lib/uiState";
import { cn } from "@/lib/utils";
import { useAccess } from "@/lib/access";
import { isOpenHold } from "@/lib/holds";
import { money } from "@/lib/format";
import { ctDateStamp, shopNameOf, shopSlug } from "@/lib/spreadsheets";
import BarcodeScanButton from "@/components/mgmt/BarcodeScanButton";
import PriceQueueDialog from "@/components/mgmt/PriceQueueDialog";
import { friendlyError, markStale } from "@/lib/sync";
import { deleteProductsBulk } from "@/lib/server-fns";
import { useQueryClient } from "@tanstack/react-query";

export const Route = createFileRoute("/_authed/inventory/")({
  validateSearch: (search) => ({ import: search.import || undefined }),
  head: () => ({ meta: [{ title: "Inventory — MidMo Sneakers" }] }),
  component: InventoryPage,
});

const SORTS = [
  { value: "newest", label: "Newest" },
  { value: "name", label: "Name A–Z" },
  { value: "stock", label: "Lowest stock" },
  { value: "price", label: "Price high to low" },
];

// A colorway with no selling price yet ($0, blank or missing).
export const needsPrice = (product) => !(Number(product?.price) > 0);

const FILTER_KEY = "midmo.inv.filters";
const savedFilters = () => readUi(FILTER_KEY, {});

function InventoryPage() {
  const { profile } = useAccess();
  const queryClient = useQueryClient();
  const search = Route.useSearch();
  const [importOpen, setImportOpen] = useState(Boolean(search.import));
  // "Import stock" from the More menu can land here while this page is already open.
  useEffect(() => {
    if (search.import) setImportOpen(true);
  }, [search.import]);
  const [term, setTerm] = useState(() => savedFilters().term || "");
  const [category, setCategory] = useState(() => savedFilters().category || "");
  const [brand, setBrand] = useState(() => savedFilters().brand || "");
  const [size, setSize] = useState(() => savedFilters().size || "");
  const [stock, setStock] = useState(() => savedFilters().stock || "");
  const [sort, setSort] = useState(() => savedFilters().sort || "newest");
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [deleteAsk, setDeleteAsk] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [priceQueueOpen, setPriceQueueOpen] = useState(false);

  useEffect(() => {
    writeUi(FILTER_KEY, { term, category, brand, size, stock, sort });
  }, [term, category, brand, size, stock, sort]);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["inventory"],
    queryFn: fetchInventory,
  });
  // The open meetups arrive with the inventory, so the reserved badges and the
  // meetups behind them can never disagree.
  const meetups = data?.meetups ?? [];

  const rows = useMemo(() => {
    const products = data?.products ?? [];
    const variants = data?.variants ?? [];
    const defaultThreshold = Number(data?.settings?.low_stock_threshold) || 1;
    return products.map((product) => {
      const pv = variantsFor(variants, product.id);
      const { available, onHand } = productStock(pv);
      const threshold = Number(product.low_stock_threshold) || defaultThreshold;
      const state = available <= 0 ? "out" : available <= threshold ? "low" : "in";
      const outSizes = pv.filter((v) => availableOf(v) <= 0).length;
      const reserved = pv.reduce((sum, v) => sum + (Number(v.reserved) || 0), 0);
      return { product, variants: pv, available, onHand, reserved, state, outSizes };
    });
  }, [data]);

  const brands = useMemo(() => [...new Set(rows.map((r) => r.product.brand).filter(Boolean))].sort(), [rows]);
  const categories = useMemo(() => [...new Set(rows.map((r) => r.product.category).filter(Boolean))].sort(), [rows]);
  const sizes = useMemo(
    () => [...new Set(rows.flatMap((r) => r.variants.map((v) => String(v.size))))].sort((a, b) => (parseFloat(a) || 0) - (parseFloat(b) || 0)),
    [rows],
  );
  const filtered = useMemo(() => {
    const q = term.trim().toLowerCase();
    let list = rows.filter((row) => {
      const p = row.product;
      if (q && ![p.name, p.brand, p.category, p.model, p.sku, p.color, ...row.variants.flatMap((v) => [v.color, v.sku])]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q))) return false;
      if (category && p.category !== category) return false;
      if (brand && p.brand !== brand) return false;
      if (size && !row.variants.some((v) => String(v.size) === size && availableOf(v) > 0)) return false;
      if (stock === "in" && row.state !== "in") return false;
      if (stock === "low" && row.state !== "low") return false;
      if (stock === "out" && row.outSizes === 0) return false;
      // "Missing price": colorways imported or saved at $0 / no price.
      if (stock === "noprice" && !needsPrice(row.product)) return false;
      return true;
    });
    if (sort === "name") list = [...list].sort((a, b) => a.product.name.localeCompare(b.product.name));
    else if (sort === "stock") list = [...list].sort((a, b) => a.available - b.available);
    else if (sort === "price") list = [...list].sort((a, b) => (Number(b.product.price) || 0) - (Number(a.product.price) || 0));
    return list;
  }, [rows, term, category, brand, size, stock, sort]);

  const groups = useMemo(() => {
    const list = buildGroups(filtered);
    if (sort === "name") return [...list].sort((a, b) => a.name.localeCompare(b.name));
    if (sort === "stock") return [...list].sort((a, b) => a.available - b.available);
    if (sort === "price") return [...list].sort((a, b) => b.price - a.price);
    return list;
  }, [filtered, sort]);

  // Every style in the catalog, so the header count never depends on the filters.
  const allGroups = useMemo(() => buildGroups(rows), [rows]);
  const narrowed = filtered.length !== rows.length;

  // Low stock / Out of stock tabs: the sizes to restock among the colorways
  // currently shown (so Search, Brand, Category and Size filters all apply).
  const tabRestockRows = useMemo(() => {
    if (stock !== "low" && stock !== "out") return [];
    const shown = new Set(filtered.map((r) => r.product.id));
    const defaultThreshold = Number(data?.settings?.low_stock_threshold) || 1;
    let list = allLowOutRows(data?.products ?? [], data?.variants ?? [], defaultThreshold).filter((row) =>
      shown.has(row.product_id),
    );
    // "Out of stock" lists colorways that have a sold-out size: copy only those OUT sizes.
    if (stock === "out") list = list.filter((row) => row.available <= 0);
    if (size) list = list.filter((row) => String(row.size) === size);
    return list;
  }, [stock, filtered, data, size]);
  const restockTab = stock === "low" || stock === "out";

  const totals = useMemo(
    () => ({
      available: rows.reduce((s, r) => s + r.available, 0),
      onHand: rows.reduce((s, r) => s + r.onHand, 0),
      reserved: rows.reduce((s, r) => s + r.reserved, 0),
    }),
    [rows],
  );

  // Owner-only stock value over the units that are available right now.
  const stockValue = useMemo(() => {
    let retail = 0;
    let cost = 0;
    let unpriced = 0;
    // Estimated profit only counts priced items, so unpriced ($0) rows never
    // make it look like a loss.
    let pricedRetail = 0;
    let pricedCost = 0;
    let pricedUnits = 0;
    for (const row of rows) {
      const price = Number(row.product.price) || 0;
      const unitCost = Number(row.product.cost) || 0;
      for (const v of row.variants) {
        const avail = availableOf(v);
        if (avail <= 0) continue;
        retail += avail * price;
        cost += avail * unitCost;
        if (!(price > 0)) unpriced += avail;
        else {
          pricedRetail += avail * price;
          pricedCost += avail * unitCost;
          pricedUnits += avail;
        }
      }
    }
    return { retail, cost, profit: pricedRetail - pricedCost, pricedUnits, unpriced };
  }, [rows]);
  const showStockValue = Boolean(profile.canViewFinancials) && !isLoading && rows.length > 0;

  const subtitle = isLoading
    ? "Loading…"
    : [
        narrowed
          ? `${groups.length} of ${allGroups.length} styles`
          : `${allGroups.length} style${allGroups.length === 1 ? "" : "s"}`,
        `${rows.length} color${rows.length === 1 ? "" : "s"}`,
        `${totals.available} available`,
        `${totals.reserved} reserved`,
      ].join(" · ");

  const exportCsv = () => {
    const withCost = Boolean(profile.canViewFinancials);
    const header = ["Product", "Brand", "Category", "Color", "Size", "SKU", "Quantity", "Reserved", ...(withCost ? ["Cost"] : []), "Selling price", "Availability"];
    const costCell = (p) => (withCost ? [Number(p.cost) || 0] : []);
    const body = rows.flatMap((row) =>
      row.variants.length > 0
        ? row.variants.map((v) => [
            row.product.name,
            row.product.brand,
            row.product.category,
            v.color || row.product.color || "",
            v.size,
            v.sku || row.product.sku || "",
            Number(v.quantity) || 0,
            Number(v.reserved) || 0,
            ...costCell(row.product),
            Number(row.product.price) || 0,
            row.product.availability || "",
          ])
        : [[row.product.name, row.product.brand, row.product.category, row.product.color || "", "", row.product.sku || "", 0, 0, ...costCell(row.product), row.product.price || 0, row.product.availability || ""]],
    );
    downloadCsv(shopSlug(shopNameOf(data?.settings)) + "-inventory-" + ctDateStamp() + ".csv", [header, ...body]);
  };

  const toggleIds = (ids) =>
    setSelected((cur) => {
      const next = new Set(cur);
      const all = ids.length > 0 && ids.every((id) => next.has(id));
      for (const id of ids) {
        if (all) next.delete(id);
        else next.add(id);
      }
      return next;
    });

  // "Out of stock" lists any colorway that has at least one sold-out size, so a
  // shown style can still hold in-stock colors. Selecting from that view only
  // ever picks colorways that are really out of stock (nothing available).
  const outOnly = stock === "out";
  const priceOnly = stock === "noprice";
  const outIds = new Set(filtered.filter((r) => r.available <= 0).map((r) => r.product.id));
  const unpricedIds = new Set(filtered.filter((r) => needsPrice(r.product)).map((r) => r.product.id));
  // Views that list a style because only some of its colors match: selecting
  // only ever picks the colorways that really match that view.
  const limitIds = outOnly ? outIds : priceOnly ? unpricedIds : null;
  const limitTo = (ids) => (limitIds ? ids.filter((id) => limitIds.has(id)) : ids);
  const selectableIds = (g) => limitTo(groupProductIds(g));
  const shownIds = groups.flatMap(selectableIds);
  const allShownSelected = shownIds.length > 0 && shownIds.every((id) => selected.has(id));
  const selectedStyles = groups.filter((g) => {
    const ids = groupProductIds(g);
    return ids.length > 0 && ids.every((id) => selected.has(id));
  }).length;
  // Styles that are only partly selected still count their picked colorways.
  const partialStyles = groups.filter((g) => {
    const ids = groupProductIds(g);
    const n = ids.filter((id) => selected.has(id)).length;
    return n > 0 && n < ids.length;
  }).length;
  const selectedProducts = rows.filter((r) => selected.has(r.product.id));
  const selectedSizes = selectedProducts.reduce((n, r) => n + r.variants.length, 0);
  const selectedVariantIds = new Set(selectedProducts.flatMap((r) => r.variants.map((v) => v.id)));
  const heldMeetups = meetups.filter(
    (m) => isOpenHold(m) && (m.items ?? []).some((i) => selectedVariantIds.has(i?.variant_id)),
  ).length;

  const exitSelect = () => {
    setSelectMode(false);
    setSelected(new Set());
  };

  const deleteSelected = async () => {
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteProductsBulk({ data: { ids: [...selected] } });
      setDeleteAsk(false);
      exitSelect();
      markStale(queryClient, ["dashboard", "restock-needs"]);
      await queryClient.invalidateQueries({ queryKey: ["inventory"] });
    } catch (err) {
      setDeleteError(friendlyError(err, "Could not delete the selected items."));
    } finally {
      setDeleting(false);
    }
  };

  const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");

  return (
    <>
      <PageHeader
        title="Inventory"
        subtitle={subtitle}
        action={
          <>
            <button type="button" onClick={() => setImportOpen(true)} className="grid h-10 w-10 place-items-center rounded-full border border-border bg-white" aria-label="Import inventory">
              <Upload className="h-4 w-4" />
            </button>
            <button type="button" onClick={exportCsv} className="grid h-10 w-10 place-items-center rounded-full border border-border bg-white" aria-label="Export inventory">
              <Download className="h-4 w-4" />
            </button>
            <Link to="/inventory/new" className="inline-flex h-10 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground">
              <Plus className="h-4 w-4" /> Add
            </Link>
          </>
        }
      />

      {showStockValue && (
        <p className="-mt-2 mb-3 break-words text-[11px] leading-relaxed text-muted-foreground" data-testid="stock-value">
          Stock value: <span className="whitespace-nowrap"><span className="font-semibold text-foreground">{money(stockValue.retail)}</span> retail</span> ·{" "}
          <span className="whitespace-nowrap"><span className="font-semibold text-foreground">{money(stockValue.cost)}</span> cost</span> ·{" "}
          {stockValue.pricedUnits > 0 && (
            <span className="whitespace-nowrap">
              <span className={cn("font-semibold", stockValue.profit < 0 ? "text-red-600" : "text-emerald-700")}>
                {stockValue.profit > 0 ? "+" : ""}
                {money(stockValue.profit)}
              </span>{" "}
              est. profit{stockValue.unpriced > 0 ? " (on priced items)" : ""}
            </span>
          )}
          {stockValue.unpriced > 0 && <span className="whitespace-nowrap"> · {stockValue.unpriced} unpriced</span>}
        </p>
      )}

      <Link
        to="/restock"
        className="mb-3 flex items-center gap-2.5 rounded-2xl border border-primary/25 bg-primary/5 px-3.5 py-3 text-sm font-semibold text-primary"
      >
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary/10">
          <PackagePlus className="h-4 w-4" />
        </span>
        <span className="leading-tight">Receive delivery <span className="font-normal text-primary/70">· add boxes that arrived</span></span>
      </Link>

      {profile.isOwner && rows.length > 0 && (
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            onClick={() => {
              setSelectMode((v) => !v);
              setSelected(new Set());
              setDeleteError("");
            }}
            aria-pressed={selectMode}
            className={cn(
              "inline-flex h-10 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold",
              selectMode ? "border-primary bg-primary text-primary-foreground" : "border-border bg-white",
            )}
          >
            <CheckSquare className="h-4 w-4" /> {selectMode ? "Done selecting" : "Select"}
          </button>
        </div>
      )}

      <div className="flex items-center gap-2">
      <div className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder="Search name, brand, category, color, SKU"
          className="h-11 w-full rounded-xl border border-border bg-white pl-11 pr-4 text-[16px] sm:text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
        />
      </div>
      <BarcodeScanButton iconOnly className="h-11 w-11 shrink-0 rounded-xl" />
      </div>

      <div className="no-scrollbar mt-3 flex flex-wrap gap-2 pb-1">
        <FilterChip active={!stock} onClick={() => setStock("")}>All</FilterChip>
        <FilterChip active={stock === "in"} onClick={() => setStock("in")}>In stock</FilterChip>
        <FilterChip active={stock === "low"} onClick={() => setStock("low")}>Low stock</FilterChip>
        <FilterChip active={stock === "out"} onClick={() => setStock("out")}>Out of stock</FilterChip>
        <FilterChip active={stock === "restock"} onClick={() => setStock("restock")}>Order list</FilterChip>
        <FilterChip active={stock === "noprice"} onClick={() => setStock("noprice")}>Missing price</FilterChip>
        {rows.some((r) => needsPrice(r.product)) && (
          <button
            type="button"
            onClick={() => setPriceQueueOpen(true)}
            data-testid="price-missing-btn"
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-3.5 py-1.5 text-xs font-bold text-amber-800"
          >
            <Tag className="h-3.5 w-3.5" /> Price missing ({rows.filter((r) => needsPrice(r.product)).length})
          </button>
        )}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <MiniSelect value={category} onChange={setCategory} placeholder="Category" options={categories} />
        <MiniSelect value={brand} onChange={setBrand} placeholder="Brand" options={brands} />
        <MiniSelect value={size} onChange={setSize} placeholder="Size" options={sizes} />
        <select value={sort} onChange={(e) => setSort(e.target.value)} className="h-10 w-full min-w-0 rounded-xl border border-border bg-white px-3 text-[16px] sm:text-sm outline-none focus:border-primary">
          {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
      </div>

      {isError && rows.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-border bg-white p-8 text-center">
          <p className="text-sm font-semibold">Couldn't load your inventory.</p>
          <p className="mt-1 text-sm text-muted-foreground">Check your connection and try again.</p>
          <button
            type="button"
            onClick={() => refetch()}
            className="mt-4 inline-flex h-10 items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground"
          >
            Try again
          </button>
        </div>
      ) : isLoading ? (
        <div className="mt-6 space-y-2">
          {[0, 1, 2, 3].map((i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-white" />)}
        </div>
      ) : stock === "restock" ? (
        <RestockNeedsList
          term={term}
          brand={brand}
          category={category}
          size={size}
          products={data?.products ?? []}
          variants={data?.variants ?? []}
          defaultThreshold={Number(data?.settings?.low_stock_threshold) || 1}
        />
      ) : filtered.length === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon={Package}
            title={rows.length === 0 ? "Your inventory is empty." : "No products match those filters."}
            description={rows.length === 0 ? "Add your first product to start tracking what you have on hand." : "Try clearing a filter or searching a different term."}
            action={
              rows.length === 0 ? (
                <Link to="/inventory/new" className="inline-flex h-11 items-center gap-1.5 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground">
                  <Plus className="h-4 w-4" /> Add product
                </Link>
              ) : (
                <button
                  type="button"
                  data-testid="reset-filters"
                  onClick={() => {
                    setTerm("");
                    setCategory("");
                    setBrand("");
                    setSize("");
                    setStock("");
                  }}
                  className="inline-flex h-11 items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground"
                >
                  Reset filters
                </button>
              )
            }
          />
        </div>
      ) : (
        <>
        {restockTab && (
          <RestockCopyBar
            rows={tabRestockRows}
            filter={restockFilterLabel({ term, brand, category, size })}
            outOnly={stock === "out"}
            view={stock === "out" ? "Out of stock" : "Low stock"}
            label={
              tabRestockRows.length +
              (stock === "out" ? " sold-out size" : " low / out size") +
              (tabRestockRows.length === 1 ? "" : "s") +
              " shown"
            }
          />
        )}
        <div className={selectMode ? "mt-4 space-y-2 pb-32" : "mt-4 space-y-2"}>
          {groups.map((group) => (
            <InventoryGroupCard
              key={group.key}
              group={group}
              meetups={meetups}
              selectMode={selectMode}
              selectedIds={selected}
              onToggleStyle={(ids) => toggleIds(limitTo(ids))}
              limitIds={limitIds}
              onToggleColorway={toggleIds}
            />
          ))}
        </div>
        </>
      )}

      {selectMode && (
        <div
          data-testid="bulk-action-bar"
          className="fixed inset-x-0 bottom-[calc(3.75rem+env(safe-area-inset-bottom))] z-40 px-3 lg:bottom-6 lg:left-64"
        >
          <div className="mx-auto flex max-w-2xl flex-wrap items-center gap-2 rounded-2xl border border-border bg-white/95 p-2.5 shadow-lg backdrop-blur">
            <p className="min-w-0 flex-1 basis-full text-xs font-semibold sm:basis-auto">
              {plural(selectedStyles, "style")}
              {partialStyles > 0 ? " + " + plural(partialStyles, "partial style") : ""} · {plural(selected.size, "color")} selected
            </p>
            <button
              type="button"
              onClick={() =>
                setSelected((cur) => {
                  const next = new Set(cur);
                  if (allShownSelected) shownIds.forEach((id) => next.delete(id));
                  else shownIds.forEach((id) => next.add(id));
                  return next;
                })
              }
              className="h-10 rounded-full border border-border bg-white px-3 text-xs font-semibold"
            >
              {allShownSelected ? "Unselect shown" : "Select all shown"}
            </button>
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              disabled={selected.size === 0}
              className="h-10 rounded-full border border-border bg-white px-3 text-xs font-semibold disabled:opacity-40"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => setDeleteAsk(true)}
              disabled={selected.size === 0}
              className="inline-flex h-10 items-center gap-1 rounded-full bg-red-600 px-3.5 text-xs font-semibold text-white disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete selected
            </button>
            <button
              type="button"
              onClick={exitSelect}
              className="h-10 rounded-full border border-border bg-muted/50 px-3 text-xs font-semibold"
            >
              Done
            </button>
            {deleteError && <p className="basis-full text-xs font-medium text-red-600">{deleteError}</p>}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={deleteAsk}
        onOpenChange={setDeleteAsk}
        title={"Delete " + plural(selected.size, "color") + "?"}
        description={
          "This removes " + plural(selectedStyles + partialStyles, "style") +
          " (" + plural(selected.size, "color") + ", " + plural(selectedSizes, "size") + ") from inventory. Past sales keep their own records." +
          (heldMeetups > 0 ? " Warning: " + plural(heldMeetups, "active meetup") + (heldMeetups === 1 ? " still holds" : " still hold") + " items from this selection." : "")
        }
        confirmLabel="Delete"
        tone="danger"
        busy={deleting}
        onConfirm={deleteSelected}
      />

      <ImportDialog open={importOpen} onOpenChange={setImportOpen} />
      <PriceQueueDialog open={priceQueueOpen} onOpenChange={setPriceQueueOpen} />
    </>
  );
}

function FilterChip({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition",
        active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-white text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function MiniSelect({ value, onChange, placeholder, options, labels = {} }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-10 w-full min-w-0 rounded-xl border border-border bg-white px-3 text-[16px] sm:text-sm outline-none focus:border-primary"
    >
      <option value="">{placeholder}</option>
      {options.map((o) => <option key={o} value={o}>{labels[o] || o}</option>)}
    </select>
  );
}