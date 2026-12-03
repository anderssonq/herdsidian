// Stage and Unstage on real git (AC7, AC21, AC33, AC36; not critical): no work-tree byte changes, the XY of the plan's
// table after each step, a failed git (an index.lock, a failing clean filter) shows git's own lines after one exec. The
// gate is driven as the tab drives it: press, then run. Written from the spec and the plan's contracts; modules load
// lazily, so a missing one fails the test that needs it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { tempRepo, git, put, filesOf, realIo, fakeTrash } from "./support/changes-actions-kit.js";
import { parseStatus } from "../mods/herdsidian/changes.js";

let gateMod = null, gateFailure = null, rulesMod = null, rulesFailure = null;
try { gateMod = await import("../mods/herdsidian/changes-gate.js"); } catch (e) { gateFailure = e; }
try { rulesMod = await import("../mods/herdsidian/changes-actions.js"); } catch (e) { rulesFailure = e; }
const gateApi = () => { if (gateFailure) throw gateFailure; return gateMod; };
const rulesApi = () => { if (rulesFailure) throw rulesFailure; return rulesMod; };

const rmFile = (dir, path) => rmSync(join(dir, path));

const BASE = { "a.txt": "one\ntwo\n", "b.txt": "bee\n", "old name.txt": "same text\nsecond line\n", "keep.txt": "keep\n" };

// The rows of the list, as the tab reads them: { path, from, xy } from the real `git status --porcelain=v1 -z`.
function rowsOf(dir) {
  const text = git(dir, "status", "--porcelain=v1", "-z", "--branch");
  const xy = rulesApi().xyList(text);
  return parseStatus(text).entries.map((e, i) => ({ path: e.path, from: e.from, xy: xy[i] }));
}
const mapOf = (dir) => Object.fromEntries(rowsOf(dir).map((r) => [r.path, r.xy]));

// One Stage or Unstage as the tab does it: press with the latest rows, then run. Returns the gate's outcome and the io.
async function act(dir, io, action, path, rowOverride = null) {
  const rows = rowsOf(dir);
  const row = rowOverride ?? rows.find((r) => r.path === path);
  assert.ok(row, `a row for ${path}`);
  const head = git(dir, "rev-parse", "HEAD").trim();
  const gate = new (gateApi().ChangesGate)(io);
  const answer = gate.press(action, row, { root: dir, on: null, head, op: null, latest: (p) => rows.find((r) => r.path === p)?.xy ?? null, note: null });
  assert.equal(answer, "run", `${action} ${path} is accepted`);
  return gate.run();
}

const SCENARIOS = [
  { name: " M", setup: (d) => put(d, "a.txt", "one\ntwo\nthree\n"), steps: [["stage", "a.txt", { "a.txt": "M " }], ["unstage", "a.txt", { "a.txt": " M" }]] },
  { name: "MM", setup: (d) => { put(d, "a.txt", "one\ntwo\nthree\n"); git(d, "add", "a.txt"); put(d, "a.txt", "one\ntwo\nthree\nfour\n"); },
    steps: [["unstage", "a.txt", { "a.txt": " M" }], ["stage", "a.txt", { "a.txt": "M " }]] },
  { name: " D", setup: (d) => rmFile(d, "b.txt"), steps: [["stage", "b.txt", { "b.txt": "D " }], ["unstage", "b.txt", { "b.txt": " D" }]] },
  { name: "AM", setup: (d) => { put(d, "n.txt", "new\n"); git(d, "add", "n.txt"); put(d, "n.txt", "new\nmore\n"); },
    steps: [["stage", "n.txt", { "n.txt": "A " }], ["unstage", "n.txt", { "n.txt": "??" }]] },
  { name: "RM", setup: (d) => { git(d, "mv", "old name.txt", "new name.txt"); put(d, "new name.txt", "same text\nsecond line\nthird\n"); },
    steps: [["stage", "new name.txt", { "new name.txt": "R " }], ["unstage", "new name.txt", { "old name.txt": " D", "new name.txt": "??" }]] },
  { name: "?? folder", setup: (d) => { put(d, "dir/x.md", "x\n"); put(d, "dir/y.md", "y\n"); }, steps: [["stage", "dir/", { "dir/x.md": "A ", "dir/y.md": "A " }]] },
];

for (const scenario of SCENARIOS) {
  test(`AC21 and AC7 ${scenario.name}: Stage and Unstage change no work-tree byte, and the rows follow the table`, async () => {
    const dir = tempRepo({ files: BASE, commit: true });
    scenario.setup(dir);
    const io = realIo(dir, fakeTrash());
    for (const [action, path, expected] of scenario.steps) {
      const before = filesOf(dir);
      const outcome = await act(dir, io, action, path);
      assert.ok(!outcome || outcome.kind === "done", `${action} ${path}: ${JSON.stringify(outcome)}`);
      assert.deepEqual(filesOf(dir), before, `${action} ${path} left every work-tree file as it was`);
      const now = mapOf(dir);
      for (const [file, xy] of Object.entries(expected)) assert.equal(now[file], xy, `${action} ${path}: ${file}`);
    }
    assert.deepEqual(io.calls.filter(([cmd]) => /trash/.test(cmd)), [], "no Trash call");
  });
}

// ---- AC33: an index.lock

test("AC33 a .git/index.lock: Stage fails after one exec, titled 'Stage failed', and the first line names index.lock", async () => {
  const dir = tempRepo({ files: BASE, commit: true });
  put(dir, "a.txt", "one\ntwo\nthree\n");
  put(dir, ".git/index.lock", "");
  const io = realIo(dir, fakeTrash());
  const before = filesOf(dir);
  const outcome = await act(dir, io, "stage", "a.txt");
  assert.equal(outcome.title, "Stage failed");
  assert.equal(outcome.kind, "failed");
  assert.ok(outcome.lines[0].includes("index.lock"), outcome.lines[0]);
  assert.equal(io.calls.length, 1, "one exec: nothing is retried");
  assert.deepEqual(filesOf(dir), before);
});

test("AC33 control: the same Stage with no lock file runs and stages the file", async () => {
  const dir = tempRepo({ files: BASE, commit: true });
  put(dir, "a.txt", "one\ntwo\nthree\n");
  const io = realIo(dir, fakeTrash());
  const outcome = await act(dir, io, "stage", "a.txt");
  assert.ok(!outcome || outcome.kind === "done");
  assert.equal(mapOf(dir)["a.txt"], "M ");
});

// ---- AC36: a failing clean filter

test("AC36 a repo-local clean filter that exits 1: Stage fails and shows git's lines; nothing is staged", async () => {
  const dir = tempRepo({ files: BASE, commit: true });
  git(dir, "config", "filter.bad.clean", "exit 1");
  git(dir, "config", "filter.bad.required", "true");
  put(dir, ".gitattributes", "a.txt filter=bad\n");
  put(dir, "a.txt", "one\ntwo\nthree and a longer line\n");
  const io = realIo(dir, fakeTrash());
  const before = filesOf(dir);
  // The row is built by hand: reading the status would already run the failing filter.
  const outcome = await act(dir, io, "stage", "a.txt", { path: "a.txt", from: null, xy: " M" });
  assert.equal(outcome.title, "Stage failed");
  assert.equal(outcome.kind, "failed");
  assert.ok(outcome.lines.length >= 1 && outcome.lines.length <= 4);
  assert.match(outcome.lines.join("\n"), /filter/);
  assert.equal(git(dir, "diff", "--cached", "--name-only"), "", "nothing was staged");
  assert.deepEqual(filesOf(dir), before);
});
