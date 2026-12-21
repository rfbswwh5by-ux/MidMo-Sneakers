import { useMemo, useState } from "react";
import { Loader2, Plus, Search } from "lucide-react";
import { Image } from "@/components/ui/image";
import { availableOf, variantsFor } from "@/lib/db";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";

const inputClass =
  "h-11 w-full rounded-xl border border-border bg-white px-3.5 text-[16px] sm:text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15";

const colorOf = (variant, product) => String(variant?.color || product?.color || "").trim();

// The picker opens on a full screen of products and grows from there, so older
// stock never looks missing.
const PAGE = 50;

export default function OrderItemPicker({ inventory, lines = [], onAdd, addLabel = "Add item", loading = false }) {
  const [term, setTerm] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [productId, setProductId] = useState("");
  const [variantId, setVariantId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [price, setPrice] = useState("");
  const [error, setError] = useState("");

  const products = inventory?.products ?? [];
  const variants = inventory?.variants ?? [];
  const product = products.find((p) => p.id === productId);
  const productVariants = useMemo(
    () => (product ? variantsFor(variants, product.id) : []),
    [product, variants],
  );
  const variant = productVariants.find((v) => v.id === variantId);
  const floor = Number(product?.min_price) || 0;

  const matches = useMemo(() => {
    const q = term.trim().toLowerCase();
    return products
      .filter((p) => p.availability !== "sold")
      .filter(
        (p) =>
          !q ||
          [p.name, p.brand, p.model, p.color].filter(Boolean).some((v) => String(v).toLowerCase().includes(q)),
      );
  }, [products, term]);

  const filtered = matches.slice(0, shown);

  const used = variantId
    ? lines.filter((l) => l.variant_id === variantId).reduce((sum, l) => sum + (Number(l.quantity) || 0), 0)
    : 0;

  const pick = (p) => {
    setProductId(p.id);
    setPrice(String(p.price ?? ""));
    const first = variantsFor(variants, p.id).find((v) => availableOf(v) > 0);
    setVariantId(first?.id ?? "");
    setQuantity("1");
    setError(first ? "" : "Every size of this item is out of stock.");
  };

  const reset = () => {
    setProductId("");
    setVariantId("");
    setQuantity("1");
    setPrice("");
    setTerm("");
  };

  const add = () => {
    setError("");
    if (!product || !variant) return setError("Pick a product and a size.");
    if (availableOf(variant) <= 0) return setError(`Size ${variant.size} is out of stock.`);
    const qty = Number(quantity) || 0;
    const left = availableOf(variant) - used;
    if (qty < 1) return setError("Quantity must be at least 1.");
    if (qty > left) return setError(`Only ${Math.max(0, left)} left in size ${variant.size}.`);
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
    reset();
  };

  if (!product) {
    return (
      <div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={term}
            onChange={(e) => {
              setTerm(e.target.value);
              setShown(PAGE);
            }}
            placeholder="Search inventory"
            className={`${inputClass} pl-10`}
          />
        </div>
        <div className="mt-2 max-h-56 space-y-1 overflow-y-auto rounded-xl border border-border p-1">
          {loading ? (
            <div className="flex items-center justify-center gap-2 px-3 py-6 text-xs font-medium text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading inventory…
            </div>
          ) : filtered.length === 0 ? (
            <p className="px-3 py-4 text-center text-xs text-muted-foreground">No products with stock available.</p>
          ) : (
            filtered.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => pick(p)}
                className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-muted"
              >
                <span className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-muted">
                  {p.images?.[0] ? (
                    <Image src={p.images[0]} alt="" className="h-full w-full object-cover" />
                  ) : null}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{p.name}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {[p.brand, p.color].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="shrink-0 text-xs font-semibold">{money(p.price)}</span>
              </button>
            ))
          )}
        </div>
        {!loading && matches.length > 0 && (
          <div className="mt-1.5 flex items-center justify-between gap-2 px-1">
            <p className="text-[11px] font-medium text-muted-foreground">
              Showing {filtered.length} of {matches.length}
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

  return (
    <div className="rounded-xl border border-primary/40 bg-primary/5 p-3">
      <div className="flex items-center gap-2.5">
        <span className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-muted">
          {product.images?.[0] ? <Image src={product.images[0]} alt="" className="h-full w-full object-cover" /> : null}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{product.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {[product.brand, colorOf(variant, product) || product.color].filter(Boolean).join(" · ")} · {money(product.price)}
          </p>
        </div>
        <button type="button" onClick={reset} className="shrink-0 text-xs font-semibold text-primary">
          Change
        </button>
      </div>

      <div className="mt-2.5 flex flex-wrap gap-2">
        {productVariants.length === 0 && <p className="text-xs font-medium text-red-600">No sizes added yet.</p>}
        {productVariants.map((v) => {
          const held = lines.filter((l) => l.variant_id === v.id).reduce((sum, l) => sum + (Number(l.quantity) || 0), 0);
          const left = availableOf(v) - held;
          const soldOut = availableOf(v) <= 0;
          const reserved = Number(v.reserved) || 0;
          return (
            <button
              key={v.id}
              type="button"
              onClick={() => {
                if (soldOut) {
                  setVariantId("");
                  return setError(`Size ${v.size} is out of stock.`);
                }
                if (left <= 0) return setError(`You already added every available size ${v.size} to this order.`);
                setVariantId(v.id);
                setError("");
              }}
              className={cn(
                "rounded-lg border px-3 py-1.5 text-sm font-semibold transition",
                soldOut
                  ? "border-red-200 bg-red-50 text-red-500"
                  : variantId === v.id
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-white",
              )}
            >
              {v.size}
              <span className={cn("ml-1 text-[10px] font-medium", variantId === v.id ? "text-white/70" : "text-muted-foreground")}>
                {Math.max(0, left)}
              </span>
              {reserved > 0 && (
                <span className={cn("ml-1 text-[10px] font-medium", variantId === v.id ? "text-white/60" : "text-amber-600")}>
                  · {reserved} held
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-2.5 grid grid-cols-2 gap-2">
        <input
          value={quantity}
          onChange={(e) => setQuantity(e.target.value.replace(/[^0-9]/g, ""))}
          inputMode="numeric"
          placeholder="Qty"
          aria-label="Quantity"
          className={inputClass}
        />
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
        className="mt-2 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-full bg-primary text-sm font-semibold text-primary-foreground"
      >
        <Plus className="h-4 w-4" /> {addLabel}
      </button>
    </div>
  );
}