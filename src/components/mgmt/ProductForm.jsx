import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, Loader2, Trash2 } from "lucide-react";
import BarcodeScanButton, { findBySku } from "@/components/mgmt/BarcodeScanButton";
import ConfirmDialog from "@/components/mgmt/ConfirmDialog";
import ProductMoreDetails from "@/components/mgmt/ProductMoreDetails";
import SizeGrid from "@/components/mgmt/SizeGrid";
import { fetchInventory } from "@/lib/db";
import { uploadProductImage } from "@/lib/upload-fns";
import { saveProduct, deleteProduct } from "@/lib/server-fns";
import { friendlyError, markStale } from "@/lib/sync";
import { useAccess } from "@/lib/access";
import { money } from "@/lib/format";
import { CATEGORIES, mostCommonCategory } from "@/lib/sizePresets";
import { readUi, writeUi } from "@/lib/uiState";
import { cn } from "@/lib/utils";

const CATEGORY_KEY = "midmo.lastCategory";

const inputClass =
  "h-11 w-full rounded-xl border border-border bg-white px-3.5 text-[16px] sm:text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15";

const BLANK = {
  name: "",
  brand: "",
  model: "",
  category: "Sneakers",
  description: "",
  color: "",
  condition: "",
  sku: "",
  cost: "",
  price: "",
  min_price: "",
  visibility: "public",
  featured: false,
  supplier: "",
  internal_notes: "",
  low_stock_threshold: "",
  images: [],
};

const field = (product, key, fallback) => {
  const value = product?.[key];
  return value === undefined || value === null ? fallback : value;
};

export default function ProductForm({ product, variants: initialVariants = [], canDelete, existing = [], seed = null }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { profile } = useAccess();
  const fileRef = useRef(null);
  const started = useRef(false);

  const [sameAs, setSameAs] = useState("");
  const [sameOpen, setSameOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [form, setForm] = useState(() => ({
    ...BLANK,
    ...(product
      ? {
          name: field(product, "name", ""),
          brand: field(product, "brand", ""),
          model: field(product, "model", ""),
          category: field(product, "category", "Sneakers"),
          description: field(product, "description", ""),
          color: field(product, "color", ""),
          condition: field(product, "condition", ""),
          sku: field(product, "sku", ""),
          cost: field(product, "cost", ""),
          price: field(product, "price", ""),
          min_price: field(product, "min_price", ""),
          visibility: field(product, "visibility", "public"),
          featured: Boolean(product.featured),
          supplier: field(product, "supplier", ""),
          internal_notes: field(product, "internal_notes", ""),
          low_stock_threshold: field(product, "low_stock_threshold", ""),
          images: product.images ?? [],
        }
      : {}),
  }));

  const [rows, setRows] = useState(() =>
    initialVariants.length > 0
      ? initialVariants.map((v) => ({
          id: v.id,
          size: String(v.size),
          quantity: String(v.quantity ?? 0),
          reserved: Number(v.reserved) || 0,
        }))
      : [],
  );

  // Remembered category first, then what the shop mostly stocks.
  useEffect(() => {
    if (started.current || product) return;
    if (seed) {
      started.current = true;
      setForm((f) => ({
        ...f,
        name: seed.name || f.name,
        brand: seed.brand || f.brand,
        model: seed.model || f.model,
        category: seed.category || f.category,
        price: seed.price ?? f.price,
        cost: seed.cost ?? f.cost,
      }));
      return;
    }
    if (existing.length === 0) return;
    started.current = true;
    const saved = readUi(CATEGORY_KEY, "");
    setForm((f) => ({ ...f, category: saved || mostCommonCategory(existing) }));
  }, [seed, existing, product]);

  const styles = useMemo(() => {
    const map = new Map();
    for (const item of existing) {
      const key = `${String(item.name || "").trim().toLowerCase()}|${String(item.brand || "").trim().toLowerCase()}`;
      if (!map.has(key)) map.set(key, item);
    }
    return [...map.values()];
  }, [existing]);

  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  // Last barcode scanned into the SKU field.
  const [scannedSku, setScannedSku] = useState("");
  const skuInputRef = useRef(null);
  const { data: inventory } = useQuery({ queryKey: ["inventory"], queryFn: fetchInventory, });

  const onScanSku = (code) => {
    const value = String(code ?? "").trim();
    if (!value) return;
    setForm((f) => ({ ...f, sku: value }));
    setScannedSku(value);
    requestAnimationFrame(() => skuInputRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }));
  };

  // If the scanned SKU already belongs to an item, point to it so stock can be
  // added there instead of creating a duplicate.
  const skuNow = String(form.sku ?? "").trim().toLowerCase();
  const scanActive = Boolean(scannedSku && inventory && skuNow === scannedSku.toLowerCase());
  const scanMatch = useMemo(
    () => {
      if (!scanActive) return null;
      const hit = findBySku(scannedSku, inventory.products ?? [], inventory.variants ?? []);
      // When editing, the item's own SKU isn't a duplicate.
      if (hit && product && hit.product.id === product.id) return null;
      return hit;
    },
    [scanActive, scannedSku, inventory, product],
  );
  const scanIsNew = scanActive && !scanMatch && !product;

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const setCategory = (value) => {
    writeUi(CATEGORY_KEY, value);
    setForm((f) => ({ ...f, category: value }));
  };

  const chooseSameAs = (id) => {
    setSameAs(id);
    const match = styles.find((item) => item.id === id);
    if (!match) return;
    writeUi(CATEGORY_KEY, match.category || "Sneakers");
    setForm((f) => ({
      ...f,
      name: match.name || f.name,
      brand: match.brand || f.brand,
      model: match.model || f.model,
      category: match.category || f.category,
      price: match.price ?? f.price,
      cost: match.cost ?? f.cost,
    }));
  };

  const upload = async (files) => {
    if (!files?.length) return;
    setUploading(true);
    setError("");
    try {
      const urls = [];
      for (const file of Array.from(files)) {
        const body = new FormData();
        body.append("file", file);
        const res = await uploadProductImage({ data: body });
        if (res?.file_url) urls.push(res.file_url);
      }
      setForm((f) => ({ ...f, images: [...f.images, ...urls] }));
    } catch (err) {
      setError(err?.message || "Upload failed. Try a smaller image.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const save = async (again) => {
    setError("");
    setNotice("");
    if (!form.name.trim() || !form.brand.trim()) return setError("Product name and brand are required.");
    if (form.price === "" || Number(form.price) < 0) return setError("Enter a selling price.");
    const cleaned = rows
      .filter((row) => String(row.size).trim() !== "")
      .map((row) => ({
        id: row.id,
        size: String(row.size).trim(),
        quantity: Number(row.quantity) || 0,
      }));
    if (cleaned.length === 0) return setError("Put a quantity next to at least one size.");

    setSaving(true);
    try {
      await saveProduct({
        data: {
          id: product?.id,
          name: form.name.trim(),
          brand: form.brand.trim(),
          model: form.model,
          category: form.category,
          description: form.description,
          color: form.color,
          condition: form.condition,
          sku: form.sku,
          cost: form.cost === "" ? 0 : Number(form.cost),
          price: Number(form.price),
          min_price: form.min_price === "" ? undefined : Number(form.min_price),
          visibility: form.visibility,
          featured: form.featured,
          supplier: form.supplier,
          internal_notes: form.internal_notes,
          low_stock_threshold: form.low_stock_threshold === "" ? undefined : Number(form.low_stock_threshold),
          images: form.images,
          variants: cleaned,
        },
      });
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      markStale(queryClient, ["dashboard"]);

      if (again) {
        setForm({ ...BLANK, category: form.category, brand: form.brand });
        setRows([]);
        setSameAs("");
        setScannedSku("");
        setMoreOpen(false);
        setNotice("Saved. Add the next one.");
        setSaving(false);
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        navigate({ to: "/inventory" });
      }
    } catch (err) {
      setError(friendlyError(err, "Could not save this product."));
      setSaving(false);
    }
  };

  // The colorway disappears from Inventory and its counts right away; it only
  // returns if the server refuses the delete.
  const remove = () => {
    const snapshot = queryClient.getQueryData(["inventory"]);
    setConfirmDelete(false);
    setError("");
    queryClient.setQueryData(["inventory"], (current) =>
      current
        ? {
            ...current,
            products: (current.products ?? []).filter((item) => item.id !== product.id),
            variants: (current.variants ?? []).filter((item) => item.product_id !== product.id),
          }
        : current,
    );
    markStale(queryClient, ["dashboard", "restock-needs", "meetups"]);
    navigate({ to: "/inventory" });
    deleteProduct({ data: { id: product.id } }).catch((err) => {
      queryClient.setQueryData(["inventory"], snapshot);
      toast.error(friendlyError(err, "Could not delete this product."));
    });
  };

  const heldCount = rows.reduce((sum, row) => sum + (Number(row.reserved) || 0), 0);
  const sizeCount = rows.filter((row) => String(row.size).trim() !== "").length;
  const optionalFilled = Boolean(
    form.model ||
      form.condition ||
      form.sku ||
      form.description ||
      form.supplier ||
      form.internal_notes ||
      form.low_stock_threshold !== "" ||
      form.images.length > 0,
  );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save(false);
      }}
      className="space-y-4 pb-4"
    >
      {/* Shown first so the Scan barcode button is visible without scrolling, even on small phones. */}
      <section className="rounded-2xl border border-border bg-white p-4 sm:p-5" data-testid="sku-scan-section">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold">SKU / barcode</h2>
            <span className="text-[11px] font-semibold text-muted-foreground">Optional</span>
          </div>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Scan the barcode on the box label, or type the SKU.
          </p>
          <div className="mt-2.5 flex items-stretch gap-2">
            <input
              ref={skuInputRef}
              value={form.sku}
              onChange={set("sku")}
              aria-label="SKU"
              data-testid="product-sku"
              autoCapitalize="off"
              autoCorrect="off"
              placeholder="SKU"
              className={inputClass + " min-w-0 flex-1"}
            />
            <BarcodeScanButton
              mode="fill"
              onScanCode={onScanSku}
              label="Scan barcode"
              testId="sku-scan-open"
              className="h-11 shrink-0 rounded-xl border-primary/30 bg-primary/5 px-3 text-xs font-bold text-primary"
            />
          </div>
          {scanMatch && (
            <div className="mt-2.5 rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900" data-testid="sku-scan-match">
              <p className="break-words font-semibold">
                This barcode is already in your inventory:{" "}
                {[scanMatch.product.name, scanMatch.product.color].filter(Boolean).join(" \u00b7 ")}
                {scanMatch.variant?.size ? " (size " + scanMatch.variant.size + ")" : ""}
              </p>
              <p className="mt-0.5">To add stock to it instead of making a duplicate, open it and add the sizes that arrived.</p>
              <Link
                to="/inventory/style"
                search={{ id: scanMatch.product.id }}
                data-testid="sku-scan-open-existing"
                className="mt-2 inline-flex h-10 items-center rounded-full bg-primary px-4 text-xs font-bold text-primary-foreground"
              >
                Open &amp; restock existing item
              </Link>
            </div>
          )}
          {scanIsNew && (
            <p className="mt-2.5 break-words rounded-xl bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800" data-testid="sku-scan-new">
              Scanned SKU {scannedSku}. It's new, so finish entering the style, color and sizes below.
            </p>
          )}
        </section>

      {!product && styles.length > 0 && (
        <section className="rounded-2xl border border-border bg-white p-4 sm:p-5" data-testid="same-style-section">
          <button
            type="button"
            onClick={() => setSameOpen((v) => !v)}
            aria-expanded={sameOpen || Boolean(sameAs)}
            className="flex w-full items-center justify-between gap-2 text-left"
          >
            <span className="text-sm font-bold text-foreground">Add a new color to an existing style?</span>
            <span className="shrink-0 text-xs font-semibold text-primary">
              {sameOpen || sameAs ? "Hide" : "Choose style"}
            </span>
          </button>
          {(sameOpen || Boolean(sameAs)) && (
            <div className="mt-2.5">
              <p className="text-xs leading-relaxed text-muted-foreground">
                Pick an existing style and its brand, category, price, and cost will carry over automatically.
              </p>
              <select value={sameAs} onChange={(e) => chooseSameAs(e.target.value)} className={`${inputClass} mt-2.5`}>
                <option value="">No, it's a brand-new style</option>
                {styles.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                    {item.brand ? ` · ${item.brand}` : ""}
                  </option>
                ))}
              </select>
            </div>
          )}
        </section>
      )}

      <section className="space-y-3.5 rounded-2xl border border-border bg-white p-4 sm:p-5">
        <h2 className="text-sm font-bold">The basics</h2>
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold">Product name *</span>
          <input value={form.name} onChange={set("name")} className={inputClass} placeholder="Air Jordan 1 High OG" />
        </label>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold">Brand *</span>
            <input value={form.brand} onChange={set("brand")} className={inputClass} placeholder="Nike" />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold">Category</span>
            <select value={form.category} onChange={(e) => setCategory(e.target.value)} className={inputClass}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold">Color</span>
          <input value={form.color} onChange={set("color")} className={inputClass} placeholder="White / Black" />
        </label>
        <div className="grid grid-cols-2 gap-3.5">
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold">Price *</span>
            <input value={form.price} onChange={set("price")} inputMode="decimal" className={inputClass} placeholder="180" />
          </label>
          {profile.canViewFinancials && (
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold">Cost</span>
              <input value={form.cost} onChange={set("cost")} inputMode="decimal" className={inputClass} placeholder="120" />
            </label>
          )}
        </div>
        {profile.isOwner && (
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold">Lowest price you'll take</span>
            <input
              value={form.min_price}
              onChange={set("min_price")}
              inputMode="decimal"
              className={inputClass}
              placeholder="Optional — your floor when haggling"
            />
          </label>
        )}
        {profile.canViewFinancials && form.price !== "" && form.cost !== "" && (
          <p className="text-xs text-muted-foreground">
            Margin per unit: <span className="font-semibold text-foreground">{money(Number(form.price) - Number(form.cost))}</span>
          </p>
        )}
      </section>

      <section className="rounded-2xl border border-border bg-white p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold">Sizes & stock</h2>
          <span className="text-[11px] font-semibold text-muted-foreground">
            {sizeCount} size{sizeCount === 1 ? "" : "s"}
            {heldCount > 0 ? ` · ${heldCount} held` : ""}
          </span>
        </div>
        <SizeGrid rows={rows} setRows={setRows} category={form.category} />
        <p className="mt-2 text-[11px] text-muted-foreground">
          Type the quantity you have next to each size. Leave a size blank if you don't carry it.
        </p>
      </section>

      <section className="rounded-2xl border border-border bg-white">
        <button
          type="button"
          onClick={() => setMoreOpen((value) => !value)}
          className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left"
        >
          <span>
            <span className="block text-sm font-bold">More details</span>
            <span className="text-[11px] text-muted-foreground">
              Photos, condition, SKU, description{optionalFilled ? " · filled in" : ""}
            </span>
          </span>
          <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", moreOpen && "rotate-180")} />
        </button>
        {moreOpen && (
          <div className="border-t border-border p-4 sm:p-5">
            <ProductMoreDetails
              form={form}
              set={set}
              setForm={setForm}
              upload={upload}
              uploading={uploading}
              fileRef={fileRef}
            />
          </div>
        )}
      </section>

      {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
      {notice && <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">{notice}</p>}

      <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 space-y-2 rounded-2xl border border-border bg-white/95 p-3 shadow-sm backdrop-blur lg:bottom-4">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => navigate({ to: "/inventory" })}
            className="h-12 flex-1 rounded-full border border-border bg-white text-sm font-semibold"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-12 flex-[2] items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-primary-foreground shadow-sm disabled:opacity-60"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {saving ? "Saving…" : product ? "Save changes" : "Save product"}
          </button>
        </div>
        {!product && (
          <button
            type="button"
            onClick={() => save(true)}
            disabled={saving}
            className="h-11 w-full rounded-full border border-primary/30 bg-primary/5 text-sm font-semibold text-primary disabled:opacity-60"
          >
            Save & add another
          </button>
        )}
      </div>

      {product && canDelete && (
        <button
          type="button"
          onClick={() => setConfirmDelete(true)}
          disabled={saving}
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border border-red-200 bg-red-50 text-sm font-semibold text-red-700"
        >
          <Trash2 className="h-4 w-4" /> Delete product
        </button>
      )}

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this product?"
        description={`${form.name} will be removed from inventory. Past sales records stay in your history.`}
        confirmLabel="Delete"
        tone="danger"
        busy={saving}
        onConfirm={remove}
      />
    </form>
  );
}