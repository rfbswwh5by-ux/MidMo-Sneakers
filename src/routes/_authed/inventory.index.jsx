import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Package, PackagePlus, Plus, Search, Upload } from "lucide-react";
import PageHeader from "@/components/mgmt/PageHeader";
import EmptyState from "@/components/mgmt/EmptyState";
import ImportDialog from "@/components/mgmt/ImportDialog";
import InventoryGroupCard from "@/components/mgmt/InventoryGroupCard";
import RestockNeedsList from "@/components/mgmt/RestockNeedsList";
import { availableOf, downloadCsv, fetchInventory, productStock, variantsFor } from "@/lib/db";
import { buildGroups } from "@/lib/inventoryGroups";
import { readUi, writeUi } from "@/lib/uiState";
import { cn } from "@/lib/utils";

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

const FILTER_KEY = "midmo.inv.filters";
const savedFilters = () => readUi(FILTER_KEY, {});

function InventoryPage() {
  const search = Route.useSearch();
  const [importOpen, setImportOpen] = useState(Boolean(search.import));
  const [term, setTerm] = useState(() => savedFilters().term || "");
  const [category, setCategory] = useState(() => savedFilters().category || "");
  const [brand, setBrand] = useState(() => savedFilters().brand || "");
  const [size, setSize] = useState(() => savedFilters().size || "");
  const [stock, setStock] = useState(() => savedFilters().stock || "");
  const [sort, setSort] = useState(() => savedFilters().sort || "newest");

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
      if (q && ![p.name, p.brand, p.model, p.sku, p.color].filter(Boolean).some((v) => String(v).toLowerCase().includes(q))) return false;
      if (category && p.category !== category) return false;
      if (brand && p.brand !== brand) return false;
      if (size && !row.variants.some((v) => String(v.size) === size && availableOf(v) > 0)) return false;
      if (stock === "in" && row.state !== "in") return false;
      if (stock === "low" && row.state !== "low") return false;
      if (stock === "out" && row.outSizes === 0) return false;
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

  const totals = useMemo(
    () => ({
      available: rows.reduce((s, r) => s + r.available, 0),
      onHand: rows.reduce((s, r) => s + r.onHand, 0),
      reserved: rows.reduce((s, r) => s + r.reserved, 0),
    }),
    [rows],
  );

  const subtitle = isLoading
    ? "Loading…"
    : [
        narrowed
          ? `${groups.length} of ${allGroups.length} styles`
          : `${allGroups.length} style${allGroups.length === 1 ? "" : "s"}`,
        `${rows.length} colorway${rows.length === 1 ? "" : "s"}`,
        `${totals.available} available`,
        `${totals.reserved} reserved`,
      ].join(" · ");

  const exportCsv = () => {
    const header = ["Product", "Brand", "Category", "Color", "Size", "SKU", "Quantity", "Reserved", "Cost", "Selling price", "Availability"];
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
            Number(row.product.cost) || 0,
            Number(row.product.price) || 0,
            row.product.availability || "",
          ])
        : [[row.product.name, row.product.brand, row.product.category, row.product.color || "", "", row.product.sku || "", 0, 0, row.product.cost || 0, row.product.price || 0, row.product.availability || ""]],
    );
    downloadCsv(`midmo-inventory-${new Date().toISOString().slice(0, 10)}.csv`, [header, ...body]);
  };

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

      <Link
        to="/restock"
        className="mb-3 flex items-center gap-2.5 rounded-2xl border border-primary/25 bg-primary/5 px-3.5 py-3 text-sm font-semibold text-primary"
      >
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary/10">
          <PackagePlus className="h-4 w-4" />
        </span>
        <span className="leading-tight">Restock / receive delivery</span>
      </Link>

      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder="Search products, brands, SKUs"
          className="h-11 w-full rounded-xl border border-border bg-white pl-11 pr-4 text-[16px] sm:text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
        />
      </div>

      <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto pb-1">
        <FilterChip active={!stock} onClick={() => setStock("")}>All</FilterChip>
        <FilterChip active={stock === "in"} onClick={() => setStock("in")}>In stock</FilterChip>
        <FilterChip active={stock === "low"} onClick={() => setStock("low")}>Low stock</FilterChip>
        <FilterChip active={stock === "out"} onClick={() => setStock("out")}>Out of stock</FilterChip>
        <FilterChip active={stock === "restock"} onClick={() => setStock("restock")}>Running low</FilterChip>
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
        <RestockNeedsList />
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
              ) : null
            }
          />
        </div>
      ) : (
        <div className="mt-4 space-y-2">
          {groups.map((group) => (
            <InventoryGroupCard key={group.key} group={group} meetups={meetups} />
          ))}
        </div>
      )}

      <ImportDialog open={importOpen} onOpenChange={setImportOpen} />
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