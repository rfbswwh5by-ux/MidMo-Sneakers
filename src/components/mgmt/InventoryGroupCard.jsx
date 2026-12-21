import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronDown, Package, Plus } from "lucide-react";
import { Image } from "@/components/ui/image";
import InventorySizeRow from "@/components/mgmt/InventorySizeRow";
import { money } from "@/lib/format";
import { readUi, writeUi } from "@/lib/uiState";
import { cn } from "@/lib/utils";

export default function InventoryGroupCard({ group, meetups = [] }) {
  const [open, setOpen] = useState(() => readUi(`midmo.group.${group.key}`, false));
  const [openColor, setOpenColor] = useState(() => readUi(`midmo.color.${group.key}`, ""));

  const toggleOpen = () => {
    setOpen((value) => {
      writeUi(`midmo.group.${group.key}`, !value);
      return !value;
    });
  };

  const toggleColor = (key) =>
    setOpenColor((current) => {
      const next = current === key ? "" : key;
      writeUi(`midmo.color.${group.key}`, next);
      return next;
    });

  const priceLabel =
    group.priceMin !== group.priceMax
      ? `${money(group.priceMin)}–${money(group.priceMax)}`
      : money(group.priceMax);

  const seedProduct = group.colors[0]?.product ?? group.colors[0]?.sizes[0]?.product ?? null;

  return (
    <div className="rounded-2xl border border-border bg-white">
      <button type="button" onClick={toggleOpen} className="flex w-full items-center gap-3 p-3 text-left">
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
          <p className="mt-1 text-xs text-muted-foreground">
            {group.colors.length} color{group.colors.length === 1 ? "" : "s"} ·{" "}
            <span className={cn("font-semibold", group.available <= 0 ? "text-red-600" : "text-foreground")}>
              {group.available} available
            </span>
            {group.reserved > 0 && (
              <span className="font-semibold text-amber-600"> · {group.reserved} reserved</span>
            )}
          </p>
        </div>
        <p className="shrink-0 text-sm font-bold">{priceLabel}</p>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div className="border-t border-border">
          {group.colors.length === 0 ? (
            <p className="px-4 py-3 text-sm text-muted-foreground">No sizes added yet.</p>
          ) : (
            group.colors.map((color) => {
              const expanded = openColor === color.key;
              return (
                <div key={color.key} className="border-b border-border last:border-b-0">
                  <button
                    type="button"
                    onClick={() => toggleColor(color.key)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", color.available <= 0 ? "bg-red-500" : "bg-primary/60")} />
                      <span className="truncate text-sm font-medium">{color.label}</span>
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
                        <li className="px-3 py-2">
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

          {seedProduct && (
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