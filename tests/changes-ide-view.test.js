// The Changes tab in two columns (PR 6, TB4): the frame, the list column, the diff column and the band. Written from the spec
// (AC1 to AC8, AC10 to AC18, AC20, AC22) and the plan's contracts, over the fake git of the actions kit. The card's rules and
// the real git are in other files. Every "not drawn" or "nothing runs" test has a control (the same steps with one condition
// changed), and every test that needs the frame asserts `changes-ide` first, so a missing frame cannot let it pass.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as lib from "../lib/tokens.js";
import { fullState } from "../mods/herdsidian/sidebar.js";
import { state, settle, findById, walk, texts, has, deferred, focusRepo, fakeOps, FULL, fakeChanges, mountBoth, reset,
  normalTree, fullTree, enter, exit, size, wide, listScrolls, during, themeOf } from "./support/changes-ide-kit.js";

const ROOT = "/work/repo";
const PATCH = ["diff --git a/a.txt b/a.txt", "index 1111111..2222222 100644", "--- a/a.txt", "+++ b/a.txt", "@@ -1 +1 @@", "-a", "+b", ""].join("\n");
const OK = { stdout: "", stderr: "", code: 0 };
const GONE = "This file has no changes any more.";
const SELECT = "Select a file to see its diff.";
const NARROW_IDE = "Split needs 520 px for the diff: shown unified.";
const NARROW_TODAY = "Split needs a sidebar of 520 px or more: shown unified.";

const TABLE = {
  "a.txt": { xy: " M", add: 1, del: 0 },
  "b.txt": { xy: "M ", add: 2, del: 1 },
  "c.txt": { xy: "MM", add: 1, del: 1 },
  "n.txt": { xy: "??" },
};

beforeEach(() => {
  reset();
  state.toasts = []; state.overlays = []; state.closed = []; state.props = {}; state.shared = {};
  state.viewport = { width: 1440, height: 900 };
});

// ---- helpers ----

async function waitFor(fn, what) {
  for (let i = 0; i < 50; i++) {
    const value = fn();
    if (value) return value;
    await settle();
  }
  return assert.fail(`timed out waiting for ${what}`);
}

// A mounted pair of tabs on a file table, settled. The patch read answers PATCH (and waits for hold[path], a deferred, when
// the test gives one); the file read answers a short text. Returns { fake, m, log, patches, reads }: log is every exec as
// [cmd, args, opts] (the same array throughout), patches the paths of the patch reads, reads the paths read from disk.
async function scene({ table = TABLE, theme = FULL, hold = {}, ...spec } = {}) {
  const ops = fakeOps();
  const opRead = state.readTextFile;
  const fake = fakeChanges({ root: ROOT, table, ...spec });
  const log = [], patches = [], reads = [];
  const inner = state.exec;
  state.exec = async (cmd, args, opts = {}) => {
    log.push([cmd, args, opts]);
    if (cmd === "git" && args.includes("-U3")) {
      const path = args.at(-1);
      patches.push(path);
      if (hold[path]) await hold[path].promise;
      return { stdout: PATCH, stderr: "", code: 0 };
    }
    return inner(cmd, args, opts);
  };
  // Git's operation files (.git/MERGE_HEAD ...) go to fakeOps: a text there would mean a merge in progress.
  state.readTextFile = async (path, opts) => {
    if (path.includes("/.git/")) return opRead(path, opts);
    reads.push(path);
    return "alpha\nbeta\n";
  };
  const m = mountBoth({ theme });
  m.render("changes");
  await settle();
  return { fake, m, log, patches, reads, ops };
}

const render = (s) => s.m.render("changes");
const ids = (tree) => walk(tree).map((n) => n.nodeId).filter(Boolean);
const rowIds = (tree) => ids(tree).filter((id) => /^change-/.test(id));
const pathsOf = (tree) => rowIds(tree).map((id) => id.slice(7));
const rowOf = (tree, path) => findById(tree, `change-${path}`);
const kidsOf = (node) => node.kids.filter((k) => k && typeof k === "object");
const hasCall = (node, name) => node.calls.some(([n]) => n === name);
const frame = (tree) => findById(tree, "changes-ide");
const guard = (tree) => assert.ok(frame(tree), "two columns: changes-ide is drawn");
const vcount = (tree) => walk(tree).find((n) => n.kind === "vlist")?.arg.count;
const inside = (outer, node) => Boolean(outer && node && walk(outer).includes(node));
const diffPath = (tree) => texts(findById(tree, "diff-path"));
const barRows = (tree) => walk(tree).filter((n) => /^change-/.test(n.nodeId ?? "") && findById(n, "changes-ide-bar"));
const focuses = (s) => s.m.handles.reduce((sum, h) => sum + h.focuses, 0);

// The text colors and fills a style callback sets, read by running it on a recording style.
const recorder = () => {
  const calls = [];
  const proxy = new Proxy({}, { get: (_t, key) => (key === "calls" ? calls : (...args) => { calls.push([key, args]); return proxy; }) });
  return proxy;
};
const hoverBgs = (node) => node.calls.filter(([name]) => name === "hover").flatMap(([, [fn]]) => {
  const style = recorder();
  fn(style);
  return style.calls.filter(([name]) => name === "bg").map(([, args]) => args[0]);
});

const selectTokens = (t) => {
  if (typeof lib.selectTokens !== "function") throw new Error("lib/tokens.js does not export selectTokens yet");
  return lib.selectTokens(t);
};

async function openAt(s, path) {
  s.m.click(rowOf(render(s), path));
  return waitFor(() => {
    const t = render(s);
    return diffPath(t).includes(path) && (findById(t, "diff-code") || findById(t, "diff-notice")) && !texts(t).includes("Loading diff…") && t;
  }, `the diff of ${path}`);
}

const hover = (s, path, on = true) => { s.m.hover(rowOf(render(s), path), on); return render(s); };

// Two columns at `width`, with a file open. Returns the scene and the last tree.
async function twoColumns(options = {}, path = "a.txt", width = 1200) {
  const s = await scene(options);
  guard(await wide(s.m, { width }));
  const tree = await openAt(s, path);
  guard(tree);
  return { s, tree };
}

// Control of a "not drawn" test: the same kit, a ready list and a wide tab do draw the frame.
async function frameDrawsOnAList() {
  reset();
  const s = await scene();
  return Boolean(frame(await wide(s.m)));
}

// A Discard card for `path` through its hover icon; resolves when the card is drawn.
async function openCard(s, path) {
  s.m.click(findById(hover(s, path), `changes-act-discard-${path}`));
  return waitFor(() => { const t = render(s); return findById(t, "changes-confirm") && t; }, "the card");
}

// ---- TB0: the smoke test ----

test("kit: the two full-width fixtures read as on and the normal one as off (fullState)", () => {
  for (const by of ["key", "snap"]) {
    const { layout, record } = fullTree({ by });
    assert.equal(fullState(layout, record).on, true, by);
  }
  const { layout, record } = normalTree();
  assert.equal(fullState(layout, record).on, false);
});

test("kit: wide() returns the tree of a mounted Changes tab with its rows", async () => {
  const s = await scene();
  const tree = await wide(s.m);
  assert.ok(findById(tree, "tab-changes"));
  assert.deepEqual(pathsOf(tree).sort(), ["a.txt", "b.txt", "c.txt", "n.txt"]);
});

// ---- AC1: the frame ----

for (const width of [760, 1200]) {
  test(`AC1 full width at ${width} px: changes-ide has exactly two children, the 280 px list then the diff column`, async () => {
    const s = await scene();
    const tree = await wide(s.m, { width });
    const ide = frame(tree);
    assert.ok(ide, "changes-ide is drawn");
    assert.deepEqual(kidsOf(ide).map((n) => n.nodeId), ["changes-ide-list", "changes-ide-diff"]);
    const [list, diff] = kidsOf(ide);
    assert.ok(has(list, "w", 280), "the list column is 280 px");
    assert.ok(hasCall(list, "flex_none"), "it does not grow or shrink");
    assert.ok(hasCall(diff, "flex_1"));
    assert.ok(has(diff, "flex_basis", 0));
    assert.ok(has(diff, "min_w", 0));
  });
}

// ---- AC2: normal width is today's view ----

for (const open of [false, true]) {
  test(`AC2 no full width, even at 1200 px, ${open ? "with a diff open" : "with the list"}: the ids are the baseline's, no changes-ide*`, async () => {
    const base = await scene();
    if (open) await openAt(base, "a.txt");
    const baseline = ids(render(base));
    assert.ok(open ? baseline.includes("diff-back") : baseline.includes("changes-list"), "the baseline is the view under test");

    reset();
    const s = await scene();
    exit();
    size(s.m, render(s), 1200);
    if (open) await openAt(s, "a.txt");
    const tree = render(s);
    await settle();
    assert.deepEqual(ids(tree), baseline);
    assert.deepEqual(ids(tree).filter((id) => id.startsWith("changes-ide")), []);
    if (open) {
      assert.ok(findById(tree, "diff-back") && findById(tree, "diff-tabs"));
    } else {
      assert.equal(hasCall(findById(tree, "changes-list"), "track_scroll"), false, "no track_scroll at normal width");
    }
  });
}

// ---- AC3: under 760 px, or no size event ----

test("AC3 full width at 759 px draws one column; 760 px draws two (control)", async () => {
  const s = await scene();
  const tree = await wide(s.m, { width: 759 });
  assert.equal(frame(tree), null);
  assert.ok(findById(tree, "changes-list"), "the list alone");
  size(s.m, tree, 760);
  assert.ok(frame(render(s)), "control: 760 gives two columns");
});

test("AC3 full width with no size event draws one column; a size event of 1200 gives two (control)", async () => {
  const s = await scene();
  enter();
  const tree = render(s);
  await settle();
  assert.equal(frame(tree), null);
  assert.equal(frame(render(s)), null);
  size(s.m, tree, 1200);
  assert.ok(frame(render(s)), "control: a known wide tab gives two columns");
});

for (const [name, width] of [["NaN", Number.NaN], ["negative", -1], ["infinite", Number.POSITIVE_INFINITY], ["null", null], ["undefined", undefined], ["zero", 0]]) {
  test(`AC3 an unknown width (${name}) gives one column (control: 1200 gives two)`, async () => {
    const s = await scene();
    enter();
    const first = render(s);
    size(s.m, first, width);
    assert.equal(frame(render(s)), null);
    size(s.m, first, 1200);
    assert.ok(frame(render(s)), "control");
  });
}

test("AC3 a full-width layout with no work column (unknown) gives one column; the kit's full layout gives two (control)", async () => {
  const s = await scene();
  const { layout, record } = fullTree({ by: "key" });
  layout.children = layout.children.filter((c) => c.id !== "work");
  state.layout = layout;
  state.shared["herdsidian.sidebar-full"] = record;
  const first = render(s);
  size(s.m, first, 1200);
  assert.equal(frame(render(s)), null);
  enter();
  assert.ok(frame(render(s)), "control: a real full-width layout gives two columns");
});

// ---- AC4: the two ways in ----

test("AC4 'key' and 'snap' give trees with the same ids in the same order", async () => {
  const a = await scene();
  const byKey = ids(await wide(a.m, { by: "key" }));
  reset();
  const b = await scene();
  const bySnap = ids(await wide(b.m, { by: "snap" }));
  assert.ok(byKey.includes("changes-ide") && bySnap.includes("changes-ide"), "both draw the frame");
  assert.deepEqual(bySnap, byKey);
});

// ---- AC5: the switch runs nothing and keeps the state ----

for (const [path, kind] of [["a.txt", "git"], ["n.txt", "file"]]) {
  test(`AC5 normal -> full -> normal with ${path} open (${kind} read): no new exec or read, the same open file, pick and rows`, async () => {
    const s = await scene();
    const first = await openAt(s, path);
    s.m.click(findById(first, "diff-mode-unified"));
    const before = render(s);
    assert.ok(kind === "git" ? s.patches.length >= 1 : s.reads.length >= 1, "control: opening the file read it");
    const open = s.m.changes.shown, file = open?.file, body = open?.body, pick = s.m.changes.pane.pick;
    assert.ok(open, "a file is open");
    const execs = s.log.length, reads = s.reads.length;

    const wideTree = await wide(s.m);
    guard(wideTree);
    assert.ok(inside(findById(wideTree, "changes-ide-diff"), findById(wideTree, "diff-view")), "the diff is in the right column");
    assert.ok(diffPath(wideTree).includes(path));
    const selected = barRows(wideTree);
    assert.deepEqual(selected.map((n) => n.nodeId), [`change-${path}`], "its row is selected");
    assert.equal(vcount(wideTree), vcount(before), "the picked mode is kept");

    exit();
    const back = render(s);
    await settle();
    assert.equal(s.log.length, execs, "no exec");
    assert.equal(s.reads.length, reads, "no file read");
    assert.equal(s.m.changes.shown, open);
    assert.equal(s.m.changes.shown.file, file);
    assert.equal(s.m.changes.shown.body, body);
    assert.deepEqual(s.m.changes.pane.pick, pick);
    assert.equal(frame(back), null);
    assert.ok(findById(back, "diff-view") && findById(back, "diff-back"), "the diff alone, with Back");
    assert.deepEqual(diffPath(back).includes(path), true);
    s.m.click(findById(back, "diff-back"));
    const list = render(s);
    assert.equal(findById(list, "diff-view"), null);
    assert.ok(findById(list, "changes-list"), "Back gives the list");
  });
}

// ---- AC6: the empty states stay whole ----

const EMPTY_STATES = [
  ["loading", () => { state.exec = () => new Promise(() => {}); }, {}],
  ["no folder", () => {}, { focus: false }],
  ["not a git repository", () => {}, { fail: "top" }],
  ["a git error with no good list", () => {}, { fail: "status" }],
  ["no changes", () => {}, { table: {} }],
];
async function emptyIds(tweak, spec, full) {
  reset();
  fakeOps();
  fakeChanges({ root: ROOT, table: TABLE, ...spec });
  tweak();
  const m = mountBoth({ theme: FULL });
  let tree = m.render("changes");
  if (full) {
    enter();
    tree = m.render("changes");
    size(m, tree, 1200);
  }
  await settle();
  return ids(m.render("changes"));
}
for (const [name, tweak, spec] of EMPTY_STATES) {
  test(`AC6 ${name} in full width at 1200 px draws no changes-ide and the ids of normal width (control: a list does draw it)`, async () => {
    const normal = await emptyIds(tweak, spec, false);
    const full = await emptyIds(tweak, spec, true);
    assert.deepEqual(full.filter((id) => id.startsWith("changes-ide")), []);
    assert.deepEqual(full, normal);
    assert.ok(await frameDrawsOnAList(), "control: a ready list draws the frame");
  });
}

// ---- AC7: the list column ----

test("AC7 the list column holds the head, the rows with PR 5's marks and hovered icons; the diff lines are in the other column", async () => {
  const { s, tree } = await twoColumns();
  const list = findById(tree, "changes-ide-list");
  assert.ok(inside(list, findById(tree, "changes-head")));
  assert.ok(inside(list, findById(tree, "changes-summary")));
  for (const path of ["a.txt", "b.txt", "c.txt", "n.txt"]) assert.ok(inside(list, rowOf(tree, path)), path);
  assert.ok(inside(list, findById(tree, "changes-mark-b.txt")), "the staged mark");
  assert.ok(inside(list, findById(tree, "changes-mark-c.txt")), "the partly staged mark");
  const hovered = hover(s, "c.txt");
  const icons = ids(findById(hovered, "changes-ide-list")).filter((id) => id.startsWith("changes-act-"));
  assert.deepEqual(icons, ["changes-act-discard-c.txt", "changes-act-unstage-c.txt", "changes-act-stage-c.txt"]);
  const code = findById(hovered, "diff-code");
  assert.ok(code, "the diff lines are drawn");
  assert.equal(inside(list, code), false, "not in the list column");
  assert.ok(inside(findById(hovered, "changes-ide-diff"), code));
  const scroller = findById(hovered, "changes-list");
  assert.ok(hasCall(scroller, "overflow_y_scrollbar"), "the list scrolls on its own");
  const track = scroller.calls.find(([n]) => n === "track_scroll");
  assert.ok(track, "the list tracks its scroll handle");
  assert.equal(track[1][0], s.m.watch.handles.list);
});

test("AC7 520 files: 500 rows and '20 more files not shown' in the list column", async () => {
  const table = Object.fromEntries(Array.from({ length: 520 }, (_, i) => [`f${String(i).padStart(3, "0")}.txt`, { xy: " M", add: 1, del: 0 }]));
  const s = await scene({ table });
  const tree = await wide(s.m);
  guard(tree);
  const list = findById(tree, "changes-ide-list");
  assert.equal(rowIds(list).length, 500);
  assert.ok(texts(list).includes("20 more files not shown"));
});

// ---- AC8: the selected row ----

test("AC8 the open file's row, and only it, has the bar and the fill and no hover fill; the others keep the hover fill", async () => {
  const { tree } = await twoColumns({}, "b.txt");
  const sk = selectTokens(FULL);
  const selected = barRows(tree);
  assert.deepEqual(selected.map((n) => n.nodeId), ["change-b.txt"]);
  const row = selected[0], bar = findById(row, "changes-ide-bar");
  assert.ok(has(bar, "w", 2) && hasCall(bar, "absolute"));
  assert.ok(has(bar, "bg", sk.bar));
  assert.ok(has(row, "bg", sk.fill));
  assert.deepEqual(hoverBgs(row), [], "the selected row has no hover fill");
  for (const path of ["a.txt", "c.txt", "n.txt"]) {
    assert.ok(hoverBgs(rowOf(tree, path)).length > 0, `control: ${path} has the hover fill`);
    assert.equal(has(rowOf(tree, path), "bg", sk.fill), false, `${path} has no selected fill`);
    assert.equal(findById(rowOf(tree, path), "changes-ide-bar"), null);
  }
});

test("AC8 while a file loads over another, the row of the pending file is the selected one", async () => {
  const hold = { "b.txt": deferred() };
  const s = await scene({ hold });
  guard(await wide(s.m));
  await openAt(s, "a.txt");
  s.m.click(rowOf(render(s), "b.txt"));
  await settle();
  const tree = render(s);
  guard(tree);
  assert.ok(texts(tree).includes("Loading diff…"), "b.txt is loading");
  assert.deepEqual(barRows(tree).map((n) => n.nodeId), ["change-b.txt"]);
  hold["b.txt"].resolve();
  await settle();
  assert.deepEqual(barRows(render(s)).map((n) => n.nodeId), ["change-b.txt"], "control: it stays when the load ends");
});

test("AC8 with no open file no row is selected (control: a click selects one)", async () => {
  const s = await scene();
  const tree = await wide(s.m);
  guard(tree);
  assert.deepEqual(barRows(tree), []);
  await openAt(s, "a.txt");
  assert.equal(barRows(render(s)).length, 1);
});

test("AC8 a GONE notice leaves no row selected (control: the row was selected)", async () => {
  const { s, tree } = await twoColumns();
  assert.equal(barRows(tree).length, 1, "control");
  s.fake.set({ "a.txt": null });
  await s.m.apply();
  const out = render(s);
  guard(out);
  assert.ok(texts(out).includes(GONE));
  assert.deepEqual(barRows(out), []);
});

// ---- AC10: the list follows the selection ----

test("AC10 a row click, ], [ and the two arrows each add one scroll_to_item with the index of the new file", async () => {
  const s = await scene();
  const tree = await wide(s.m);
  guard(tree);
  const order = pathsOf(tree);
  const at = (path) => order.indexOf(path);
  const step = async (label, run, path) => {
    const before = listScrolls(s.m).length;
    run();
    await waitFor(() => { const t = render(s); return diffPath(t).includes(path) && !texts(t).includes("Loading diff…") && (findById(t, "diff-code") || findById(t, "diff-notice")); }, label);
    assert.deepEqual(listScrolls(s.m).slice(before), [[at(path)]], label);
  };
  await step("row click", () => s.m.click(rowOf(render(s), "b.txt")), "b.txt");
  const next = order[at("b.txt") + 1];
  await step("]", () => assert.equal(s.m.key(render(s), "]"), true), next);
  await step("[", () => assert.equal(s.m.key(render(s), "["), true), "b.txt");
  await step("next arrow", () => s.m.click(findById(render(s), "diff-next")), next);
  await step("previous arrow", () => s.m.click(findById(render(s), "diff-prev")), "b.txt");
});

test("AC10 a refresh that re-reads the same file adds none, and a click on the open file's row adds none (control: another row adds one)", async () => {
  const s = await scene();
  guard(await wide(s.m));
  const before = listScrolls(s.m).length;
  await openAt(s, "a.txt");
  assert.equal(listScrolls(s.m).length, before + 1, "control: opening a file scrolls once");
  const scrolls = listScrolls(s.m).length, reads = s.patches.length;
  s.fake.set({ "a.txt": { xy: "MM" } });
  await s.m.apply();
  await waitFor(() => s.patches.length > reads, "the same file to be read again");
  assert.equal(listScrolls(s.m).length, scrolls, "a refresh adds none");
  const execs = s.log.length;
  s.m.click(rowOf(render(s), "a.txt"));
  await settle();
  assert.equal(listScrolls(s.m).length, scrolls, "a click on the open file adds none");
  assert.equal(s.log.length, execs);
});

test("AC10 entering two columns with a file open adds one scroll (D3); nothing is added at normal width", async () => {
  const s = await scene();
  await openAt(s, "c.txt");
  const before = listScrolls(s.m).length;
  s.m.click(findById(render(s), "diff-back"));
  await openAt(s, "b.txt");
  s.m.key(render(s), "]");
  await settle();
  assert.equal(listScrolls(s.m).length, before, "normal width: no scroll");
  const open = diffPath(render(s)).at(-1);
  const tree = await wide(s.m);
  guard(tree);
  assert.deepEqual(listScrolls(s.m).slice(before), [[pathsOf(tree).indexOf(open)]]);
  render(s);
  await settle();
  assert.equal(listScrolls(s.m).length, before + 1, "a second render adds none");
});

// ---- AC11: the narrow list column ----

test("AC11 at 760 px a hovered row keeps its end slot with a min_w, and the path has min_w(0) and truncate", async () => {
  const s = await scene();
  const rest = await wide(s.m, { width: 760 });
  guard(rest);
  assert.ok(findById(rest, "changes-end-c.txt"), "the slot at rest");
  const tree = hover(s, "c.txt");
  const end = findById(tree, "changes-end-c.txt");
  assert.ok(end && hasCall(end, "min_w"));
  assert.equal(ids(end).filter((id) => id.startsWith("changes-act-")).length, 3);
  const path = walk(rowOf(tree, "c.txt")).find((n) => n.kids.includes("c.txt"));
  assert.ok(path && has(path, "min_w", 0) && hasCall(path, "truncate"));
});

// ---- AC12: a row click ----

test("AC12 a click on row B with A open: the rows do not change; B shows over 'Loading diff…'; a click on the open row starts no exec", async () => {
  const hold = { "b.txt": deferred() };
  const { s, tree } = await twoColumns({ hold });
  const rows = rowIds(tree);
  s.m.click(rowOf(tree, "b.txt"));
  await settle();
  const loading = render(s);
  assert.deepEqual(rowIds(loading), rows);
  assert.ok(diffPath(loading).includes("b.txt"), "the header shows b.txt");
  assert.ok(texts(loading).includes("Loading diff…"));
  assert.ok(inside(findById(loading, "changes-ide-diff"), findById(loading, "diff-view")));
  hold["b.txt"].resolve();
  const done = await waitFor(() => { const t = render(s); return diffPath(t).includes("b.txt") && !texts(t).includes("Loading diff…") && t; }, "b.txt");
  assert.deepEqual(rowIds(done), rows);
  const execs = s.log.length;
  s.m.click(rowOf(done, "b.txt"));
  await settle();
  assert.equal(s.log.length, execs, "a click on the open file starts no exec");
  s.m.click(rowOf(render(s), "c.txt"));
  await settle();
  assert.ok(s.log.length > execs, "control: a click on another row starts one");
});

// ---- AC13: nothing open ----

test("AC13 with no file open the diff column shows the placeholder and starts no exec and no read (control: a click does)", async () => {
  const s = await scene();
  const tree = await wide(s.m);
  guard(tree);
  const empty = findById(tree, "changes-ide-empty");
  assert.ok(empty && inside(findById(tree, "changes-ide-diff"), empty));
  assert.deepEqual(texts(empty), [SELECT]);
  const execs = s.log.length, reads = s.reads.length;
  render(s);
  render(s);
  await settle();
  assert.equal(s.log.length, execs);
  assert.equal(s.reads.length, reads);
  s.m.click(rowOf(render(s), "a.txt"));
  await settle();
  assert.ok(s.log.length > execs, "control: a click starts a read");
});

// ---- AC14: the header in two columns ----

test("AC14 in two columns the diff has no diff-back and no diff-tabs, and keeps the rest with the same paddings (control: normal width)", async () => {
  const s = await scene();
  const normal = await openAt(s, "c.txt");
  assert.ok(findById(normal, "diff-back") && findById(normal, "diff-tabs"), "control: normal width has both");
  const normalHeader = findById(normal, "diff-header");
  const { tree } = await twoColumns({}, "c.txt");
  assert.equal(findById(tree, "diff-back"), null);
  assert.equal(findById(tree, "diff-tabs"), null);
  const header = findById(tree, "diff-header");
  for (const id of ["diff-path", "diff-mode-unified", "diff-mode-split", "diff-act-discard", "diff-act-unstage", "diff-act-stage", "diff-prev", "diff-next", "diff-open-files"]) {
    assert.ok(findById(header, id), `${id} is in the header`);
  }
  for (const [name, value] of [["pt", 2], ["pr", 8], ["pb", 6], ["pl", 8], ["gap", 4]]) {
    assert.ok(has(normalHeader, name, value) && has(header, name, value), `header ${name} ${value}`);
  }
});

// ---- AC15: split or unified from the column ----

test("AC15 the diff column decides: 799 px is unified with the note, 800 px is split with none", async () => {
  const { s, tree } = await twoColumns();
  const split = vcount(tree);
  assert.equal(findById(tree, "diff-note"), null);
  size(s.m, tree, 799);
  const narrow = render(s);
  guard(narrow);
  assert.deepEqual(texts(findById(narrow, "diff-note")), [NARROW_IDE]);
  assert.ok(vcount(narrow) > split, "unified has more rows than split");
  size(s.m, narrow, 800);
  const ok = render(s);
  assert.equal(findById(ok, "diff-note"), null);
  assert.equal(vcount(ok), split, "split again");
});

test("AC15 at normal width under 520 px the note is today's text", async () => {
  const s = await scene();
  const tree = await openAt(s, "a.txt");
  size(s.m, tree, 500);
  const out = render(s);
  assert.equal(frame(out), null);
  assert.deepEqual(texts(findById(out, "diff-note")), [NARROW_TODAY]);
});

// ---- AC16: keys ----

test("AC16 in two columns ], [ and s act on the diff as today and stop the key", async () => {
  const { s, tree } = await twoColumns({}, "b.txt");
  const order = pathsOf(tree);
  const next = order[order.indexOf("b.txt") + 1];
  assert.equal(s.m.key(tree, "]"), true);
  await waitFor(() => diffPath(render(s)).includes(next), "the next file");
  assert.equal(s.m.key(render(s), "["), true);
  const back = await waitFor(() => { const t = render(s); return diffPath(t).includes("b.txt") && !texts(t).includes("Loading diff…") && t; }, "the previous file");
  const mode = vcount(back);
  assert.equal(s.m.key(back, "s"), true);
  assert.notEqual(vcount(render(s)), mode, "s switches the mode");
  const stops = s.m.stops.count;
  assert.equal(s.m.key(render(s), "x"), false);
  assert.equal(s.m.stops.count, stops, "another key is left alone");
});

test("AC16 escape closes the diff: the placeholder shows, no row is selected, the list stays", async () => {
  const { s, tree } = await twoColumns();
  assert.equal(barRows(tree).length, 1, "control: a row was selected");
  assert.equal(s.m.key(tree, "escape"), true);
  const out = render(s);
  guard(out);
  assert.equal(findById(out, "diff-view"), null);
  assert.deepEqual(texts(findById(out, "changes-ide-empty")), [SELECT]);
  assert.deepEqual(barRows(out), []);
  assert.deepEqual(pathsOf(out).sort(), ["a.txt", "b.txt", "c.txt", "n.txt"]);
});

test("AC16 with a card open escape closes the card first and the diff stays; the next escape closes the diff", async () => {
  const { s } = await twoColumns();
  const card = await openCard(s, "b.txt");
  assert.ok(findById(card, "changes-confirm"));
  assert.equal(s.m.key(card, "escape"), true);
  const out = render(s);
  assert.equal(findById(out, "changes-confirm"), null, "the card is closed");
  assert.ok(findById(out, "diff-view") && diffPath(out).includes("a.txt"), "the diff stays");
  s.m.key(out, "escape");
  assert.equal(findById(render(s), "diff-view"), null, "the second escape closes the diff");
});

test("AC16 with a card open and no diff open escape still closes the card", async () => {
  const s = await scene();
  guard(await wide(s.m));
  const card = await openCard(s, "a.txt");
  assert.equal(findById(card, "diff-view"), null);
  s.m.key(card, "escape");
  assert.equal(findById(render(s), "changes-confirm"), null);
});

test("AC16 a row click calls the focus handle once in two columns and not at normal width", async () => {
  const s = await scene();
  const before = focuses(s);
  s.m.click(rowOf(render(s), "a.txt"));
  await settle();
  assert.equal(focuses(s), before, "normal width: no focus call");
  s.m.click(findById(render(s), "diff-back"));
  guard(await wide(s.m));
  const mid = focuses(s);
  s.m.click(rowOf(render(s), "b.txt"));
  await settle();
  assert.equal(focuses(s) - mid, 1, "two columns: one focus call");
});

// ---- AC17: the open file leaves the list ----

test("AC17 the open file leaves the list: GONE in the diff column, no row selected, no other file opened", async () => {
  const { s, tree } = await twoColumns();
  assert.equal(barRows(tree).length, 1, "control: a row was selected");
  const reads = s.patches.length;
  s.fake.set({ "a.txt": null });
  await s.m.apply();
  await settle();
  const out = render(s);
  guard(out);
  assert.ok(inside(findById(out, "changes-ide-diff"), findById(out, "diff-view")));
  assert.ok(texts(out).includes(GONE));
  assert.deepEqual(barRows(out), []);
  assert.equal(rowOf(out, "a.txt"), null);
  assert.deepEqual(s.patches.slice(reads).filter((p) => p !== "a.txt"), [], "no other file was read");
  assert.deepEqual(pathsOf(out).sort(), ["b.txt", "c.txt", "n.txt"]);
});

// ---- AC18: another repo ----

test("AC18 a focus move to another repo closes the diff: the placeholder or the new repo's empty state", async () => {
  const { s, tree } = await twoColumns();
  assert.ok(findById(tree, "diff-view"), "control: a diff was open");
  s.fake.setRepo({ root: "/work/other" });
  focusRepo("/work/other");
  await s.m.apply();
  await settle();
  const out = render(s);
  assert.equal(findById(out, "diff-view"), null);
  assert.deepEqual(barRows(out), []);
  const placeholder = findById(out, "changes-ide-empty");
  if (placeholder) assert.deepEqual(texts(placeholder), [SELECT]);
  else assert.equal(frame(out), null, "an empty state is drawn whole");
});

// ---- AC20: the band ----

for (const open of [true, false]) {
  test(`AC20 a card in two columns (${open ? "with" : "with no"} diff) is drawn once in changes-ide-band, first in tab-changes, capped at 720 px`, async () => {
    const s = await scene();
    await wide(s.m);
    if (open) await openAt(s, "a.txt");
    const before = render(s);
    guard(before);
    assert.equal(findById(before, "changes-ide-band"), null, "no card, no band");
    const tree = await openCard(s, "b.txt");
    const band = findById(tree, "changes-ide-band");
    assert.ok(band, "the band is drawn");
    const root = kidsOf(findById(tree, "tab-changes")).map((n) => n.nodeId);
    assert.equal(root[0], "changes-ide-band");
    assert.ok(root.indexOf("changes-ide") > 0);
    const cards = walk(tree).filter((n) => n.nodeId === "changes-confirm");
    assert.equal(cards.length, 1);
    assert.ok(inside(band, cards[0]));
    assert.equal(inside(findById(tree, "changes-ide-list"), cards[0]), false);
    assert.equal(inside(findById(tree, "diff-view"), cards[0]), false);
    assert.ok(walk(band).some((n) => has(n, "max_w", 720) && (n === cards[0] || inside(n, cards[0]))), "the card's wrapper is capped at 720");
    s.m.click(findById(tree, "changes-confirm-no"));
    assert.equal(findById(render(s), "changes-ide-band"), null, "Cancel removes the band");
  });
}

test("AC20 a result panel in two columns is in the band too; control: at normal width the card sits between changes-head and changes-list", async () => {
  const s = await scene({ write: () => ({ code: 128, stderr: "fatal: no good" }) });
  await wide(s.m);
  await openAt(s, "b.txt");
  guard(render(s));
  s.m.click(findById(hover(s, "a.txt"), "changes-act-stage-a.txt"));
  await settle();
  const tree = render(s);
  const band = findById(tree, "changes-ide-band");
  assert.ok(band, "the band is drawn");
  assert.equal(kidsOf(findById(tree, "tab-changes"))[0].nodeId, "changes-ide-band");
  const results = walk(tree).filter((n) => n.nodeId === "changes-result");
  assert.equal(results.length, 1);
  assert.ok(inside(band, results[0]));
  assert.equal(inside(findById(tree, "changes-ide-list"), results[0]), false);
  assert.equal(inside(findById(tree, "diff-view"), results[0]), false);
  assert.ok(walk(band).some((n) => has(n, "max_w", 720) && (n === results[0] || inside(n, results[0]))));
  s.m.click(findById(tree, "changes-result-close"));
  assert.equal(findById(render(s), "changes-ide-band"), null, "closing the panel removes the band");

  reset();
  const n = await scene();
  exit();
  const card = await openCard(n, "b.txt");
  const order = ids(card);
  assert.equal(findById(card, "changes-ide-band"), null);
  assert.ok(order.indexOf("changes-head") < order.indexOf("changes-confirm") && order.indexOf("changes-confirm") < order.indexOf("changes-list"));
});

// ---- AC22: after an action ----

test("AC22 after a Stage on the open file ends: the new mark, the same row selected, the diff read again", async () => {
  const hold = deferred();
  const { s } = await twoColumns({ write: () => hold.promise });
  s.m.click(findById(render(s), "diff-act-stage"));
  await settle();
  const reads = s.patches.length;
  s.fake.set({ "a.txt": { xy: "M " } });
  hold.resolve(OK);
  await waitFor(() => s.patches.length > reads, "the diff to be read again");
  await settle();
  const out = render(s);
  guard(out);
  assert.ok(findById(out, "changes-mark-a.txt"), "the list has the new mark");
  assert.deepEqual(barRows(out).map((n) => n.nodeId), ["change-a.txt"]);
  assert.ok(diffPath(out).includes("a.txt"));
});

test("AC22 after a Discard of the open file ends: GONE in the diff column and no row selected", async () => {
  let fake = null;
  const { s } = await twoColumns({ write: (args) => { if (args.includes("--worktree")) fake.set({ "a.txt": null }); } });
  fake = s.fake;
  s.m.click(findById(render(s), "diff-act-discard"));
  const card = await waitFor(() => findById(render(s), "changes-confirm-yes"), "the card");
  s.m.click(card);
  const out = await waitFor(() => { const t = render(s); return texts(t).includes(GONE) && t; }, "the GONE text");
  guard(out);
  assert.deepEqual(barRows(out), []);
});

// ---- D5: a diff kept through a git error ----

test("D5 an error read of the same repo with a diff open keeps two columns, the last good rows with no icons or marks, and a changed head", async () => {
  const { s } = await twoColumns();
  const good = hover(s, "c.txt");
  const rows = rowIds(good), head = texts(findById(good, "changes-head"));
  assert.ok(ids(good).some((id) => id.startsWith("changes-act-")), "control: icons before the error");
  assert.ok(ids(good).some((id) => id.startsWith("changes-mark-")), "control: marks before the error");
  s.fake.setRepo({ fail: ["status", "status2"] });
  await s.m.apply();
  await settle();
  const out = render(s);
  guard(out);
  assert.ok(inside(findById(out, "changes-ide-diff"), findById(out, "diff-view")), "the diff stays");
  assert.deepEqual(rowIds(out), rows);
  assert.deepEqual(ids(out).filter((id) => /^changes-(act|mark)-/.test(id)), []);
  assert.notDeepEqual(texts(findById(out, "changes-head")), head, "the head shows the error line");
});

// ---- Redraws, operation reads and hover across a switch ----

test("a full-width tab that goes from 700 px (one column) to 980 px (two columns) asks for a redraw; the same size again asks for none", async () => {
  const s = await scene();
  let notified = 0;
  s.m.cx.notify = () => { notified++; };
  enter();
  const first = render(s);
  size(s.m, first, 700);
  const one = render(s);
  assert.equal(frame(one), null, "700 px is one column");
  notified = 0;
  size(s.m, one, 980);
  assert.ok(notified > 0, "the size event that changes the frame asks for a redraw");
  const two = render(s);
  guard(two);
  notified = 0;
  size(s.m, two, 980);
  assert.equal(notified, 0, "control: the same size asks for none");
});

test("with a diff open in two columns, coming back from hidden reads git's operation once; renders and a row hover add no read", async () => {
  const { s } = await twoColumns();
  const mark = s.ops.paths.length;
  await s.m.apply();
  const perRead = s.ops.paths.length - mark;
  assert.ok(perRead > 0, "control: one read of the operation is these files");
  // Hides the tab as main.js does (another tab on top, then left()), then shows it again.
  const shared = { tab: state.shared["herdsidian.sidebar"], layout: state.shared["herdsidian.sidebar-layout"] };
  state.shared["herdsidian.sidebar"] = { tab: "files" };
  state.shared["herdsidian.sidebar-layout"] = { split: null };
  s.m.leave("changes");
  await settle();
  await s.m.apply(); // a read while hidden does not ask for the operation (PR 5)
  await settle();
  state.shared["herdsidian.sidebar"] = shared.tab;
  state.shared["herdsidian.sidebar-layout"] = shared.layout;
  const away = s.ops.paths.length;
  guard(render(s));
  await settle();
  assert.equal(s.ops.paths.length - away, perRead, "one read when the tab comes back");
  const back = s.ops.paths.length;
  render(s);
  s.m.hover(rowOf(render(s), "b.txt"), true);
  render(s);
  await settle();
  render(s);
  await settle();
  assert.equal(s.ops.paths.length, back, "renders and a hover add no read");
});

test("a row hovered before a layout switch shows no action icons after it, until it is hovered again", async () => {
  const s = await scene();
  const acts = (tree) => ids(tree).filter((id) => id.startsWith("changes-act-"));
  assert.ok(acts(hover(s, "c.txt")).length > 0, "control: the hovered row has icons at normal width");
  const tree = await wide(s.m);
  guard(tree);
  assert.deepEqual(acts(tree), [], "normal -> full: no icons after the switch");
  assert.ok(acts(hover(s, "c.txt")).length > 0, "control: hovering again brings them");
  exit();
  const back = render(s);
  assert.equal(frame(back), null);
  assert.ok(findById(back, "changes-list"), "the list is drawn");
  assert.deepEqual(acts(back), [], "full -> normal: no icons after the switch");
  assert.ok(acts(hover(s, "c.txt")).length > 0, "control: hovering again brings them");
});

// ---- Rules the first pass could not fail ----

// 1. Two or three quick clicks on a loading row start one read and one scroll.
for (const [clicks, withOpen] of [[2, false], [3, false], [2, true], [3, true]]) {
  test(`${clicks} quick clicks on a loading row (${withOpen ? "another file open" : "nothing open"}) start one git diff and one scroll_to_item`, async () => {
    const hold = { "b.txt": deferred() };
    const s = await scene({ hold });
    guard(await wide(s.m));
    if (withOpen) await openAt(s, "a.txt");
    const scrolls = listScrolls(s.m).length, index = pathsOf(render(s)).indexOf("b.txt");
    for (let i = 0; i < clicks; i++) s.m.click(rowOf(render(s), "b.txt"));
    await settle();
    assert.equal(s.patches.filter((p) => p === "b.txt").length, 1, "one git diff");
    assert.deepEqual(listScrolls(s.m).slice(scrolls), [[index]], "one scroll");
    hold["b.txt"].resolve();
    const done = await waitFor(() => { const t = render(s); return diffPath(t).includes("b.txt") && !texts(t).includes("Loading diff…") && t; }, "b.txt");
    assert.ok(findById(done, "diff-code") || findById(done, "diff-notice"), "the diff appears when that read answers");
    assert.equal(s.patches.filter((p) => p === "b.txt").length, 1, "still one read");
    assert.equal(listScrolls(s.m).length - scrolls, 1, "still one scroll");
    const reads = s.patches.length;
    s.m.click(rowOf(render(s), "c.txt"));
    await settle();
    assert.ok(s.patches.length > reads, "control: a click on another row starts a read");
  });
}

// 2. One focus owner.
const trackers = (tree) => walk(tree).filter((n) => hasCall(n, "track_focus"));
test("one focus owner: with a diff and a card diff-view tracks the focus handle and tab-changes does not; with a card and no diff the root does", async () => {
  const { s, tree } = await twoColumns();
  assert.deepEqual(trackers(tree).map((n) => n.nodeId), ["diff-view"], "control: a diff and no card");
  const card = await openCard(s, "b.txt");
  assert.deepEqual(trackers(card).map((n) => n.nodeId), ["diff-view"], "a diff and a card");
  assert.equal(hasCall(findById(card, "tab-changes"), "track_focus"), false);
  reset();
  const n = await scene();
  guard(await wide(n.m));
  assert.deepEqual(trackers(render(n)).map((x) => x.nodeId), [], "control: no diff and no card");
  const only = await openCard(n, "a.txt");
  assert.equal(findById(only, "diff-view"), null);
  assert.deepEqual(trackers(only).map((x) => x.nodeId), ["tab-changes"], "a card and no diff");
});

// 3. A left press gives the keyboard back.
const pressLeft = (s, node) => {
  const fn = node.calls.find(([name, args]) => name === "on_mouse_down" && args[0] === "left")?.[1].at(-1);
  if (fn) during(s.m.cx, (c) => fn({ button: "left" }, c));
  return Boolean(fn);
};
test("with a card and a diff open a left press in the tab gives the keyboard back and escape closes the card; with no card it does not", async () => {
  const { s } = await twoColumns();
  const card = await openCard(s, "b.txt");
  const before = focuses(s);
  assert.equal(pressLeft(s, findById(card, "tab-changes")), true, "the tab takes the press");
  assert.equal(focuses(s) - before, 1, "one focus() call");
  assert.equal(s.m.key(card, "escape"), true);
  const out = render(s);
  assert.equal(findById(out, "changes-confirm"), null, "the card is closed");
  assert.ok(findById(out, "diff-view"), "the diff stays");
  const mid = focuses(s);
  pressLeft(s, findById(out, "tab-changes"));
  assert.equal(focuses(s), mid, "control: with no card a press in the tab does not call focus()");
});

// 4. A mode change with no size event.
test("a tab at 780 px that goes from normal to full width with no size event shows its diff unified with the note (the column is 500 px)", async () => {
  const s = await scene();
  size(s.m, render(s), 780);
  const normal = await openAt(s, "a.txt");
  assert.equal(frame(normal), null);
  assert.equal(findById(normal, "diff-note"), null, "split at 780 px, normal width");
  const split = vcount(normal);
  enter();
  const tree = render(s);
  guard(tree);
  assert.deepEqual(texts(findById(tree, "diff-note")), [NARROW_IDE]);
  assert.ok(vcount(tree) > split, "unified has more rows than split");
  size(s.m, tree, 1200);
  const wideTree = render(s);
  assert.equal(findById(wideTree, "diff-note"), null, "control: 1200 px has no note");
  assert.equal(vcount(wideTree), split);
});

// 5. D5: the menu of a kept row.
test("D5 during a git error with the last good rows kept the menu of a row has Stage, Unstage and Discard disabled", async () => {
  const { s } = await twoColumns();
  const flagsOf = (path) => {
    state.overlays = [];
    s.m.rightClick(rowOf(render(s), path));
    const model = state.overlays.at(-1).spec.props.textMenu;
    return Object.fromEntries(model.items.filter((r) => !r.sep).map((r) => [r.id, r.disabled]));
  };
  const good = flagsOf("c.txt");
  assert.deepEqual([good.stage, good.unstage, good.discard], [false, false, false], "control: before the error");
  s.fake.setRepo({ fail: ["status", "status2"] });
  await s.m.apply();
  await settle();
  guard(render(s));
  const kept = flagsOf("c.txt");
  assert.deepEqual([kept.stage, kept.unstage, kept.discard], [true, true, true]);
  assert.deepEqual([kept["copy-rel"], kept["copy-path"]], [false, false], "the copy rows stay");
});

// 6. D6 on the open row.
test("a click on the row of the file already open calls focus() once and starts no exec", async () => {
  const { s } = await twoColumns();
  const execs = s.log.length, before = focuses(s);
  s.m.click(rowOf(render(s), "a.txt"));
  await settle();
  assert.equal(focuses(s) - before, 1);
  assert.equal(s.log.length, execs);
  s.m.click(rowOf(render(s), "b.txt"));
  await settle();
  assert.equal(focuses(s) - before, 2, "control: another row calls it too");
  assert.ok(s.log.length > execs, "control: and starts a read");
});

// 7. The last changed file goes while its diff is open.
test("AC17 the last changed file goes while its diff is open: the two columns stay with the GONE text in the diff column", async () => {
  const { s, tree } = await twoColumns({ table: { "a.txt": { xy: " M", add: 1, del: 0 } } });
  assert.equal(barRows(tree).length, 1, "control: the row was selected");
  s.fake.set({ "a.txt": null });
  await s.m.apply();
  await settle();
  const out = render(s);
  guard(out);
  assert.ok(inside(findById(out, "changes-ide-diff"), findById(out, "diff-view")));
  assert.ok(texts(findById(out, "changes-ide-diff")).includes(GONE));
  assert.deepEqual(rowIds(out), []);
  assert.deepEqual(barRows(out), []);
});

// 8. The selected row's name.
test("D2 the selected row's name is drawn in selectTokens(t).text and the other names are not", async () => {
  const names = ["carbon", "carbon_light", "catppuccin", "catppuccin_light", "midnight", "midnight_light", "nord", "nord_light"];
  const theme = names.map((name) => themeOf(name)).find((t) => selectTokens(t).text !== t.foreground);
  assert.ok(theme, "a theme where the selected text differs from the foreground");
  const sk = selectTokens(theme);
  const { tree } = await twoColumns({ theme });
  const nameOf = (path) => walk(rowOf(tree, path)).find((n) => n.kids.includes(path));
  const colorOf = (node) => node.calls.filter(([name]) => name === "text_color").at(-1)?.[1][0];
  assert.equal(colorOf(nameOf("a.txt")), sk.text);
  for (const path of ["b.txt", "c.txt", "n.txt"]) assert.equal(colorOf(nameOf(path)), theme.foreground, `${path} keeps the foreground`);
});

// 9. Layout calls a stub cannot judge.
test("the frame stretches its columns and both columns can shrink and scroll: items_stretch, min_h(0), the list's right border, relative on the selected row", async () => {
  const { tree } = await twoColumns();
  const ide = frame(tree), list = findById(tree, "changes-ide-list"), diff = findById(tree, "changes-ide-diff");
  assert.ok(hasCall(ide, "items_stretch"), "changes-ide stretches its columns to the full height");
  assert.ok(has(ide, "min_h", 0), "changes-ide can shrink");
  assert.ok(has(list, "min_h", 0), "the list column can shrink");
  assert.ok(has(diff, "min_h", 0), "the diff column can shrink");
  assert.ok(has(list, "border_r", 1), "the list column has its right border");
  assert.ok(hasCall(rowOf(tree, "a.txt"), "relative"), "the selected row is relative (its bar is absolute)");
  assert.equal(hasCall(rowOf(tree, "b.txt"), "relative"), false, "control: another row is not");
});
