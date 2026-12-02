// The Notes reader with images, against the stubbed runtimes and a fake image io: the parts in source order,
// the image boxes and rows, clicks and the image menu, change marks, the 50 limit, sizes, the cache cleanup,
// and the zero-embed rule (a note with no embed is drawn as today and calls no io).
// Product modules of this feature load lazily inside the tests, so the zero-embed guards run before they exist.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  state, settle, findById, walk, handler, text, fakeCx, fakeIo, mountNote, pngHex, images, rows, textViews, VAULT, NOTE,
} from "./support/images-kit.js";
import { themeOf } from "./support/themes.js";

// Mod modules load after the kit has set the runtime stubs.
const { render } = await import("../mods/herdsidian/notes.js");
const { indexFiles } = await import("../mods/herdsidian/refs.js");
const { TEXT_ACTION_KEY } = await import("../mods/herdsidian/text-menu.js");
const { TextMenu } = await import("../mods/herdsidian/text-menu-view.js");
const { herdr } = globalThis.__herdsidianStubs;
const PATH = `${VAULT}/${NOTE}`;
const OTHER = "m.md";
const MTIME = 1700000000;
let execs = [];

beforeEach(() => {
  execs = [];
  state.exec = async (...args) => { execs.push(args); return { stdout: "", stderr: "", code: 0 }; };
  state.props = {}; state.viewport = null;
});

const lazy = {
  model: () => import("../mods/herdsidian/note-images.js"),
  resolve: () => import("../mods/herdsidian/image-resolve.js"),
};

// One vault file as the fake io sees it; `real` overrides the real path, `ensure` the copy's answer.
const file = (extra = {}) => ({ size: 1000, mtime: MTIME, hex: pngHex(1234, 777), ...extra });
const hexOf = (s) => Buffer.from(s, "utf8").toString("hex");

// A fake io over `files` (relative path -> file): the index lists them, locate finds the first listed candidate,
// ensure answers per file, cachedText gives the file's `text` by the cache name ensure was given.
function vaultIo(files, extra = {}) {
  const byName = new Map();
  const realOf = (rel) => files[rel].real ?? `${VAULT}/${rel}`;
  const relOf = (real) => Object.keys(files).find((rel) => realOf(rel) === real);
  return fakeIo({
    vaultIndex: () => ({ index: indexFiles([NOTE, OTHER, ...Object.keys(files)]), folder: null }),
    locate: (_vault, rels) => {
      const rel = rels.find((r) => files[r]);
      if (!rel) return null;
      const f = files[rel];
      return { rootReal: VAULT, real: realOf(rel), size: f.size, mtime: f.mtime, regular: f.regular ?? true };
    },
    ensure: ({ real, name }) => {
      const f = files[relOf(real)];
      byName.set(name, f);
      return f.ensure ?? { ok: true, copied: true, hex: f.hex };
    },
    cleanCache: () => ({ removed: 0, bytes: 0 }),
    cachedText: (name) => byName.get(name)?.text ?? null,
    ...extra,
  });
}

// Notes on n.md with `files` in the fake io, one render, settled: the first load has run.
async function show(note, files = {}, { io: extra, ...opts } = {}) {
  const io = vaultIo(files, extra);
  const m = await mountNote({ text: note, io, ...opts });
  m.tree();
  await settle();
  return m;
}

// Opens another note of the same vault and lets its load run.
async function openOther(m, note) {
  state.files[`${VAULT}/${OTHER}`] = note;
  m.view.open(OTHER, m.cx);
  await settle();
  m.tree();
  await settle();
}

const calls = (io, name) => io.calls.filter(([n]) => n === name);
const ensured = (io, rel) => calls(io, "ensure").filter(([, a]) => a.real === `${VAULT}/${rel}`);
const rowText = (tree) => rows(tree).map((r) => r.join(" "));
const clickable = (node) => walk(node).find((n) => n.onClick);
const rightOf = (node) => walk(node).map((n) => handler(n, "on_mouse_down", "right")).find(Boolean);
const box = (tree, n) => findById(tree, `note-image-${n}`);
// The reader's text views and embed blocks, in tree order.
const sequence = (node) => walk(node)
  .filter((n) => n.kind === "text-view" || /^note-image-(\d+|row-\d+|remote-\d+)$/.test(n.nodeId ?? ""))
  .map((n) => (n.kind === "text-view" ? n.arg.id : n.nodeId));
const handlerNames = (node) => node.calls
  .filter(([name]) => name.startsWith("on_") || name === "track_focus")
  .map(([name, args]) => (name === "on_mouse_down" || name === "on_mouse_up" ? `${name}:${args[0]}` : name)).sort();

// w is exact; h is a whole number within 1 px of the natural ratio.
function sized(img, w, natural) {
  assert.equal(img.w, w, "width");
  assert.ok(Number.isInteger(img.h), `whole height ${img.h}`);
  assert.ok(Math.abs(img.h - (w * natural.h) / natural.w) < 1, `height ${img.h} by ratio for ${w}`);
}

// A theme for the length of fn: herdr.theme is a forwarder; assigning the forwarder back undoes one push.
async function withThemes(themes, fn) {
  const forwarder = herdr.theme;
  try {
    for (const t of themes) { herdr.theme = () => t; await fn(t); }
  } finally {
    for (let i = 0; i < themes.length; i++) herdr.theme = forwarder;
  }
}

// An outside program writes n.md; the watcher reports it.
async function outside(m, note) {
  state.files[PATH] = note;
  m.view.refreshNote(m.cx, [PATH]);
  await settle();
}

// The zero-embed rule
test("zero-embed: a note with no embed is one text view md-n.md with render(text), no image, no size handler, no io", async () => {
  for (const note of ["# T\n\nSome text with [[Link]] and `![[x.png]]` in code.\n", "---\ntags: [a]\n---\n# T\n\n```\n![[x.png]]\n```\n"]) {
    const m = await mountNote({ text: note });
    const tree = m.tree();
    m.tree();
    await settle();
    assert.deepEqual(textViews(tree).map((v) => v.arg.id), [`md-${NOTE}`]);
    assert.equal(textViews(tree)[0].arg.markdown, render(note));
    assert.deepEqual(images(tree), []);
    assert.equal(handler(findById(tree, "notes-read-menu"), "on_size_change"), undefined);
    assert.deepEqual(m.io.calls, []);
  }
});

test("zero-embed: with change marks the blocks keep md-n.md-<i> and their rendered Markdown, and no io runs", async () => {
  const note = "# Title\n\nFirst\n\nSecond\n";
  const m = await mountNote({ text: note });
  m.tree();
  await settle();
  await outside(m, note.replace("Second", "Second, edited"));
  const tree = m.tree();
  await settle();
  assert.deepEqual(textViews(tree).map((v) => v.arg.id), [0, 1, 2].map((i) => `md-${NOTE}-${i}`));
  assert.deepEqual(textViews(tree).map((v) => v.arg.markdown), m.view.marks.rendered);
  assert.deepEqual(images(tree), []);
  assert.deepEqual(m.io.calls, []);
});

test("zero-embed control: the same note with one ![[a.png]] measures the column and calls io", async () => {
  const m = await show("# T\n\nSome text with [[Link]].\n\n![[a.png]]\n", { "a.png": file() });
  const tree = m.tree();
  assert.equal(typeof handler(findById(tree, "notes-read-menu"), "on_size_change"), "function");
  assert.ok(calls(m.io, "locate").length > 0);
});

test("a render never calls io, writes no store and runs no command: the first io call comes after the spawn", async () => {
  const base = await mountNote({ text: "# T\n" });
  base.tree();
  await settle();
  const shared = structuredClone(state.shared), runs = structuredClone(state.runs);
  const m = await mountNote({ text: "# T\n\n![[a.png]]\n", io: vaultIo({ "a.png": file() }) });
  assert.deepEqual(m.io.calls, [], "opening the note calls no io");
  m.tree();
  assert.deepEqual(m.io.calls, [], "the render itself calls no io");
  await settle();
  assert.ok(m.io.calls.length > 0, "the deferred load ran");
  m.tree();
  await settle();
  assert.deepEqual(state.shared, shared);
  assert.deepEqual(state.runs, runs);
});

// AC1
test("AC1: text, image, text are the reader's children in source order, each text view selectable with both handlers", async () => {
  const { CACHE_FILE } = await lazy.resolve();
  const m = await show("Intro text\n\n![[a.png]]\n\nOutro text\n", { "a.png": file() });
  const tree = m.tree();
  const reader = findById(tree, "notes-read");
  assert.equal(reader.kids.length, 3);
  const seq = sequence(reader);
  assert.equal(seq.length, 3, `sequence ${seq}`);
  assert.equal(seq[0], `md-${NOTE}-p0`);
  assert.equal(seq[1], "note-image-0");
  assert.match(seq[2], /^md-n\.md-p\d+$/);
  assert.notEqual(seq[2], seq[0]);
  const [before, after] = textViews(reader);
  assert.ok(before.arg.markdown.includes("Intro text") && !before.arg.markdown.includes("Outro"));
  assert.ok(after.arg.markdown.includes("Outro text") && !after.arg.markdown.includes("Intro"));
  assert.ok(textViews(reader).every((v) => !v.arg.markdown.includes("a.png")), "the embed is not in a text view");
  for (const v of textViews(reader)) {
    const names = v.calls.map(([name]) => name);
    assert.ok(names.includes("selectable") && names.includes("on_link_click") && names.includes("on_selection_change"), v.arg.id);
  }
  const [{ name }] = ensured(m.io, "a.png").map(([, a]) => a);
  assert.match(name, CACHE_FILE);
  const [img] = images(tree);
  assert.equal(img.path, `herdsidian-cache/images/${name}`);
  // The layout gives 380 px before the first measure: a column of 348.
  sized(img, 348, { w: 1234, h: 777 });
});

test("AC3 in the view: a column of 500, |300 on a 2000 px and on a 120 px wide image, a small image never enlarged", async () => {
  const m = await show("![[big.png]]\n\n![[w.png|300]]\n\n![[s.png|300]]\n\n![[s2.png]]\n", {
    "big.png": file(), "w.png": file({ hex: pngHex(2000, 1000) }), "s.png": file({ hex: pngHex(120, 80) }), "s2.png": file({ hex: pngHex(120, 80) }),
  });
  handler(findById(m.tree(), "notes-read-menu"), "on_size_change")({ width: 532, height: 900 }, m.cx);
  await settle();
  const [big, w, s, s2] = images(m.tree());
  sized(big, 500, { w: 1234, h: 777 });
  assert.deepEqual([w.w, w.h], [300, 150]);
  assert.deepEqual([s.w, s.h], [300, 200]);
  assert.deepEqual([s2.w, s2.h], [120, 80]);
  await settle();
  assert.equal(calls(m.io, "ensure").length, 4, "a measure reads no file");
});

// AC12
test("AC12: while the load runs the row says Loading; after it the row is gone and the image is there, one ensure", async () => {
  const io = vaultIo({ "a.png": file() });
  const held = io.hold("locate");
  const m = await mountNote({ text: "Text\n\n![[a.png]]\n", io });
  m.tree();
  await settle();
  const loading = m.tree();
  assert.ok(rowText(loading).some((r) => r.includes("Loading a.png…")), `rows ${rowText(loading)}`);
  assert.deepEqual(images(loading), []);
  held.release();
  await settle();
  const done = m.tree();
  assert.deepEqual(rows(done), []);
  assert.equal(images(done).length, 1);
  assert.equal(calls(io, "ensure").length, 1);
});

// AC11
test("AC11: a missing image draws 'Image not found' with no Open; a target refused by the path rules too", async () => {
  const m = await show("![[a.png]]\n\n![x](/etc/x.png)\n", {});
  const tree = m.tree();
  const texts = rowText(tree);
  assert.ok(texts.some((r) => r.includes("Image not found: a.png")), `rows ${texts}`);
  assert.ok(texts.some((r) => r.includes("Image not found: x.png")), `rows ${texts}`);
  assert.equal(findById(tree, "note-image-open-0"), null);
  assert.equal(findById(tree, "note-image-open-1"), null);
  assert.ok(calls(m.io, "locate").every(([, , rels]) => !rels.some((r) => r.includes("etc"))));
});

test("AC11: a link that leaves the vault draws 'Image outside the vault' with no Open", async () => {
  const m = await show("![[a.png]]\n", { "a.png": file({ real: "/elsewhere/secret.png" }) });
  const tree = m.tree();
  assert.ok(rowText(tree).some((r) => r.includes("Image outside the vault: a.png")), `rows ${rowText(tree)}`);
  assert.equal(findById(tree, "note-image-open-0"), null);
  assert.deepEqual(images(tree), []);
  assert.deepEqual(calls(m.io, "ensure"), [], "never copied");
});

test("AC11: an image over the limit draws its size and an Open that opens the vault file, never the cache", async () => {
  const { LIMITS } = await lazy.model();
  assert.ok(20971521 > LIMITS.imageBytes);
  const m = await show("![[a.png]]\n", { "a.png": file({ size: 20971521 }) });
  const tree = m.tree();
  assert.ok(rowText(tree).some((r) => r.includes("Image too large (20.1 MB)")), `rows ${rowText(tree)}`);
  findById(tree, "note-image-open-0").onClick({}, m.cx);
  await settle();
  assert.deepEqual(calls(m.io, "openFile").map(([, real]) => real), [`${VAULT}/a.png`]);
  assert.deepEqual(calls(m.io, "ensure"), []);
});

test("AC11: unknown header bytes, a failed copy, a non-regular file, an unsafe SVG and an SVG over 1 MiB draw 'Cannot show'", async () => {
  const unsafe = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><image href="https://evil.example/x.png"/></svg>';
  const m = await show("![[u.png]]\n\n![[c.png]]\n\n![[d.png]]\n\n![[e.svg]]\n\n![[big.svg]]\n", {
    "u.png": file({ hex: "00112233445566778899aabbccddeeff" }),
    "c.png": file({ ensure: { ok: false, reason: "cache" } }),
    "d.png": file({ regular: false }),
    "e.svg": file({ hex: hexOf(unsafe), text: unsafe }),
    "big.svg": file({ size: 2 * 1024 * 1024, hex: hexOf("<svg></svg>"), text: "<svg></svg>" }),
  });
  const tree = m.tree();
  const texts = rowText(tree);
  for (const name of ["u.png", "c.png", "d.png", "e.svg", "big.svg"]) assert.ok(texts.some((r) => r.includes(`Cannot show ${name}`)), `${name}: ${texts}`);
  assert.deepEqual(images(tree), []);
  for (const [n, rel] of [[0, "u.png"], [1, "c.png"], [3, "e.svg"]]) {
    findById(m.tree(), `note-image-open-${n}`).onClick({}, m.cx);
    await settle();
    assert.equal(calls(m.io, "openFile").at(-1)[1], `${VAULT}/${rel}`, rel);
  }
  assert.ok(calls(m.io, "openFile").every(([, p]) => !p.includes("herdsidian-cache")));
});

test("AC11 control: a safe SVG shows as an image", async () => {
  const safe = '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="150"><rect width="10" height="10" fill="red"/></svg>';
  const m = await show("![[e.svg]]\n", { "e.svg": file({ hex: hexOf(safe), text: safe }) });
  const [img] = images(m.tree());
  assert.ok(img, `rows ${rowText(m.tree())}`);
  assert.match(img.path, /^herdsidian-cache\/images\/.+\.svg$/);
});

// AC4
test("AC4: a remote image is never fetched: no locate, no ensure, no image node; its row opens the URL in the browser", async () => {
  const url = "https://example.com/a/b.png?q=1";
  const m = await show(`Before\n\n![Diagram](${url})\n\nAfter\n`, {});
  const followed = [];
  const follow = m.view.follow.bind(m.view);
  m.view.follow = (u, cx) => { followed.push(u); return follow(u, cx); };
  const tree = m.tree();
  assert.deepEqual(calls(m.io, "locate"), []);
  assert.deepEqual(calls(m.io, "ensure"), []);
  assert.deepEqual(images(tree), []);
  assert.ok(textViews(tree).every((v) => !/!\[[^\]]*\]\(https?:/.test(v.arg.markdown)), "no text view holds the URL as an image");
  const row = findById(tree, "note-image-remote-0");
  assert.ok(text(row).includes("Remote image · example.com"), text(row));
  assert.ok(text(row).includes("Diagram"), "the alt text");
  clickable(row).onClick({}, m.cx);
  await settle();
  assert.deepEqual(followed, [url]);
  assert.ok(execs.some(([program, args]) => program === "open" && args[0] === url), JSON.stringify(execs));
});

test("AC4 control: a local image in the same note is loaded", async () => {
  const m = await show("![x](https://example.com/a.png)\n\n![[a.png]]\n", { "a.png": file() });
  assert.equal(calls(m.io, "locate").length, 1);
  assert.equal(ensured(m.io, "a.png").length, 1);
  assert.equal(images(m.tree()).length, 1);
});

// AC13
test("AC13: a click on an image opens the vault file's real path in the system viewer", async () => {
  const m = await show("![[a.png]]\n", { "a.png": file({ real: `${VAULT}/att/real-a.png` }) });
  clickable(box(m.tree(), 0)).onClick({}, m.cx);
  await settle();
  assert.deepEqual(calls(m.io, "openFile").map(([, p]) => p), [`${VAULT}/att/real-a.png`]);
});

test("AC13: an image inside a link follows the link and does not open the file", async () => {
  const m = await show("[![alt](a.png)](Note.md)\n", { "a.png": file() });
  const followed = [];
  m.view.follow = (u) => { followed.push(u); };
  clickable(box(m.tree(), 0)).onClick({}, m.cx);
  await settle();
  assert.deepEqual(followed, ["Note.md"]);
  assert.deepEqual(calls(m.io, "openFile"), []);
});

test("AC13: a right-click opens one image menu with the real path and stops propagation; Reveal runs once through shared()", async () => {
  const m = await show("![[a.png]]\n", { "a.png": file() });
  const stops = [];
  const before = state.overlays.length;
  rightOf(box(m.tree(), 0))({ position: { x: 10, y: 10 } }, { ...m.cx, stop_propagation: () => stops.push(1) });
  await settle();
  assert.equal(state.overlays.length, before + 1);
  assert.equal(stops.length, 1);
  const model = state.overlays.at(-1).spec.props.textMenu;
  assert.deepEqual(model.items.filter((r) => !r.sep && !r.disabled).map((r) => r.label), ["Copy image path", "Reveal in Finder"]);
  assert.equal(model.texts["copy-image-path"], `${VAULT}/a.png`);
  assert.deepEqual(model.target, { surface: "image", note: NOTE, n: 0 });
  assert.equal(state.shared[TEXT_ACTION_KEY], undefined, "no request before a row is chosen");
  // The popup: the person chooses Reveal in Finder.
  state.props = { overlay: "o1", textMenu: model };
  const popup = new TextMenu(fakeCx());
  findById(popup.render(), "text-menu-reveal-image").onClick({}, fakeCx());
  state.props = {};
  const request = state.shared[TEXT_ACTION_KEY];
  assert.equal(request.op, "reveal-image");
  assert.deepEqual(request.target, { surface: "image", note: NOTE, n: 0 });
  assert.equal(JSON.stringify(request).includes("/"), false, "the request holds no path");
  m.tree();
  await settle();
  m.tree();
  await settle();
  assert.deepEqual(calls(m.io, "revealFile").map(([, p]) => p), [`${VAULT}/a.png`]);
});

test("AC13: a right-click on a missing image opens nothing (control: the shown image beside it opens one)", async () => {
  const m = await show("![[a.png]]\n\n![[gone.png]]\n", { "a.png": file() });
  const before = state.overlays.length;
  rightOf(box(m.tree(), 0))({ position: { x: 1, y: 1 } }, m.cx);
  await settle();
  assert.equal(state.overlays.length, before + 1, "control");
  const right = rightOf(findById(m.tree(), "note-image-row-1"));
  right?.({ position: { x: 1, y: 1 } }, m.cx);
  await settle();
  assert.equal(state.overlays.length, before + 1);
});

// AC2, Q7
test("Q7: a file embed is today's code name until it resolves, then a hsfile link in the same view that opens the file", async () => {
  const io = vaultIo({ "x.pdf": file() });
  const held = io.hold("locate");
  const m = await mountNote({ text: "See ![[x.pdf]] here\n", io });
  m.tree();
  await settle();
  const first = textViews(m.tree()).find((v) => v.arg.markdown.includes("x.pdf"));
  assert.ok(first.arg.markdown.includes("`x.pdf`") && !first.arg.markdown.includes("hsfile"), first.arg.markdown);
  held.release();
  await settle();
  const linked = textViews(m.tree()).find((v) => v.arg.markdown.includes("x.pdf"));
  assert.equal(linked.arg.id, first.arg.id);
  // The file-link scheme carries the model's nonce (ruling "OK los 4 puntos" (2)): hsfile-<nonce>:<n>.
  const url = linked.arg.markdown.match(/\[`x\.pdf`\]\((hsfile-[^:]+:0)\)/)?.[1];
  assert.ok(url, linked.arg.markdown);
  handler(linked, "on_link_click")(url, m.cx);
  await settle();
  assert.deepEqual(calls(m.io, "openFile").map(([, p]) => p), [`${VAULT}/x.pdf`]);
  assert.deepEqual(calls(m.io, "ensure"), [], "a file embed is not copied");
});

test("Q7: a file embed that does not resolve stays the code name and hsfile opens nothing (control: one that resolves)", async () => {
  const m = await show("See ![[x.pdf]] and ![[y.pdf]] here\n", { "x.pdf": file() });
  const view = textViews(m.tree()).find((v) => v.arg.markdown.includes("y.pdf"));
  const nonce = view.arg.markdown.match(/\[`x\.pdf`\]\(hsfile-([^:]+):0\)/)?.[1];
  assert.ok(nonce, `control: ${view.arg.markdown}`);
  assert.ok(view.arg.markdown.includes("`y.pdf`") && !/\(hsfile-[^:]+:1\)/.test(view.arg.markdown));
  // The model's own scheme with y.pdf's number: a link that would open it, had it resolved.
  handler(view, "on_link_click")(`hsfile-${nonce}:1`, m.cx);
  await settle();
  assert.deepEqual(calls(m.io, "openFile"), []);
  assert.ok(!execs.some(([program]) => program === "open" || program === "xdg-open"));
});

test("a table image is a hsimg link that opens its file", async () => {
  const m = await show("| a | b |\n|---|---|\n| ![[t.png]] | x |\n", { "t.png": file() });
  const view = textViews(m.tree()).find((v) => v.arg.markdown.includes("hsimg:0"));
  assert.ok(view, textViews(m.tree()).map((v) => v.arg.markdown).join("\n"));
  handler(view, "on_link_click")("hsimg:0", m.cx);
  await settle();
  assert.deepEqual(calls(m.io, "openFile").map(([, p]) => p), [`${VAULT}/t.png`]);
});

// AC14 (D1: a selection ends at the image)
test("AC14: a selection in the second text part gives that part's menu; a link click in a part follows it", async () => {
  const m = await show("First part\n\n![[a.png]]\n\nOutro **bold** text\n", { "a.png": file() });
  const second = textViews(m.tree())[1];
  const range = { start: 6, end: 14 };
  handler(second, "on_selection_change")({ text: "bold", range }, m.cx);
  const menu = findById(m.tree(), "notes-read-menu");
  handler(menu, "on_mouse_down", "right")({ position: { x: 5, y: 5 } }, m.cx);
  const model = state.overlays.at(-1).spec.props.textMenu;
  assert.equal(model.texts.copy, "bold");
  assert.equal(model.texts["copy-md"], second.arg.markdown.slice(range.start, range.end));
  assert.deepEqual(model.target, { surface: "read", note: NOTE });
  const followed = [];
  m.view.follow = (u) => { followed.push(u); };
  handler(textViews(m.tree())[1], "on_link_click")("note:Other", m.cx);
  assert.deepEqual(followed, ["note:Other"]);
});

test("AC14: the reader gets no new pointer handler; the wrapper only adds on_size_change", async () => {
  const base = await mountNote({ text: "First part\n\nOutro\n" });
  const baseTree = base.tree();
  const wrapper = handlerNames(findById(baseTree, "notes-read-menu"));
  const m = await show("First part\n\n![[a.png]]\n\nOutro\n", { "a.png": file() });
  const tree = m.tree();
  assert.deepEqual(handlerNames(findById(tree, "notes-read")), handlerNames(findById(baseTree, "notes-read")));
  assert.equal(handlerNames(findById(tree, "notes-read")).some((h) => /^(on_scroll_wheel|on_key_down|on_mouse_down:.*|on_mouse_up:.*|track_focus)$/.test(h)), false);
  assert.deepEqual(handlerNames(findById(tree, "notes-read-menu")), [...wrapper, "on_size_change"].sort());
});

// Marks with images
test("marks: the changed block with an image is tinted and holds its parts; the image keeps note-image-<n>", async () => {
  const note = "# Title\n\nFirst\n\nSee ![[a.png]] here\n\nThird\n";
  const m = await show(note, { "a.png": file() });
  await outside(m, note.replace("See", "Look"));
  m.tree();
  await settle();
  const tree = m.tree();
  const marked = walk(findById(tree, "notes-read")).filter((n) => n.calls?.some(([name]) => name === "relative"));
  assert.equal(marked.length, 1);
  assert.ok(findById(marked[0], "note-image-0"), "the image is in the marked block");
  const partIds = textViews(marked[0]).map((v) => v.arg.id);
  assert.ok(partIds.length >= 1 && partIds.every((id) => /^md-n\.md-2-p\d+$/.test(id)), `${partIds}`);
  assert.ok(textViews(marked[0]).some((v) => v.arg.markdown.includes("Look")));
  const plain = textViews(tree).filter((v) => !partIds.includes(v.arg.id));
  assert.deepEqual(plain.map((v) => v.arg.id), [0, 1, 3].map((i) => `md-${NOTE}-${i}`));
  assert.deepEqual(plain.map((v) => v.arg.markdown), [0, 1, 3].map((i) => m.view.marks.rendered[i]));
  assert.equal(images(tree).length, 1);
});

test("marks: a click on an image drawn before the marks cleared still opens the file (stale node)", async () => {
  const note = "# Title\n\nSee ![[a.png]] here\n";
  const m = await show(note, { "a.png": file() });
  await outside(m, note.replace("See", "Look"));
  m.tree();
  await settle();
  const node = clickable(box(m.tree(), 0));
  m.view.clearMarks(m.cx);
  assert.equal(m.view.marks, null);
  node.onClick({}, m.cx);
  await settle();
  assert.deepEqual(calls(m.io, "openFile").map(([, p]) => p), [`${VAULT}/a.png`]);
});

// Stale nodes: a press on a node drawn for another note or another rev does nothing.
test("stale node: an image click from the previous note opens nothing", async () => {
  const m = await show("![[a.png]]\n", { "a.png": file(), "b.png": file() });
  const node = clickable(box(m.tree(), 0));
  await openOther(m, "![[b.png]]\n");
  node.onClick({}, m.cx);
  await settle();
  assert.deepEqual(calls(m.io, "openFile"), []);
  // Control: the node drawn for the open note opens its file.
  clickable(box(m.tree(), 0)).onClick({}, m.cx);
  await settle();
  assert.deepEqual(calls(m.io, "openFile").map(([, p]) => p), [`${VAULT}/b.png`]);
});

test("stale node: an image click from an earlier rev of the same note opens nothing", async () => {
  const m = await show("![[a.png]]\n", { "a.png": file() });
  const node = clickable(box(m.tree(), 0));
  m.view.setMode("read");
  await settle();
  node.onClick({}, m.cx);
  await settle();
  assert.deepEqual(calls(m.io, "openFile"), []);
});

test("stale node: an image right-click from the previous note opens no menu", async () => {
  const m = await show("![[a.png]]\n", { "a.png": file(), "b.png": file() });
  const right = rightOf(box(m.tree(), 0));
  await openOther(m, "![[b.png]]\n");
  const before = state.overlays.length;
  right({ position: { x: 1, y: 1 } }, m.cx);
  await settle();
  assert.equal(state.overlays.length, before);
});

test("stale node: an Open pill from the previous note opens nothing", async () => {
  const m = await show("![[a.png]]\n", { "a.png": file({ size: 20971521 }), "b.png": file({ size: 20971521 }) });
  const open = findById(m.tree(), "note-image-open-0");
  await openOther(m, "![[b.png]]\n");
  open.onClick({}, m.cx);
  await settle();
  assert.deepEqual(calls(m.io, "openFile"), []);
});

test("stale node: a remote row from the previous note opens nothing", async () => {
  const m = await show("![x](https://example.com/a.png)\n", {});
  const row = clickable(findById(m.tree(), "note-image-remote-0"));
  await openOther(m, "![y](https://example.org/b.png)\n");
  row.onClick({}, m.cx);
  await settle();
  assert.deepEqual(execs.filter(([program]) => program === "open"), []);
});

test("stale node: a Show image press from the previous note loads nothing", async () => {
  const { LIMITS } = await lazy.model();
  const count = LIMITS.perNote + 1;
  const files = {};
  for (let i = 0; i < count; i++) { files[`i${i}.png`] = file(); files[`j${i}.png`] = file(); }
  const list = (p) => Array.from({ length: count }, (_, i) => `![[${p}${i}.png]]`).join("\n\n");
  const m = await show(`${list("i")}\n`, files);
  const showNode = clickable(findById(m.tree(), `note-image-show-${LIMITS.perNote}`));
  await openOther(m, `${list("j")}\n`);
  const before = calls(m.io, "ensure").length;
  showNode.onClick({}, m.cx);
  await settle();
  assert.equal(calls(m.io, "ensure").length, before);
});

// AC15
test("AC15: past the limit images wait behind Show image; a click loads that one only", async () => {
  const { LIMITS } = await lazy.model();
  const count = LIMITS.perNote + 3;
  const files = {};
  for (let i = 0; i < count; i++) files[`i${i}.png`] = file();
  const m = await show(`${Array.from({ length: count }, (_, i) => `![[i${i}.png]]`).join("\n\n")}\n`, files);
  assert.equal(calls(m.io, "locate").length, LIMITS.perNote);
  assert.deepEqual(calls(m.io, "locate").map(([, , rels]) => rels[0]), Array.from({ length: LIMITS.perNote }, (_, i) => `i${i}.png`));
  let tree = m.tree();
  assert.equal(rowText(tree).filter((r) => r.includes("Show image")).length, 3);
  for (const n of [LIMITS.perNote, LIMITS.perNote + 1, LIMITS.perNote + 2]) assert.ok(findById(tree, `note-image-show-${n}`), `show ${n}`);
  clickable(findById(tree, `note-image-show-${LIMITS.perNote + 1}`)).onClick({}, m.cx);
  await settle();
  assert.equal(calls(m.io, "locate").length, LIMITS.perNote + 1);
  assert.equal(ensured(m.io, `i${LIMITS.perNote + 1}.png`).length, 1);
  assert.equal(ensured(m.io, `i${LIMITS.perNote}.png`).length, 0);
  tree = m.tree();
  assert.equal(images(tree).length, LIMITS.perNote + 1);
  assert.equal(rowText(tree).filter((r) => r.includes("Show image")).length, 2);
});

test("AC15: a remote image and a file embed do not use a place", async () => {
  const { LIMITS } = await lazy.model();
  const files = { "doc.pdf": file() };
  for (let i = 0; i < LIMITS.perNote; i++) files[`i${i}.png`] = file();
  const body = Array.from({ length: LIMITS.perNote }, (_, i) => `![[i${i}.png]]`).join("\n\n");
  const m = await show(`![r](https://example.com/r.png)\n\n![[doc.pdf]]\n\n${body}\n`, files);
  assert.equal(calls(m.io, "ensure").length, LIMITS.perNote);
  assert.equal(rowText(m.tree()).filter((r) => r.includes("Show image")).length, 0);
});

// AC17
test("AC17: a new width, a theme swap and the glass switch resize the images with no new io call", async () => {
  const { columnOf } = await lazy.model();
  const m = await show("![[a.png]]\n", { "a.png": file() });
  const ioCount = m.io.calls.length;
  for (const width of [700, 300]) {
    handler(findById(m.tree(), "notes-read-menu"), "on_size_change")({ width, height: 800 }, m.cx);
    await settle();
    sized(images(m.tree())[0], columnOf({ measured: width }), { w: 1234, h: 777 });
  }
  await withThemes([themeOf("catppuccin_light"), themeOf("carbon", { glass: true })], async () => {
    m.tree();
    await settle();
    sized(images(m.tree())[0], columnOf({ measured: 300 }), { w: 1234, h: 777 });
  });
  await settle();
  assert.equal(m.io.calls.length, ioCount);
});

// AC10
test("AC10: a missing image shows after a watch batch brings the file; images already shown are not loaded again", async () => {
  const files = { "a.png": file() };
  const m = await show("![[a.png]]\n\n![[b.png]]\n", files);
  assert.ok(rowText(m.tree()).some((r) => r.includes("Image not found: b.png")));
  const index = calls(m.io, "vaultIndex").length, locate = calls(m.io, "locate").length;
  files["b.png"] = file();
  m.view.images.changed([`${VAULT}/b.png`], m.cx);
  await settle();
  assert.equal(calls(m.io, "vaultIndex").length, index + 1);
  assert.equal(calls(m.io, "locate").length, locate + 1);
  assert.equal(ensured(m.io, "a.png").length, 1);
  assert.equal(ensured(m.io, "b.png").length, 1);
  assert.equal(images(m.tree()).length, 2);
});

test("AC10: a watch batch while no image is missing reads nothing", async () => {
  const m = await show("![[a.png]]\n", { "a.png": file() });
  const before = m.io.calls.length;
  m.view.images.changed([`${VAULT}/other.png`], m.cx);
  await settle();
  assert.equal(m.io.calls.length, before);
});

// Re-read
test("re-read: Read again and opening the note again locate the files again", async () => {
  const m = await show("![[a.png]]\n", { "a.png": file() });
  m.view.setMode("read");
  m.tree();
  await settle();
  assert.equal(calls(m.io, "locate").length, 2);
  m.view.open(NOTE, m.cx);
  await settle();
  m.tree();
  await settle();
  assert.equal(calls(m.io, "locate").length, 3);
});

test("re-read: a ready image stays drawn while it is checked; a new mtime gives a new cache path", async () => {
  const files = { "a.png": file() };
  const m = await show("![[a.png]]\n", files);
  const [old] = images(m.tree());
  const held = m.io.hold("locate");
  files["a.png"].mtime = MTIME + 500;
  m.view.setMode("read");
  m.tree();
  await settle();
  const during = m.tree();
  assert.equal(images(during).length, 1);
  assert.ok(!rowText(during).some((r) => r.includes("Loading")), "no Loading row in between");
  held.release();
  await settle();
  const [now] = images(m.tree());
  const name = calls(m.io, "ensure").at(-1)[1].name;
  assert.notEqual(now.path, old.path);
  assert.equal(now.path, `herdsidian-cache/images/${name}`);
});

// AC20
test("AC20: a cache hit copies nothing and shows the image", async () => {
  const m = await show("![[a.png]]\n", { "a.png": file({ ensure: { ok: true, copied: false, hex: pngHex(1234, 777) } }) });
  assert.equal(images(m.tree()).length, 1);
});

test("AC20: a cache folder that cannot be made gives each image 'Cannot show' with Open, and the text still reads", async () => {
  const fail = { ok: false, reason: "cache" };
  const m = await show("Alpha\n\n![[a.png]]\n\nBeta\n\n![[b.png]]\n\nGamma\n", { "a.png": file({ ensure: fail }), "b.png": file({ ensure: fail }) });
  const tree = m.tree();
  const texts = rowText(tree);
  assert.ok(texts.some((r) => r.includes("Cannot show a.png")) && texts.some((r) => r.includes("Cannot show b.png")), `${texts}`);
  assert.ok(findById(tree, "note-image-open-0") && findById(tree, "note-image-open-1"));
  const all = textViews(tree).map((v) => v.arg.markdown).join("\n");
  for (const word of ["Alpha", "Beta", "Gamma"]) assert.ok(all.includes(word), word);
  assert.deepEqual(images(tree), []);
});

// AC21
test("AC21: after a full load shared() equals a baseline mount; nothing about images is in it until Reveal is chosen", async () => {
  const base = await mountNote({ text: "# T\n" });
  base.tree();
  await settle();
  const baseline = structuredClone(state.shared);
  const m = await show("# T\n\n![[a.png]]\n", { "a.png": file() });
  m.tree();
  await settle();
  assert.deepEqual(Object.keys(state.shared).sort(), Object.keys(baseline).sort());
  for (const key of Object.keys(baseline)) assert.deepEqual(state.shared[key], baseline[key], key);
  const dump = JSON.stringify(state.shared);
  for (const bad of [`${VAULT}/a.png`, "herdsidian-cache", "a.png"]) assert.ok(!dump.includes(bad), bad);
  assert.doesNotMatch(dump, /hs-[0-9a-f]{16}/);
  rightOf(box(m.tree(), 0))({ position: { x: 1, y: 1 } }, m.cx);
  await settle();
  assert.equal(state.shared[TEXT_ACTION_KEY], undefined, "opening the menu writes no request");
  state.props = { overlay: "o1", textMenu: state.overlays.at(-1).spec.props.textMenu };
  findById(new TextMenu(fakeCx()).render(), "text-menu-reveal-image").onClick({}, fakeCx());
  state.props = {};
  assert.deepEqual(state.shared[TEXT_ACTION_KEY].target, { surface: "image", note: NOTE, n: 0 });
});

// AC22
test("AC22: edit mode is the source as typed with no image; back to read draws the images at once", async () => {
  const note = "Text\n\n![[a.png]]\n";
  const m = await show(note, { "a.png": file() });
  const [shown] = images(m.tree());
  m.view.setMode("edit");
  const edit = m.tree();
  assert.deepEqual(images(edit), []);
  assert.equal(walk(edit).find((n) => n.kind === "editor").arg.value(), note);
  m.view.setMode("read");
  assert.deepEqual(images(m.tree()), [shown], "from the kept states, before any load");
});

// Cleanup
test("cleanup: the first load calls cleanCache once before the first ensure; a second note does not call it again", async () => {
  const m = await show("![[a.png]]\n", { "a.png": file(), "b.png": file() });
  const names = m.io.calls.map(([n]) => n);
  assert.equal(calls(m.io, "cleanCache").length, 1);
  assert.ok(names.indexOf("cleanCache") < names.indexOf("ensure"), `${names}`);
  await openOther(m, "![[b.png]]\n");
  assert.equal(ensured(m.io, "b.png").length, 1);
  assert.equal(calls(m.io, "cleanCache").length, 1);
});

test("cleanup: a copy that takes the known total over the limit cleans again, keeping the open note's images", async () => {
  const { LIMITS } = await lazy.model();
  const m = await show("![[a.png]]\n", { "a.png": file() }, { io: { cleanCache: () => ({ removed: 0, bytes: LIMITS.cacheBytes - 10 }) } });
  const name = ensured(m.io, "a.png")[0][1].name;
  const cleans = calls(m.io, "cleanCache");
  assert.equal(cleans.length, 2);
  assert.ok([...cleans[1][1]].includes(name), `keep ${[...cleans[1][1]]}`);
});

test("cleanup control: a copy that stays under the limit does not clean again", async () => {
  const m = await show("![[a.png]]\n", { "a.png": file() });
  assert.equal(ensured(m.io, "a.png").length, 1);
  assert.equal(calls(m.io, "cleanCache").length, 1);
});

// Interleavings around a held io call
test("interleaving: the note closes while locate waits; nothing is copied or drawn after", async () => {
  const io = vaultIo({ "a.png": file() });
  const held = io.hold("locate");
  const m = await mountNote({ text: "![[a.png]]\n", io });
  m.tree();
  await settle();
  m.view.close();
  held.release();
  await settle();
  assert.deepEqual(calls(io, "ensure"), []);
  assert.deepEqual(images(m.tree()), []);
  // Control: the note opened again loads and shows the image.
  m.view.open(NOTE, m.cx);
  await settle();
  m.tree();
  await settle();
  assert.equal(calls(io, "ensure").length, 1);
  assert.equal(images(m.tree()).length, 1);
});

test("interleaving: another note opens while ensure waits; the old result is dropped", async () => {
  const io = vaultIo({ "a.png": file(), "b.png": file() });
  const held = io.hold("ensure");
  const m = await mountNote({ text: "![[a.png]]\n", io });
  m.tree();
  await settle();
  await openOther(m, "![[b.png]]\n");
  held.release();
  await settle();
  const tree = m.tree();
  const bName = ensured(io, "b.png")[0][1].name;
  assert.deepEqual(images(tree).map((i) => i.path), [`herdsidian-cache/images/${bName}`]);
  // Back to the first note with its locate held: the dropped copy left no state, so it is Loading, not drawn.
  const again = io.hold("locate");
  m.view.open(NOTE, m.cx);
  await settle();
  m.tree();
  await settle();
  assert.deepEqual(images(m.tree()), []);
  assert.ok(rowText(m.tree()).some((r) => r.includes("Loading a.png…")));
  again.release();
  await settle();
});

test("interleaving: the vault changes while vaultIndex waits; nothing is located in the old vault", async () => {
  // Control: the same held read, released with the vault unchanged, locates in it.
  const kept = vaultIo({ "a.png": file() });
  const wait = kept.hold("vaultIndex");
  const c = await mountNote({ text: "![[a.png]]\n", io: kept });
  c.tree();
  await settle();
  wait.release();
  await settle();
  assert.equal(calls(kept, "locate").filter(([, vault]) => vault === VAULT).length, 1, "control");
  const io = vaultIo({ "a.png": file() });
  const held = io.hold("vaultIndex");
  const m = await mountNote({ text: "![[a.png]]\n", io });
  m.tree();
  await settle();
  m.view.setVault("/vault/other", m.cx);
  held.release();
  await settle();
  assert.deepEqual(calls(io, "locate").filter(([, vault]) => vault === VAULT), []);
  assert.deepEqual(calls(io, "ensure"), []);
});

test("interleaving: Edit then Read while a load waits ends in one load and one ensure for the file", async () => {
  const io = vaultIo({ "a.png": file() });
  const held = io.hold("ensure");
  const m = await mountNote({ text: "![[a.png]]\n", io });
  m.tree();
  await settle();
  m.view.setMode("edit");
  m.tree();
  m.view.setMode("read");
  m.tree();
  await settle();
  held.release();
  await settle();
  m.tree();
  await settle();
  assert.equal(ensured(io, "a.png").length, 1);
  assert.equal(images(m.tree()).length, 1);
});

test("interleaving: two renders before the spawn runs start one load", async () => {
  const io = vaultIo({ "a.png": file() });
  const m = await mountNote({ text: "![[a.png]]\n", io });
  m.tree();
  m.tree();
  await settle();
  assert.equal(calls(io, "locate").length, 1);
  assert.equal(calls(io, "ensure").length, 1);
});

test("interleaving: watch batches while a load runs give one coalesced re-read", async () => {
  const files = {};
  const io = vaultIo(files);
  const held = io.hold("vaultIndex");
  const m = await mountNote({ text: "![[b.png]]\n", io });
  m.tree();
  await settle();
  files["b.png"] = file();
  m.view.images.changed([`${VAULT}/b.png`], m.cx);
  m.view.images.changed([`${VAULT}/b.png`], m.cx);
  // The first read answers with the list from before the file came.
  held.release({ index: indexFiles([NOTE]), folder: null });
  await settle();
  m.tree();
  await settle();
  assert.equal(calls(io, "vaultIndex").length, 2);
  assert.equal(images(m.tree()).length, 1);
});

test("interleaving: Show image pressed twice before its load ends copies once", async () => {
  const { LIMITS } = await lazy.model();
  const count = LIMITS.perNote + 1;
  const files = {};
  for (let i = 0; i < count; i++) files[`i${i}.png`] = file();
  const m = await show(`${Array.from({ length: count }, (_, i) => `![[i${i}.png]]`).join("\n\n")}\n`, files);
  const held = m.io.hold("ensure");
  const node = clickable(findById(m.tree(), `note-image-show-${LIMITS.perNote}`));
  node.onClick({}, m.cx);
  node.onClick({}, m.cx);
  await settle();
  held.release();
  await settle();
  assert.equal(ensured(m.io, `i${LIMITS.perNote}.png`).length, 1);
  assert.equal(images(m.tree()).length, count);
});
