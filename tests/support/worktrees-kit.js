// The kit of tests/worktrees-moves.test.js: the real Notes class over real git, with a main checkout and two linked
// worktrees. The same setup as tests/worktrees-writes.test.js (locked, its helpers are not exported), plus a worktree nested
// in main, focus moves, the folder watch and a `worktree list` that a test holds or makes fail. Import it before any mod.
import { element } from "./mod-stubs.js";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

// A mod binds each runtime export once, at load: these must be on the stub before any kit loads one.
const { herdr, "gpui-base": base } = globalThis.__herdsidianStubs;
base.v_resizable = (id) => element("resizable", id).id(id);
base.resizable_panel = () => element("resizable-panel");
herdr.window = () => ({ platform: "macos", titlebar: "none", buttons: false, maximized: false, fullscreen: false, active: true, visible: true });

const { state, reset: resetKit, settle, deferred, findById, walk, texts, world, tempRepo, put, git, filesOf, indexOf, realIo,
  cleanTemps } = await import("./changes-actions-kit.js");
const { mountNotes, handler } = await import("./sidebar-kit.js");

export { state, settle, findById, walk, texts, world, tempRepo, put, git };

const folders = [];
const tempFolder = () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "herdsidian-worktrees-moves-")));
  folders.push(dir);
  return dir;
};
export const reset = () => { resetKit(); state.toasts = []; localStorage.removeItem("width"); };
export function clean() {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
  cleanTemps();
}

export const NAME = "shared.txt";
// The worktree of makeTrees({ nested: true }), as main names it.
export const NESTED = "trees/x";
const CLICK = { click_count: 1 };

// ---- The repo ----

// shared.txt differs in HEAD, the index and the disk, and in each worktree: every action is offered on it, and a command in
// the wrong worktree changes a byte. only-<tag>.txt is untracked and names the worktree a tab shows.
export function fill(dir, tag) {
  put(dir, NAME, `${tag} base\n`);
  put(dir, "src/deep.txt", `${tag} deep\n`);
  put(dir, "docs/page.txt", `${tag} page\n`);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", `${tag} base`);
  put(dir, NAME, `${tag} staged\n`);
  git(dir, "add", "--", NAME);
  put(dir, NAME, `${tag} staged\n${tag} disk\n`);
  put(dir, `only-${tag}.txt`, `${tag} only\n`);
}

// main is filled first: its `add -A` must not see a nested worktree.
function makeTrees({ nested, locked }) {
  const main = tempRepo({ files: { "start.txt": "start\n" }, commit: true }), folder = tempFolder();
  const trees = { main, linked: nested ? join(main, NESTED) : join(folder, "linked tree"), third: join(folder, "third") };
  fill(main, "main");
  for (const [tag, branch] of [["linked", "feature"], ["third", "third"]]) {
    git(main, "worktree", "add", "-q", "-b", branch, trees[tag]);
    fill(trees[tag], tag);
  }
  if (locked) git(main, "worktree", "lock", trees.linked);
  return trees;
}

const BRANCH = { main: "main", linked: "feature", third: "third" };

// The state of the worktree `dir`. `nested`: the worktrees inside it, whose files are not its own.
export function treeState(dir, nested = []) {
  const [commit, head] = git(dir, "rev-parse", "HEAD", "--symbolic-full-name", "HEAD").trim().split("\n");
  const own = ([path]) => !nested.some((root) => join(dir, path).startsWith(`${root}/`));
  return { files: Object.fromEntries(Object.entries(filesOf(dir)).filter(own)), index: indexOf(dir), head, commit };
}

// Every worktree that is on disk (it has its .git), and the refs they share (branches, the stash).
export function snapshot(app) {
  const live = Object.entries(app.trees).filter(([, dir]) => existsSync(join(dir, ".git")));
  return { refs: git(app.trees.main, "for-each-ref"),
    ...Object.fromEntries(live.map(([tag, dir]) => [tag, treeState(dir, live.map(([, root]) => root).filter((root) => root.startsWith(`${dir}/`)))])) };
}

// What one action must leave in its worktree, from the state before it.
const withEntry = (index, blob) => index.map((line) => (line.endsWith(`\t${NAME}`) ? `100644 ${blob} 0\t${NAME}` : line));
const headEntry = (dir, was) => withEntry(was.index, git(dir, "rev-parse", `${was.commit}:${NAME}`).trim());
const EFFECT = {
  stage: (dir, tag, was) => ({ ...was, index: withEntry(was.index, git(dir, "hash-object", "--", NAME).trim()) }),
  unstage: (dir, tag, was) => ({ ...was, index: headEntry(dir, was) }),
  discard: (dir, tag, was) => ({ ...was, index: headEntry(dir, was), files: { ...was.files, [NAME]: Buffer.from(`${tag} base\n`) } }),
  stash: (dir, tag, was) => {
    const { [`only-${tag}.txt`]: _untracked, ...files } = was.files;
    return { ...was, index: headEntry(dir, was), files: { ...files, [NAME]: Buffer.from(`${tag} base\n`) } };
  },
};

// ---- The exec log ----

const nameOf = (cmd) => String(cmd).split("/").pop();
const WITH_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace"]);
// The git arguments of a call, through `env` too; null for another command.
const gitArgs = (cmd, args) => {
  if (nameOf(cmd) === "git") return args;
  const at = nameOf(cmd) === "env" ? args.findIndex((a) => nameOf(a) === "git") : -1;
  return at < 0 ? null : args.slice(at + 1);
};
function subOf(args) {
  for (let i = 0; i < args.length; i++) {
    if (WITH_VALUE.has(args[i])) { i++; continue; }
    if (!args[i].startsWith("-")) return [args[i], args[i + 1]];
  }
  return [null];
}
// The commands that write, by name: a read this file does not know is not a write, and the snapshot sees every byte anyway.
const WRITES = new Set(["add", "restore", "rm", "mv", "switch", "checkout", "reset", "clean", "commit", "merge", "rebase", "pull", "push",
  "fetch", "apply", "revert", "cherry-pick", "update-index", "update-ref", "read-tree", "checkout-index"]);
function isWrite(cmd, args) {
  if (nameOf(cmd) === "trash") return true;
  const own = gitArgs(cmd, args);
  if (!own) return false;
  const [sub, next] = subOf(own);
  return WRITES.has(sub) || (["stash", "worktree"].includes(sub) && next !== "list");
}
const rootOf = (args, opts) => (args.includes("-C") ? args[args.indexOf("-C") + 1] : opts?.cwd);

export const isList = (cmd, args) => {
  const own = gitArgs(cmd, args);
  return Boolean(own) && subOf(own)[0] === "worktree" && subOf(own)[1] === "list";
};
// Every git read in `root`, by -C or by cwd.
export const readIn = (root) => (cmd, args, opts) => Boolean(gitArgs(cmd, args)) && !isWrite(cmd, args) && rootOf(args, opts) === root;

// ---- The mounted sidebar ----

export async function until(check, what) {
  for (let i = 0; i < 300; i++) {
    const value = check();
    if (value) return value;
    await settle();
  }
  return assert.fail(`timed out waiting for ${what}`);
}

// Moves the focus: to `pane`, whose folder is `cwd`, on the machine `on`. Nothing is told to the sidebar, as in Herdr.
export function focus(cwd, { pane = "p1", on = null } = {}) {
  world.spaces = world.spaces.map((s) => ({ ...s, machine: on }));
  world.panes = [...world.panes.filter((p) => p.pane !== pane), { space: "s1", tab: "t1", pane, cwd }];
  world.focused = { ...world.focused, pane, terminal: `term-${pane}`, cwd };
}

// Notes with Changes on top and Git below. `pane`: the worktree of the focused pane. `sub`: its folder inside that worktree.
// `nested`: the linked worktree is main's trees/x. `locked`: it is locked (git never calls it prunable).
export async function open(t, { pane = "main", sub = "", nested = false, locked = false } = {}) {
  const trees = makeTrees({ nested, locked }), io = realIo(trees.main), calls = [], holds = [], fails = [];
  const cwd = join(trees[pane], sub), roots = Object.values(trees);
  const inside = (path) => typeof path === "string" && roots.some((r) => path === r || path.startsWith(`${r}/`));
  let active = 0;
  // Git is real. Another command runs only on a path of these worktrees; Notes' own (the vault, its state) get an empty answer.
  const run = (cmd, args, opts) => {
    if (opts.on) throw new Error("the kit has no other machine");
    if (gitArgs(cmd, args)) {
      // realIo has one cwd and one env for all: a command that names its own gets them as -C and through env.
      const own = nameOf(cmd) === "git" && opts.cwd ? ["-C", opts.cwd, ...args] : args;
      const env = Object.entries(opts.env ?? {}).map(([key, value]) => `${key}=${value}`);
      return env.length ? io.exec("env", [...env, cmd, ...own], opts) : io.exec(cmd, own, opts);
    }
    if (nameOf(cmd) === "trash" || args.some(inside)) return io.exec(cmd, args, opts);
    return { stdout: "", stderr: "", code: 0 };
  };
  state.exec = async (cmd, args = [], opts = {}) => {
    const call = { cmd, args, opts, code: null };
    calls.push(call);
    const held = holds.find((h) => h.match(cmd, args, opts));
    if (held) { held.started++; await held.gate.promise; }
    active++;
    try {
      const fail = fails.find((f) => f.match(cmd, args, opts));
      if (fail?.how === "reject") throw new Error("the command did not run");
      const result = fail ? { stdout: "", stderr: "fatal: no answer", code: 128 } : await run(cmd, args, opts);
      call.code = result.code;
      return result;
    } finally { active--; }
  };
  state.readTextFile = async (path) => (inside(path) ? io.readTextFile(path) : null);
  world.spaces = [{ id: "s1", name: "alpha", active: true, folder: trees.main, machine: null, tabs: [] }];
  world.panes = [];
  world.focused = { space: "s1", tab: "t1", pane: "p1", terminal: "term-p1", shown: null, agent: null, cwd };
  focus(cwd);
  const { view, cx } = await mountNotes({ vault: tempFolder(), tab: "changes", layout: { split: { top: "changes", below: "git" } } });
  cx.sleep = () => settle();
  const app = {
    trees, view, cx, calls, roots,
    watch: view.worktrees,
    writes: (from = 0) => calls.slice(from).filter(({ cmd, args }) => isWrite(cmd, args)),
    render: () => view.render(cx),
    // Holds the calls that match until release(); they run for real then.
    hold: (match) => {
      const gate = deferred(), h = { match, started: 0, gate, release: () => { holds.splice(holds.indexOf(h), 1); gate.resolve(); } };
      holds.push(h);
      return h;
    },
    // The calls that match reject (how: "reject") or exit 128, until the function returned is called.
    fail: (match, how) => {
      const f = { match, how };
      fails.push(f);
      return () => fails.splice(fails.indexOf(f), 1);
    },
    // No command runs, on three settles in a row (a held one does not count).
    quiet: async () => {
      let still = 0;
      await until(() => { still = active === 0 ? still + 1 : 0; return still === 3; }, "the last command to end");
    },
  };
  // The exec stub is shared by the whole file: no read of this test may reach the next one.
  t.after(async () => { for (const h of [...holds]) h.release(); await app.quiet(); });
  await shows(app, pane);
  return app;
}

export const button = (tree, id) => {
  const node = findById(tree, id);
  assert.equal(typeof node?.onClick, "function", `${id} is drawn with on_click`);
  return node;
};
export const press = (app, node) => node.onClick(CLICK, app.cx);
export const drawn = (app, id) => Boolean(findById(app.render(), id));
export const branchShown = (tree) => texts(findById(tree, "git-branch")).join("");
// The rows of Changes, by their path.
export const rowsShown = (tree) => walk(tree).map((n) => String(n.nodeId ?? "")).filter((id) => id.startsWith("change-")).map((id) => id.slice("change-".length));

// Changes lists the files of the worktree `tag` and Git names its branch; neither shows another one.
export async function shows(app, tag) {
  const isShown = (tree, other) => rowsShown(tree).includes(`only-${other}.txt`);
  const tree = await until(() => { const x = app.render(); return isShown(x, tag) && branchShown(x) === BRANCH[tag] && x; }, `Changes and Git on ${tag}`);
  for (const other of Object.keys(app.trees)) if (other !== tag) assert.ok(!isShown(tree, other), `no row of ${other}`);
  await app.quiet();
  return app.render();
}

// The sidebar is drawn many times while the reads run: no draw shows a row or the branch of a worktree other than `tag`.
export async function neverLeaves(app, tag) {
  const others = Object.keys(app.trees).filter((other) => other !== tag);
  for (let i = 0; i < 10; i++) {
    const tree = app.render(), rows = rowsShown(tree), branch = branchShown(tree);
    for (const other of others) {
      assert.ok(!rows.includes(`only-${other}.txt`), `draw ${i}: no row of ${other}`);
      assert.notEqual(branch, BRANCH[other], `draw ${i}: not the branch of ${other}`);
    }
    await settle();
  }
  await app.quiet();
}

// A file event in the worktree shown makes Changes read it again; the list of worktrees is not read by it.
export async function changesRead(app, root) {
  const from = app.calls.length, told = world.watchers.filter((w) => w.root === root);
  assert.ok(told.length > 0, "the folder shown is watched");
  for (const w of told) { world.watchers.splice(world.watchers.indexOf(w), 1); w.resolve([join(root, NAME)]); }
  await until(() => app.calls.slice(from).some(({ cmd, args, opts }) => readIn(root)(cmd, args, opts)), "a new read of the folder shown");
  await app.quiet();
  app.render();
  await app.quiet();
}

// ---- The actions, by their drawn nodes ----

export const CARDS = ["discard", "stash"];
const prefixOf = (action) => (action === "discard" ? "changes" : "git");

// The icon of `action` on the row `path`, hovered first; null when the row or the icon is not drawn.
export async function iconNow(app, action, path = NAME) {
  const row = findById(app.render(), `change-${path}`);
  if (!row) return null;
  handler(row, "on_hover")(true, app.cx);
  await app.quiet();
  const icon = findById(app.render(), `changes-act-${action}-${path}`);
  return icon?.onClick ? icon : null;
}
export async function rowIcon(app, action) {
  await until(() => drawn(app, `change-${NAME}`), `the row of ${NAME}`);
  const icon = await iconNow(app, action);
  assert.ok(icon, `${action} is offered on ${NAME}`);
  return icon;
}

// The card of Discard or Stash, opened by a press; returns its yes node.
export async function openCard(app, action) {
  if (action === "discard") press(app, await rowIcon(app, action));
  else press(app, await until(() => { const node = findById(app.render(), `git-act-${action}`); return node?.onClick && node; }, `an enabled ${action}`));
  await until(() => drawn(app, `${prefixOf(action)}-confirm`), `the ${action} card`);
  await app.quiet();
  return button(app.render(), `${prefixOf(action)}-confirm-yes`);
}
// The last node a person presses for `action`: the icon of Stage and Unstage, the yes of a card.
export const lastNode = (app, action) => (CARDS.includes(action) ? openCard(app, action) : rowIcon(app, action));

// What a person can still press for `action` on what is drawn now, to the end; nothing drawn is nothing pressed.
export async function pressDrawn(app, action, paths) {
  const yes = async () => {
    await app.quiet();
    const node = findById(app.render(), `${prefixOf(action)}-confirm-yes`);
    if (node?.onClick) press(app, node);
    await app.quiet();
  };
  if (action === "stash") {
    const node = findById(app.render(), "git-act-stash");
    if (node?.onClick) { press(app, node); await yes(); }
    return;
  }
  for (const path of paths) {
    const icon = await iconNow(app, action, path);
    if (!icon) continue;
    press(app, icon);
    await (action === "discard" ? yes() : app.quiet());
  }
}

// One whole action on the worktree shown, `tag`: nothing is written before the last press, then only that worktree changes.
export async function writesOnly(app, action, tag) {
  const before = snapshot(app), from = app.calls.length, last = await lastNode(app, action);
  assert.deepEqual(app.writes(from), [], "no write before the last press");
  press(app, last);
  await app.quiet();
  assertOnly(app, action, tag, before, from);
}

export function assertOnly(app, action, tag, before, from) {
  const now = snapshot(app), root = app.trees[tag];
  for (const other of Object.keys(app.trees)) if (other !== tag) assert.deepEqual(now[other], before[other], `${action} on ${tag} changes nothing in ${other}`);
  assert.deepEqual(now[tag], EFFECT[action](root, tag, before[tag]), `${action} on ${tag} did its work and no more`);
  const writes = app.writes(from);
  assert.ok(writes.length > 0, "the log has the write");
  for (const { args, opts } of writes) assert.equal(rootOf(args, opts), root, `git ${args.join(" ")} runs in ${tag}`);
}

// No write command since `from`, and no byte, index entry, HEAD or ref changed. `refused`: a write that git itself refused
// (not exit 0) is allowed, for a worktree that is gone.
export async function assertNothing(app, before, from, why, { refused = false } = {}) {
  await app.quiet();
  const ran = app.writes(from).filter(({ code }) => !refused || code === 0);
  assert.deepEqual(ran.map(({ args }) => args), [], `${why}: no write command`);
  assert.deepEqual(snapshot(app), before, `${why}: no byte changed`);
}

// ---- The picker ----

// One read of the worktrees, to its end.
export async function listRead(app) {
  app.watch.refresh(app.cx);
  await app.quiet();
}
export async function listed(app) {
  app.watch.refresh(app.cx);
  await until(() => app.watch.trees.length === 3, "the three worktrees");
  await app.quiet();
}

// Pane where `options` says, the worktrees read, and linked picked in the list.
export async function picked(t, options) {
  const app = await open(t, options), id = `worktree-row-${app.trees.linked}`;
  await listed(app);
  press(app, button(app.render(), "worktree-toggle"));
  await until(() => drawn(app, id), id);
  press(app, button(app.render(), id));
  await shows(app, "linked");
  return app;
}

// The pick holds now, for every contract that says where the sidebar looks. No await.
export function assertPicked(app) {
  const { linked } = app.trees;
  assert.equal(app.watch.pinned(), linked, "pinned()");
  assert.deepEqual(app.watch.location(), { cwd: linked, on: null, space: "s1" }, "location()");
  assert.equal(app.watch.shown(), linked, "shown()");
}

export const notices = (app) => state.toasts.filter((n) => n.title === `${basename(app.trees.linked)} was removed`)
  .map(({ title, body, level }) => ({ title, body, level }));
export const noticeOf = (app) => ({ title: `${basename(app.trees.linked)} was removed`, body: "Following the focused pane again.", level: "warning" });
