import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Camera, ImagePlus, ScanBarcode, Search, X } from "lucide-react";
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

// The barcode decoder (@zxing/browser + @zxing/library) is loaded only in the
// browser, and only when the scanner is opened, so server rendering never sees
// it and the first page load stays fast. ZXing reads the camera frames in plain
// JavaScript, so live scanning works on iPhone Safari and Home Screen apps
// (which don't have the browser's built-in BarcodeDetector), Android and desktop.
let decoderPromise = null;
function loadDecoder() {
  if (!decoderPromise) {
    decoderPromise = Promise.all([import("@zxing/browser"), import("@zxing/library")])
      .then(([{ BrowserMultiFormatReader }, lib]) => {
        const { BarcodeFormat, DecodeHintType } = lib;
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.QR_CODE,
          BarcodeFormat.UPC_A,
          BarcodeFormat.UPC_E,
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.CODE_128,
          BarcodeFormat.CODE_39,
          BarcodeFormat.CODE_93,
          BarcodeFormat.ITF,
          BarcodeFormat.CODABAR,
          BarcodeFormat.DATA_MATRIX,
        ]);
        hints.set(DecodeHintType.TRY_HARDER, true);
        return { BrowserMultiFormatReader, hints };
      })
      .catch((err) => {
        decoderPromise = null;
        throw err;
      });
  }
  return decoderPromise;
}

const MSG_BLOCKED =
  "Camera permission was blocked. Allow Camera access in Safari Settings and tap Try again, or type the SKU below.";
const MSG_NO_CAMERA = "No camera found on this device. Type the SKU below instead.";
const MSG_HTTPS = "Camera scanning requires HTTPS. Type the SKU below instead.";
const MSG_BUSY = "The camera couldn't start. Close other apps using the camera and tap Try again, or type the SKU below.";

function stopStream(stream) {
  if (!stream) return;
  try {
    for (const track of stream.getTracks()) track.stop();
  } catch {
    // Already stopped.
  }
}

// Scan a barcode / SKU with the phone camera (ZXing decoder on the live camera
// feed) or a photo of the label, or type it in. Opens the matching style in
// Manage style, or hands the code back to the page (Receive delivery) so it can
// filter to that item.
// mode="fill": used while adding inventory. Any scanned (or typed) code is handed
// back through onScanCode(code) so the page can put it in its SKU field, even
// when no item has that SKU yet. The default mode keeps the original
// "find the item" behavior used on Inventory and Receive delivery.
export default function BarcodeScanButton({
  onMatch,
  onScanCode,
  mode = "find",
  label = "Scan",
  className,
  iconOnly = false,
  testId = "scan-open",
  buttonProps = {},
}) {
  const fillMode = mode === "fill";
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const { data } = useQuery({ queryKey: ["inventory"], queryFn: fetchInventory, enabled: open });
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [showRetry, setShowRetry] = useState(false);
  const [miss, setMiss] = useState("");
  // "idle" | "starting" | "scanning" | "error"
  const [camState, setCamState] = useState("idle");
  const [photoBusy, setPhotoBusy] = useState(false);
  const videoRef = useRef(null);
  const fileRef = useRef(null);
  const streamRef = useRef(null);
  const controlsRef = useRef(null);
  // Bumped every time the camera is stopped so late async results are ignored.
  const sessionRef = useRef(0);
  const dataRef = useRef(data);
  const pendingRef = useRef("");
  const lookupRef = useRef(null);
  dataRef.current = data;

  const stopCamera = () => {
    sessionRef.current += 1;
    if (controlsRef.current) {
      try {
        controlsRef.current.stop();
      } catch {
        // Ignore.
      }
      controlsRef.current = null;
    }
    stopStream(streamRef.current);
    streamRef.current = null;
    const video = videoRef.current;
    if (video) {
      stopStream(video.srcObject);
      try {
        video.pause();
      } catch {
        // Ignore.
      }
      video.srcObject = null;
    }
    setCamState("idle");
  };

  // Stop the camera if the component goes away (page change, app lock, etc.).
  useEffect(
    () => () => {
      sessionRef.current += 1;
      try {
        controlsRef.current?.stop();
      } catch {
        // Ignore.
      }
      controlsRef.current = null;
      stopStream(streamRef.current);
      streamRef.current = null;
    },
    [],
  );

  const close = () => {
    stopCamera();
    pendingRef.current = "";
    setOpen(false);
    setCode("");
    setMessage("");
    setShowRetry(false);
    setMiss("");
  };

  // If the dialog closes or the app locks while the camera is on, make sure
  // nothing keeps the camera running in the background.
  useEffect(() => {
    if (!open) return undefined;
    const onPageHide = () => stopCamera();
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const lookup = (raw) => {
    const value = String(raw ?? "").trim();
    if (!value) return;
    if (fillMode) {
      stopCamera();
      pendingRef.current = "";
      setOpen(false);
      setCode("");
      setMiss("");
      setMessage("");
      setShowRetry(false);
      onScanCode?.(value);
      return;
    }
    const inv = dataRef.current;
    if (!inv) {
      // Inventory is still loading; finish the lookup as soon as it arrives.
      pendingRef.current = value;
      setCode(value);
      setMessage("Loading inventory…");
      return;
    }
    const hit = findBySku(value, inv.products ?? [], inv.variants ?? []);
    if (!hit) {
      setMiss(value);
      setCode(value);
      setMessage("");
      setShowRetry(false);
      return;
    }
    stopCamera();
    setOpen(false);
    setCode("");
    setMiss("");
    setMessage("");
    if (onMatch) onMatch(hit, value);
    else navigate({ to: "/inventory/style", search: { id: hit.product.id } });
  };
  lookupRef.current = lookup;

  useEffect(() => {
    if (data && pendingRef.current) {
      const v = pendingRef.current;
      pendingRef.current = "";
      lookupRef.current?.(v);
    }
  }, [data]);

  const failCamera = (text, retry = true) => {
    stopCamera();
    setCamState("error");
    setMessage(text);
    setShowRetry(retry);
  };

  // Call directly from a tap/click so iPhone Safari treats it as a user action.
  const startCamera = async () => {
    setMessage("");
    setShowRetry(false);
    setMiss("");
    if (typeof window === "undefined") return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      failCamera(MSG_HTTPS, false);
      return;
    }
    // Stop anything left over, then start a new session.
    if (controlsRef.current || streamRef.current) stopCamera();
    const session = ++sessionRef.current;
    setCamState("starting");
    loadDecoder(); // warm up the decoder while the camera permission prompt shows

    let stream;
    try {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
      } catch (err) {
        if (err?.name === "OverconstrainedError" || err?.name === "ConstraintNotSatisfiedError") {
          stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
        } else {
          throw err;
        }
      }
    } catch (err) {
      if (session !== sessionRef.current) {
        stopStream(stream);
        return;
      }
      const name = err?.name || "";
      if (!window.isSecureContext) failCamera(MSG_HTTPS, false);
      else if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") failCamera(MSG_BLOCKED);
      else if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") failCamera(MSG_NO_CAMERA, false);
      else failCamera(MSG_BUSY);
      return;
    }

    if (session !== sessionRef.current) {
      // Closed (or stopped) while waiting for permission.
      stopStream(stream);
      return;
    }
    streamRef.current = stream;

    let decoder;
    try {
      decoder = await loadDecoder();
    } catch {
      if (session === sessionRef.current) failCamera("The barcode scanner couldn't load. Check your connection and tap Try again, or type the SKU below.");
      else stopStream(stream);
      return;
    }
    const video = videoRef.current;
    if (session !== sessionRef.current || !video) {
      stopStream(stream);
      return;
    }

    // iPhone Safari only plays camera video inline when all three are set.
    video.muted = true;
    video.defaultMuted = true;
    video.setAttribute("muted", "");
    video.setAttribute("playsinline", "true");
    video.setAttribute("webkit-playsinline", "true");
    video.setAttribute("autoplay", "");

    try {
      const reader = new decoder.BrowserMultiFormatReader(decoder.hints, { delayBetweenScanAttempts: 150 });
      let handled = false;
      const controls = await reader.decodeFromStream(stream, video, (result) => {
        if (!result || handled || session !== sessionRef.current) return;
        const text = String(result.getText?.() ?? "").trim();
        if (!text) return;
        handled = true;
        try {
          navigator.vibrate?.(60);
        } catch {
          // Vibration is optional.
        }
        stopCamera();
        setCode(text);
        lookupRef.current?.(text);
      });
      if (session !== sessionRef.current) {
        try {
          controls.stop();
        } catch {
          // Ignore.
        }
        stopStream(stream);
        return;
      }
      controlsRef.current = controls;
      setCamState("scanning");
    } catch {
      if (session === sessionRef.current) failCamera(MSG_BUSY);
      else stopStream(stream);
    }
  };

  const openDialog = () => {
    setOpen(true);
    // Start right away from the same tap (needed for iPhone camera permission).
    startCamera();
  };

  const onPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    stopCamera();
    setMiss("");
    setShowRetry(false);
    setPhotoBusy(true);
    setMessage("Reading the photo…");
    const url = URL.createObjectURL(file);
    try {
      const decoder = await loadDecoder();
      const reader = new decoder.BrowserMultiFormatReader(decoder.hints);
      let text = "";
      try {
        const result = await reader.decodeFromImageUrl(url);
        text = String(result?.getText?.() ?? "").trim();
      } catch {
        // Some photos are huge or rotated; try again on a smaller copy below.
      }
      if (!text) text = await decodeScaledPhoto(decoder, url);
      if (text) {
        setMessage("");
        setCode(text);
        lookup(text);
      } else {
        setMessage("Couldn't find a barcode in that photo. Try again with the barcode filling more of the picture, or type the SKU below.");
      }
    } catch {
      setMessage("Couldn't read that photo. Try another photo, or type the SKU below.");
    } finally {
      URL.revokeObjectURL(url);
      setPhotoBusy(false);
    }
  };

  const suggestions = useMemo(() => {
    if (!miss) return [];
    const q = norm(miss);
    return (data?.products ?? [])
      .filter((p) => [p.name, p.brand, p.sku, p.color].some((v) => norm(v).includes(q)))
      .slice(0, 4);
  }, [miss, data]);

  const cameraLive = camState === "starting" || camState === "scanning";

  return (
    <>
      <button
        type="button"
        onClick={openDialog}
        aria-label="Scan barcode or SKU"
        data-testid={testId}
        {...buttonProps}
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

            <div className="relative mt-3 overflow-hidden rounded-2xl bg-black/90" data-testid="scan-viewfinder">
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                disablePictureInPicture
                className={cn("aspect-[4/3] w-full object-cover", !cameraLive && "hidden")}
                data-testid="scan-video"
              />
              {cameraLive && (
                <div className="pointer-events-none absolute inset-0" aria-hidden="true">
                  <div className="absolute left-[10%] right-[10%] top-[22%] bottom-[22%] rounded-xl">
                    <span className="absolute -left-0.5 -top-0.5 h-7 w-7 rounded-tl-xl border-l-4 border-t-4 border-white" />
                    <span className="absolute -right-0.5 -top-0.5 h-7 w-7 rounded-tr-xl border-r-4 border-t-4 border-white" />
                    <span className="absolute -bottom-0.5 -left-0.5 h-7 w-7 rounded-bl-xl border-b-4 border-l-4 border-white" />
                    <span className="absolute -bottom-0.5 -right-0.5 h-7 w-7 rounded-br-xl border-b-4 border-r-4 border-white" />
                    {camState === "scanning" && <span className="absolute left-2 right-2 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-red-500/80 shadow-[0_0_8px_rgba(239,68,68,0.8)]" />}
                  </div>
                  <p className="absolute inset-x-0 bottom-2 text-center text-[11px] font-semibold text-white drop-shadow" data-testid="scan-status">
                    {camState === "scanning" ? "Point your camera at a barcode or QR code" : "Starting camera…"}
                  </p>
                </div>
              )}
              {!cameraLive && (
                <div className="grid aspect-[4/3] w-full place-items-center px-6 text-center text-xs text-white/80">
                  <div className="flex flex-col items-center gap-2">
                    <ScanBarcode className="h-8 w-8 text-white/70" />
                    <span>
                      {camState === "error"
                        ? "Live camera isn't running. Take a photo of the barcode or type the SKU below."
                        : "Tap \"Start camera\" and point at the barcode, or take a photo of it."}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {!cameraLive && (
              <button type="button" onClick={startCamera} data-testid="scan-start" className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-primary-foreground">
                <Camera className="h-4 w-4" /> {camState === "error" ? "Try again" : "Start camera"}
              </button>
            )}
            {cameraLive && (
              <button type="button" onClick={stopCamera} data-testid="scan-stop" className="mt-3 inline-flex h-11 w-full items-center justify-center rounded-full border border-border text-sm font-semibold">
                Stop camera
              </button>
            )}

            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={onPhoto}
              className="hidden"
              tabIndex={-1}
              aria-hidden="true"
              data-testid="scan-photo-input"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={photoBusy}
              data-testid="scan-photo"
              className="mt-2 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border border-border text-sm font-semibold disabled:opacity-60"
            >
              <ImagePlus className="h-4 w-4" /> {photoBusy ? "Reading photo…" : "Or take a photo of the barcode"}
            </button>

            {/* A div, not a <form>: on Add/Edit product the scanner sits inside the
                product form, and nested forms are invalid HTML. */}
            <div className="mt-3 flex gap-2">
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
                enterKeyHint="search"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.stopPropagation();
                    lookup(code);
                  }
                }}
                className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-white px-3.5 text-[16px] outline-none focus:border-primary"
              />
              <button type="button" onClick={() => lookup(code)} data-testid="scan-find" className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-bold text-primary-foreground">
                <Search className="h-4 w-4" /> {fillMode ? "Use" : "Find"}
              </button>
            </div>

            {message && (
              <div className="mt-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800" data-testid="scan-message">
                <p>{message}</p>
                {showRetry && (
                  <button type="button" onClick={startCamera} data-testid="scan-retry" className="mt-2 inline-flex h-9 items-center rounded-full bg-white px-3.5 text-xs font-bold text-foreground ring-1 ring-amber-300">
                    Try again
                  </button>
                )}
              </div>
            )}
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

// Second chance for photos: draw a smaller copy (max 1200px) and decode that.
async function decodeScaledPhoto(decoder, url) {
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const max = 1200;
    const scale = Math.min(1, max / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    canvas.height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const reader = new decoder.BrowserMultiFormatReader(decoder.hints);
    const result = reader.decodeFromCanvas(canvas);
    return String(result?.getText?.() ?? "").trim();
  } catch {
    return "";
  }
}
