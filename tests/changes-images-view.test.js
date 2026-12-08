// Images in the Changes tab diff, mounted: the tab with a fake image io (plan herdsidian-changes-images, AC2 to AC10).
// Written from the plan's contracts. images-pre.js comes first through the kit: the image() stub must exist when the mods load.
// Every "not drawn" or "nothing runs" test has a control: the same steps with one condition changed.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as lib from "../lib/tokens.js";
import { diffWidth } from "../mods/herdsidian/changes-ide.js";
import {
  state, settle, findById, walk, texts, reset, themeOf, wide, FULL, ROOT, CACHE, svgText, UNSAFE_SVG, img, oidOf,
  imageScene, openImage, widthTo, waitFor, imagesIn, sideIds, labelOf, metaOf, noticeOf, workNames, blobNames,
} from "./support/changes-images-kit.js";

const MIB = 1024 * 1024;
const GONE = "This file has no changes any more.";
const BINARY = "Binary file, no preview";
const BIG = img(1234, 777, 35021);
const OLD = img(900, 600, 20480);
const CANNOT = "Cannot preview this image";
const TOO_BIG = "Image too large to preview";

beforeEach(() => {
  reset();
  state.toasts = []; state.overlays = []; state.closed = []; state.props = {}; state.shared = {};
  state.viewport = { width: 1440, height: 900 };
});

const hasCall = (node, name) => node.calls.some(([n]) => n === name);
const lsTrees = (s) => s.io.of("exec").filter(([, args]) => args.includes("ls-tree"));
const shellOrTree = (s) => s.log.filter(([cmd, args]) => args.includes("ls-tree") || (/\/?sh$/.test(cmd) && args.some((a) => /cat-file/.test(String(a)))));
const backTo = (s) => { s.m.click(findById(s.render(), "diff-back")); return s.render(); };

// ---- The tab holds an image helper ----

test("the Changes tab has an image holder with body() and holds()", async () => {
  const s = await imageScene({ table: { "a.png": { xy: "??" } } });
  assert.equal(typeof s.m.changes.images?.body, "function", "tab.images.body");
  assert.equal(typeof s.m.changes.images?.holds, "function", "tab.images.holds");
});

// ---- AC2: untracked or added ----

test("AC2 an untracked image shows alone, labeled New, with its pixel and file size", async () => {
  const s = await imageScene({ table: { "u.png": { xy: "??" } }, work: { "u.png": BIG } });
  const tree = await openImage(s, "u.png");
  assert.ok(findById(tree, "diff-image"), "the image body");
  assert.deepEqual(sideIds(tree), ["after"]);
  assert.equal(labelOf(tree, "after"), "New");
  assert.equal(metaOf(tree, "after"), "1234 × 777 · 34.2 KB");
  const shown = imagesIn(tree);
  assert.equal(shown.length, 1);
  assert.deepEqual(workNames(s.io).length, 1);
  assert.equal(shown[0].path, `${CACHE}/${workNames(s.io)[0]}`);
  assert.equal(findById(tree, "diff-notice"), null);
  assert.equal(findById(tree, "diff-code"), null);
});

test("AC2 an added (staged) image shows alone, labeled New", async () => {
  const s = await imageScene({ table: { "n.jpg": { xy: "A " } }, work: { "n.jpg": BIG }, head: {} });
  const tree = await openImage(s, "n.jpg");
  assert.deepEqual(sideIds(tree), ["after"]);
  assert.equal(labelOf(tree, "after"), "New");
  assert.equal(imagesIn(tree).length, 1);
});

test("AC1 the extension is read from the row path in any case", async () => {
  const s = await imageScene({ table: { "Photo.PNG": { xy: "??" } }, work: { "Photo.PNG": BIG } });
  const tree = await openImage(s, "Photo.PNG");
  assert.equal(imagesIn(tree).length, 1);
});

test("AC1 control: a name that only contains an image extension keeps the text diff and calls no io", async () => {
  const s = await imageScene({ table: { "a.png.txt": { xy: "??" } }, work: { "a.png.txt": BIG } });
  const tree = await openImage(s, "a.png.txt");
  assert.equal(findById(tree, "diff-image"), null);
  assert.ok(findById(tree, "diff-code"), "the text diff");
  assert.equal(s.io.calls.length, 0, "no io call");
});

// ---- AC3: modified ----

test("AC3 a modified image shows before and after, each with its label, cache path and meta", async () => {
  const s = await imageScene({ table: { "m.png": { xy: " M" } }, work: { "m.png": BIG }, head: { "m.png": OLD } });
  const tree = await openImage(s, "m.png");
  assert.deepEqual(sideIds(tree), ["before", "after"]);
  assert.equal(labelOf(tree, "before"), "Before");
  assert.equal(labelOf(tree, "after"), "After");
  assert.equal(metaOf(tree, "before"), "900 × 600 · 20.0 KB");
  assert.equal(metaOf(tree, "after"), "1234 × 777 · 34.2 KB");
  const [before, after] = imagesIn(tree);
  assert.equal(imagesIn(tree).length, 2);
  assert.equal(before.path, `${CACHE}/${blobNames(s.io)[0]}`, "before is the HEAD blob copy");
  assert.equal(after.path, `${CACHE}/${workNames(s.io)[0]}`, "after is the work-tree copy");
  assert.notEqual(before.path, after.path);
});

test("AC3 the HEAD side asks git for the blob of the row path, then the cache for its copy", async () => {
  const s = await imageScene({ table: { "m.png": { xy: " M" } }, work: { "m.png": BIG }, head: { "m.png": OLD } });
  await openImage(s, "m.png");
  const [[cmd, args]] = lsTrees(s);
  assert.equal(cmd, "git");
  assert.deepEqual(args.slice(-6), ["ls-tree", "-l", "-z", "HEAD", "--", "m.png"]);
  assert.ok(args.includes(ROOT), "the repo root is an argument");
  const [[blob]] = s.io.of("ensureBlob");
  assert.equal(blob.root, ROOT);
  assert.equal(blob.oid, oidOf("m.png"));
  assert.ok(blob.name.startsWith(`hs-${oidOf("m.png").slice(0, 16)}.`), "the cache name comes from the blob id");
  assert.ok(blob.name.endsWith(".png"));
});

test("AC3 a file in conflict shows before and after too", async () => {
  const s = await imageScene({ table: { "c.png": { xy: "UU" } }, work: { "c.png": BIG }, head: { "c.png": OLD } });
  const tree = await openImage(s, "c.png");
  assert.deepEqual(sideIds(tree), ["before", "after"]);
  assert.equal(imagesIn(tree).length, 2);
});

// ---- AC4: deleted, renamed ----

test("AC4 a deleted image shows only the before side, labeled Deleted, and never looks at the disk", async () => {
  const s = await imageScene({ table: { "d.gif": { xy: " D" } }, head: { "d.gif": OLD } });
  const tree = await openImage(s, "d.gif");
  assert.deepEqual(sideIds(tree), ["before"]);
  assert.equal(labelOf(tree, "before"), "Deleted");
  assert.equal(imagesIn(tree).length, 1);
  assert.equal(s.io.of("locate").length + s.io.of("ensure").length, 0, "no work-tree call");
  assert.equal(s.io.of("ensureBlob").length, 1);
});

test("AC4 a renamed image: before is HEAD:<from>, after is the new path; the banner is above the images", async () => {
  const s = await imageScene({ table: { "new.webp": { xy: "R ", from: "old.webp" } }, work: { "new.webp": BIG }, head: { "old.webp": OLD } });
  const tree = await openImage(s, "new.webp");
  assert.deepEqual(sideIds(tree), ["before", "after"]);
  assert.equal(labelOf(tree, "before"), "Before");
  assert.equal(labelOf(tree, "after"), "After");
  assert.equal(lsTrees(s)[0][1].at(-1), "old.webp", "the tree is asked for the old path");
  assert.deepEqual(s.io.of("locate")[0][1], ["new.webp"], "the disk is asked for the new path");
  const nodes = walk(tree);
  const banner = nodes.findIndex((n) => n.kids.some((k) => typeof k === "string" && k.includes("Renamed from old.webp")));
  assert.ok(banner >= 0, "the banner is drawn");
  assert.ok(banner < nodes.findIndex((n) => n.nodeId === "diff-image"), "the banner is above the image body");
});

// ---- AC5: no commit ----

test("AC5 a repo with no commit shows only the after side and runs no git call for it", async () => {
  const s = await imageScene({ table: { "m.png": { xy: "M " } }, work: { "m.png": BIG }, head: { "m.png": OLD }, noCommit: true });
  const tree = await openImage(s, "m.png");
  assert.deepEqual(sideIds(tree), ["after"]);
  assert.equal(labelOf(tree, "after"), "After", "a modified row keeps After for its one side");
  assert.equal(lsTrees(s).length, 0);
  assert.equal(s.io.of("ensureBlob").length, 0);
});

test("AC5 control: the same row with a commit shows both sides and asks git", async () => {
  const s = await imageScene({ table: { "m.png": { xy: "M " } }, work: { "m.png": BIG }, head: { "m.png": OLD } });
  const tree = await openImage(s, "m.png");
  assert.deepEqual(sideIds(tree), ["before", "after"]);
  assert.equal(lsTrees(s).length, 1);
});

// ---- AC6: limits and failed checks ----

const GOOD = { "f.png": BIG };
const HEADS = { "f.png": OLD };
const SIDE_CASES = [
  // [name, side, scene options, notice]
  ["a HEAD blob over 10 MiB", "before", { head: { "f.png": { ...OLD, size: 10 * MIB + 1 } } }, TOO_BIG],
  ["a HEAD blob with a bad header", "before", { head: { "f.png": { ...OLD, hex: "ab".repeat(40) } } }, CANNOT],
  ["a HEAD blob over 50 M pixels", "before", { head: { "f.png": img(10000, 10000, 20480) } }, CANNOT],
  ["a tree answer that is a link", "before", { head: { "f.png": { ...OLD, mode: "120000" } } }, CANNOT],
  ["a tree answer that is a folder", "before", { head: { "f.png": { ...OLD, mode: "040000", type: "tree" } } }, CANNOT],
  ["a HEAD blob the cache step cannot copy", "before", { script: { ensureBlob: { ok: false, reason: "copy" } } }, CANNOT],
  ["a HEAD copy step that rejects", "before", { script: { ensureBlob: () => Promise.reject(new Error("boom")) } }, CANNOT],
  ["a HEAD tree read that rejects", "before", { script: { exec: () => Promise.reject(new Error("boom")) } }, CANNOT],
  ["a work-tree file that is missing", "after", { work: {} }, CANNOT],
  ["a work-tree file over 10 MiB", "after", { work: { "f.png": { ...BIG, size: 10 * MIB + 1 } } }, TOO_BIG],
  ["a work-tree file with a bad header", "after", { work: { "f.png": { ...BIG, hex: "ab".repeat(40) } } }, CANNOT],
  ["a work-tree file over 50 M pixels", "after", { work: { "f.png": img(10000, 10000, 35021) } }, CANNOT],
  ["a work-tree link that leaves the repo", "after", { work: { "f.png": { ...BIG, real: "/elsewhere/f.png" } } }, CANNOT],
  ["a work-tree file that is not regular", "after", { work: { "f.png": { ...BIG, regular: false } } }, CANNOT],
  ["a work-tree copy step that fails", "after", { script: { ensure: { ok: false, reason: "copy" } } }, CANNOT],
  ["a work-tree copy step that rejects", "after", { script: { ensure: () => Promise.reject(new Error("boom")) } }, CANNOT],
  ["a work-tree locate that rejects", "after", { script: { locate: () => Promise.reject(new Error("boom")) } }, CANNOT],
];

test("AC6 control: both sides good draw two images and no notice", async () => {
  const s = await imageScene({ table: { "f.png": { xy: " M" } }, work: GOOD, head: HEADS });
  const tree = await openImage(s, "f.png");
  assert.equal(imagesIn(tree).length, 2);
  assert.equal(noticeOf(tree, "before"), null);
  assert.equal(noticeOf(tree, "after"), null);
});

for (const [name, side, options, notice] of SIDE_CASES) {
  test(`AC6 ${name}: the ${side} side draws its notice and the other side still shows`, async () => {
    const s = await imageScene({ table: { "f.png": { xy: " M" } }, work: GOOD, head: HEADS, ...options });
    const tree = await openImage(s, "f.png");
    assert.ok(findById(tree, "diff-image"), "the image body is still drawn");
    assert.equal(noticeOf(tree, side), notice);
    const other = side === "before" ? "after" : "before";
    assert.equal(noticeOf(tree, other), null, "the other side has no notice");
    assert.equal(imagesIn(tree).length, 1, "only the good side is an image");
  });
}

test("AC6 a size over the limit makes no copy step at all", async () => {
  const s = await imageScene({ table: { "f.png": { xy: " M" } }, work: { "f.png": { ...BIG, size: 10 * MIB + 1 } }, head: { "f.png": { ...OLD, size: 10 * MIB + 1 } } });
  const tree = await openImage(s, "f.png");
  assert.equal(noticeOf(tree, "before"), TOO_BIG);
  assert.equal(noticeOf(tree, "after"), TOO_BIG);
  assert.equal(s.io.of("ensure").length + s.io.of("ensureBlob").length, 0);
  assert.equal(imagesIn(tree).length, 0);
});

test("AC6 a raster image whose two sides fail still draws the image body with two notices", async () => {
  const bad = { hex: "ab".repeat(40) };
  const s = await imageScene({ table: { "f.png": { xy: " M" } }, work: { "f.png": { ...BIG, ...bad } }, head: { "f.png": { ...OLD, ...bad } } });
  const tree = await openImage(s, "f.png");
  assert.ok(findById(tree, "diff-image"));
  assert.equal(noticeOf(tree, "before"), CANNOT);
  assert.equal(noticeOf(tree, "after"), CANNOT);
  assert.equal(imagesIn(tree).length, 0);
  assert.equal(findById(tree, "diff-code"), null, "a raster image has no text diff");
});

test("AC6 a failed side draws the notice in the muted color of the theme and the label stays", async () => {
  const s = await imageScene({ table: { "f.png": { xy: " M" } }, work: GOOD, head: { "f.png": { ...OLD, hex: "ab".repeat(40) } } });
  const tree = await openImage(s, "f.png");
  assert.equal(labelOf(tree, "before"), "Before");
  const notice = findById(tree, "diff-image-notice-before");
  assert.ok(walk(notice).some((n) => n.calls.some(([k, a]) => k === "text_color" && a[0] === FULL.muted)), "muted text");
});

// ---- AC6 / Decision 6: SVG ----

const SAFE = { text: svgText(100, 50), size: 2048 };

test("AC6 a safe SVG shows as a picture (control)", async () => {
  const s = await imageScene({ table: { "f.svg": { xy: "??" } }, work: { "f.svg": SAFE } });
  const tree = await openImage(s, "f.svg");
  assert.ok(findById(tree, "diff-image"));
  assert.equal(imagesIn(tree).length, 1);
  assert.equal(findById(tree, "diff-code"), null);
});

test("Decision 6 an untracked SVG with no safe side falls back to the text diff", async () => {
  const s = await imageScene({ table: { "f.svg": { xy: "??" } }, work: { "f.svg": { text: UNSAFE_SVG, size: 2048 } } });
  const tree = await openImage(s, "f.svg");
  assert.equal(findById(tree, "diff-image"), null, "no image body");
  assert.ok(findById(tree, "diff-code"), "the text diff");
});

test("Decision 6 a modified SVG with two unsafe sides falls back to the patch text diff", async () => {
  const s = await imageScene({
    table: { "f.svg": { xy: " M", add: 1, del: 1 } },
    work: { "f.svg": { text: UNSAFE_SVG, size: 2048 } }, head: { "f.svg": { text: UNSAFE_SVG, size: 2048 } },
  });
  const tree = await openImage(s, "f.svg");
  assert.equal(findById(tree, "diff-image"), null);
  assert.ok(findById(tree, "diff-code"));
  assert.deepEqual(s.patches, ["f.svg"], "the patch was read");
});

test("Decision 6 an SVG over 1 MiB on both sides falls back to the text diff", async () => {
  const text = svgText(10, 10);
  const s = await imageScene({
    table: { "f.svg": { xy: " M", add: 1, del: 1 } },
    work: { "f.svg": { text, size: MIB + 1 } }, head: { "f.svg": { text, size: MIB + 1 } },
  });
  const tree = await openImage(s, "f.svg");
  assert.equal(findById(tree, "diff-image"), null);
  assert.ok(findById(tree, "diff-code"));
});

test("Decision 6 control: one safe side keeps the picture and notices the unsafe one", async () => {
  const s = await imageScene({
    table: { "f.svg": { xy: " M", add: 1, del: 1 } },
    work: { "f.svg": SAFE }, head: { "f.svg": { text: UNSAFE_SVG, size: 2048 } },
  });
  const tree = await openImage(s, "f.svg");
  assert.ok(findById(tree, "diff-image"));
  assert.equal(findById(tree, "diff-code"), null);
  assert.equal(noticeOf(tree, "before"), CANNOT);
  assert.equal(imagesIn(tree).length, 1);
});

// ---- AC7: a remote repo, and files that are not images ----

test("AC7 a remote repo keeps the binary notice and runs no image call", async () => {
  const s = await imageScene({ table: { "r.png": { xy: " M", add: null, del: null } }, work: { "r.png": BIG }, head: { "r.png": OLD }, on: "box" });
  const tree = await openImage(s, "r.png");
  assert.deepEqual(texts(findById(tree, "diff-notice")), [BINARY]);
  assert.equal(findById(tree, "diff-image"), null);
  assert.equal(s.io.calls.length, 0, "no io call");
  assert.equal(shellOrTree(s).length, 0, "no ls-tree and no cat-file script");
});

test("AC7 control: the same row in a local repo draws the image and makes the calls", async () => {
  const s = await imageScene({ table: { "r.png": { xy: " M", add: null, del: null } }, work: { "r.png": BIG }, head: { "r.png": OLD } });
  const tree = await openImage(s, "r.png");
  assert.ok(findById(tree, "diff-image"));
  assert.equal(findById(tree, "diff-notice"), null);
  assert.ok(lsTrees(s).length > 0, "ls-tree ran");
  assert.ok(s.io.of("ensure").length > 0 && s.io.of("ensureBlob").length > 0);
});

test("AC7 a binary file that is not an image stays as it is today", async () => {
  const s = await imageScene({ table: { "d.bin": { xy: " M", add: null, del: null } } });
  const tree = await openImage(s, "d.bin");
  assert.deepEqual(texts(findById(tree, "diff-notice")), [BINARY]);
  assert.equal(findById(tree, "diff-image"), null);
  assert.equal(s.io.calls.length, 0);
});

// ---- AC9: stale results, new versions, close ----

test("AC9 a read still held when another file opens is dropped", async () => {
  const s = await imageScene({
    table: { "a.png": { xy: "??" }, "b.png": { xy: "??" } },
    work: { "a.png": img(800, 600, 1000), "b.png": img(640, 480, 2000) },
  });
  const held = s.io.hold("ensure");
  s.m.click(findById(s.render(), "change-a.png"));
  await waitFor(() => s.io.of("ensure").length === 1, "the first ensure");
  assert.ok(texts(s.render()).includes("Loading diff…"), "a is still loading");
  backTo(s);
  const tree = await openImage(s, "b.png");
  const [bName] = workNames(s.io).slice(1);
  held.release();
  await settle();
  await settle();
  const after = s.render();
  assert.deepEqual(imagesIn(after).map((i) => i.path), [`${CACHE}/${bName}`], "only b is drawn");
  assert.deepEqual(imagesIn(tree).map((i) => i.path), [`${CACHE}/${bName}`]);
  assert.ok(texts(findById(after, "diff-path")).includes("b.png"));
});

test("AC9 a new rev reads again, the old picture stays meanwhile, then the new file shows under a new cache name", async () => {
  const s = await imageScene({ table: { "a.png": { xy: " M" } }, work: { "a.png": BIG }, head: { "a.png": OLD } });
  const first = imagesIn(await openImage(s, "a.png")).map((i) => i.path);
  assert.equal(first.length, 2);
  s.io.work["a.png"] = { ...BIG, mtime: BIG.mtime + 5 };
  const held = s.io.hold("ensure");
  s.fake.set({ "a.png": { xy: "MM" } });
  await s.m.apply();
  s.render();
  await waitFor(() => s.io.of("ensure").length === 2, "the second ensure");
  const meanwhile = s.render();
  assert.ok(!texts(meanwhile).includes("Loading diff…"), "no loading view while the picture is old");
  assert.deepEqual(imagesIn(meanwhile).map((i) => i.path), first, "the old pictures stay");
  held.release();
  const next = await waitFor(() => { const t = s.render(); const now = imagesIn(t).map((i) => i.path); return now.length === 2 && now[1] !== first[1] && t; }, "the new picture");
  const names = workNames(s.io);
  assert.notEqual(names[0], names[1], "a new mtime gives a new cache name");
  assert.equal(imagesIn(next)[1].path, `${CACHE}/${names[1]}`);
  assert.equal(imagesIn(next)[0].path, first[0], "the HEAD side is the same blob");
});

test("AC9 a file that leaves the list shows the notice and no picture", async () => {
  const s = await imageScene({ table: { "a.png": { xy: " M" }, "z.txt": { xy: " M", add: 1, del: 0 } }, work: { "a.png": BIG }, head: { "a.png": OLD } });
  await openImage(s, "a.png");
  s.fake.set({ "a.png": null });
  await s.m.apply();
  const tree = await waitFor(() => { const t = s.render(); return texts(t).includes(GONE) && t; }, "the notice");
  assert.equal(findById(tree, "diff-image"), null);
  assert.ok(findById(tree, "diff-back"));
});

test("AC9 holds() names the open copies, and says no after the diff is closed", async () => {
  const s = await imageScene({ table: { "a.png": { xy: " M" } }, work: { "a.png": BIG }, head: { "a.png": OLD } });
  await openImage(s, "a.png");
  const images = s.m.changes.images;
  const [work] = workNames(s.io), [blob] = blobNames(s.io);
  assert.equal(images.holds(work), true, "the work-tree copy is held while it shows");
  assert.equal(images.holds(blob), true, "the HEAD copy is held while it shows");
  assert.equal(images.holds("hs-0000000000000000.png"), false, "an unknown name is not held");
  backTo(s);
  await settle();
  assert.equal(images.holds(work), false, "closed: not held");
  assert.equal(images.holds(blob), false);
});

// ---- AC10: widths, two columns, colors ----

const PAIR = { work: { "a.png": img(1600, 900, 4000) }, head: { "a.png": img(1500, 800, 3000) } };
const ONE = { "a.png": { xy: " M" } };

test("AC10 one column: 500 px stacks the sides, 760 px puts them in a row, and a resize redraws", async () => {
  const s = await imageScene({ table: ONE, ...PAIR });
  widthTo(s, 500);
  const stacked = imagesIn(await openImage(s, "a.png"));
  assert.deepEqual(stacked.map((i) => i.w), [476, 476], "a column of 500 - 2 * 12");
  const row = imagesIn(widthTo(s, 760));
  assert.deepEqual(row.map((i) => i.w), [362, 362], "half of 760 - 2 * 12 - 12");
  assert.deepEqual(imagesIn(widthTo(s, 500)).map((i) => i.w), [476, 476], "back to a stack");
});

test("AC10 the boundary of the row layout is 520 px", async () => {
  const s = await imageScene({ table: ONE, ...PAIR });
  widthTo(s, 519);
  const narrow = imagesIn(await openImage(s, "a.png"));
  assert.deepEqual(narrow.map((i) => i.w), [519 - 24, 519 - 24]);
  const wideRow = imagesIn(widthTo(s, 520));
  assert.deepEqual(wideRow.map((i) => i.w), [Math.floor((520 - 24 - 12) / 2), Math.floor((520 - 24 - 12) / 2)]);
});

test("AC10 an image never grows past its natural size and keeps its ratio", async () => {
  const s = await imageScene({ table: ONE, work: { "a.png": img(100, 50, 400) }, head: { "a.png": img(2000, 1000, 400) } });
  widthTo(s, 500);
  const [before, after] = imagesIn(await openImage(s, "a.png"));
  assert.deepEqual([before.w, before.h], [476, 238], "a big one fits the column");
  assert.deepEqual([after.w, after.h], [100, 50], "a small one is not enlarged");
});

test("AC10 a single side takes the full column even from 760 px", async () => {
  const s = await imageScene({ table: { "u.png": { xy: "??" } }, work: { "u.png": img(2000, 1000, 4000) } });
  widthTo(s, 760);
  const [only] = imagesIn(await openImage(s, "u.png"));
  assert.equal(only.w, 760 - 24);
});

test("AC10 two columns: the boxes follow the diff column's width, not the tab's", async () => {
  const s = await imageScene({ table: ONE, ...PAIR });
  const frame = await wide(s.m, { width: 1200 });
  assert.ok(findById(frame, "changes-ide"), "two columns");
  const tree = await openImage(s, "a.png");
  assert.ok(findById(tree, "changes-ide"));
  const column = diffWidth(1200, s.m.changes.listShown());
  assert.ok(column < 1200 && column >= 520);
  const half = Math.floor((column - 24 - 12) / 2);
  assert.deepEqual(imagesIn(tree).map((i) => i.w), [half, half]);
  assert.notEqual(half, Math.floor((1200 - 24 - 12) / 2), "not the tab's width");
});

test("AC10 two columns: a diff column under 520 px stacks the sides", async () => {
  const s = await imageScene({ table: ONE, ...PAIR });
  await wide(s.m, { width: 760 });
  const tree = await openImage(s, "a.png");
  assert.ok(findById(tree, "changes-ide"));
  const column = diffWidth(760, s.m.changes.listShown());
  assert.ok(column < 520, `a diff column of ${column}`);
  assert.deepEqual(imagesIn(tree).map((i) => i.w), [Math.min(1500, column - 24), Math.min(1600, column - 24)]);
});

// Every string a token function of the theme can give: the colors the image body may use.
function allowed(theme) {
  const out = new Set(Object.values(theme).filter((v) => typeof v === "string"));
  const add = (value) => {
    if (typeof value === "string") out.add(value);
    else if (value && typeof value === "object") Object.values(value).forEach(add);
  };
  for (const name of ["tokens", "diffTokens", "changeTokens", "gitTokens", "selectTokens"]) {
    try { add(lib[name](theme)); } catch {}
  }
  return out;
}

for (const name of ["carbon", "carbon_light"]) {
  test(`AC10 colors: every text and border color of the image body is a token of the ${name} theme`, async () => {
    const theme = themeOf(name);
    const s = await imageScene({ table: ONE, work: PAIR.work, head: { "a.png": img(1500, 800, 3000, { hex: "ab".repeat(40) }) }, theme });
    const tree = await openImage(s, "a.png");
    const body = findById(tree, "diff-image");
    assert.ok(body, "the image body");
    const colors = walk(body).flatMap((n) => n.calls.filter(([k]) => k === "text_color" || k === "border_color").map(([, a]) => a[0]));
    assert.ok(colors.length > 0, "the body sets colors");
    assert.ok(noticeOf(tree, "before"), "a notice is drawn, so its color is checked too");
    const ok = allowed(theme);
    for (const c of colors) assert.ok(ok.has(c), `${c} is a theme token`);
    assert.ok(walk(body).some((n) => n.calls.some(([k]) => k === "border_color")), "the box has a border");
  });
}

test("AC10 the image body has no color literal in its source", () => {
  const source = readFileSync(new URL("../mods/herdsidian/changes-image-view.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(source, /\brgba?\(/);
});

test("AC10 the image body has no click handler (a node kept from an older render does nothing)", async () => {
  const s = await imageScene({ table: ONE, ...PAIR });
  const list = s.render();
  assert.equal(typeof findById(list, "change-a.png").onClick, "function", "control: a list row has a click handler");
  const tree = await openImage(s, "a.png");
  const body = findById(tree, "diff-image");
  assert.ok(body, "the image body");
  for (const n of walk(body)) {
    assert.equal(n.onClick, null, `${n.nodeId ?? n.kind} has no click handler`);
    assert.equal(hasCall(n, "on_mouse_down") || hasCall(n, "on_click"), false, `${n.nodeId ?? n.kind} has no mouse handler`);
  }
});

test("AC10 the body is a y scroll area and draws the ids of the contract for each side", async () => {
  const s = await imageScene({ table: ONE, ...PAIR });
  const tree = await openImage(s, "a.png");
  const body = findById(tree, "diff-image");
  assert.ok(body, "the image body");
  assert.ok(walk(body).some((n) => hasCall(n, "overflow_y_scrollbar")), "overflow_y_scrollbar");
  for (const key of ["before", "after"]) {
    for (const id of [`diff-image-${key}`, `diff-image-label-${key}`, `diff-image-box-${key}`, `diff-image-meta-${key}`]) {
      assert.ok(findById(tree, id), `${id} is drawn`);
    }
  }
});

test("AC10 the header, tabs and back button stay the real ones over an image", async () => {
  const s = await imageScene({ table: ONE, ...PAIR });
  const tree = await openImage(s, "a.png");
  for (const id of ["diff-header", "diff-back", "diff-tabs", "diff-path"]) assert.ok(findById(tree, id), `${id}`);
  assert.equal(findById(tree, "diff-code"), null);
});
