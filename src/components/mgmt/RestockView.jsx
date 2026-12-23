import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronDown, Loader2, PackagePlus, Search } from "lucide-react";
import { fetchInventory, variantsFor } from "@/lib/db";
import { useAccess } from "@/lib/access";
import { receiveDelivery } from "@/lib/server-fns";
import { friendlyError, markStale } from "@/lib/sync";
import { cn } from "@/lib/utils";
import BarcodeScanButton from "@/components/mgmt/BarcodeScanButton";

const box =
  "h-9 rounded-lg border border-border bg-white px-2.5 text-[16px] sm:text-sm outline-none focus:border-primary";

export default function RestockView() {
  const queryClient = useQueryClient();
  const { profile } = useAccess();
  const canCost = Boolean(profile?.canViewFinancials);
  const { data, isLoading } = useQuery({ queryKey: ["inventory"], queryFn: fetchInventory });

  const [term, setTerm] = useState("");
  const [counts, setCounts] = useState({});
  const [costs, setCosts] = useState({});
  const [openId, setOpenId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const products = data?.products ?? [];
  const variants = data?.variants ?? [];

  const list = useMemo(() => {
    const q = term.trim().toLowerCase();
    if (!q) return products;
    return products.filter((product) =>
      [product.name, product.brand, product.color, product.sku]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(q)),
    );
  }, [products, term]);

  const totalUnits = Object.values(counts).reduce((sum, value) => sum + (Number(value) || 0), 0);
  const sizeCount = Object.values(counts).filter((value) => Number(value) > 0).length;

  const setCount = (id, value) =>
    setCounts((map) => ({ ...map, [id]: value.replace(/[^0-9]/g, "") }));

  const save = async () => {
    setError("");
    setNotice("");
    const entries = [];
    for (const product of products) {
      for (const variant of variantsFor(variants, product.id)) {
        const quantity = Number(counts[variant.id]) || 0;
        if (quantity > 0) entries.push({ product_id: product.id, variant_id: variant.id, quantity });
      }
    }
    if (entries.length === 0) return setError("Type how many arrived for at least one size.");

    const costsList = !canCost ? [] : Object.entries(costs)
      .filter(([, value]) => String(value).trim() !== "")
      .map(([product_id, value]) => ({ product_id, cost: Number(value) }));

    setSaving(true);
    try {
      const res = await receiveDelivery({ data: { entries, costs: costsList } });
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      markStale(queryClient, ["dashboard"]);
      setCounts({});
      setCosts({});
      setOpenId("");
      setNotice(
        `${res.added} unit${res.added === 1 ? "" : "s"} added across ${res.items} size${res.items === 1 ? "" : "s"}.`,
      );
    } catch (err) {
      setError(friendlyError(err, "Could not save this delivery."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="mb-5 flex items-center gap-3">
        <Link to="/inventory" className="grid h-10 w-10 place-items-center rounded-full border border-border bg-white">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="min-w-0">
          <h1 className="text-[22px] font-extrabold tracking-tight">Receive delivery</h1>
          <p className="text-sm text-muted-foreground">Type how many of each size arrived, then save the whole delivery.</p>
        </div>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder="Search products, brands, SKUs"
          className="h-11 w-full rounded-xl border border-border bg-white pl-11 pr-4 text-[16px] sm:text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
        />
      </div>
      <div className="mt-2">
        <BarcodeScanButton
          label="Scan barcode"
          className="h-11 w-full justify-center rounded-xl border-primary/30 bg-primary/5 text-sm font-bold text-primary"
          onMatch={(hit) => {
            setOpenId(hit.product.id);
            setTerm(hit.variant?.sku || hit.product.sku || hit.product.name);
          }}
        />
      </div>

      {error && <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
      {notice && <p className="mt-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">{notice}</p>}

      {isLoading ? (
        <div className="mt-4 space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-2xl bg-white" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <p className="mt-6 rounded-2xl border border-border bg-white px-4 py-10 text-center text-sm text-muted-foreground">
          {products.length === 0 ? "Add a product first." : "Nothing matches that search."}
        </p>
      ) : (
        <div className="mt-4 space-y-2">
          {list.map((product) => {
            const sizes = variantsFor(variants, product.id);
            const open = openId === product.id;
            const added = sizes.reduce((sum, variant) => sum + (Number(counts[variant.id]) || 0), 0);
            const inStock = sizes.reduce((sum, variant) => sum + (Number(variant.quantity) || 0), 0);

            return (
              <div key={product.id} className="rounded-2xl border border-border bg-white">
                <button
                  type="button"
                  onClick={() => setOpenId(open ? "" : product.id)}
                  className="flex w-full items-center gap-3 p-3 text-left"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{product.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {[product.brand, product.color].filter(Boolean).join(" · ")} · {inStock} in stock
                    </p>
                  </div>
                  {added > 0 && (
                    <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                      +{added}
                    </span>
                  )}
                  <ChevronDown
                    className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")}
                  />
                </button>

                {open && (
                  <div className="border-t border-border">
                    <div className="space-y-1.5 p-3">
                      {sizes.length === 0 ? (
                        <p className="py-2 text-xs text-muted-foreground">No sizes on this product yet.</p>
                      ) : (
                        sizes.map((variant) => (
                          <div key={variant.id} className="flex items-center gap-2">
                            <span className="min-w-0 flex-1 truncate text-sm">
                              Size {variant.size}
                              {variant.color ? ` · ${variant.color}` : ""}
                            </span>
                            <span className="shrink-0 text-[11px] text-muted-foreground">
                              {Number(variant.quantity) || 0} in stock
                            </span>
                            <input
                              value={counts[variant.id] ?? ""}
                              onChange={(e) => setCount(variant.id, e.target.value)}
                              inputMode="numeric"
                              placeholder="0"
                              aria-label={`Units arrived for size ${variant.size}`}
                              className={`${box} w-16 text-center font-bold`}
                            />
                          </div>
                        ))
                      )}
                    </div>

                    {canCost && (
                    <label className="flex items-center gap-2 border-t border-border px-3 py-2.5">
                      <span className="text-[11px] font-semibold">New cost per unit</span>
                      <input
                        value={costs[product.id] ?? ""}
                        onChange={(e) =>
                          setCosts((map) => ({ ...map, [product.id]: e.target.value.replace(/[^0-9.]/g, "") }))
                        }
                        inputMode="decimal"
                        placeholder={String(product.cost ?? 0)}
                        aria-label={`New cost per unit for ${product.name}`}
                        className={`${box} ml-auto w-20 text-center`}
                      />
                    </label>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="sticky bottom-20 z-10 mt-4 rounded-2xl border border-border bg-white/95 p-3 shadow-sm backdrop-blur lg:bottom-4">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold">
              {totalUnits} unit{totalUnits === 1 ? "" : "s"}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {sizeCount === 0 ? "Nothing picked yet" : `${sizeCount} size${sizeCount === 1 ? "" : "s"} arriving`}
            </p>
          </div>
          <button
            type="button"
            onClick={save}
            disabled={saving || totalUnits === 0}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-bold text-primary-foreground disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackagePlus className="h-4 w-4" />}
            {saving ? "Saving…" : "Save delivery"}
          </button>
        </div>
      </div>
    </>
  );
}