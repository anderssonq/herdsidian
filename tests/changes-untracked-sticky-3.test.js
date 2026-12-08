// The sticky collapse remembers ALL untracked rows of the collapsing "normal" read (folders and single files, any order).
// A normal read is kept only when its untracked rows are identical to the remembered ones; else the repo is read "all"
// again and collapsed again only if over the limit. A collapsing normal read with no folder row remembers nothing.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mount, reset, world, state, during, settle } from "./support/changes-kit.js";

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

const BIG = 5001; // over UNTRACKED_LIMIT (5000)
const files = (dir, n) => Array.from({ length: n }, (_v, i) => `?? ${dir}/f${i}.txt\0`).join("");
const noteFiles = () => ["a", "b"].map((n) => `?? notes/${n}.txt\0`).join("");
const noteRows = ["notes/a.txt", "notes/b.txt"];

// ---- the tab ----

function scene(answer, root = "/work/a") {
  Object.assign(world, { spaces: [{ id: "s1", active: true, folder: root }], panes: [{ pane: "p1", cwd: root }], focused: { pane: "p1" } });
  state.shared["herdsidian.sidebar"] = { tab: "changes" };
  const asked = [];
  state.exec = async (cmd, args, opts = {}) => {
    const done = (stdout) => ({ stdout, stderr: "", code: 0 });
    if (cmd !== "git") return done("");
    const cwd = args[args.indexOf("-C") + 1];
    if (args.includes("rev-parse")) return done(`${cwd}\n`);
    if (args.includes("status")) {
      const mode = args.find((a) => a.startsWith("--untracked-files="))?.split("=")[1];
      asked.push([cwd, mode, opts.on ?? null]);
      return done(answer(mode));
    }
    return done("");
  };
  const m = mount();
  const modes = (from = 0) => asked.slice(from).map(([, mode]) => mode);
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
  return { m, modes, again, first };
}

const paths = (m) => m.watch.data.files.map((f) => f.path).sort();

test("(a) tab: a collapse with no folder row is not sticky; the next read starts with all; new folder + gen files gone lists real rows", async () => {
  let phase = "gen";
  const { m, modes, again, first } = scene((mode) => {
    if (phase === "gen") return "## main\0" + files("src/gen", BIG); // the same one-by-one rows in both modes
    return "## main\0" + noteFiles();
  });
  await first();
  assert.deepEqual(modes(), ["all", "normal"], "over the limit, collapses");
  assert.equal(m.watch.data.collapsed, true);
  const same = await again();
  assert.deepEqual(modes(same), ["all", "normal"], "no folder row: nothing remembered, all again");
  phase = "notes";
  const from = await again();
  assert.deepEqual(modes(from), ["all"], "not sticky: all first, and it is small");
  assert.equal(m.watch.data.collapsed, false);
  assert.deepEqual(paths(m), noteRows);
  assert.equal(m.watch.data.count, 2);
});

test("(b) tab: folder row + single file; same normal rows is one call; a row change reads all and collapses again", async () => {
  let phase = "xy";
  const { m, modes, again, first } = scene((mode) => {
    if (mode === "normal") return phase === "xy" ? "## main\0?? big/\0?? x.txt\0" : "## main\0?? big/\0";
    return "## main\0" + files("big", BIG) + (phase === "xy" ? "?? x.txt\0" : "");
  });
  await first();
  assert.deepEqual(modes(), ["all", "normal"]);
  assert.equal(m.watch.data.collapsed, true);
  const same = await again();
  assert.deepEqual(modes(same), ["normal"], "identical normal rows: one call");
  assert.equal(m.watch.data.collapsed, true);
  phase = "x gone";
  const from = await again();
  assert.deepEqual(modes(from), ["normal", "all", "normal"], "the rows changed: all, still over, collapse again");
  assert.equal(m.watch.data.collapsed, true);
  assert.deepEqual(paths(m), ["big/"]);
  const next = await again();
  assert.deepEqual(modes(next), ["normal"], "the new rows are remembered");
});

test("(b) tab: the order of the remembered rows does not matter", async () => {
  let swapped = false;
  const { modes, again, first } = scene((mode) => {
    if (mode !== "normal") return "## main\0" + files("big", BIG) + "?? x.txt\0";
    return swapped ? "## main\0?? x.txt\0?? big/\0" : "## main\0?? big/\0?? x.txt\0";
  });
  await first();
  swapped = true;
  const from = await again();
  assert.deepEqual(modes(from), ["normal"]);
});

test("(c) tab: new files inside big/ leave the normal rows unchanged: one normal call", async () => {
  let n = BIG;
  const { m, modes, again, first } = scene((mode) => (mode === "normal" ? "## main\0?? big/\0?? x.txt\0" : "## main\0" + files("big", n) + "?? x.txt\0"));
  await first();
  n = 9000;
  const from = await again();
  assert.deepEqual(modes(from), ["normal"]);
  assert.equal(m.watch.data.collapsed, true);
  assert.deepEqual(paths(m), ["big/", "x.txt"]);
});

test("(d) tab: big/ deleted while notes/ stays: normal then all, not collapsed, notes/ files listed", async () => {
  let phase = "both";
  const { m, modes, again, first } = scene((mode) => {
    if (phase === "both") return mode === "normal" ? "## main\0?? big/\0?? notes/\0" : "## main\0" + files("big", BIG) + noteFiles();
    return mode === "normal" ? "## main\0?? notes/\0" : "## main\0" + noteFiles();
  });
  await first();
  assert.deepEqual(modes(), ["all", "normal"]);
  assert.equal(m.watch.data.collapsed, true);
  phase = "gone";
  const from = await again();
  assert.deepEqual(modes(from), ["normal", "all"]);
  assert.equal(m.watch.data.collapsed, false);
  assert.deepEqual(paths(m), noteRows);
  assert.equal(m.watch.data.count, 2);
});

// ---- the worktree poll ----

async function poll(answer) {
  const main = "/w/main", two = "/w/two";
  Object.assign(world, { spaces: [{ id: "s1", active: true, folder: main }], panes: [{ pane: "p1", cwd: main }], focused: { pane: "p1" } });
  const asked = [];
  const done = (stdout) => ({ stdout, stderr: "", code: 0 });
  state.exec = async (cmd, args, opts = {}) => {
    if (cmd !== "git") return done("");
    const cwd = args[args.indexOf("-C") + 1];
    if (args.includes("worktree")) {
      return done(`worktree ${main}\0HEAD aaa\0branch refs/heads/main\0\0worktree ${two}\0HEAD bbb\0branch refs/heads/two\0\0`);
    }
    if (args.includes("rev-parse")) return done(`${cwd}\n${cwd}/.git\n`);
    if (args.includes("status")) {
      const mode = args.find((a) => a.startsWith("--untracked-files="))?.split("=")[1];
      asked.push([cwd, mode, opts.on ?? null]);
      return done(answer(cwd, mode));
    }
    return done("");
  };
  state.readTextFile = async () => "gitdir: x\n";
  const cx = { timer: { every() {} }, notify() {}, spawn: (fn) => fn(cx) };
  const watch = new WorktreesWatch({ cx });
  const read = (on = null) => watch.read({ cwd: main, on }, () => true, cx);
  const modes = (from = 0) => asked.slice(from).filter(([r]) => r === two).map(([, mode]) => mode);
  const count = () => watch.trees.find((t) => t.path === two)?.count;
  return { read, modes, count, asked };
}

test("(a) poll: a collapse with no folder row is not sticky; then notes/ and the gen files gone: all, real count", async () => {
  let phase = "gen";
  const w = await poll((root, mode) => (root !== "/w/two" ? "## main\0" : "## main\0" + (phase === "gen" ? files("src/gen", BIG) : noteFiles())));
  await w.read();
  assert.deepEqual(w.modes(), ["all", "normal"]);
  const same = w.asked.length;
  await w.read();
  assert.deepEqual(w.modes(same), ["all", "normal"], "nothing remembered: all again");
  phase = "notes";
  const from = w.asked.length;
  await w.read();
  assert.deepEqual(w.modes(from), ["all"]);
  assert.equal(w.count(), 2, "the file count");
});

test("(b) poll: same normal rows is one call; a row change reads all and collapses again", async () => {
  let phase = "xy";
  const w = await poll((root, mode) => {
    if (root !== "/w/two") return "## main\0";
    if (mode === "normal") return phase === "xy" ? "## main\0?? big/\0?? x.txt\0" : "## main\0?? big/\0";
    return "## main\0" + files("big", BIG) + (phase === "xy" ? "?? x.txt\0" : "");
  });
  await w.read();
  assert.deepEqual(w.modes(), ["all", "normal"]);
  assert.equal(w.count(), 2, "big/ and x.txt");
  const same = w.asked.length;
  await w.read();
  assert.deepEqual(w.modes(same), ["normal"], "identical rows: one call");
  phase = "x gone";
  const from = w.asked.length;
  await w.read();
  assert.deepEqual(w.modes(from), ["normal", "all", "normal"]);
  assert.equal(w.count(), 1, "big/");
  const next = w.asked.length;
  await w.read();
  assert.deepEqual(w.modes(next), ["normal"], "the new rows are remembered");
});

test("(c) poll: new files inside big/ are still one normal call", async () => {
  let n = BIG;
  const w = await poll((root, mode) => (root !== "/w/two" ? "## main\0" : mode === "normal" ? "## main\0?? big/\0?? x.txt\0" : "## main\0" + files("big", n) + "?? x.txt\0"));
  await w.read();
  n = 9000;
  const from = w.asked.length;
  await w.read();
  assert.deepEqual(w.modes(from), ["normal"]);
});

test("(d) poll: big/ deleted while notes/ stays: normal then all, the file count", async () => {
  let phase = "both";
  const w = await poll((root, mode) => {
    if (root !== "/w/two") return "## main\0";
    if (phase === "both") return mode === "normal" ? "## main\0?? big/\0?? notes/\0" : "## main\0" + files("big", BIG) + noteFiles();
    return mode === "normal" ? "## main\0?? notes/\0" : "## main\0" + noteFiles();
  });
  await w.read();
  assert.deepEqual(w.modes(), ["all", "normal"]);
  phase = "gone";
  const from = w.asked.length;
  await w.read();
  assert.deepEqual(w.modes(from), ["normal", "all"]);
  assert.equal(w.count(), 2, "notes/a.txt and notes/b.txt");
});
