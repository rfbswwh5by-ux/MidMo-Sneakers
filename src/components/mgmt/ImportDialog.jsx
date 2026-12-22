import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Download, FileSpreadsheet, Loader2, Merge } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAccess } from "@/lib/access";
import { downloadCsv, parseCsv } from "@/lib/db";
import { importInventory, mergeDuplicateColorways } from "@/lib/server-fns";
import { markStale } from "@/lib/sync";

const TEMPLATE = [
  ["name", "brand", "category", "model", "size", "quantity", "cost", "price", "sku", "color", "condition", "visibility"],
  ["Air Jordan 1 High OG", "Nike", "Sneakers", "Chicago Lost & Found", "10", "1", "240", "320", "AJ1-LF-10", "Red / White", "Like New", "public"],
  ["MidMo Logo Tee", "MidMo", "Clothing", "", "L", "3", "8", "28", "TEE-L", "Black", "New", "public"],
];

const ALIASES = {
  name: ["name", "product", "product name", "title", "item"],
  brand: ["brand", "make"],
  category: ["category", "type"],
  model: ["model"],
  size: ["size", "sizes", "variant"],
  quantity: ["quantity", "qty", "stock", "count", "on hand"],
  cost: ["cost", "cost per unit", "unit cost", "buy price"],
  price: ["price", "selling price", "retail", "sale price"],
  sku: ["sku", "code"],
  color: ["color", "colour"],
  condition: ["condition"],
  description: ["description", "notes"],
  visibility: ["visibility", "public", "visible"],
};

const REQUIRED = ["name", "brand", "price", "size", "quantity"];

export default function ImportDialog({ open, onOpenChange }) {
  const queryClient = useQueryClient();
  const fileRef = useRef(null);
  const [rows, setRows] = useState(null);
  const [mapping, setMapping] = useState({});
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState(null);
  const { profile } = useAccess();
  const [merging, setMerging] = useState(false);
  const [mergeResult, setMergeResult] = useState("");
  const [mergeError, setMergeError] = useState("");

  const runMerge = async () => {
    setMerging(true);
    setMergeError("");
    setMergeResult("");
    try {
      const res = await mergeDuplicateColorways();
      setMergeResult(
        res.removedProducts > 0 || res.removedVariants > 0
          ? `Merged ${res.mergedProducts} colorway${res.mergedProducts === 1 ? "" : "s"}: removed ${res.removedProducts} duplicate colorways and ${res.removedVariants} duplicate sizes. You now have ${res.totalColorways} colorways.`
          : `No duplicate colorways found. You have ${res.totalColorways} colorways.`,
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
    setMapping({});
    setError("");
    setResult(null);
    if (fileRef.current) fileRef.current.value = "";
  };

  const handleFile = async (file) => {
    setError("");
    setResult(null);
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".csv")) {
      setError("Upload a CSV file. Save your spreadsheet as CSV first.");
      return;
    }
    const text = await file.text();
    const parsed = parseCsv(text);
    if (parsed.length < 2) {
      setError("That file doesn't have any data rows.");
      return;
    }
    const header = parsed[0];
    const nextMapping = {};
    for (const [field, aliases] of Object.entries(ALIASES)) {
      const index = header.findIndex((h) => aliases.includes(String(h).toLowerCase().trim()));
      if (index >= 0) nextMapping[field] = String(index);
    }
    setRows({ header, body: parsed.slice(1) });
    setMapping(nextMapping);
  };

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

  const runImport = async () => {
    setImporting(true);
    setError("");
    try {
      const payload = valid.map(({ row }) => ({
        name: row.name,
        brand: row.brand,
        category: row.category,
        model: row.model,
        size: row.size,
        quantity: Number(row.quantity),
        cost: row.cost === "" ? 0 : Number(row.cost),
        price: Number(row.price),
        sku: row.sku,
        color: row.color,
        condition: row.condition,
        description: row.description,
        visibility: row.visibility,
      }));
      const res = await importInventory({ data: { rows: payload } });
      setResult({ ...res, skipped: invalid.length });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["inventory"] }),
        markStale(queryClient, ["dashboard"]),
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
          <DialogTitle className="text-xl font-bold">Import inventory</DialogTitle>
          <DialogDescription>Upload a CSV, check the preview, then confirm. Nothing is saved until you confirm.</DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="py-6 text-center">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-7 w-7" />
            </div>
            <p className="mt-4 text-lg font-bold">{result.created} rows imported</p>
            {result.productsCreated !== undefined && (
              <p className="mt-1 text-sm text-muted-foreground">
                {result.productsCreated} new colorway{result.productsCreated === 1 ? "" : "s"} · {result.variantsCreated} size{result.variantsCreated === 1 ? "" : "s"} added
                {result.updated > 0 ? ` · ${result.updated} existing size${result.updated === 1 ? "" : "s"} updated` : ""}
              </p>
            )}
            {result.skipped > 0 && <p className="mt-1 text-sm text-muted-foreground">{result.skipped} rows were skipped because of errors.</p>}
            <button type="button" onClick={() => onOpenChange(false)} className="mt-6 h-11 w-full rounded-full bg-primary text-sm font-semibold text-primary-foreground">
              Done
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-2xl border border-border bg-muted/40 p-4">
              <div className="flex items-start gap-3">
                <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                <div className="flex-1">
                  <p className="text-sm font-semibold">Use the template to get the columns right</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">name, brand, size, quantity and price are required. Everything else is optional.</p>
                  <button
                    type="button"
                    onClick={() => downloadCsv("midmo-inventory-template.csv", TEMPLATE)}
                    className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
                  >
                    <Download className="h-3.5 w-3.5" /> Download template
                  </button>
                </div>
              </div>
            </div>

            {!rows && profile?.isOwner && (
              <MergeSection merging={merging} mergeResult={mergeResult} mergeError={mergeError} onMerge={runMerge} />
            )}

            <div>
              <input
                ref={fileRef}
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => handleFile(e.target.files?.[0])}
                className="block w-full cursor-pointer rounded-xl border border-dashed border-border bg-white px-4 py-6 text-[16px] text-muted-foreground sm:text-sm file:mr-3 file:rounded-full file:border-0 file:bg-primary/10 file:px-4 file:py-2 file:text-xs file:font-semibold file:text-primary"
              />
            </div>

            {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}

            {rows && (
              <>
                <div className="grid gap-2 sm:grid-cols-3">
                  {["name", "brand", "price", "size", "quantity"].map((field) => (
                    <label key={field} className="block">
                      <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {field}{REQUIRED.includes(field) ? " *" : ""}
                      </span>
                      <select
                        value={mapping[field] ?? ""}
                        onChange={(e) => setMapping((m) => ({ ...m, [field]: e.target.value }))}
                        className="h-9 w-full rounded-lg border border-border bg-white px-2 text-[16px] outline-none focus:border-primary sm:text-xs"
                      >
                        <option value="">Not mapped</option>
                        {rows.header.map((h, i) => <option key={`${h}-${i}`} value={String(i)}>{h || `Column ${i + 1}`}</option>)}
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
                        <th className="px-3 py-2">Name</th>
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

                {profile?.isOwner && (
                  <MergeSection merging={merging} mergeResult={mergeResult} mergeError={mergeError} onMerge={runMerge} />
                )}

                {missingRequired.length > 0 && (
                  <p className="text-xs font-medium text-red-600">Map these columns to continue: {missingRequired.join(", ")}.</p>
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
                    {importing ? "Importing…" : `Import ${valid.length} products`}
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
          <p className="text-sm font-semibold">Already imported and seeing too many colorways?</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Groups size rows that were split into separate colorways back into one colorway, and removes duplicate size imports without doubling stock.
          </p>
          <button
            type="button"
            disabled={merging}
            onClick={onMerge}
            className="mt-2.5 inline-flex h-9 items-center gap-2 rounded-full border border-border bg-white px-4 text-xs font-semibold disabled:opacity-50"
          >
            {merging && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {merging ? "Merging…" : "Merge duplicate colorways"}
          </button>
          {mergeResult && <p className="mt-2 text-xs font-medium text-emerald-700">{mergeResult}</p>}
          {mergeError && <p className="mt-2 text-xs font-medium text-red-700">{mergeError}</p>}
        </div>
      </div>
    </div>
  );
}
