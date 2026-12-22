import { useMemo, useState } from "react";
import { ArrowLeft, ChevronRight, Loader2, Minus, Plus, Search, X } from "lucide-react";
import { Image } from "@/components/ui/image";
import { availableOf } from "@/lib/db";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";

const inputClass =
  "h-11 w-full rounded-xl border border-border bg-white px-3.5 text-[16px] sm:text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15";

const selectClass =
  "h-10 w-full min-w-0 rounded-xl border border-border bg-white px-2.5 text-[16px] sm:text-sm outline-none focus:border-primary";

const colorOf = (variant, product) => String(variant?.color || product?.color || "").trim();

// The picker opens on a full screen of styles and grows from there, so older
// stock never looks missing.
const PAGE = 40;

const clean = (value) => String(value ?? "").trim();
const styleKeyOf = (product) => clean(product.name).toLowerCase() + "|" + clean(product.brand).toLowerCase();
const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");

const bySize = (a, b) => (parseFloat(a.size) || 0) - (parseFloat(b.size) || 0) || String(a.size).localeCompare(String(b.size));

// Groups the inventory the same way the Inventory page does: one style per
// product name + brand, with one colorway per color, and each colorway's sizes.
function buildStyles(products, variants) {
  const byProduct = new Map();
  for (const variant of variants) {
    const list = byProduct.get(variant.product_id);
    if (list) list.push(variant);
    else byProduct.set(variant.product_id, [variant]);
  }

  const styles = new Map();
  for (const product of products) {
    if (product.availability === "sold") continue;
    const key = styleKeyOf(product);
    let style = styles.get(key);
    if (!style) {
      style = {
        key,
        name: product.name,
        brand: clean(product.brand),
        category: clean(product.category),
        image: product.images?.[0] || "",
        price: Number(product.price) || 0,
        available: 0,
        colors: new Map(),
        words: [],
      };
      styles.set(key, style);
    }
    if (!style.image && product.images?.[0]) style.image = product.images[0];
    if (!style.category && product.category) style.category = clean(product.category);
    style.words.push(product.name, product.brand, product.category, product.model, product.color, product.sku);

    const own = byProduct.get(product.id) ?? [];
    const addSize = (label, variant) => {
      const colorKey = (label || "Default").toLowerCase();
      let color = style.colors.get(colorKey);
      if (!color) {
        color = { key: colorKey, label: label || "Default", available: 0, sizes: [], product, image: product.images?.[0] || "" };
        style.colors.set(colorKey, color);
      }
      if (!color.image && product.images?.[0]) color.image = product.images[0];
      if (variant) {
        color.sizes.push({ variant, product });
        const left = availableOf(variant);
        color.available += left;
        style.available += left;
        style.words.push(variant.color, variant.sku, variant.size);
      }
    };

    if (own.length === 0) addSize(clean(product.color), null);
    for (const variant of own) addSize(colorOf(variant, product), variant);
  }

  return [...styles.values()].map((style) => ({
    ...style,
    haystack: style.words.filter(Boolean).join(" ").toLowerCase(),
    colors: [...style.colors.values()]
      .map((color) => ({ ...color, sizes: [...color.sizes].sort((a, b) => bySize(a.variant, b.variant)) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  }));
}

export default function OrderItemPicker({ inventory, lines = [], onAdd, addLabel = "Add item", loading = false }) {
  const [term, setTerm] = useState("");
  const [brand, setBrand] = useState("");
  const [category, setCategory] = useState("");
  const [showSoldOut, setShowSoldOut] = useState(false);
  const [shown, setShown] = useState(PAGE);
  // null on the style list; otherwise { styleKey, colorKey } — colorKey "" means
  // the style is open and waiting for a color to be picked.
  const [open, setOpen] = useState(null);
  const [variantId, setVariantId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [price, setPrice] = useState("");
  const [error, setError] = useState("");

  const products = inventory?.products ?? [];
  const variants = inventory?.variants ?? [];

  const styles = useMemo(() => buildStyles(products, variants), [products, variants]);
  const brands = useMemo(() => [...new Set(styles.map((s) => s.brand).filter(Boolean))].sort(), [styles]);
  const categories = useMemo(() => [...new Set(styles.map((s) => s.category).filter(Boolean))].sort(), [styles]);

  const searched = useMemo(() => {
    // Every word typed has to match somewhere, so "sp5der hoodie" works too.
    const words = term.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return styles.filter((style) => {
      if (brand && style.brand !== brand) return false;
      if (category && style.category !== category) return false;
      return words.every((word) => style.haystack.includes(word));
    });
  }, [styles, term, brand, category]);

  const matches = useMemo(
    () => (showSoldOut ? searched : searched.filter((style) => style.available > 0)),
    [searched, showSoldOut],
  );
  const soldOutHidden = searched.length - matches.length;
  const filtered = matches.slice(0, shown);
  const filtersOn = Boolean(term || brand || category);

  const style = open ? styles.find((s) => s.key === open.styleKey) : null;
  const color = style && open.colorKey ? style.colors.find((c) => c.key === open.colorKey) : null;
  const entry = color ? color.sizes.find((s) => s.variant.id === variantId) : null;
  const variant = entry?.variant ?? null;
  const product = entry?.product ?? color?.product ?? null;
  const floor = Number(product?.min_price) || 0;

  const heldInLines = (id) =>
    lines.filter((l) => l.variant_id === id).reduce((sum, l) => sum + (Number(l.quantity) || 0), 0);
  const used = variantId ? heldInLines(variantId) : 0;
  const leftForVariant = variant ? Math.max(0, availableOf(variant) - used) : 0;

  const clearFilters = () => {
    setTerm("");
    setBrand("");
    setCategory("");
    setShown(PAGE);
  };

  const firstAvailable = (sizes) => sizes.find((s) => availableOf(s.variant) - heldInLines(s.variant.id) > 0);

  const openColor = (styleItem, colorItem) => {
    setOpen({ styleKey: styleItem.key, colorKey: colorItem.key });
    const first = firstAvailable(colorItem.sizes);
    setVariantId(first?.variant.id ?? "");
    setPrice(String(first?.product?.price ?? colorItem.product?.price ?? styleItem.price ?? ""));
    setQuantity("1");
    setError(first ? "" : "Every size of this color is out of stock.");
  };

  const pickStyle = (styleItem) => {
    setError("");
    if (styleItem.colors.length === 1) {
      openColor(styleItem, styleItem.colors[0]);
    } else {
      setOpen({ styleKey: styleItem.key, colorKey: "" });
      setVariantId("");
    }
  };

  // Back to the style list, keeping the search and filters so the next item is quick.
  const backToList = () => {
    setOpen(null);
    setVariantId("");
    setQuantity("1");
    setPrice("");
    setError("");
  };

  const backFromSizes = () => {
    if (style && style.colors.length > 1) {
      setOpen({ styleKey: style.key, colorKey: "" });
      setVariantId("");
      setError("");
    } else {
      backToList();
    }
  };

  const add = () => {
    setError("");
    if (!product || !variant) return setError("Pick a size.");
    if (availableOf(variant) <= 0) return setError("Size " + variant.size + " is out of stock.");
    const qty = Number(quantity) || 0;
    const left = availableOf(variant) - used;
    if (qty < 1) return setError("Quantity must be at least 1.");
    if (qty > left) return setError("Only " + Math.max(0, left) + " left in size " + variant.size + ".");
    if (price === "" || Number(price) < 0) return setError("Enter a price.");

    onAdd({
      product_id: product.id,
      variant_id: variant.id,
      product_name: product.name,
      brand: product.brand,
      color: colorOf(variant, product),
      size: String(variant.size),
      quantity: qty,
      price: Number(price),
    });
    backToList();
  };

  const stepQty = (delta) => {
    const next = Math.max(1, (Number(quantity) || 1) + delta);
    setQuantity(String(leftForVariant > 0 ? Math.min(next, leftForVariant) : next));
  };

  // Flat quick-add matches when typing (e.g. "sp5der black L" or "jordan 10.5")
  // so common order entry takes one tap instead of 3 nested steps.
  const quickMatches = useMemo(() => {
    const q = term.trim().toLowerCase();
    if (q.length < 2) return [];
    const tokens = q.split(/\s+/).filter(Boolean);
    if (!tokens.length) return [];
    const productById = new Map(products.map((p) => [p.id, p]));
    const hits = [];
    for (const v of variants) {
      const p = productById.get(v.product_id);
      if (!p) continue;
      if (brand && p.brand !== brand) continue;
      if (category && p.category !== category) continue;
      const left = availableOf(v) - heldInLines(v.id);
      if (left <= 0) continue;
      const col = colorOf(v, p);
      const hay = [p.name, p.brand, p.category, col, v.size, "size " + v.size, p.model, p.sku]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!tokens.every((t) => hay.includes(t))) continue;
      hits.push({ product: p, variant: v, color: col, left });
      if (hits.length >= 6) break;
    }
    return hits;
  }, [term, products, variants, brand, category, lines]);

  const quickAdd = (hit) => {
    setError("");
    onAdd({
      product_id: hit.product.id,
      variant_id: hit.variant.id,
      product_name: hit.product.name,
      brand: hit.product.brand,
      color: hit.color,
      size: String(hit.variant.size),
      quantity: 1,
      price: Number(hit.product.price) || 0,
    });
  };

  // ---------------------------------------------------------------- step 1
  if (!style) {
    return (
      <div className="min-w-0">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={term}
            onChange={(e) => {
              setTerm(e.target.value);
              setShown(PAGE);
            }}
            placeholder="Search inventory"
            aria-label="Search inventory by name, brand, category, color, model or SKU"
            className={inputClass + " pl-10" + (term ? " pr-10" : "")}
          />
          {term && (
            <button
              type="button"
              onClick={() => setTerm("")}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-muted-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="mt-2 grid grid-cols-2 gap-2">
          <select
            value={brand}
            onChange={(e) => {
              setBrand(e.target.value);
              setShown(PAGE);
            }}
            aria-label="Filter by brand"
            className={selectClass}
          >
            <option value="">All brands</option>
            {brands.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setShown(PAGE);
            }}
            aria-label="Filter by category"
            className={selectClass}
          >
            <option value="">All categories</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1">
          <button
            type="button"
            onClick={() => {
              setShowSoldOut((v) => !v);
              setShown(PAGE);
            }}
            aria-pressed={showSoldOut}
            className="text-[11px] font-semibold text-muted-foreground underline-offset-2 hover:underline"
          >
            {showSoldOut
              ? "Hide sold-out styles"
              : soldOutHidden > 0
                ? plural(soldOutHidden, "sold-out style") + " hidden · Show"
                : "Show sold-out styles"}
          </button>
          {filtersOn && (
            <button type="button" onClick={clearFilters} className="text-[11px] font-semibold text-primary">
              Clear filters
            </button>
          )}
        </div>

        {!loading && quickMatches.length > 0 && (
          <div className="mt-2 rounded-xl border border-primary/25 bg-primary/5 p-1.5" data-testid="quick-add-section">
            <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-primary">Quick add</p>
            <div className="space-y-1">
              {quickMatches.map((hit) => (
                <div
                  key={hit.variant.id}
                  className="flex min-w-0 items-center gap-2 rounded-lg bg-white px-2.5 py-1.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold">{hit.product.name}</p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {hit.color ? hit.color + " · " : ""}Size {hit.variant.size} · {hit.left} left ·{" "}
                      {Number(hit.product.price) > 0 ? (
                        money(hit.product.price)
                      ) : (
                        <span className="ml-0.5 inline-flex rounded-full bg-amber-100 px-1.5 py-px text-[10px] font-bold text-amber-800" data-testid="quick-add-noprice">
                          No price
                        </span>
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="quick-add-btn"
                    onClick={() => quickAdd(hit)}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-primary px-3 text-[11px] font-bold text-primary-foreground"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="mt-2 max-h-72 space-y-1 overflow-y-auto overflow-x-hidden rounded-xl border border-border p-1">
          {loading ? (
            <div className="flex items-center justify-center gap-2 px-3 py-6 text-xs font-medium text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading inventory…
            </div>
          ) : filtered.length === 0 ? (
            <p className="px-3 py-4 text-center text-xs text-muted-foreground">
              {!showSoldOut && soldOutHidden > 0
                ? "Everything that matches is sold out."
                : "No products with stock available."}
            </p>
          ) : (
            filtered.map((s) => {
              const inStockColors = s.colors.filter((c) => c.available > 0).length;
              const soldOut = s.available <= 0;
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => pickStyle(s)}
                  disabled={soldOut}
                  className={cn(
                    "flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-muted disabled:cursor-not-allowed",
                    soldOut && "opacity-55",
                  )}
                >
                  <span className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-muted">
                    {s.image ? <Image src={s.image} alt="" className="h-full w-full object-cover" /> : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{s.name}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {[s.brand, s.category].filter(Boolean).join(" · ") || "—"}
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {inStockColors} of {plural(s.colors.length, "color")} in stock ·{" "}
                      <span className={cn("font-semibold", soldOut ? "text-red-600" : "text-foreground")}>
                        {soldOut ? "Sold out" : s.available + " available"}
                      </span>
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <span className="text-xs font-semibold">{money(s.price)}</span>
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </span>
                </button>
              );
            })
          )}
        </div>
        {!loading && matches.length > 0 && (
          <div className="mt-1.5 flex items-center justify-between gap-2 px-1">
            <p className="min-w-0 text-[11px] font-medium text-muted-foreground">
              Showing {filtered.length} of {plural(matches.length, "style")}
              {matches.length > filtered.length ? " — search or tap Show more" : ""}
            </p>
            {matches.length > filtered.length && (
              <button
                type="button"
                onClick={() => setShown((value) => value + PAGE)}
                className="shrink-0 rounded-full border border-border bg-white px-3 py-1 text-[11px] font-semibold"
              >
                Show more
              </button>
            )}
          </div>
        )}
        {error && <p className="mt-2 text-xs font-medium text-red-600">{error}</p>}
      </div>
    );
  }

  const header = (subtitle, onBack, backLabel) => (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={onBack}
        aria-label={backLabel}
        className="inline-flex h-10 shrink-0 items-center gap-1 rounded-full border border-border bg-white px-3 text-xs font-semibold"
      >
        <ArrowLeft className="h-4 w-4" /> Back
      </button>
      <span className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-muted">
        {(color?.image || style.image) ? (
          <Image src={color?.image || style.image} alt="" className="h-full w-full object-cover" />
        ) : null}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{style.name}</p>
        <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
      </div>
      <button type="button" onClick={backToList} className="shrink-0 px-1 text-xs font-semibold text-primary">
        Change
      </button>
    </div>
  );

  // ---------------------------------------------------------------- step 2
  if (!color) {
    return (
      <div className="min-w-0 rounded-xl border border-primary/40 bg-primary/5 p-3">
        {header(
          [style.brand, plural(style.colors.length, "color")].filter(Boolean).join(" · "),
          backToList,
          "Back to styles",
        )}
        <p className="mt-3 text-xs font-semibold">Pick a color</p>
        <div className="mt-1.5 grid max-h-72 grid-cols-2 gap-2 overflow-y-auto overflow-x-hidden">
          {style.colors.map((c) => {
            const soldOut = c.available <= 0;
            return (
              <button
                key={c.key}
                type="button"
                onClick={() => openColor(style, c)}
                disabled={soldOut}
                className={cn(
                  "flex min-h-[3.25rem] min-w-0 items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition",
                  soldOut ? "cursor-not-allowed border-red-100 bg-red-50/60 opacity-70" : "border-border bg-white hover:border-primary",
                )}
              >
                <span className="h-8 w-8 shrink-0 overflow-hidden rounded-lg bg-muted">
                  {c.image ? <Image src={c.image} alt="" className="h-full w-full object-cover" /> : null}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{c.label}</span>
                  <span className={cn("block truncate text-[11px]", soldOut ? "font-semibold text-red-600" : "text-muted-foreground")}>
                    {soldOut ? "Out of stock" : c.available + " available"}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        {error && <p className="mt-2 text-xs font-medium text-red-600">{error}</p>}
      </div>
    );
  }

  // ---------------------------------------------------------------- step 3
  return (
    <div className="min-w-0 rounded-xl border border-primary/40 bg-primary/5 p-3">
      {header(
        [style.brand, color.label].filter(Boolean).join(" · ") + " · " + money(product?.price ?? style.price),
        backFromSizes,
        style.colors.length > 1 ? "Back to colors" : "Back to styles",
      )}

      <p className="mt-3 text-xs font-semibold">Pick a size</p>
      <div className="mt-1.5 flex flex-wrap gap-2">
        {color.sizes.length === 0 && <p className="text-xs font-medium text-red-600">No sizes added yet.</p>}
        {color.sizes.map(({ variant: v }) => {
          const held = heldInLines(v.id);
          const left = availableOf(v) - held;
          const soldOut = availableOf(v) <= 0;
          const reserved = Number(v.reserved) || 0;
          const unavailable = soldOut || left <= 0;
          const active = variantId === v.id;
          return (
            <button
              key={v.id}
              type="button"
              disabled={soldOut}
              aria-pressed={active}
              onClick={() => {
                if (soldOut) {
                  setVariantId("");
                  return setError("Size " + v.size + " is out of stock.");
                }
                if (left <= 0) return setError("You already added every available size " + v.size + " to this order.");
                setVariantId(v.id);
                const owner = color.sizes.find((s) => s.variant.id === v.id)?.product;
                if (owner) setPrice(String(owner.price ?? ""));
                setQuantity("1");
                setError("");
              }}
              className={cn(
                "min-h-[2.75rem] min-w-[3.25rem] rounded-xl border px-3 py-1.5 text-sm font-semibold transition",
                soldOut
                  ? "cursor-not-allowed border-red-200 bg-red-50 text-red-500 line-through decoration-red-300"
                  : unavailable
                    ? "border-amber-200 bg-amber-50 text-amber-700"
                    : active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-white",
              )}
            >
              <span className="block leading-tight">{v.size}</span>
              <span
                className={cn(
                  "block text-[10px] font-medium leading-tight no-underline",
                  soldOut ? "text-red-500" : active ? "text-white/75" : "text-muted-foreground",
                )}
              >
                {soldOut ? (reserved > 0 ? reserved + " held" : "out") : Math.max(0, left) + " left"}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-2.5 grid grid-cols-[auto_1fr] gap-2">
        <div className="flex h-11 items-center rounded-xl border border-border bg-white">
          <button
            type="button"
            onClick={() => stepQty(-1)}
            aria-label="Decrease quantity"
            className="grid h-11 w-10 place-items-center text-muted-foreground"
          >
            <Minus className="h-4 w-4" />
          </button>
          <input
            value={quantity}
            onChange={(e) => setQuantity(e.target.value.replace(/[^0-9]/g, ""))}
            inputMode="numeric"
            placeholder="Qty"
            aria-label="Quantity"
            className="h-11 w-10 bg-transparent text-center text-[16px] font-semibold outline-none sm:text-sm"
          />
          <button
            type="button"
            onClick={() => stepQty(1)}
            aria-label="Increase quantity"
            className="grid h-11 w-10 place-items-center text-muted-foreground"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
        <input
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          inputMode="decimal"
          placeholder="Price each"
          aria-label="Price each"
          className={inputClass}
        />
      </div>

      {floor > 0 && (
        <p
          className={cn(
            "mt-1.5 text-[11px] font-semibold",
            Number(price) > 0 && Number(price) < floor ? "text-amber-700" : "text-muted-foreground",
          )}
        >
          Floor {money(floor)}
          {Number(price) > 0 && Number(price) < floor ? " — you're under it" : ""}
        </p>
      )}

      {error && <p className="mt-2 text-xs font-medium text-red-600">{error}</p>}

      <button
        type="button"
        onClick={add}
        className="mt-2 inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-full bg-primary text-sm font-semibold text-primary-foreground"
      >
        <Plus className="h-4 w-4" /> {addLabel}
      </button>
    </div>
  );
}
