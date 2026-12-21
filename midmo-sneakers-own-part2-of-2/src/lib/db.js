import { getInventoryData } from "@/lib/data-fns";

export const arr = (res) => (Array.isArray(res) ? res : res?.items ?? []);

export async function fetchInventory() {
  return getInventoryData();
}

export function variantsFor(variants, productId) {
  return variants
    .filter((v) => v.product_id === productId)
    .sort((a, b) => (parseFloat(a.size) || 0) - (parseFloat(b.size) || 0));
}

export function availableOf(variant) {
  return Math.max(0, (Number(variant?.quantity) || 0) - (Number(variant?.reserved) || 0));
}

export function productStock(variants) {
  const available = variants.reduce((s, v) => s + availableOf(v), 0);
  const onHand = variants.reduce((s, v) => s + (Number(v.quantity) || 0), 0);
  return { available, onHand };
}

export function stockState(available, threshold) {
  if (available <= 0) return "out";
  if (available <= (Number(threshold) || 1)) return "low";
  return "in";
}

export function downloadCsv(filename, rows) {
  const csv = rows
    .map((row) =>
      row
        .map((cell) => {
          const value = cell === null || cell === undefined ? "" : String(cell);
          return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
        })
        .join(","),
    )
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const clean = String(text).replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  for (let i = 0; i < clean.length; i += 1) {
    const char = clean[i];
    if (quoted) {
      if (char === '"' && clean[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  row.push(field);
  rows.push(row);

  return rows
    .filter((r) => r.some((cell) => String(cell).trim() !== ""))
    .map((r) => r.map((cell) => String(cell).trim()));
}