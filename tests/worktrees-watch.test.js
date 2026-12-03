// WorktreesWatch, the bar and the wiring, in the real Notes class over real git: activity with no agent there, the reads it
// makes, the git dir of a linked worktree, and what the bar draws. The writes are in their own file.
import { element } from "./support/mod-stubs.js";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// A mod binds each runtime export once, at load.
const { herdr, "gpui-base": base } = globalThis.__herdsidianStubs;
base.v_resizable = (id) => element("resizable", id).id(id);
base.resizable_panel = () => element("resizable-panel");
let active = true;
herdr.window = () => ({ platform: "macos", titlebar: "none", fullscreen: false, active });

const { state, reset, settle, findById, walk, texts, world, tempRepo, put, git, realIo, cleanTemps, deferred } = await import("./support/changes-actions-kit.js");
const { mountNotes, handler, LAYOUT_STORE } = await import("./support/sidebar-kit.js");
const { gateExec } = await import("../mods/herdsidian/files-view.js");

const folders = [];
beforeEach(() => { reset(); state.toasts = []; active = true; localStorage.removeItem("width"); });
after(() => { for (const dir of folders) rmSync(dir, { recursive: true, force: true }); cleanTemps(); });

async function until(check, what) {
  for (let i = 0; i < 200; i++) { const v = check(); if (v) return v; await settle(); }
  return assert.fail(`timed out waiting for ${what}`);
}

// A main checkout with the focused pane, and `linked` (feat/x) when asked.
async function open({ linked = true, tab = "changes", layout, width } = {}) {
  const main = tempRepo({ files: { "a.txt": "one\n" }, commit: true });
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "herdsidian-worktrees-watch-")));
  folders.push(folder);
  const two = join(folder, "two");
  if (linked) git(main, "worktree", "add", "-q", "-b", "feat/x", two);
  const io = realIo(main), calls = [];
  let running = 0;
  state.exec = async (cmd, args, opts = {}) => {
    calls.push([cmd, args, opts]);
    if (cmd !== "git") return { stdout: "", stderr: "", code: 0 };
    running++;
    try { return await io.exec(cmd, opts.cwd ? ["-C", opts.cwd, ...args] : args, opts); } finally { running--; }
  };
  state.readTextFile = async (path) => (path.startsWith(main) || folders.some((dir) => path.toLowerCase().startsWith(dir.toLowerCase())) ? io.readTextFile(path) : null);
  world.spaces = [{ id: "s1", name: "alpha", active: true, folder: main, machine: null, tabs: [] }];
  world.panes = [{ pane: "p1", cwd: main }];
  world.focused = { space: "s1", tab: "t1", pane: "p1", terminal: "term1", shown: null, agent: null, cwd: main };
  const { view, cx } = await mountNotes({ vault: folder, tab, layout, width });
  cx.sleep = () => settle();
  const quiet = async () => { let still = 0; await until(() => { still = running ? 0 : still + 1; return still === 4; }, "git to end"); };
  const read = async () => { view.worktrees.refresh(cx); await quiet(); };
  await quiet();
  return { main, two, calls, view, cx, quiet, read, watch: view.worktrees, render: () => view.render(cx), tree: (path) => view.worktrees.trees.find((x) => x.path === path) };
}
const ids = (tree, text) => walk(tree).filter((n) => String(n.nodeId ?? "").startsWith(text)).map((n) => n.nodeId);
const press = (app, id) => { const node = findById(app.render(), id); assert.ok(node?.onClick, id); node.onClick({ click_count: 1 }, app.cx); };

test("AC7 a change in another worktree with no agent there lights it, its count and the Changes tab; showing it clears all three", async () => {
  const app = await open();
  await app.read();
  assert.equal(app.watch.activity(), 0, "the first read is the base");
  assert.equal(findById(app.render(), "sidebar-changes-activity"), null);
  put(app.two, "a.txt", "one\ntwo\n");
  await app.read();
  assert.deepEqual([app.tree(app.two).active, app.tree(app.two).count, app.tree(app.two).add], [true, 1, 1]);
  press(app, "worktree-toggle");
  await app.quiet();
  const tree = app.render();
  assert.ok(findById(tree, "sidebar-changes-activity"));
  assert.equal(texts(findById(tree, "worktree-activity")).join(""), "1 changed");
  assert.deepEqual(ids(tree, "worktree-dot-"), [`worktree-dot-${app.two}`]);
  press(app, `worktree-row-${app.two}`);
  await app.quiet();
  assert.equal(app.watch.activity(), 0);
  press(app, "worktree-follow");
  await app.quiet();
  assert.equal(app.watch.activity(), 0, "what was shown is seen");
  put(app.two, "a.txt", "one\ntwo\nthree\n");
  await app.read();
  assert.equal(app.watch.activity(), 1, "a second edit of the same file counts");
});

test("AC7 edits made in the worktree while it was shown are not news after leaving it", async () => {
  const app = await open();
  await app.read();
  app.watch.pick(app.two, app.cx);
  await app.quiet();
  put(app.two, "a.txt", "seen on screen\n");
  app.watch.pick(null, app.cx);
  await app.quiet();
  assert.equal(app.watch.activity(), 0);
});

test("AC7 a commit in a clean worktree is activity; the worktree shown never is", async () => {
  const app = await open();
  await app.read();
  put(app.main, "a.txt", "main edit\n");
  await app.read();
  assert.equal(app.watch.activity(), 0);
  git(app.two, "commit", "-q", "--allow-empty", "-m", "agent");
  await app.read();
  assert.equal(app.watch.activity(), 1);
});

test("AC7 the dot of the tab shows on Notes too, with no bar there", async () => {
  const app = await open({ tab: "notes" });
  await app.read();
  put(app.two, "new.txt", "x\n");
  await app.read();
  const tree = app.render();
  assert.ok(findById(tree, "sidebar-changes-activity"));
  assert.equal(findById(tree, "worktree-bar"), null);
});

test("AC1, AC11 one worktree: no bar, and only the list runs; a removed second one takes the bar away", async () => {
  const one = await open({ linked: false });
  const from = one.calls.length;
  await one.read();
  assert.equal(findById(one.render(), "worktree-bar"), null);
  assert.deepEqual(one.calls.slice(from).map(([, args]) => args.includes("worktree")), [true]);
  const app = await open();
  await app.read();
  assert.ok(findById(app.render(), "worktree-bar"), "control: two worktrees");
  git(app.main, "worktree", "remove", app.two);
  await app.read();
  assert.equal(findById(app.render(), "worktree-bar"), null);
  assert.deepEqual(state.toasts, [], "it was not picked: no notice");
});

test("AC1 one bar in a split with Git, none in the rail", async () => {
  const app = await open({ layout: { split: { top: "changes", below: "git" } } });
  await app.read();
  assert.deepEqual(ids(app.render(), "worktree-bar"), ["worktree-bar"]);
  state.layout = { id: "root", children: [{ id: "herdsidian", size: { px: 44 } }] };
  assert.deepEqual(ids(app.render(), "worktree-bar"), []);
});

test("AC8 the tick reads on a new folder and after 15 s, never with the window inactive; every command reads", async () => {
  const app = await open();
  const lists = () => app.calls.filter(([, args]) => args.includes("worktree")).length;
  assert.equal(lists(), 0, "mounting runs none");
  active = false;
  app.watch.tick(app.cx);
  await app.quiet();
  assert.equal(lists(), 0);
  active = true;
  const from = app.calls.length;
  app.watch.tick(app.cx);
  await app.quiet();
  assert.equal(lists(), 1);
  app.watch.tick(app.cx);
  await app.quiet();
  assert.equal(lists(), 1, "nothing moved and the read is fresh");
  app.watch.at -= 15000;
  app.watch.tick(app.cx);
  await app.quiet();
  assert.equal(lists(), 2);
  world.panes = [{ pane: "p1", cwd: app.two }];
  app.watch.tick(app.cx);
  await app.quiet();
  assert.equal(lists(), 3);
  assert.equal(app.watch.shown(), app.two, "with no pick the pane is followed");
  const subs = new Set(app.calls.slice(from).map(([, args]) => ["worktree", "rev-parse", "status", "diff"].find((sub) => args.includes(sub))));
  assert.ok(!subs.has(undefined));
});

test("D2 the pick belongs to its repo: another repo is followed, and the pick is used again on return", async () => {
  const app = await open();
  await app.read();
  app.watch.pick(app.two, app.cx);
  const other = tempRepo({ files: { "o.txt": "o\n" }, commit: true });
  world.panes = [{ pane: "p1", cwd: other }];
  assert.equal(app.watch.location().cwd, other);
  assert.equal(findById(app.render(), "worktree-bar"), null, "no list of the old repo over the new one");
  app.watch.pick(app.two, app.cx);
  assert.equal(app.watch.location().cwd, other, "a kept row of the old repo picks nothing");
  await app.read();
  world.panes = [{ pane: "p1", cwd: app.main }];
  assert.equal(app.watch.location().cwd, app.two);
});

test("a failed list keeps the pick and says nothing", async () => {
  const app = await open();
  await app.read();
  app.watch.pick(app.two, app.cx);
  await app.quiet();
  const real = state.exec;
  for (const answer of [async () => ({ stdout: "", stderr: "fork failed", code: 128 }), async () => { throw new Error("away"); }]) {
    state.exec = answer;
    await app.read();
    assert.equal(app.watch.pinned(), app.two);
  }
  state.exec = real;
  assert.deepEqual(state.toasts, []);
});

test("AC9 the linked worktree shown is watched with its real git dir, and a commit there is read; main has one watch", async () => {
  const app = await open();
  await app.read();
  // Notes watches its vault too.
  const live = () => world.watchers.map((w) => w.root).filter((root) => root === app.main || root === app.two || root.includes("/.git/"));
  assert.deepEqual(live(), [app.main], "control");
  put(app.two, "a.txt", "two\n");
  app.watch.pick(app.two, app.cx);
  await app.quiet();
  app.view.changesWatch.check(app.cx);
  await app.quiet();
  const gitDir = join(app.main, ".git/worktrees/two");
  assert.deepEqual(live().slice(1).sort(), [app.two, gitDir].sort());
  assert.equal(app.view.changesWatch.data.count, 1);
  git(app.two, "commit", "-q", "-am", "agent");
  world.watchers.find((w) => w.root === gitDir).resolve([join(gitDir, "HEAD")]);
  await until(() => app.view.changesWatch.data.count === 0, "the read after the commit");
});

test("AC9 a merge in progress in the linked worktree is seen by the list read", async () => {
  const app = await open();
  await app.read();
  app.watch.pick(app.two, app.cx);
  await app.quiet();
  put(app.main, ".git/worktrees/two/MERGE_HEAD", `${git(app.main, "rev-parse", "HEAD")}`);
  app.render();
  app.view.changesWatch.refresh(app.cx);
  await until(() => app.view.changesWatch.data.op, "the operation");
  assert.equal(app.view.changesWatch.data.op, "merge");
});

test("AC2 the list: follow, then each worktree with its agent; escape closes it, and another tab too", async () => {
  const app = await open();
  await app.read();
  world.panes = [{ pane: "p1", cwd: app.main }, { pane: "p2", cwd: app.two }];
  world.agents = [{ pane: "p2", space: "s1", status: "working", program: { name: "Claude Code" } }];
  put(app.two, "b.txt", "b\n");
  press(app, "worktree-toggle");
  await app.quiet();
  const tree = app.render();
  assert.deepEqual(ids(tree, "worktree-row-"), ["worktree-row-follow", `worktree-row-${app.main}`, `worktree-row-${app.two}`]);
  const row = texts(findById(tree, `worktree-row-${app.two}`)).join("|");
  for (const part of ["feat/x", "two", "Claude Code, working", "1 file"]) assert.ok(row.includes(part), `${part} in ${row}`);
  assert.ok(texts(findById(tree, `worktree-row-${app.main}`)).includes("No changes"));
  handler(findById(tree, "worktree-list"), "on_key_down")({ keystroke: "escape" }, app.cx);
  assert.equal(findById(app.render(), "worktree-list"), null);
  press(app, "worktree-toggle");
  press(app, "sidebar-tab-notes");
  app.render();
  press(app, "sidebar-tab-changes");
  assert.equal(findById(app.render(), "worktree-list"), null);
  assert.equal(state.shared[LAYOUT_STORE]?.split ?? null, null);
});

test("R5 a fetch that moves the upstream is not activity", async () => {
  const app = await open();
  git(app.main, "update-ref", "refs/remotes/origin/main", "HEAD");
  git(app.main, "config", "remote.origin.url", app.main);
  git(app.main, "config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*");
  git(app.two, "branch", "-q", "--set-upstream-to=origin/main");
  await app.read();
  const header = () => git(app.two, "status", "--porcelain=v1", "--branch").split("\n")[0];
  const before = header();
  git(app.main, "commit", "-q", "--allow-empty", "-m", "ahead");
  git(app.main, "update-ref", "refs/remotes/origin/main", "HEAD");
  assert.notEqual(header(), before, "control: the status header changed");
  await app.read();
  assert.equal(app.watch.activity(), 0);
});

test("R5 changes made while another repo was focused are news; so are those after a long time with no read", async () => {
  const app = await open();
  const other = tempRepo({ files: { "o.txt": "o\n" }, commit: true });
  const go = async (cwd) => { world.panes = [{ pane: "p1", cwd }]; await app.read(); };
  await app.read();
  await go(other);
  put(app.main, "a.txt", "an agent\n");
  await go(app.two);
  assert.equal(app.watch.activity(), 1);
  await go(app.main);
  assert.equal(app.watch.activity(), 0);
  put(app.main, "a.txt", "an agent\nagain\n");
  app.watch.last.at -= 60000;
  await go(app.two);
  assert.equal(app.watch.activity(), 1);
});

test("R6 a read does not write the index of a worktree with stat-dirty files", async () => {
  const app = await open(), index = join(app.main, ".git/worktrees/two/index");
  utimesSync(join(app.two, "a.txt"), new Date(1000000000000), new Date(1000000000000));
  const before = readFileSync(index);
  await app.read();
  assert.equal(app.tree(app.two).count, 0, "the worktree was read");
  assert.deepEqual(readFileSync(index), before);
  git(app.two, "diff", "HEAD", "--numstat");
  assert.notDeepEqual(readFileSync(index), before, "control: a plain git diff writes it");
});

test("R7 the folder that holds a bare repo and its worktrees has the bar, and a pick works there", async () => {
  const app = await open(), folder = realpathSync(mkdtempSync(join(tmpdir(), "herdsidian-worktrees-bare-")));
  folders.push(folder);
  git(folder, "clone", "-q", "--bare", app.main, join(folder, ".bare"));
  put(folder, ".git", "gitdir: ./.bare\n");
  const one = join(folder, "one"), two = join(folder, "two");
  git(folder, "worktree", "add", "-q", "-b", "b1", one);
  git(folder, "worktree", "add", "-q", "-b", "b2", two);
  world.panes = [{ pane: "p1", cwd: folder }];
  await app.read();
  assert.deepEqual(app.watch.trees.map((x) => x.path).sort(), [one, two]);
  assert.ok(findById(app.render(), "worktree-bar"));
  app.watch.pick(two, app.cx);
  await app.quiet();
  assert.equal(app.watch.shown(), two);
  assert.equal(app.view.changesWatch.data.root, two);
});

test("a submodule's own checkout is listed by its folder, not by its git dir, and is the one shown", async () => {
  const app = await open(), sub = join(app.main, "sub"), second = join(app.two, "..", "sub-two");
  git(app.main, "-c", "protocol.file.allow=always", "submodule", "add", "-q", app.two, "sub");
  git(sub, "worktree", "add", "-q", "-b", "s2", second);
  world.panes = [{ pane: "p1", cwd: sub }];
  await app.read();
  assert.equal(app.watch.trees[0].path, sub);
  assert.equal(app.watch.trees.length, 2);
  assert.equal(app.watch.shown(), sub);
});

test("AC8 at most 12 worktrees are read, the one shown among them; the others are listed with no count", async () => {
  const app = await open();
  for (let i = 0; i < 13; i++) git(app.main, "worktree", "add", "-q", "-b", `w${i}`, `${app.two}-${i}`);
  world.panes = [{ pane: "p1", cwd: `${app.two}-12` }];
  await app.read();
  assert.equal(app.watch.trees.length, 15);
  assert.equal(app.watch.trees.filter((x) => x.count !== null).length, 12);
  assert.equal(app.tree(`${app.two}-12`).count, 0);
});

test("AC8 on a remote space every command runs on its machine", async () => {
  const app = await open();
  world.spaces = [{ ...world.spaces[0], machine: "box" }];
  const from = app.calls.length;
  await app.read();
  assert.equal(app.watch.trees.length, 2);
  assert.ok(app.calls.slice(from).length > 3);
  assert.ok(app.calls.slice(from).every(([, , opts]) => opts.on === "box"));
});

test("the keyboard goes back to its pane when the list closes: escape, a pick, the toggle, another tab; not over a newer focus", async () => {
  const app = await open();
  await app.read();
  const focuses = () => state.runs.filter(([name]) => name === "pane.focus").map(([, args]) => args);
  const closes = [() => handler(findById(app.render(), "worktree-list"), "on_key_down")({ keystroke: "escape" }, app.cx),
    () => press(app, "worktree-row-follow"), () => press(app, "worktree-toggle"), () => { press(app, "sidebar-tab-notes"); app.render(); press(app, "sidebar-tab-changes"); }];
  for (const close of closes) {
    state.runs = [];
    press(app, "worktree-toggle");
    await app.quiet();
    assert.deepEqual(focuses(), [], "open");
    close();
    await app.quiet();
    assert.deepEqual(focuses(), [{ pane: "p1" }]);
  }
  state.runs = [];
  press(app, "worktree-toggle");
  world.focused = { ...world.focused, pane: "p9" };
  press(app, "worktree-toggle");
  await app.quiet();
  assert.deepEqual(focuses(), []);
});

// Stage of a.txt in the worktree shown, by its drawn icon.
async function stage(app) {
  const row = await until(() => findById(app.render(), "change-a.txt"), "the row");
  handler(row, "on_hover")(true, app.cx);
  await app.quiet();
  press(app, "changes-act-stage-a.txt");
  await app.quiet();
}

test("R10 a write in a removed worktree is refused with its reason and runs nothing; the person is told in the notice", async () => {
  const app = await open();
  put(app.two, "a.txt", "two\n");
  await app.read();
  app.watch.pick(app.two, app.cx);
  await until(() => findById(app.render(), "change-a.txt"), "the row");
  const add = ["-C", app.two, "add", "--", "a.txt"], adds = () => app.calls.filter(([, args]) => args.includes("add")).length;
  assert.equal((await gateExec(app.view.host, "git", add, { on: null })).code, 0, "control: it is there");
  assert.equal(adds(), 1);
  rmSync(app.two, { recursive: true });
  assert.deepEqual(await gateExec(app.view.host, "git", add, { on: null }), { code: 128, stdout: "", stderr: "This worktree was removed" });
  assert.equal(adds(), 1);
  await app.read();
  assert.ok(state.toasts.some((n) => n.title === "two was removed"));
});

test("R10 a normal repo made at the path of a removed worktree: Stage works there", async () => {
  const app = await open();
  await app.read();
  git(app.main, "worktree", "remove", app.two);
  world.panes = [{ pane: "p1", cwd: folders[0] }];
  put(app.two, "a.txt", "new repo\n");
  git(app.two, "init", "-q", "-b", "main");
  git(app.two, "add", "-A");
  git(app.two, "commit", "-q", "-m", "new");
  put(app.two, "a.txt", "edit\n");
  world.panes = [{ pane: "p1", cwd: app.two }];
  app.view.changesWatch.check(app.cx);
  await stage(app);
  assert.equal(git(app.two, "diff", "--cached", "--name-only").trim(), "a.txt");
});

test("R11 a folder below a symlinked pane folder, and one in a bare repo's container, keep the pick in the same turn", async () => {
  const app = await open(), link = join(app.two, "..", "link");
  put(app.main, "src/x.txt", "x\n");
  symlinkSync(app.main, link);
  world.panes = [{ pane: "p1", cwd: link }];
  await app.read();
  app.watch.pick(app.two, app.cx);
  await app.quiet();
  world.panes = [{ pane: "p1", cwd: join(link, "src") }];
  assert.equal(app.watch.location().cwd, app.two);
  world.panes = [{ pane: "p1", cwd: `${link}-other` }];
  assert.equal(app.watch.pinned(), null, "control: not below it");
});

test("R11 a main checkout with a separate git dir is listed by its folder and can be picked from another worktree", async () => {
  const app = await open(), folder = realpathSync(mkdtempSync(join(tmpdir(), "herdsidian-worktrees-sep-")));
  folders.push(folder);
  const main = join(folder, "main"), two = join(folder, "two");
  git(folder, "init", "-q", "-b", "main", `--separate-git-dir=${join(folder, "store")}`, main);
  git(main, "commit", "-q", "--allow-empty", "-m", "a");
  git(main, "worktree", "add", "-q", "-b", "b2", two);
  world.panes = [{ pane: "p1", cwd: main }];
  await app.read();
  assert.deepEqual(app.watch.trees.map((x) => x.path), [main, two]);
  assert.equal(app.watch.shown(), main);
  world.panes = [{ pane: "p1", cwd: two }];
  await app.read();
  app.watch.pick(main, app.cx);
  await app.quiet();
  assert.equal(app.view.changesWatch.data.root, main);
});

test("R11 a worktree added through another letter case is shown by its own top level", async (t) => {
  const app = await open(), odd = join(app.two, "..", "THREE");
  put(join(app.two, ".."), "three/keep", "");
  if (!existsSync(odd)) return t.skip("the volume keeps letter case apart");
  rmSync(join(app.two, "..", "three"), { recursive: true });
  git(app.main, "worktree", "add", "-q", "-b", "odd", join(app.two, "..", "..", join(app.two, "..").split("/").pop().toUpperCase(), "three"));
  await app.read();
  const tree = app.watch.trees.find((x) => x.branch === "odd");
  assert.notEqual(tree.count, null, "its state was read");
  app.watch.pick(tree.path, app.cx);
  await app.quiet();
  assert.equal(app.view.changesWatch.data.state, "ready");
  assert.equal(app.view.changesWatch.data.branch, "odd");
});

test("R15 with no pick, a Stage in the pane's removed worktree is told in a notice", async () => {
  const app = await open();
  put(app.two, "a.txt", "two\n");
  world.panes = [{ pane: "p1", cwd: app.two }];
  app.view.changesWatch.check(app.cx);
  await app.read();
  const row = await until(() => findById(app.render(), "change-a.txt"), "the row");
  handler(row, "on_hover")(true, app.cx);
  await app.quiet();
  const icon = findById(app.render(), "changes-act-stage-a.txt");
  rmSync(app.two, { recursive: true });
  icon.onClick({ click_count: 1 }, app.cx);
  await app.quiet();
  assert.deepEqual(state.toasts.map(({ title, body }) => ({ title, body })), [{ title: "two: Stage failed", body: "This worktree was removed" }]);
});

test("R14 worktrees of a repo folder that moved, with a symlink at the old path, are read and picked by their own folder", async () => {
  const app = await open({ linked: false }), folder = realpathSync(mkdtempSync(join(tmpdir(), "herdsidian-worktrees-mv-")));
  folders.push(folder);
  git(folder, "clone", "-q", app.main, join(folder, "old/main"));
  git(join(folder, "old/main"), "worktree", "add", "-q", "-b", "b2", join(folder, "old/two"));
  renameSync(join(folder, "old"), join(folder, "new"));
  symlinkSync(join(folder, "new"), join(folder, "old"));
  world.panes = [{ pane: "p1", cwd: join(folder, "new/main") }];
  await app.read();
  const two = join(folder, "new/two");
  assert.deepEqual(app.watch.trees.map((x) => [x.path, x.count]), [[join(folder, "new/main"), 0], [two, 0]]);
  app.watch.pick(two, app.cx);
  await app.quiet();
  assert.equal(app.view.changesWatch.data.root, two);
});

test("R14 a separate git dir is not offered while the main folder is not known, and then appears with no false notice", async () => {
  const app = await open(), folder = realpathSync(mkdtempSync(join(tmpdir(), "herdsidian-worktrees-sep2-")));
  folders.push(folder);
  const main = join(folder, "main"), two = join(folder, "two"), three = join(folder, "three");
  git(folder, "init", "-q", "-b", "main", `--separate-git-dir=${join(folder, "store")}`, main);
  git(main, "commit", "-q", "--allow-empty", "-m", "a");
  git(main, "worktree", "add", "-q", "-b", "b2", two);
  git(main, "worktree", "add", "-q", "-b", "b3", three);
  world.panes = [{ pane: "p1", cwd: two }];
  await app.read();
  assert.deepEqual(app.watch.trees.map((x) => x.path).sort(), [three, two].sort());
  world.panes = [{ pane: "p1", cwd: main }];
  await app.read();
  assert.ok(app.watch.trees.some((x) => x.path === main));
  assert.deepEqual(state.toasts, []);
});

test("R14 cd .. to the container of a bare repo keeps the pick in the same turn; a plain parent of a bare repo is not its container", async () => {
  const app = await open();
  for (const container of [true, false]) {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), "herdsidian-worktrees-box-")));
    folders.push(folder);
    git(folder, "clone", "-q", "--bare", app.main, join(folder, ".bare"));
    if (container) put(folder, ".git", "gitdir: ./.bare\n");
    const one = join(folder, "one"), two = join(folder, "two");
    git(join(folder, ".bare"), "worktree", "add", "-q", "-b", "b1", one);
    git(join(folder, ".bare"), "worktree", "add", "-q", "-b", "b2", two);
    world.panes = [{ pane: "p1", cwd: one }];
    await app.read();
    app.watch.pick(two, app.cx);
    await app.quiet();
    world.panes = [{ pane: "p1", cwd: folder }];
    assert.equal(app.watch.pinned(), container ? two : null);
  }
});

test("R14 a moved submodule with a second worktree is listed at its new folder, from there and from the other worktree", async () => {
  const app = await open(), sm = join(app.main, "sm"), sm2 = join(app.main, "sm2"), second = join(app.two, "..", "sm-second");
  git(app.main, "-c", "protocol.file.allow=always", "submodule", "add", "-q", app.two, "sm");
  git(sm, "worktree", "add", "-q", "-b", "s2", second);
  world.panes = [{ pane: "p1", cwd: second }];
  await app.read();
  assert.equal(app.watch.trees[0].path, sm);
  git(app.main, "mv", "sm", "sm2");
  await app.read();
  assert.equal(app.watch.trees[0].path, sm2);
  world.panes = [{ pane: "p1", cwd: sm2 }];
  await app.read();
  assert.equal(app.watch.shown(), sm2);
});

test("R18 the guard: another git failure keeps git's text, and a name check in a removed worktree does not exit as a bad name", async () => {
  const app = await open(), host = app.view.host, real = state.exec;
  const check = ["-C", app.two, "check-ref-format", "--branch", "good"];
  assert.equal((await gateExec(host, "git", check, {})).code, 0, "control");
  state.exec = async () => ({ code: 128, stdout: "", stderr: "fatal: detected dubious ownership" });
  assert.equal((await gateExec(host, "git", ["-C", app.two, "add", "--", "a.txt"], {})).stderr, "fatal: detected dubious ownership");
  await assert.rejects(gateExec(host, "git", check, {}), /dubious ownership/);
  state.exec = real;
  rmSync(app.two, { recursive: true });
  await assert.rejects(gateExec(host, "git", check, {}), /This worktree was removed/);
});

test("R18 a Fetch refused in a removed worktree is told in a notice", async () => {
  const app = await open({ tab: "git" });
  git(app.main, "remote", "add", "origin", app.main);
  await app.read();
  app.watch.pick(app.two, app.cx);
  const fetch = await until(() => { const node = findById(app.render(), "git-act-fetch"); return app.view.gitTab.snap?.root === app.two && node?.onClick && node; }, "Fetch");
  rmSync(app.two, { recursive: true });
  fetch.onClick({ click_count: 1 }, app.cx);
  await app.quiet();
  assert.ok(state.toasts.some((n) => n.title === "two: Fetch failed" && n.body === "This worktree was removed"), JSON.stringify(state.toasts));
});

test("R21 with no pick, a Changes read of another root than the bar names reads the list at once", async () => {
  const app = await open(), x = join(app.main, "trees/x");
  git(app.main, "worktree", "add", "-q", "-b", "nested", x);
  world.panes = [{ pane: "p1", cwd: x }];
  app.view.changesWatch.check(app.cx);
  await app.read();
  assert.equal(app.watch.shown(), x);
  const lists = () => app.calls.filter(([, args]) => args.includes("worktree")).length, before = lists();
  app.view.changesWatch.refresh(app.cx);
  await app.quiet();
  assert.equal(lists(), before, "control: the same root reads no list");
  rmSync(x, { recursive: true });
  put(x, "a.txt", "plain\n");
  app.view.changesWatch.refresh(app.cx);
  await until(() => app.watch.shown() === app.main, "the bar on main");
});

// The pane is in `two` and its Changes read is held: a pick or its end there does not change the folder shown.
async function heldInTwo(app, start) {
  const real = state.exec, gate = deferred();
  let started = 0;
  state.exec = async (cmd, args, opts) => {
    if (args.includes("--show-toplevel") && !args.includes("--absolute-git-dir")) { started++; await gate.promise; }
    return real(cmd, args, opts);
  };
  start();
  await until(() => started > 0, "the held Changes read");
  return () => { state.exec = real; gate.resolve(); };
}
async function inTwo() {
  const app = await open();
  put(app.two, "a.txt", "two\n");
  world.panes = [{ pane: "p1", cwd: app.two }];
  app.view.changesWatch.check(app.cx);
  await app.read();
  assert.equal(app.view.changesWatch.data.count, 1);
  return app;
}

test("a pick of the pane's own worktree that ends during its Changes read does not leave the tabs loading", async () => {
  const app = await inTwo();
  const release = await heldInTwo(app, () => app.watch.pick(app.two, app.cx));
  app.watch.pick(null, app.cx);
  release();
  await app.quiet();
  assert.deepEqual([app.view.changesWatch.data.state, app.view.changesWatch.data.root], ["ready", app.two]);
  const from = app.calls.length;
  await app.quiet();
  assert.equal(app.calls.length, from, "and no read follows");
});

test("a change read while the pick of the pane's own worktree ends is not lost", async () => {
  const app = await inTwo();
  app.watch.pick(app.two, app.cx);
  await app.quiet();
  put(app.two, "late.txt", "the agent's last write\n");
  const release = await heldInTwo(app, () => app.view.changesWatch.refresh(app.cx));
  app.watch.pick(null, app.cx);
  release();
  await app.quiet();
  assert.equal(app.view.changesWatch.data.count, 2);
});
