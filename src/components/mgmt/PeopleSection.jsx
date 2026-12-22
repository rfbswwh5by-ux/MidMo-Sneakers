import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { friendlyError } from "@/lib/sync";
import { Crown, KeyRound, Loader2, Trash2, UserPlus, Users } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import ConfirmDialog from "@/components/mgmt/ConfirmDialog";
import { useAccess } from "@/lib/access";
import { changePasscode, getPeople, removePerson, savePerson, transferOwnership } from "@/lib/access-fns";
import { ROLE_LABELS } from "@/lib/staff";
import { initials } from "@/lib/format";

const inputClass =
  "h-11 w-full rounded-xl border border-border bg-white px-3.5 text-[16px] sm:text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15";

const onlyDigits = (value) => value.replace(/[^0-9]/g, "");

export default function PeopleSection() {
  const { person, profile, checking, refresh } = useAccess();
  const queryClient = useQueryClient();
  const { data: people = [], isLoading } = useQuery({ queryKey: ["people"], queryFn: () => getPeople(), enabled: Boolean(person && profile?.canManageTeam) });
  const [name, setName] = useState("");
  const [passcode, setPasscode] = useState("");
  const [reports, setReports] = useState(false);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState(null);
  const [changing, setChanging] = useState(null);
  const [newCode, setNewCode] = useState("");
  const [transferring, setTransferring] = useState(null);

  const transfer = async () => {
    if (!transferring) return;
    setBusy("transfer");
    setError("");
    setMessage("");
    try {
      const res = await transferOwnership({ data: { id: transferring.id } });
      await queryClient.invalidateQueries({ queryKey: ["people"] });
      setTransferring(null);
      setMessage(`${res.name || "They"} is now the owner. You're a partner now.`);
      await refresh();
    } catch (err) {
      setError(friendlyError(err, "Could not transfer ownership."));
      setTransferring(null);
    } finally {
      setBusy("");
    }
  };

  const add = async (e) => {
    e.preventDefault();
    setError("");
    setMessage("");
    if (!name.trim()) return setError("Put in their name.");
    if (!/^\d{6,}$/.test(passcode)) return setError("The password needs at least 6 numbers.");

    setBusy("add");
    try {
      await savePerson({ data: { name: name.trim(), passcode, can_view_reports: reports } });
      queryClient.invalidateQueries({ queryKey: ["people"] });
      setName("");
      setPasscode("");
      setReports(false);
      setMessage("Added. Give them the password you just set.");
    } catch (err) {
      setError(friendlyError(err, "Could not add that person."));
    } finally {
      setBusy("");
    }
  };

  const change = async () => {
    setError("");
    if (!/^\d{6,}$/.test(newCode)) return setError("The password needs at least 6 numbers.");
    setBusy("change");
    try {
      await changePasscode({ data: { id: changing.id, passcode: newCode } });
      queryClient.invalidateQueries({ queryKey: ["people"] });
      setMessage(`Password changed for ${changing.name}.`);
      setChanging(null);
      setNewCode("");
    } catch (err) {
      setError(friendlyError(err, "Could not change that password."));
    } finally {
      setBusy("");
    }
  };

  const remove = async () => {
    setBusy("remove");
    setError("");
    try {
      await removePerson({ data: { id: removing.id } });
      queryClient.invalidateQueries({ queryKey: ["people"] });
      setRemoving(null);
    } catch (err) {
      setError(friendlyError(err, "Could not remove that person."));
      setRemoving(null);
    } finally {
      setBusy("");
    }
  };

  return (
    <section className="mt-3 rounded-2xl border border-border bg-white p-4 sm:p-5">
      <div className="flex items-center gap-2">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary">
          <Users className="h-4 w-4" />
        </span>
        <h2 className="text-sm font-bold">People with access</h2>
      </div>

      {isLoading ? (
        <div className="mt-4 space-y-2">
          {[0, 1].map((i) => (
            <div key={i} className="h-14 animate-pulse rounded-xl bg-muted" />
          ))}
        </div>
      ) : (
        <ul className="mt-3 divide-y divide-border rounded-xl border border-border">
          {people.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-x-2.5 gap-y-2 px-3 py-2.5">
              <div className="flex min-w-[140px] flex-1 items-center gap-2.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                  {initials(item.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{item.name}</p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {ROLE_LABELS[item.role] || "Partner"}
                    {item.can_view_reports ? " · sees reports" : ""}
                  </p>
                </div>
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-1">
                <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-[11px] font-semibold text-muted-foreground">
                  {item.has_password ? "Password set" : "No password"}
                </span>
                {profile.canManageTeam && (
                  <>
                    {item.role !== "owner" && item.id !== person?.id && (
                      <button
                        type="button"
                        onClick={() => {
                          setTransferring(item);
                          setError("");
                          setMessage("");
                        }}
                        className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-primary"
                        aria-label={`Make ${item.name} the owner`}
                      >
                        <Crown className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setChanging(item);
                        setNewCode("");
                        setError("");
                      }}
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-primary"
                      aria-label={`Change password for ${item.name}`}
                    >
                      <KeyRound className="h-4 w-4" />
                    </button>
                    {item.id !== person?.id && (
                      <button
                        type="button"
                        onClick={() => setRemoving(item)}
                        className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-red-600"
                        aria-label={`Remove ${item.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {profile.canManageTeam && !isLoading && people.length > 1 && (
        <p className="mt-2 text-[11px] text-muted-foreground">
          Tap the crown next to someone to make them the owner.
        </p>
      )}

      {error && <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
      {message && <p className="mt-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">{message}</p>}

      {profile.canManageTeam ? (
        <form onSubmit={add} className="mt-4">
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold">Add someone</span>
            <input
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setMessage("");
                setError("");
              }}
              placeholder="Their name"
              className={inputClass}
            />
          </label>

          <label className="mt-3 block">
            <span className="mb-1.5 block text-xs font-semibold">Password you give them</span>
            <input
              value={passcode}
              onChange={(e) => {
                setPasscode(onlyDigits(e.target.value));
                setMessage("");
                setError("");
              }}
              inputMode="numeric"
              placeholder="At least 6 numbers"
              className={`${inputClass} tracking-[0.2em]`}
            />
          </label>

          <label className="mt-3 flex items-center gap-2.5 text-xs font-medium">
            <input
              type="checkbox"
              checked={reports}
              onChange={(e) => setReports(e.target.checked)}
              className="h-4 w-4 rounded border-border accent-primary"
            />
            Let them see reports (revenue and profit)
          </label>

          <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
            They open the app, type this password, and they're in. Passwords are stored scrambled, so nobody can read them
            back: use the key button to set a new one.
          </p>

          <button
            type="submit"
            disabled={busy === "add"}
            className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-primary-foreground disabled:opacity-60"
          >
            {busy === "add" ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
            {busy === "add" ? "Saving…" : "Add person"}
          </button>
        </form>
      ) : checking || isLoading ? null : (
        <p className="mt-3 text-[11px] text-muted-foreground">Only the owner can add or remove people.</p>
      )}

      <Dialog open={Boolean(changing)} onOpenChange={(open) => !open && setChanging(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold">New password</DialogTitle>
            <DialogDescription>
              Set a new password for {changing?.name}. Their old one stops working right away.
            </DialogDescription>
          </DialogHeader>
          <input
            value={newCode}
            onChange={(e) => {
              setNewCode(onlyDigits(e.target.value));
              setError("");
            }}
            inputMode="numeric"
            placeholder="At least 6 numbers"
            className={`${inputClass} tracking-[0.2em]`}
          />
          {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
          <button
            type="button"
            onClick={change}
            disabled={busy === "change"}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-primary-foreground disabled:opacity-60"
          >
            {busy === "change" && <Loader2 className="h-4 w-4 animate-spin" />}
            Save new password
          </button>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Remove this person?"
        description={`${removing?.name || "They"} won't be able to open the app anymore.`}
        confirmLabel="Remove"
        tone="danger"
        busy={busy === "remove"}
        onConfirm={remove}
      />

      <ConfirmDialog
        open={Boolean(transferring)}
        onOpenChange={(open) => !open && setTransferring(null)}
        title={`Make ${transferring?.name || "this person"} the owner?`}
        description={`${transferring?.name || "They"} gets full access to settings, people and reports. You become a partner and lose owner-only controls. You can't undo this yourself.`}
        confirmLabel="Transfer ownership"
        busy={busy === "transfer"}
        onConfirm={transfer}
      />
    </section>
  );
}