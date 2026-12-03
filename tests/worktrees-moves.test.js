// The worktree pick while the pane, the disk or git moves under it (critical; rulings R1 to R4 of the spec). R1: a pick
// survives a move of the focused pane to a folder never seen. R2: a removed worktree whose folder is a plain folder of main
// again sends nothing to main. R3: the pin of a removed worktree ends, also when it was locked or held the pane. R4: after a
// focus move between two worktrees the old rows write nothing. The real Notes class over real git; "nothing ran" is the exec
// log after the last command ended and the bytes, index and HEAD of every worktree. Written from the spec only.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { state, findById, rowsShown, branchShown, tempRepo, put, git, reset, clean, NAME, NESTED, fill, treeState, snapshot, isList, readIn, until, focus,
  open, button, press, drawn, shows, neverLeaves, changesRead, CARDS, iconNow, rowIcon, openCard, lastNode, pressDrawn, writesOnly, assertOnly,
  assertNothing, listRead, listed, picked, assertPicked, notices, noticeOf } from "./support/worktrees-kit.js";

beforeEach(reset);
after(clean);

const FAILS = [{ what: "rejects", how: "reject" }, { what: "exits 128", how: "128" }];

// ---- R1: a pick survives any move of the focused pane inside the same repo ----

// The pane was only in main's root, so no list read ever saw these folders.
const MOVES = [
  { how: "cd src in the pane of main", go: (app) => focus(join(app.trees.main, "src")) },
  { how: "another pane, in a folder of main", go: (app) => focus(join(app.trees.main, "docs"), { pane: "p2" }) },
  { how: "another pane, in a folder of the third worktree", go: (app) => focus(join(app.trees.third, "src"), { pane: "p2" }) },
];

for (const { how, go } of MOVES) {
  test(`R1 ${how}, with no list read: the pick holds in the same turn and the bar is drawn`, async (t) => {
    const app = await picked(t), list = app.hold(isList);
    go(app);
    assertPicked(app);
    const tree = app.render();
    assert.ok(findById(tree, "worktree-bar"), "the bar is drawn");
    assert.ok(findById(tree, "worktree-follow"), "the bar shows the pick");
    assertPicked(app);
    // The list read ends later and changes nothing.
    list.release();
    await listed(app);
    assertPicked(app);
    assert.ok(drawn(app, "worktree-bar"), "the bar is still drawn");
    await shows(app, "linked");
    assert.deepEqual(state.toasts, []);
  });

  test(`R1 ${how}, with no list read: no draw shows another worktree`, async (t) => {
    const app = await picked(t);
    app.hold(isList);
    go(app);
    await neverLeaves(app, "linked");
    await shows(app, "linked");
  });

  for (const action of ["stage", "discard"]) {
    test(`R1 ${how}, with no list read: a new ${action} writes in linked only`, async (t) => {
      const app = await picked(t);
      app.hold(isList);
      go(app);
      app.render();
      await app.quiet();
      await writesOnly(app, action, "linked");
    });
  }

  // The row is of the worktree shown, before and after the move: the press is good.
  test(`R1 ${how}, with no list read: a kept Stage of linked, pressed in the same turn, writes in linked only`, async (t) => {
    const app = await picked(t), kept = await rowIcon(app, "stage"), before = snapshot(app), from = app.calls.length;
    app.hold(isList);
    go(app);
    press(app, kept);
    await app.quiet();
    assertOnly(app, "stage", "linked", before, from);
  });

  test(`R1 ${how}, with no list read: the open Discard card of linked stays, and its yes writes there only`, async (t) => {
    const app = await picked(t);
    await openCard(app, "discard");
    const before = snapshot(app), from = app.calls.length;
    app.hold(isList);
    go(app);
    assert.ok(drawn(app, "changes-confirm"), "the card is drawn in the same turn");
    for (let i = 0; i < 3; i++) { await app.quiet(); assert.ok(drawn(app, "changes-confirm"), "the card stays"); }
    press(app, button(app.render(), "changes-confirm-yes"));
    await app.quiet();
    assertOnly(app, "discard", "linked", before, from);
  });

  test(`R1 ${how}, with no list read: the yes of the Discard card of linked, pressed in the same turn, writes there only`, async (t) => {
    const app = await picked(t), yes = await openCard(app, "discard"), before = snapshot(app), from = app.calls.length;
    app.hold(isList);
    go(app);
    press(app, yes);
    await app.quiet();
    assertOnly(app, "discard", "linked", before, from);
  });

  for (const fail of FAILS) {
    test(`R1 ${how}, and the next list read ${fail.what}: the pick holds and a Stage writes in linked only`, async (t) => {
      const app = await picked(t), mend = app.fail(isList, fail.how);
      go(app);
      for (let i = 0; i < 2; i++) {
        await listRead(app);
        assertPicked(app);
        assert.ok(drawn(app, "worktree-bar"), "the bar is drawn");
      }
      await shows(app, "linked");
      await writesOnly(app, "stage", "linked");
      assert.deepEqual(notices(app), [], "nothing was removed");
      mend();
      await listed(app);
      assertPicked(app);
    });
  }
}

test("R1 cd src, then Follow with no list read ends the pick, and a Stage writes in main only", async (t) => {
  const app = await picked(t);
  app.hold(isList);
  focus(join(app.trees.main, "src"));
  press(app, button(app.render(), "worktree-follow"));
  assert.equal(app.watch.pinned(), null);
  assert.deepEqual(app.watch.location(), { cwd: join(app.trees.main, "src"), on: null, space: "s1" });
  await shows(app, "main");
  await writesOnly(app, "stage", "main");
});

test("R1 control: with no pick, cd src with no list read keeps main, and a Stage writes there only", async (t) => {
  const app = await open(t);
  await listed(app);
  app.hold(isList);
  focus(join(app.trees.main, "src"));
  assert.equal(app.watch.pinned(), null);
  assert.deepEqual(app.watch.location(), { cwd: join(app.trees.main, "src"), on: null, space: "s1" });
  await shows(app, "main");
  await writesOnly(app, "stage", "main");
});

// The other repo, with one or two worktrees: its list read replaces what the watch knew last.
for (const count of [1, 2]) {
  test(`R1 from another repo (worktrees: ${count}) back into a folder of the first repo never seen, with no list read: the pick is used again in the same turn`, async (t) => {
    const app = await picked(t), other = tempRepo({ files: { "start.txt": "start\n" }, commit: true });
    app.roots.push(other);
    // A branch name of its own: the old Git tab may still be drawn for a moment after the move back.
    git(other, "branch", "-m", "elsewhere");
    fill(other, "other");
    if (count === 2) {
      const second = `${other}-second`;
      t.after(() => rmSync(second, { recursive: true, force: true }));
      git(other, "worktree", "add", "-q", "-b", "second", second);
    }
    focus(other);
    await listRead(app);
    // D2: the other repo is followed.
    assert.equal(app.watch.pinned(), null);
    assert.deepEqual(app.watch.location(), { cwd: other, on: null, space: "s1" });
    await until(() => rowsShown(app.render()).includes("only-other.txt"), "Changes on the other repo");
    await app.quiet();

    const list = app.hold(isList), otherWas = treeState(other);
    focus(join(app.trees.main, "src"));
    assertPicked(app);
    await neverLeaves(app, "linked");
    await shows(app, "linked");
    await writesOnly(app, "stage", "linked");
    assert.deepEqual(treeState(other), otherWas, "no byte changed in the other repo");
    list.release();
    await listed(app);
    assertPicked(app);
    assert.ok(drawn(app, "worktree-bar"), "the bar is drawn");
  });
}

test("R1 control: a folder that only looks like one of the repo does not get the pick: a sibling with main's name as prefix, and the same path on another machine", async (t) => {
  const app = await picked(t), sibling = `${app.trees.main}-old/src`, src = join(app.trees.main, "src");
  focus(sibling);
  assert.equal(app.watch.pinned(), null);
  assert.deepEqual(app.watch.location(), { cwd: sibling, on: null, space: "s1" });
  focus(src, { on: "box" });
  assert.equal(app.watch.pinned(), null);
  assert.deepEqual(app.watch.location(), { cwd: src, on: "box", space: "s1" });
  focus(app.trees.main);
  assertPicked(app);
});

test("R1 control: another repo inside a folder of main is followed once its list is read", async (t) => {
  const app = await picked(t), lib = join(app.trees.main, "vendor/lib");
  put(lib, "lib.txt", "lib\n");
  git(lib, "init", "-q", "-b", "main");
  git(lib, "add", "-A");
  git(lib, "commit", "-q", "-m", "lib");
  focus(lib);
  await listRead(app);
  assert.equal(app.watch.pinned(), null);
  assert.deepEqual(app.watch.location(), { cwd: lib, on: null, space: "s1" });
  focus(app.trees.main);
  assertPicked(app);
});

// ---- R2: the picked worktree, inside main, is removed and its folder is a plain folder of main now ----

const INNER = `${NESTED}/${NAME}`;

// `tracked`: main has the file in HEAD, the index and the disk, three texts, so each action on it would change a byte.
// Untracked is the plain case: only an `add` finds it.
function replace(app, { tracked }) {
  const { main, linked } = app.trees;
  rmSync(linked, { recursive: true });
  put(main, INNER, "plain base\n");
  if (tracked) {
    git(main, "add", "--", INNER);
    git(main, "commit", "-q", "-m", "plain", "--only", "--", INNER);
    put(main, INNER, "plain staged\n");
    git(main, "add", "--", INNER);
    put(main, INNER, "plain staged\nplain disk\n");
  }
  assert.ok(!existsSync(join(linked, ".git")), "a plain folder");
  assert.equal(git(linked, "rev-parse", "--show-toplevel").trim(), main, "git answers main there");
}

const LOCKS = [{ what: "", locked: false }, { what: "locked ", locked: true }];
const KEPT = [...["stage", "unstage", "discard", "stash"].map((action) => ({ action, tracked: true })), { action: "stage", tracked: false }];

for (const { what, locked } of LOCKS) {
  for (const { action, tracked } of KEPT) {
    const now = `${what}nested worktree is a plain folder of main, its ${NAME} ${tracked ? "tracked by main" : "untracked"}`;

    test(`R2 the picked ${now}: a kept ${action}, before any read, writes nothing in main`, async (t) => {
      const app = await picked(t, { nested: true, locked }), kept = await lastNode(app, action);
      app.hold(isList);
      replace(app, { tracked });
      const before = snapshot(app), from = app.calls.length;
      press(app, kept);
      await assertNothing(app, before, from, "the kept button", { refused: true });
      // The read that a refused press may start ends with main unchanged too.
      app.render();
      await assertNothing(app, before, from, "after the next draw", { refused: true });
    });

    test(`R2 the picked ${now}: after a Changes read, a kept ${action} and any ${action} drawn write nothing in main`, async (t) => {
      const app = await picked(t, { nested: true, locked }), kept = await lastNode(app, action);
      app.hold(isList);
      replace(app, { tracked });
      const before = snapshot(app), from = app.calls.length;
      await changesRead(app, app.trees.linked);
      press(app, kept);
      await assertNothing(app, before, from, "the kept button", { refused: true });
      await pressDrawn(app, action, [NAME, INNER]);
      await assertNothing(app, before, from, "what is drawn", { refused: true });
    });
  }

  for (const tracked of [true, false]) {
    test(`R2 the picked ${what}nested worktree is a plain folder of main, its ${NAME} ${tracked ? "tracked by main" : "untracked"}: after a Changes read no row and no branch of main is shown`, async (t) => {
      const app = await picked(t, { nested: true, locked });
      app.hold(isList);
      replace(app, { tracked });
      await changesRead(app, app.trees.linked);
      for (let i = 0; i < 3; i++) {
        const tree = app.render();
        assert.deepEqual(rowsShown(tree), [], "Changes has no row");
        assert.notEqual(branchShown(tree), "main", "Git does not show main");
        await app.quiet();
      }
    });
  }

  for (const action of ["stage", "unstage", "discard", "stash"]) {
    test(`R2 control: the picked ${what}nested worktree is still there after a Changes read: its rows stay, and ${action} writes in it only`, async (t) => {
      const app = await picked(t, { nested: true, locked });
      app.hold(isList);
      await changesRead(app, app.trees.linked);
      await shows(app, "linked");
      await writesOnly(app, action, "linked");
    });
  }
}

// ---- R3: the pin of a removed worktree ends, with one notice ----

const plainDelete = (app) => rmSync(app.trees.linked, { recursive: true });
const gitRemove = (app) => git(app.trees.main, "worktree", "remove", "--force", "--force", app.trees.linked);
const IN_LINKED = { pane: "linked", sub: "src" };
const GONE = [
  { what: "locked, its folder deleted, with the pane in main", options: { locked: true }, remove: plainDelete },
  { what: "locked, removed by git, with the pane in main", options: { locked: true }, remove: gitRemove },
  { what: "its folder deleted, with the pane inside it", options: IN_LINKED, remove: plainDelete },
  { what: "removed by git, with the pane inside it", options: IN_LINKED, remove: gitRemove },
  { what: "locked, its folder deleted, with the pane inside it", options: { ...IN_LINKED, locked: true }, remove: plainDelete },
  { what: "nested in main, its folder deleted, with the pane inside it", options: { ...IN_LINKED, nested: true }, remove: plainDelete },
  { what: "nested in main and a plain folder again, with the pane in main", options: { nested: true }, remove: (app) => replace(app, { tracked: false }) },
  { what: "nested in main, locked and a plain folder again, with the pane in main", options: { nested: true, locked: true }, remove: (app) => replace(app, { tracked: false }) },
];

for (const { what, options, remove } of GONE) {
  test(`R3 the picked worktree is gone (${what}): one refresh ends the pin with exactly one notice, and a kept Stage writes nothing`, async (t) => {
    const app = await picked(t, options), kept = await rowIcon(app, "stage");
    const cwd = join(app.trees[options.pane ?? "main"], options.sub ?? "");
    remove(app);
    const before = snapshot(app), from = app.calls.length;
    await listRead(app);
    assert.equal(app.watch.pinned(), null, "the pin ended");
    assert.deepEqual(app.watch.location(), { cwd, on: null, space: "s1" }, "the pane's folder");
    assert.deepEqual(notices(app), [noticeOf(app)]);
    press(app, kept);
    await assertNothing(app, before, from, "the kept Stage", { refused: true });
    for (let i = 0; i < 2; i++) { app.render(); await app.quiet(); await listRead(app); }
    assert.equal(app.watch.pinned(), null);
    assert.deepEqual(notices(app), [noticeOf(app)], "later reads say nothing more");
    // Control: with the pane in main a new press works there.
    focus(app.trees.main);
    await listRead(app);
    await shows(app, "main");
    await writesOnly(app, "stage", "main");
    assert.deepEqual(notices(app), [noticeOf(app)], "a move of the pane says nothing more");
  });
}

for (const { where, options } of [{ where: "main", options: { locked: true } }, { where: "the worktree itself", options: { ...IN_LINKED, locked: true } }]) {
  test(`R3 control: a locked worktree still on disk keeps the pin, with the pane in ${where}`, async (t) => {
    const app = await picked(t, options);
    for (let i = 0; i < 2; i++) { await listRead(app); app.render(); await app.quiet(); assertPicked(app); }
    assert.deepEqual(state.toasts, []);
    await writesOnly(app, "stage", "linked");
  });

  for (const fail of FAILS) {
    test(`R3 control: a list read that ${fail.what} is not a removal: a locked worktree on disk keeps the pin, with the pane in ${where}`, async (t) => {
      const app = await picked(t, options), mend = app.fail(isList, fail.how);
      for (let i = 0; i < 2; i++) { await listRead(app); assertPicked(app); }
      mend();
      await listed(app);
      assertPicked(app);
      assert.deepEqual(notices(app), []);
    });
  }

  test(`R3 control: git reads in a locked worktree that do not run are not a removal: it keeps the pin, with the pane in ${where}`, async (t) => {
    const app = await picked(t, options), mend = app.fail((_cmd, args) => args.includes(app.trees.linked), "reject");
    await listRead(app);
    assertPicked(app);
    mend();
    await listed(app);
    assertPicked(app);
    assert.deepEqual(notices(app), []);
  });
}

// ---- R4: no pick, and the focus moves from a pane in one worktree to a pane in another ----

const WAYS = [{ from: "main", to: "linked" }, { from: "linked", to: "main" }];
const PANE = { main: "p1", linked: "p2" };
const goTo = (app, tag) => focus(app.trees[tag], { pane: PANE[tag] });

// The pane was in both worktrees, each with a list read; it is in `from` now.
async function bothKnown(t, { from, to }) {
  const app = await open(t);
  for (const tag of [to, from]) {
    goTo(app, tag);
    await listed(app);
    await shows(app, tag);
  }
  assert.equal(app.watch.pinned(), null, "no pick");
  return app;
}

const PRESSES = [
  { when: "kept and pressed in the turn of the move", node: async (app, action, kept) => kept },
  { when: "kept and pressed after a draw", drawFirst: true, node: async (app, action, kept) => kept },
  { when: "drawn after the move, if it is", drawFirst: true, node: (app, action) => iconNow(app, action) },
];

for (const way of WAYS) {
  for (const action of ["stage", "unstage"]) {
    for (const { when, drawFirst, node } of PRESSES) {
      test(`R4 from a pane in ${way.from} to one in ${way.to}, its Changes read held: the ${action} of the ${way.from} row, ${when}, writes nothing; after the read a press works in ${way.to} only`, async (t) => {
        const app = await bothKnown(t, way), kept = await rowIcon(app, action), before = snapshot(app), from = app.calls.length;
        const held = app.hold(readIn(app.trees[way.to]));
        goTo(app, way.to);
        if (drawFirst) {
          app.render();
          await until(() => held.started > 0, "the held read of the new worktree");
          await app.quiet();
          press(app, (await node(app, action, kept)) ?? { onClick() {} });
        } else press(app, kept);
        await assertNothing(app, before, from, "with the read held");
        held.release();
        await shows(app, way.to);
        await assertNothing(app, before, from, "after the read");
        press(app, kept);
        await assertNothing(app, before, from, "the old button again");
        await writesOnly(app, action, way.to);
      });
    }

    test(`R4 control: from a pane in ${way.from} to one in ${way.to} and back in one turn: the kept ${action} of ${way.from} writes there only`, async (t) => {
      const app = await bothKnown(t, way), kept = await rowIcon(app, action), before = snapshot(app), from = app.calls.length;
      goTo(app, way.to);
      goTo(app, way.from);
      press(app, kept);
      await app.quiet();
      assertOnly(app, action, way.from, before, from);
    });

    test(`R4 control: no move, with a new Changes read of ${way.from} held: the kept ${action} writes there only`, async (t) => {
      const app = await bothKnown(t, way), kept = await rowIcon(app, action), before = snapshot(app), from = app.calls.length;
      const held = app.hold(readIn(app.trees[way.from])), read = changesRead(app, app.trees[way.from]);
      await until(() => held.started > 0, "the held read");
      press(app, kept);
      held.release();
      await read;
      assertOnly(app, action, way.from, before, from);
    });
  }
}

for (const action of CARDS) {
  test(`R4 a ${action} card of main open, and the focus moves to a pane in linked: its kept yes writes nothing`, async (t) => {
    const app = await bothKnown(t, WAYS[0]), yes = await openCard(app, action), before = snapshot(app), from = app.calls.length;
    const held = app.hold(readIn(app.trees.linked));
    goTo(app, "linked");
    press(app, yes);
    await assertNothing(app, before, from, "with the read held");
    held.release();
    await shows(app, "linked");
    await assertNothing(app, before, from, "after the read");
    await writesOnly(app, action, "linked");
  });
}
