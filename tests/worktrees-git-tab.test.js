// The Git tab on a worktree that was removed, and names that look like a git command (critical; rulings R16 and R17 of the
// spec). trees/x is nested in main: once its .git is gone its folder is a plain folder of main, and git answers main there.
// R16: the tab never shows or acts on main in place of x, with no Changes or list read in between. R17: a file, a branch or a
// stash message named `rev-parse` is refused there as any other. The real Notes class over real git, as
// tests/worktrees-guard.test.js; "nothing" is the exec log and the bytes, index, HEAD, refs and stash of every repo, the
// remote too. Written from the spec only.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findById, walk, put, git, reset, clean, NAME, NESTED, snapshot, isList, until, open, button, press, drawn, branchShown, shows, changesRead,
  iconNow, openCard, assertNothing, listRead, listed } from "./support/worktrees-kit.js";

beforeEach(reset);
after(clean);

const ACTIONS = ["stash", "branch", "fetch", "pull", "push", "pop"];
const ODD = "rev-parse";

// ---- The repo ----

// The remote of main and trees/x, a bare repo. It has a branch that Fetch brings and a commit of feature that Pull brings.
function addRemote(t, { main, linked }) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "herdsidian-worktrees-git-tab-"))), remote = join(folder, "remote.git");
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  git(folder, "init", "-q", "--bare", "-b", "main", remote);
  git(main, "remote", "add", "origin", remote);
  git(main, "push", "-q", "-u", "origin", "main");
  git(linked, "push", "-q", "-u", "origin", "feature");
  // A Fetch of a new git sets it when it is missing.
  git(main, "remote", "set-head", "origin", "main");
  git(remote, "branch", "news", "main");
  git(remote, "update-ref", "refs/heads/feature", git(remote, "commit-tree", "-p", "feature", "-m", "incoming", "feature^{tree}").trim());
  return remote;
}

// A file with three texts in HEAD, the index and the disk: a stage and an unstage each change the index.
function threeTexts(dir, path, tag) {
  put(dir, path, `${tag} base\n`);
  git(dir, "add", "--", path);
  git(dir, "commit", "-q", "-m", tag, "--only", "--", path);
  put(dir, path, `${tag} staged\n`);
  git(dir, "add", "--", path);
  put(dir, path, `${tag} staged\n${tag} disk\n`);
}

// trees/x is a plain folder of main, with its own changes. main is one commit ahead of its remote: Push has work there.
// Returns that commit, which no read of trees/x before this could see.
function remove(app, path = NAME) {
  const { main, linked } = app.trees;
  git(main, "worktree", "remove", "--force", linked);
  threeTexts(main, `${NESTED}/${path}`, "plain");
  assert.ok(!existsSync(join(linked, ".git")), "a plain folder");
  assert.equal(git(linked, "rev-parse", "--show-toplevel").trim(), main, "git answers main there");
  return git(main, "rev-parse", "HEAD").trim();
}

// ---- The sidebar ----

// trees/x shown: picked with the pane in main, or followed with the pane at its root.
async function openX(t, { pick = false } = {}) {
  const app = await open(t, { pane: pick ? "main" : "linked", nested: true }), { linked } = app.trees;
  threeTexts(linked, ODD, "odd");
  app.remote = addRemote(t, app.trees);
  await listed(app);
  if (pick) {
    press(app, button(app.render(), "worktree-toggle"));
    press(app, button(app.render(), `worktree-row-${linked}`));
  } else await changesRead(app, linked);
  await shows(app, "linked");
  await until(() => drawn(app, `change-${ODD}`), "the last files of trees/x");
  assert.equal(app.watch.pinned(), pick ? linked : null, "pinned()");
  button(app.render(), "git-act-fetch");
  return app;
}

// From here on no list read and no Changes read ends. One Changes command only: Changes reads once at a time, and a check that
// a write makes with the same command must not be held.
async function freeze(app) {
  let taken = false;
  const list = app.hold(isList);
  const changes = app.hold((_cmd, args) => !taken && args.includes("--show-toplevel") && !args.includes("--absolute-git-dir") && (taken = true));
  await changesRead(app, app.trees.linked);
  assert.equal(changes.started, 1, "the Changes read is held");
  return () => { changes.release(); list.release(); };
}

const refsOf = (dir) => Object.fromEntries(git(dir, "for-each-ref", "--format=%(refname) %(objectname)").split("\n").filter(Boolean).map((line) => line.split(" ")));
const withRefs = (app, trees) => ({ ...trees, refs: refsOf(app.trees.main), remote: refsOf(app.remote) });
const stateOf = (app) => withRefs(app, snapshot(app));
function mark(app) {
  const before = snapshot(app);
  return { before, state: withRefs(app, before), from: app.calls.length };
}
async function nothing(app, { before, state, from }, why) {
  await assertNothing(app, before, from, why, { refused: true });
  assert.deepEqual(refsOf(app.remote), state.remote, `${why}: no ref of the remote changed`);
}
const rootsOf = (writes) => writes.map(({ args }) => args[args.indexOf("-C") + 1]);

const enabled = (tree) => ACTIONS.map((action) => [action, findById(tree, `git-act-${action}`)]).filter(([, node]) => node?.onClick);
// What a person sees in the Git tab now: the branch, the commits (by hash) and the actions that can be pressed.
function look(app) {
  const tree = app.render(), rows = walk(tree).find((node) => node.kind === "vlist" && node.arg.id === "git-rows")?.arg;
  return { branch: branchShown(tree), commits: rows ? Array.from({ length: rows.count }, (_, i) => rows.key(i)) : [], on: enabled(tree).map(([action]) => action) };
}
function assertOff({ branch, commits, on }, plain, why) {
  assert.notEqual(branch, "main", `${why}: not main's branch`);
  assert.ok(!commits.includes(plain), `${why}: not main's history`);
  assert.deepEqual(on, [], `${why}: every action is off`);
}

const type = (app, text) => walk(findById(app.render(), "git-confirm-input")).find((node) => node.kind === "input").arg.set_value(text);
// The yes of the card of Branch or Stash, with the odd text in its input.
async function typedCard(app, action) {
  press(app, button(app.render(), `git-act-${action}`));
  await until(() => drawn(app, "git-confirm"), `the ${action} card`);
  type(app, ODD);
  await app.quiet();
  return button(app.render(), "git-confirm-yes");
}
// One action to its end, with its yes when a card opens.
async function pressAction(app, action, node) {
  press(app, node);
  await app.quiet();
  if (!findById(app.render(), "git-confirm-yes")?.onClick) return;
  if (action === "branch") type(app, "topic");
  press(app, button(app.render(), "git-confirm-yes"));
  await app.quiet();
}

// Git in neither section, as "Close below" does it, and then its tab chosen.
async function leaveAndShow(app) {
  press(app, button(app.render(), "sidebar-below-close"));
  assert.ok(!drawn(app, "tab-git"), "Git is not shown");
  await app.quiet();
  assert.equal(app.view.host.selectTab("git"), true);
  assert.ok(drawn(app, "tab-git"), "Git is shown");
  await app.quiet();
}

// ---- R16 ----

// `go`: what the person does first, after the removal. `card`: what is open before it.
const STEPS = [
  { what: "the yes of a Stash card open before", card: (app) => openCard(app, "stash"), go: async (app, yes) => { press(app, yes); await app.quiet(); } },
  { what: "a Fetch", go: async (app) => { press(app, button(app.render(), "git-act-fetch")); await app.quiet(); } },
  { what: "the tab left and shown again", go: leaveAndShow },
];
const PICKED = { what: "picked, with the pane in main", pick: true }, FOLLOWED = { what: "with no pick and the pane at its root", pick: false };
// `first`: the action pressed first on what is drawn; the others follow. A write in main ends the test, so each action is the
// first one somewhere.
const CASES = [
  { step: STEPS[0], first: "stash", place: PICKED },
  { step: STEPS[1], first: "branch", place: PICKED },
  { step: STEPS[2], first: "stash", place: PICKED },
  { step: STEPS[0], first: "push", place: FOLLOWED },
  { step: STEPS[1], first: "pull", place: FOLLOWED },
  { step: STEPS[2], first: "fetch", place: FOLLOWED },
];

for (const { step, first, place } of CASES) {
  test(`R16 trees/x, ${place.what}, is removed; ${step.what}, then each action drawn, ${first} first: the Git tab is off, does not show main and writes nothing`, async (t) => {
    const app = await openX(t, place), yes = await step.card?.(app), kept = enabled(app.render());
    const plain = remove(app), was = mark(app), release = await freeze(app);
    await step.go(app, yes);
    await nothing(app, was, step.what);
    const seen = look(app);
    for (const action of [first, ...ACTIONS.filter((other) => other !== first)]) {
      const node = findById(app.render(), `git-act-${action}`);
      if (!node?.onClick) continue;
      await pressAction(app, action, node);
      await nothing(app, was, `${action}, as drawn`);
    }
    assertOff(seen, plain, `after ${step.what}`);
    for (const [action, node] of kept) await pressAction(app, action, node);
    await nothing(app, was, "the actions kept from before");
    assertOff(look(app), plain, "after every press");

    // Once the reads end, the tab follows the pane: main is shown as itself, and it works.
    release();
    await listRead(app);
    await until(() => branchShown(app.render()) === "main", "main, after the reads");
    await app.quiet();
    if (yes) press(app, yes);
    await nothing(app, was, "after every read");
    assert.ok(look(app).on.includes("stash"), "the actions of main are on");
  });
}

for (const place of [PICKED, FOLLOWED]) {
  test(`R16 control: trees/x, ${place.what}, is still there: each press of these tests writes in it only`, async (t) => {
    const app = await openX(t, place), { linked } = app.trees, yes = await openCard(app, "stash"), was = mark(app), release = await freeze(app);
    press(app, yes);
    await app.quiet();
    const changed = stateOf(app);
    assert.deepEqual(Object.keys(changed.refs).filter((ref) => changed.refs[ref] !== was.state.refs[ref]), ["refs/stash"], "one stash");
    assert.deepEqual({ main: changed.main, third: changed.third }, { main: was.state.main, third: was.state.third }, "no other worktree changed");
    assert.equal(git(linked, "status", "--porcelain"), "", "the files of trees/x are in the stash");
    assert.deepEqual(rootsOf(app.writes(was.from)), [linked]);

    // `expect` gives what is different after it, from the state before it.
    const step = async (action, expect) => {
      const { state, from } = mark(app);
      assert.equal(look(app).branch, "feature", `before ${action}`);
      await pressAction(app, action, button(app.render(), `git-act-${action}`));
      assert.deepEqual(stateOf(app), { ...state, ...expect(state) }, `${action} did its work and no more`);
      assert.deepEqual(rootsOf(app.writes(from)), [linked], `${action} runs in trees/x`);
    };
    const incoming = refsOf(app.remote)["refs/heads/feature"];
    await step("fetch", ({ refs, remote }) => ({ refs: { ...refs, "refs/remotes/origin/news": remote["refs/heads/news"], "refs/remotes/origin/feature": incoming } }));
    await step("pull", ({ refs, linked: tree }) => ({ refs: { ...refs, "refs/heads/feature": incoming }, linked: { ...tree, commit: incoming } }));
    git(linked, "commit", "-q", "--allow-empty", "-m", "outgoing");
    await leaveAndShow(app);
    const outgoing = git(linked, "rev-parse", "HEAD").trim();
    await step("push", ({ refs, remote }) => ({ refs: { ...refs, "refs/remotes/origin/feature": outgoing }, remote: { ...remote, "refs/heads/feature": outgoing } }));
    await step("branch", ({ refs, linked: tree }) => ({ refs: { ...refs, "refs/heads/topic": outgoing }, linked: { ...tree, head: "refs/heads/topic" } }));
    assert.equal(look(app).branch, "topic");
    release();
  });
}

// ---- R17: a file ----

const keptIcon = async (app, action) => {
  const icon = await iconNow(app, action, ODD);
  assert.ok(icon, `${action} is offered on ${ODD}`);
  return icon;
};

for (const action of ["stage", "unstage"]) {
  test(`R17 trees/x, with no pick and the pane at its root, is removed: the kept ${action} of its file ${ODD}, now a file of main, writes nothing`, async (t) => {
    const app = await openX(t), kept = await keptIcon(app, action);
    remove(app, ODD);
    const was = mark(app), release = await freeze(app);
    press(app, kept);
    await nothing(app, was, "the kept button");
    const again = await iconNow(app, action, ODD);
    if (again) press(app, again);
    await nothing(app, was, "the button drawn");
    release();
    await listRead(app);
    press(app, kept);
    await nothing(app, was, "the kept button after every read");
  });
}

test(`R17 control: trees/x is still there: the kept stage and unstage of its file ${ODD} write in it only`, async (t) => {
  const app = await openX(t), { linked } = app.trees;
  for (const [action, text] of [["stage", "odd staged\nodd disk\n"], ["unstage", "odd base\n"]]) {
    const kept = await keptIcon(app, action), { state, from } = mark(app), release = await freeze(app);
    press(app, kept);
    await app.quiet();
    assert.equal(git(linked, "show", `:${ODD}`), text, `${action} did its work`);
    const index = state.linked.index.map((line) => (line.endsWith(`\t${ODD}`) ? stateOf(app).linked.index.find((now) => now.endsWith(`\t${ODD}`)) : line));
    assert.deepEqual(stateOf(app), { ...state, linked: { ...state.linked, index } }, `${action} changes nothing else`);
    assert.deepEqual(rootsOf(app.writes(from)), [linked]);
    release();
    app.render();
    await app.quiet();
  }
});

// ---- R17: the name of a branch and the message of a stash ----

// The yes was pressed with trees/x there, and the read of the remotes is the last one of its check that has not ended: main
// and trees/x give the same answer to it, so only a guard of the write itself can see a removal now.
async function inCheck(app, action) {
  const yes = await typedCard(app, action), from = app.calls.length, release = await freeze(app);
  const remotes = app.hold((_cmd, args) => args.at(-1) === "remote");
  press(app, yes);
  await until(() => remotes.started > 0, "the check of the yes");
  await app.quiet();
  assert.deepEqual(app.writes(from), [], "nothing is written before the check ends");
  return { end: async () => { remotes.release(); await app.quiet(); }, release };
}

// Any other text is refused at this moment.
for (const action of ["branch", "stash"]) {
  test(`R17 trees/x is removed during the check of a yes: ${action} with the text ${ODD} writes nothing in main`, async (t) => {
    const app = await openX(t), { end, release } = await inCheck(app, action);
    remove(app);
    const was = mark(app);
    await end();
    await nothing(app, was, "the yes");
    release();
    await listRead(app);
    await nothing(app, was, "after every read");
  });
}

test(`R17 control: trees/x is still there: a branch and a stash with the text ${ODD} are made in it only`, async (t) => {
  const app = await openX(t), { linked } = app.trees;
  const branch = await inCheck(app, "branch"), { state, from } = mark(app);
  await branch.end();
  assert.deepEqual(stateOf(app), { ...state, refs: { ...state.refs, [`refs/heads/${ODD}`]: state.linked.commit }, linked: { ...state.linked, head: `refs/heads/${ODD}` } });
  assert.deepEqual(rootsOf(app.writes(from)), [linked]);
  branch.release();
  app.render();
  await app.quiet();

  const stash = await inCheck(app, "stash"), was = mark(app);
  await stash.end();
  assert.equal(git(linked, "stash", "list", "--format=%gs").trim(), `On ${ODD}: ${ODD}`);
  assert.equal(git(linked, "status", "--porcelain"), "", "the files of trees/x are in the stash");
  const now = stateOf(app);
  assert.deepEqual({ main: now.main, third: now.third, remote: now.remote }, { main: was.state.main, third: was.state.third, remote: was.state.remote });
  assert.deepEqual(rootsOf(app.writes(was.from)), [linked]);
  stash.release();
});
