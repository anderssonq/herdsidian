// The review fixes of note images (Godfather ruling "review fixes", 2026-12-02): follow() reads URL schemes in any
// case, the Open pill of a linked image follows its link (AC13), opening the open note again keeps its image
// states, and the alt text is the image's tooltip (D8). Final review (3), (4): "Copy as Markdown" and "Send" give the
// note's own embed text, never an internal link; an image shown past the 50 limit is checked again on a new read.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, settle, findById, walk, handler, fakeIo, mountNote, pngHex, images, rows, textViews, VAULT, NOTE } from "./support/images-kit.js";

// Mod modules load after the kit has set the runtime stubs.
const { indexFiles } = await import("../mods/herdsidian/refs.js");
const { LIMITS } = await import("../mods/herdsidian/note-images.js");

const MTIME = 1700000000;
let execs = [];

beforeEach(() => {
  execs = [];
  state.exec = async (...args) => { execs.push(args); return { stdout: "", stderr: "", code: 0 }; };
  state.props = {}; state.viewport = null;
});

// A fake io over `files` (vault-relative path -> { size, hex }): the index lists them, locate finds the first listed
// candidate, ensure gives the file's header bytes.
function vaultIo(files) {
  const relOf = (real) => Object.keys(files).find((rel) => `${VAULT}/${rel}` === real);
  return fakeIo({
    vaultIndex: () => ({ index: indexFiles([NOTE, ...Object.keys(files)]), folder: null }),
    locate: (_vault, rels) => {
      const rel = rels.find((r) => files[r]);
      if (!rel) return null;
      return { rootReal: VAULT, real: `${VAULT}/${rel}`, size: files[rel].size ?? 1000, mtime: files[rel].mtime ?? MTIME, regular: true };
    },
    ensure: ({ real }) => ({ ok: true, copied: true, hex: files[relOf(real)].hex ?? pngHex(1234, 777) }),
    cleanCache: () => ({ removed: 0, bytes: 0 }),
    cachedText: () => null,
  });
}

// Notes on n.md holding `text`, one render, settled: the first load has run.
async function show(text, files = {}) {
  const m = await mountNote({ text, io: vaultIo(files) });
  m.tree();
  await settle();
  return m;
}

const calls = (io, name) => io.calls.filter(([n]) => n === name);
const rowText = (tree) => rows(tree).map((r) => r.join(" "));

test("follow() opens an upper- or mixed-case web or mail URL in the browser", async () => {
  const m = await mountNote({ text: "Hello\n" });
  for (const url of ["HTTPS://example.com/A", "Http://example.com/b", "MAILTO:someone@example.com"]) {
    m.view.follow(url, m.cx);
    await settle();
    assert.ok(execs.some(([program, args]) => program === "open" && args[0] === url), `${url}: ${JSON.stringify(execs)}`);
  }
});

test("AC13: the Open pill of a linked image that is too large follows the link and does not open the file", async () => {
  const m = await show("[![a](big.png)](Note.md)\n", { "big.png": { size: LIMITS.imageBytes + 1 } });
  const followed = [];
  m.view.follow = (u) => { followed.push(u); };
  const tree = m.tree();
  assert.ok(rowText(tree).some((r) => r.includes("Image too large")), `rows ${rowText(tree)}`);
  findById(tree, "note-image-open-0").onClick({}, m.cx);
  await settle();
  assert.deepEqual(followed, ["Note.md"]);
  assert.deepEqual(calls(m.io, "openFile"), []);
});

test("AC13: the Open pill of a linked image that cannot be shown follows the link and does not open the file", async () => {
  const m = await show("[![a](bad.png)](Note.md)\n", { "bad.png": { hex: "00112233445566778899aabbccddeeff" } });
  const followed = [];
  m.view.follow = (u) => { followed.push(u); };
  const tree = m.tree();
  assert.ok(rowText(tree).some((r) => r.includes("Cannot show bad.png")), `rows ${rowText(tree)}`);
  findById(tree, "note-image-open-0").onClick({}, m.cx);
  await settle();
  assert.deepEqual(followed, ["Note.md"]);
  assert.deepEqual(calls(m.io, "openFile"), []);
});

test("opening the open note again keeps its shown image while it is checked: no Loading row", async () => {
  const m = await show("Text\n\n![[a.png]]\n", { "a.png": {} });
  assert.equal(images(m.tree()).length, 1);
  const located = calls(m.io, "locate").length;
  const held = m.io.hold("locate");
  m.view.open(NOTE, m.cx);
  await settle();
  m.tree();
  await settle();
  assert.equal(calls(m.io, "locate").length, located + 1, "the image is checked again");
  const during = m.tree();
  assert.equal(images(during).length, 1, `rows ${rowText(during)}`);
  assert.ok(!rowText(during).some((r) => r.includes("Loading")), `rows ${rowText(during)}`);
  held.release();
  await settle();
  assert.equal(images(m.tree()).length, 1);
});

test("D8: the alt text is the image's tooltip", async () => {
  const m = await show("![Sunset over the sea](a.png)\n\n![[b.png|Bay at dawn]]\n", { "a.png": {}, "b.png": {} });
  const tree = m.tree();
  for (const [n, alt] of [[0, "Sunset over the sea"], [1, "Bay at dawn"]]) {
    const box = findById(tree, `note-image-${n}`);
    assert.ok(box, `image ${n}: rows ${rowText(tree)}`);
    const tips = walk(box).flatMap((node) => node.calls.filter(([name]) => name === "tooltip").map(([, args]) => args[0]));
    assert.deepEqual(tips, [alt], `image ${n}`);
  }
});

// Final review (3): the read menu of a selection over the whole text view that holds `needle`. `shown` is the
// selection's text as the host gives it: the drawn words, with no link destination.
function menuOfWhole(m, needle, shown) {
  const view = textViews(m.tree()).find((v) => v.arg.markdown.includes(needle));
  assert.ok(view, textViews(m.tree()).map((v) => v.arg.markdown).join("\n"));
  const md = view.arg.markdown;
  handler(view, "on_selection_change")({ text: shown, range: { start: 0, end: md.length } }, m.cx);
  handler(findById(m.tree(), "notes-read-menu"), "on_mouse_down", "right")({ position: { x: 5, y: 5 } }, m.cx);
  return { md, texts: state.overlays.at(-1).spec.props.textMenu.texts };
}

test("Copy as Markdown and Send of a selection over a resolved file embed give the note's ![[x.pdf]], not the internal link", async () => {
  const m = await show("See ![[x.pdf]] here\n", { "x.pdf": {} });
  const { md, texts } = menuOfWhole(m, "x.pdf", "See x.pdf here");
  assert.match(md, /hsfile/, "the drawn text holds the internal link");
  assert.ok(texts["copy-md"].includes("![[x.pdf]]"), texts["copy-md"]);
  assert.doesNotMatch(texts["copy-md"], /hsfile/);
  assert.doesNotMatch(texts.send, /hsfile/);
});

test("Copy as Markdown and Send of a selection over a table image give the note's ![[t.png]], not hsimg:<n>", async () => {
  const m = await show("| a | b |\n|---|---|\n| ![[t.png]] | x |\n", { "t.png": {} });
  const { md, texts } = menuOfWhole(m, "hsimg:0", "a b\nt.png x");
  assert.ok(md.includes("hsimg:0"));
  assert.ok(texts["copy-md"].includes("![[t.png]]"), texts["copy-md"]);
  assert.doesNotMatch(texts["copy-md"], /hsimg/);
  assert.doesNotMatch(texts.send, /hsimg/);
});

// Final review (4)
test("an image past the 50 limit shown with Show image is checked again on a new read; a changed file gets its new copy", async () => {
  const count = LIMITS.perNote + 1, last = `i${LIMITS.perNote}.png`;
  const files = {};
  for (let i = 0; i < count; i++) files[`i${i}.png`] = {};
  const m = await show(`${Array.from({ length: count }, (_, i) => `![[i${i}.png]]`).join("\n\n")}\n`, files);
  walk(findById(m.tree(), `note-image-show-${LIMITS.perNote}`)).find((n) => n.onClick).onClick({}, m.cx);
  await settle();
  const located = () => calls(m.io, "locate").filter(([, , rels]) => rels[0] === last).length;
  assert.equal(located(), 1);
  const before = images(m.tree());
  assert.equal(before.length, count);
  files[last].mtime = MTIME + 500;
  m.view.setMode("read");
  m.tree();
  await settle();
  m.tree();
  await settle();
  assert.equal(located(), 2, "the shown image is located again");
  const after = images(m.tree());
  assert.equal(after.length, count);
  const name = calls(m.io, "ensure").filter(([, a]) => a.real === `${VAULT}/${last}`).at(-1)[1].name;
  assert.notEqual(after.at(-1).path, before.at(-1).path, "not served from the old state");
  assert.equal(after.at(-1).path, `herdsidian-cache/images/${name}`);
});
