import { useEffect, useState } from "react";
import { KeyRound, Loader2, Lock } from "lucide-react";
import { LOGO_URL } from "@/lib/format";
import { useAccess } from "@/lib/access";
import { getAccessState, recoverOwner, setupOwner, unlockWithPasscode } from "@/lib/access-fns";

const inputClass =
  "h-14 w-full rounded-2xl border border-border bg-white px-4 text-center text-2xl font-bold tracking-[0.4em] outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15";
const fieldClass =
  "h-11 w-full rounded-xl border border-border bg-white px-3.5 text-[16px] sm:text-sm outline-none focus:border-primary";

export default function LockScreen() {
  const { unlock } = useAccess();
  const [state, setState] = useState(null);
  const [mode, setMode] = useState("unlock"); // unlock | recover
  const [name, setName] = useState("");
  const [setupKey, setSetupKey] = useState("");
  const [passcode, setPasscode] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    getAccessState()
      .then(setState)
      .catch(() => setState({ hasPeople: true }));
  }, []);

  // Branding is locked to MidMo Sneakers.
  const brandName = "MidMo Sneakers";

  useEffect(() => {
    if (typeof document !== "undefined" && brandName) {
      document.title = brandName;
    }
  }, [brandName]);

  const onlyDigits = (value) => value.replace(/[^0-9]/g, "");

  // A rate limit is never the visitor's password being wrong.
  const reasonFor = (err) => {
    const status = err?.status ?? err?.response?.status;
    const text = String(err?.message || "");
    if (/too many wrong tries/i.test(text)) return text;
    if (status === 429 || /too many|rate limit/i.test(text)) {
      return "Too many tries at once. Wait a minute, then try again.";
    }
    return text || "That password isn't right.";
  };

  const checkNewPassword = () => {
    if (passcode.length < 6) {
      setError("The password needs at least 6 numbers.");
      return false;
    }
    if (passcode !== confirm) {
      setError("Those two passwords don't match.");
      return false;
    }
    return true;
  };

  const setup = async (e) => {
    e.preventDefault();
    setError("");
    if (!name.trim()) return setError("Put in your name.");
    if (!setupKey.trim()) return setError("Enter the setup key.");
    if (!checkNewPassword()) return undefined;

    setBusy(true);
    try {
      const res = await setupOwner({ data: { name: name.trim(), passcode, setup_key: setupKey.trim() } });
      unlock(null, res.person, res.auto_lock_seconds);
    } catch (err) {
      setError(reasonFor(err) || "Could not set that up.");
      setBusy(false);
    }
    return undefined;
  };

  const recover = async (e) => {
    e.preventDefault();
    setError("");
    if (!setupKey.trim()) return setError("Enter the setup key.");
    if (!checkNewPassword()) return undefined;

    setBusy(true);
    try {
      const res = await recoverOwner({ data: { setup_key: setupKey.trim(), passcode } });
      unlock(null, res.person, res.auto_lock_seconds);
    } catch (err) {
      setError(reasonFor(err));
      setBusy(false);
    }
    return undefined;
  };

  const open = async (e) => {
    e.preventDefault();
    setError("");
    if (passcode.length < 6) return setError("The password needs at least 6 numbers.");

    setBusy(true);
    try {
      const res = await unlockWithPasscode({ data: { passcode } });
      unlock(null, res.person, res.auto_lock_seconds);
    } catch (err) {
      setError(reasonFor(err));
      setBusy(false);
    }
    return undefined;
  };

  const switchMode = (next) => {
    setMode(next);
    setSetupKey("");
    setPasscode("");
    setConfirm("");
    setError("");
  };

  return (
    <div className="grid min-h-[100dvh] place-items-center bg-muted/30 px-4">
      <div className="w-full max-w-sm rounded-3xl border border-border bg-white p-7 shadow-sm">
        <div className="flex flex-col items-center text-center">
          <img src={LOGO_URL} alt={brandName} className="h-10 w-auto object-contain" data-testid="lockscreen-logo" />
          <p className="mt-3 text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">Buy. Sell. Trade.</p>
        </div>

        {!state ? (
          <div className="grid place-items-center py-10 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : !state.hasPeople ? (
          <form onSubmit={setup} className="mt-6 space-y-3">
            <div className="flex items-center gap-2">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary">
                <KeyRound className="h-4 w-4" />
              </span>
              <h1 className="text-base font-bold">Set your owner password</h1>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              This is the first time the app is opening. Enter the setup key, then create your name and a password of at
              least 6 numbers. You'll hand out passwords to everyone else from Settings.
            </p>
            {state.setupKeyConfigured === false && (
              <p className="rounded-xl bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800">
                No setup key is configured yet. Add ADMIN_SETUP_KEY in the hosting environment variables and redeploy.
              </p>
            )}
            <input
              value={setupKey}
              onChange={(e) => setSetupKey(e.target.value)}
              type="password"
              autoComplete="off"
              placeholder="Setup key"
              aria-label="Setup key"
              className={fieldClass}
            />
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
              className={fieldClass}
            />
            <input
              value={passcode}
              onChange={(e) => setPasscode(onlyDigits(e.target.value))}
              inputMode="numeric"
              placeholder="Password (6+ numbers)"
              className={`${fieldClass} tracking-[0.2em]`}
            />
            <input
              value={confirm}
              onChange={(e) => setConfirm(onlyDigits(e.target.value))}
              inputMode="numeric"
              placeholder="Type it again"
              className={`${fieldClass} tracking-[0.2em]`}
            />
            {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
            <button
              type="submit"
              disabled={busy}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-primary-foreground disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
              {busy ? "Saving…" : "Save and open"}
            </button>
          </form>
        ) : mode === "recover" ? (
          <form onSubmit={recover} className="mt-6 space-y-3">
            <div className="flex items-center gap-2">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary">
                <KeyRound className="h-4 w-4" />
              </span>
              <h1 className="text-base font-bold">Reset the owner password</h1>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Enter the setup key, then choose a new owner password of at least 6 numbers. Everyone is signed out.
            </p>
            <input
              value={setupKey}
              onChange={(e) => setSetupKey(e.target.value)}
              type="password"
              autoComplete="off"
              placeholder="Setup key"
              aria-label="Setup key"
              className={fieldClass}
            />
            <input
              value={passcode}
              onChange={(e) => setPasscode(onlyDigits(e.target.value))}
              inputMode="numeric"
              placeholder="New password (6+ numbers)"
              className={`${fieldClass} tracking-[0.2em]`}
            />
            <input
              value={confirm}
              onChange={(e) => setConfirm(onlyDigits(e.target.value))}
              inputMode="numeric"
              placeholder="Type it again"
              className={`${fieldClass} tracking-[0.2em]`}
            />
            {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
            <button
              type="submit"
              disabled={busy}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-primary-foreground disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
              {busy ? "Saving…" : "Save new password"}
            </button>
            <button
              type="button"
              onClick={() => switchMode("unlock")}
              className="w-full text-center text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              Back to password
            </button>
          </form>
        ) : (
          <form onSubmit={open} className="mt-6 space-y-3">
            <h1 className="text-center text-base font-bold">Enter your password</h1>
            <p className="text-center text-xs text-muted-foreground">Everyone has their own password from the owner.</p>
            <input
              value={passcode}
              onChange={(e) => {
                setPasscode(onlyDigits(e.target.value));
                setError("");
              }}
              inputMode="numeric"
              autoFocus
              placeholder="••••••"
              className={inputClass}
            />
            {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-center text-sm font-medium text-red-700">{error}</p>}
            <button
              type="submit"
              disabled={busy}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-primary-foreground disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
              {busy ? "Checking…" : "Unlock"}
            </button>
            <button
              type="button"
              onClick={() => switchMode("recover")}
              className="w-full text-center text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              Owner forgot the password?
            </button>
            <p className="pt-1 text-center text-[11px] text-muted-foreground">Locks automatically whenever you close the app.</p>
          </form>
        )}
      </div>
    </div>
  );
}
