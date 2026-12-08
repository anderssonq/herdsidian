// Pure rules of images in the Changes tab diff: which rows preview, which sides, the git tree call and its answer,
// the layout and the texts. No herdr or gpui imports; the host side is changes-images-main.js.
import { QUIET } from "./changes.js";
import { SPLIT_MIN } from "./diff.js";
import { IMAGE_EXT } from "./image-resolve.js";
import { fitSize, isImageName } from "./note-images.js";

export const PAD = 12; // the padding of the image pane and the gap between two sides
const KB = 1024;
const MB = KB * KB;
const TREE_RECORD = /^(?:100644|100755) blob ([0-9a-f]{40}|[0-9a-f]{64}) +(\d+)\t([\s\S]*)$/;

export const isImagePath = isImageName;

// Only a local repo previews (AC7).
export const previews = (file, list) => isImagePath(file?.path) && !list?.on;

// Which sides of a row show (Decision 2).
export function imageSides(file, head) {
  const after = { key: "after", path: file.path };
  if (!head || file.status === "untracked" || file.status === "added") return [after];
  const before = { key: "before", path: file.status === "renamed" ? (file.from ?? file.path) : file.path };
  return file.status === "deleted" ? [before] : [before, after];
}

export const treeArgs = (root, path) => [...QUIET, "--literal-pathspecs", "-C", root, "ls-tree", "-l", "-z", "HEAD", "--", path];

// The raw `ls-tree -l -z` text of one path: one plain blob record for that path, else null.
export function parseTree(stdout, path) {
  if (typeof stdout !== "string") return null;
  const text = stdout.endsWith("\0") ? stdout.slice(0, -1) : stdout;
  const m = TREE_RECORD.exec(text);
  if (!m || m[3] !== path) return null;
  return { oid: m[1], size: Number(m[2]) };
}

export const sideLabel = (key, status) =>
  status === "untracked" || status === "added" ? "New" : status === "deleted" ? "Deleted" : key === "before" ? "Before" : "After";

export const sideText = (state) => (state?.status === "large" ? "Image too large to preview" : "Cannot preview this image");

const sizeText = (bytes) => (bytes < KB ? `${bytes} B` : bytes < MB ? `${(bytes / KB).toFixed(1)} KB` : `${(bytes / MB).toFixed(1)} MB`);

export function metaText({ natural, size } = {}) {
  const parts = [];
  if (natural && Number.isFinite(natural.w) && Number.isFinite(natural.h)) parts.push(`${natural.w} × ${natural.h}`);
  if (typeof size === "number" && Number.isFinite(size) && size >= 0) parts.push(sizeText(size));
  return parts.join(" · ");
}

export function imageModel(image, width) {
  const states = image?.sides ?? [];
  const known = Number.isFinite(width) && width > 0;
  const layout = states.length === 2 && known && width >= SPLIT_MIN ? "row" : "stack";
  const column = !known ? undefined : layout === "row" ? Math.floor((width - 2 * PAD - PAD) / 2) : width - 2 * PAD;
  const sides = states.map((s) => {
    const label = sideLabel(s.key, image.status);
    if (s.status !== "ready") return { key: s.key, label, kind: "notice", text: sideText(s) };
    const { w, h } = fitSize({ natural: s.natural, column });
    return { key: s.key, label, meta: metaText(s), kind: "image", rel: s.rel, w, h };
  });
  return { layout, sides };
}

export const namesOf = (body) => (body?.image?.sides ?? []).filter((s) => s.status === "ready").map((s) => s.name);
