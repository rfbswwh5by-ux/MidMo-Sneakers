import { Image } from "@/components/ui/image";
import { ImagePlus, Loader2, X } from "lucide-react";

const inputClass =
  "h-11 w-full rounded-xl border border-border bg-white px-3.5 text-[16px] sm:text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15";

const CONDITIONS = ["New", "Like New", "Excellent", "Good", "Fair"];

// Everything that isn't needed to add stock fast, kept out of the way.
export default function ProductMoreDetails({ form, set, setForm, upload, uploading, fileRef }) {
  return (
    <div className="space-y-3.5">
      <div>
        <p className="mb-1.5 text-xs font-semibold">Photos</p>
        <div className="flex gap-2.5 overflow-x-auto pb-1">
          {form.images.map((src) => (
            <div key={src} className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-border">
              <Image src={src} alt="" className="h-full w-full object-cover" />
              <button
                type="button"
                onClick={() => setForm((f) => ({ ...f, images: f.images.filter((i) => i !== src) }))}
                className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-black/60 text-white"
                aria-label="Remove photo"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="grid h-20 w-20 shrink-0 place-items-center rounded-xl border border-dashed border-border bg-muted/40 text-muted-foreground transition hover:border-primary hover:text-primary"
          >
            {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <ImagePlus className="h-5 w-5" />}
          </button>
        </div>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => upload(e.target.files)} />
        <p className="mt-1.5 text-[11px] text-muted-foreground">First photo is the main one. Stored publicly — anyone with the link can open them.</p>
      </div>

      <div className="grid gap-3.5 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold">Model</span>
          <input value={form.model} onChange={set("model")} className={inputClass} placeholder="Chicago Lost & Found" />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold">Condition</span>
          <select value={form.condition} onChange={set("condition")} className={inputClass}>
            <option value="">Not specified</option>
            {CONDITIONS.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid gap-3.5 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold">SKU</span>
          <input value={form.sku} onChange={set("sku")} className={inputClass} placeholder="Optional" />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold">Supplier</span>
          <input value={form.supplier} onChange={set("supplier")} className={inputClass} placeholder="Optional" />
        </label>
      </div>

      <label className="block">
        <span className="mb-1.5 block text-xs font-semibold">Description</span>
        <textarea
          value={form.description}
          onChange={set("description")}
          rows={3}
          className={`${inputClass} h-auto py-2.5`}
          placeholder="Fit, condition notes, anything worth remembering."
        />
      </label>

      <label className="block">
        <span className="mb-1.5 block text-xs font-semibold">Low stock threshold</span>
        <input
          value={form.low_stock_threshold}
          onChange={set("low_stock_threshold")}
          inputMode="numeric"
          className={inputClass}
          placeholder="Uses the default from settings"
        />
      </label>

      <label className="block">
        <span className="mb-1.5 block text-xs font-semibold">Internal notes</span>
        <textarea
          value={form.internal_notes}
          onChange={set("internal_notes")}
          rows={2}
          className={`${inputClass} h-auto py-2.5`}
          placeholder="Where it came from, flaws, anything private."
        />
      </label>
    </div>
  );
}