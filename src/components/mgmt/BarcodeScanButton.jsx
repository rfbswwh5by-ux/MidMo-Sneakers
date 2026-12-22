import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Camera, ScanBarcode, Search, X } from "lucide-react";
import { fetchInventory } from "@/lib/db";
import { cn } from "@/lib/utils";

const norm = (v) => String(v ?? "").trim().toLowerCase();

// Finds the product/variant whose SKU (or product code) matches the scanned code.
export function findBySku(code, products = [], variants = []) {
  const key = norm(code);
  if (!key) return null;
  const byId = new Map(products.map((p) => [p.id, p]));
  const variant = variants.find((v) => norm(v.sku) === key && byId.has(v.product_id));
  if (variant) return { product: byId.get(variant.product_id), variant };
  const product = products.find((p) => norm(p.sku) === key);
  if (product) return { product, variant: null };
  return null;
}

// Scan a barcode / SKU with the phone camera (native BarcodeDetector) or type
// it in. Opens the matching style in Manage style, or hands the code back to
// the page (Receive delivery) so it can filter to that item.
export default function BarcodeScanButton({ onMatch, label = "Scan", className, iconOnly = false }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const { data } = useQuery({ queryKey: ["inventory"], queryFn: fetchInventory, enabled: open });
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [miss, setMiss] = useState("");
  const [cameraOn, setCameraOn] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const supported = typeof window !== "undefined" && "BarcodeDetector" in window;

  const stopCamera = () => {
    clearTimeout(timerRef.current);
    timerRef.current = null;
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOn(false);
  };

  useEffect(() => () => stopCamera(), []);

  const close = () => {
    stopCamera();
    setOpen(false);
    setCode("");
    setMessage("");
    setMiss("");
  };

  const lookup = (raw) => {
    const value = String(raw ?? "").trim();
    if (!value) return;
    const hit = findBySku(value, data?.products ?? [], data?.variants ?? []);
    if (!hit) {
      setMiss(value);
      setMessage("");
      return;
    }
    stopCamera();
    setOpen(false);
    setCode("");
    setMiss("");
    if (onMatch) onMatch(hit, value);
    else navigate({ to: "/inventory/style", search: { id: hit.product.id } });
  };

  const startCamera = async () => {
    setMessage("");
    if (!supported) {
      setMessage("This browser can't scan with the camera. Type the SKU below instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      streamRef.current = stream;
      setCameraOn(true);
      await new Promise((r) => setTimeout(r, 50));
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      const detector = new window.BarcodeDetector();
      const tick = async () => {
        if (!streamRef.current || !videoRef.current) return;
        try {
          const codes = await detector.detect(videoRef.current);
          if (codes?.length && codes[0].rawValue) {
            setCode(codes[0].rawValue);
            lookup(codes[0].rawValue);
            return;
          }
        } catch {
          // Keep trying until the camera is closed.
        }
        timerRef.current = setTimeout(tick, 350);
      };
      tick();
    } catch {
      stopCamera();
      setMessage("Couldn't open the camera. Allow camera access, or type the SKU below.");
    }
  };

  const suggestions = useMemo(() => {
    if (!miss) return [];
    const q = norm(miss);
    return (data?.products ?? [])
      .filter((p) => [p.name, p.brand, p.sku, p.color].some((v) => norm(v).includes(q)))
      .slice(0, 4);
  }, [miss, data]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Scan barcode or SKU"
        data-testid="scan-open"
        className={cn(
          iconOnly
            ? "grid h-10 w-10 place-items-center rounded-full border border-border bg-white"
            : "inline-flex h-10 items-center gap-1.5 rounded-full border border-border bg-white px-3.5 text-xs font-semibold",
          className,
        )}
      >
        <ScanBarcode className="h-4 w-4" />
        {!iconOnly && label}
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Scan barcode or SKU" data-testid="scan-dialog">
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-4 sm:rounded-3xl sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold">Scan barcode / SKU</h2>
              <button type="button" onClick={close} aria-label="Close scanner" data-testid="scan-close" className="grid h-10 w-10 place-items-center rounded-full border border-border">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 overflow-hidden rounded-2xl bg-black/90">
              <video ref={videoRef} playsInline muted className={cn("aspect-[4/3] w-full object-cover", !cameraOn && "hidden")} />
              {!cameraOn && (
                <div className="grid aspect-[4/3] w-full place-items-center px-6 text-center text-xs text-white/80">
                  {supported
                    ? "Tap \"Start camera\" and point at the barcode."
                    : "Camera scanning isn't available in this browser (for example older iPhone Safari). Type or paste the SKU below."}
                </div>
              )}
            </div>
            {supported && !cameraOn && (
              <button type="button" onClick={startCamera} className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-primary-foreground">
                <Camera className="h-4 w-4" /> Start camera
              </button>
            )}
            {cameraOn && (
              <button type="button" onClick={stopCamera} className="mt-3 inline-flex h-11 w-full items-center justify-center rounded-full border border-border text-sm font-semibold">
                Stop camera
              </button>
            )}

            <form
              className="mt-3 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                lookup(code);
              }}
            >
              <input
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  setMiss("");
                }}
                placeholder="Type or paste SKU"
                aria-label="SKU or barcode"
                data-testid="scan-input"
                autoCapitalize="off"
                autoCorrect="off"
                className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-white px-3.5 text-[16px] outline-none focus:border-primary"
              />
              <button type="submit" data-testid="scan-find" className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-bold text-primary-foreground">
                <Search className="h-4 w-4" /> Find
              </button>
            </form>

            {message && <p className="mt-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800">{message}</p>}
            {miss && (
              <div className="mt-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900" data-testid="scan-miss">
                <p className="font-semibold">No item matches SKU {miss}.</p>
                {suggestions.length > 0 ? (
                  <ul className="mt-2 space-y-1">
                    {suggestions.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => {
                            stopCamera();
                            setOpen(false);
                            if (onMatch) onMatch({ product: p, variant: null }, p.name);
                            else navigate({ to: "/inventory/style", search: { id: p.id } });
                          }}
                          className="w-full truncate rounded-lg bg-white px-2.5 py-2 text-left text-xs font-semibold text-foreground"
                        >
                          {[p.name, p.color].filter(Boolean).join(" · ")}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1">Check the code, or search by name on the Inventory page.</p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
