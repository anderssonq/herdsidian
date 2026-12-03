// The Changes tab with its actions (AC1, AC2, AC4 to AC10, AC27, AC28, AC33 to AC35, AC37, AC39): the hover icons, the
// stage marks, the diff header buttons, the card and the result panel as drawn, and the end of an action. Written from the
// spec and the plan's contracts, over the kit's fake git on a file table. The lock, the gate rules and the real git live in
// other files. Every "not drawn" or "nothing runs" test has a control (the same steps with one condition changed).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as lib from "../lib/tokens.js";
import { state, settle, findById, walk, texts, has, deferred, focusRepo, fakeOps, FULL, fakeChanges, mountBoth, during, HEAD, reset } from "./support/changes-actions-kit.js";

const ROOT = "/work/repo";
const MINUS = "−";
const PATCH = ["diff --git a/a.txt b/a.txt", "index 1111111..2222222 100644", "--- a/a.txt", "+++ b/a.txt", "@@ -1 +1 @@", "-a", "+b", ""].join("\n");

beforeEach(() => {
  reset();
  state.toasts = []; state.overlays = []; state.closed = []; state.props = {}; state.shared = {};
  state.exec = async () => ({ stdout: "", stderr: "", code: 0 });
  state.viewport = { width: 1440, height: 900 };
});

async function until(fn, what) {
  for (let i = 0; i < 50; i++) {
    const value = fn();
    if (value) return value;
    await settle();
  }
  return assert.fail(`timed out waiting for ${what}`);
}

// A mounted pair of tabs on a file table, settled. `ops`: git-dir files that mean an operation. `patch`: the text every
// file diff read answers (the kit's git answers an empty patch). Returns { fake, both, tree, patches }.
async function scene({ table, theme = FULL, ops = [], patch = true, ...spec } = {}) {
  fakeOps(ops);
  const fake = fakeChanges({ root: ROOT, table, ...spec });
  const patches = [];
  if (patch) {
    const inner = state.exec;
    state.exec = async (cmd, args, opts = {}) => {
      if (cmd === "git" && args.includes("-U3")) { patches.push([cmd, args, opts]); return { stdout: PATCH, stderr: "", code: 0 }; }
      return inner(cmd, args, opts);
    };
  }
  const both = mountBoth({ theme });
  both.render("changes");
  await settle();
  return { fake, both, tree: both.render("changes"), patches };
}

const render = (s) => s.both.render("changes");
const rowOf = (s, path) => findById(render(s), `change-${path}`);
const ids = (node, re) => walk(node).map((n) => n.nodeId).filter((id) => re.test(id ?? ""));
const actIds = (node) => ids(node, /^changes-act-/);
const NEW_IDS = /^(changes-act-|changes-mark-|changes-confirm|changes-result|diff-act-)/;
const svgs = (node) => walk(node).filter((n) => n.kind === "svg").map((n) => n.arg);
const colorsIn = (node) => walk(node).flatMap((n) => n.calls.filter(([name]) => name === "text_color").map(([, args]) => args[0]));

// A style object that records the calls a hover callback makes on it.
const recorder = () => {
  const calls = [];
  const proxy = new Proxy({}, { get: (_t, key) => (key === "calls" ? calls : (...args) => { calls.push([key, args]); return proxy; }) });
  return proxy;
};
// The text colors a node's hover styles set.
const hoverColors = (node) => walk(node).flatMap((n) => n.calls.filter(([name]) => name === "hover")).flatMap(([, [fn]]) => {
  const style = recorder();
  fn(style);
  return style.calls.filter(([name]) => name === "text_color").map(([, args]) => args[0]);
});
const hasHover = (node) => walk(node).some((n) => n.calls.some(([name]) => name === "hover"));

const hoverRow = (s, path) => { s.both.hover(rowOf(s, path), true); return render(s); };

const BASIC = {
  "a.txt": { xy: " M", add: 1, del: 0 },
  "b.txt": { xy: "M ", add: 2, del: 1 },
  "c.txt": { xy: "MM", add: 1, del: 1 },
  "d.txt": { xy: "UU", add: 1, del: 1 },
  "n.txt": { xy: "??" },
};

// ---- the kit (TA0's smoke test)

test("the kit mounts both tabs: changes-summary and git-actions are drawn, and no write ran", async () => {
  const s = await scene({ table: BASIC });
  assert.ok(findById(render(s), "changes-summary"));
  const git = await until(() => { const t = s.both.render("git"); return findById(t, "git-actions") && t; }, "the Git tab's actions");
  assert.ok(git);
  assert.deepEqual(s.fake.writes(), []);
});

// ---- AC1: hover icons

test("AC1 at rest a row draws no changes-act-* id and keeps today's texts", async () => {
  const s = await scene({ table: BASIC });
  assert.deepEqual(actIds(s.tree), []);
  assert.deepEqual(texts(rowOf(s, "a.txt")), ["M", "a.txt", "+1"]);
  assert.deepEqual(texts(rowOf(s, "b.txt")), ["M", "b.txt", "+2", `${MINUS}1`]);
});

test("AC1 hovered: the icons of the row's state come in the order Discard, Unstage, Stage, with their tooltips", async () => {
  const s = await scene({ table: BASIC });
  let tree = hoverRow(s, "c.txt");
  assert.deepEqual(actIds(rowOf(s, "c.txt")), ["changes-act-discard-c.txt", "changes-act-unstage-c.txt", "changes-act-stage-c.txt"]);
  assert.ok(has(findById(tree, "changes-act-discard-c.txt"), "tooltip", "Discard changes"));
  assert.ok(has(findById(tree, "changes-act-unstage-c.txt"), "tooltip", "Unstage"));
  assert.ok(has(findById(tree, "changes-act-stage-c.txt"), "tooltip", "Stage"));
  s.both.hover(rowOf(s, "c.txt"), false);
  s.both.hover(rowOf(s, "a.txt"), true);
  tree = render(s);
  assert.deepEqual(actIds(rowOf(s, "a.txt")), ["changes-act-discard-a.txt", "changes-act-stage-a.txt"], "an unstaged file offers no Unstage");
  s.both.hover(rowOf(s, "a.txt"), false);
  s.both.hover(rowOf(s, "b.txt"), true);
  assert.deepEqual(actIds(rowOf(s, "b.txt")), ["changes-act-discard-b.txt", "changes-act-unstage-b.txt"], "a fully staged file offers no Stage");
});

test("AC1 the right end is one slot with the same min_w at rest and hovered, and it still holds the counts", async () => {
  const s = await scene({ table: BASIC });
  const slot = (tree, path) => findById(tree, `changes-end-${path}`);
  const rest = slot(s.tree, "c.txt");
  assert.ok(rest, "changes-end-c.txt at rest");
  const minAtRest = rest.calls.find(([n]) => n === "min_w");
  assert.ok(minAtRest, "the slot has a min_w");
  assert.ok(texts(rest).includes("+1"));
  const hovered = hoverRow(s, "c.txt");
  const minHovered = slot(hovered, "c.txt").calls.find(([n]) => n === "min_w");
  assert.deepEqual(minHovered, minAtRest);
  assert.ok(texts(slot(hovered, "c.txt")).includes("+1") && texts(slot(hovered, "c.txt")).includes(`${MINUS}1`), "the counts stay in the slot");
  s.both.hover(rowOf(s, "c.txt"), false);
  const gone = render(s);
  assert.deepEqual(actIds(gone), []);
  assert.deepEqual(slot(gone, "c.txt").calls.find(([n]) => n === "min_w"), minAtRest);
});

// ---- AC29 to AC32 as drawn

test("AC29 a conflicted row draws the three icons disabled with 'Resolve the conflict first'", async () => {
  const s = await scene({ table: BASIC });
  const tree = hoverRow(s, "d.txt");
  for (const action of ["discard", "unstage", "stage"]) {
    const icon = findById(tree, `changes-act-${action}-d.txt`);
    assert.ok(icon, action);
    assert.ok(has(icon, "tooltip", "Resolve the conflict first"), action);
    assert.equal(hasHover(icon), false, `${action} has no hover style`);
  }
});

test("AC30 during a merge Discard is drawn disabled with 'Finish the merge first' and Stage stays enabled", async () => {
  const s = await scene({ table: BASIC, ops: ["MERGE_HEAD"] });
  await s.both.apply();
  const tree = hoverRow(s, "c.txt");
  assert.ok(has(findById(tree, "changes-act-discard-c.txt"), "tooltip", "Finish the merge first"));
  assert.ok(has(findById(tree, "changes-act-stage-c.txt"), "tooltip", "Stage"));
  assert.equal(hasHover(findById(tree, "changes-act-discard-c.txt")), false);
  assert.equal(hasHover(findById(tree, "changes-act-stage-c.txt")), true);
});

test("AC30 control: with no operation the same Discard is enabled", async () => {
  const s = await scene({ table: BASIC });
  const tree = hoverRow(s, "c.txt");
  assert.ok(has(findById(tree, "changes-act-discard-c.txt"), "tooltip", "Discard changes"));
});

test("AC31 on a remote machine Discard of an untracked file is disabled with the Trash text; of a modified file it is enabled", async () => {
  const s = await scene({ table: BASIC, on: "work-box" });
  const untracked = hoverRow(s, "n.txt");
  assert.ok(has(findById(untracked, "changes-act-discard-n.txt"), "tooltip", "No Trash on a remote machine: use a terminal"));
  s.both.hover(rowOf(s, "n.txt"), false);
  const modified = hoverRow(s, "a.txt");
  assert.ok(has(findById(modified, "changes-act-discard-a.txt"), "tooltip", "Discard changes"));
  assert.ok(has(findById(modified, "changes-act-stage-a.txt"), "tooltip", "Stage"));
});

// ---- AC2: a click on an icon, and on the row

test("AC2 a click on the Stage icon runs Stage for that row and stops the click; it opens no diff", async () => {
  const s = await scene({ table: BASIC });
  const tree = hoverRow(s, "a.txt");
  const before = s.both.stops.count;
  s.both.click(findById(tree, "changes-act-stage-a.txt"));
  await settle();
  assert.equal(s.fake.writes().length, 1);
  assert.deepEqual(s.fake.writes()[0][1], ["-C", ROOT, "--literal-pathspecs", "add", "--", "a.txt"]);
  assert.ok(s.both.stops.count > before, "the click did not reach the row");
  assert.equal(findById(render(s), "diff-view"), null, "no diff opened");
});

test("AC2 a click on the row opens its diff (control for the icon click)", async () => {
  const s = await scene({ table: BASIC });
  s.both.click(rowOf(s, "a.txt"));
  await until(() => findById(render(s), "diff-view"), "the diff");
  assert.deepEqual(s.fake.writes(), []);
});

test("AC2 a click on a disabled icon adds no call and opens no diff", async () => {
  const s = await scene({ table: BASIC });
  const tree = hoverRow(s, "d.txt");
  const calls = s.fake.calls.length, before = s.both.stops.count;
  s.both.click(findById(tree, "changes-act-stage-d.txt"));
  await settle();
  assert.equal(s.fake.calls.length, calls);
  assert.deepEqual(s.fake.writes(), []);
  assert.equal(findById(render(s), "diff-view"), null);
  assert.ok(s.both.stops.count > before, "the click is stopped before the row");
});

// ---- AC4: the diff header

async function openDiff(s, path) {
  s.both.click(rowOf(s, path));
  return until(() => { const t = render(s); return (findById(t, "diff-code") || findById(t, "diff-notice")) && !texts(t).includes("Loading diff…") && t; }, `the diff of ${path}`);
}

test("AC4 the Changes diff header has diff-act-* between the Split control and the previous arrow, with the row's tooltips", async () => {
  const s = await scene({ table: BASIC });
  const tree = await openDiff(s, "c.txt");
  const header = findById(tree, "diff-header");
  const order = walk(header).map((n) => n.nodeId).filter(Boolean);
  const acts = ["diff-act-discard", "diff-act-unstage", "diff-act-stage"];
  for (const id of acts) {
    assert.ok(order.includes(id), `${id} is in the header`);
    assert.ok(order.indexOf("diff-mode-split") < order.indexOf(id) && order.indexOf(id) < order.indexOf("diff-prev"), `${id} sits between diff-mode-split and diff-prev`);
  }
  assert.deepEqual(order.filter((id) => acts.includes(id)), acts);
  assert.ok(has(findById(tree, "diff-act-discard"), "tooltip", "Discard changes"));
  assert.ok(has(findById(tree, "diff-act-unstage"), "tooltip", "Unstage"));
  assert.ok(has(findById(tree, "diff-act-stage"), "tooltip", "Stage"));
  for (const [name, value] of [["pt", 2], ["pr", 8], ["pb", 6], ["pl", 8], ["gap", 4]]) assert.ok(has(header, name, value), `header ${name} ${value}`);
});

test("AC4 a header button acts on the open file: Stage runs S1 for it", async () => {
  const s = await scene({ table: BASIC });
  const tree = await openDiff(s, "a.txt");
  s.both.click(findById(tree, "diff-act-stage"));
  await settle();
  assert.deepEqual(s.fake.writes().map(([, args]) => args), [["-C", ROOT, "--literal-pathspecs", "add", "--", "a.txt"]]);
});

test("AC4 the Git tab's commit diff has no diff-act-* (control: it has diff-prev)", async () => {
  const commits = [{ hash: HEAD, parents: [], author: "Ada", email: "ada@example.com", at: Date.now() - 3600000, subject: "Initial" }];
  const s = await scene({ table: BASIC, commits, files: { [HEAD]: [{ path: "src/a.txt", status: "modified", add: 1, del: 0 }] },
    patches: { [`${HEAD}:src/a.txt`]: PATCH.replaceAll("a.txt", "src/a.txt") }, branch: "main", patch: false });
  await until(() => { const t = s.both.render("git"); return findById(t, "git-rows") && findById(t, "git-file-src/a.txt") && t; }, "the commit's files");
  s.both.click(findById(s.both.render("git"), "git-file-src/a.txt"));
  const tree = await until(() => { const t = s.both.render("git"); return findById(t, "diff-view") && findById(t, "diff-code") && t; }, "the commit diff");
  assert.ok(findById(tree, "diff-prev"), "the header is drawn");
  assert.deepEqual(ids(tree, /^diff-act-/), []);
});

// ---- AC5: the cut and the empty states

test("AC5 520 files draw 500 rows; a row past the cut has no changes-act-* id; the first row's icons are drawn on hover", async () => {
  const table = Object.fromEntries(Array.from({ length: 520 }, (_, i) => [`f${String(i).padStart(3, "0")}.txt`, { xy: " M", add: 1, del: 0 }]));
  const s = await scene({ table });
  assert.equal(ids(s.tree, /^change-/).length, 500);
  assert.ok(texts(s.tree).includes("20 more files not shown"));
  assert.deepEqual(ids(s.tree, NEW_IDS), []);
  const tree = hoverRow(s, "f000.txt");
  assert.ok(actIds(tree).length > 0, "control: the hovered row has icons");
  assert.ok(actIds(tree).every((id) => id.endsWith("f000.txt")));
  assert.equal(findById(tree, "changes-act-stage-f519.txt"), null);
  assert.equal(findById(tree, "change-f519.txt"), null);
});

const EMPTY_STATES = [
  ["loading", () => { state.exec = () => new Promise(() => {}); }, {}],
  ["no folder", () => {}, { focus: false }],
  ["not a git repository", () => {}, { fail: "top" }],
  ["a git error", () => {}, { fail: "status" }],
  ["a clean repo", () => {}, { table: {} }],
];
for (const [name, tweak, spec] of EMPTY_STATES) {
  test(`AC5 ${name} draws no action, mark, card or result`, async () => {
    fakeOps();
    fakeChanges({ root: ROOT, table: BASIC, ...spec });
    tweak();
    const both = mountBoth({ theme: FULL });
    both.render("changes");
    await settle();
    assert.deepEqual(ids(both.render("changes"), NEW_IDS), []);
  });
}

test("AC5 control: a repo with files draws rows and, hovered, icons", async () => {
  const s = await scene({ table: BASIC });
  assert.ok(ids(s.tree, /^change-/).length > 0);
  assert.ok(actIds(hoverRow(s, "a.txt")).length > 0);
});

// ---- AC6: the stage marks

test("AC6 marks: staged and partly staged rows draw changes-mark-<path> with their tooltips; an unstaged row draws none", async () => {
  const s = await scene({ table: BASIC });
  const staged = findById(s.tree, "changes-mark-b.txt"), partly = findById(s.tree, "changes-mark-c.txt");
  assert.ok(staged && partly);
  assert.ok(has(staged, "tooltip", "Staged"));
  assert.ok(has(partly, "tooltip", "Partly staged"));
  assert.ok(svgs(partly).some((p) => p.endsWith("stage-partly.svg")));
  assert.ok(svgs(staged).some((p) => p.endsWith("check.svg")));
  assert.equal(findById(s.tree, "changes-mark-a.txt"), null);
  assert.equal(findById(s.tree, "changes-mark-n.txt"), null);
  assert.equal(findById(s.tree, "changes-mark-d.txt"), null, "a conflict has no mark");
});

test("AC6 the mark sits left of the badge letter", async () => {
  const s = await scene({ table: BASIC });
  const row = rowOf(s, "c.txt");
  const order = walk(row);
  const mark = order.indexOf(findById(row, "changes-mark-c.txt"));
  const badge = order.findIndex((n) => n.kids.includes("M"));
  assert.ok(mark >= 0 && badge >= 0 && mark < badge);
});

test("AC6 a list with no staged row draws no changes-mark-* (control: with one it does)", async () => {
  const none = await scene({ table: { "a.txt": { xy: " M", add: 1, del: 0 }, "n.txt": { xy: "??" } } });
  assert.deepEqual(ids(none.tree, /^changes-mark-/), []);
  const some = await scene({ table: { "a.txt": { xy: " M", add: 1, del: 0 }, "b.txt": { xy: "M ", add: 1, del: 0 } } });
  assert.deepEqual(ids(some.tree, /^changes-mark-/), ["changes-mark-b.txt"]);
});

test("AC6 a refresh runs one status and one numstat read and no other git command", async () => {
  const s = await scene({ table: BASIC });
  const kinds = ["status", "numstat", "status2", "dirs", "hash", "exists", "patch", "add", "restore", "rm", "trash", "sh"];
  const before = Object.fromEntries(kinds.map((k) => [k, s.fake.count(k)]));
  await s.both.apply();
  const delta = Object.fromEntries(kinds.map((k) => [k, s.fake.count(k) - before[k]]));
  assert.equal(delta.status, 1);
  assert.equal(delta.numstat, 1);
  for (const kind of kinds.filter((k) => !["status", "numstat"].includes(k))) assert.equal(delta[kind], 0, kind);
});

// ---- AC7 to AC9: the end of an action

const OK = { stdout: "", stderr: "", code: 0 };

for (const on of [null, "work-box"]) {
  const where = on ? "a remote repo" : "a local repo";
  test(`AC8 after a held Stage ends, ${where} starts one new status read at once and the mark follows (AC7)`, async () => {
    const hold = deferred();
    const s = await scene({ table: BASIC, on, write: () => hold.promise });
    const tree = hoverRow(s, "a.txt");
    s.both.click(findById(tree, "changes-act-stage-a.txt"));
    await settle();
    assert.equal(s.fake.writes().length, 1, "the write is held");
    const reads = s.fake.count("status");
    await settle();
    assert.equal(s.fake.count("status"), reads, "no read while the write runs");
    s.fake.set({ "a.txt": { xy: "M " } });
    hold.resolve(OK);
    await settle();
    assert.equal(s.fake.count("status"), reads + 1, "one read starts at once");
    const out = render(s);
    assert.ok(findById(out, "changes-mark-a.txt"), "the row stays and now has the staged mark");
    assert.ok(has(findById(out, "changes-mark-a.txt"), "tooltip", "Staged"));
    assert.equal(findById(out, "changes-result"), null, "a success shows no panel");
  });

  test(`AC8 after a failed Stage, ${where} also reads at once, and the panel shows`, async () => {
    const s = await scene({ table: BASIC, on, write: () => ({ code: 128, stderr: "fatal: no good" }) });
    const reads = s.fake.count("status");
    s.both.click(findById(hoverRow(s, "a.txt"), "changes-act-stage-a.txt"));
    await settle();
    assert.equal(s.fake.count("status"), reads + 1);
    assert.ok(findById(render(s), "changes-result"));
  });
}

test("AC9 an open diff stays on its file after a Stage ends and is read again", async () => {
  const hold = deferred();
  const s = await scene({ table: BASIC, write: () => hold.promise });
  const tree = await openDiff(s, "a.txt");
  s.both.click(findById(tree, "diff-act-stage"));
  await settle();
  const reads = s.patches.length;
  s.fake.set({ "a.txt": { xy: "M " } });
  hold.resolve(OK);
  await until(() => s.patches.length > reads, "the diff to be read again");
  const out = render(s);
  assert.ok(findById(out, "diff-view"), "the diff is still open");
  assert.ok(texts(findById(out, "diff-path")).includes("a.txt"));
  assert.equal(texts(out).includes("This file has no changes any more."), false);
});

test("AC9 after a Discard of the open file the diff shows 'This file has no changes any more.' and no header actions", async () => {
  let fake = null;
  const s = await scene({ table: BASIC, write: (args) => { if (args.includes("--worktree")) fake.set({ "a.txt": null }); } });
  fake = s.fake;
  const tree = await openDiff(s, "a.txt");
  s.both.click(findById(tree, "diff-act-discard"));
  const card = await until(() => findById(render(s), "changes-confirm-yes"), "the card");
  s.both.click(card);
  const out = await until(() => { const t = render(s); return texts(t).includes("This file has no changes any more.") && t; }, "the GONE text");
  assert.deepEqual(ids(out, /^diff-act-/), []);
});

// ---- AC10: the card as drawn

const CARDS = [
  ["modified", " M", {}, "Discard all changes to a.txt? Staged and unstaged edits go back to the last commit. This cannot be undone.", "Discard"],
  ["deleted", " D", { disk: "absent" }, "Restore a.txt from the last commit?", "Restore"],
  ["untracked", "??", {}, "Move a.txt to the Trash? Git does not track it, so the Trash will hold the only copy.", "Move to Trash"],
  ["added, on disk", "A ", {}, "Unstage a.txt and move it to the Trash? It is not in the last commit.", "Move to Trash"],
  ["added, not on disk", "A ", { disk: "absent" }, "Unstage a.txt? It is not in the last commit and not on disk.", "Unstage"],
  ["renamed", "R ", { from: "old.txt" }, "Undo the rename of old.txt to a.txt? old.txt comes back from the last commit and a.txt goes to the Trash.", "Undo rename"],
];
for (const [name, xy, extra, text, yes] of CARDS) {
  test(`AC10 ${name}: the card in the list has the text and the button, word for word; no write ran`, async () => {
    const s = await scene({ table: { "a.txt": { xy, add: 1, del: 0, ...extra } } });
    s.both.click(findById(hoverRow(s, "a.txt"), "changes-act-discard-a.txt"));
    const tree = await until(() => findById(render(s), "changes-confirm") && render(s), "the card");
    assert.deepEqual(texts(findById(tree, "changes-confirm-text")), [text]);
    assert.deepEqual(texts(findById(tree, "changes-confirm-yes")), [yes]);
    assert.deepEqual(texts(findById(tree, "changes-confirm-no")), ["Cancel"]);
    assert.deepEqual(s.fake.writes(), []);
  });
}

test("AC10 the card sits between changes-head and changes-list; under the diff header when a diff is open", async () => {
  const s = await scene({ table: BASIC });
  s.both.click(findById(hoverRow(s, "a.txt"), "changes-act-discard-a.txt"));
  let tree = await until(() => findById(render(s), "changes-confirm") && render(s), "the card");
  const order = walk(tree).map((n) => n.nodeId);
  assert.ok(order.indexOf("changes-head") < order.indexOf("changes-confirm") && order.indexOf("changes-confirm") < order.indexOf("changes-list"));
  assert.equal(walk(findById(tree, "changes-list")).includes(findById(tree, "changes-confirm")), false);
  s.both.click(findById(tree, "changes-confirm-no"));
  assert.equal(findById(render(s), "changes-confirm"), null, "Cancel closes it");

  tree = await openDiff(s, "a.txt");
  s.both.click(findById(tree, "diff-act-discard"));
  tree = await until(() => findById(render(s), "changes-confirm") && render(s), "the card under the diff header");
  const inDiff = walk(findById(tree, "diff-view")).map((n) => n.nodeId);
  assert.ok(inDiff.includes("changes-confirm"));
  assert.ok(inDiff.indexOf("diff-header") < inDiff.indexOf("changes-confirm"));
  assert.equal(walk(findById(tree, "diff-header")).includes(findById(tree, "changes-confirm")), false);
  assert.ok(!inDiff.includes("diff-code") || inDiff.indexOf("changes-confirm") < inDiff.indexOf("diff-code"));
});

// ---- AC27: a stale press

test("AC27 a Stage press on a row kept from an older render, after the XY changed, runs nothing and starts a read", async () => {
  const s = await scene({ table: BASIC });
  const kept = findById(hoverRow(s, "a.txt"), "changes-act-stage-a.txt");
  s.fake.set({ "a.txt": { xy: "MM" } });
  await s.both.apply();
  const reads = s.fake.count("status");
  s.both.click(kept);
  await settle();
  assert.deepEqual(s.fake.writes(), [], "nothing ran");
  assert.ok(s.fake.count("status") > reads, "a read started");
});

test("AC27 control: the same press with the XY unchanged runs S1", async () => {
  const s = await scene({ table: BASIC });
  const kept = findById(hoverRow(s, "a.txt"), "changes-act-stage-a.txt");
  await s.both.apply();
  s.both.click(kept);
  await settle();
  assert.deepEqual(s.fake.writes().map(([, args]) => args), [["-C", ROOT, "--literal-pathspecs", "add", "--", "a.txt"]]);
});

// ---- AC28: an action that ends away from the tab

test("AC28 an action that ends after leave gives one notice '<folder>: <title>' and no panel", async () => {
  const hold = deferred();
  const s = await scene({ table: BASIC, write: () => hold.promise });
  s.both.click(findById(hoverRow(s, "a.txt"), "changes-act-stage-a.txt"));
  await settle();
  s.both.leave("changes");
  hold.resolve(OK);
  await settle();
  assert.deepEqual(state.toasts.map((t) => t.title), ["repo: Stage done"]);
  assert.equal(findById(render(s), "changes-result"), null);
});

test("AC28 an action that ends after a focus move gives one notice and no panel", async () => {
  const hold = deferred();
  const s = await scene({ table: BASIC, write: () => hold.promise });
  s.both.click(findById(hoverRow(s, "a.txt"), "changes-act-stage-a.txt"));
  await settle();
  s.fake.setRepo({ root: "/work/other" });
  focusRepo("/work/other");
  await s.both.apply();
  hold.resolve(OK);
  await settle();
  assert.deepEqual(state.toasts.map((t) => t.title), ["repo: Stage done"]);
  assert.equal(findById(render(s), "changes-result"), null);
});

test("AC28 control: an action that ends with the tab shown gives no notice", async () => {
  const hold = deferred();
  const s = await scene({ table: BASIC, write: () => hold.promise });
  s.both.click(findById(hoverRow(s, "a.txt"), "changes-act-stage-a.txt"));
  await settle();
  hold.resolve(OK);
  await settle();
  assert.deepEqual(state.toasts, []);
});

// ---- AC33 to AC35: the result panel

const LOCK_TEXT = ["fatal: Unable to create '/work/repo/.git/index.lock': File exists.", "hint: Another git process seems to be running.", "Remove the file to continue."].join("\n");

test("AC33 a non-zero exit draws changes-result with the title, git's lines and Copy; Copy puts the full text on the clipboard", async () => {
  const s = await scene({ table: BASIC, write: () => ({ code: 128, stderr: LOCK_TEXT }) });
  s.both.click(findById(hoverRow(s, "a.txt"), "changes-act-stage-a.txt"));
  await settle();
  const tree = render(s);
  assert.ok(findById(tree, "changes-result"));
  assert.deepEqual(texts(findById(tree, "changes-result-title")), ["Stage failed"]);
  const lines = texts(findById(tree, "changes-result-lines"));
  assert.deepEqual(lines, ["fatal: Unable to create '/work/repo/.git/index.lock': File exists.", "Remove the file to continue."]);
  s.both.click(findById(tree, "changes-result-copy"));
  const copied = s.both.cx.clipboard.at(-1);
  assert.ok(copied.includes("hint: Another git process"), "the full text, hint lines too");
  assert.ok(copied.includes("index.lock"));
  s.both.click(findById(tree, "changes-result-close"));
  assert.equal(findById(render(s), "changes-result"), null);
});

test("AC34 a rejected exec draws the 30 s text, never a success", async () => {
  const s = await scene({ table: BASIC, write: () => { throw new Error("spawn failed"); } });
  s.both.click(findById(hoverRow(s, "a.txt"), "changes-act-stage-a.txt"));
  await settle();
  const tree = render(s);
  assert.deepEqual(texts(findById(tree, "changes-result-title")), ["Stage failed"]);
  assert.deepEqual(texts(findById(tree, "changes-result-lines")), ["Git did not answer in 30 s. Check the repo in a terminal before you try again."]);
});

test("AC35 a success draws no panel and a new action clears an old one", async () => {
  let reply = { code: 128, stderr: "fatal: no good" };
  const s = await scene({ table: BASIC, write: () => reply });
  s.both.click(findById(hoverRow(s, "a.txt"), "changes-act-stage-a.txt"));
  await settle();
  assert.ok(findById(render(s), "changes-result"), "control: a failure draws the panel");
  reply = OK;
  s.both.click(findById(hoverRow(s, "a.txt"), "changes-act-stage-a.txt"));
  await settle();
  assert.equal(findById(render(s), "changes-result"), null);
});

// ---- AC37 and AC39: look and width

test("AC37 an enabled icon is muted at rest and turns foreground on hover; Discard turns the error color", async () => {
  const s = await scene({ table: BASIC });
  const tree = hoverRow(s, "c.txt");
  const errorText = lib.changeTokens(FULL).errorText;
  for (const action of ["unstage", "stage"]) {
    const icon = findById(tree, `changes-act-${action}-c.txt`);
    assert.ok(colorsIn(icon).length > 0 && colorsIn(icon).every((c) => c === FULL.muted), `${action} rests in muted`);
    assert.ok(hoverColors(icon).includes(FULL.foreground), `${action} turns foreground on hover`);
    assert.equal(hoverColors(icon).includes(errorText), false);
  }
  const discard = findById(tree, "changes-act-discard-c.txt");
  assert.ok(colorsIn(discard).every((c) => c === FULL.muted), "discard rests in muted");
  assert.ok(hoverColors(discard).includes(errorText), "discard turns the error color");
  assert.equal(typeof discard.onClick, "function");
});

test("AC37 a disabled icon is muted with no hover style (control: the enabled one has a hover)", async () => {
  const s = await scene({ table: BASIC });
  const tree = hoverRow(s, "d.txt");
  const icon = findById(tree, "changes-act-stage-d.txt");
  assert.ok(colorsIn(icon).length > 0 && colorsIn(icon).every((c) => c === FULL.muted));
  assert.equal(hasHover(icon), false);
  s.both.hover(rowOf(s, "d.txt"), false);
  assert.equal(hasHover(findById(hoverRow(s, "a.txt"), "changes-act-stage-a.txt")), true);
});

test("AC37 the card's confirm button is solid and Cancel is plain", async () => {
  const s = await scene({ table: BASIC });
  s.both.click(findById(hoverRow(s, "a.txt"), "changes-act-discard-a.txt"));
  const tree = await until(() => findById(render(s), "changes-confirm") && render(s), "the card");
  assert.ok(has(findById(tree, "changes-confirm-yes"), "bg", FULL.solid));
  assert.equal(walk(findById(tree, "changes-confirm-no")).some((n) => n.calls.some(([name, args]) => name === "bg" && args[0] === FULL.solid)), false);
});

test("AC39 at 240 px the hovered row keeps its slot, and the path has min_w(0) and truncate", async () => {
  const s = await scene({ table: BASIC });
  const root = findById(s.tree, "tab-changes");
  const resize = root.calls.find(([n]) => n === "on_size_change")[1][0];
  during(s.both.cx, (c) => resize({ width: 240, height: 600 }, c));
  const tree = hoverRow(s, "c.txt");
  assert.ok(findById(tree, "changes-end-c.txt"));
  assert.equal(actIds(tree).length, 3);
  const path = walk(rowOf(s, "c.txt")).find((n) => n.kids.includes("c.txt"));
  assert.ok(path && has(path, "min_w", 0) && path.calls.some(([n]) => n === "truncate"));
});
