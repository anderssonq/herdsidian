// The sticky collapse remembers the folder rows it saw: a normal read is kept only when its folders are the same set,
// else the repo is read "all" again. The sticky key holds the remote host. ChangesImages.drop() keeps the copy holds.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mount, reset, world, state, during, settle } from "./support/changes-kit.js";

const { WorktreesWatch } = await import("../mods/herdsidian/worktrees-watch.js");
const { ChangesImages } = await import("../mods/herdsidian/changes-images-main.js");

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
const bigFiles = (n = BIG) => Array.from({ length: n }, (_v, i) => `?? big/f${i}.txt\0`).join("");
const smallFiles = () => ["a", "b", "c"].map((n) => `?? small/${n}.txt\0`).join("");
const both = "## main\0?? big/\0?? small/\0";
const smallOnly = "## main\0?? small/\0";
const bigOnly = "## main\0?? big/\0";
const smallRows = ["small/a.txt", "small/b.txt", "small/c.txt"];

// ---- the tab ----

// A fake git that logs [root, mode, on] of every status call. `answer(mode)` is the status text.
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
      return done(answer(mode, opts.on ?? null));
    }
    return done("");
  };
  const m = mount();
  const modes = (from = 0, on = undefined) => asked.slice(from).filter(([, , o]) => on === undefined || o === on).map(([, mode]) => mode);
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
  return { m, asked, modes, again, first, root };
}

test("sticky folders: the same folder set stays one normal call; big/ gone reads all and un-collapses", async () => {
  let phase = "both";
  const { m, modes, again, first } = scene((mode) => {
    if (phase === "both") return mode === "normal" ? both : "## main\0" + bigFiles() + smallFiles();
    return mode === "normal" ? smallOnly : "## main\0" + smallFiles(); // big/ is gone
  });
  await first();
  assert.deepEqual(modes(), ["all", "normal"], "both folders collapse");
  assert.equal(m.watch.data.collapsed, true);
  const same = await again();
  assert.deepEqual(modes(same), ["normal"], "the same folders: one call");
  assert.equal(m.watch.data.collapsed, true);
  phase = "gone";
  const from = await again();
  assert.deepEqual(modes(from), ["normal", "all"], "the folder set changed: read all");
  assert.equal(m.watch.data.collapsed, false);
  assert.deepEqual(m.watch.data.files.map((f) => f.path).sort(), smallRows, "small/ is listed file by file");
  assert.equal(m.watch.data.count, 3);
  const next = await again();
  assert.deepEqual(modes(next), ["all"], "not collapsed any more: all first");
});

test("sticky folders: new files inside a folder that stays do not change the set (one call)", async () => {
  let files = 5001;
  const { m, modes, again, first } = scene((mode) => (mode === "normal" ? both : "## main\0" + bigFiles(files) + smallFiles()));
  await first();
  files = 9000;
  const from = await again();
  assert.deepEqual(modes(from), ["normal"]);
  assert.equal(m.watch.data.collapsed, true);
  assert.deepEqual(m.watch.data.files.map((f) => f.path).sort(), ["big/", "small/"]);
});

test("sticky folders: a different folder set, still over the limit, collapses again and remembers the new set", async () => {
  let phase = "both";
  const { m, modes, again, first } = scene((mode) => {
    if (phase === "both") return mode === "normal" ? both : "## main\0" + bigFiles() + smallFiles();
    return mode === "normal" ? bigOnly : "## main\0" + bigFiles(); // small/ is gone, big/ stays
  });
  await first();
  phase = "bigOnly";
  const from = await again();
  assert.deepEqual(modes(from), ["normal", "all", "normal"], "set changed, all is over the limit, collapse again");
  assert.equal(m.watch.data.collapsed, true);
  assert.deepEqual(m.watch.data.files.map((f) => f.path), ["big/"]);
  const next = await again();
  assert.deepEqual(modes(next), ["normal"], "the new set is remembered");
  assert.equal(m.watch.data.collapsed, true);
});

test("sticky folders: the order of the folder rows does not matter", async () => {
  let swapped = false;
  const { modes, again, first } = scene((mode) => {
    if (mode !== "normal") return "## main\0" + bigFiles() + smallFiles();
    return swapped ? "## main\0?? small/\0?? big/\0" : both;
  });
  await first();
  swapped = true;
  const from = await again();
  assert.deepEqual(modes(from), ["normal"]);
});

test("sticky key: the same path on another host (or none) starts with all, on the tab", async () => {
  const { m, asked, modes, first } = scene((mode) => (mode === "normal" ? bigOnly : "## main\0" + bigFiles()));
  const read = (on) => m.watch.read({ cwd: "/work/a", on }, false, null);
  // The mount's own read is the path with no host: it starts with all and makes that key sticky.
  await first();
  assert.deepEqual(modes(0, null), ["all", "normal"], "no host starts with all and collapses, so its key is sticky");
  const toA = asked.length;
  await read("A");
  assert.deepEqual(modes(toA, "A"), ["all", "normal"], "host A does not take the no-host key");
  const second = asked.length;
  await read("A");
  assert.deepEqual(modes(second, "A"), ["normal"], "control: the same host is sticky");
  const toB = asked.length;
  await read("B");
  assert.equal(modes(toB, "B")[0], "all", "host B starts with all");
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
  const modes = (from = 0, on = undefined) => asked.slice(from).filter(([r, , o]) => r === two && (on === undefined || o === on)).map(([, mode]) => mode);
  const count = () => watch.trees.find((t) => t.path === two)?.count;
  return { read, modes, count, asked };
}

test("worktree poll folders: the same set is one normal call; big/ gone reads all and the count is the file count", async () => {
  let phase = "both";
  const w = await poll((root, mode) => {
    if (root !== "/w/two") return "## main\0";
    if (phase === "both") return mode === "normal" ? both : "## main\0" + bigFiles() + smallFiles();
    return mode === "normal" ? smallOnly : "## main\0" + smallFiles();
  });
  await w.read();
  assert.deepEqual(w.modes(), ["all", "normal"]);
  assert.equal(w.count(), 2, "big/ and small/");
  const same = w.asked.length;
  await w.read();
  assert.deepEqual(w.modes(same), ["normal"], "same folders: one call");
  phase = "gone";
  const from = w.asked.length;
  await w.read();
  assert.deepEqual(w.modes(from), ["normal", "all"], "the set changed: read all");
  assert.equal(w.count(), 3, "the file count, as in the tab");
});

test("worktree poll folders: new files in a folder that stays are still one call", async () => {
  let files = 5001;
  const w = await poll((root, mode) => (root !== "/w/two" ? "## main\0" : mode === "normal" ? both : "## main\0" + bigFiles(files) + smallFiles()));
  await w.read();
  files = 9000;
  const from = w.asked.length;
  await w.read();
  assert.deepEqual(w.modes(from), ["normal"]);
});

test("sticky key: the same worktree path on another host (or none) starts with all, in the poll", async () => {
  const w = await poll((root, mode) => (root !== "/w/two" ? "## main\0" : mode === "normal" ? bigOnly : "## main\0" + bigFiles()));
  await w.read("A");
  assert.deepEqual(w.modes(0, "A"), ["all", "normal"]);
  const second = w.asked.length;
  await w.read("A");
  assert.deepEqual(w.modes(second, "A"), ["normal"], "control: the same host is sticky");
  const toB = w.asked.length;
  await w.read("B");
  assert.equal(w.modes(toB, "B")[0], "all", "host B starts with all");
  const toNone = w.asked.length;
  await w.read(null);
  assert.equal(w.modes(toNone, null)[0], "all", "no host starts with all");
});

// ---- ChangesImages.drop() and the copy holds ----

const ROOT = "/repo";
const SAFE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30"/></svg>';
const SVG_HEX = "3c7376672078";
const tick = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
const untracked = { path: "a.svg", status: "untracked" };
const list = { root: ROOT, head: true, on: null, files: [] };

// An io with held calls: hold(key) makes the next call of that key wait until released.
function fakeIo() {
  const calls = [], held = new Map();
  const script = {
    exec: () => ({ stdout: "", stderr: "", code: 0 }),
    locate: (root, rels) => ({ rootReal: root, real: `${root}/${rels[0]}`, size: 1000, mtime: 1700000000, regular: true }),
    ensure: () => ({ ok: true, copied: true, hex: SVG_HEX }),
    ensureBlob: () => ({ ok: false, reason: "gone" }),
    cachedText: () => SAFE_SVG,
    cleanCache: () => ({ removed: 0, bytes: 0 }),
  };
  const io = { calls };
  for (const key of Object.keys(script)) {
    io[key] = (...args) => {
      calls.push([key, ...args]);
      const wait = held.get(key)?.shift();
      if (!wait) return Promise.resolve().then(() => script[key](...args));
      return wait.then(() => script[key](...args));
    };
  }
  io.hold = (key) => {
    let release;
    const promise = new Promise((r) => { release = r; });
    if (!held.has(key)) held.set(key, []);
    held.get(key).push(promise);
    return { release };
  };
  return io;
}

// A starts a copy of N (held), C joins it, the copy is released. Returns the pieces; the name is read from the ensure call.
async function twoBodies({ dropFirst }) {
  const io = fakeIo();
  const images = new ChangesImages(() => [], io);
  const copy = io.hold("ensure");
  const checkA = io.hold("cachedText"), checkC = io.hold("cachedText");
  const a = images.body(list, untracked);
  await tick();
  const name = io.calls.find(([n]) => n === "ensure")[1].name;
  if (dropFirst) images.drop();
  const c = images.body(list, untracked);
  await tick();
  assert.equal(io.calls.filter(([n]) => n === "ensure").length, 1, "C joined the copy of A");
  copy.release();
  await tick();
  return { io, images, name, a, c, checkA, checkC };
}

test("drop: a drop while the copy runs does not release the holds; C keeps the name until its body is done", async () => {
  const { images, name, a, c, checkA, checkC } = await twoBodies({ dropFirst: true });
  assert.equal(images.holds(name), true, "both bodies are checking");
  checkA.release();
  await a;
  assert.equal(images.holds(name), true, "A is done, C is still checking");
  checkC.release();
  await c;
  images.drop();
  assert.equal(images.holds(name), false, "both done and dropped: free");
});

test("drop: a drop while both bodies are checking does not take the holds of the bodies in flight", async () => {
  const { images, name, a, c, checkA, checkC } = await twoBodies({ dropFirst: false });
  images.drop();
  assert.equal(images.holds(name), true, "the bodies in flight still hold it");
  checkA.release();
  await a;
  assert.equal(images.holds(name), true, "A is done, C is still checking");
  checkC.release();
  await c;
  images.drop();
  assert.equal(images.holds(name), false, "both done and dropped: free");
});

test("control, no drop: C holds the name until its body is done, then only the last body holds it", async () => {
  const { images, name, a, c, checkA, checkC } = await twoBodies({ dropFirst: false });
  assert.equal(images.holds(name), true);
  checkA.release();
  await a;
  assert.equal(images.holds(name), true, "A is done, C is still checking");
  checkC.release();
  await c;
  assert.equal(images.holds(name), true, "the last body shows it");
  images.drop();
  assert.equal(images.holds(name), false);
});
