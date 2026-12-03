// A Stage or Unstage where the list of worktrees does not know the folder shown (critical; rulings R12 and R13 of the spec).
// R12: the pane is in a worktree that the list names by another path, or not at all; it is removed and its folder is a plain
// folder of main. R13: the pane goes from main into a repo or a worktree inside it that no list read saw. The real Notes class
// over real git, as tests/worktrees-two.test.js; "nothing" is the exec log and the bytes, index, HEAD and refs of every repo.
// Written from the spec only.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { findById, rowsShown, tempRepo, put, git, reset, clean, NAME, NESTED, fill, treeState, snapshot, isList, until, focus, open, press, shows,
  changesRead, iconNow, rowIcon, writesOnly, assertOnly, assertNothing, listRead } from "./support/worktrees-kit.js";

beforeEach(reset);
after(clean);

const ICONS = ["stage", "unstage"];

function tempFolder(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "herdsidian-worktrees-guard-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// The icons of the row, kept before anything moves.
const keptIcons = async (app) => [await rowIcon(app, "stage"), await rowIcon(app, "unstage")];
// One after another: a press while another action runs does nothing, and would hide the second one.
async function pressAll(app, nodes) {
  for (const node of nodes) { press(app, node); await app.quiet(); }
}
async function pressRedrawn(app) {
  for (const action of ICONS) {
    const node = await iconNow(app, action);
    if (node) await pressAll(app, [node]);
  }
}
// The icons a draw of this turn gives; the row was hovered before.
const drawnIcons = (app) => {
  const tree = app.render();
  return ICONS.map((action) => findById(tree, `changes-act-${action}-${NAME}`)).filter((node) => node?.onClick);
};

// Holds the next Changes read by its first command. One call only: Changes reads once at a time, and a check that a write
// makes with the same command must not be held.
function holdChanges(app) {
  let held = false;
  return app.hold((_cmd, args) => !held && args.includes("--show-toplevel") && !args.includes("--absolute-git-dir") && (held = true));
}

// The state of every repo, the refs of each one too, and where the exec log is.
const refsOf = (app) => Object.values(app.trees).map((dir) => git(dir, "for-each-ref"));
const mark = (app) => ({ before: snapshot(app), refs: refsOf(app), from: app.calls.length });
async function nothing(app, { before, refs, from }, why) {
  await assertNothing(app, before, from, why, { refused: true });
  assert.deepEqual(refsOf(app), refs, `${why}: no ref changed`);
}

// Every read ends: a draw, what it starts, one list read and the draw after it.
async function settled(app) {
  app.render();
  await app.quiet();
  await listRead(app);
  app.render();
  await app.quiet();
}

// Changes lists the files of `tag` and of no other repo.
async function rowsOf(app, tag) {
  await until(() => rowsShown(app.render()).includes(`only-${tag}.txt`), `Changes on ${tag}`);
  await app.quiet();
  const rows = rowsShown(app.render());
  for (const other of Object.keys(app.trees)) if (other !== tag) assert.ok(!rows.includes(`only-${other}.txt`), `no row of ${other}`);
}

const top = (dir) => git(dir, "rev-parse", "--show-toplevel").trim();
const namesOf = (dir) => git(dir, "worktree", "list", "--porcelain").split("\n").filter((line) => line.startsWith("worktree ")).map((line) => line.slice("worktree ".length));

// ---- The repos ----

// main and its nested worktree, with no list read yet: what moves now was moved before the sidebar saw it.
async function openTwo(t) {
  const app = await open(t, { nested: true });
  git(app.trees.main, "worktree", "remove", "--force", app.trees.third);
  delete app.trees.third;
  return app;
}

// main alone, with its list read and the pane in it.
async function openMain(t) {
  const app = await openTwo(t), { main, linked } = app.trees;
  git(main, "worktree", "remove", "--force", linked);
  git(main, "branch", "-q", "-D", "feature");
  delete app.trees.linked;
  await listRead(app);
  await shows(app, "main");
  return app;
}

// The worktree that no list read saw.
function addNested(app) {
  const { main } = app.trees, linked = join(main, NESTED);
  git(main, "worktree", "add", "-q", "-b", "feature", linked);
  fill(linked, "linked");
  app.trees.linked = linked;
}

// A repo of its own in a folder of main.
function addLib(app) {
  const lib = join(app.trees.main, "vendor/lib");
  mkdirSync(lib, { recursive: true });
  git(lib, "init", "-q", "-b", "main");
  fill(lib, "lib");
  assert.equal(top(lib), lib, "a repo of its own");
  app.trees.lib = lib;
}

// ---- R12: the pane at the root of the worktree, no pick, and the worktree is removed ----

const CASES = [
  {
    what: "trees/x of a repo folder that was moved, with a symlink at the old path",
    go: async (t) => {
      const app = await openTwo(t), { main: old } = app.trees, main = join(tempFolder(t), "repo"), linked = join(main, NESTED);
      renameSync(old, main);
      symlinkSync(main, old);
      Object.assign(app.trees, { main, linked });
      app.roots.push(main);
      assert.deepEqual(namesOf(linked), [main, join(old, NESTED)], "git names the old path");
      focus(linked);
      await listRead(app);
      return app;
    },
  },
  {
    what: "trees/y, moved there from trees/x with a plain mv",
    go: async (t) => {
      const app = await openTwo(t), { main, linked: old } = app.trees, linked = join(main, "trees/y");
      renameSync(old, linked);
      app.trees.linked = linked;
      assert.deepEqual(namesOf(linked), [main, old], "git names the old path");
      focus(linked);
      await listRead(app);
      return app;
    },
  },
  {
    what: "trees/x, made after the last list read",
    go: async (t) => {
      const app = await openMain(t);
      addNested(app);
      focus(app.trees.linked);
      return app;
    },
  },
];

async function inWorktree(t, { go }) {
  const app = await go(t);
  await shows(app, "linked");
  assert.equal(top(app.trees.linked), app.trees.linked, "a worktree of its own");
  assert.equal(app.watch.pinned(), null, "no pick");
  return app;
}

// The worktree's file is a plain file of main now, with three texts in HEAD, the index and the disk: a stage or an unstage
// there changes main's index.
function remove(app) {
  const { main, linked } = app.trees, inner = `${relative(main, linked)}/${NAME}`;
  rmSync(linked, { recursive: true });
  git(main, "worktree", "prune");
  assert.deepEqual(namesOf(main), [main], "main is the only worktree");
  put(main, inner, "plain base\n");
  git(main, "add", "--", inner);
  git(main, "commit", "-q", "-m", "plain", "--only", "--", inner);
  put(main, inner, "plain staged\n");
  git(main, "add", "--", inner);
  put(main, inner, "plain staged\nplain disk\n");
  assert.ok(!existsSync(join(linked, ".git")), "a plain folder");
  assert.equal(top(linked), main, "git answers main there");
}

// Each brings the app to the moment of the press, with the rows of the worktree still drawn. Returns the end of the holds.
async function beforeList(app) {
  const list = app.hold(isList), changes = holdChanges(app);
  await changesRead(app, app.trees.linked);
  assert.equal(changes.started, 1, "the Changes read is held");
  return () => { changes.release(); list.release(); };
}
async function afterList(app) {
  const changes = holdChanges(app);
  await changesRead(app, app.trees.linked);
  assert.equal(changes.started, 1, "the Changes read is held");
  await listRead(app);
  return () => changes.release();
}
const MOMENTS = [{ when: "before a list read", hold: beforeList }, { when: "after a list read", hold: afterList }];

for (const item of CASES) {
  for (const { when, hold } of MOMENTS) {
    test(`R12 ${item.what}, is removed with the pane at its root: its Stage and Unstage, ${when}, with the Changes read held, write nothing in main`, async (t) => {
      const app = await inWorktree(t, item), kept = await keptIcons(app);
      remove(app);
      const was = mark(app), release = await hold(app);
      await pressAll(app, kept);
      await nothing(app, was, "the kept buttons");
      await pressRedrawn(app);
      await nothing(app, was, "what is drawn");
      release();
      await settled(app);
      await nothing(app, was, "after every read");
      await pressAll(app, kept);
      await settled(app);
      await nothing(app, was, "the kept buttons after every read");
    });
  }

  test(`R12 control: ${item.what}, is still there with the pane at its root: each press of these tests writes in it only`, async (t) => {
    const app = await inWorktree(t, item);
    // The list read of the second moment comes after the presses of the first.
    for (const { when, hold } of MOMENTS) {
      for (const action of ICONS) {
        const kept = await rowIcon(app, action), before = snapshot(app), from = app.calls.length, release = await hold(app);
        press(app, kept);
        await app.quiet();
        assert.ok(app.writes(from).length > 0, `${action} ${when} runs`);
        assertOnly(app, action, "linked", before, from);
        release();
        app.render();
        await app.quiet();
      }
    }
  });
}

// ---- R13: no pick, and the pane goes from main into a folder inside it that git gives to another root ----

const PLACES = [
  { what: "a repo of its own in vendor/lib, never focused", tag: "lib", add: addLib },
  { what: "trees/x, a worktree made after the last list read", tag: "linked", add: addNested },
];

async function inMain(t, { add }) {
  const app = await openMain(t);
  add(app);
  assert.equal(app.watch.pinned(), null, "no pick");
  return app;
}

for (const place of PLACES) {
  const { what, tag } = place;

  test(`R13 cd from main into ${what}: main's Stage and Unstage, kept and drawn, write nothing in the same turn`, async (t) => {
    const app = await inMain(t, place), kept = await keptIcons(app), was = mark(app), held = holdChanges(app);
    focus(app.trees[tag]);
    // No await from the move to the last press.
    for (const node of kept) press(app, node);
    for (const node of drawnIcons(app)) press(app, node);
    await nothing(app, was, "in the turn of the move");
    held.release();
    await rowsOf(app, tag);
    await nothing(app, was, "after the Changes read");
  });

  test(`R13 cd from main into ${what}, its Changes read held: main's Stage and Unstage, kept and drawn, write nothing, before and after a list read`, async (t) => {
    const app = await inMain(t, place), kept = await keptIcons(app), was = mark(app), held = holdChanges(app);
    focus(app.trees[tag]);
    app.render();
    await until(() => held.started > 0, "the held read of the new folder");
    for (const when of ["before the list read", "after the list read"]) {
      await pressAll(app, kept);
      await nothing(app, was, `the kept buttons ${when}`);
      await pressRedrawn(app);
      await nothing(app, was, `what is drawn ${when}`);
      await listRead(app);
    }
    held.release();
    await rowsOf(app, tag);
    await pressAll(app, kept);
    await nothing(app, was, "the kept buttons after the Changes read");
  });

  test(`R13 cd from main into ${what}, its list read held and its Changes read finished: Stage and Unstage on its own row work there only`, async (t) => {
    const app = await inMain(t, place), kept = await keptIcons(app), list = app.hold(isList);
    focus(app.trees[tag]);
    app.watch.refresh(app.cx);
    await until(() => list.started > 0, "the held list read");
    await rowsOf(app, tag);
    for (const action of ICONS) await writesOnly(app, action, tag);
    const was = mark(app);
    await pressAll(app, kept);
    await nothing(app, was, "the kept buttons of main");
    list.release();
    await settled(app);
    await writesOnly(app, "stage", tag);
  });

  test(`R13 control: cd from main into ${what}, and back in one turn: Stage kept and Unstage drawn write in main only`, async (t) => {
    const app = await inMain(t, place);
    for (const action of ICONS) {
      const kept = await rowIcon(app, action), before = snapshot(app), from = app.calls.length;
      focus(app.trees[tag]);
      focus(app.trees.main);
      const drawn = drawnIcons(app).find((node) => node.nodeId === `changes-act-${action}-${NAME}`);
      assert.ok(drawn, `${action} is drawn`);
      press(app, action === "stage" ? kept : drawn);
      await app.quiet();
      assertOnly(app, action, "main", before, from);
    }
  });
}

// ---- R13: a repo with core.worktree works as in 1.8.1 ----

// `work` has the files and `repo` the .git. Outside `repo`, a .git file in `work` leads there, as in a submodule.
const WORKS = [
  { what: "a folder inside it, with the pane in the repo folder", inside: true, pane: "repo" },
  { what: "a folder inside it, with the pane in that folder", inside: true, pane: "work" },
  { what: "a folder outside it, with the pane in the repo folder", inside: false, pane: "repo" },
];

for (const { what, inside, pane } of WORKS) {
  test(`R13 a repo with one worktree and core.worktree set to ${what}: Stage and Unstage work there after the list read`, async (t) => {
    const app = await open(t), repo = tempRepo({ files: { "start.txt": "start\n" }, commit: true });
    const work = inside ? join(repo, "work") : join(tempFolder(t), "work");
    mkdirSync(work);
    if (!inside) put(work, ".git", `gitdir: ${join(repo, ".git")}\n`);
    git(repo, "config", "core.worktree", work);
    fill(work, "work");
    assert.equal(top(repo), work, "git answers the other folder");
    assert.equal(namesOf(repo).length, 1, "one worktree");
    app.roots.push(repo, work);
    focus({ repo, work }[pane], { pane: "p2" });
    await listRead(app);
    await rowsOf(app, "work");

    // `work` has no .git of its own when it is inside, so the kit's snapshot does not take it.
    const others = mark(app);
    for (const [action, staged] of [["stage", "work staged\nwork disk\n"], ["unstage", "work base\n"]]) {
      const was = treeState(work), refs = git(work, "for-each-ref"), from = app.calls.length;
      press(app, await rowIcon(app, action));
      await app.quiet();
      assert.equal(app.writes(from).filter(({ code }) => code === 0).length, 1, `${action} runs once`);
      assert.equal(git(work, "show", `:${NAME}`), staged, `${action} did its work`);
      const rest = ({ index, ...state }) => ({ ...state, index: index.filter((line) => !line.endsWith(`\t${NAME}`)) });
      assert.deepEqual(rest(treeState(work)), rest(was), `${action} changes nothing else`);
      assert.equal(git(work, "for-each-ref"), refs, `${action} changes no ref`);
      await listRead(app);
    }
    assert.deepEqual(snapshot(app), others.before, "no byte of another repo changed");
  });
}
