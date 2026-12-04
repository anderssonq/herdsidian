// The diff selection by character as drawn in the Changes tab and the Git tab (spec .spec/herdsidian-diff-selection-specification.md,
// S1 to S11, the rulings T1 to T17 and C1 to C10): press, move and release on diff-code, the part of the row under the fill, double
// and triple click, the rulers, copy, Escape, the right-click menu, Send, edge scrolling, what clears the selection, and the handles. Both tabs run through their kits (changes-actions-kit
// builds on git-kit and changes-kit). The pure rules are in diff-select.test.js; the colors in diff-select-contrast.test.js.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

// ⌘C is read from window()?.platform (T12). The stub is captured when the first mod loads: set it before that.
await import("./support/mod-stubs.js");
let platform = "macos";
globalThis.__herdsidianStubs.herdr.window = () => ({ platform, titlebar: "none", fullscreen: false });

const K = await import("./support/changes-actions-kit.js");
const G = await import("./support/git-kit.js");
const lib = await import("../lib/tokens.js");
const { TextMenus } = await import("../mods/herdsidian/text-menu-main.js");
const { TextMenu } = await import("../mods/herdsidian/text-menu-view.js");
const { TEXT_ACTION_KEY } = await import("../mods/herdsidian/text-menu.js");
const { state, settle, findById, walk, texts, fakeCx, during, reset, world, rowsOf, fakeChanges, mountBoth, FULL, fakeRepo, fakeOps } = K;
const { mountGit, commitsOf, listHandles } = G;
const { CHAR_W, numWidth, SIGN_W } = await import("../mods/herdsidian/diff.js");

const ROOT = "/work/repo";
const W = 800, H = 300, ROW = 20;
const EX = 120; // an x past the text of a short line, outside the gutter
// Where the code of a cell starts, in px from the left of diff-code: the number columns and the sign come first (NW is two digits).
const NW = numWidth([]);
const START = { unified: 2 * NW + SIGN_W, left: NW + SIGN_W, right: (W - 1) / 2 + 1 + NW + SIGN_W };

beforeEach(() => {
  reset();
  platform = "macos";
  patches.current = fixtures();
  Object.assign(state, { toasts: [], overlays: [], closed: [], props: {}, shared: {}, runs: [], viewport: { width: 1440, height: 900 } });
});

const live = [];
// Ends a drag and leaves the tab, so no edge-scroll task outlives its test.
afterEach(() => {
  for (const s of live.splice(0)) {
    try { up(s, 0, 0); } catch { /* the handler may not exist yet */ }
    try { leave(s); } catch { /* nothing to leave */ }
  }
});

// ---- Fixtures ----

const patch = (path, ...body) => [`diff --git a/${path} b/${path}`, "index 1111111..2222222 100644", `--- a/${path}`, `+++ b/${path}`, ...body, ""].join("\n");
// Unified rows: 0 title, 1 keep, 2 old line, 3 old two, 4 new line, 5 new two, 6 tail, 7 more, 8 title, 9 c20, 10 added, 11 c21, 12 c22.
// Split rows: 0 title, 1 keep, 2 old line | new line, 3 old two | new two, 4 tail, 5 more, 6 title, 7 c20, 8 filler | added, 9 c21, 10 c22.
const A = ["@@ -1,5 +1,5 @@ function main() {", " keep", "-old line", "-old two", "+new line", "+new two", " tail", " more",
  "@@ -20,3 +22,4 @@ other", " c20", "+added", " c21", " c22"];
const B = ["@@ -1,2 +1,2 @@", " same", "-before", "+after"];
// A line of 99 characters: three rows at 42 columns (code width 400: 42, 42 and 15), two at 94 (800).
const LONG = `A${"b".repeat(48)}M${"c".repeat(49)}`;
const WRAP = ["@@ -1,2 +1,3 @@", " head", `+${LONG}`, " foot"];
const BLANK = ["@@ -1,2 +1,3 @@", " ", "+\t", " "];
const DEL = ["@@ -1,3 +1 @@", "-gone one", "-gone two", " stays"];
const BIG = ["@@ -0,0 +1,60 @@", ...Array.from({ length: 60 }, (_, i) => `+line ${i + 1}`)];
const RENAMED = ["@@ -1 +1,2 @@", " same", "+more"];
// Unified rows: 0 title, 1 "alpha beta", 2 an empty line, 3 "gamma delta", 4 "old text", 5 "new text" (the word tint is "old" and "new").
const TEXT = ["@@ -1,4 +1,4 @@", " alpha beta", " ", " gamma delta", "-old text", "+new text"];
// Words: 0 title, 1 "naïve_1x   foo(bar)" (words at 0-8, 11-14, 15-18, spaces at 8-11), 2 "漢字 ok", 3 "\tx\ty" (added).
const WORDS = ["@@ -1,2 +1,3 @@", " naïve_1x   foo(bar)", " 漢字 ok", "+\tx\ty"];
const BODIES = { "t.js": TEXT, "u.js": WORDS, "z.js": A, "a.js": A, "b.js": B, "w.js": WRAP, "e.js": BLANK, "d.js": DEL, "big.js": BIG, "r.js": RENAMED };
const STATS = { "a.js": [4, 2], "b.js": [1, 1], "big.js": [60, 0], "d.js": [0, 2], "e.js": [1, 0], "w.js": [1, 0], "z.js": [4, 2], "t.js": [1, 1], "u.js": [1, 0] };
const fixtures = () => Object.fromEntries(Object.entries(BODIES).map(([path, body]) => [path, patch(path, ...body)]));
const patches = { current: fixtures() };

const TABLE = Object.fromEntries(Object.entries(STATS).map(([path, [add, del]]) => [path, { xy: " M", add, del }]));
const HASH = `1a2b3c4${"e".repeat(33)}`;

const until = async (fn, what) => {
  for (let i = 0; i < 100; i++) {
    const value = fn();
    if (value) return value;
    await settle();
  }
  return assert.fail(`timed out waiting for ${what}`);
};
const quiet = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---- The harness: one object per open diff, the same calls for the Changes tab and the Git tab ----

const handlerOf = (node, name, button) => node?.calls.find(([n, a]) => n === name && (button === undefined || a[0] === button))?.[1].at(-1);
const run = (s, fn) => during(s.m.cx, fn);
const draw = (s) => (s.kind === "changes" ? s.m.render("changes") : s.m.render());
const vlist = (tree) => walk(tree).find((n) => n.kind === "vlist");
const leave = (s) => (s.kind === "changes" ? s.m.leave("changes") : s.m.leave());
const linesHandle = (s) => (s.kind === "changes" ? s.m.watch.handles?.lines : s.m.tab.handles?.lines);
const focusHandle = (s) => (s.kind === "changes" ? s.m.watch.handles.focus : s.m.tab.handles.focus);
const paneOf = (s) => (s.kind === "changes" ? s.m.changes.pane : s.m.tab.pane);
const hasBg = (node, color) => node.calls.some(([n, a]) => n === "bg" && a[0] === color);
const colorsIn = (node) => walk(node).flatMap((n) => n.calls.filter(([name]) => name === "text_color").map(([, args]) => args[0]));
const textSel = () => {
  if (typeof lib.textSelectTokens !== "function") assert.fail("lib/tokens.js has no export textSelectTokens");
  return lib.textSelectTokens(FULL);
};

async function pathShown(s, path) {
  return until(() => { const t = draw(s); return texts(findById(t, "diff-path") ?? { kids: [], calls: [] }).includes(path) && findById(t, "diff-code") && !texts(t).includes("Loading diff…") && t; }, `the diff of ${path}`);
}

// The code area measured and the list handle given a viewport and a content height, as the host would.
function fit(s, size = { width: W, height: H }) {
  const node = findById(draw(s), "diff-code");
  run(s, (c) => handlerOf(node, "on_size_change")(size, c));
  const count = vlist(draw(s)).arg.count, handle = linesHandle(s);
  if (handle) { handle.viewport = { width: size.width, height: size.height }; handle.content = { width: size.width, height: count * ROW }; }
}

async function openFile(s, path) {
  const node = findById(draw(s), s.kind === "changes" ? `change-${path}` : `git-file-${path}`);
  assert.ok(node, `the file ${path} is listed`);
  run(s, (c) => node.onClick(null, c));
  await pathShown(s, path);
}

function setMode(s, mode) {
  s.mode = mode;
  const node = findById(draw(s), `diff-mode-${mode}`);
  run(s, (c) => node.onClick(null, c));
}

// Changes: a fake git over the table; the kit's git answers an empty patch, so the patch read is answered here and counted.
async function openChanges({ table = TABLE, open = "a.js", mode = "unified", size } = {}) {
  fakeOps();
  const fake = fakeChanges({ root: ROOT, table });
  const inner = state.exec, reads = { patch: 0 };
  state.exec = async (cmd, args, opts = {}) => {
    if (cmd === "git" && args.includes("-U3")) {
      reads.patch++;
      return { stdout: patches.current[args.at(-1)] ?? "", stderr: "", code: 0 };
    }
    return inner(cmd, args, opts);
  };
  const m = mountBoth({ theme: FULL });
  const s = { kind: "changes", m, fake, reads, mode };
  live.push(s);
  const first = Object.keys(table)[0];
  await until(() => findById(m.render("changes"), `change-${first}`), "the list");
  run(s, (c) => handlerOf(findById(m.render("changes"), "tab-changes"), "on_size_change")({ width: W, height: 600 }, c));
  await openFile(s, open);
  setMode(s, mode);
  fit(s, size);
  return s;
}

// Git: one commit with the same files, the patches by `hash:path`.
async function openGit({ open = "a.js", mode = "unified", size } = {}) {
  const files = Object.entries(STATS).map(([path, [add, del]]) => ({ path, status: "modified", add, del }));
  const diffs = Object.fromEntries(Object.entries(BODIES).filter(([path]) => path !== "r.js").map(([path, body]) => [`${HASH}:${path}`, patch(path, ...body)]));
  const repo = fakeRepo({ commits: commitsOf(`${HASH} <- | Initial commit | Ada Lovelace <ada@example.com>`), files: { [HASH]: files },
    patches: diffs, branch: "main", refs: [{ kind: "local", name: "main", sha: HASH }] });
  fakeOps();
  const m = mountGit({ theme: FULL });
  const menus = new TextMenus({});
  m.host.textMenu = (e, c, model) => menus.open(e, c, model);
  const s = { kind: "git", m, repo, mode };
  live.push(s);
  m.render();
  await until(() => { const t = m.render(); return walk(t).some((n) => /^git-file-/.test(n.nodeId ?? "")) && t; }, "the commit's files");
  m.resize(m.render(), W, 700);
  await openFile(s, open);
  setMode(s, mode);
  fit(s, size);
  return s;
}

const OPEN = { changes: openChanges, git: openGit };
const KINDS = ["changes", "git"];

// ---- Pointer and keys ----

const BOUNDS = { x: 40, y: 120, width: W, height: H };
const mods = (shift = false) => ({ shift, control: false, alt: false, platform: false, function: false });
const item = (n, offset = 0) => n * ROW + ROW / 2 - offset; // the y of the middle of list item n
const codeNode = (s) => findById(draw(s), "diff-code");

function down(s, x, y, { shift = false, button = "left", clicks = 1 } = {}) {
  const fn = handlerOf(codeNode(s), "on_mouse_down", "left");
  if (!fn) assert.fail("diff-code has no on_mouse_down handler for the left button");
  run(s, (c) => fn({ button, click_count: clicks, position: { x: x + BOUNDS.x, y: y + BOUNDS.y }, local_position: { x, y }, bounds: BOUNDS, modifiers: mods(shift) }, c));
}
function move(s, x, y, { held = "left" } = {}) {
  const fn = handlerOf(codeNode(s), "on_window_mouse_move");
  if (!fn) assert.fail("diff-code has no on_window_mouse_move handler");
  run(s, (c) => fn({ position: { x: x + BOUNDS.x, y: y + BOUNDS.y }, local_position: { x, y }, bounds: BOUNDS, modifiers: mods(), ...(held ? { pressed_button: held } : {}) }, c));
}
function up(s, x, y) {
  const fn = handlerOf(codeNode(s), "on_window_mouse_up", "left");
  if (!fn) assert.fail("diff-code has no on_window_mouse_up handler for the left button");
  run(s, (c) => fn({ button: "left", click_count: 1, position: { x: x + BOUNDS.x, y: y + BOUNDS.y }, local_position: { x, y }, bounds: BOUNDS, modifiers: mods() }, c));
}
// The x of the boundary before character `col` of a cell, with the default widths (CHAR_W a character).
const X = (s, col, side = "right") => (s.mode === "split" ? START[side] : START.unified) + col * CHAR_W;
// An x just left of the code (the gutter): col 0, and one far right of any short text: its end.
const HOME = (s, side = "right") => X(s, 0, side) - 5;
const END = (s, side = "right") => X(s, 0, side) + 300;
// Press on list item `from`, move to list item `to`, release (unless `hold`). By default from the start of the first line to the
// end of the last one; `cols: [a, b]` presses at col a and moves to col b.
function drag(s, from, to, { side = "right", cols = null, hold = false, offset = 0 } = {}) {
  const x1 = cols ? X(s, cols[0], side) : HOME(s, side), x2 = cols ? X(s, cols[1], side) : END(s, side);
  down(s, x1, item(from, offset));
  move(s, x2, item(to, offset));
  if (!hold) up(s, x2, item(to, offset));
}

const keyEvent = (keystroke) => {
  const parts = keystroke.split("-"), set = new Set(parts.slice(0, -1));
  return { keystroke, key: parts.at(-1), modifiers: { control: set.has("ctrl"), alt: set.has("alt"), shift: set.has("shift"), platform: set.has("cmd"), function: false } };
};
// A keystroke on diff-view; true when a handler stopped its propagation.
function key(s, keystroke) {
  const before = s.m.stops.count;
  const node = findById(draw(s), "diff-view");
  run(s, (c) => handlerOf(node, "on_key_down")?.(keyEvent(keystroke), c));
  return s.m.stops.count > before;
}
const copyKey = () => (platform === "macos" ? "cmd-c" : "ctrl-c");
const clipboard = (s) => s.m.cx.clipboard;

// The nodes of a cell that hold the fill: the innermost ones.
const fillNodes = (cell, fill) => walk(cell).filter((n) => hasBg(n, fill)).filter((n) => !walk(n).slice(1).some((m) => hasBg(m, fill)));
const cellOf = (s, row, side) => (s.mode === "split" ? row.kids[side === "left" ? 0 : 2] : row);
// The selected characters of each list item on `side`, drawn under the fill: { item: text }. "" is a line with the mark only.
function partsOf(s, side = "right") {
  const fill = textSel().fill, tree = draw(s), out = {};
  rowsOf(tree, [0, vlist(tree).arg.count]).forEach((row, i) => {
    const cell = cellOf(s, row, side);
    if (!cell || typeof cell !== "object") return;
    const nodes = fillNodes(cell, fill);
    if (nodes.length) out[i] = nodes.map((n) => texts(n).join("")).join("");
  });
  return out;
}
// The list items with a selected part, in order.
const selected = (s, side = "right") => Object.keys(partsOf(s, side)).map(Number);
// Whether list item `i` shows the mark of an empty selected line: a fill node 4 px wide.
const marked = (s, i, side = "right") => {
  const tree = draw(s), row = rowsOf(tree, [0, vlist(tree).arg.count])[i];
  return fillNodes(cellOf(s, row, side), textSel().fill).some((n) => n.calls.some(([k, a]) => k === "w" && a[0] === 4));
};
const span = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

function rightClick(s, n, { x = 10 } = {}) {
  const tree = draw(s);
  const fn = vlist(tree).calls.find(([name]) => name === "on_item_secondary_click")?.[1][0];
  if (!fn) assert.fail("the list has no on_item_secondary_click");
  const before = state.overlays.length;
  run(s, (c) => fn(String(n), { position: { x: 50, y: 60 }, local_position: { x, y: 4 }, bounds: { width: W, height: ROW }, modifiers: mods() }, c));
  return state.overlays.length > before ? state.overlays.at(-1).spec.props.textMenu : null;
}
const ids = (model) => model.items.map((i) => (i.sep ? "-" : i.id));

// Simulates the host's scroll_to_item on the lines handle: the least movement that shows the row, kept inside the content.
function simulate(handle, y = 0) {
  handle.position = { x: 0, y };
  handle.moves = [];
  handle.scrolls.length = 0;
  handle.scroll_to_item = (index) => {
    handle.scrolls.push([index]);
    const top = index * ROW, v = handle.viewport.height, max = Math.max(0, handle.content.height - v);
    let next = handle.position.y;
    if (top < next) next = top;
    else if (top + ROW > next + v) next = top + ROW - v;
    next = Math.min(max, Math.max(0, next));
    handle.moves.push(next - handle.position.y);
    handle.position = { x: 0, y: next };
  };
  return handle;
}
const needHandle = (s) => {
  const handle = linesHandle(s);
  if (!handle) assert.fail("no handles.lines: the lines handle is made in init (T10)");
  return handle;
};

// ---- C1 C2 S1 S3 S4 T1: press, drag, release ----

for (const kind of KINDS) {
  const name = (text) => `${kind}: ${text}`;

  test(name("C1 a press, a drag and a release select characters from one boundary to another, down and up"), async () => {
    const s = await OPEN[kind]();
    down(s, X(s, 4), item(2));
    move(s, X(s, 3), item(5));
    assert.deepEqual(partsOf(s), { 2: "line", 3: "old two", 4: "new line", 5: "new" });
    up(s, X(s, 3), item(5));
    assert.deepEqual(partsOf(s), { 2: "line", 3: "old two", 4: "new line", 5: "new" }, "the release keeps it");
    assert.equal(key(s, copyKey()), true);
    assert.equal(clipboard(s).at(-1), "line\nold two\nnew line\nnew");
    down(s, X(s, 3), item(5));
    move(s, X(s, 4), item(2));
    up(s, X(s, 4), item(2));
    assert.deepEqual(partsOf(s), { 2: "line", 3: "old two", 4: "new line", 5: "new" }, "up gives the same part");
  });

  test(name("C1 a drag inside one line selects the characters between the two boundaries, to the left too"), async () => {
    const s = await OPEN[kind]();
    drag(s, 2, 2, { cols: [1, 5] });
    assert.deepEqual(partsOf(s), { 2: "ld l" });
    key(s, copyKey());
    assert.equal(clipboard(s).at(-1), "ld l");
    drag(s, 2, 2, { cols: [6, 2] });
    assert.deepEqual(partsOf(s), { 2: "d li" });
  });

  test(name("C1 the drag goes on outside the code area: left of the code is col 0, right of the text its end; it ends on the release anywhere"), async () => {
    const s = await OPEN[kind]();
    down(s, X(s, 2), item(2));
    move(s, -120, item(4));
    assert.deepEqual(partsOf(s), { 2: "d line", 3: "old two" }, "left of the area: col 0, and C4 leaves that line out");
    move(s, W + 500, item(5));
    assert.deepEqual(partsOf(s), { 2: "d line", 3: "old two", 4: "new line", 5: "new two" }, "right of the area: the end of the text");
    up(s, 5000, 5000);
    move(s, X(s, 1), item(9));
    assert.deepEqual(partsOf(s), { 2: "d line", 3: "old two", 4: "new line", 5: "new two" }, "after the release the pointer selects nothing more");
  });

  test(name("S1 a move with no left button ends the drag: a later move with the button down does not grow the selection"), async () => {
    const s = await OPEN[kind]();
    down(s, HOME(s), item(2));
    move(s, EX, item(4));
    assert.deepEqual(selected(s), span(2, 4));
    move(s, EX, item(6), { held: null });
    move(s, EX, item(9));
    assert.ok(Math.max(...selected(s)) < 9, `the drag ended: ${selected(s)}`);
  });

  test(name("T1 a drag starts after 4 px: a boundary reached in less is not a selection"), async () => {
    const s = await OPEN[kind]();
    const x0 = X(s, 2) + 3.7; // just left of the midpoint: boundary 2
    down(s, x0, item(2));
    move(s, x0 + 0.3, item(2));
    assert.deepEqual(partsOf(s), {}, "boundary 3 but under 4 px: no drag");
    move(s, x0 + 6, item(2));
    assert.deepEqual(partsOf(s), { 2: "d" }, "6 px: the drag, and boundary 3");
    up(s, x0 + 6, item(2));
  });

  test(name("C2 two equal positions are no selection: a drag that ends on its start selects nothing"), async () => {
    const s = await OPEN[kind]();
    down(s, X(s, 2), item(9));
    move(s, X(s, 2), item(9) + 6);
    assert.deepEqual(partsOf(s), {}, "6 px down, the same boundary");
    move(s, X(s, 3), item(9) + 6);
    assert.deepEqual(partsOf(s), { 9: "0" }, "positive control: the next boundary");
    move(s, X(s, 2), item(9));
    assert.deepEqual(partsOf(s), {}, "back on the start");
    up(s, X(s, 2), item(9));
    assert.equal(key(s, copyKey()), false);
  });

  test(name("S4 a press with no drag clears the selection and selects nothing; the key is not taken then"), async () => {
    const s = await OPEN[kind]();
    drag(s, 2, 5);
    assert.deepEqual(selected(s), span(2, 5));
    down(s, X(s, 1), item(8));
    up(s, X(s, 1), item(8));
    assert.deepEqual(partsOf(s), {});
    assert.equal(key(s, copyKey()), false);
    assert.deepEqual(clipboard(s), []);
  });

  test(name("C2 shift and a press select from the anchor, and extend from the same start"), async () => {
    const s = await OPEN[kind]();
    down(s, X(s, 2), item(2));
    up(s, X(s, 2), item(2));
    down(s, X(s, 3), item(5), { shift: true });
    up(s, X(s, 3), item(5));
    assert.deepEqual(partsOf(s), { 2: "d line", 3: "old two", 4: "new line", 5: "new" });
    down(s, X(s, 2), item(1), { shift: true });
    up(s, X(s, 2), item(1));
    assert.deepEqual(partsOf(s), { 1: "ep", 2: "ol" }, "from the same start, the other way");
    drag(s, 9, 10, { cols: [1, 2] });
    down(s, X(s, 2), item(12), { shift: true });
    up(s, X(s, 2), item(12));
    assert.deepEqual(partsOf(s), { 9: "20", 10: "added", 11: "c21", 12: "c2" }, "the start of a drag is the anchor too");
  });

  test(name("C2 shift with no anchor is a plain press"), async () => {
    const s = await OPEN[kind]();
    down(s, X(s, 2), item(4), { shift: true });
    up(s, X(s, 2), item(4));
    assert.deepEqual(partsOf(s), {});
    down(s, X(s, 3), item(7), { shift: true });
    up(s, X(s, 3), item(7));
    assert.deepEqual(partsOf(s), { 4: "w line", 5: "new two", 6: "tail", 7: "mor" }, "positive control: the first press was the anchor");
  });

  test(name("S3 split: only the side of the press is selected, left or right"), async () => {
    const s = await OPEN[kind]({ mode: "split" });
    drag(s, 2, 4, { side: "left" });
    assert.deepEqual(partsOf(s, "left"), { 2: "old line", 3: "old two", 4: "tail" });
    assert.deepEqual(partsOf(s, "right"), {}, "the other side stays plain");
    drag(s, 3, 5, { side: "right" });
    assert.deepEqual(partsOf(s, "right"), { 3: "new two", 4: "tail", 5: "more" });
    assert.deepEqual(partsOf(s, "left"), {});
  });

  test(name("S3 C2 split: shift on the other side is a plain press"), async () => {
    const s = await OPEN[kind]({ mode: "split" });
    down(s, X(s, 2, "left"), item(2));
    up(s, X(s, 2, "left"), item(2));
    down(s, X(s, 1, "right"), item(5), { shift: true });
    up(s, X(s, 1, "right"), item(5));
    assert.deepEqual([partsOf(s, "left"), partsOf(s, "right")], [{}, {}]);
    down(s, X(s, 3, "left"), item(4), { shift: true });
    up(s, X(s, 3, "left"), item(4));
    assert.deepEqual(partsOf(s, "left"), {}, "the anchor moved to the right side, the left shift is plain again");
  });

  test(name("S3 C4 a title and a filler are never in the copy, split, left and right"), async () => {
    const s = await OPEN[kind]({ mode: "split" });
    drag(s, 5, 9, { side: "left", cols: [1, 2] });
    assert.deepEqual(partsOf(s, "left"), { 5: "ore", 7: "c20", 9: "c2" }, "the title (6) and the filler (8) have no part");
    assert.equal(key(s, copyKey()), true);
    assert.equal(clipboard(s).at(-1), "ore\nc20\nc2");
    drag(s, 5, 9, { side: "right", cols: [1, 2] });
    assert.equal(key(s, copyKey()), true);
    assert.equal(clipboard(s).at(-1), "ore\nc20\nadded\nc2");
  });

  test(name("C1 C4 a wrapped line: both ends in different pieces, the pieces joined with nothing"), async () => {
    const s = await OPEN[kind]({ open: "w.js", size: { width: 400, height: H } });
    assert.equal(vlist(draw(s)).arg.count, 6, "fixture: title, head, three rows of the line (42, 42, 15), foot");
    down(s, X(s, 40), item(2));
    move(s, X(s, 5), item(4));
    up(s, X(s, 5), item(4));
    assert.deepEqual(partsOf(s), { 2: LONG.slice(40, 42), 3: LONG.slice(42, 84), 4: LONG.slice(84, 89) });
    assert.equal(key(s, copyKey()), true);
    assert.equal(clipboard(s).at(-1), LONG.slice(40, 89));
    drag(s, 1, 3, { cols: [2, 3] });
    assert.deepEqual(partsOf(s), { 1: "ad", 2: LONG.slice(0, 42), 3: LONG.slice(42, 45) });
    key(s, copyKey());
    assert.equal(clipboard(s).at(-1), `ad\n${LONG.slice(0, 45)}`);
  });

  test(name("T2 C4 inside one piece of a wrapped line only the selected characters are copied, and up is the same"), async () => {
    const s = await OPEN[kind]({ open: "w.js", size: { width: 400, height: H } });
    drag(s, 3, 3, { cols: [3, 9] });
    assert.deepEqual(partsOf(s), { 3: LONG.slice(45, 51) });
    key(s, copyKey());
    assert.equal(clipboard(s).at(-1), LONG.slice(45, 51));
    drag(s, 4, 2, { cols: [3, 30] });
    key(s, copyKey());
    assert.equal(clipboard(s).at(-1), LONG.slice(30, 87), "from piece 3 up to piece 1");
  });

  test(name("C4 a selection that ends at the start of a line leaves that line out: no extra newline"), async () => {
    const s = await OPEN[kind]();
    down(s, X(s, 4), item(2));
    move(s, HOME(s), item(4));
    assert.deepEqual(partsOf(s), { 2: "line", 3: "old two" });
    assert.equal(key(s, copyKey()), true);
    assert.equal(clipboard(s).at(-1), "line\nold two");
    move(s, X(s, 1), item(4));
    key(s, copyKey());
    assert.equal(clipboard(s).at(-1), "line\nold two\nn", "positive control: one character into it");
  });

  test(name("C5 an empty line in the middle is copied as an empty line and shows the 4 px mark; at the end of the selection it is out"), async () => {
    const s = await OPEN[kind]({ open: "t.js" });
    drag(s, 1, 3, { cols: [6, 5] });
    assert.deepEqual(partsOf(s), { 1: "beta", 2: "", 3: "gamma" });
    assert.equal(marked(s, 2), true, "the mark");
    assert.equal(marked(s, 1), false, "a line with characters has no mark");
    key(s, copyKey());
    assert.equal(clipboard(s).at(-1), "beta\n\ngamma");
    down(s, X(s, 6), item(1));
    move(s, HOME(s), item(2));
    up(s, HOME(s), item(2));
    assert.deepEqual(partsOf(s), { 1: "beta" }, "it ends on the empty line: C4");
    assert.equal(marked(s, 2), false);
    drag(s, 2, 3, { cols: [0, 5] });
    assert.deepEqual(partsOf(s), { 2: "", 3: "gamma" }, "it starts on the empty line");
    key(s, copyKey());
    assert.equal(clipboard(s).at(-1), "\ngamma");
  });

  // ---- C3: double and triple click ----

  test(name("C3 a double click selects the word under it: letters with accents, digits and _; white space; CJK"), async () => {
    const s = await OPEN[kind]({ open: "u.js" });
    down(s, X(s, 3), item(1), { clicks: 2 });
    up(s, X(s, 3), item(1));
    assert.deepEqual(partsOf(s), { 1: "naïve_1x" });
    assert.equal(key(s, copyKey()), true);
    assert.equal(clipboard(s).at(-1), "naïve_1x");
    down(s, X(s, 12), item(1), { clicks: 2 });
    up(s, X(s, 12), item(1));
    assert.deepEqual(partsOf(s), { 1: "foo" });
    down(s, X(s, 9), item(1), { clicks: 2 });
    up(s, X(s, 9), item(1));
    assert.deepEqual(partsOf(s), { 1: "   " }, "a run of white space");
    down(s, START.unified + 2 * CHAR_W, item(2), { clicks: 2 });
    up(s, START.unified + 2 * CHAR_W, item(2));
    assert.deepEqual(partsOf(s), { 2: "漢字" }, "the boundary between the two CJK characters is 2 characters wide");
  });

  test(name("C3 a drag after a double click goes on from the start of the word, by character; so does shift and a press"), async () => {
    const s = await OPEN[kind]({ open: "u.js" });
    down(s, X(s, 12), item(1), { clicks: 2 });
    move(s, X(s, 17), item(1));
    assert.deepEqual(partsOf(s), { 1: "foo(ba" });
    up(s, X(s, 17), item(1));
    down(s, X(s, 12), item(1), { clicks: 2 });
    up(s, X(s, 12), item(1));
    down(s, START.unified + 4 * CHAR_W, item(2), { shift: true });
    up(s, START.unified + 4 * CHAR_W, item(2));
    assert.deepEqual(partsOf(s), { 1: "foo(bar)", 2: "漢字" });
    key(s, copyKey());
    assert.equal(clipboard(s).at(-1), "foo(bar)\n漢字");
  });

  test(name("C3 a triple click selects the whole line"), async () => {
    const s = await OPEN[kind]({ open: "u.js" });
    down(s, X(s, 12), item(1), { clicks: 3 });
    up(s, X(s, 12), item(1));
    assert.deepEqual(partsOf(s), { 1: "naïve_1x   foo(bar)" });
    key(s, copyKey());
    assert.equal(clipboard(s).at(-1), "naïve_1x   foo(bar)", "no newline after it");
  });

  test(name("C3 a triple click on a wrapped line selects all its rows, from any piece; four clicks are the same"), async () => {
    const w = await OPEN[kind]({ open: "w.js", size: { width: 400, height: H } });
    for (const [clicks, row] of [[3, 3], [4, 2], [3, 4]]) {
      down(w, X(w, 3), item(row), { clicks });
      up(w, X(w, 3), item(row));
      assert.deepEqual(partsOf(w), { 2: LONG.slice(0, 42), 3: LONG.slice(42, 84), 4: LONG.slice(84) }, `${clicks} clicks on row ${row}`);
      key(w, copyKey());
      assert.equal(clipboard(w).at(-1), LONG);
      down(w, HOME(w), item(1));
      up(w, HOME(w), item(1));
    }
  });

  test(name("C3 a drag after a triple click goes on from the start of the line"), async () => {
    const s = await OPEN[kind]({ open: "w.js", size: { width: 400, height: H } });
    down(s, X(s, 2), item(1), { clicks: 3 });
    assert.deepEqual(partsOf(s), { 1: "head" });
    move(s, X(s, 3), item(3));
    assert.deepEqual(partsOf(s), { 1: "head", 2: LONG.slice(0, 42), 3: LONG.slice(42, 45) });
    up(s, X(s, 3), item(3));
    key(s, copyKey());
    assert.equal(clipboard(s).at(-1), `head\n${LONG.slice(0, 45)}`);
  });

  // ---- C5: what is drawn ----

  test(name("C5 only the selected characters have the fill: the row keeps its tint, number and sign, and the word tint stays outside the part"), async () => {
    const s = await OPEN[kind]({ open: "t.js" });
    const dk = lib.diffTokens(FULL), sel = textSel();
    const rowsNow = () => { const t = draw(s); return rowsOf(t, [0, vlist(t).arg.count]); };
    const tinted = (node, color) => walk(node).filter((n) => hasBg(n, color)).flatMap((n) => texts(n)).join("");
    assert.equal(tinted(rowsNow()[4], dk.delWord), "old", "before: the word tint of the deleted line");
    drag(s, 4, 4, { cols: [1, 6] });
    assert.deepEqual(partsOf(s), { 4: "ld te" });
    const row = rowsNow()[4];
    assert.ok(hasBg(row, dk.delLine), "the row keeps its line tint");
    const colors = colorsIn(row);
    assert.ok(colors.includes(dk.numText) && colors.includes(dk.delText), `the number and the sign keep their colors: ${colors}`);
    const nodes = fillNodes(row, sel.fill);
    assert.ok(nodes.every((n) => colorsIn(n).includes(sel.text)), "the selected part is drawn in the text color made for the fill");
    assert.equal(nodes.some((n) => walk(n).some((m) => hasBg(m, dk.delWord))), false, "no word tint inside the part");
    assert.equal(tinted(row, dk.delWord), "o", "the word tint outside the part is still there");
    assert.ok(walk(row).some((n) => hasBg(n, dk.delLine)), "the line tint");
    const other = rowsNow()[5];
    assert.ok(hasBg(other, dk.addLine));
    assert.equal(tinted(other, dk.addWord), "new", "a line outside keeps both tints");
    assert.equal(fillNodes(other, sel.fill).length, 0);
  });

  test(name("C5 a whole line selected shows no word tint at all, and keeps the line tint, number and sign"), async () => {
    const s = await OPEN[kind]({ open: "t.js" });
    const dk = lib.diffTokens(FULL);
    drag(s, 4, 5);
    assert.deepEqual(partsOf(s), { 4: "old text", 5: "new text" });
    const t = draw(s), rows = rowsOf(t, [0, vlist(t).arg.count]);
    for (const [i, line, sign] of [[4, dk.delLine, dk.delText], [5, dk.addLine, dk.addText]]) {
      assert.ok(hasBg(rows[i], line), `row ${i} keeps its tint`);
      assert.ok(colorsIn(rows[i]).includes(sign) && colorsIn(rows[i]).includes(dk.numText), `row ${i} keeps its sign and number colors`);
      assert.equal(walk(rows[i]).some((n) => hasBg(n, dk.addWord) || hasBg(n, dk.delWord)), false, `row ${i}: no word tint`);
    }
  });

  test(name("C5 split: the fill is under the characters of the selected cell only; both cells keep their tint"), async () => {
    const s = await OPEN[kind]({ open: "t.js", mode: "split" });
    const dk = lib.diffTokens(FULL), sel = textSel();
    drag(s, 4, 4, { side: "left", cols: [1, 6] });
    assert.deepEqual(partsOf(s, "left"), { 4: "ld te" });
    assert.deepEqual(partsOf(s, "right"), {});
    const t = draw(s), row = rowsOf(t, [0, vlist(t).arg.count])[4];
    assert.ok(hasBg(row.kids[0], dk.delLine), "the left cell keeps its tint");
    assert.ok(hasBg(row.kids[2], dk.addLine) && walk(row.kids[2]).some((n) => hasBg(n, dk.addWord)), "the other cell keeps both");
    assert.equal(fillNodes(row.kids[2], sel.fill).length, 0);
  });

  // ---- C7: the rulers ----

  const ruler = (s, which) => {
    const node = findById(draw(s), `diff-ruler-${which}`);
    if (!node) assert.fail(`diff-code has no diff-ruler-${which}`);
    return node;
  };
  const measure = (s, which, size) => run(s, (c) => handlerOf(ruler(s, which), "on_size_change")(size, c));

  test(name("C7 diff-code has three hidden rulers: out of the flow, not drawn, and taking no pointer"), async () => {
    const s = await OPEN[kind]();
    for (const which of ["char", "wide", "emoji"]) {
      const node = ruler(s, which);
      const calls = node.calls.map(([n]) => n);
      assert.ok(calls.includes("on_size_change"), `${which}: measured through on_size_change`);
      assert.ok(node.calls.some(([n, a]) => n === "opacity" && a[0] === 0), `${which}: opacity 0`);
      assert.ok(calls.includes("absolute"), `${which}: out of the flow`);
      assert.equal(calls.some((n) => n.startsWith("on_mouse") || n === "on_click" || n === "tooltip"), false, `${which}: no pointer`);
    }
    const tree = draw(s), code = findById(tree, "diff-code");
    const run100 = (which) => texts(findById(tree, `diff-ruler-${which}`)).join("");
    assert.equal(run100("char"), "0".repeat(100));
    assert.equal(run100("wide"), "漢".repeat(100));
    assert.equal(run100("emoji"), "😀".repeat(100));
    assert.ok(walk(code).includes(findById(tree, "diff-ruler-char")), "inside diff-code");
  });

  test(name("C7 until measured the widths are CHAR_W and 2 times it; a measure sets each, and a bad size keeps the default"), async () => {
    const s = await OPEN[kind]();
    const pane = paneOf(s);
    assert.deepEqual(pane.widths, { char: CHAR_W, wide: 2 * CHAR_W, emoji: 2 * CHAR_W });
    for (const bad of [{ width: 0, height: 20 }, { width: -50, height: 20 }, { width: Number.NaN, height: 20 }, { width: undefined, height: 20 }, { width: "900", height: 20 }]) {
      for (const which of ["char", "wide", "emoji"]) measure(s, which, bad);
      assert.deepEqual(pane.widths, { char: CHAR_W, wide: 2 * CHAR_W, emoji: 2 * CHAR_W }, `a size of ${JSON.stringify(bad)}`);
    }
    measure(s, "char", { width: 900, height: 20 });
    assert.deepEqual(pane.widths, { char: 9, wide: 2 * CHAR_W, emoji: 2 * CHAR_W }, "100 characters of 900 px");
    measure(s, "wide", { width: 1400, height: 20 });
    measure(s, "emoji", { width: 1600, height: 20 });
    assert.deepEqual(pane.widths, { char: 9, wide: 14, emoji: 16 });
    measure(s, "char", { width: 1000, height: 20 });
    assert.equal(pane.widths.char, 10, "measured again when the font changes");
  });

  test(name("C7 the widths are divided by the zoom"), async () => {
    const s = await OPEN[kind]();
    world.zoom = 2;
    measure(s, "char", { width: 1800, height: 40 });
    measure(s, "wide", { width: 2800, height: 40 });
    measure(s, "emoji", { width: 3200, height: 40 });
    assert.deepEqual(paneOf(s).widths, { char: 9, wide: 14, emoji: 16 });
  });

  test(name("C7 a char width that is not 7.68 moves the hit test: the same x gives another col"), async () => {
    const s = await OPEN[kind]({ open: "u.js" });
    const text = "naïve_1x   foo(bar)", from = START.unified + 90, to = START.unified + 135;
    down(s, from, item(1));
    move(s, to, item(1));
    up(s, to, item(1));
    assert.deepEqual(partsOf(s), { 1: text.slice(12, 18) }, "with 7.68 px: cols 12 and 18 (11.7 and 17.6)");
    measure(s, "char", { width: 900, height: 20 });
    down(s, from, item(1));
    move(s, to, item(1));
    up(s, to, item(1));
    assert.deepEqual(partsOf(s), { 1: text.slice(10, 15) }, "with 9 px: cols 10 and 15");
  });

  test(name("C7 C11 the char ruler moves the hit test of tabs (4 characters) and the wide ruler that of CJK"), async () => {
    const s = await OPEN[kind]({ open: "u.js" });
    const press = (x, row) => { down(s, START.unified + x, item(row)); move(s, END(s), item(row)); up(s, END(s), item(row)); };
    press(54.5, 3);
    assert.deepEqual(partsOf(s), { 3: "y" }, "default: a tab of 4 x 7.68 px, boundary 3");
    press(22, 2);
    assert.deepEqual(partsOf(s), { 2: "字 ok" }, "default: a wide character of 15.36 px, boundary 1");
    measure(s, "char", { width: 900, height: 20 });
    press(54.5, 3);
    assert.deepEqual(partsOf(s), { 3: "    y" }, "a tab of 36 px: boundary 2, drawn as four spaces");
    key(s, copyKey());
    assert.equal(clipboard(s).at(-1), "\ty", "the copy has the tab");
    measure(s, "wide", { width: 1400, height: 20 });
    press(22, 2);
    assert.deepEqual(partsOf(s), { 2: " ok" }, "a wide character of 14 px: boundary 2");
  });

  test(name("C11 a tab is drawn as four spaces, selected or not"), async () => {
    const s = await OPEN[kind]({ open: "u.js" });
    const drawn = () => { const t = draw(s); return texts(rowsOf(t, [0, vlist(t).arg.count])[3]).join(""); };
    assert.ok(drawn().endsWith("+    x    y"), drawn());
    drag(s, 3, 3);
    assert.ok(drawn().endsWith("+    x    y"), "the same text while it is selected");
  });

  test(name("C7 the zoom divides the pointer too"), async () => {
    const s = await OPEN[kind]({ open: "big.js" });
    world.zoom = 2;
    down(s, 2 * X(s, 2), 2 * item(10));
    move(s, 2 * X(s, 5), 2 * item(12));
    up(s, 2 * X(s, 5), 2 * item(12));
    assert.deepEqual(partsOf(s), { 10: "ne 10", 11: "line 11", 12: "line " });
  });

  test(name("T5 C9 a selection of only white space does not take the copy key"), async () => {
    const s = await OPEN[kind]({ open: "e.js" });
    drag(s, 1, 3);
    assert.ok(selected(s).includes(2), "fixture: the tab is selected");
    assert.equal(key(s, copyKey()), false);
    assert.deepEqual(clipboard(s), []);
  });

  test(name("S5 with no selection the key is not taken and nothing is copied; with one it is (positive control)"), async () => {
    const s = await OPEN[kind]();
    assert.equal(key(s, copyKey()), false);
    drag(s, 2, 3);
    assert.equal(key(s, copyKey()), true);
    assert.equal(clipboard(s).length, 1);
    key(s, "escape");
    assert.equal(key(s, copyKey()), false, "the selection is gone");
    assert.equal(clipboard(s).length, 1);
  });

  test(name("T12 the copy key is cmd-c on macOS and ctrl-c on Linux and Windows"), async () => {
    const s = await OPEN[kind]();
    drag(s, 2, 3);
    assert.equal(key(s, "ctrl-c"), false, "macOS: ctrl-c is not the copy key");
    assert.deepEqual(clipboard(s), []);
    assert.equal(key(s, "cmd-c"), true);
    for (const other of ["linux", "windows"]) {
      platform = other;
      clipboard(s).length = 0;
      assert.equal(key(s, "cmd-c"), false, `${other}: cmd-c is not the copy key`);
      assert.equal(key(s, "ctrl-c"), true, `${other}: ctrl-c copies`);
      assert.deepEqual(clipboard(s), ["old line\nold two"]);
    }
  });

  test(name("S6 T7 Escape clears the selection first; the next Escape closes the diff"), async () => {
    const s = await OPEN[kind]();
    drag(s, 2, 5);
    assert.equal(key(s, "escape"), true);
    assert.deepEqual(selected(s), []);
    assert.ok(findById(draw(s), "diff-view"), "the diff stays");
    assert.equal(key(s, "escape"), true);
    assert.equal(findById(draw(s), "diff-view"), null, "the second Escape does what it did");
  });

  test(name("S6 with no selection Escape closes the diff at once (positive control)"), async () => {
    const s = await OPEN[kind]();
    assert.equal(key(s, "escape"), true);
    assert.equal(findById(draw(s), "diff-view"), null);
  });

  test(name("T1 the row under the pointer follows the scroll offset"), async () => {
    const s = await OPEN[kind]({ open: "big.js" });
    simulate(needHandle(s), 40);
    drag(s, 5, 7, { offset: 40 });
    assert.deepEqual(partsOf(s), { 5: "line 5", 6: "line 6", 7: "line 7" }, "scrolled by two rows");
  });

  test(name("T1 a press under the last row starts nothing (the empty area)"), async () => {
    const s = await OPEN[kind]({ open: "d.js" });
    assert.equal(vlist(draw(s)).arg.count, 4, "fixture: four rows, the area below is empty");
    down(s, HOME(s), item(9));
    move(s, EX, item(2));
    up(s, EX, item(2));
    assert.deepEqual(selected(s), []);
    drag(s, 1, 2);
    assert.deepEqual(selected(s), [1, 2], "positive control: a press on a row selects");
  });

  test(name("T13 a press in the last 12 px starts nothing and clears nothing (the scrollbar); 13 px in it does"), async () => {
    const s = await OPEN[kind]();
    drag(s, 2, 5);
    down(s, W - 5, item(11));
    move(s, X(s, 1), item(9));
    up(s, X(s, 1), item(9));
    assert.deepEqual(selected(s), span(2, 5), "the selection is untouched, no new one");
    down(s, W - 13, item(11));
    move(s, X(s, 1), item(9));
    up(s, X(s, 1), item(9));
    assert.deepEqual(partsOf(s), { 9: "20", 10: "added", 11: "c21" }, "positive control: just outside the strip");
  });

  test(name("T11 no wheel handler on diff-code, the press reaches diff-view and focuses the diff, the rows have no handler"), async () => {
    const s = await OPEN[kind]();
    drag(s, 2, 5);
    const tree = draw(s), code = findById(tree, "diff-code");
    assert.equal(code.calls.some(([n]) => n === "on_scroll_wheel"), false);
    for (const [name, button] of [["on_mouse_down", "left"], ["on_window_mouse_up", "left"], ["on_window_mouse_move"]]) {
      assert.ok(handlerOf(code, name, button), `diff-code has ${name}`);
    }
    const before = focusHandle(s).focuses, stops = s.m.stops.count;
    down(s, X(s, 1), item(3));
    assert.equal(s.m.stops.count, stops, "the press is not stopped");
    run(s, (c) => handlerOf(findById(draw(s), "diff-view"), "on_mouse_down", "left")({ button: "left", click_count: 1, position: { x: 1, y: 1 }, modifiers: mods() }, c));
    assert.equal(focusHandle(s).focuses, before + 1, "diff-view's press focuses the diff");
    drag(s, 2, 5, { cols: [2, 3] });
    const rows = rowsOf(draw(s), [0, vlist(draw(s)).arg.count]);
    const banned = ["id", "on_click", "on_mouse_down", "on_mouse_up", "on_hover", "on_window_mouse_move", "on_window_mouse_up", "tooltip", "hover"];
    assert.equal(rows.some((row) => walk(row).some((n) => n.calls.some(([name]) => banned.includes(name)))), false, "a row made in the list renderer has no id and no handler");
  });

  // ---- S7 S8: the menu ----

  test(name("S7 T5 T6 a right-click on a selected row opens Copy and Send on top, with the range and the block"), async () => {
    const s = await OPEN[kind]();
    drag(s, 2, 5);
    const model = rightClick(s, 3);
    assert.ok(model, "a menu opened");
    assert.deepEqual(ids(model), kind === "changes" ? ["copy", "send", "-", "copy-ref", "copy-path", "open-files"] : ["copy", "send", "-", "copy-ref", "copy-path"]);
    assert.equal(model.texts.copy, "old line\nold two\nnew line\nnew two");
    assert.equal(model.texts["copy-path"], `${ROOT}/a.js`);
    if (kind === "changes") {
      assert.equal(model.texts["copy-ref"], "a.js:2-3");
      assert.equal(model.texts.send, "a.js:2-3\n```diff\n-old line\n-old two\n+new line\n+new two\n```");
      assert.deepEqual(model.target, { surface: "diff", root: ROOT, path: "a.js" });
    } else {
      assert.equal(model.items.find((i) => i.id === "copy-ref").disabled, true, "disabled, not hidden, in the Git tab");
      assert.equal(model.texts["copy-ref"], undefined);
      assert.equal(model.texts.send, "a.js (commit 1a2b3c4)\n```diff\n-old line\n-old two\n+new line\n+new two\n```");
      assert.equal(model.target.surface, "diff");
    }
    assert.deepEqual(selected(s), span(2, 5), "the menu keeps the selection");
  });

  test(name("C6 C10 a right-click on any row the selection touches opens its menu, with the selected characters only"), async () => {
    const s = await OPEN[kind]();
    drag(s, 2, 4, { cols: [4, 3] });
    const model = rightClick(s, 4);
    assert.equal(ids(model)[0], "copy", "the last row, touched at col 3");
    assert.equal(model.texts.copy, "line\nold two\nnew");
    if (kind === "changes") {
      assert.equal(model.texts["copy-ref"], "a.js:2", "the lines it touches: the new numbers of those lines");
      assert.equal(model.texts.send, "a.js:2\n```diff\n-line\n-old two\n+new\n```");
    } else {
      assert.equal(model.texts.send, "a.js (commit 1a2b3c4)\n```diff\n-line\n-old two\n+new\n```");
    }
    state.overlays = [];
    assert.equal(ids(rightClick(s, 2))[0], "copy", "the first row");
    state.overlays = [];
    assert.equal(ids(rightClick(s, 5))[0], "copy-line", "a row it does not touch: today's menu");
    assert.equal(ids(rightClick(s, 1))[0], "copy-line");
    assert.deepEqual(partsOf(s), { 2: "line", 3: "old two", 4: "new" }, "the menus keep the selection");
  });

  test(name("C4 C10 a row where the selection ends at col 0 is not touched: today's menu, and no line of it in the reference"), async () => {
    const s = await OPEN[kind]();
    down(s, X(s, 2), item(3));
    move(s, HOME(s), item(4));
    up(s, HOME(s), item(4));
    assert.deepEqual(partsOf(s), { 3: "d two" });
    assert.equal(ids(rightClick(s, 4))[0], "copy-line", "row 4 is not touched");
    state.overlays = [];
    const model = rightClick(s, 3);
    assert.equal(model.texts.copy, "d two");
    assert.equal(model.texts["copy-ref"], undefined, "only a deleted line: no line to name");
    assert.equal(model.items.find((i) => i.id === "copy-ref").disabled, true);
    assert.equal(model.texts.send, kind === "changes" ? "a.js\n```diff\n-d two\n```" : "a.js (commit 1a2b3c4)\n```diff\n-d two\n```");
    state.overlays = [];
    down(s, X(s, 2), item(3));
    move(s, X(s, 1), item(4));
    up(s, X(s, 1), item(4));
    if (kind === "changes") assert.equal(rightClick(s, 3).texts["copy-ref"], "a.js:2", "positive control: one character into row 4");
  });

  test(name("S7 a right-click outside the selection opens today's menu and keeps the selection"), async () => {
    const s = await OPEN[kind]();
    drag(s, 2, 5);
    const model = rightClick(s, 10);
    assert.deepEqual(ids(model), kind === "changes" ? ["copy-line", "copy-hunk", "-", "copy-ref", "copy-path", "open-files"] : ["copy-line", "copy-hunk", "-", "copy-ref", "copy-path"]);
    assert.equal(model.texts["copy-line"], "added");
    assert.deepEqual(selected(s), span(2, 5));
  });

  test(name("S7 C10 split: a right-click on the other side of a selected row is outside the selection"), async () => {
    const s = await OPEN[kind]({ mode: "split" });
    drag(s, 2, 3, { side: "left" });
    const inside = rightClick(s, 2, { x: 10 });
    assert.equal(ids(inside)[0], "copy", "positive control: the selected cell");
    state.overlays = [];
    const outside = rightClick(s, 2, { x: W - 30 });
    assert.equal(ids(outside)[0], "copy-line");
    assert.equal(outside.texts["copy-line"], "new line");
    assert.deepEqual(selected(s, "left"), [2, 3]);
  });

  test(name("T5 Send with no deleted line is the file's own language with no signs; with a copy-ref range"), async () => {
    const s = await OPEN[kind]();
    drag(s, 4, 5);
    let model = rightClick(s, 4);
    if (kind === "changes") {
      assert.equal(model.texts["copy-ref"], "a.js:2-3");
      assert.equal(model.texts.send, "a.js:2-3\n```js\nnew line\nnew two\n```");
    } else {
      assert.equal(model.texts.send, "a.js (commit 1a2b3c4)\n```js\nnew line\nnew two\n```");
    }
    state.overlays = [];
    drag(s, 4, 5, { cols: [4, 3] });
    model = rightClick(s, 4);
    assert.equal(model.texts.copy, "line\nnew");
    assert.equal(model.texts.send, kind === "changes" ? "a.js:2-3\n```js\nline\nnew\n```" : "a.js (commit 1a2b3c4)\n```js\nline\nnew\n```", "C6: the selected characters");
  });

  test(name("T5 T6 only deleted lines: the path alone over the block, and Copy path:line is disabled"), async () => {
    const s = await OPEN[kind]({ open: "d.js" });
    drag(s, 1, 2);
    const model = rightClick(s, 1);
    assert.equal(model.texts["copy-ref"], undefined);
    assert.equal(model.items.find((i) => i.id === "copy-ref").disabled, true);
    assert.equal(model.texts.send, kind === "changes" ? "d.js\n```diff\n-gone one\n-gone two\n```" : "d.js (commit 1a2b3c4)\n```diff\n-gone one\n-gone two\n```");
  });

  test(name("T5 C9 a selection of only white space has no Copy and no Send"), async () => {
    const s = await OPEN[kind]({ open: "e.js" });
    drag(s, 1, 3);
    const model = rightClick(s, 2);
    assert.ok(model, "a menu opened");
    assert.equal(model.texts.copy, undefined);
    assert.equal(model.texts.send, undefined);
    for (const row of model.items.filter((i) => i.id === "copy" || i.id === "send")) assert.equal(row.disabled, true, row.id);
  });

  test(name("S8 Copy writes the text; Send writes the block to the clipboard and posts a request with no text in shared()"), async () => {
    const s = await OPEN[kind]();
    drag(s, 2, 5);
    const model = rightClick(s, 3);
    const popup = (extra) => { state.props = { overlay: "o1", textMenu: model, ...extra }; const cx = fakeCx(); return { cx, tree: new TextMenu(cx).render() }; };
    const copy = popup();
    findById(copy.tree, "text-menu-copy").onClick({}, copy.cx);
    assert.deepEqual(copy.cx.clipboard, ["old line\nold two\nnew line\nnew two"]);
    assert.equal(state.shared[TEXT_ACTION_KEY], undefined, "a Copy row posts nothing");
    const send = popup();
    findById(send.tree, "text-menu-send").onClick({}, send.cx);
    assert.deepEqual(send.cx.clipboard, [model.texts.send]);
    const request = state.shared[TEXT_ACTION_KEY];
    assert.equal(request.op, "send");
    assert.deepEqual(Object.keys(request).sort(), ["at", "id", "op", "target"]);
    assert.equal(JSON.stringify(state.shared).includes("old line"), false, "no selected text goes to shared()");
    assert.equal(JSON.stringify(state.shared).includes("new two"), false);
  });

  test(name("S8 Send of a partial selection puts the selected characters in the clipboard and none in shared()"), async () => {
    const s = await OPEN[kind]();
    drag(s, 2, 4, { cols: [4, 3] });
    const model = rightClick(s, 3);
    state.props = { overlay: "o1", textMenu: model };
    const cx = fakeCx(), tree = new TextMenu(cx).render();
    findById(tree, "text-menu-send").onClick({}, cx);
    assert.ok(cx.clipboard[0].includes("-line\n-old two\n+new\n"), cx.clipboard[0]);
    assert.equal(JSON.stringify(state.shared).includes("old two"), false);
  });

  // ---- S9 T4: what clears the selection ----

  test(name("S9 another file clears the selection, and a copy then gives nothing"), async () => {
    const s = await OPEN[kind]();
    drag(s, 2, 5);
    assert.equal(key(s, "]"), true, "] still moves to the next file");
    assert.equal(key(s, copyKey()), false, "while the next file is read, nothing of the old one is copied");
    await pathShown(s, "b.js");
    assert.deepEqual(selected(s), []);
    assert.equal(key(s, copyKey()), false);
    assert.deepEqual(clipboard(s), []);
    assert.equal(key(s, "["), true, "[ goes back");
    await pathShown(s, "a.js");
    assert.deepEqual(selected(s), [], "and the old selection did not come back");
  });

  test(name("S9 T4 another file with the very same hunks clears the selection too"), async () => {
    const s = await OPEN[kind]();
    drag(s, 2, 5);
    run(s, (c) => findById(draw(s), "diff-tab-z.js").onClick(null, c));
    await pathShown(s, "z.js");
    assert.deepEqual(selected(s), []);
    assert.equal(key(s, copyKey()), false);
  });

  test(name("S9 the other mode clears the selection (the s key); the key still toggles"), async () => {
    const s = await OPEN[kind]();
    const count = () => vlist(draw(s)).arg.count;
    drag(s, 2, 5);
    assert.equal(count(), 13);
    assert.equal(key(s, "s"), true);
    assert.equal(count(), 11, "split now");
    s.mode = "split";
    assert.deepEqual(selected(s, "right"), []);
    assert.deepEqual(selected(s, "left"), []);
    assert.equal(key(s, copyKey()), false);
  });

  test(name("S9 T4 another wrap clears the selection; a size change that cuts the same keeps it"), async () => {
    const s = await OPEN[kind]({ open: "w.js", size: { width: 400, height: H } });
    drag(s, 1, 3);
    assert.deepEqual(selected(s), span(1, 3));
    fit(s, { width: 400.5, height: H + 40 });
    assert.deepEqual(selected(s), span(1, 3), "the same cut: the selection stays");
    fit(s, { width: W, height: H });
    assert.equal(vlist(draw(s)).arg.count, 5, "fixture: two rows for the line at 800");
    assert.deepEqual(selected(s), []);
    assert.equal(key(s, copyKey()), false);
  });

  test(name("S9 leaving the tab clears the selection"), async () => {
    const s = await OPEN[kind]();
    drag(s, 2, 5);
    leave(s);
    const tree = draw(s);
    if (findById(tree, "diff-code")) {
      assert.deepEqual(selected(s), []);
      assert.equal(key(s, copyKey()), false);
    }
    assert.deepEqual(clipboard(s), []);
  });

  test(name("S9 closing the diff and opening it again starts clean"), async () => {
    const s = await OPEN[kind]();
    drag(s, 2, 5);
    run(s, (c) => findById(draw(s), "diff-back").onClick(null, c));
    assert.equal(findById(draw(s), "diff-view"), null);
    await openFile(s, "a.js");
    fit(s);
    assert.deepEqual(selected(s), []);
    assert.equal(key(s, copyKey()), false);
  });

  // ---- T3: edge scrolling ----

  test(name("S2 T3 the list scrolls one row every 50 ms with a still pointer at the bottom edge, and the selection grows"), async () => {
    const s = await OPEN[kind]({ open: "big.js" });
    const handle = simulate(needHandle(s), 0);
    down(s, HOME(s), item(5));
    move(s, EX, H - 5);
    assert.equal(Math.max(...selected(s)), 14, "before: down to the row under the pointer");
    await until(() => handle.scrolls.length >= 5, "five scrolls");
    assert.ok(handle.moves.every((d) => d === ROW), `one row each time: ${handle.moves}`);
    assert.ok(handle.scrolls.every(([i]) => i >= 0 && i < 61), "every index is a row of the list");
    const grown = Math.max(...selected(s));
    assert.ok(grown > 14 && grown <= Math.floor((H - 5 + handle.position.y) / ROW), `grew to row ${grown} at offset ${handle.position.y}`);
    up(s, EX, H - 5);
  });

  test(name("T3 not faster than one row per 50 ms, and one task even when the pointer moves in the zone"), async () => {
    const s = await OPEN[kind]({ open: "big.js" });
    const handle = simulate(needHandle(s), 0);
    draw(s);
    draw(s);
    await settle();
    let spawned = 0;
    const spawn = s.m.cx.spawn;
    s.m.cx.spawn = (task) => { spawned++; return spawn(task); };
    down(s, HOME(s), item(5));
    move(s, EX, H - 5);
    const start = Date.now();
    for (const y of [H - 4, H - 8, H - 3, H - 6]) move(s, EX + y % 7, y);
    await until(() => handle.scrolls.length >= 5, "five scrolls");
    const elapsed = Date.now() - start;
    assert.ok(spawned <= 1, `${spawned} tasks started`);
    assert.ok(elapsed >= 4 * 50 * 0.8, `5 scrolls in ${elapsed} ms: faster than one row every 50 ms`);
    up(s, EX, H - 5);
  });

  test(name("T3 the top edge scrolls up, and so does a pointer past the edge (above the area)"), async () => {
    const s = await OPEN[kind]({ open: "big.js" });
    const handle = simulate(needHandle(s), 200);
    down(s, EX, item(15, 200));
    move(s, EX, 5);
    await until(() => handle.scrolls.length >= 3, "three scrolls up");
    assert.ok(handle.moves.every((d) => d === -ROW), `one row up each time: ${handle.moves}`);
    up(s, EX, 5);
    const again = simulate(needHandle(s), 200);
    down(s, EX, item(15, 200));
    move(s, EX, -40);
    await until(() => again.scrolls.length >= 2, "scrolls with the pointer past the top");
    up(s, EX, -40);
    const below = simulate(needHandle(s), 100);
    down(s, EX, item(8, 100));
    move(s, EX, H + 60);
    await until(() => below.scrolls.length >= 2, "scrolls with the pointer past the bottom");
    assert.ok(below.moves.every((d) => d === ROW));
  });

  test(name("T3 no scroll in the middle of the area, none before the drag has started (4 px); it stops with the button up"), async () => {
    const s = await OPEN[kind]({ open: "big.js" });
    const handle = simulate(needHandle(s), 200);
    down(s, EX, item(15, 200));
    move(s, EX, 150);
    await quiet(180);
    assert.equal(handle.scrolls.length, 0, "the pointer is in the middle");
    up(s, EX, 150);
    down(s, X(s, 2), H - 5);
    move(s, X(s, 2) + 1, H - 3);
    await quiet(180);
    assert.equal(handle.scrolls.length, 0, "a press at the edge that has not dragged 4 px");
    move(s, EX, H - 12);
    await until(() => handle.scrolls.length >= 1, "positive control: the drag past 4 px scrolls");
    move(s, EX, H - 12, { held: null });
    const n = handle.scrolls.length;
    await quiet(250);
    assert.equal(handle.scrolls.length, n, "a move with no left button ends it");
  });

  test(name("T3 the scrolling stops on the release"), async () => {
    const s = await OPEN[kind]({ open: "big.js" });
    const handle = simulate(needHandle(s), 0);
    down(s, HOME(s), item(5));
    move(s, EX, H - 5);
    await until(() => handle.scrolls.length >= 2, "two scrolls");
    up(s, EX, H - 5);
    const n = handle.scrolls.length;
    await quiet(250);
    assert.equal(handle.scrolls.length, n);
  });

  test(name("T3 the scrolling stops when the tab is left"), async () => {
    const s = await OPEN[kind]({ open: "big.js" });
    const handle = simulate(needHandle(s), 0);
    down(s, HOME(s), item(5));
    move(s, EX, H - 5);
    await until(() => handle.scrolls.length >= 2, "two scrolls");
    leave(s);
    const n = handle.scrolls.length;
    await quiet(250);
    assert.equal(handle.scrolls.length, n);
  });

  test(name("T3 the scrolling stops when the diff is closed, and when another file is opened"), async () => {
    const s = await OPEN[kind]({ open: "big.js" });
    const handle = simulate(needHandle(s), 0);
    down(s, HOME(s), item(5));
    move(s, EX, H - 5);
    await until(() => handle.scrolls.length >= 2, "two scrolls");
    run(s, (c) => findById(draw(s), "diff-back").onClick(null, c));
    let n = handle.scrolls.length;
    await quiet(250);
    assert.equal(handle.scrolls.length, n, "closed");
    await openFile(s, "big.js");
    fit(s);
    simulate(handle, 0);
    down(s, HOME(s), item(5));
    move(s, EX, H - 5);
    await until(() => handle.scrolls.length >= 2, "scrolls again (positive control)");
    key(s, "[");
    await pathShown(s, "b.js");
    n = handle.scrolls.length;
    await quiet(250);
    assert.equal(handle.scrolls.length, n, "another file");
  });

  test(name("T3 the scrolling stops at the end of the list, and at the top"), async () => {
    const s = await OPEN[kind]({ open: "big.js" });
    const handle = needHandle(s);
    const max = 61 * ROW - H;
    simulate(handle, max - 2 * ROW);
    down(s, HOME(s), item(50, max - 2 * ROW));
    move(s, EX, H - 5);
    await until(() => handle.position.y === max, "the end of the list");
    const n = handle.scrolls.length;
    await quiet(250);
    assert.equal(handle.scrolls.length, n, "no call at the end");
    assert.ok(handle.scrolls.every(([i]) => i < 61), "no row past the last");
    up(s, EX, H - 5);
    simulate(handle, 2 * ROW);
    down(s, EX, item(5, 2 * ROW));
    move(s, EX, 5);
    await until(() => handle.position.y === 0, "the top of the list");
    const top = handle.scrolls.length;
    await quiet(250);
    assert.equal(handle.scrolls.length, top, "no call at the top");
    up(s, EX, 5);
  });

  // ---- T9 T10 C8 ----

  test(name("C8 T9 a move redraws only when the position changes: the same boundary of the same row does not"), async () => {
    const s = await OPEN[kind]();
    let notified = 0;
    s.m.cx.notify = () => { notified++; };
    down(s, X(s, 1), item(3));
    move(s, X(s, 2), item(5));
    const first = notified;
    assert.ok(first >= 1, "the position changed: a redraw");
    for (const [x, y] of [[X(s, 2) - 2, item(5) - 4], [X(s, 2) + 1, item(5) + 3], [X(s, 2) + 3, item(5) + 6]]) move(s, x, y);
    assert.equal(notified, first, "the same boundary: no redraw");
    move(s, X(s, 3), item(5));
    assert.ok(notified > first, "positive control: another boundary of the same row");
    const second = notified;
    move(s, X(s, 3), item(6));
    assert.ok(notified > second, "positive control: another row");
    up(s, X(s, 3), item(6));
  });

  test(name("T9 a redraw does not read every row again for the number column (numWidth is kept with the cut rows)"), async () => {
    const s = await OPEN[kind]({ open: "big.js" });
    const pane = paneOf(s), orig = pane.rowsOf.bind(pane), proxies = new WeakMap();
    let reads = 0, length = 0;
    pane.rowsOf = (shown, mode) => {
      const rows = orig(shown, mode);
      length = rows.length;
      if (!proxies.has(rows)) proxies.set(rows, new Proxy(rows, { get(target, prop, receiver) { if (typeof prop === "string" && /^\d+$/.test(prop)) reads++; return Reflect.get(target, prop, receiver); } }));
      return proxies.get(rows);
    };
    drag(s, 5, 9);
    draw(s);
    reads = 0;
    draw(s);
    assert.equal(length, 61, "fixture: the rows of big.js");
    assert.ok(reads < length / 2, `a redraw read ${reads} of ${length} rows`);
  });

  test(name("S12 C8 a drag over many rows does nothing per move but the position: only the row under the pointer is read"), async () => {
    const s = await OPEN[kind]({ open: "big.js", size: { width: W, height: 900 } }); // rows 5 to 40 are on screen
    const pane = paneOf(s), orig = pane.rowsOf.bind(pane), proxies = new WeakMap();
    let reads = 0;
    pane.rowsOf = (shown, mode) => {
      const rows = orig(shown, mode);
      if (!proxies.has(rows)) proxies.set(rows, new Proxy(rows, { get(target, prop, receiver) { if (typeof prop === "string" && /^\d+$/.test(prop)) reads++; return Reflect.get(target, prop, receiver); } }));
      return proxies.get(rows);
    };
    draw(s);
    down(s, HOME(s), item(5));
    move(s, EX, item(6));
    reads = 0;
    for (let row = 7; row <= 40; row++) move(s, EX, item(row));
    const used = reads;
    assert.deepEqual(selected(s).slice(0, 3), [5, 6, 7], "fixture: the drag selected the rows");
    assert.equal(Math.max(...selected(s)), 40);
    assert.ok(used <= 34 * 8, `${used} row reads over 34 moves: a per-move pass over the selected rows reads about 700`);
    up(s, EX, item(40));
  });

  test(name("T10 the list has the lines handle made in init; closing the diff does not scroll it, another file puts it at the top, nothing frees it"), async () => {
    const s = await OPEN[kind]();
    const handle = needHandle(s);
    assert.ok(listHandles.includes(handle), "a VirtualListScrollHandle");
    const tracked = () => vlist(draw(s)).calls.find(([n]) => n === "track_scroll")?.[1][0];
    assert.equal(tracked(), handle, "the list follows it");
    let freed = 0;
    handle.release = () => { freed++; return true; };
    const before = handle.scrolls.length;
    key(s, "]");
    await pathShown(s, "b.js");
    run(s, (c) => findById(draw(s), "diff-back").onClick(null, c));
    await openFile(s, "a.js");
    assert.equal(linesHandle(s), handle, "the same handle");
    assert.equal(tracked(), handle);
    assert.equal(freed, 0, "not released");
    assert.equal(handle.scrolls.length, before, "no scroll_to_item on the lines handle");
  });
}

// ---- Changes only ----

test("changes: T1 the row under a y subtracts the rename banner, and a press on the banner starts nothing", async () => {
  const s = await openChanges({ table: { "r.js": { xy: "R ", from: "old.js", add: 1, del: 0 } }, open: "r.js" });
  const tree = draw(s);
  assert.equal(vlist(tree).arg.count, 4, "fixture: the banner, the title and two lines");
  drag(s, 2, 3);
  assert.deepEqual(partsOf(s), { 2: "same", 3: "more" });
  key(s, copyKey());
  assert.equal(clipboard(s).at(-1), "same\nmore");
  down(s, X(s, 1), item(0));
  move(s, EX, item(3));
  up(s, EX, item(3));
  assert.deepEqual(partsOf(s), { 2: "same", 3: "more" }, "a press on the banner clears nothing, selects nothing");
  key(s, "escape");
  down(s, X(s, 1), item(0));
  move(s, EX, item(3));
  up(s, EX, item(3));
  assert.deepEqual(partsOf(s), {}, "positive control: from a clean state the banner starts no drag");
});

test("changes: S6 T7 Escape closes an open card first, then clears the selection, then closes the diff", async () => {
  const s = await openChanges();
  drag(s, 2, 5);
  run(s, (c) => findById(draw(s), "diff-act-discard").onClick(null, c));
  await until(() => findById(draw(s), "changes-confirm"), "the card");
  assert.equal(key(s, "escape"), true);
  assert.equal(findById(draw(s), "changes-confirm"), null, "the card closed");
  assert.deepEqual(selected(s), span(2, 5), "the selection stays");
  assert.equal(key(s, "escape"), true);
  assert.deepEqual(selected(s), []);
  assert.ok(findById(draw(s), "diff-view"), "the diff stays");
  assert.equal(key(s, "escape"), true);
  assert.equal(findById(draw(s), "diff-view"), null);
});

test("changes: S7 T5 a picked worktree gives the absolute path in Copy path:line and over the block", async () => {
  const s = await openChanges();
  s.m.host.worktrees = { pinned: () => ROOT, shown: () => ROOT, gitDir: () => null, location: () => ({ cwd: ROOT, on: null }), refresh() {}, trees: [] };
  drag(s, 2, 5);
  const model = rightClick(s, 3);
  assert.equal(model.texts["copy-ref"], `${ROOT}/a.js:2-3`);
  assert.ok(model.texts.send.startsWith(`${ROOT}/a.js:2-3\n\`\`\`diff\n`), model.texts.send);
});

test("changes: T4 a new read of the same file with equal hunks keeps the selection and a drag in progress", async () => {
  const s = await openChanges();
  down(s, X(s, 2), item(2));
  move(s, X(s, 3), item(4));
  assert.deepEqual(partsOf(s), { 2: "d line", 3: "old two", 4: "new" });
  const before = s.reads.patch;
  await s.m.apply();
  await until(() => s.reads.patch > before, "the patch read again");
  await settle();
  assert.deepEqual(partsOf(s), { 2: "d line", 3: "old two", 4: "new" }, "the selection is kept");
  move(s, X(s, 2), item(6));
  assert.deepEqual(partsOf(s), { 2: "d line", 3: "old two", 4: "new line", 5: "new two", 6: "ta" }, "and the drag goes on");
  up(s, X(s, 2), item(6));
  assert.equal(key(s, copyKey()), true);
  assert.equal(clipboard(s).at(-1), "d line\nold two\nnew line\nnew two\nta");
});

test("changes: T4 other content of the same file clears the selection, the drag and the anchor", async () => {
  const s = await openChanges();
  down(s, X(s, 2), item(2));
  move(s, X(s, 3), item(4));
  assert.deepEqual(selected(s), span(2, 4));
  patches.current["a.js"] = patch("a.js", ...A.map((line) => (line === "+new two" ? "+brand new" : line)));
  const before = s.reads.patch;
  await s.m.apply();
  await until(() => s.reads.patch > before, "the patch read again");
  await settle();
  assert.deepEqual(selected(s), [], "the selection is gone");
  move(s, X(s, 2), item(6));
  assert.deepEqual(selected(s), [], "and the drag with it");
  down(s, X(s, 2), item(9), { shift: true });
  up(s, X(s, 2), item(9));
  assert.deepEqual(selected(s), [], "and the anchor: shift is a plain press");
  assert.equal(key(s, copyKey()), false);
});

// ---- The rulings after the first Opus review of the code (T14 to T17) ----

for (const kind of KINDS) {
  const name = (text) => `${kind}: ${text}`;
  // The last list item on screen, at least partly.
  const lastSeen = (handle) => Math.ceil((handle.position.y + handle.viewport.height) / ROW) - 1;
  const ends = (s) => { const rows = selected(s); return [rows[0], rows.at(-1)]; };

  test(name("T14 a pointer past the bottom edge selects to the last visible row, and only grows while it stays there"), async () => {
    const s = await OPEN[kind]({ open: "big.js" });
    const handle = simulate(needHandle(s), 0);
    down(s, HOME(s), item(5));
    let last = 0;
    for (let i = 0; i < 4; i++) {
      const n = handle.scrolls.length;
      move(s, EX, H + 400 + i * 10);
      const [first, end] = ends(s);
      assert.equal(first, 5);
      assert.ok(end <= lastSeen(handle), `row ${end} is selected, the last visible one is ${lastSeen(handle)}`);
      assert.ok(end >= last, `the selection went back from ${last} to ${end}`);
      last = end;
      await until(() => handle.scrolls.length > n, "a scroll step");
      assert.ok(ends(s)[1] >= last && ends(s)[1] <= lastSeen(handle), "after the step too");
      last = ends(s)[1];
    }
    up(s, EX, H + 400);
    assert.ok(key(s, copyKey()));
    assert.ok(clipboard(s).at(-1).split("\n").length <= lastSeen(handle) - 4, "the copy has no line that was never on screen");
  });

  test(name("T14 the same past the top edge"), async () => {
    const s = await OPEN[kind]({ open: "big.js" });
    const handle = simulate(needHandle(s), 400);
    down(s, EX, item(25, 400));
    move(s, HOME(s), -300);
    assert.deepEqual(ends(s), [20, 25], "the first visible row, not a row far above it");
    await until(() => handle.scrolls.length >= 2, "two steps up");
    assert.ok(ends(s)[0] >= Math.floor(handle.position.y / ROW));
    up(s, EX, -300);
  });

  test(name("T15 a half visible row at the edge does not stop the scroll: each step asks for a frame"), async () => {
    const s = await OPEN[kind]({ open: "big.js", size: { width: W, height: 310 } });
    const handle = simulate(needHandle(s), 0), now = handle.scroll_to_item;
    handle.viewport = { width: W, height: 310 };
    // As the host: the request is done in the next frame, and only a notify brings one.
    let waiting = [];
    handle.scroll_to_item = (i) => { waiting.push(i); };
    const notify = s.m.cx.notify;
    s.m.cx.notify = (...a) => { const todo = waiting; waiting = []; todo.forEach((i) => now(i)); return notify?.(...a); };
    down(s, HOME(s), item(5));
    move(s, EX, 305);
    await until(() => handle.position.y >= 60, "the list to scroll three rows and more");
    up(s, EX, 305);
  });

  test(name("T16 a short diff has nothing to scroll: no row past the last one is asked for"), async () => {
    const s = await OPEN[kind]({ open: "d.js", size: { width: W, height: 310 } });
    const handle = simulate(needHandle(s), 0);
    // The host never gives a content smaller than the view.
    handle.viewport = handle.content = { width: W, height: 310 };
    down(s, HOME(s), item(1));
    move(s, EX, 305);
    await quiet(250);
    assert.deepEqual(handle.scrolls, []);
    assert.deepEqual(selected(s), [1, 2, 3], "control: the drag selects to the last row");
    up(s, EX, H - 5);
  });

  test(name("T17 C9 a drag that holds no character of a code line is no selection: Escape closes the diff and the title keeps its menu"), async () => {
    const s = await OPEN[kind]();
    down(s, X(s, 1), item(0));
    move(s, X(s, 6), item(0));
    up(s, X(s, 6), item(0));
    assert.deepEqual(selected(s), []);
    assert.equal(key(s, copyKey()), false, "no key");
    assert.deepEqual(ids(rightClick(s, 0)).slice(0, 2), ["copy-line", "copy-hunk"], "no selection menu");
    assert.equal(key(s, "escape"), true);
    assert.equal(findById(draw(s), "diff-view"), null, "one Escape is enough");
  });

  test(name("C9 a drag from the end of a line to a title selects nothing"), async () => {
    const s = await OPEN[kind]();
    down(s, END(s), item(7));
    move(s, HOME(s), item(8));
    up(s, HOME(s), item(8));
    assert.deepEqual(selected(s), []);
    assert.equal(key(s, copyKey()), false);
  });

  test(name("T10 another file opens at its top"), async () => {
    const s = await OPEN[kind]({ open: "big.js" });
    const handle = simulate(needHandle(s), 400);
    key(s, "[");
    await pathShown(s, "b.js");
    assert.deepEqual(handle.scrolls, [[0]]);
  });
}
