// A collapsed repo stays collapsed between refreshes: the next read of the same root asks for "normal" first, so a huge new
// folder is not listed again on every refresh. It ends when the untracked rows of the normal read change and the all read
// is under the limit. The worktree poll does the same.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mount, reset, world, state, during, settle } from "./support/changes-kit.js";
import * as changes from "../mods/herdsidian/changes.js";

// A namespace import: a missing export fails its own test, not the whole file.
const { untrackedMode, hasFolderRow, summary } = changes;
const { WorktreesWatch } = await import("../mods/herdsidian/worktrees-watch.js");

beforeEach(reset);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, what) {
  for (let i = 0; i < 200; i++) {
    const value = await check();
    if (value) return value;
    await sleep(15);
  }
  assert.fail(`timed out waiting for ${what}`);
}

const BIG = 6000; // over UNTRACKED_LIMIT (5000)
const files = (n) => "## main\0" + Array.from({ length: n }, (_v, i) => `?? big/f${i}.txt\0`).join("");
const folder = "## main\0?? big/\0";
const noFolder = "## main\0?? only.txt\0"; // a normal read with no untracked folder row

// ---- the pure helpers ----

test("untrackedMode: normal when sticky, all otherwise", () => {
  assert.equal(typeof untrackedMode, "function");
  assert.equal(untrackedMode(true), "normal");
  assert.equal(untrackedMode(false), "all");
  assert.equal(untrackedMode(undefined), "all");
});

test("hasFolderRow: an untracked path that ends in a slash", () => {
  assert.equal(typeof hasFolderRow, "function");
  assert.equal(hasFolderRow([{ kind: "untracked", path: "big/" }]), true);
  assert.equal(hasFolderRow([{ kind: "modified", path: "a.txt" }, { kind: "untracked", path: "x/y/" }]), true);
  // controls: no row, a file, a tracked path with a slash, an empty list
  assert.equal(hasFolderRow([]), false);
  assert.equal(hasFolderRow([{ kind: "untracked", path: "big/f1.txt" }]), false);
  assert.equal(hasFolderRow([{ kind: "modified", path: "dir/" }]), false);
});

// ---- summary ----

test("summary collapsed: N change(s) on X, not files changed; the default is unchanged", () => {
  assert.equal(typeof summary, "function");
  assert.equal(summary(1, "main", { collapsed: true }), "1 change on main");
  assert.equal(summary(3, "main", { collapsed: true }), "3 changes on main");
  assert.equal(summary(2, "", { collapsed: true }), "2 changes");
  assert.equal(summary(1, "main"), "1 file changed on main");
  assert.equal(summary(3, "main"), "3 files changed on main");
  assert.equal(summary(3, "main", { collapsed: false }), "3 files changed on main");
  assert.equal(summary(0, "main", { collapsed: true }), "No changes on main");
});

// ---- the sticky collapse of ChangesWatch ----

// A fake git: top level is the -C folder; status is answered by `answer(root, mode)`, and every status call is logged.
function scene(answer, root = "/work/a") {
  Object.assign(world, { spaces: [{ id: "s1", active: true, folder: root }], panes: [{ pane: "p1", cwd: root }], focused: { pane: "p1" } });
  state.shared["herdsidian.sidebar"] = { tab: "changes" };
  const asked = [];
  state.exec = async (cmd, args) => {
    const done = (stdout) => ({ stdout, stderr: "", code: 0 });
    if (cmd !== "git") return done("");
    const cwd = args[args.indexOf("-C") + 1];
    if (args.includes("rev-parse")) return done(`${cwd}\n`);
    if (args.includes("status")) {
      const mode = args.find((a) => a.startsWith("--untracked-files="))?.split("=")[1];
      asked.push([cwd, mode]);
      return done(answer(cwd, mode));
    }
    return done("");
  };
  const m = mount();
  const modes = (from = 0, forRoot = null) => asked.slice(from).filter(([r]) => forRoot === null || r === forRoot).map(([, mode]) => mode);
  // One refresh, to its end.
  const again = async () => {
    const from = asked.length;
    during(m.cx, (cx) => m.watch.refresh(cx));
    await until(() => !m.watch.busy, "the refresh to end");
    await settle();
    return from;
  };
  const first = async () => {
    m.render();
    await until(() => { m.render(); return m.watch.data.state === "ready" && !m.watch.busy; }, "the first read");
    await settle();
  };
  return { m, asked, modes, again, first };
}

const answerBig = (_root, mode) => (mode === "normal" ? folder : files(BIG));

test("sticky: the first read asks all then normal; the second refresh asks normal once and stays collapsed", async () => {
  const { m, asked, modes, again, first } = scene(answerBig);
  await first();
  assert.deepEqual(modes(), ["all", "normal"], "first read collapses");
  assert.equal(m.watch.data.collapsed, true);
  const from = await again();
  assert.deepEqual(modes(from), ["normal"], "one status call, in normal mode");
  assert.equal(m.watch.data.collapsed, true);
  assert.equal(m.watch.data.count, 1);
  assert.deepEqual(m.watch.data.files.map((f) => f.path), ["big/"]);
  const from3 = await again();
  assert.deepEqual(modes(from3), ["normal"], "and the third refresh too");
  assert.ok(asked.length === 4);
});

test("control: a repo that never collapsed reads all on every refresh, one call", async () => {
  const { m, modes, again, first } = scene(() => files(3));
  await first();
  assert.deepEqual(modes(), ["all"]);
  const from = await again();
  assert.deepEqual(modes(from), ["all"]);
  assert.equal(m.watch.data.collapsed, false);
  assert.equal(m.watch.data.count, 3);
});

test("clearing: a normal read with no folder row reads all too, collapsed false, and the flag is gone", async () => {
  let gone = false;
  const { m, modes, again, first } = scene((root, mode) => {
    if (!gone) return answerBig(root, mode);
    return mode === "normal" ? noFolder : files(2); // the folder was removed or committed
  });
  await first();
  assert.equal(m.watch.data.collapsed, true);
  gone = true;
  const from = await again();
  assert.deepEqual(modes(from), ["normal", "all"], "two calls");
  assert.equal(m.watch.data.collapsed, false);
  assert.equal(m.watch.data.count, 2);
  const next = await again();
  assert.deepEqual(modes(next), ["all"], "the flag cleared: all first again, one call");
});

test("a row change while over the limit collapses again and is sticky again", async () => {
  let phase = "big";
  const { m, modes, again, first } = scene((_root, mode) => {
    if (phase === "big") return mode === "normal" ? folder : files(BIG);
    // A new file outside big/ changes the remembered rows: all is read again, still over the limit, so it collapses
    // again and remembers the new rows; the same rows after that are sticky.
    return mode === "normal" ? "## main\0?? big/\0?? only.txt\0" : files(BIG) + "?? only.txt\0";
  });
  await first();
  phase = "gone";
  const from = await again();
  assert.deepEqual(modes(from), ["normal", "all", "normal"]);
  assert.equal(m.watch.data.collapsed, true);
  phase = "back";
  const next = await again();
  assert.deepEqual(modes(next), ["normal"], "sticky after the second collapse");
  assert.equal(m.watch.data.collapsed, true);
});

test("another root never inherits the flag: its first read uses all", async () => {
  const { m, asked, modes, first } = scene(answerBig, "/work/a");
  await first();
  assert.equal(m.watch.data.collapsed, true);
  assert.deepEqual(modes(0, "/work/a"), ["all", "normal"]);
  const from = asked.length;
  Object.assign(world, { spaces: [{ id: "s1", active: true, folder: "/work/b" }], panes: [{ pane: "p1", cwd: "/work/b" }] });
  m.render();
  await until(() => { m.render(); return m.watch.data.root === "/work/b" && !m.watch.busy; }, "the read of the other root");
  assert.deepEqual(modes(from, "/work/b"), ["all", "normal"], "the other root starts with all");
});

// ---- the worktree poll (readTree) ----

// A repo with two worktrees. `answer(path, mode)` is the status text; the calls are logged by root and mode.
async function poll(answer) {
  const main = "/w/main", two = "/w/two";
  Object.assign(world, { spaces: [{ id: "s1", active: true, folder: main }], panes: [{ pane: "p1", cwd: main }], focused: { pane: "p1" } });
  const asked = [];
  const done = (stdout) => ({ stdout, stderr: "", code: 0 });
  state.exec = async (cmd, args) => {
    if (cmd !== "git") return done("");
    const cwd = args[args.indexOf("-C") + 1];
    if (args.includes("worktree")) {
      return done(`worktree ${main}\0HEAD aaa\0branch refs/heads/main\0\0worktree ${two}\0HEAD bbb\0branch refs/heads/two\0\0`);
    }
    if (args.includes("rev-parse")) return done(`${cwd}\n${cwd}/.git\n`);
    if (args.includes("status")) {
      const mode = args.find((a) => a.startsWith("--untracked-files="))?.split("=")[1];
      asked.push([cwd, mode]);
      return done(answer(cwd, mode));
    }
    return done("");
  };
  state.readTextFile = async () => "gitdir: x\n";
  const cx = { timer: { every() {} }, notify() {}, spawn: (fn) => fn(cx) };
  const watch = new WorktreesWatch({ cx });
  const where = { cwd: main, on: null };
  const read = () => watch.read(where, () => true, cx);
  const modes = (root, from = 0) => asked.slice(from).filter(([r]) => r === root).map(([, mode]) => mode);
  const count = (root) => watch.trees.find((t) => t.path === root)?.count;
  return { watch, read, modes, count, asked, main, two };
}

test("worktree poll: 6000 new files in big/ count 1, like the tab, and the next poll asks normal once", async () => {
  const w = await poll((root, mode) => (root === "/w/two" ? (mode === "normal" ? folder : files(BIG)) : "## main\0"));
  await w.read();
  assert.deepEqual(w.modes(w.two), ["all", "normal"]);
  assert.equal(w.count(w.two), 1, "the collapsed count, not 6000");
  assert.equal(w.count(w.main), 0, "control: the clean worktree");
  const from = w.asked.length;
  await w.read();
  assert.deepEqual(w.modes(w.two, from), ["normal"], "sticky per worktree root: one call");
  assert.deepEqual(w.modes(w.main, from), ["all"], "another worktree does not inherit the flag");
  assert.equal(w.count(w.two), 1);
});

test("worktree poll: with no folder row left it reads all too, and the count follows", async () => {
  let gone = false;
  const w = await poll((root, mode) => {
    if (root !== "/w/two") return "## main\0";
    if (!gone) return mode === "normal" ? folder : files(BIG);
    return mode === "normal" ? noFolder : files(2);
  });
  await w.read();
  assert.equal(w.count(w.two), 1);
  gone = true;
  const from = w.asked.length;
  await w.read();
  assert.deepEqual(w.modes(w.two, from), ["normal", "all"]);
  assert.equal(w.count(w.two), 2);
  const next = w.asked.length;
  await w.read();
  assert.deepEqual(w.modes(w.two, next), ["all"], "the flag cleared");
});
