// Readers for the status marks (S1, S2, S4) in a recorded element tree: the `statusMark` SVGs of a mod, their size,
// their tint and their spin, and the WCAG contrast the tint needs. Contrast is written here, not taken from the code.
import assert from "node:assert/strict";
import { walk } from "./mod-stubs.js";
import { tokens, CLEAR } from "../../lib/tokens.js";

// statusColor is read by name, so a missing export is one clear failure and not a broken import of the whole file.
const tokensLib = await import("../../lib/tokens.js");
// What statusColor(t, status, surface) gives: { color, ink }. It pins the surface a call site names.
export function expectedColor(t, status, surface) {
  assert.equal(typeof tokensLib.statusColor, "function", "lib/tokens.js exports statusColor (contract of task 8)");
  return tokensLib.statusColor(t, status, surface);
}

const channel = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = (hex) => {
  const n = Number.parseInt(hex.slice(1, 7), 16);
  return 0.2126 * channel((n >> 16) / 255) + 0.7152 * channel(((n >> 8) & 255) / 255) + 0.0722 * channel((n & 255) / 255);
};
export const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
export const isHex = (v) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

const call = (node, name) => node.calls.findLast(([n]) => n === name)?.[1];

// Every path (root first) to a node that `pred` accepts.
export function pathsTo(root, pred, trail = []) {
  if (!root || typeof root !== "object" || !("kids" in root)) return [];
  const here = [...trail, root];
  const out = pred(root) ? [here] : [];
  for (const kid of root.kids) out.push(...pathsTo(kid, pred, here));
  return out;
}

// The paths to the SVG `mods/<mod>/status/<name>.svg`.
export const marks = (root, mod, name) => pathsTo(root, (n) => n.kind === "svg" && n.arg === `mods/${mod}/status/${name}.svg`);
// Every status SVG of a mod, whatever its shape.
export const anyMarks = (root, mod) => pathsTo(root, (n) => n.kind === "svg" && typeof n.arg === "string" && n.arg.startsWith(`mods/${mod}/status/`));

// The size of a mark: its own `size` call, else the nearest ancestor's.
export function sizeOf(path) {
  for (const node of [...path].reverse()) {
    const size = call(node, "size");
    if (size) return Number(size[0]);
  }
  return NaN;
}
// The tint of a mark: its own `text_color`, else the nearest ancestor's.
export function tintOf(path) {
  for (const node of [...path].reverse()) {
    const color = call(node, "text_color");
    if (color) return color[0];
  }
  return undefined;
}
// Whether the mark turns (spin(900)): the SVG or an ancestor below `stopAt` carries it.
export const spinsOf = (path, stopAt) => path.slice(path.indexOf(stopAt) + 1).some((n) => n.calls.some(([name, a]) => name === "spin" && a[0] === 900));

// A round status dot left in a subtree: a rounded_full node that is not a status ring the caller allows.
export const roundDots = (root) => walk(root).filter((n) => n.calls.some(([name]) => name === "rounded_full"));

// "#rrggbb" of `top` ("#rrggbbaa") laid over the opaque `under`.
export function over(top, under) {
  const n = (h, i) => Number.parseInt(h.slice(i, i + 2), 16);
  const a = top.length > 7 ? n(top, 7) / 255 : 1;
  return "#" + [1, 3, 5].map((i) => Math.round(n(top, i) * a + n(under, i) * (1 - a)).toString(16).padStart(2, "0")).join("");
}
// The real backdrops of the sidebar sheet (D5): glass off, the opaque sheet; glass on, the sheet over white and over black.
export const sidebarBackdrops = (t) => (t.background === CLEAR ? ["#ffffff", "#000000"].map((d) => over(tokens(t).glass, d)) : [over(tokens(t).glass, t.chrome)]);
