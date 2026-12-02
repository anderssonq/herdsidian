// Image sizes read from the first bytes of a file (hex) and from SVG text: PNG, GIF, JPEG, WebP, SVG.
import { test } from "node:test";
import assert from "node:assert/strict";
import { imageSize, svgSize } from "../mods/herdsidian/image-size.js";

const le16 = (n) => (n & 0xff).toString(16).padStart(2, "0") + ((n >> 8) & 0xff).toString(16).padStart(2, "0");
const le32 = (n) => le16(n & 0xffff) + le16(n >>> 16);
const be16 = (n) => n.toString(16).padStart(4, "0");
const be32 = (n) => n.toString(16).padStart(8, "0");
const le24 = (n) => le16(n & 0xffff) + ((n >> 16) & 0xff).toString(16).padStart(2, "0");
const hexOf = (text) => Buffer.from(text, "latin1").toString("hex");

const PNG_SIG = "89504e470d0a1a0a";
const png = (w, h) => `${PNG_SIG}0000000d49484452${be32(w)}${be32(h)}0806000000`;
const gif = (sig, w, h) => `${hexOf(sig)}${le16(w)}${le16(h)}000000`;

const APP0 = "ffe000104a46494600010100000100010000";
const comps = "03012200021101031101";
// Height before width, as the JPEG format has it.
const sof = (marker, w, h) => `ff${marker}0011 08${be16(h)}${be16(w)}${comps}`.replace(" ", "");
const filler = (marker, bytes) => `ff${marker}${be16(bytes + 2)}${"00".repeat(bytes)}`;
// An EXIF APP1 with one IFD0 entry: the orientation (tag 0x0112), in big or little endian.
function exif(orientation, order = "MM") {
  const big = order === "MM";
  const two = (n) => (big ? be16(n) : le16(n));
  const four = (n) => (big ? be32(n) : le32(n));
  const tiff = `${hexOf(order)}${two(42)}${four(8)}${two(1)}${two(0x0112)}${two(3)}${four(1)}${two(orientation)}0000${four(0)}`;
  const body = `${hexOf("Exif")}0000${tiff}`;
  return `ffe1${be16(body.length / 2 + 2)}${body}`;
}
const jpeg = (...segments) => `ffd8${APP0}${segments.join("")}`;

const webpLossy = (w, h) => `${hexOf("RIFF")}${le32(26)}${hexOf("WEBP")}${hexOf("VP8 ")}${le32(14)}900100` + `9d012a${le16(w)}${le16(h)}0000`;
const webpLossless = (w, h) => {
  const bits = ((w - 1) | ((h - 1) << 14)) >>> 0;
  return `${hexOf("RIFF")}${le32(21)}${hexOf("WEBP")}${hexOf("VP8L")}${le32(5)}2f${le32(bits)}`;
};
const webpExtended = (w, h) => `${hexOf("RIFF")}${le32(30)}${hexOf("WEBP")}${hexOf("VP8X")}${le32(10)}10000000${le24(w - 1)}${le24(h - 1)}`;

const dims = (r) => ({ type: r?.type, w: r?.w, h: r?.h });

test("a PNG gives its IHDR width and height", () => {
  assert.deepEqual(dims(imageSize(png(1234, 777))), { type: "png", w: 1234, h: 777 });
  assert.deepEqual(dims(imageSize(png(1, 1))), { type: "png", w: 1, h: 1 });
});

test("a GIF87a and a GIF89a give the logical screen size", () => {
  assert.deepEqual(dims(imageSize(gif("GIF87a", 320, 200))), { type: "gif", w: 320, h: 200 });
  assert.deepEqual(dims(imageSize(gif("GIF89a", 1234, 777))), { type: "gif", w: 1234, h: 777 });
});

test("a baseline JPEG (SOF0) gives its size", () => {
  assert.deepEqual(dims(imageSize(jpeg(sof("c0", 1234, 777)))), { type: "jpeg", w: 1234, h: 777 });
});

test("a progressive JPEG (SOF2) after an APP1 of 40,000 bytes gives its size", () => {
  const r = imageSize(jpeg(filler("e1", 40000), sof("c2", 640, 480)));
  assert.deepEqual(dims(r), { type: "jpeg", w: 640, h: 480 });
});

test("a JPEG with EXIF orientation 1 keeps its size and reports the orientation", () => {
  const r = imageSize(jpeg(exif(1), sof("c0", 200, 100)));
  assert.deepEqual(dims(r), { type: "jpeg", w: 200, h: 100 });
  assert.equal(r.orientation, 1);
});

test("a JPEG with EXIF orientation 6 reports it, big or little endian", () => {
  assert.equal(imageSize(jpeg(exif(6), sof("c0", 200, 100))).orientation, 6);
  assert.equal(imageSize(jpeg(exif(6, "II"), sof("c0", 200, 100))).orientation, 6);
});

// Herdr rotates EXIF 5 to 8 itself and its box swaps width and height (probe PB): the size is the box.
test("a JPEG with EXIF orientation 5 to 8 swaps width and height, 1 to 4 do not", () => {
  for (const o of [5, 6, 7, 8]) assert.deepEqual(dims(imageSize(jpeg(exif(o), sof("c0", 200, 100)))), { type: "jpeg", w: 100, h: 200 }, `orientation ${o}`);
  for (const o of [1, 2, 3, 4]) assert.deepEqual(dims(imageSize(jpeg(exif(o), sof("c0", 200, 100)))), { type: "jpeg", w: 200, h: 100 }, `orientation ${o}`);
});

test("WebP VP8, VP8L and VP8X give their size", () => {
  assert.deepEqual(dims(imageSize(webpLossy(640, 480))), { type: "webp", w: 640, h: 480 });
  assert.deepEqual(dims(imageSize(webpLossless(1234, 777))), { type: "webp", w: 1234, h: 777 });
  assert.deepEqual(dims(imageSize(webpExtended(2000, 1000))), { type: "webp", w: 2000, h: 1000 });
});

test("a JPEG whose bytes end before a SOF has a type and no size", () => {
  assert.deepEqual(imageSize(`ffd8${APP0}`), { type: "jpeg", w: null, h: null });
  assert.deepEqual(imageSize(`ffd8${APP0}${filler("e1", 100)}`), { type: "jpeg", w: null, h: null });
});

test("imageSize gives null for text, an empty string, an odd-length hex, a PNG with no IHDR and 3 bytes", () => {
  assert.equal(imageSize(hexOf("hello, this is plain text, not an image")), null);
  assert.equal(imageSize(""), null);
  assert.equal(imageSize(`${png(10, 10)}0`), null);
  assert.equal(imageSize(`${PNG_SIG}0000000d74455874${"00".repeat(20)}`), null);
  assert.equal(imageSize("89504e"), null);
  assert.equal(imageSize("ffd8ff"), null);
});

test("imageSize does not throw on 1 MiB of random hex", () => {
  let seed = 12345;
  const bytes = Buffer.alloc(1024 * 1024);
  for (let i = 0; i < bytes.length; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; bytes[i] = seed >> 16; }
  bytes[0] = 0;
  assert.doesNotThrow(() => imageSize(bytes.toString("hex")));
  assert.doesNotThrow(() => imageSize(`ffd8${bytes.toString("hex")}`));
  assert.doesNotThrow(() => imageSize(`${PNG_SIG}${bytes.toString("hex")}`));
});

test("svgSize reads width and height in px", () => {
  assert.deepEqual(svgSize('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"></svg>'), { w: 640, h: 480 });
  assert.deepEqual(svgSize('<svg width="300px" height="200px"/>'), { w: 300, h: 200 });
  assert.deepEqual(svgSize("<svg width='120' height='80'/>"), { w: 120, h: 80 });
});

test("svgSize falls back to the viewBox, also when the width is a percent", () => {
  assert.deepEqual(svgSize('<svg viewBox="0 0 800 600"></svg>'), { w: 800, h: 600 });
  assert.deepEqual(svgSize('<svg width="100%" height="100%" viewBox="0 0 400 200"></svg>'), { w: 400, h: 200 });
});

test("svgSize reads the root svg tag, not a shape inside it", () => {
  assert.deepEqual(svgSize('<svg viewBox="0 0 200 100"><rect width="10" height="10"/></svg>'), { w: 200, h: 100 });
});

test("svgSize gives 300 by 150 when nothing says otherwise", () => {
  assert.deepEqual(svgSize("<svg></svg>"), { w: 300, h: 150 });
  assert.deepEqual(svgSize(""), { w: 300, h: 150 });
});
