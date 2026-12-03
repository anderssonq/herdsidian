// A pick whose folder does not change, so nothing tells the tabs to leave what they show (critical; rulings R19 and R20 of the
// spec). R19: one path is picked on this machine and on another one, and the focus moves between them. R20: trees/x lost its
// .git, Changes and Git already show main for its folder, and then trees/x is picked. The real Notes class over real git, as
// tests/worktrees-git-tab.test.js; "nothing" is the exec log and the bytes, index, HEAD and refs. Written from the spec only.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state, world, walk, findById, put, git, reset, clean, NESTED, snapshot, isList, until, open, button, press, drawn, branchShown, shows,
  changesRead, iconNow, lastNode, openCard, writesOnly, assertOnly, assertNothing, listRead, listed, notices, noticeOf } from "./support/worktrees-kit.js";

beforeEach(reset);
after(clean);

// Picks trees/x by its row in the list.
async function pickX(app) {
  const id = `worktree-row-${app.trees.linked}`;
  press(app, button(app.render(), "worktree-toggle"));
  await until(() => drawn(app, id), id);
  const row = button(app.render(), id);
  return () => {
    press(app, row);
    assert.equal(app.watch.pinned(), app.trees.linked, "trees/x is picked");
  };
}

// The first command of a Changes read. The list read and the Git tab ask for the git dir too.
const isChangesRead = (args) => args.includes("--show-toplevel") && !args.includes("--absolute-git-dir");

// ---- R19: the same path picked on two machines ----

const BOX = "box", HERE = null;
const ICONS = ["stage", "unstage"];

// The active space is the one on `machine`; its pane is in the main checkout, at the same path on both.
function go(app, machine) {
  world.spaces = world.spaces.map((space) => ({ ...space, active: space.machine === machine }));
  const space = world.spaces.find(({ active }) => active).id, { pane } = world.panes.find((p) => p.space === space);
  world.focused = { ...world.focused, space, pane, terminal: `term-${pane}`, cwd: app.trees.main };
}

// The move, one list read and one Changes read there, to their ends. The rows look the same on both machines, so the log says
// which one was read.
async function arrive(app, machine) {
  const from = app.calls.length;
  go(app, machine);
  await listRead(app);
  await until(() => app.render() && app.calls.slice(from).some(({ args, opts }) => isChangesRead(args) && opts.machine === machine), "a Changes read there");
  await app.quiet();
  app.render();
  await app.quiet();
}

// Two spaces, trees/x picked in each, and the local one shown. The kit has no other machine: "box" answers from the same git,
// and the log has the machine of each command as opts.machine.
async function openBoth(t) {
  const app = await open(t, { nested: true }), kitExec = state.exec;
  state.exec = (cmd, args, opts = {}) => kitExec(cmd, args, { ...opts, on: undefined, machine: opts.on ?? HERE });
  world.spaces = [...world.spaces, { id: "s2", name: "beta", active: false, folder: app.trees.main, machine: BOX, tabs: [] }];
  world.panes = [...world.panes, { space: "s2", tab: "t1", pane: "p2", cwd: app.trees.main }];
  await listed(app);
  (await pickX(app))();
  await shows(app, "linked");
  await arrive(app, BOX);
  await shows(app, "main");
  (await pickX(app))();
  await shows(app, "linked");
  await arrive(app, HERE);
  await shows(app, "linked");
  assert.deepEqual(app.watch.location(), { cwd: app.trees.linked, on: HERE, space: "s1" }, "the local trees/x is shown");
  return app;
}

const machinesOf = (app, from) => [...new Set(app.writes(from).map(({ opts }) => opts.machine))];

// One Changes command only: a check that a write makes with the same command must not be held.
function holdBox(app) {
  let taken = false;
  return app.hold((_cmd, args, opts) => !taken && opts.machine === BOX && isChangesRead(args) && (taken = true));
}

// What is pressed first; the others follow. A write ends the test, so each kind is the first one somewhere.
for (const { first, actions } of [{ first: "kept", actions: ICONS }, { first: "drawn", actions: [...ICONS].reverse() }]) {
  test(`R19 trees/x is picked here and on ${BOX}, and the focus moves to ${BOX} with its Changes read held: ${actions.join(" and ")} of the local row, ${first} first, write nothing on any machine; after the read a Stage runs on ${BOX} only`, async (t) => {
    const app = await openBoth(t), kept = {};
    for (const action of actions) kept[action] = await lastNode(app, action);
    const before = snapshot(app), from = app.calls.length, held = holdBox(app);
    const pressKept = async (why) => {
      for (const action of actions) {
        press(app, kept[action]);
        await assertNothing(app, before, from, `${action}, kept, ${why}`);
      }
    };
    go(app, BOX);
    assert.deepEqual(app.watch.location(), { cwd: app.trees.linked, on: BOX, space: "s2" }, `trees/x of ${BOX} is picked`);
    if (first === "kept") await pressKept("in the turn of the move");
    app.render();
    await until(() => held.started > 0, "the held Changes read");
    for (const action of actions) {
      const node = await iconNow(app, action);
      if (node) press(app, node);
      await assertNothing(app, before, from, `${action}, as drawn with the read held`);
    }
    if (first === "drawn") await pressKept("with the read held");

    held.release();
    await app.quiet();
    await shows(app, "linked");
    await pressKept("after the read");
    await writesOnly(app, "stage", "linked");
    assert.deepEqual(machinesOf(app, from), [BOX], `the new Stage runs on ${BOX} only`);
  });
}

test(`R19 control: trees/x is picked here and on ${BOX}, and the focus goes to ${BOX} and back in one turn: the kept Stage runs here only`, async (t) => {
  const app = await openBoth(t), kept = await lastNode(app, "stage"), before = snapshot(app), from = app.calls.length;
  go(app, BOX);
  go(app, HERE);
  press(app, kept);
  await app.quiet();
  assertOnly(app, "stage", "linked", before, from);
  assert.deepEqual(machinesOf(app, from), [HERE]);
});

// ---- R20: trees/x is picked after a Changes read that answered main for its folder ----

const ACTIONS = ["stash", "branch", "fetch", "pull", "push", "pop"];
const refsOf = (dir) => git(dir, "for-each-ref", "--format=%(refname) %(objectname)").split("\n").filter(Boolean);

// The pane at the root of trees/x, no pick, and the three worktrees listed. The remote has a branch that a Fetch brings.
async function openX(t) {
  const app = await open(t, { pane: "linked", nested: true }), { main } = app.trees;
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "herdsidian-worktrees-last-")));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  app.remote = join(folder, "remote.git");
  git(folder, "init", "-q", "--bare", "-b", "main", app.remote);
  git(main, "remote", "add", "origin", app.remote);
  git(main, "push", "-q", "-u", "origin", "main");
  // A Fetch of a new git sets it when it is missing.
  git(main, "remote", "set-head", "origin", "main");
  git(app.remote, "branch", "news", "main");
  await listed(app);
  assert.equal(app.watch.pinned(), null, "no pick");
  return app;
}

// trees/x is a plain folder of main, with one clean file. main is one commit ahead of its remote: Push has work there.
function remove({ trees: { main, linked } }) {
  git(main, "worktree", "remove", "--force", linked);
  put(main, `${NESTED}/plain.txt`, "plain\n");
  git(main, "add", "--", `${NESTED}/plain.txt`);
  git(main, "commit", "-q", "-m", "plain", "--only", "--", `${NESTED}/plain.txt`);
  assert.ok(!existsSync(join(linked, ".git")), "a plain folder");
  assert.equal(git(linked, "rev-parse", "--show-toplevel").trim(), main, "git answers main there");
}

// A list read is held, and after it one Changes read of the folder of trees/x runs to its end: `tag` is what git answers.
async function readUnderHeldList(app, tag) {
  const list = app.hold(isList);
  app.watch.refresh(app.cx);
  await until(() => list.started > 0, "the held list read");
  await changesRead(app, app.trees.linked);
  await shows(app, tag);
  assert.equal(app.watch.pinned(), null, "still no pick");
  return list;
}

const enabled = (app) => {
  const tree = app.render();
  return ACTIONS.map((action) => ({ action, node: findById(tree, `git-act-${action}`) })).filter(({ node }) => node?.onClick);
};

// One action to its end, with its yes when a card opens.
async function pressAction(app, { action, node }) {
  press(app, node);
  await app.quiet();
  if (!findById(app.render(), "git-confirm-yes")?.onClick) return;
  if (action === "branch") walk(findById(app.render(), "git-confirm-input")).find(({ kind }) => kind === "input").arg.set_value("topic");
  press(app, button(app.render(), "git-confirm-yes"));
  await app.quiet();
}

const CASES = [
  { what: "Stash and its yes, as drawn, first", first: "stash" },
  // Fetch has no card: it runs in the turn of its press.
  { what: "the Fetch of main, kept and pressed in the turn of the pick, then Branch and its yes, as drawn", inTurn: "fetch", first: "branch" },
  { what: "the yes of a Stash card of main, kept and pressed in the turn of the pick", inTurn: "yes", first: "stash" },
];

for (const { what, first, inTurn } of CASES) {
  test(`R20 trees/x was removed, Changes and Git show main for its folder, and then trees/x is picked, the list read held: ${what}, then all the rest, write nothing in main; after the list read a new Stash works there`, async (t) => {
    const app = await openX(t);
    remove(app);
    const list = await readUnderHeldList(app, "main"), kept = enabled(app);
    for (const action of ["stash", "branch", "fetch", "push"]) assert.ok(kept.some((k) => k.action === action), `${action} of main was on`);
    const yes = inTurn === "yes" ? await openCard(app, "stash") : null, pick = await pickX(app);
    const before = snapshot(app), remote = refsOf(app.remote), from = app.calls.length;
    const nothing = async (why) => {
      await assertNothing(app, before, from, why, { refused: true });
      assert.deepEqual(refsOf(app.remote), remote, `${why}: no ref of the remote changed`);
    };

    pick();
    if (inTurn) press(app, yes ?? kept.find(({ action }) => action === inTurn).node);
    await nothing(`the pick${inTurn ? `, and the kept ${inTurn}` : ""}`);
    const branch = branchShown(app.render()), on = enabled(app).map(({ action }) => action);
    for (const action of [first, ...ACTIONS.filter((other) => other !== first)]) {
      const node = findById(app.render(), `git-act-${action}`);
      if (!node?.onClick) continue;
      await pressAction(app, { action, node });
      await nothing(`${action}, as drawn`);
    }
    for (const one of kept) await pressAction(app, one);
    await nothing("the actions kept from before the pick");
    assert.notEqual(branch, "main", "the Git tab does not show main while trees/x is picked");
    assert.deepEqual(on, [], "every action is off");
    assert.equal(app.watch.pinned(), app.trees.linked, "the pick holds until the list read");

    list.release();
    await until(() => app.watch.pinned() === null, "the end of the pick");
    await app.quiet();
    await shows(app, "main");
    if (yes) press(app, yes);
    await nothing("after every read");
    assert.deepEqual(notices(app), [noticeOf(app)], "one notice");
    await writesOnly(app, "stash", "main");
  });
}

test("R20 control: trees/x is still there: the same steps write in it only", async (t) => {
  const app = await openX(t), { linked } = app.trees, list = await readUnderHeldList(app, "linked"), kept = enabled(app);
  (await pickX(app))();
  await shows(app, "linked");
  await writesOnly(app, "stash", "linked");

  // `one`: a drawn or a kept button. The state after it is the one before it with `change`, and one more ref.
  const step = async (one, ref, change = {}) => {
    const before = snapshot(app), refs = refsOf(linked), from = app.calls.length;
    await pressAction(app, one);
    const { refs: _refs, ...now } = snapshot(app), { refs: _was, ...was } = before;
    assert.deepEqual(now, { ...was, linked: { ...was.linked, ...change } }, `${one.action} changes no other worktree`);
    assert.deepEqual(refsOf(linked).filter((line) => !refs.includes(line)), [ref], `${one.action} did its work`);
    assert.deepEqual(app.writes(from).map(({ args }) => args[args.indexOf("-C") + 1]), [linked], `${one.action} runs in trees/x`);
  };
  await step(kept.find(({ action }) => action === "fetch"), `refs/remotes/origin/news ${git(app.remote, "rev-parse", "news").trim()}`);
  await step(enabled(app).find(({ action }) => action === "branch"), `refs/heads/topic ${git(linked, "rev-parse", "HEAD").trim()}`, { head: "refs/heads/topic" });
  list.release();
  await app.quiet();
  assert.equal(app.watch.pinned(), linked, "the pick holds after the list read");
  assert.deepEqual(notices(app), [], "nothing was removed");
});
