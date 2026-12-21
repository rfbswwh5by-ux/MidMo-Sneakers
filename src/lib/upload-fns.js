import { createServerFn } from "@tanstack/react-start";
import { requireAccess } from "@/lib/access-middleware";

const MAX_BYTES = 4 * 1024 * 1024; // Vercel functions accept request bodies up to about 4.5 MB
const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif", "image/avif"]);

// Product photos are stored in Vercel Blob (BLOB_READ_WRITE_TOKEN is set when a
// Blob store is connected to the Vercel project).
export const uploadProductImage = createServerFn({ method: "POST" })
  .middleware([requireAccess])
  .validator((data) => {
    if (!(data instanceof FormData)) throw new Error("Expected a file upload.");
    return data;
  })
  .handler(async ({ data }) => {
    const file = data.get("file");
    if (!file || typeof file === "string") throw new Error("Choose an image to upload.");
    if (file.type && !ALLOWED.has(file.type)) throw new Error("Upload a photo (JPG, PNG, WEBP, GIF or HEIC).");
    if (file.size > MAX_BYTES) throw new Error("That photo is too large. Use one under 4 MB.");
    if (!globalThis.process?.env?.BLOB_READ_WRITE_TOKEN) {
      throw new Error("Photo uploads are not set up yet (BLOB_READ_WRITE_TOKEN is not set).");
    }
    const { put } = await import("@vercel/blob");
    const name = String(file.name || "photo").replace(/[^A-Za-z0-9._-]+/g, "-").slice(-80) || "photo";
    const blob = await put(`products/${name}`, file, {
      access: "public",
      addRandomSuffix: true,
      contentType: file.type || undefined,
    });
    return { file_url: blob.url };
  });
