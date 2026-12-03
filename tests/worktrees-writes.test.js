// The worktree pick and the writes of the sidebar (critical; AC3 to AC6): after a pick every write lands in the picked
// worktree only, a card opened before a pick or before the end of a pin never runs, a worktree removed from disk sends
// nothing to another one, and a write in flight ends where it began and says so. The real Notes class over real git: a main
// checkout and two linked worktrees, one with a space in its path. "Nothing ran" is the exec log after the last command
// ended and the bytes, index and HEAD of every worktree. Written from the spec only.
import { element } from "./support/mod-stubs.js";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

// A mod binds each runtime export once, at load: these must be on the stub before any kit loads one.
const { herdr, "gpui-base": base } = globalThis.__herdsidianStubs;
base.v_resizable = (id) => element("resizable", id).id(id);
base.resizable_panel = () => element("resizable-panel");
herdr.window = () => ({ platform: "macos", titlebar: "none", buttons: false, maximized: false, fullscreen: false, active: true, visible: true });

const { state, reset, settle, deferred, findById, walk, texts, world, tempRepo, put, git, filesOf, indexOf, realIo,
  cleanTemps } = await import("./support/changes-actions-kit.js");
const { mountNotes, handler } = await import("./support/sidebar-kit.js");

const folders = [];
const tempFolder = () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "herdsidian-worktrees-")));
  folders.push(dir);
  return dir;
};

beforeEach(() => { reset(); state.toasts = []; localStorage.removeItem("width"); });
after(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
  cleanTemps();
});

const NAME = "shared.txt";
const CLICK = { click_count: 1 };
const LABEL = { stage: "Stage", unstage: "Unstage", discard: "Discard", stash: "Stash", branch: "Branch" };

// ---- The repo ----

// shared.txt differs in HEAD, the index and the disk, and in each worktree: every action is offered on it, and a command in
// the wrong worktree changes a byte. only-<tag>.txt is untracked and names the worktree a tab shows.
function fill(dir, tag) {
  put(dir, NAME, `${tag} base\n`);
  put(dir, "src/deep.txt", `${tag} deep\n`);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", `${tag} base`);
  put(dir, NAME, `${tag} staged\n`);
  git(dir, "add", "--", NAME);
  put(dir, NAME, `${tag} staged\n${tag} disk\n`);
  put(dir, `only-${tag}.txt`, `${tag} only\n`);
}

function makeTrees() {
  const main = tempRepo({ files: { "start.txt": "start\n" }, commit: true }), folder = tempFolder();
  const trees = { main, linked: join(folder, "linked tree"), third: join(folder, "third") };
  git(main, "worktree", "add", "-q", "-b", "feature", trees.linked);
  git(main, "worktree", "add", "-q", "-b", "third", trees.third);
  for (const [tag, dir] of Object.entries(trees)) fill(dir, tag);
  return trees;
}

const BRANCH = { main: "main", linked: "feature", third: "third" };

function treeState(dir) {
  const [commit, head] = git(dir, "rev-parse", "HEAD", "--symbolic-full-name", "HEAD").trim().split("\n");
  return { files: filesOf(dir), index: indexOf(dir), head, commit };
}

// Every worktree that is on disk, and the refs they share (branches, the stash).
const snapshot = (app) => ({ refs: git(app.trees.main, "for-each-ref"),
  ...Object.fromEntries(Object.entries(app.trees).filter(([, dir]) => existsSync(dir)).map(([tag, dir]) => [tag, treeState(dir)])) });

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
  branch: (dir, tag, was) => ({ ...was, head: `refs/heads/topic-${tag}` }),
};

// ---- The exec log ----

const nameOf = (cmd) => String(cmd).split("/").pop();
const WITH_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace"]);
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
function isWrite([cmd, args]) {
  const name = nameOf(cmd);
  if (name === "trash") return true;
  if (name !== "git" && name !== "env") return false;
  const [sub, next] = subOf(name === "env" ? args.slice(args.findIndex((a) => nameOf(a) === "git") + 1) : args);
  return WRITES.has(sub) || (["stash", "worktree"].includes(sub) && next !== "list");
}
const rootOf = (args) => args[args.indexOf("-C") + 1];

// ---- The mounted sidebar ----

async function until(check, what) {
  for (let i = 0; i < 300; i++) {
    const value = check();
    if (value) return value;
    await settle();
  }
  return assert.fail(`timed out waiting for ${what}`);
}

// Notes with Changes on top and Git below. `pane`: the worktree of the focused pane. `sub`: its folder inside that worktree.
async function open(t, { pane = "main", sub = "" } = {}) {
  const trees = makeTrees(), io = realIo(trees.main), calls = [], holds = [];
  const cwd = sub ? join(trees[pane], sub) : trees[pane];
  const roots = Object.values(trees), inside = (path) => typeof path === "string" && roots.some((r) => path === r || path.startsWith(`${r}/`));
  let active = 0;
  // Git is real. sh runs only on a path of these worktrees, and Notes' own commands (the vault, its state) get an empty answer.
  const run = (cmd, args, opts) => {
    const name = nameOf(cmd);
    // realIo has one cwd for all: a command that names its folder by `cwd` gets it as -C.
    if (name === "git") return io.exec(cmd, opts.cwd ? ["-C", opts.cwd, ...args] : args, opts);
    if (name === "env" || name === "trash" || (name === "sh" && inside(args.at(-1)))) return io.exec(cmd, args, opts);
    return { stdout: "", stderr: "", code: 0 };
  };
  state.exec = async (cmd, args = [], opts = {}) => {
    calls.push([cmd, args, opts]);
    const held = holds.find((h) => h.match(cmd, args));
    if (held) { held.started++; await held.gate.promise; }
    active++;
    try { return await run(cmd, args, opts); } finally { active--; }
  };
  state.readTextFile = async (path) => (inside(path) ? io.readTextFile(path) : null);
  world.spaces = [{ id: "s1", name: "alpha", active: true, folder: trees.main, machine: null, tabs: [] }];
  world.panes = [{ space: "s1", tab: "t1", pane: "p1", cwd }];
  world.focused = { space: "s1", tab: "t1", pane: "p1", terminal: "term1", shown: null, agent: null, cwd };
  const { view, cx } = await mountNotes({ vault: tempFolder(), tab: "changes", layout: { split: { top: "changes", below: "git" } } });
  cx.sleep = () => settle();
  const app = {
    trees, view, cx, calls,
    writes: (from = 0) => calls.slice(from).filter(isWrite),
    render: () => view.render(cx),
    // Holds the calls that match until release(); they run for real then.
    hold: (match) => {
      const gate = deferred(), h = { match, started: 0, gate, release: () => { holds.splice(holds.indexOf(h), 1); gate.resolve(); } };
      holds.push(h);
      return h;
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

const button = (tree, id) => {
  const node = findById(tree, id);
  assert.equal(typeof node?.onClick, "function", `${id} is drawn with on_click`);
  return node;
};
const press = (app, node) => node.onClick(CLICK, app.cx);
const drawn = (app, id) => Boolean(findById(app.render(), id));

// Changes lists the files of the worktree `tag` and Git names its branch; neither shows another one.
async function shows(app, tag) {
  const isShown = (tree, other) => Boolean(findById(tree, `change-only-${other}.txt`));
  const branch = (tree) => texts(findById(tree, "git-branch")).join("");
  const tree = await until(() => { const t = app.render(); return isShown(t, tag) && branch(t) === BRANCH[tag] && t; }, `Changes and Git on ${tag}`);
  for (const other of Object.keys(app.trees)) if (other !== tag) assert.ok(!isShown(tree, other), `no row of ${other}`);
  await app.quiet();
  return app.render();
}

// ---- The actions, by their drawn nodes ----

async function hovered(app) {
  const row = await until(() => findById(app.render(), `change-${NAME}`), `the row of ${NAME}`);
  handler(row, "on_hover")(true, app.cx);
  await app.quiet();
  return app.render();
}
const rowIcon = async (app, action) => button(await hovered(app), `changes-act-${action}-${NAME}`);

// The card of Discard, Stash or Branch, opened by a press; returns its yes node.
async function openCard(app, action, tag) {
  const prefix = action === "discard" ? "changes" : "git";
  if (action === "discard") press(app, await rowIcon(app, action));
  else press(app, await until(() => { const node = findById(app.render(), `git-act-${action}`); return node?.onClick && node; }, `an enabled ${action}`));
  const card = await until(() => findById(app.render(), `${prefix}-confirm`), `the ${action} card`);
  if (action === "branch") walk(card).find((n) => n.kind === "input").arg.set_value(`topic-${tag}`);
  await app.quiet();
  return button(app.render(), `${prefix}-confirm-yes`);
}

// One whole action on the worktree shown, `tag`: nothing is written before the last press, then only that worktree changes.
async function writesOnly(app, action, tag) {
  const before = snapshot(app), from = app.calls.length;
  const last = action === "stage" || action === "unstage" ? await rowIcon(app, action) : await openCard(app, action, tag);
  assert.deepEqual(app.writes(from), [], "no write before the last press");
  press(app, last);
  await until(() => app.writes(from).length > 0, `the ${action} of ${tag}`);
  await app.quiet();
  assertOnly(app, action, tag, before, from);
}

function assertOnly(app, action, tag, before, from) {
  const now = snapshot(app), root = app.trees[tag];
  for (const other of Object.keys(app.trees)) if (other !== tag) assert.deepEqual(now[other], before[other], `${action} on ${tag} changes nothing in ${other}`);
  assert.deepEqual(now[tag], EFFECT[action](root, tag, before[tag]), `${action} on ${tag} did its work and no more`);
  const writes = app.writes(from);
  assert.ok(writes.length > 0, "the log has the write");
  for (const [cmd, args] of writes) {
    assert.equal(nameOf(cmd), "git");
    assert.equal(rootOf(args), root, `git ${args.join(" ")} runs with -C ${tag}`);
  }
}

// No write command since `from`, and no byte, index entry, HEAD or ref changed.
async function assertNothing(app, before, from, why) {
  await app.quiet();
  assert.deepEqual(app.writes(from).map(([, args]) => args), [], `${why}: no write command`);
  assert.deepEqual(snapshot(app), before, `${why}: no byte changed`);
}

// ---- The picker ----

const watchOf = (app) => {
  assert.ok(app.view.worktrees, "the feature: Notes has `worktrees`, the WorktreesWatch");
  return app.view.worktrees;
};

async function listed(app) {
  const watch = watchOf(app);
  watch.refresh(app.cx);
  await until(() => watch.trees.length === 3, "the three worktrees");
  await app.quiet();
  return watch;
}

// A press of a row of the list, opened by its toggle when it is closed. tag: null follows the pane.
async function pressPick(app, tag) {
  const id = tag === null ? "worktree-row-follow" : `worktree-row-${app.trees[tag]}`;
  if (!drawn(app, id)) press(app, button(app.render(), "worktree-toggle"));
  await until(() => drawn(app, id), id);
  press(app, button(app.render(), id));
}

const DIRECTIONS = [
  { how: "a pick of the linked worktree", from: "main", to: "linked", start: () => {} },
  { how: "the end of the pin", from: "linked", to: "main", start: async (app) => { await pressPick(app, "linked"); await shows(app, "linked"); } },
];
const goTo = (app, to) => app.view.worktrees.pick(to === "main" ? null : app.trees[to], app.cx);
const TIMES = [
  { when: "with no render and no settle", go: goTo },
  { when: "once the other worktree is drawn", go: async (app, to) => { await pressPick(app, to === "main" ? null : to); await shows(app, to); } },
];

async function started(t, direction, options) {
  const app = await open(t, options);
  await listed(app);
  await direction.start(app);
  return app;
}

const ACTIONS = ["stage", "unstage", "discard", "stash", "branch"];
const CARDS = ["discard", "stash", "branch"];

// ---- Controls: they need no picker, so they prove the repos, the log and the presses of this file ----

for (const tag of ["main", "linked"]) {
  for (const action of ACTIONS) {
    test(`control, no picker: with the focused pane in ${tag}, ${action} writes in ${tag} only`, async (t) => {
      const app = await open(t, { pane: tag });
      await writesOnly(app, action, tag);
    });
  }
}

for (const action of CARDS) {
  test(`control, no picker: a ${action} card open across redraws and settles stays, and its kept yes writes`, async (t) => {
    const app = await open(t);
    const yes = await openCard(app, action, "main"), before = snapshot(app), from = app.calls.length;
    for (let i = 0; i < 3; i++) { app.render(); await app.quiet(); }
    press(app, yes);
    await until(() => app.writes(from).length > 0, `the ${action}`);
    await app.quiet();
    assertOnly(app, action, "main", before, from);
  });
}

// ---- AC3: the three tabs read the pick, and the writes land there only ----

test("AC3 a pick moves Files, Changes and Git to the picked worktree, and Follow moves them back", async (t) => {
  const app = await open(t), watch = await listed(app);
  const filesShow = async (tag, other) => {
    press(app, button(app.render(), "sidebar-tab-files"));
    const tree = await until(() => { const x = app.render(); return findById(x, `file-only-${tag}.txt`) && x; }, `Files on ${tag}`);
    assert.equal(findById(tree, `file-only-${other}.txt`), null, `no file of ${other}`);
    await app.quiet();
    press(app, button(app.render(), "sidebar-tab-changes"));
  };
  assert.equal(watch.pinned(), null);
  assert.deepEqual(watch.location(), { cwd: app.trees.main, on: null, space: "s1" });
  await filesShow("main", "linked");
  await pressPick(app, "linked");
  assert.equal(watch.pinned(), app.trees.linked);
  assert.deepEqual(watch.location(), { cwd: app.trees.linked, on: null, space: "s1" });
  await shows(app, "linked");
  assert.equal(watch.shown(), app.trees.linked);
  await filesShow("linked", "main");
  await shows(app, "linked");
  press(app, button(app.render(), "worktree-follow"));
  assert.equal(watch.pinned(), null);
  assert.deepEqual(watch.location(), { cwd: app.trees.main, on: null, space: "s1" });
  await shows(app, "main");
  assert.equal(watch.shown(), app.trees.main);
  await filesShow("main", "linked");
});

for (const action of ACTIONS) {
  test(`AC3 with the linked worktree picked, ${action} writes in it only; after Follow the same press writes in main only`, async (t) => {
    const app = await open(t);
    await listed(app);
    await pressPick(app, "linked");
    await shows(app, "linked");
    await writesOnly(app, action, "linked");
    await pressPick(app, null);
    await shows(app, "main");
    await writesOnly(app, action, "main");
  });
}

// The rows of the old worktree stay drawn until the new list is read: a press then must not write in the old one, nor land
// on the file of the same name in the new one.
for (const direction of DIRECTIONS) {
  for (const action of ["stage", "unstage"]) {
    test(`AC3 the ${action} icon of ${direction.from}, kept and pressed straight after ${direction.how}, writes nothing`, async (t) => {
      const app = await started(t, direction);
      const kept = await rowIcon(app, action), before = snapshot(app), from = app.calls.length;
      goTo(app, direction.to);
      press(app, kept);
      await assertNothing(app, before, from, "the kept icon");
      await shows(app, direction.to);
      await assertNothing(app, before, from, "the kept icon, after the new list");
      await writesOnly(app, action, direction.to);
    });
  }
}

// ---- AC4: a card does not outlive a pick or the end of a pin ----

for (const direction of DIRECTIONS) {
  for (const { when, go } of TIMES) {
    for (const action of CARDS) {
      test(`AC4 ${direction.how} with a ${action} card of ${direction.from} open: its kept yes, pressed ${when}, runs nothing and the card goes; a new press works`, async (t) => {
        const app = await started(t, direction);
        const yes = await openCard(app, action, direction.from), before = snapshot(app), from = app.calls.length;
        // No await here for the first time: the press is in the same turn as the pick.
        const going = go(app, direction.to);
        if (going) {
          await going;
          assert.ok(!drawn(app, "changes-confirm") && !drawn(app, "git-confirm"), "the card is gone");
        }
        press(app, yes);
        await assertNothing(app, before, from, "the kept yes");
        await shows(app, direction.to);
        assert.ok(!drawn(app, "changes-confirm") && !drawn(app, "git-confirm"), "no card is left");
        press(app, yes);
        await assertNothing(app, before, from, "the kept yes, pressed again");
        await writesOnly(app, action, direction.to);
      });
    }
  }
}

// Back in the first worktree every re-check of the gates would pass: only the close of the card stops this one.
for (const action of CARDS) {
  test(`AC4 a pick and a return in one turn with a ${action} card open: the card went with the pick, and its kept yes runs nothing`, async (t) => {
    const app = await open(t);
    await listed(app);
    const yes = await openCard(app, action, "main"), before = snapshot(app), from = app.calls.length;
    goTo(app, "linked");
    goTo(app, "main");
    press(app, yes);
    await assertNothing(app, before, from, "the kept yes");
    await shows(app, "main");
    assert.ok(!drawn(app, "changes-confirm") && !drawn(app, "git-confirm"), "no card is left");
    await writesOnly(app, action, "main");
  });
}

for (const action of CARDS) {
  test(`AC4 control: a new read of the worktrees with a ${action} card of the picked worktree open, and no pick: the card stays and its kept yes writes there only`, async (t) => {
    const app = await started(t, DIRECTIONS[1]);
    const yes = await openCard(app, action, "linked"), before = snapshot(app), from = app.calls.length;
    await listed(app);
    assert.ok(drawn(app, action === "discard" ? "changes-confirm" : "git-confirm"), "the card is still open");
    press(app, yes);
    await until(() => app.writes(from).length > 0, `the ${action}`);
    await app.quiet();
    assertOnly(app, action, "linked", before, from);
  });
}

const hashIn = (root) => (cmd, args) => nameOf(cmd) === "git" && args.includes("hash-object") && rootOf(args) === root;

for (const direction of DIRECTIONS) {
  test(`AC4 ${direction.how} while the press read of a Discard of ${direction.from} is held: no card opens after it, and nothing is written`, async (t) => {
    const app = await started(t, direction);
    const icon = await rowIcon(app, "discard"), before = snapshot(app), from = app.calls.length;
    const held = app.hold(hashIn(app.trees[direction.from]));
    press(app, icon);
    await until(() => held.started > 0, "the held press read");
    goTo(app, direction.to);
    await shows(app, direction.to);
    held.release();
    await assertNothing(app, before, from, "the released read");
    assert.ok(!drawn(app, "changes-confirm"), "no card of the old worktree");
    await writesOnly(app, "discard", direction.to);
  });

  // The yes was pressed before the pick, so both answers are right: the Discard ends in its own worktree, or it does not run.
  test(`AC4 ${direction.how} while the re-check of a confirmed Discard of ${direction.from} is held: no other worktree changes`, async (t) => {
    const app = await started(t, direction);
    const yes = await openCard(app, "discard", direction.from), before = snapshot(app), from = app.calls.length;
    const held = app.hold(hashIn(app.trees[direction.from]));
    press(app, yes);
    await until(() => held.started > 0, "the held re-check");
    goTo(app, direction.to);
    held.release();
    await app.quiet();
    if (app.writes(from).length) assertOnly(app, "discard", direction.from, before, from);
    else await assertNothing(app, before, from, "the dropped confirm");
    await shows(app, direction.to);
    await writesOnly(app, "discard", direction.to);
  });
}

// ---- AC5: the picked worktree is removed from disk ----

const REMOVALS = [
  { how: "git worktree remove", remove: (app) => git(app.trees.main, "worktree", "remove", "--force", app.trees.linked) },
  { how: "a plain delete of its folder", remove: (app) => rmSync(app.trees.linked, { recursive: true, force: true }) },
];
const removedNotices = () => state.toasts.filter((n) => n.title === "linked tree was removed").map(({ title, body, level }) => ({ title, body, level }));
const NOTICE = { title: "linked tree was removed", body: "Following the focused pane again.", level: "warning" };

for (const { how, remove } of REMOVALS) {
  for (const action of ["discard", "stash", null]) {
    test(`AC5 ${how} of the picked worktree${action ? ` with its ${action} card open` : " with no card open"}: a kept button writes nowhere, then the pin ends with one notice`, async (t) => {
      const app = await started(t, DIRECTIONS[1], { sub: "src" }), watch = app.view.worktrees;
      const kept = action ? await openCard(app, action, "linked") : await rowIcon(app, "stage");
      const { linked: _gone, ...before } = snapshot(app), from = app.calls.length;
      remove(app);
      assert.ok(!existsSync(app.trees.linked), "the worktree is gone");
      const writesNowhere = async (why) => {
        press(app, kept);
        await app.quiet();
        // With no card the Stage may ask git in the folder that is gone, which fails; it may not ask in another one.
        const writes = app.writes(from).filter(([, args]) => action || rootOf(args) !== app.trees.linked);
        assert.deepEqual(writes.map(([, args]) => args), [], `${why}: no write command`);
        assert.ok(!existsSync(app.trees.linked), `${why}: the folder did not come back`);
        assert.deepEqual(snapshot(app), before, `${why}: no byte changed in the other worktrees`);
      };
      await writesNowhere("before the next list read");

      watch.refresh(app.cx);
      await until(() => watch.pinned() === null, "the end of the pin");
      await app.quiet();
      assert.deepEqual(watch.location(), { cwd: join(app.trees.main, "src"), on: null, space: "s1" }, "the pane's folder");
      assert.deepEqual(removedNotices(), [NOTICE]);
      await writesNowhere("after the list read, with no render");
      await shows(app, "main");
      assert.ok(!drawn(app, "changes-confirm") && !drawn(app, "git-confirm"), "no card is left");
      await writesNowhere("with main drawn");

      watch.refresh(app.cx);
      await app.quiet();
      app.render();
      await app.quiet();
      assert.equal(watch.pinned(), null);
      assert.deepEqual(removedNotices(), [NOTICE], "a second read says nothing more");
      // Control: a new press works, in the worktree of the pane.
      await writesOnly(app, action ?? "stage", "main");
    });
  }
}

test("AC5 control: with the picked worktree still on disk, two reads keep the pin and send no notice", async (t) => {
  const app = await started(t, DIRECTIONS[1]), watch = app.view.worktrees;
  for (let i = 0; i < 2; i++) { watch.refresh(app.cx); await app.quiet(); app.render(); await app.quiet(); }
  assert.equal(watch.pinned(), app.trees.linked);
  assert.deepEqual(state.toasts, []);
});

// ---- AC6: a write in flight ends where it began ----

const WRITE_WORD = { stage: "add", discard: "restore", stash: "stash" };
const naming = (dir) => state.toasts.filter((n) => `${n.title}\n${n.body ?? ""}`.includes(basename(dir)));

// Presses the last button of `action` with its first write held, and waits until that write was asked.
async function heldWrite(app, action, tag) {
  const last = action === "stage" ? await rowIcon(app, action) : await openCard(app, action, tag);
  const held = app.hold((cmd, args) => isWrite([cmd, args]) && subOf(args)[0] === WRITE_WORD[action] && rootOf(args) === app.trees[tag]);
  press(app, last);
  await until(() => held.started > 0, `the held ${action}`);
  return held;
}

for (const direction of DIRECTIONS) {
  for (const { when, go } of TIMES) {
    for (const action of ["stage", "discard", "stash"]) {
      test(`AC6 ${direction.how} during a held ${action} of ${direction.from}, released ${when}: it ends in ${direction.from} only and one notice names that folder`, async (t) => {
        const app = await started(t, direction);
        const before = snapshot(app), from = app.calls.length;
        const held = await heldWrite(app, action, direction.from);
        assert.deepEqual(snapshot(app), before, "the write is held: nothing changed yet");
        state.toasts = [];
        await go(app, direction.to);
        assert.deepEqual(snapshot(app), before, "the pick itself writes nothing");
        held.release();
        await app.quiet();
        assertOnly(app, action, direction.from, before, from);
        const told = naming(app.trees[direction.from]);
        assert.equal(told.length, 1, "one notice names the folder of the write");
        assert.ok(told[0].title.includes(`${LABEL[action]} done`), `it tells the result: ${told[0].title}`);
        await shows(app, direction.to);
        await writesOnly(app, action, direction.to);
      });
    }
  }
}

test("AC6 a held Stage of main that fails after a pick: no worktree changes and one notice names main's folder and the failure", async (t) => {
  const app = await open(t);
  await listed(app);
  const before = snapshot(app), held = await heldWrite(app, "stage", "main");
  state.toasts = [];
  await pressPick(app, "linked");
  await shows(app, "linked");
  // git refuses to write an index that another process holds.
  put(app.trees.main, ".git/index.lock", "");
  held.release();
  await app.quiet();
  rmSync(join(app.trees.main, ".git/index.lock"));
  assert.deepEqual(snapshot(app), before);
  const told = naming(app.trees.main);
  assert.equal(told.length, 1, "one notice names the folder of the write");
  assert.ok(told[0].title.includes("Stage failed"), `it tells the result: ${told[0].title}`);
  await writesOnly(app, "stage", "linked");
});

test("AC6 control: with no pick a held Stage ends in its worktree and sends no notice", async (t) => {
  const app = await open(t);
  await listed(app);
  const before = snapshot(app), from = app.calls.length, held = await heldWrite(app, "stage", "main");
  state.toasts = [];
  held.release();
  await app.quiet();
  assertOnly(app, "stage", "main", before, from);
  assert.deepEqual(state.toasts, []);
});
