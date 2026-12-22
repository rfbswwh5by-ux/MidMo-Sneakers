// Finds pictures placed inside an .xlsx file and matches each one to the sheet
// row it sits on. read-excel-file only reads cell values, so this opens the
// .xlsx (a zip) directly. Handles:
//  - floating / anchored pictures (xl/drawings/drawingN.xml), including ones
//    added in Excel or exported from Google Sheets;
//  - Excel 365 "Place in Cell" pictures (rich values), best effort.
// Returns [{ row, col, bytes, ext, type, source }] where row/col are 0-based.

const IMAGE_TYPES = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

const decode = (bytes) => new TextDecoder("utf-8").decode(bytes);

function attr(tag, name) {
  const m = tag.match(new RegExp("\\s(?:[\\w]+:)?" + name + '="([^"]*)"'));
  return m ? m[1] : null;
}

function unescapeXml(value) {
  return String(value ?? "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

// Resolves "xl/drawings/_rels/../media/image1.png" style relative targets.
function resolvePath(baseDir, target) {
  let t = unescapeXml(target);
  if (t.startsWith("/")) return t.slice(1);
  const parts = (baseDir ? baseDir.split("/") : []).concat(t.split("/"));
  const out = [];
  for (const part of parts) {
    if (part === "" || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out.join("/");
}

const dirOf = (path) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

function parseRels(files, relsPath, baseDir) {
  const map = new Map();
  const xml = files[relsPath] ? decode(files[relsPath]) : "";
  for (const m of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    const tag = m[0];
    const id = attr(tag, "Id");
    const target = attr(tag, "Target");
    if (!id || !target) continue;
    map.set(id, { target: resolvePath(baseDir, target), type: attr(tag, "Type") || "", external: /TargetMode="External"/.test(tag) });
  }
  return map;
}

function relsPathFor(partPath) {
  const dir = dirOf(partPath);
  const file = partPath.slice(dir ? dir.length + 1 : 0);
  return (dir ? dir + "/" : "") + "_rels/" + file + ".rels";
}

function imageInfo(path) {
  const ext = (path.split(".").pop() || "").toLowerCase();
  return IMAGE_TYPES[ext] ? { ext: ext === "jpeg" ? "jpg" : ext, type: IMAGE_TYPES[ext] } : null;
}

// Sheet order + paths from workbook.xml and its rels.
function workbookSheets(files) {
  const wb = files["xl/workbook.xml"] ? decode(files["xl/workbook.xml"]) : "";
  const rels = parseRels(files, "xl/_rels/workbook.xml.rels", "xl");
  const sheets = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const tag = m[0];
    const rid = (tag.match(/\sr:id="([^"]+)"/) || [])[1];
    const rel = rid ? rels.get(rid) : null;
    sheets.push({ name: unescapeXml(attr(tag, "name") || ""), path: rel ? rel.target : "" });
  }
  return sheets;
}

function drawingImages(files, sheetPath) {
  const out = [];
  const sheetRels = parseRels(files, relsPathFor(sheetPath), dirOf(sheetPath));
  for (const rel of sheetRels.values()) {
    if (!/\/drawing$/.test(rel.type) || !files[rel.target]) continue;
    const drawingPath = rel.target;
    const drawingXml = decode(files[drawingPath]);
    const drawingRels = parseRels(files, relsPathFor(drawingPath), dirOf(drawingPath));
    const anchors = drawingXml.matchAll(/<(?:\w+:)?(twoCellAnchor|oneCellAnchor|absoluteAnchor)\b[\s\S]*?<\/(?:\w+:)?\1>/g);
    for (const a of anchors) {
      const block = a[0];
      const from = block.match(/<(?:\w+:)?from>([\s\S]*?)<\/(?:\w+:)?from>/);
      if (!from) continue;
      const row = Number((from[1].match(/<(?:\w+:)?row>(\d+)<\/(?:\w+:)?row>/) || [])[1]);
      const col = Number((from[1].match(/<(?:\w+:)?col>(\d+)<\/(?:\w+:)?col>/) || [])[1]);
      const embed = (block.match(/<(?:\w+:)?blip\b[^>]*\sr:embed="([^"]+)"/) || [])[1];
      if (!embed || !Number.isFinite(row)) continue;
      const media = drawingRels.get(embed);
      if (!media || media.external || !files[media.target]) continue;
      const info = imageInfo(media.target);
      if (!info) continue;
      out.push({ row, col: Number.isFinite(col) ? col : 0, bytes: files[media.target], mediaPath: media.target, ...info, source: "drawing" });
    }
  }
  return out;
}

// Excel "Place in Cell": <c r="K5" t="e" vm="1"> -> metadata.xml valueMetadata
// -> futureMetadata XLRICHVALUE rvb i -> rdrichvalue.xml -> LocalImageIdentifier
// -> richValueRel.xml -> media.
function inCellImages(files, sheetPath) {
  const out = [];
  try {
    const sheetXml = files[sheetPath] ? decode(files[sheetPath]) : "";
    if (!/\svm="\d+"/.test(sheetXml)) return out;
    const meta = files["xl/metadata.xml"] ? decode(files["xl/metadata.xml"]) : "";
    if (!meta) return out;
    const wbRels = parseRels(files, "xl/_rels/workbook.xml.rels", "xl");
    const findRel = (suffix) => [...wbRels.values()].find((r) => r.type.endsWith(suffix))?.target;
    const rvPath = findRel("/rdRichValue") || "xl/richData/rdrichvalue.xml";
    const rvRelPath = findRel("/richValueRel") || "xl/richData/richValueRel.xml";
    if (!files[rvPath] || !files[rvRelPath]) return out;

    // valueMetadata blocks in order; vm is 1-based into this list.
    const vmSection = (meta.match(/<(?:\w+:)?valueMetadata\b[^>]*>([\s\S]*?)<\/(?:\w+:)?valueMetadata>/) || [])[1] || "";
    const vmBlocks = [...vmSection.matchAll(/<(?:\w+:)?bk>([\s\S]*?)<\/(?:\w+:)?bk>/g)].map((m) => m[1]);
    const future = (meta.match(/<(?:\w+:)?futureMetadata\b[^>]*name="XLRICHVALUE"[^>]*>([\s\S]*?)<\/(?:\w+:)?futureMetadata>/) || [])[1] || "";
    const futureBlocks = [...future.matchAll(/<(?:\w+:)?bk>([\s\S]*?)<\/(?:\w+:)?bk>/g)].map((m) => m[1]);

    const rvXml = decode(files[rvPath]);
    const rvBlocks = [...rvXml.matchAll(/<(?:\w+:)?rv\b[^>]*>([\s\S]*?)<\/(?:\w+:)?rv>/g)].map((m) => m[1]);

    const relXml = decode(files[rvRelPath]);
    const relIds = [...relXml.matchAll(/<(?:\w+:)?rel\b[^>]*\sr:id="([^"]+)"/g)].map((m) => m[1]);
    const mediaRels = parseRels(files, relsPathFor(rvRelPath), dirOf(rvRelPath));

    for (const c of sheetXml.matchAll(/<c\b[^>]*\svm="\d+"[^>]*>/g)) {
      const tag = c[0];
      const ref = attr(tag, "r") || "";
      const vm = Number(attr(tag, "vm"));
      const rc = cellRef(ref);
      if (!rc || !vm) continue;
      const vmBlock = vmBlocks[vm - 1];
      if (!vmBlock) continue;
      const fbIndex = Number((vmBlock.match(/<(?:\w+:)?rc\b[^>]*\sv="(\d+)"/) || [])[1]);
      const fb = futureBlocks[fbIndex];
      if (!fb) continue;
      const rvIndex = Number((fb.match(/<(?:\w+:)?rvb\b[^>]*\si="(\d+)"/) || [])[1]);
      const rv = rvBlocks[rvIndex];
      if (rv === undefined) continue;
      // LocalImageIdentifier is usually the first <v>; if a structure is known, use its key position.
      const values = [...rv.matchAll(/<(?:\w+:)?v>([^<]*)<\/(?:\w+:)?v>/g)].map((m) => m[1]);
      let idIndex = 0;
      const relIdx = Number(values[idIndex]);
      const relId = relIds[relIdx];
      const media = relId ? mediaRels.get(relId) : null;
      if (!media || !files[media.target]) continue;
      const info = imageInfo(media.target);
      if (!info) continue;
      out.push({ row: rc.row, col: rc.col, bytes: files[media.target], mediaPath: media.target, ...info, source: "in-cell" });
    }
  } catch {
    // Best effort only.
  }
  return out;
}

function cellRef(ref) {
  const m = String(ref).match(/^([A-Z]+)(\d+)$/);
  if (!m) return null;
  let col = 0;
  for (const ch of m[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
  return { row: Number(m[2]) - 1, col: col - 1 };
}

export async function extractEmbeddedImages(fileOrBuffer, sheetName = "") {
  const { unzipSync } = await import("fflate");
  const buffer = fileOrBuffer instanceof Uint8Array ? fileOrBuffer : new Uint8Array(await fileOrBuffer.arrayBuffer());
  let files;
  try {
    files = unzipSync(buffer);
  } catch {
    return { images: [], skipped: 0 };
  }
  const sheets = workbookSheets(files);
  if (!sheets.length) return { images: [], skipped: 0 };
  const wanted = sheetName ? sheets.find((s) => s.name === sheetName) : null;
  const sheet = wanted || sheets.find((s) => !/^instructions$/i.test(s.name)) || sheets[0];
  if (!sheet.path || !files[sheet.path]) return { images: [], skipped: 0 };
  const images = [...drawingImages(files, sheet.path), ...inCellImages(files, sheet.path)];
  images.sort((a, b) => a.row - b.row || a.col - b.col);
  return { images, sheetName: sheet.name };
}

export function photoFileName(image, index) {
  return "sheet-photo-" + (index + 1) + "." + (image.ext || "png");
}
