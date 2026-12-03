// Two parts of the review fixes of the Changes actions (critical). A Discard that fails right after the focus moved to
// another folder of the same repo is told once and keeps its panel, with Copy (AC28, AC33). A list read that began while
// the tab was hidden and ends once it is back still leaves the open diff, and a hovered row, knowing the operation in progress
// (AC30). A Discard that fails while the tab is hidden is told in a notice only (AC28).
import { fakeChanges, mountBoth, fakeOps, FULL, state, reset, settle, deferred, focusRepo, findById, walk, texts, has } from "./support/changes-actions-kit.js";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

beforeEach(() => { reset(); state.toasts = []; });

const ROOT = "/work/repo", SUB = `${ROOT}/sub`, OTHER = "/work/other";
const TABLE = { "a.txt": { xy: " M", add: 1, del: 0 } };
const PATCH = ["diff --git a/a.txt b/a.txt", "index 1111111..2222222 100644", "--- a/a.txt", "+++ b/a.txt", "@@ -1 +1 @@", "-old", "+new", ""].join("\n");

// Both tabs over the fake git. hold(match) keeps the matching calls waiting until release(); the diff's patch read gets a text.
function scene(over = {}) {
  const fake = fakeChanges({ table: TABLE, ...over });
  const inner = state.exec, holds = [];
  state.exec = async (cmd, args, opts = {}) => {
    const held = holds.find((h) => h.match(cmd, args));
    if (held) { held.started.push(args); await held.promise; }
    const out = await inner(cmd, args, opts);
    return cmd === "git" && args.includes("-U3") && out.code === 0 ? { ...out, stdout: PATCH } : out;
  };
  const hold = (match) => {
    const gate = deferred();
    const h = { match, started: [], promise: gate.promise, release: () => { holds.splice(holds.indexOf(h), 1); gate.resolve(); } };
    holds.push(h);
    return h;
  };
  return { fake, m: mountBoth({ theme: FULL }), hold };
}

async function until(check, what) {
  for (let i = 0; i < 150; i++) {
    const value = await check();
    if (value) return value;
    await settle();
  }
  return assert.fail(`timed out waiting for ${what}`);
}
const shows = (m, id) => until(() => { const t = m.render("changes"); return findById(t, id) && t; }, id);
const tipsIn = (node) => walk(node).flatMap((n) => n.calls.filter(([name]) => name === "tooltip").map(([, args]) => String(args[0])));
const hoverStyled = (node) => walk(node).some((n) => n.calls.some(([name]) => name === "hover"));
// The app draws again after each change; here the tab is drawn until every started task has ended.
const redraws = async (m) => { for (let i = 0; i < 4; i++) { m.render("changes"); await settle(); } };

// Hides the Changes tab as main.js does it. -> a function that shows it again (the next draw is the test's).
function hide(m) {
  const sidebar = state.shared["herdsidian.sidebar"], layout = state.shared["herdsidian.sidebar-layout"];
  state.shared["herdsidian.sidebar"] = { tab: "files" };
  state.shared["herdsidian.sidebar-layout"] = { split: null };
  m.leave("changes");
  return () => { state.shared["herdsidian.sidebar"] = sidebar; state.shared["herdsidian.sidebar-layout"] = layout; };
}
const isListRead = (cmd, args) => cmd === "git" && args.includes("status") && args.includes("--porcelain=v1");

// ---- AC28, AC33: the panel after a focus move ----

const STDERR = "error: unable to unlink old 'a.txt': Permission denied\nhint: check the folder\n";

// A Discard of a.txt with its `restore --worktree` step in flight; fail() makes that step exit 1.
async function heldWorktreeStep() {
  const step = deferred();
  const { fake, m } = scene({ write: (args) => (args.includes("--worktree") ? step.promise : null) });
  m.hover(findById(await shows(m, "change-a.txt"), "change-a.txt"), true);
  await settle();
  m.click(findById(m.render("changes"), "changes-act-discard-a.txt"));
  m.click(findById(await shows(m, "changes-confirm"), "changes-confirm-yes"));
  await until(() => fake.writes().length === 2, "the held restore --worktree");
  await settle();
  return { fake, m, fail: () => step.resolve({ code: 1, stdout: "", stderr: STDERR }) };
}

// That Discard fails after the focus moved to `cwd` (a folder of `root`) and before the watch read that folder; then the
// read is applied and everything settles.
async function failAfterMoveTo(cwd, root) {
  const { fake, m, fail } = await heldWorktreeStep();
  const readNew = () => fake.calls.some(([, args]) => args.includes(cwd) && args.includes("rev-parse"));
  fake.setRepo({ root });
  focusRepo(cwd);
  assert.ok(!readNew(), "the new folder is not read yet");
  fail();
  await settle();
  await m.apply();
  await redraws(m);
  assert.ok(readNew(), "the new folder was read");
  assert.equal(m.watch.data.root, root);
  return { m, tree: m.render("changes") };
}

test("AC28 a Discard that fails after the focus moved to a subfolder of its repo gives one notice, and the panel stays with Copy", async () => {
  const { m, tree } = await failAfterMoveTo(SUB, ROOT);
  assert.deepEqual(state.toasts.map((t) => t.title), ["repo: Discard failed"]);
  const panel = findById(tree, "changes-result");
  assert.ok(panel, "the panel is drawn");
  assert.ok(texts(panel).join(" ").includes("Discard failed"));
  assert.ok(texts(panel).includes(STDERR.split("\n")[0]), "git's line is in the panel");
  m.click(findById(tree, "changes-result-copy"));
  assert.ok(m.cx.clipboard.at(-1)?.includes(STDERR.trim()), "Copy gives git's full text");
});

test("AC28 control: the same failure after the focus moved to another repo gives one notice and no panel", async () => {
  const { tree } = await failAfterMoveTo(OTHER, OTHER);
  assert.deepEqual(state.toasts.map((t) => t.title), ["repo: Discard failed"]);
  assert.ok(findById(tree, "change-a.txt"), "the other repo's list is drawn");
  assert.equal(findById(tree, "changes-result"), null, "no panel");
});

test("AC28 a Discard that fails while the tab is hidden gives one notice, and no panel when the tab comes back", async () => {
  const { m, fail } = await heldWorktreeStep();
  const show = hide(m);
  fail();
  await settle();
  await settle();
  assert.deepEqual(state.toasts.map((t) => t.title), ["repo: Discard failed"]);
  show();
  await redraws(m);
  const tree = m.render("changes");
  assert.ok(findById(tree, "change-a.txt"), "the list is drawn again");
  assert.equal(findById(tree, "changes-result"), null, "the failure is not told twice");
  assert.equal(state.toasts.length, 1, "still one notice");
});

test("AC28 control: the same failure with the tab shown keeps the panel and gives no notice", async () => {
  const { m, fail } = await heldWorktreeStep();
  fail();
  await settle();
  await redraws(m);
  const panel = findById(m.render("changes"), "changes-result");
  assert.ok(panel, "the panel is drawn");
  assert.ok(texts(panel).join(" ").includes("Discard failed"));
  assert.deepEqual(state.toasts, []);
});

// ---- AC30: a read that crosses the moment the tab comes back ----

// What the watch knows about the operation when the tab comes back, and whether the app draws again before the read ends.
const CROSSINGS = [
  { how: "the operation not known at the return, one draw before the read ends", knownBefore: false, redrawn: false },
  // The app draws again once the operation asked for at the return is known, so before a slow list read ends.
  { how: "the operation not known at the return, drawn again before the read ends", knownBefore: false, redrawn: true },
  { how: "'no operation' known from a read before the tab was hidden", knownBefore: true, redrawn: false },
];

// A diff open, the tab hidden, the operation begins; a list read starts while hidden and ends after the tab is back.
// No row is hovered at any time. -> diff-act-discard once everything settled.
async function discardAfterCrossing(names, { knownBefore, redrawn }) {
  const { m, hold } = scene();
  m.click(findById(await shows(m, "change-a.txt"), "change-a.txt"));
  await shows(m, "diff-act-discard");
  if (knownBefore) { await m.apply(); await redraws(m); }
  const show = hide(m);
  await settle();
  fakeOps(names);
  if (!knownBefore) await m.apply(); // an earlier read while hidden: it does not ask for the operation
  const read = hold(isListRead);
  const rev = m.watch.rev;
  await m.apply();
  assert.equal(read.started.length, 1, "the list read is in flight while hidden");
  show();
  m.render("changes");
  if (redrawn) await redraws(m);
  assert.equal(m.watch.rev, rev, "the read is still in flight with the tab back");
  read.release();
  await settle();
  await redraws(m);
  assert.ok(m.watch.rev > rev, "the read was applied after the tab was back");
  const tree = m.render("changes");
  assert.ok(findById(tree, "diff-view"), "the diff is still open");
  return findById(tree, "diff-act-discard");
}

for (const crossing of CROSSINGS) {
  test(`AC30 a merge, and a list read that began while hidden and ends once the tab is back (${crossing.how}): diff-act-discard is disabled`, async () => {
    const discard = await discardAfterCrossing(["MERGE_HEAD"], crossing);
    assert.ok(has(discard, "tooltip", "Finish the merge first"), `the tooltip is the reason, got ${JSON.stringify(tipsIn(discard))}`);
    assert.ok(!hoverStyled(discard), "no hover style");
  });

  test(`AC30 control: no merge, the same read (${crossing.how}): diff-act-discard is enabled`, async () => {
    const discard = await discardAfterCrossing([], crossing);
    assert.ok(has(discard, "tooltip", "Discard changes"));
    assert.ok(hoverStyled(discard), "it has a hover style");
  });
}

// ---- AC30: a list read that lands while a hovered row's operation is being read ----

// The row of a.txt is hovered once, with the operation unknown; its operation read is held. A list read that began while
// the tab was hidden (so it does not ask for the operation) then lands with the same files, and the held read is released.
async function discardAfterOvertake(names) {
  const { m, hold } = scene();
  await shows(m, "change-a.txt");
  const show = hide(m);
  await settle();
  const ops = fakeOps(names), answer = state.readTextFile, gate = deferred();
  const opReads = () => ops.paths.filter((path) => path.endsWith("/MERGE_HEAD")).length;
  let held = true;
  state.readTextFile = async (path, opts) => {
    const text = answer(path, opts);
    if (held) await gate.promise;
    return text;
  };
  const read = hold(isListRead);
  await m.apply();
  assert.equal(read.started.length, 1, "the list read is in flight while hidden");
  show();
  const tree = m.render("changes");
  assert.equal(opReads(), 0, "the operation was not read yet");
  m.hover(findById(tree, "change-a.txt"), true);
  await settle();
  assert.equal(opReads(), 1, "the hover reads the operation");
  const before = m.watch.data, rev = m.watch.rev;
  read.release();
  await settle();
  assert.equal(m.watch.rev, rev + 1, "the list read landed during the operation read");
  assert.deepEqual(m.watch.data, before, "with the same files, and no operation");
  held = false;
  gate.resolve();
  await settle();
  await redraws(m);
  const reads = opReads();
  assert.ok(reads <= 3, `a few operation reads, got ${reads}`);
  await redraws(m);
  await redraws(m);
  assert.equal(opReads(), reads, "redraws read the operation no more");
  const discard = findById(m.render("changes"), "changes-act-discard-a.txt");
  assert.ok(discard, "the row is still hovered");
  return discard;
}

test("AC30 a merge, and a list read that lands while the hovered row's operation is read: its Discard is disabled with no new hover, after a few reads", async () => {
  const discard = await discardAfterOvertake(["MERGE_HEAD"]);
  assert.ok(has(discard, "tooltip", "Finish the merge first"), `the tooltip is the reason, got ${JSON.stringify(tipsIn(discard))}`);
  assert.ok(!hoverStyled(discard), "no hover style");
});

test("AC30 control: no merge, the same reads: the hovered row's Discard is enabled", async () => {
  const discard = await discardAfterOvertake([]);
  assert.ok(has(discard, "tooltip", "Discard changes"));
  assert.ok(hoverStyled(discard), "it has a hover style");
});
