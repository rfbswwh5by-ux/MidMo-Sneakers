// Restock "order list" spreadsheet: one row per size that is low or out.
// Grouped and sorted Brand -> Style -> Color -> size order.
// Never includes cost, profit, retail price, SKU or internal IDs.
import { ctDateStamp, ctDateTimeLabel, downloadXlsx, shopSlug, toTsv } from "@/lib/spreadsheets";

const CLOTHING_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "3XL", "4XL", "5XL", "6XL"];
const CLOTHING_ALIASES = { XXXL: "3XL", XXXXL: "4XL", "2X": "2XL", "3X": "3XL", "4X": "4XL" };
const byName = (a, b) => String(a ?? "").localeCompare(String(b ?? ""), "en", { sensitivity: "base", numeric: true });

export function compareSizes(a, b) {
  const rank = (value) => {
    const raw = String(value ?? "").trim();
    let key = raw.toUpperCase().replace(/\s+/g, "");
    key = CLOTHING_ALIASES[key] || key;
    const clothing = CLOTHING_ORDER.indexOf(key);
    if (clothing >= 0) return { group: 0, num: clothing, raw };
    const shoe = key.match(/^(\d+(?:\.\d+)?)[A-Z]{0,2}$/);
    if (shoe) return { group: 1, num: parseFloat(shoe[1]), raw };
    return { group: 2, num: 0, raw };
  };
  const ra = rank(a);
  const rb = rank(b);
  return ra.group - rb.group || ra.num - rb.num || byName(ra.raw, rb.raw);
}

const brandCompare = (a, b) => {
  if (!a && b) return 1;
  if (a && !b) return -1;
  return byName(a, b);
};

export const RESTOCK_HEADERS = ["Brand", "Style", "Color", "Size", "Status", "In Stock", "Qty to Order", "Supplier Notes"];
export const BY_STYLE_HEADERS = ["Brand", "Style", "Color", "OUT sizes", "LOW sizes", "Sizes to restock"];

const HEADER_STYLE = { fontWeight: "bold", backgroundColor: "#2F54EB", textColor: "#FFFFFF", alignVertical: "center" };
const TITLE_STYLE = { fontWeight: "bold", fontSize: 14 };
const LABEL_STYLE = { fontWeight: "bold", textColor: "#555555" };
const INPUT_FILL = "#FFF4CC";

export function sortRestockRows(rows) {
  return [...(rows ?? [])].sort(
    (a, b) =>
      brandCompare(String(a.brand ?? "").trim(), String(b.brand ?? "").trim()) ||
      byName(a.product_name, b.product_name) ||
      byName(a.color, b.color) ||
      compareSizes(a.size, b.size),
  );
}

// rows: restock rows ({ brand, product_name, color, size, available }).
// options: { outOnly, shopName, view: "Sold recently (30d)" | "All low / out" | "Low stock" | "Out of stock", filter, date }
export function buildRestockTable(rows, options = {}) {
  const { outOnly = false } = options;
  const list = sortRestockRows((rows ?? []).filter((row) => !outOnly || Number(row.available) <= 0));
  const table = list.map((row) => {
    const left = Math.max(0, Number(row.available) || 0);
    return {
      brand: String(row.brand ?? "").trim(),
      style: String(row.product_name ?? "").trim() || "Item",
      color: String(row.color ?? "").trim(),
      size: String(row.size ?? "").trim(),
      status: left <= 0 ? "OUT" : "LOW",
      inStock: left,
      // Pre-fill Qty to Order from the size target, if one is set.
      qtyToOrder: (() => {
        const target = Number(row.target_qty) || 0;
        return target > 0 ? Math.max(0, target - left) : "";
      })(),
    };
  });
  const out = table.filter((r) => r.status === "OUT").length;
  return { table, total: table.length, out, low: table.length - out };
}

export function buildByStyle(table) {
  const groups = new Map();
  for (const row of table) {
    const key = [row.brand.toLowerCase(), row.style.toLowerCase(), row.color.toLowerCase()].join("|");
    if (!groups.has(key)) groups.set(key, { brand: row.brand, style: row.style, color: row.color, out: [], low: [] });
    const g = groups.get(key);
    (row.status === "OUT" ? g.out : g.low).push(row.size);
  }
  return [...groups.values()];
}

export function restockViewLabel(view, outOnly) {
  const base = view || "All low / out";
  return outOnly && base !== "Out of stock" ? base + " · Out only" : base;
}

export function restockFileName(shopName, date = new Date()) {
  return shopSlug(shopName) + "-restock-" + ctDateStamp(date) + ".xlsx";
}

// Plain rows for the on-screen preview and "Copy as table".
export function restockTableRows(table) {
  return [RESTOCK_HEADERS, ...table.map((r) => [r.brand, r.style, r.color, r.size, r.status, r.inStock, r.qtyToOrder ?? "", ""])];
}

export function restockTableTsv(table) {
  return toTsv(restockTableRows(table));
}

export function buildRestockSheets(rows, options = {}) {
  const { shopName = "MidMo Sneakers", view = "", filter = "", outOnly = false, date = new Date() } = options;
  const { table, total, out, low } = buildRestockTable(rows, { outOnly });
  const summary = [
    [{ value: shopName + " — Restock Order List", ...TITLE_STYLE, columnSpan: 4 }, null, null, null],
    [{ value: "Generated", ...LABEL_STYLE }, { value: ctDateTimeLabel(date), columnSpan: 3 }, null, null],
    [{ value: "List", ...LABEL_STYLE }, { value: restockViewLabel(view, outOnly), columnSpan: 3 }, null, null],
    [{ value: "Filter", ...LABEL_STYLE }, { value: filter || "All inventory", columnSpan: 3 }, null, null],
    [
      { value: "Sizes", ...LABEL_STYLE },
      { value: total + " total · " + out + " OUT · " + low + " LOW", columnSpan: 3 },
      null,
      null,
    ],
    [{ value: "Fill in the yellow \"Qty to Order\" column, then send this sheet to your supplier.", textColor: "#777777", fontStyle: "italic", columnSpan: 6 }, null, null, null, null, null],
    [],
  ];
  const headerRowIndex = summary.length + 1; // 1-based row of the table header
  const header = RESTOCK_HEADERS.map((h) => ({ value: h, ...HEADER_STYLE }));
  const body = table.map((r) => [
    { value: r.brand, type: String },
    { value: r.style, type: String },
    { value: r.color, type: String },
    { value: r.size, type: String, align: "center" },
    {
      value: r.status,
      type: String,
      align: "center",
      fontWeight: "bold",
      textColor: r.status === "OUT" ? "#B91C1C" : "#B45309",
      backgroundColor: r.status === "OUT" ? "#FEE2E2" : "#FEF3C7",
    },
    { value: r.inStock, type: Number, align: "center" },
    r.qtyToOrder === "" || r.qtyToOrder === undefined
      ? { type: Number, backgroundColor: INPUT_FILL, align: "center" }
      : { value: r.qtyToOrder, type: Number, backgroundColor: INPUT_FILL, align: "center" },
    { type: String, backgroundColor: "#FFFBEA" },
  ]);
  const orderList = {
    name: "Order List",
    rows: [...summary, header, ...body],
    columns: [{ width: 16 }, { width: 30 }, { width: 20 }, { width: 9 }, { width: 9 }, { width: 10 }, { width: 13 }, { width: 28 }],
    stickyRowsCount: headerRowIndex,
    autoFilter: { from: { row: headerRowIndex, column: 1 }, to: { row: headerRowIndex + body.length, column: RESTOCK_HEADERS.length } },
    orientation: "landscape",
  };

  const byStyle = buildByStyle(table);
  const byStyleSheet = {
    name: "By Style",
    rows: [
      BY_STYLE_HEADERS.map((h) => ({ value: h, ...HEADER_STYLE })),
      ...byStyle.map((g) => [
        { value: g.brand, type: String },
        { value: g.style, type: String },
        { value: g.color, type: String },
        { value: g.out.length, type: Number, align: "center" },
        { value: g.low.length, type: Number, align: "center" },
        { value: [...g.out.map((s) => s + " (OUT)"), ...g.low.map((s) => s + " (low)")].join(", "), type: String, wrap: true },
      ]),
    ],
    columns: [{ width: 16 }, { width: 30 }, { width: 20 }, { width: 11 }, { width: 11 }, { width: 44 }],
    stickyRowsCount: 1,
    autoFilter: { from: { row: 1, column: 1 }, to: { row: byStyle.length + 1, column: BY_STYLE_HEADERS.length } },
  };
  return { sheets: [orderList, byStyleSheet], table, total, out, low };
}

export async function downloadRestockSpreadsheet(rows, options = {}) {
  const built = buildRestockSheets(rows, options);
  await downloadXlsx(restockFileName(options.shopName, options.date), built.sheets);
  return built;
}
