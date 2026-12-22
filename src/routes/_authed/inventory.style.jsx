import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, ChevronDown, Copy, ExternalLink, Loader2, Plus, Search, Trash2 } from "lucide-react";
import SoldOneDialog from "@/components/mgmt/SoldOneDialog";
import DuplicateColorDialog from "@/components/mgmt/DuplicateColorDialog";
import ConfirmDialog from "@/components/mgmt/ConfirmDialog";
import StockStepper from "@/components/mgmt/StockStepper";
import { availableOf, fetchInventory, productStock, variantsFor } from "@/lib/db";
import { buildGroups } from "@/lib/inventoryGroups";
import { money } from "@/lib/format";
import { isOpenHold } from "@/lib/holds";
import { useAccess } from "@/lib/access";
import { friendlyError, markStale } from "@/lib/sync";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { CATEGORIES } from "@/lib/sizePresets";
import {
  addStyleColorway,
  addStyleSize,
  deleteProductsBulk,
  deleteVariantsBulk,
  setVariantQuantities,
  setVariantTarget,
  updateColorwayPricing,
  updateStyleBulk,
} from "@/lib/server-fns";

export const Route = createFileRoute("/_authed/inventory/style")({
  validateSearch: (search) => ({ id: typeof search.id === "string" ? search.id : "" }),
  head: () => ({ meta: [{ title: "Manage style — MidMo Sneakers" }] }),
  component: StylePage,
});

const inputClass =
  "h-11 w-full min-w-0 rounded-xl border border-border bg-white px-3.5 text-[16px] sm:text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15";
const smallBtn =
  "inline-flex h-9 items-center gap-1 rounded-lg border border-border bg-white px-3 text-xs font-semibold disabled:opacity-50";

// ---- Pricing math (Price, Cost, Profit) -------------------------------------
// Money is always rounded to whole cents so nothing shows 40.00000000001.
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const numOrNull = (s) => {
  if (s === "" || s === null || s === undefined) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
const moneyStr = (n) => String(round2(n));
// Keeps digits, one dot and (for profit) an optional leading minus.
const cleanMoney = (raw, allowNegative = false) => {
  let s = String(raw).replace(allowNegative ? /[^0-9.-]/g : /[^0-9.]/g, "");
  const neg = allowNegative && s.startsWith("-");
  s = s.replace(/-/g, "");
  const i = s.indexOf(".");
  if (i !== -1) s = s.slice(0, i + 1) + s.slice(i + 1).replace(/\./g, "");
  return (neg ? "-" : "") + s;
};
const profitStr = (price, cost) => {
  const p = numOrNull(price);
  const c = numOrNull(cost);
  return p !== null && c !== null ? moneyStr(p - c) : "";
};

// One step of the Price / Cost / Profit editor.
//  - Editing Price or Cost recomputes Profit = Price - Cost.
//  - Editing Profit works out the missing side:
//      * the user typed Price more recently than Cost  -> Cost = Price - Profit
//      * the user typed Cost more recently than Price   -> Price = Cost + Profit
//      * neither typed: if Cost is 0/blank but Price > 0 -> Cost = Price - Profit
//        (e.g. imported at $0/$0: Price 120, Profit 45 -> Cost 75)
//        otherwise keep Cost and set Price = Cost + Profit.
// "anchor" remembers which of Price/Cost the user typed last.
function pricingStep(state, field, raw) {
  const next = { ...state, [field]: cleanMoney(raw, field === "profit"), hint: "" };
  const p = numOrNull(next.price);
  const c = numOrNull(next.cost);
  const f = numOrNull(next.profit);
  if (field === "price" || field === "cost") {
    next.anchor = field;
    next.profit = profitStr(next.price, next.cost);
    return next;
  }
  if (f === null) return next;
  let deriveCost;
  if (state.anchor === "price") deriveCost = true;
  else if (state.anchor === "cost") deriveCost = false;
  else deriveCost = (c === null || c === 0) && p !== null && p > 0;
  if (deriveCost && p !== null) {
    const cost = round2(p - f);
    next.cost = moneyStr(cost);
    next.hint =
      cost < 0
        ? "Profit is more than the price, so cost would be below $0."
        : "Cost set to " + money(cost) + " from Price − Profit";
  } else if (!deriveCost) {
    next.price = moneyStr((c ?? 0) + f);
    next.hint = "Profit auto-calculates Price (Cost + Profit)";
  }
  return next;
}

const priceInputClass =
  "h-10 w-full min-w-0 rounded-lg border border-border bg-white px-2 text-[16px] tabular-nums outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15 sm:text-sm";

const styleKey = (p) =>
  String(p?.name || "").trim().toLowerCase() + "|" + String(p?.brand || "").trim().toLowerCase();

// Meetups that still point at any of these sizes, open or finished.
function meetupsTouching(meetups, variantIds) {
  const ids = new Set(variantIds);
  const hit = (meetups ?? []).filter((m) => (m.items ?? []).some((i) => ids.has(i?.variant_id)));
  return { open: hit.filter(isOpenHold).length, any: hit.length };
}

function StylePage() {
  const { id } = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { profile } = useAccess();
  const { data, isLoading } = useQuery({ queryKey: ["inventory"], queryFn: fetchInventory });
  const [notice, setNotice] = useState("");
  // Which colorways are open on this style. null = not decided yet (set once
  // the colors are known: a single color starts open, 2+ colors start closed).
  const [expanded, setExpanded] = useState(null);
  const [colorQuery, setColorQuery] = useState("");
  const [inStockOnly, setInStockOnly] = useState(false);

  const products = data?.products ?? [];
  const variants = data?.variants ?? [];
  const meetups = data?.meetups ?? [];
  const seed = products.find((p) => p.id === id);

  const group = useMemo(() => {
    if (!seed) return null;
    const rows = products
      .filter((p) => styleKey(p) === styleKey(seed))
      .map((product) => {
        const pv = variantsFor(variants, product.id);
        const { available, onHand } = productStock(pv);
        return { product, variants: pv, available, onHand };
      });
    return buildGroups(rows)[0] ?? null;
  }, [products, variants, seed]);

  const refresh = async () => {
    markStale(queryClient, ["dashboard", "restock-needs"]);
    await queryClient.invalidateQueries({ queryKey: ["inventory"] });
  };

  if (isLoading) return <div className="h-40 animate-pulse rounded-2xl bg-white" />;

  if (!seed || !group) {
    return (
      <div className="rounded-2xl border border-border bg-white p-8 text-center">
        <p className="text-sm font-semibold">This style is no longer in inventory.</p>
        <Link to="/inventory" className="mt-4 inline-flex h-10 items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground">
          Back to inventory
        </Link>
      </div>
    );
  }

  const members = products.filter((p) => styleKey(p) === styleKey(seed));
  const memberIds = new Set(members.map((p) => p.id));
  const styleVariants = variants.filter((v) => memberIds.has(v.product_id));
  const sizeCount = styleVariants.length;

  return (
    <>
      <div className="mb-4 flex items-center gap-3">
        <Link to="/inventory" aria-label="Back to inventory" className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-border bg-white">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="min-w-0">
          <h1 className="truncate text-[22px] font-extrabold tracking-tight">{group.name}</h1>
          <p className="truncate text-sm text-muted-foreground">
            {[group.brand, group.category].filter(Boolean).join(" · ")} · Manage style
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 min-[380px]:grid-cols-4">
        <Stat label="Colors" value={group.colors.length} />
        <Stat label="Sizes" value={sizeCount} />
        <Stat label="Available" value={group.available} tone={group.available <= 0 ? "text-red-600" : ""} />
        <Stat label="Reserved" value={group.reserved} tone={group.reserved > 0 ? "text-amber-600" : ""} />
      </div>

      {notice && (
        <p className="mt-3 rounded-xl bg-primary/5 px-3 py-2 text-xs font-semibold text-primary">{notice}</p>
      )}

      <StyleDetails
        key={styleKey(seed) + members.length}
        seed={seed}
        members={members}
        canViewFinancials={profile.canViewFinancials}
        onSaved={async (msg) => {
          setNotice(msg);
          await refresh();
        }}
      />

      <ColorwayList
        key={styleKey(seed)}
        group={group}
        meetups={meetups}
        expanded={expanded}
        setExpanded={setExpanded}
        colorQuery={colorQuery}
        setColorQuery={setColorQuery}
        inStockOnly={inStockOnly}
        setInStockOnly={setInStockOnly}
        canDelete={profile.isOwner}
        canViewFinancials={profile.canViewFinancials}
        onChanged={refresh}
        onNotice={setNotice}
        onDuplicated={async (newId) => {
          if (newId) setExpanded((cur) => new Set([...(cur ?? []), newId]));
          setColorQuery("");
          setInStockOnly(false);
          await refresh();
        }}
      />

      <AddColorway
        seed={seed}
        onAdded={async (newId) => {
          // Open the new color right away and clear filters that could hide it.
          if (newId) setExpanded((cur) => new Set([...(cur ?? []), newId]));
          setColorQuery("");
          setInStockOnly(false);
          await refresh();
        }}
        onNotice={setNotice}
      />

      {profile.isOwner && (
        <DeleteStyle
          group={group}
          members={members}
          variants={styleVariants}
          meetups={meetups}
          onDeleted={() => navigate({ to: "/inventory" })}
        />
      )}
    </>
  );
}

function Stat({ label, value, tone }) {
  return (
    <div className="min-w-0 rounded-2xl border border-border bg-white px-2 py-2.5 text-center">
      <p className={cn("text-lg font-extrabold tabular-nums", tone)}>{value}</p>
      <p className="truncate text-[11px] font-semibold text-muted-foreground">{label}</p>
    </div>
  );
}

function StyleDetails({ seed, members, canViewFinancials, onSaved }) {
  const prices = [...new Set(members.map((p) => Number(p.price) || 0))];
  const costs = [...new Set(members.map((p) => Number(p.cost) || 0))];
  const vis = [...new Set(members.map((p) => (p.visibility === "hidden" ? "hidden" : "public")))];
  const initial = {
    name: seed.name || "",
    brand: seed.brand || "",
    category: seed.category || "Sneakers",
    visibility: vis.length === 1 ? vis[0] : "",
    price: prices.length === 1 ? String(prices[0]) : "",
    cost: costs.length === 1 ? String(costs[0]) : "",
  };
  const initialProfit =
    canViewFinancials && initial.price !== "" && initial.cost !== "" ? profitStr(initial.price, initial.cost) : "";
  const [form, setForm] = useState({ ...initial, profit: initialProfit, anchor: null, hint: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  // Price / Cost / Profit share the same live two-way math as each colorway.
  const setMoney = (key) => (e) =>
    setForm((f) => (canViewFinancials ? pricingStep(f, key, e.target.value) : { ...f, [key]: cleanMoney(e.target.value) }));

  const save = async () => {
    const patch = { product_id: seed.id };
    if (form.name.trim() && form.name.trim() !== initial.name) patch.name = form.name.trim();
    if (form.brand.trim() && form.brand.trim() !== initial.brand) patch.brand = form.brand.trim();
    if (form.category && form.category !== initial.category) patch.category = form.category;
    if (form.visibility && form.visibility !== initial.visibility) patch.visibility = form.visibility;
    if (form.price !== "" && (initial.price === "" || Number(form.price) !== Number(initial.price))) patch.price = Number(form.price);
    if (canViewFinancials && form.cost !== "" && (initial.cost === "" || Number(form.cost) !== Number(initial.cost))) {
      patch.cost = Number(form.cost);
    }
    if (Object.keys(patch).length === 1) {
      setError("Nothing changed yet.");
      return;
    }
    if ([patch.price, patch.cost].some((n) => n !== undefined && (Number.isNaN(n) || n < 0))) {
      setError("Price and cost must be 0 or more.");
      return;
    }
    if (canViewFinancials && form.profit !== "" && form.profit !== initialProfit && patch.price === undefined && patch.cost === undefined) {
      setError("Enter a price or cost along with the profit.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await updateStyleBulk({ data: patch });
      await onSaved("Saved to " + res.updated + " color" + (res.updated === 1 ? "" : "s") + ".");
    } catch (err) {
      setError(friendlyError(err, "Could not save the style."));
    } finally {
      setBusy(false);
    }
  };

  const categories = CATEGORIES.includes(form.category) ? CATEGORIES : [...CATEGORIES, form.category];

  return (
    <section className="mt-3 rounded-2xl border border-border bg-white">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex min-h-[52px] w-full items-center gap-2 px-3.5 py-2.5 text-left"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold">Style details</span>
          <span className="block truncate text-xs text-muted-foreground">
            Edit all colors (price, name, brand{canViewFinancials ? ", cost, profit" : ""}…)
          </span>
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && (
      <div className="border-t border-border px-3.5 pb-3.5">
      <p className="mt-2.5 text-xs text-muted-foreground">
        Changes here apply to all {members.length} colorway{members.length === 1 ? "" : "s"} of this style.
      </p>
      <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <Field label="Style name">
          <input value={form.name} onChange={set("name")} className={inputClass} />
        </Field>
        <Field label="Brand">
          <input value={form.brand} onChange={set("brand")} className={inputClass} />
        </Field>
        <Field label="Category">
          <select value={form.category} onChange={set("category")} className={inputClass}>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="Visibility">
          <select value={form.visibility} onChange={set("visibility")} className={inputClass}>
            {form.visibility === "" && <option value="">Mixed</option>}
            <option value="public">Public</option>
            <option value="hidden">Hidden</option>
          </select>
        </Field>
        <Field label={prices.length === 1 ? "Price (all colors)" : "Price (mixed: " + prices.map(money).join(", ") + ")"}>
          <input value={form.price} onChange={setMoney("price")} inputMode="decimal" placeholder="Leave blank to keep" className={inputClass} />
        </Field>
        {canViewFinancials && (
          <Field label={costs.length === 1 ? "Cost (all colors)" : "Cost (mixed)"}>
            <input value={form.cost} onChange={setMoney("cost")} inputMode="decimal" placeholder="Leave blank to keep" className={inputClass} />
          </Field>
        )}
        {canViewFinancials && (
          <Field label="Profit (all colors)">
            <input
              value={form.profit}
              onChange={setMoney("profit")}
              inputMode="decimal"
              placeholder="Price − Cost"
              className={cn(inputClass, numOrNull(form.profit) !== null && Number(form.profit) < 0 && "text-red-600")}
            />
          </Field>
        )}
      </div>
      {canViewFinancials && form.hint && <p className="mt-1.5 text-[11px] text-muted-foreground">{form.hint}</p>}
      {error && <p className="mt-2 text-xs font-medium text-red-600">{error}</p>}
      <button
        type="button"
        onClick={save}
        disabled={busy}
        className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-60"
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        Save to all colors
      </button>
      </div>
      )}
    </section>
  );
}

function Field({ label, children }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block truncate text-xs font-semibold">{label}</span>
      {children}
    </label>
  );
}

function listColorways(group) {
  // One entry per colorway record. Normally a color is one product; if older
  // duplicates are still split, each record is listed so it can be managed.
  return group.colors.flatMap((color) => {
    const byProduct = new Map();
    if (color.product) byProduct.set(color.product.id, { product: color.product, label: color.label, sizes: [] });
    for (const entry of color.sizes) {
      const pid = entry.product.id;
      if (!byProduct.has(pid)) byProduct.set(pid, { product: entry.product, label: color.label, sizes: [] });
      byProduct.get(pid).sizes.push(entry.variant);
    }
    return [...byProduct.values()];
  });
}

function ColorwayList({
  group,
  meetups,
  canDelete,
  canViewFinancials,
  onChanged,
  onNotice,
  onDuplicated,
  expanded,
  setExpanded,
  colorQuery,
  setColorQuery,
  inStockOnly,
  setInStockOnly,
}) {
  const [selling, setSelling] = useState(null);
  const [selecting, setSelecting] = useState(false);
  const [duplicating, setDuplicating] = useState(null);
  const [picked, setPicked] = useState(() => new Set());
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const colorways = listColorways(group);
  const ids = colorways.map((c) => c.product.id);

  // Decide the starting state once: one color opens, several stay closed.
  useEffect(() => {
    if (expanded === null && ids.length > 0) setExpanded(new Set(ids.length === 1 ? ids : []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded, ids.length]);
  const openSet = expanded ?? new Set(ids.length === 1 ? ids : []);

  const toggleOpen = (pid) =>
    setExpanded((cur) => {
      const next = new Set(cur ?? openSet);
      if (next.has(pid)) next.delete(pid);
      else next.add(pid);
      return next;
    });

  const words = colorQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = colorways.filter((c) => {
    if (inStockOnly && c.sizes.reduce((sum, v) => sum + availableOf(v), 0) <= 0) return false;
    const hay = (c.label + " " + (c.product.sku || "")).toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  const allShownOpen = shown.length > 0 && shown.every((c) => openSet.has(c.product.id));
  const toggleAll = () =>
    setExpanded((cur) => {
      const next = new Set(cur ?? openSet);
      for (const c of shown) {
        if (allShownOpen) next.delete(c.product.id);
        else next.add(c.product.id);
      }
      return next;
    });
  const filtering = words.length > 0 || inStockOnly;

  const pickedList = colorways.filter((c) => picked.has(c.product.id));
  const pickedSizes = pickedList.flatMap((c) => c.sizes);
  const holds = meetupsTouching(meetups, pickedSizes.map((v) => v.id));
  const allPicked = colorways.length > 0 && pickedList.length === colorways.length;

  const toggle = (pid) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(pid)) next.delete(pid);
      else next.add(pid);
      return next;
    });

  const removePicked = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await deleteProductsBulk({ data: { ids: pickedList.map((c) => c.product.id) } });
      setConfirm(false);
      setPicked(new Set());
      setSelecting(false);
      onNotice("Deleted " + res.colorways + " color" + (res.colorways === 1 ? "" : "s") + " (" + res.sizes + " sizes).");
      await onChanged();
    } catch (err) {
      setError(friendlyError(err, "Could not delete those colors."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold">Colors & sizes</h2>
        {canDelete && colorways.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setSelecting((v) => !v);
              setPicked(new Set());
            }}
            className={smallBtn}
          >
            {selecting ? "Done" : "Select"}
          </button>
        )}
      </div>

      {(colorways.length > 1 || colorways.length > 5) && (
        <div className="mb-2 space-y-2">
          {colorways.length > 5 && (
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={colorQuery}
                onChange={(e) => setColorQuery(e.target.value)}
                placeholder="Search colors..."
                aria-label="Search colors"
                className="h-10 w-full min-w-0 rounded-xl border border-border bg-white pl-9 pr-3 text-[16px] outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15 sm:text-sm"
              />
            </label>
          )}
          {colorways.length > 1 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setInStockOnly((v) => !v)}
                aria-pressed={inStockOnly}
                className={cn(
                  "inline-flex h-9 items-center rounded-full border px-3 text-xs font-semibold",
                  inStockOnly ? "border-primary bg-primary text-primary-foreground" : "border-border bg-white",
                )}
              >
                In stock only
              </button>
              <span className="min-w-0 truncate text-xs font-semibold text-muted-foreground">
                {filtering ? shown.length + " of " + colorways.length : colorways.length + " colors"}
              </span>
              <button type="button" onClick={toggleAll} disabled={shown.length === 0} className={cn(smallBtn, "ml-auto shrink-0")}>
                {allShownOpen ? "Collapse all" : "Expand all"}
              </button>
            </div>
          )}
        </div>
      )}

      {selecting && (
        <div className="mb-2 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-white p-2">
          <button
            type="button"
            onClick={() => setPicked(allPicked ? new Set() : new Set(colorways.map((c) => c.product.id)))}
            className={smallBtn}
          >
            {allPicked ? "Clear" : "Select all"}
          </button>
          <span className="text-xs font-semibold text-muted-foreground">{pickedList.length} selected</span>
          <button
            type="button"
            disabled={pickedList.length === 0}
            onClick={() => setConfirm(true)}
            className="ml-auto inline-flex h-9 items-center gap-1 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete selected
          </button>
        </div>
      )}

      <div className="space-y-1.5">
        {shown.length === 0 && (
          <p className="rounded-xl border border-dashed border-border bg-white px-3 py-4 text-center text-xs text-muted-foreground">
            No colors match.
          </p>
        )}
        {shown.map((c) => (
          <ColorwayCard
            key={c.product.id}
            colorway={c}
            open={openSet.has(c.product.id)}
            onToggleOpen={() => toggleOpen(c.product.id)}
            selecting={selecting}
            checked={picked.has(c.product.id)}
            onToggle={() => toggle(c.product.id)}
            canViewFinancials={canViewFinancials}
            onChanged={onChanged}
            onNotice={onNotice}
            onSell={(variant) => setSelling({ product: c.product, variant, label: c.label, available: availableOf(variant) })}
            onDuplicate={() => setDuplicating(c)}
          />
        ))}
      </div>

      <SoldOneDialog
        target={selling}
        onOpenChange={(v) => !v && setSelling(null)}
        onSold={async (msg) => {
          onNotice(msg);
          await onChanged();
        }}
      />
      <DuplicateColorDialog
        source={duplicating}
        existingNames={colorways.flatMap((c) => [c.label, c.product.color]).filter(Boolean)}
        canViewFinancials={canViewFinancials}
        onOpenChange={(v) => !v && setDuplicating(null)}
        onDuplicated={async (res) => {
          onNotice("Duplicated as " + res.color + ".");
          await onDuplicated?.(res.id);
        }}
      />

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={"Delete " + pickedList.length + " color" + (pickedList.length === 1 ? "" : "s") + "?"}
        description={
          "This removes " + pickedList.length + " color" + (pickedList.length === 1 ? "" : "s") + " and " +
          pickedSizes.length + " size" + (pickedSizes.length === 1 ? "" : "s") + " from inventory. Past sales keep their own records." +
          (holds.open > 0 ? " Warning: " + holds.open + " active meetup" + (holds.open === 1 ? " still holds" : "s still hold") + " items from these colors." : "")
        }
        confirmLabel="Delete"
        tone="danger"
        busy={busy}
        onConfirm={removePicked}
      />
      {error && <p className="mt-2 text-xs font-medium text-red-600">{error}</p>}
    </section>
  );
}

function sizeSummary(sizes) {
  if (sizes.length === 0) return "No sizes";
  const names = sizes.map((v) => String(v.size ?? "").trim()).filter(Boolean);
  const joined = names.join(", ");
  if (joined.length <= 22) return joined;
  return sizes.length + " size" + (sizes.length === 1 ? "" : "s");
}

function ColorwayCard({ colorway, open, onToggleOpen, selecting, checked, onToggle, canViewFinancials, onChanged, onNotice, onSell, onDuplicate }) {
  const { product, label, sizes } = colorway;
  const available = sizes.reduce((s, v) => s + availableOf(v), 0);
  const reserved = sizes.reduce((s, v) => s + (Number(v.reserved) || 0), 0);
  const onHand = sizes.reduce((s, v) => s + (Number(v.quantity) || 0), 0);
  const emptySizes = sizes.filter((v) => (Number(v.quantity) || 0) === 0 && !(Number(v.reserved) > 0));
  const [addingSize, setAddingSize] = useState(false);
  const [newSize, setNewSize] = useState("");
  const [newQty, setNewQty] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [zeroAsk, setZeroAsk] = useState(false);
  const [emptyAsk, setEmptyAsk] = useState(false);

  const run = async (fn, failMsg) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      await onChanged();
    } catch (err) {
      setError(friendlyError(err, failMsg));
    } finally {
      setBusy(false);
    }
  };

  const zeroOut = () =>
    run(async () => {
      const items = sizes.filter((v) => (Number(v.quantity) || 0) > 0).map((v) => ({ variant_id: v.id, quantity: 0 }));
      if (items.length) await setVariantQuantities({ data: { items } });
      setZeroAsk(false);
      onNotice(label + " zeroed out.");
    }, "Could not zero out that color.");

  const removeEmpty = () =>
    run(async () => {
      const res = await deleteVariantsBulk({ data: { ids: emptySizes.map((v) => v.id) } });
      setEmptyAsk(false);
      onNotice("Removed " + res.deleted + " empty size" + (res.deleted === 1 ? "" : "s") + ".");
    }, "Could not remove those sizes.");

  const addSize = () =>
    run(async () => {
      if (!newSize.trim()) throw new Error("Type a size first.");
      await addStyleSize({ data: { product_id: product.id, size: newSize.trim(), quantity: Number(newQty) || 0 } });
      setNewSize("");
      setNewQty("");
      setAddingSize(false);
    }, "Could not add that size.");

  return (
    <div
      data-colorway={label}
      data-open={open ? "true" : "false"}
      className={cn("overflow-hidden rounded-xl border bg-white", checked ? "border-primary ring-2 ring-primary/20" : "border-border")}
    >
      <div className="flex items-stretch">
        {selecting && (
          <label
            className="flex w-12 shrink-0 cursor-pointer items-center justify-center border-r border-border"
            onClick={(e) => e.stopPropagation()}
          >
            <input
              type="checkbox"
              checked={checked}
              onChange={onToggle}
              aria-label={"Select " + label}
              className="h-6 w-6 accent-[hsl(var(--primary))]"
            />
          </label>
        )}
        <button
          type="button"
          onClick={onToggleOpen}
          aria-expanded={open}
          aria-label={(open ? "Collapse " : "Expand ") + label}
          className="flex min-h-[56px] min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left"
        >
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span className="max-w-full truncate text-sm font-semibold">{label}</span>
              {!(Number(product.price) > 0) && (
                <span className="shrink-0 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">Needs price</span>
              )}
              <span className="flex shrink-0 items-center gap-1">
              <span
                className={cn(
                  "shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums",
                  available <= 0 ? "bg-red-50 text-red-600" : "bg-muted text-foreground",
                )}
              >
                {available} avail
              </span>
              {reserved > 0 && (
                <span className="text-[11px] font-semibold text-amber-600">· {reserved} res</span>
              )}
              </span>
            </span>
            <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
              {sizeSummary(sizes)} · {money(product.price)}
              {canViewFinancials && <> · Cost {money(product.cost)}</>}
              {canViewFinancials && Number(product.price) > 0 && (
                <>
                  {" · "}
                  <span className={cn("font-semibold", profitOf(product) < 0 ? "text-red-600" : "text-emerald-600")}>
                    {profitOf(product) < 0 ? "−" : "+"}{money(Math.abs(profitOf(product)))} profit
                  </span>
                </>
              )}
            </span>
          </span>
          <ChevronDown
            className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")}
          />
        </button>
      </div>

      {open && (
      <>
      <ColorwayPricing
        product={product}
        label={label}
        canViewFinancials={canViewFinancials}
        onChanged={onChanged}
        onNotice={onNotice}
      />
      <ul className="divide-y divide-border border-t border-border">
        {sizes.length === 0 ? (
          <li className="px-3 py-2 text-xs text-muted-foreground">No sizes yet.</li>
        ) : (
          sizes.map((v, idx) => {
            const nextVariant = sizes[idx + 1];
            const left = availableOf(v);
            const res = Number(v.reserved) || 0;
            return (
              <li key={v.id} className="px-3 py-2">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 truncate">
                    Size {v.size}
                    {left <= 0 && <span className="ml-1.5 text-[11px] font-semibold text-red-600">out</span>}
                  </span>
                  <span className="shrink-0 text-[11px] font-semibold text-muted-foreground">
                    {left} left{res > 0 ? " · " + res + " reserved" : ""}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <StockStepper
                    variant={v}
                    onEnterNext={
                      nextVariant
                        ? () => {
                            const nextEl = document.querySelector(`[data-stock-qty="${nextVariant.id}"]`);
                            if (nextEl instanceof HTMLElement) nextEl.click();
                          }
                        : undefined
                    }
                  />
                  <TargetQtyInput variant={v} onChanged={onChanged} />
                  <div className="ml-auto flex items-center gap-1.5">
                    {(Number(v.quantity) || 0) > 0 && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          run(async () => {
                            const before = Number(v.quantity) || 0;
                            await setVariantQuantities({ data: { items: [{ variant_id: v.id, quantity: 0 }] } });
                            if (before > 0) {
                              toast("Size " + v.size + " zeroed out (was " + before + ")", {
                                duration: 5000,
                                action: {
                                  label: "Undo",
                                  onClick: async () => {
                                    try {
                                      await setVariantQuantities({ data: { items: [{ variant_id: v.id, quantity: before }] } });
                                      await onChanged();
                                    } catch {
                                      toast.error("Couldn't undo that.");
                                    }
                                  },
                                },
                              });
                            }
                          }, "Could not zero out that size.")
                        }
                        aria-label={"Zero out size " + v.size}
                        className="h-9 rounded-lg px-2 text-[11px] font-semibold text-muted-foreground disabled:opacity-40"
                      >
                        Zero
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={left <= 0}
                      onClick={() => onSell?.(v)}
                      aria-label={"Sold 1 of size " + v.size + " " + label}
                      className="inline-flex h-9 items-center rounded-lg border border-primary/30 bg-primary/5 px-2.5 text-[11px] font-bold text-primary disabled:opacity-40"
                    >
                      Sold 1
                    </button>
                  </div>
                </div>
              </li>
            );
          })
        )}
      </ul>

      <div className="flex flex-wrap items-center gap-2 border-t border-border px-3 py-2">
        <button type="button" onClick={() => setAddingSize((v) => !v)} className={smallBtn}>
          <Plus className="h-3 w-3" /> Add size
        </button>
        <button type="button" onClick={() => onDuplicate?.()} className={smallBtn} aria-label={"Duplicate color " + label}>
          <Copy className="h-3 w-3" /> Duplicate
        </button>
        {onHand > 0 && (
          <button type="button" onClick={() => setZeroAsk(true)} disabled={busy} className={smallBtn}>
            Zero out
          </button>
        )}
        {emptySizes.length > 0 && (
          <button type="button" onClick={() => setEmptyAsk(true)} disabled={busy} className={cn(smallBtn, "text-muted-foreground")}>
            <Trash2 className="h-3 w-3" /> Remove {emptySizes.length} empty size{emptySizes.length === 1 ? "" : "s"}
          </button>
        )}
        <Link
          to="/inventory/$productId"
          params={{ productId: product.id }}
          className="ml-auto inline-flex h-9 shrink-0 items-center gap-1 rounded-lg border border-border px-2.5 text-[11px] font-semibold text-primary"
        >
          Open <ExternalLink className="h-3 w-3" />
        </Link>
      </div>

      {addingSize && (
        <div className="flex items-center gap-2 border-t border-border px-3 py-2">
          <input
            value={newSize}
            onChange={(e) => setNewSize(e.target.value)}
            placeholder="Size"
            aria-label="New size"
            className="h-10 w-20 min-w-0 rounded-lg border border-border px-2.5 text-[16px] sm:text-sm"
          />
          <input
            value={newQty}
            onChange={(e) => setNewQty(e.target.value.replace(/[^0-9]/g, ""))}
            placeholder="Qty"
            inputMode="numeric"
            aria-label="Quantity for new size"
            className="h-10 w-16 min-w-0 rounded-lg border border-border px-2.5 text-[16px] sm:text-sm"
          />
          <button type="button" onClick={addSize} disabled={busy} className="h-10 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground disabled:opacity-50">
            Add
          </button>
        </div>
      )}
      {error && <p className="px-3 pb-2 text-xs font-medium text-red-600">{error}</p>}
      </>
      )}

      <ConfirmDialog
        open={zeroAsk}
        onOpenChange={setZeroAsk}
        title={"Zero out " + label + "?"}
        description={"Every size of " + label + " goes to 0 on hand." + (reserved > 0 ? " " + reserved + " reserved for meetups stay reserved." : "")}
        confirmLabel="Zero out"
        tone="danger"
        busy={busy}
        onConfirm={zeroOut}
      />
      <ConfirmDialog
        open={emptyAsk}
        onOpenChange={setEmptyAsk}
        title="Remove empty sizes?"
        description={emptySizes.length + " size" + (emptySizes.length === 1 ? "" : "s") + " of " + label + " with 0 on hand and 0 reserved will be removed. Past sales keep their own records."}
        confirmLabel="Remove sizes"
        tone="danger"
        busy={busy}
        onConfirm={removeEmpty}
      />
    </div>
  );
}


// Optional restock target for one size ("keep 2"). Used to pre-fill the
// yellow "Qty to Order" column on the Order list spreadsheet.
function TargetQtyInput({ variant, onChanged }) {
  const saved = Number(variant.target_qty) > 0 ? String(Number(variant.target_qty)) : "";
  const [value, setValue] = useState(saved);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setValue(saved);
  }, [saved]);
  const commit = async () => {
    const next = value === "" ? 0 : Number(value);
    if (!Number.isInteger(next) || next < 0 || String(next === 0 ? "" : next) === saved) {
      setValue(saved);
      return;
    }
    setBusy(true);
    try {
      await setVariantTarget({ data: { variant_id: variant.id, target_qty: next } });
      await onChanged?.();
    } catch {
      setValue(saved);
      toast.error("Couldn't save that target.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground" title="How many to keep in stock. Used on the Order list sheet.">
      Target
      <input
        value={value}
        onChange={(e) => setValue(e.target.value.replace(/[^0-9]/g, "").slice(0, 5))}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        disabled={busy}
        inputMode="numeric"
        placeholder="–"
        aria-label={"Target quantity for size " + variant.size}
        data-testid="target-qty"
        className="h-9 w-12 rounded-lg border border-border bg-white px-1 text-center text-[16px] sm:text-xs font-semibold text-foreground outline-none focus:border-primary"
      />
    </label>
  );
}

function profitOf(product) {
  return round2((Number(product.price) || 0) - (Number(product.cost) || 0));
}

// Price / Cost / Profit for ONE colorway, shown at the top of the expanded
// color. Cost and Profit only exist for people with financial access.
function ColorwayPricing({ product, label, canViewFinancials, onChanged, onNotice }) {
  const savedPrice = moneyStr(Number(product.price) || 0);
  const savedCost = moneyStr(Number(product.cost) || 0);
  const fresh = () => ({
    price: savedPrice,
    cost: savedCost,
    profit: profitStr(savedPrice, savedCost),
    anchor: null,
    hint: "",
  });
  const [st, setSt] = useState(fresh);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  // Follow the stored values when they change elsewhere (bulk edit, refresh),
  // unless the user is in the middle of typing here.
  const dirty =
    numOrNull(st.price) !== Number(savedPrice) || (canViewFinancials && numOrNull(st.cost) !== Number(savedCost));
  const lastSeen = useRef(savedPrice + "|" + savedCost);
  useEffect(() => {
    const key = savedPrice + "|" + savedCost;
    if (key !== lastSeen.current) {
      lastSeen.current = key;
      if (!dirty) setSt(fresh());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedPrice, savedCost]);

  const change = (field) => (e) => {
    const raw = e.target.value;
    setSaved(false);
    setError("");
    setSt((cur) => (canViewFinancials ? pricingStep(cur, field, raw) : { ...cur, price: cleanMoney(raw) }));
  };

  const save = async () => {
    const price = numOrNull(st.price);
    const cost = numOrNull(st.cost);
    if (price === null || price < 0) return setError("Enter a price of 0 or more.");
    if (canViewFinancials && cost !== null && cost < 0) return setError("Cost can't be below $0.");
    setBusy(true);
    setError("");
    try {
      const data = { product_id: product.id, price: round2(price) };
      if (canViewFinancials && cost !== null) data.cost = round2(cost);
      await updateColorwayPricing({ data });
      setSt((cur) => ({ ...cur, anchor: null, hint: "" }));
      setSaved(true);
      onNotice(label + " pricing saved.");
      await onChanged();
    } catch (err) {
      setError(friendlyError(err, "Could not save the pricing."));
    } finally {
      setBusy(false);
    }
  };

  const profitNum = numOrNull(st.profit);

  return (
    <div data-pricing={label} className="border-t border-border bg-muted/30 px-3 py-2.5">
      <div className={cn("grid items-end gap-1.5", canViewFinancials ? "grid-cols-3" : "grid-cols-[minmax(0,1fr)_auto]")}>
        <label className="block min-w-0">
          <span className="mb-1 block text-[11px] font-semibold">Price ($)</span>
          <input
            value={st.price}
            onChange={change("price")}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (canViewFinancials) {
                  e.currentTarget.closest("[data-pricing]")?.querySelector(`input[aria-label="${label} cost"]`)?.focus();
                } else if (dirty) {
                  save();
                }
              }
            }}
            inputMode="decimal"
            aria-label={label + " price"}
            className={priceInputClass}
          />
        </label>
        {canViewFinancials && (
          <label className="block min-w-0">
            <span className="mb-1 block text-[11px] font-semibold">Cost ($)</span>
            <input
              value={st.cost}
              onChange={change("cost")}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.currentTarget.closest("[data-pricing]")?.querySelector(`input[aria-label="${label} profit"]`)?.focus();
                }
              }}
              inputMode="decimal"
              aria-label={label + " cost"}
              className={priceInputClass}
            />
          </label>
        )}
        {canViewFinancials && (
          <label className="block min-w-0">
            <span className="mb-1 block text-[11px] font-semibold">Profit ($)</span>
            <input
              value={st.profit}
              onChange={change("profit")}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (dirty) save();
                }
              }}
              inputMode="decimal"
              aria-label={label + " profit"}
              className={cn(priceInputClass, profitNum !== null && profitNum < 0 && "font-semibold text-red-600")}
            />
          </label>
        )}
        {!canViewFinancials && (
          <button
            type="button"
            onClick={save}
            disabled={busy || !dirty}
            className="inline-flex h-10 items-center gap-1 rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : saved && !dirty ? <Check className="h-3.5 w-3.5" /> : null}
            {saved && !dirty ? "Saved" : "Save"}
          </button>
        )}
      </div>
      {canViewFinancials && (
        <div className="mt-1.5 flex items-center gap-2">
          <p className="min-w-0 flex-1 text-[11px] leading-tight text-muted-foreground">{st.hint}</p>
          <button
            type="button"
            onClick={save}
            disabled={busy || !dirty}
            className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : saved && !dirty ? <Check className="h-3.5 w-3.5" /> : null}
            {saved && !dirty ? "Saved" : "Save pricing"}
          </button>
        </div>
      )}
      {error && <p className="mt-1.5 text-xs font-medium text-red-600">{error}</p>}
    </div>
  );
}

function AddColorway({ seed, onAdded, onNotice }) {
  const [open, setOpen] = useState(false);
  const [color, setColor] = useState("");
  const [sizes, setSizes] = useState("");
  const [qty, setQty] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const add = async () => {
    if (!color.trim()) {
      setError("Type the color name first.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const list = sizes
        .split(/[,\s]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((size) => ({ size, quantity: Number(qty) || 0 }));
      const res = await addStyleColorway({ data: { product_id: seed.id, color: color.trim(), sizes: list } });
      onNotice("Added " + color.trim() + ".");
      setColor("");
      setSizes("");
      setQty("");
      setOpen(false);
      await onAdded(res?.id);
    } catch (err) {
      setError(friendlyError(err, "Could not add that color."));
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-3 inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-full border border-primary/30 bg-primary/5 text-sm font-semibold text-primary"
      >
        <Plus className="h-4 w-4" /> Add color
      </button>
    );
  }

  return (
    <section className="mt-3 rounded-2xl border border-border bg-white p-3.5">
      <h2 className="text-sm font-bold">Add color to {seed.name}</h2>
      <p className="mt-0.5 text-xs text-muted-foreground">Copies the brand, category, model and price of this style.</p>
      <div className="mt-3 space-y-2.5">
        <Field label="Color name">
          <input value={color} onChange={(e) => setColor(e.target.value)} placeholder="Black" className={inputClass} />
        </Field>
        <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-2">
          <Field label="Sizes (optional)">
            <input value={sizes} onChange={(e) => setSizes(e.target.value)} placeholder="S, M, L, XL" className={inputClass} />
          </Field>
          <Field label="Qty each">
            <input value={qty} onChange={(e) => setQty(e.target.value.replace(/[^0-9]/g, ""))} inputMode="numeric" placeholder="0" className={inputClass} />
          </Field>
        </div>
      </div>
      {error && <p className="mt-2 text-xs font-medium text-red-600">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={() => setOpen(false)} className="h-11 flex-1 rounded-full border border-border text-sm font-semibold">
          Cancel
        </button>
        <button type="button" onClick={add} disabled={busy} className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-primary text-sm font-semibold text-primary-foreground disabled:opacity-60">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          Add color
        </button>
      </div>
    </section>
  );
}

function DeleteStyle({ group, members, variants, meetups, onDeleted }) {
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const holds = meetupsTouching(meetups, variants.map((v) => v.id));

  const remove = async () => {
    setBusy(true);
    setError("");
    try {
      await deleteProductsBulk({ data: { ids: members.map((p) => p.id) } });
      setAsk(false);
      await onDeleted();
    } catch (err) {
      setError(friendlyError(err, "Could not delete this style."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-6 text-center">
      <button
        type="button"
        onClick={() => setAsk(true)}
        className="inline-flex h-11 items-center gap-1.5 rounded-full border border-red-200 bg-white px-5 text-sm font-semibold text-red-600"
      >
        <Trash2 className="h-4 w-4" /> Delete entire style
      </button>
      {error && <p className="mt-2 text-xs font-medium text-red-600">{error}</p>}
      <ConfirmDialog
        open={ask}
        onOpenChange={setAsk}
        title={"Delete " + group.name + "?"}
        description={
          "This removes the whole style: " + members.length + " color" + (members.length === 1 ? "" : "s") + " and " +
          variants.length + " size" + (variants.length === 1 ? "" : "s") + ". Past sales keep their own records." +
          (holds.open > 0 ? " Warning: " + holds.open + " active meetup" + (holds.open === 1 ? " still holds" : "s still hold") + " items from this style." : "")
        }
        confirmLabel="Delete style"
        tone="danger"
        busy={busy}
        onConfirm={remove}
      />
    </div>
  );
}
