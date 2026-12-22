import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Check, ChevronDown, ChevronRight, Package, Plus } from "lucide-react";
import { Image } from "@/components/ui/image";
import InventorySizeRow from "@/components/mgmt/InventorySizeRow";
import { money } from "@/lib/format";
import { readUi, writeUi } from "@/lib/uiState";
import { cn } from "@/lib/utils";

// Every colorway (product record) that belongs to a style group.
export function groupProductIds(group) {
  const ids = new Set();
  for (const color of group.colors ?? []) {
    if (color.product?.id) ids.add(color.product.id);
    for (const entry of color.sizes ?? []) if (entry.product?.id) ids.add(entry.product.id);
  }
  return [...ids];
}

export function SelectBox({ checked, partial = false, label, onChange }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={partial ? "mixed" : checked}
      aria-label={label}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onChange();
      }}
      className={cn(
        "grid h-7 w-7 shrink-0 place-items-center rounded-lg border-2 transition",
        checked || partial ? "border-primary bg-primary text-primary-foreground" : "border-border bg-white",
      )}
    >
      {checked ? <Check className="h-4 w-4" strokeWidth={3} /> : partial ? <span className="h-0.5 w-3 rounded bg-white" /> : null}
    </button>
  );
}

export default function InventoryGroupCard({
  group,
  meetups = [],
  selectMode = false,
  selectedIds,
  onToggleStyle,
  onToggleColorway,
  limitIds = null,
}) {
  const needsPrice = (product) => !(Number(product?.price) > 0);
  const [open, setOpen] = useState(() => readUi("midmo.group." + group.key, false));
  const [openColor, setOpenColor] = useState(() => readUi("midmo.color." + group.key, ""));

  const toggleOpen = () => {
    setOpen((value) => {
      writeUi("midmo.group." + group.key, !value);
      return !value;
    });
  };

  const toggleColor = (key) =>
    setOpenColor((current) => {
      const next = current === key ? "" : key;
      writeUi("midmo.color." + group.key, next);
      return next;
    });

  const priceLabel =
    group.priceMin !== group.priceMax
      ? money(group.priceMin) + "–" + money(group.priceMax)
      : money(group.priceMax);

  const seedProduct = group.colors[0]?.product ?? group.colors[0]?.sizes[0]?.product ?? null;
  const styleIds = groupProductIds(group);
  const pickedCount = selectMode && selectedIds ? styleIds.filter((id) => selectedIds.has(id)).length : 0;
  // In the Out of stock view only the sold-out colorways can be picked, so the
  // style counts as fully selected once all of those are.
  // In the Out of stock / Missing price views only the matching colorways can
  // be picked, so the style counts as fully selected once all of those are.
  const pickableIds = limitIds ? styleIds.filter((id) => limitIds.has(id)) : styleIds;
  const pickablePicked = selectedIds ? pickableIds.filter((id) => selectedIds.has(id)).length : 0;
  const styleChecked = selectMode && pickableIds.length > 0 && pickablePicked === pickableIds.length;
  const stylePartial = pickedCount > 0 && !styleChecked;
  const colorCount = group.colors.length;
  // While selecting, the colors are always shown so single colorways can be picked.
  const showColors = open || selectMode;
  const unpricedColors = group.colors.filter((c) => needsPrice(c.product)).length;

  const summary = (
    <>
      <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-muted">
        {group.image ? (
          <Image src={group.image} alt="" className="h-full w-full object-cover" />
        ) : (
          <div className="grid h-full w-full place-items-center text-muted-foreground/40">
            <Package className="h-5 w-5" />
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{group.name}</p>
        <p className="truncate text-xs text-muted-foreground">
          {[group.brand, group.category].filter(Boolean).join(" · ")}
        </p>
        {unpricedColors > 0 && (
          <span className="mt-1 inline-block rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">
            {unpricedColors === 1 ? "Needs price" : unpricedColors + " need price"}
          </span>
        )}
        <p className="mt-1 text-xs text-muted-foreground">
          {group.colors.length} color{group.colors.length === 1 ? "" : "s"} ·{" "}
          <span className={cn("font-semibold", group.available <= 0 ? "text-red-600" : "text-foreground")}>
            {group.available} available
          </span>
          {group.reserved > 0 && (
            <span className="font-semibold text-amber-600"> · {group.reserved} reserved</span>
          )}
        </p>
        {selectMode && pickedCount > 0 && pickedCount < styleIds.length && (
          <p className="mt-0.5 text-[11px] font-semibold text-primary">
            {pickedCount} of {colorCount} colors selected
          </p>
        )}
        {!selectMode && seedProduct && (
          <span className="mt-1 inline-flex items-center gap-0.5 text-[11px] font-semibold text-primary">
            Manage style <ChevronRight className="h-3 w-3" />
          </span>
        )}
      </div>
      <p className="shrink-0 text-sm font-bold">{priceLabel}</p>
    </>
  );

  return (
    <div className={cn("rounded-2xl border bg-white", styleChecked || stylePartial ? "border-primary ring-2 ring-primary/20" : "border-border")}>
      <div className="flex w-full items-stretch">
        {selectMode && (
          <div className="flex items-center pl-3">
            <SelectBox
              checked={styleChecked}
              partial={stylePartial}
              label={"Select style " + group.name}
              onChange={() => onToggleStyle?.(styleIds)}
            />
          </div>
        )}

        {selectMode ? (
          <button
            type="button"
            onClick={() => onToggleStyle?.(styleIds)}
            aria-pressed={styleChecked}
            className="flex min-w-0 flex-1 items-center gap-3 p-3 text-left"
          >
            {summary}
          </button>
        ) : seedProduct ? (
          <Link
            to="/inventory/style"
            search={{ id: seedProduct.id }}
            aria-label={"Manage style " + group.name}
            className="flex min-w-0 flex-1 items-center gap-3 p-3 text-left"
          >
            {summary}
          </Link>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-3 p-3 text-left">{summary}</div>
        )}

        {!selectMode && (
          <button
            type="button"
            onClick={toggleOpen}
            aria-expanded={open}
            aria-label={(open ? "Hide" : "Show") + " colors of " + group.name}
            className="flex w-12 shrink-0 items-center justify-center border-l border-border text-muted-foreground"
          >
            <ChevronDown className={cn("h-5 w-5 transition-transform", open && "rotate-180")} />
          </button>
        )}
      </div>

      {showColors && (
        <div className="border-t border-border">
          {group.colors.length === 0 ? (
            <p className="px-4 py-3 text-sm text-muted-foreground">No sizes added yet.</p>
          ) : (
            group.colors.map((color) => {
              const expanded = openColor === color.key && !selectMode;
              const colorIds = groupProductIds({ colors: [color] });
              const colorChecked = colorIds.length > 0 && colorIds.every((id) => selectedIds?.has(id));
              return (
                <div key={color.key} className="border-b border-border last:border-b-0">
                  {selectMode ? (
                    <div
                      onClick={() => onToggleColorway?.(colorIds)}
                      className="flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left"
                    >
                      <SelectBox checked={colorChecked} label={"Select colorway " + color.label} onChange={() => onToggleColorway?.(colorIds)} />
                      <span className="flex min-w-0 flex-1 items-center gap-1.5">
                        <span className="truncate text-sm font-medium">{color.label}</span>
                        {needsPrice(color.product) && <NeedsPriceBadge />}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {color.available <= 0 ? <span className="font-semibold text-red-600">Out of stock</span> : color.available + " available"}
                      </span>
                    </div>
                  ) : (
                  <button
                    type="button"
                    onClick={() => toggleColor(color.key)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", color.available <= 0 ? "bg-red-500" : "bg-primary/60")} />
                      <span className="truncate text-sm font-medium">{color.label}</span>
                      {needsPrice(color.product) && <NeedsPriceBadge />}
                    </span>
                    <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                      {color.available <= 0 ? (
                        <span className="font-semibold text-red-600">Out of stock</span>
                      ) : (
                        <>
                          {color.available} available
                          {color.reserved > 0 && <span className="font-semibold text-amber-600">· {color.reserved} reserved</span>}
                        </>
                      )}
                      <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", expanded && "rotate-180")} />
                    </span>
                  </button>
                  )}

                  {expanded && (
                    <ul className="divide-y divide-border bg-muted/30">
                      {color.sizes.length === 0 ? (
                        <li className="px-6 py-2 text-xs text-muted-foreground">No sizes yet.</li>
                      ) : (
                        color.sizes.map(({ variant, product }) => (
                          <InventorySizeRow
                            key={variant.id}
                            variant={variant}
                            product={product}
                            meetups={meetups}
                          />
                        ))
                      )}
                      {color.product && (
                        <li className="flex flex-wrap items-center gap-4 px-3 py-2">
                          <Link
                            to="/inventory/$productId"
                            params={{ productId: color.product.id }}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary"
                          >
                            Open colorway <ChevronRight className="h-3 w-3" />
                          </Link>
                          <Link
                            to="/inventory/$productId"
                            params={{ productId: color.product.id }}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary"
                          >
                            <Plus className="h-3 w-3" /> Add sizes
                          </Link>
                        </li>
                      )}
                    </ul>
                  )}
                </div>
              );
            })
          )}

          {seedProduct && !selectMode && (
            <div className="border-t border-border px-3 py-2.5">
              <Link
                to="/inventory/new"
                search={{ from: seedProduct.id }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary"
              >
                <Plus className="h-3 w-3" /> Add colorway
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function NeedsPriceBadge() {
  return (
    <span className="shrink-0 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">Needs price</span>
  );
}
