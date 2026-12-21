import { Plus, X } from "lucide-react";
import { presetsFor } from "@/lib/sizePresets";
import { cn } from "@/lib/utils";

const cell = "rounded-xl border px-1 py-1.5 text-center transition";
const box =
  "h-10 rounded-xl border border-border bg-white px-3 text-[16px] sm:text-sm outline-none focus:border-primary";

// A grid of the sizes this category usually comes in, each with its own
// quantity box, so a whole run is entered on one screen.
export default function SizeGrid({ rows, setRows, category }) {
  const presets = presetsFor(category);
  const custom = rows.filter((row) => !presets.includes(String(row.size).trim()));

  const setQty = (size, value) => {
    setRows((list) => {
      const index = list.findIndex((row) => String(row.size).trim() === size);
      if (index === -1) {
        if (value === "") return list;
        return [...list, { size, quantity: value, reserved: 0 }];
      }
      const row = list[index];
      if (value === "" && !row.id) return list.filter((_, i) => i !== index);
      return list.map((item, i) => (i === index ? { ...item, quantity: value } : item));
    });
  };

  // A custom row typed as a preset size folds into that grid cell instead of
  // disappearing behind it.
  const patchCustom = (row, patch) => {
    setRows((list) => {
      const updated = { ...row, ...patch };
      const size = String(updated.size).trim();
      if (patch.size !== undefined && presets.includes(size)) {
        const others = list.filter((item) => item !== row);
        const exists = others.some((item) => String(item.size).trim() === size);
        if (exists) {
          return others.map((item) =>
            String(item.size).trim() === size ? { ...item, quantity: updated.quantity } : item,
          );
        }
        return [...others, { size, quantity: updated.quantity, reserved: 0 }];
      }
      return list.map((item) => (item === row ? updated : item));
    });
  };

  const removeCustom = (row) => setRows((list) => list.filter((item) => item !== row));

  const addCustom = () => setRows((list) => [...list, { size: "", quantity: "1", reserved: 0 }]);

  return (
    <>
      <div className="mt-3 grid grid-cols-4 gap-1.5 sm:grid-cols-6">
        {presets.map((size) => {
          const row = rows.find((item) => String(item.size).trim() === size);
          const filled = row && String(row.quantity) !== "";
          return (
            <label
              key={size}
              className={cn(cell, filled ? "border-primary bg-primary/5" : "border-border bg-white")}
            >
              <span className="block text-[11px] font-semibold text-muted-foreground">{size}</span>
              <input
                value={row?.quantity ?? ""}
                onChange={(e) => setQty(size, e.target.value.replace(/[^0-9]/g, ""))}
                inputMode="numeric"
                placeholder="0"
                aria-label={`Quantity for size ${size}`}
                className="mt-0.5 w-full bg-transparent text-center text-[16px] font-bold outline-none sm:text-sm"
              />
            </label>
          );
        })}
      </div>

      {custom.length > 0 && (
        <div className="mt-2 space-y-1.5">
          {custom.map((row, index) => (
            <div key={row.id ?? `new-${index}`} className="flex items-center gap-2">
              <input
                value={row.size}
                onChange={(e) => patchCustom(row, { size: e.target.value })}
                placeholder="Size"
                className={`${box} w-20`}
              />
              <input
                value={row.quantity}
                onChange={(e) => patchCustom(row, { quantity: e.target.value.replace(/[^0-9]/g, "") })}
                inputMode="numeric"
                placeholder="Qty"
                aria-label="Quantity"
                className={`${box} w-16`}
              />
              {Number(row.reserved) > 0 && (
                <span className="text-[11px] font-semibold text-amber-600">{row.reserved} held</span>
              )}
              <button
                type="button"
                onClick={() => removeCustom(row)}
                className="ml-auto grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border text-muted-foreground hover:text-red-600"
                aria-label="Remove size"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={addCustom}
        className="mt-2 inline-flex h-9 items-center gap-1 rounded-full bg-primary/10 px-3 text-xs font-semibold text-primary"
      >
        <Plus className="h-3.5 w-3.5" /> Custom size
      </button>
    </>
  );
}