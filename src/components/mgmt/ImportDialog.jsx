import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Download, FileSpreadsheet, Loader2, Merge, Upload } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAccess } from "@/lib/access";
import { downloadCsv } from "@/lib/db";
import { exportInventorySheet, importInventory, mergeDuplicateColorways, previewInventoryImport } from "@/lib/server-fns";
import { ctDateStamp, downloadXlsx, readSpreadsheetFile, shopSlug } from "@/lib/spreadsheets";
import { markStale } from "@/lib/sync";
import { cn } from "@/lib/utils";

const TEMPLATE = [
  ["Style", "Brand", "Category", "Color", "Size", "Quantity", "Price", "Cost", "SKU", "Notes"],
  ["Air Jordan 1 High OG", "Nike", "Sneakers", "Red / White", "10", "1", "320", "240", "AJ1-LF-10", ""],
  ["MidMo Logo Tee", "MidMo", "Clothing", "Black", "L", "3", "28", "8", "TEE-L", ""],
];

const ALIASES = {
  name: ["name", "product", "product name", "title", "item", "style"],
  brand: ["brand", "make"],
  category: ["category", "type"],
  model: ["model"],
  size: ["size", "sizes", "variant"],
  quantity: ["quantity", "qty", "stock", "count", "on hand", "in stock"],
  cost: ["cost", "cost per unit", "unit cost", "buy price"],
  price: ["price", "selling price", "retail", "sale price"],
  sku: ["sku", "code"],
  color: ["color", "colour"],
  condition: ["condition"],
  description: ["description", "notes"],
  visibility: ["visibility", "public", "visible"],
};

const REQUIRED = ["name", "brand", "price", "size", "quantity"];
const CHUNK = 1000;

const HEADER_STYLE = { fontWeight: "bold", backgroundColor: "#2F54EB", textColor: "#FFFFFF" };

// Turns the server's inventory rows into a styled workbook (+ Instructions tab).
async function downloadInventoryWorkbook(sheet, suffix) {
  const withCost = Boolean(sheet.withCost);
  const headers = ["Style", "Brand", "Category", "Color", "Size", "Quantity", "Price", ...(withCost ? ["Cost"] : []), "SKU", "Notes"];
  const rows = [
    headers.map((h) => ({ value: h, ...HEADER_STYLE })),
    ...sheet.rows.map((r) => [
      { value: r.style, type: String },
      { value: r.brand, type: String },
      { value: r.category, type: String },
      { value: r.color, type: String },
      { value: String(r.size ?? ""), type: String, align: "center" },
      { value: Number(r.quantity) || 0, type: Number, align: "center", backgroundColor: "#FFF4CC" },
      { value: Number(r.price) || 0, type: Number, format: "0.00" },
      ...(withCost ? [{ value: Number(r.cost) || 0, type: Number, format: "0.00" }] : []),
      { value: r.sku || "", type: String },
      { value: r.notes || "", type: String },
    ]),
  ];
  const widths = [30, 16, 14, 20, 9, 11, 10, ...(withCost ? [10] : []), 16, 30].map((width) => ({ width }));
  const instructions = [
    [{ value: "How to use this sheet", fontWeight: "bold", fontSize: 14 }],
    [""],
    ["1. Change the yellow Quantity column to the number you have now. Use 0 when a size is sold out."],
    ["2. To add something new, type a new row at the bottom (Style, Brand, Size, Quantity and Price are needed)."],
    ["3. Leave rows you don't want to change exactly as they are. Deleting a row does NOT delete it from the app."],
    ["4. Don't rename the column titles in the first row."],
    ["5. Save the file, open Import stock in the app, choose this file, pick \"Update counts to match sheet\", then confirm."],
    ["6. Got a new shipment? Choose \"Add sheet quantities on top\" instead, and the numbers are added to your stock."],
    ...(withCost ? [] : [["", ""]]),
    ...(withCost ? [] : [["Cost is private to the owner and isn't included in this sheet."]]),
  ].map((row) => row.map((cell) => (typeof cell === "string" ? { value: cell, type: String, wrap: true } : cell)));
  const filename = shopSlug(sheet.shop_name) + "-" + suffix + "-" + ctDateStamp() + ".xlsx";
  await downloadXlsx(filename, [
    {
      name: "Inventory",
      rows,
      columns: widths,
      stickyRowsCount: 1,
      autoFilter: { from: { row: 1, column: 1 }, to: { row: rows.length, column: headers.length } },
    },
    { name: "Instructions", rows: instructions, columns: [{ width: 110 }] },
  ]);
}

function inventoryCsvRows(sheet) {
  const withCost = Boolean(sheet.withCost);
  return [
    ["Style", "Brand", "Category", "Color", "Size", "Quantity", "Price", ...(withCost ? ["Cost"] : []), "SKU", "Notes"],
    ...sheet.rows.map((r) => [
      r.style, r.brand, r.category, r.color, r.size, r.quantity, r.price, ...(withCost ? [r.cost] : []), r.sku, r.notes,
    ]),
  ];
}

export { downloadInventoryWorkbook, inventoryCsvRows };

export default function ImportDialog({ open, onOpenChange }) {
  const queryClient = useQueryClient();
  const fileRef = useRef(null);
  const [rows, setRows] = useState(null);
  const [fileName, setFileName] = useState("");
  const [mapping, setMapping] = useState({});
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState(null);
  const { profile } = useAccess();
  const [merging, setMerging] = useState(false);
  const [mergeResult, setMergeResult] = useState("");
  const [mergeError, setMergeError] = useState("");
  const [mode, setMode] = useState("set");
  const [preview, setPreview] = useState(null);
  const [sheetBusy, setSheetBusy] = useState("");
  const [sheetError, setSheetError] = useState("");
  const [reading, setReading] = useState(false);

  const runMerge = async () => {
    setMerging(true);
    setMergeError("");
    setMergeResult("");
    try {
      const res = await mergeDuplicateColorways();
      setMergeResult(
        res.removedProducts > 0 || res.removedVariants > 0
          ? "Merged " + res.mergedProducts + " color" + (res.mergedProducts === 1 ? "" : "s") + ": removed " + res.removedProducts + " duplicate colors and " + res.removedVariants + " duplicate sizes. You now have " + res.totalColorways + " colors."
          : "No duplicate colors found. You have " + res.totalColorways + " colors.",
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["inventory"] }),
        markStale(queryClient, ["dashboard"]),
      ]);
    } catch (err) {
      setMergeError(err?.message || "Merge failed. Nothing was changed.");
    } finally {
      setMerging(false);
    }
  };

  const reset = () => {
    setRows(null);
    setFileName("");
    setMapping({});
    setError("");
    setResult(null);
    setPreview(null);
    setMode("set");
    if (fileRef.current) fileRef.current.value = "";
  };

  const downloadSheet = async (kind) => {
    setSheetBusy(kind);
    setSheetError("");
    try {
      const sheet = await exportInventorySheet();
      if (kind === "csv") downloadCsv(shopSlug(sheet.shop_name) + "-inventory-" + ctDateStamp() + ".csv", inventoryCsvRows(sheet));
      else await downloadInventoryWorkbook(sheet, "inventory");
    } catch (err) {
      setSheetError(err?.message || "Couldn't make the sheet. Try again.");
    } finally {
      setSheetBusy("");
    }
  };

  const handleFile = async (file) => {
    setError("");
    setResult(null);
    if (!file) return;
    setReading(true);
    try {
      const parsed = await readSpreadsheetFile(file);
      if (parsed.body.length < 1) {
        setError("That file doesn't have any data rows.");
        return;
      }
      const header = parsed.header;
      const nextMapping = {};
      for (const [field, aliases] of Object.entries(ALIASES)) {
        const index = header.findIndex((h) => aliases.includes(String(h).toLowerCase().trim()));
        if (index >= 0) nextMapping[field] = String(index);
      }
      setRows({ header, body: parsed.body });
      setFileName(file.name);
      setMapping(nextMapping);
    } catch (err) {
      setError(err?.message || "Couldn't read that file. Try saving it as .xlsx or CSV.");
    } finally {
      setReading(false);
    }
  };

  const costMapped = mapping.cost !== undefined && mapping.cost !== "";

  const built = rows
    ? rows.body.map((cells) => {
        const get = (field) => {
          const index = mapping[field];
          return index === undefined || index === "" ? "" : String(cells[Number(index)] ?? "").trim();
        };
        const quantity = get("quantity");
        const price = get("price");
        const cost = get("cost");
        const row = {
          name: get("name"),
          brand: get("brand"),
          category: get("category") || "Sneakers",
          model: get("model"),
          size: get("size"),
          quantity,
          cost,
          price,
          sku: get("sku"),
          color: get("color"),
          condition: get("condition"),
          description: get("description"),
          visibility: get("visibility"),
        };
        const problems = [];
        if (!row.name) problems.push("missing name");
        if (!row.brand) problems.push("missing brand");
        if (!row.size) problems.push("missing size");
        if (row.quantity === "" || Number.isNaN(Number(row.quantity)) || Number(row.quantity) < 0) problems.push("invalid quantity");
        if (row.price === "" || Number.isNaN(Number(row.price)) || Number(row.price) < 0) problems.push("invalid price");
        if (row.cost !== "" && (Number.isNaN(Number(row.cost)) || Number(row.cost) < 0)) problems.push("invalid cost");
        return { row, problems };
      })
    : [];

  const valid = built.filter((b) => b.problems.length === 0);
  const invalid = built.filter((b) => b.problems.length > 0);
  const missingRequired = REQUIRED.filter((field) => mapping[field] === undefined || mapping[field] === "");

  const payloadOf = () =>
    valid.map(({ row }) => {
      const out = {
        name: row.name,
        brand: row.brand,
        category: row.category,
        model: row.model,
        size: row.size,
        quantity: Number(row.quantity),
        price: Number(row.price),
        sku: row.sku,
        color: row.color,
        condition: row.condition,
        description: row.description,
        visibility: row.visibility,
      };
      // Only send cost when the sheet actually has a cost column.
      if (costMapped) out.cost = row.cost === "" ? 0 : Number(row.cost);
      return out;
    });

  // Smart preview counts: new / updated / unchanged.
  const validKey = rows ? JSON.stringify([mapping, mode, valid.length]) : "";
  useEffect(() => {
    if (!rows || valid.length === 0 || missingRequired.length > 0) {
      setPreview(null);
      return undefined;
    }
    let live = true;
    const timer = setTimeout(async () => {
      try {
        const payload = payloadOf();
        const totals = { added: 0, updated: 0, unchanged: 0, matched: 0 };
        for (let i = 0; i < payload.length; i += CHUNK) {
          const res = await previewInventoryImport({
            data: {
              rows: payload.slice(i, i + CHUNK).map((r) => ({
                name: r.name, brand: r.brand, size: r.size, color: r.color, quantity: r.quantity, price: r.price,
                ...(r.cost !== undefined ? { cost: r.cost } : {}),
              })),
              mode,
            },
          });
          totals.added += res.added;
          totals.updated += res.updated;
          totals.unchanged += res.unchanged;
          totals.matched += res.matched;
        }
        if (live) setPreview(totals);
      } catch {
        if (live) setPreview(null);
      }
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [validKey]);

  const runImport = async () => {
    setImporting(true);
    setError("");
    try {
      const payload = payloadOf();
      const totals = { created: 0, productsCreated: 0, variantsCreated: 0, updated: 0 };
      for (let i = 0; i < payload.length; i += CHUNK) {
        const res = await importInventory({ data: { rows: payload.slice(i, i + CHUNK), mode } });
        totals.created += res.created;
        totals.productsCreated += res.productsCreated;
        totals.variantsCreated += res.variantsCreated;
        totals.updated += res.updated;
      }
      setResult({ ...totals, skipped: invalid.length, mode });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["inventory"] }),
        markStale(queryClient, ["dashboard", "restock-needs"]),
      ]);
    } catch (err) {
      setError(err?.message || "Import failed. Nothing was saved.");
    } finally {
      setImporting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        onOpenChange(value);
        if (!value) setTimeout(reset, 200);
      }}
    >
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">Import stock</DialogTitle>
          <DialogDescription>Download your current inventory, edit it, and upload it back — or upload a new spreadsheet or CSV.</DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="py-6 text-center">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-7 w-7" />
            </div>
            <p className="mt-4 text-lg font-bold">{result.created} rows imported</p>
            {result.productsCreated !== undefined && (
              <p className="mt-1 text-sm text-muted-foreground">
                {result.productsCreated} new color{result.productsCreated === 1 ? "" : "s"} · {result.variantsCreated} size{result.variantsCreated === 1 ? "" : "s"} added
                {result.updated > 0 ? " · " + result.updated + " existing size" + (result.updated === 1 ? "" : "s") + " updated" : ""}
              </p>
            )}
            {result.skipped > 0 && <p className="mt-1 text-sm text-muted-foreground">{result.skipped} rows were skipped because of errors.</p>}
            <button type="button" onClick={() => onOpenChange(false)} className="mt-6 h-11 w-full rounded-full bg-primary text-sm font-semibold text-primary-foreground">
              Done
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {!rows && (
              <div className="rounded-2xl border border-primary/25 bg-primary/5 p-4" data-testid="existing-sheet">
                <div className="flex items-start gap-3">
                  <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold">Fill out from existing inventory</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Download a sheet already filled in with everything you have. Change quantities, add new rows, then upload it back below.
                      {!profile?.canViewFinancials ? " Cost isn't included." : ""}
                    </p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={Boolean(sheetBusy)}
                        onClick={() => downloadSheet("xlsx")}
                        className="inline-flex h-10 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-bold text-primary-foreground disabled:opacity-50"
                      >
                        {sheetBusy === "xlsx" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                        Download current inventory (.xlsx)
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(sheetBusy)}
                        onClick={() => downloadSheet("csv")}
                        className="text-xs font-semibold text-primary underline-offset-2 hover:underline disabled:opacity-50"
                      >
                        or CSV
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => downloadCsv("inventory-blank-template.csv", profile?.canViewFinancials ? TEMPLATE : TEMPLATE.map((r) => r.filter((_, i) => i !== 7)))}
                      className="mt-2 block text-[11px] font-semibold text-muted-foreground underline-offset-2 hover:underline"
                    >
                      Starting from scratch? Download a blank template
                    </button>
                    {sheetError && <p className="mt-2 text-xs font-medium text-red-700">{sheetError}</p>}
                  </div>
                </div>
              </div>
            )}

            {!rows && profile?.isOwner && (
              <MergeSection merging={merging} mergeResult={mergeResult} mergeError={mergeError} onMerge={runMerge} />
            )}

            {!rows && (
              <div>
                <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold">
                  <Upload className="h-3.5 w-3.5" /> Upload a spreadsheet (.xlsx, .xls) or CSV
                </p>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".csv,.xlsx,.xls,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  onChange={(e) => handleFile(e.target.files?.[0])}
                  className="block w-full cursor-pointer rounded-xl border border-dashed border-border bg-white px-4 py-6 text-[16px] text-muted-foreground sm:text-sm file:mr-3 file:rounded-full file:border-0 file:bg-primary/10 file:px-4 file:py-2 file:text-xs file:font-semibold file:text-primary"
                />
                {reading && <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" /> Reading file…</p>}
              </div>
            )}

            {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}

            {rows && (
              <>
                {fileName && <p className="truncate text-xs text-muted-foreground">File: {fileName}</p>}
                <div className="grid gap-2 sm:grid-cols-3">
                  {["name", "brand", "price", "size", "quantity"].map((field) => (
                    <label key={field} className="block">
                      <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {field === "name" ? "style" : field}{REQUIRED.includes(field) ? " *" : ""}
                      </span>
                      <select
                        value={mapping[field] ?? ""}
                        onChange={(e) => setMapping((m) => ({ ...m, [field]: e.target.value }))}
                        className="h-9 w-full rounded-lg border border-border bg-white px-2 text-[16px] outline-none focus:border-primary sm:text-xs"
                      >
                        <option value="">Not mapped</option>
                        {rows.header.map((h, i) => <option key={h + "-" + i} value={String(i)}>{h || "Column " + (i + 1)}</option>)}
                      </select>
                    </label>
                  ))}
                </div>

                <div className="flex items-center justify-between text-sm">
                  <p className="font-semibold">{valid.length} ready · {invalid.length} with errors</p>
                  <p className="text-xs text-muted-foreground">{built.length} rows found</p>
                </div>

                <div className="max-h-64 overflow-auto rounded-xl border border-border">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-muted text-left text-[10px] uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2">Style</th>
                        <th className="px-3 py-2">Brand</th>
                        <th className="px-3 py-2">Size</th>
                        <th className="px-3 py-2">Qty</th>
                        <th className="px-3 py-2">Price</th>
                        <th className="px-3 py-2">Check</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border bg-white">
                      {built.slice(0, 100).map((entry, i) => (
                        <tr key={i} className={entry.problems.length > 0 ? "bg-red-50/60" : ""}>
                          <td className="max-w-[140px] truncate px-3 py-2">{entry.row.name || "—"}</td>
                          <td className="px-3 py-2">{entry.row.brand || "—"}</td>
                          <td className="px-3 py-2">{entry.row.size || "—"}</td>
                          <td className="px-3 py-2">{entry.row.quantity || "—"}</td>
                          <td className="px-3 py-2">{entry.row.price || "—"}</td>
                          <td className="px-3 py-2 text-red-600">{entry.problems.join(", ") || "OK"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {built.length > 100 && <p className="-mt-2 text-[11px] text-muted-foreground">Showing the first 100 rows. All {built.length} rows will be imported.</p>}

                <fieldset className="space-y-2" data-testid="import-mode">
                  <legend className="mb-1 text-xs font-bold">How should the numbers be saved?</legend>
                  {[
                    { value: "set", title: "Update counts to match sheet", hint: "Sets each size to the quantity in the sheet. Never doubles stock. Best for an edited inventory sheet." },
                    { value: "add", title: "Add sheet quantities on top", hint: "Adds the sheet's quantities to what you have now. Best for a new shipment." },
                  ].map((opt) => (
                    <label
                      key={opt.value}
                      className={cn(
                        "flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5",
                        mode === opt.value ? "border-primary bg-primary/5" : "border-border bg-white",
                      )}
                    >
                      <input type="radio" name="import-mode" value={opt.value} checked={mode === opt.value} onChange={() => setMode(opt.value)} className="mt-0.5" />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold">{opt.title}</span>
                        <span className="block text-xs text-muted-foreground">{opt.hint}</span>
                      </span>
                    </label>
                  ))}
                  {preview && (
                    <p className="rounded-xl bg-muted/50 px-3 py-2 text-xs font-semibold" data-testid="import-preview">
                      {preview.added} new · {preview.updated} updated · {preview.unchanged} unchanged
                    </p>
                  )}
                  {!profile?.canViewFinancials && costMapped && (
                    <p className="text-[11px] text-muted-foreground">The Cost column in this file will be ignored. Only the owner can change cost.</p>
                  )}
                </fieldset>

                {profile?.isOwner && (
                  <MergeSection merging={merging} mergeResult={mergeResult} mergeError={mergeError} onMerge={runMerge} />
                )}

                {missingRequired.length > 0 && (
                  <p className="text-xs font-medium text-red-600">Map these columns to continue: {missingRequired.map((f) => (f === "name" ? "style" : f)).join(", ")}.</p>
                )}

                <div className="flex gap-2">
                  <button type="button" onClick={reset} className="h-11 flex-1 rounded-full border border-border bg-white text-sm font-semibold">
                    Choose another file
                  </button>
                  <button
                    type="button"
                    disabled={importing || valid.length === 0 || missingRequired.length > 0}
                    onClick={runImport}
                    className="inline-flex h-11 flex-[2] items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-primary-foreground disabled:opacity-50"
                  >
                    {importing && <Loader2 className="h-4 w-4 animate-spin" />}
                    {importing ? "Importing…" : "Import " + valid.length + " rows"}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function MergeSection({ merging, mergeResult, mergeError, onMerge }) {
  return (
    <div className="rounded-2xl border border-border bg-muted/40 p-4">
      <div className="flex items-start gap-3">
        <Merge className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div className="flex-1">
          <p className="text-sm font-semibold">Already imported and seeing too many colors?</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Groups size rows that were split into separate colors back into one color, and removes duplicate size imports without doubling stock.
          </p>
          <button
            type="button"
            disabled={merging}
            onClick={onMerge}
            className="mt-2.5 inline-flex h-9 items-center gap-2 rounded-full border border-border bg-white px-4 text-xs font-semibold disabled:opacity-50"
          >
            {merging && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {merging ? "Merging…" : "Merge duplicate colors"}
          </button>
          {mergeResult && <p className="mt-2 text-xs font-medium text-emerald-700">{mergeResult}</p>}
          {mergeError && <p className="mt-2 text-xs font-medium text-red-700">{mergeError}</p>}
        </div>
      </div>
    </div>
  );
}
