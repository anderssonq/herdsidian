// The size check shared by Notes and Changes: a header read, or a checked SVG text. Pure, with no Herdr or GPUI
// imports.
import { MAX_PIXELS, svgSafe } from "./image-resolve.js";
import { imageSize, svgSize } from "./image-size.js";

// An SVG is read as text to be checked, so a large one is refused (plan Decision 6, D6).
export const SVG_MAX = 1024 * 1024;
export const isSvgName = (name) => /\.svg$/i.test(name);

// The natural size from the header; an SVG from its checked text (readText(name) gives it). false: not an image
// that may be shown; null: shown at 4:3.
export async function naturalOf(hex, name, readText) {
  const size = imageSize(hex);
  if (size) {
    if (size.w * size.h > MAX_PIXELS) return false;
    return size.w && size.h ? { w: size.w, h: size.h } : null;
  }
  if (!isSvgName(name)) return false;
  const text = await readText(name);
  if (typeof text !== "string" || text.length > SVG_MAX || !svgSafe(text)) return false;
  return svgSize(text);
}
