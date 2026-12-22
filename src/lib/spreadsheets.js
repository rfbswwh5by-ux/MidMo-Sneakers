// Spreadsheet helpers (client-side). Excel libraries are loaded on demand with
// dynamic import(), so they only download when someone actually opens or saves
// a spreadsheet and never end up in the server bundle.

export const DEFAULT_SHOP_NAME = "MidMo Sneakers";

// Branding is locked: always MidMo Sneakers, whatever a saved value says.
export function shopNameOf() {
  return DEFAULT_SHOP_NAME;
}

export function shopSlug(name) {
  const slug = String(name || DEFAULT_SHOP_NAME)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "shop";
}

// "2026-12-21" in Central time, for file names.
export function ctDateStamp(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

// "Mon, Dec 21, 2026, 11:30 PM CT"
export function ctDateTimeLabel(date = new Date()) {
  return (
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Chicago",
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(date) + " CT"
  );
}

export function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, 1500);
}

// sheets: [{ name, rows: 2D array of cell values or cell objects, columns, stickyRowsCount, autoFilter }]
export async function buildXlsxBlob(sheets) {
  const mod = await import("write-excel-file/browser");
  const writeExcelFile = mod.default;
  const list = sheets.map((sheet) => ({
    data: sheet.rows,
    sheet: sheet.name,
    columns: sheet.columns,
    stickyRowsCount: sheet.stickyRowsCount,
    autoFilter: sheet.autoFilter,
    orientation: sheet.orientation,
  }));
  return writeExcelFile(list, { fontFamily: "Calibri", fontSize: 11 }).toBlob();
}

export async function downloadXlsx(filename, sheets) {
  const blob = await buildXlsxBlob(sheets);
  downloadBlob(filename, blob);
  return blob;
}

const cellText = (value) => {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value);
};

// Reads .csv, .xlsx or .xls into { header, body, sheetName }. Picks the first
// sheet that has a recognizable header row (skips an "Instructions" tab).
export async function readSpreadsheetFile(file) {
  const name = String(file?.name || "").toLowerCase();
  let sheets;
  if (name.endsWith(".csv") || name.endsWith(".txt") || file?.type === "text/csv") {
    const { parseCsv } = await import("@/lib/db");
    sheets = [{ sheet: "CSV", data: parseCsv(await file.text()) }];
  } else if (name.endsWith(".xlsx") || name.endsWith(".xlsm")) {
    const mod = await import("read-excel-file/browser");
    const readAll = mod.default;
    sheets = await readAll(file);
  } else if (name.endsWith(".xls")) {
    const XLSX = await import("xlsx");
    const book = XLSX.read(await file.arrayBuffer(), { type: "array" });
    sheets = book.SheetNames.map((sheet) => ({
      sheet,
      data: XLSX.utils.sheet_to_json(book.Sheets[sheet], { header: 1, raw: true, defval: "" }),
    }));
  } else {
    throw new Error("Upload a spreadsheet (.xlsx or .xls) or a CSV file.");
  }

  const candidates = (sheets || []).filter((s) => !/^instructions$/i.test(String(s.sheet || "").trim()));
  const ordered = [...candidates].sort((a, b) => {
    const score = (s) => (/inventory|sheet1|csv/i.test(String(s.sheet)) ? 0 : 1);
    return score(a) - score(b);
  });
  for (const sheet of ordered) {
    const grid = (sheet.data || []).map((row) => (row || []).map(cellText));
    const headerIndex = grid.findIndex((row, i) => i < 15 && looksLikeHeader(row));
    if (headerIndex < 0) continue;
    const body = [];
    const bodyRowNumbers = [];
    grid.slice(headerIndex + 1).forEach((row, i) => {
      if (!row.some((cell) => String(cell).trim() !== "")) return;
      body.push(row);
      bodyRowNumbers.push(headerIndex + 1 + i); // 0-based row in the sheet
    });
    return { header: grid[headerIndex].map((h) => String(h).trim()), body, bodyRowNumbers, sheetName: sheet.sheet };
  }
  // Fall back to the first non-empty sheet, first row as header.
  const first = ordered.find((s) => (s.data || []).length > 0);
  if (!first) throw new Error("That file doesn't have any data rows.");
  const grid = first.data.map((row) => (row || []).map(cellText));
  return { header: grid[0].map((h) => String(h).trim()), body: grid.slice(1), bodyRowNumbers: grid.slice(1).map((_, i) => i + 1), sheetName: first.sheet };
}

const HEADER_WORDS = ["name", "product", "product name", "style", "item", "title", "brand", "size", "quantity", "qty"];
function looksLikeHeader(row) {
  const cells = row.map((c) => String(c).toLowerCase().trim());
  return cells.filter((c) => HEADER_WORDS.includes(c)).length >= 2;
}

// Tab-separated text: pasting into Google Sheets / Excel puts each value in its own column.
export function toTsv(rows) {
  return rows
    .map((row) =>
      row
        .map((cell) => String(cell ?? "").replace(/\t/g, " ").replace(/\r?\n/g, " "))
        .join("\t"),
    )
    .join("\n");
}
