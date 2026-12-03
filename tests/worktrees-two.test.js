// The rows of a repo that is not shown any more, where one worktree is left (critical; rulings R8 and R9 of the spec). R8: main
// and one worktree nested in it; that one is removed and its folder is a plain folder of main, so a git command that still
// runs there writes in main. R9: the focus moves to another repo with a single worktree. The real Notes class over real git,
// as tests/worktrees-moves.test.js; "nothing" is the exec log and the bytes, index, HEAD and refs. Written from the spec only.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { state, rowsShown, branchShown, tempRepo, put, git, reset, clean, NAME, NESTED, fill, snapshot, isList, until, focus, open, button, press,
  drawn, shows, changesRead, CARDS, iconNow, lastNode, writesOnly, assertOnly, assertNothing, listRead, notices,
  noticeOf } from "./support/worktrees-kit.js";

beforeEach(reset);
after(clean);

const ICONS = ["stage", "unstage"];
// The icons of the row, kept before anything moves.
const keptIcons = async (app) => [await lastNode(app, "stage"), await lastNode(app, "unstage")];
// One after another: a press while another action runs does nothing, and would hide the second one.
async function pressAll(app, nodes) {
  for (const node of nodes) { press(app, node); await app.quiet(); }
}
// The icons drawn now, if any.
async function pressRedrawn(app) {
  for (const action of ICONS) {
    const node = await iconNow(app, action);
    if (node) await pressAll(app, [node]);
  }
}

// The first command of a Changes read. The list read and the Git tab ask for the git dir too, so they are not held.
const isChangesRead = (_cmd, args) => args.includes("--show-toplevel") && !args.includes("--absolute-git-dir");

// The kit makes three worktrees. The third goes before the first list read: the sidebar only ever knew main and trees/x.
async function openTwo(t, { pane = "main", pick = false } = {}) {
  const app = await open(t, { pane, nested: true }), { main, linked, third } = app.trees;
  git(main, "worktree", "remove", "--force", third);
  delete app.trees.third;
  await listRead(app);
  assert.deepEqual(app.watch.trees.map(({ path }) => path), [main, linked], "exactly two worktrees");
  if (pick) {
    const id = `worktree-row-${linked}`;
    press(app, button(app.render(), "worktree-toggle"));
    await until(() => drawn(app, id), id);
    press(app, button(app.render(), id));
    await shows(app, "linked");
  }
  assert.equal(app.watch.pinned(), pick ? linked : null, "pinned()");
  return app;
}

// Every read ends: a draw, what it starts, one list read and the draw after it.
async function settled(app) {
  app.render();
  await app.quiet();
  await listRead(app);
  app.render();
  await app.quiet();
}

// ---- R8: main and trees/x only, and trees/x is removed while it is shown ----

const INNER = `${NESTED}/${NAME}`;

// The removed worktree's file is a plain file of main now, with three texts in HEAD, the index and the disk: a stage, an
// unstage or a discard there changes a byte.
function remove(app) {
  const { main, linked } = app.trees;
  git(main, "worktree", "remove", "--force", linked);
  put(main, INNER, "plain base\n");
  git(main, "add", "--", INNER);
  git(main, "commit", "-q", "-m", "plain", "--only", "--", INNER);
  put(main, INNER, "plain staged\n");
  git(main, "add", "--", INNER);
  put(main, INNER, "plain staged\nplain disk\n");
  assert.ok(!existsSync(`${linked}/.git`), "a plain folder");
  assert.equal(git(linked, "rev-parse", "--show-toplevel").trim(), main, "git answers main there");
}

const SETUPS = [
  { what: "picked, with the pane in main", options: { pick: true } },
  { what: "picked, with the pane at its root", options: { pane: "linked", pick: true } },
  { what: "followed, with the pane at its root", options: { pane: "linked" } },
];

// Each brings the app to the moment of the press, and gives the hold that keeps it there.
const beforeList = async (app) => app.hold(isList);
const afterList = async (app) => {
  const held = app.hold(isChangesRead);
  await changesRead(app, app.trees.linked);
  assert.ok(held.started > 0, "the Changes read is held");
  await listRead(app);
  return held;
};
const BEFORE = { when: "before the list read", go: beforeList };
const AFTER = { when: "after the list read with the Changes read held", go: afterList };

// After the presses of the moment: every read ends, the kept buttons are pressed again, and the pick ended with one notice.
async function endsWithNothing(app, { pick }, kept, before, from) {
  await settled(app);
  await assertNothing(app, before, from, "after every read", { refused: true });
  await pressAll(app, kept);
  await settled(app);
  await assertNothing(app, before, from, "the kept buttons after every read", { refused: true });
  assert.equal(app.watch.pinned(), null, "no pick");
  assert.deepEqual(notices(app), pick ? [noticeOf(app)] : [], "the notice of the pick");
}

for (const { what, options } of SETUPS) {
  for (const { when, go } of [BEFORE, AFTER]) {
    test(`R8 trees/x, one of two worktrees, ${what}, is removed: its Stage and Unstage, ${when}, write nothing in main; then a new Stage with the pane in main works there`, async (t) => {
      const app = await openTwo(t, options), kept = await keptIcons(app);
      remove(app);
      const before = snapshot(app), from = app.calls.length, held = await go(app);
      await pressAll(app, kept);
      await assertNothing(app, before, from, "the kept buttons", { refused: true });
      // Before the list read nothing holds Changes: with the pane in trees/x it can show main's own rows by now.
      if (go === afterList) {
        await pressRedrawn(app);
        await assertNothing(app, before, from, "what is drawn", { refused: true });
      }
      held.release();
      await endsWithNothing(app, options, kept, before, from);
      focus(app.trees.main);
      await listRead(app);
      await shows(app, "main");
      await writesOnly(app, "stage", "main");
    });
  }

  // With a pick, a yes before the list read is a case of R2 in tests/worktrees-moves.test.js.
  for (const { when, go } of options.pick ? [AFTER] : [BEFORE, AFTER]) {
    for (const action of CARDS) {
      test(`R8 trees/x, one of two worktrees, ${what}, is removed with its ${action} card open: the kept yes, ${when}, writes nothing in main`, async (t) => {
        const app = await openTwo(t, options), yes = await lastNode(app, action);
        remove(app);
        const before = snapshot(app), from = app.calls.length, held = await go(app);
        press(app, yes);
        await assertNothing(app, before, from, "the kept yes", { refused: true });
        held.release();
        await endsWithNothing(app, options, [yes], before, from);
      });
    }
  }

  // With a pick and the pane in main these are the controls of R2 in tests/worktrees-moves.test.js.
  if (!options.pane) continue;
  // One after another: each action leaves the file so that the next one is offered.
  test(`R8 control: trees/x, one of two worktrees, ${what}, is still there: each press of these tests writes in it only`, async (t) => {
    const app = await openTwo(t, options);
    for (const { action, go, redraw } of [{ action: "stage", go: beforeList }, { action: "unstage", go: afterList },
      { action: "stage", go: afterList, redraw: true }, { action: "discard", go: afterList }, { action: "stash", go: afterList }]) {
      const kept = await lastNode(app, action), before = snapshot(app), from = app.calls.length, held = await go(app);
      const node = redraw ? await iconNow(app, action) : kept;
      assert.ok(node, `${action} is drawn`);
      press(app, node);
      await app.quiet();
      assertOnly(app, action, "linked", before, from);
      held.release();
      await settled(app);
    }
    assert.deepEqual(notices(app), [], "nothing was removed");
  });
}

// ---- R9: the focus moves to another repo with a single worktree ----

const goOther = (app) => focus(app.trees.other, { pane: "p2" });
const goBack = (app) => focus(app.trees.main);
async function otherShown(app) {
  await until(() => { const tree = app.render(); return rowsShown(tree).includes("only-other.txt") && branchShown(tree) === "elsewhere"; }, "the other repo");
  await app.quiet();
}

// `tag` of the first repo is shown. The other repo is in app.trees, so each snapshot has it. `seen`: the pane was there
// before, and its list was read.
async function withOther(t, { pick, tag }, { seen = true } = {}) {
  const app = await openTwo(t, { pick }), other = tempRepo({ files: { "start.txt": "start\n" }, commit: true });
  git(other, "branch", "-m", "elsewhere");
  fill(other, "other");
  app.roots.push(other);
  app.trees.other = other;
  if (seen) {
    goOther(app);
    await listRead(app);
    assert.deepEqual(app.watch.location(), { cwd: other, on: null, space: "s1" }, "the other repo is followed");
    await otherShown(app);
    goBack(app);
    await listRead(app);
    await shows(app, tag);
  }
  return app;
}

const SOURCES = [{ what: "main, followed", pick: false, tag: "main" }, { what: "trees/x, picked", pick: true, tag: "linked" }];
const TURNS = [
  { when: "in the turn of the move" },
  { when: "in the turn of the first move to that repo", seen: false },
  { when: "after a draw and a list read", read: true },
];

for (const source of SOURCES) {
  // The first move does not depend on the pick: one source is enough.
  for (const { when, seen, read } of TURNS.filter((turn) => turn.seen !== false || !source.pick)) {
    test(`R9 from ${source.what}, to a repo with one worktree, its Changes read held: Stage and Unstage of the old row, ${when}, write nothing; after the read a press works in the new repo only`, async (t) => {
      const app = await withOther(t, source, { seen }), kept = await keptIcons(app), before = snapshot(app), from = app.calls.length;
      const held = app.hold(isChangesRead);
      goOther(app);
      if (read) {
        app.render();
        await until(() => held.started > 0, "the held read of the new repo");
        await listRead(app);
      }
      await pressAll(app, kept);
      await assertNothing(app, before, from, "the kept buttons with the read held");
      await pressRedrawn(app);
      await assertNothing(app, before, from, "what is drawn with the read held");
      held.release();
      await listRead(app);
      await otherShown(app);
      await pressAll(app, kept);
      await assertNothing(app, before, from, "the kept buttons after the read");
      await writesOnly(app, "stage", "other");
      assert.deepEqual(notices(app), [], "nothing was removed");
    });
  }

  test(`R9 control: from ${source.what}, to a repo with one worktree and back in one turn, a Changes read held: Stage kept and Unstage drawn write in the old repo only`, async (t) => {
    const app = await withOther(t, source), kept = await lastNode(app, "stage"), held = app.hold(isChangesRead);
    goOther(app);
    goBack(app);
    await changesRead(app, app.trees[source.tag]);
    assert.ok(held.started > 0, "the Changes read is held");
    for (const action of ICONS) {
      const node = action === "stage" ? kept : await lastNode(app, action), before = snapshot(app), from = app.calls.length;
      press(app, node);
      await app.quiet();
      assertOnly(app, action, source.tag, before, from);
    }
    assert.deepEqual(state.toasts, [], "no notice");
  });
}
