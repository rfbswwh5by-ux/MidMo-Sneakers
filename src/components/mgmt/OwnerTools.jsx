import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { deleteTrashItem, emptyTrash, listTrash, restoreTrashItem } from "@/lib/server-fns";
import { friendlyError, markStale } from "@/lib/sync";

export function TrashSection() {
  const queryClient = useQueryClient();
  const { data: items = [], isLoading } = useQuery({ queryKey: ["trash"], queryFn: () => listTrash() });
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const run = async (key, fn, done) => {
    setBusy(key);
    setError("");
    try {
      await fn();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["trash"] }),
        queryClient.invalidateQueries({ queryKey: ["inventory"] }),
      ]);
      markStale(queryClient, ["dashboard", "restock-needs"]);
      if (done) toast.success(done);
    } catch (err) {
      setError(friendlyError(err, "Something went wrong."));
    } finally {
      setBusy("");
    }
  };

  return (
    <section className="rounded-2xl border border-border bg-white p-4 sm:p-5" data-testid="trash-section">
      <div className="flex items-center gap-2">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary">
          <Trash2 className="h-4 w-4" />
        </span>
        <h2 className="min-w-0 flex-1 text-sm font-bold">Recently deleted (7 days)</h2>
        {items.length > 0 && (
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => run("empty", () => emptyTrash(), "Trash emptied")}
            className="h-9 shrink-0 rounded-full border border-border px-3 text-xs font-semibold text-muted-foreground"
          >
            Empty trash
          </button>
        )}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
        Deleted items stay here for 7 days, so an accidental delete can be undone.
      </p>
      {error && <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
      {isLoading ? (
        <div className="mt-3 h-12 animate-pulse rounded-xl bg-muted" />
      ) : items.length === 0 ? (
        <p className="mt-3 rounded-xl bg-muted/40 px-3.5 py-2.5 text-xs text-muted-foreground">Trash is empty.</p>
      ) : (
        <ul className="mt-3 divide-y divide-border rounded-xl border border-border">
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5" data-testid="trash-item">
              <div className="min-w-0 flex-1 basis-40">
                <p className="break-words text-sm font-semibold">{item.name}</p>
                <p className="text-[11px] text-muted-foreground">
                  {[item.brand, item.color].filter(Boolean).join(" · ")}
                  {item.brand || item.color ? " · " : ""}
                  {item.sizes} size{item.sizes === 1 ? "" : "s"} · {item.days_left} day{item.days_left === 1 ? "" : "s"} left
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => run(item.id, () => restoreTrashItem({ data: { id: item.id } }), "Restored")}
                className="h-9 rounded-full bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-60"
              >
                Restore
              </button>
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => run(item.id, () => deleteTrashItem({ data: { id: item.id } }), "Deleted forever")}
                className="h-9 rounded-full border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 disabled:opacity-60"
              >
                Delete forever
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
