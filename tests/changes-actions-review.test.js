// The Changes actions after the review (critical): a double click never confirms a card (M1); the yes button of an open
// card is drawn disabled while another write or re-check holds the shared lock (AC26); a failed Discard is told once when
// the focus moves before the new repo's read is applied (AC28); the open diff knows an operation that began while the tab
// was hidden (AC30); a row action never reaches another repo, and two rows of one path keep their own state.
// "Nothing ran" is read from the exec log after settle(). Every such test has a control where the same steps do run.
import { fakeChanges, mountBoth, fakeOps, FULL, HEAD, state, reset, settle, deferred, focusRepo, findById, walk, texts, has,
  tempRepo, put, git, filesOf, realIo, fakeTrash, cleanTemps } from "./support/changes-actions-kit.js";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";

beforeEach(() => { reset(); state.toasts = []; });
after(cleanTemps);

const ROOT = "/work/repo", OTHER = "/work/other";

// The plan's binding arrays (`### The exact argument arrays`).
const G = (root) => ["-C", root, "--literal-pathspecs"];
const S1 = (path, root = ROOT) => [...G(root), "add", "--", path];
const U1 = (path, root = ROOT) => [...G(root), "restore", "--source=HEAD", "--staged", "--", path];
const W1 = (path, root = ROOT) => [...G(root), "restore", "--worktree", "--", path];

const COMMITS = [{ hash: HEAD, parents: [], author: "Ann Lee", email: "ann@example.com", at: 1700000000000, subject: "first" }];
// Every Git action is enabled: an upstream, 2 commits ahead, a stash.
const GIT_REPO = { commits: COMMITS, upstream: { remote: "origin", ref: "refs/heads/main", short: "origin/main" }, ahead: 2, behind: 0,
  remotes: ["origin"], stash: { hash: "5".repeat(40), message: "On main: wip" } };
const ONE = { "a.txt": { xy: " M", add: 1, del: 0 } };
const TWO = { "a.txt": { xy: " M", add: 1, del: 0 }, "b.txt": { xy: "M ", add: 2, del: 1 } };

const patchOf = (path) => [`diff --git a/${path} b/${path}`, "index 1111111..2222222 100644", `--- a/${path}`, `+++ b/${path}`,
  "@@ -1 +1 @@", "-old", "+new", ""].join("\n");

// Both tabs over the fake git. hold(match) keeps the matching calls waiting until release(); the diff's patch read gets a text.
function scene(table = ONE, over = {}) {
  const fake = fakeChanges({ ...GIT_REPO, table, ...over });
  const inner = state.exec, holds = [];
  state.exec = async (cmd, args, opts = {}) => {
    const held = holds.find((h) => h.match(cmd, args));
    if (held) { held.started.push(args); await held.promise; }
    const out = await inner(cmd, args, opts);
    if (cmd === "git" && args.includes("-U3") && out.code === 0 && out.stdout === "") return { ...out, stdout: patchOf(args.at(-1)) };
    return out;
  };
  const hold = (match) => {
    const gate = deferred();
    const h = { match, started: [], promise: gate.promise, release: () => { holds.splice(holds.indexOf(h), 1); gate.resolve(); } };
    holds.push(h);
    return h;
  };
  return { fake, m: mountBoth({ theme: FULL }), hold };
}

async function until(check, what) {
  for (let i = 0; i < 400; i++) {
    const value = await check();
    if (value) return value;
    await settle();
  }
  return assert.fail(`timed out waiting for ${what}`);
}
const quiet = async () => { await settle(); await settle(); };

const argsOf = (calls) => calls.map(([, args]) => args);
const colorsIn = (node) => walk(node).flatMap((n) => n.calls.filter(([name]) => name === "text_color").map(([, args]) => args[0]));
const hoverStyled = (node) => walk(node).some((n) => n.calls.some(([name]) => name === "hover"));
const tipped = (node, tip) => walk(node).some((n) => has(n, "tooltip", tip));
const tipsIn = (node) => walk(node).flatMap((n) => n.calls.filter(([name]) => name === "tooltip").map(([, args]) => String(args[0])));
const drawn = (m, tab, id) => Boolean(findById(m.render(tab), id));
const shows = (m, tab, id) => until(() => { const t = m.render(tab); return findById(t, id) && t; }, `${id} in ${tab}`);
const nodeOf = (tree, id) => {
  const node = findById(tree, id);
  assert.ok(node, `${id} is drawn`);
  return node;
};

async function hovered(m, path) {
  const tree = await shows(m, "changes", `change-${path}`);
  m.hover(findById(tree, `change-${path}`), true);
  await settle();
  return m.render("changes");
}

// A click on the row's Discard icon, then the card once the press read is done.
async function openCard(m, path = "a.txt") {
  const tree = await hovered(m, path);
  m.click(nodeOf(tree, `changes-act-discard-${path}`));
  const card = await shows(m, "changes", "changes-confirm");
  await settle();
  return card;
}

const gitReady = (m) => until(() => { const t = m.render("git"); return findById(t, "git-actions") && (findById(t, "git-graph") || findById(t, "git-message")) && t; }, "the Git tab");

async function openPull(m) {
  m.click(nodeOf(await gitReady(m), "git-act-pull"));
  const card = await shows(m, "git", "git-confirm");
  await settle();
  return card;
}

// ---- M1: a double click on yes ----

// gpui's ClickEvent (gpui-kit.d.ts): the count of the press in its sequence.
const clickOf = (count) => ({ click_count: count, modifiers: {} });
const COUNTS = [2, 3];
const SINGLE = [["click_count 1", clickOf(1)], ["a null event", null]];

for (const count of COUNTS) {
  test(`M1 a yes click with click_count ${count} on the Discard card runs no command and keeps the card; a single click after it runs the steps`, async () => {
    const { fake, m } = scene();
    const card = await openCard(m);
    const before = fake.calls.length;
    m.click(nodeOf(card, "changes-confirm-yes"), clickOf(count));
    await quiet();
    assert.equal(fake.calls.length, before, "no read, no write, no Trash");
    assert.deepEqual(fake.writes(), []);
    const after = m.render("changes");
    assert.ok(findById(after, "changes-confirm"), "the card stays open");
    assert.equal(findById(after, "changes-result"), null, "no panel");
    m.click(nodeOf(after, "changes-confirm-yes"), clickOf(1));
    await until(() => fake.writes().length === 2, "the Discard steps");
    await settle();
    assert.deepEqual(argsOf(fake.writes()), [U1("a.txt"), W1("a.txt")]);
  });

  test(`M1 a yes click with click_count ${count} on the Git tab's Pull card runs no command and keeps the card; a single click after it pulls once`, async () => {
    const { fake, m } = scene();
    const card = await openPull(m);
    const before = fake.calls.length;
    m.click(nodeOf(card, "git-confirm-yes"), clickOf(count));
    await quiet();
    assert.equal(fake.calls.length, before, "no re-check and no write");
    assert.deepEqual(fake.repo.log.writes(), []);
    const after = m.render("git");
    assert.ok(findById(after, "git-confirm"), "the card stays open");
    m.click(nodeOf(after, "git-confirm-yes"), clickOf(1));
    await until(() => fake.repo.log.writes().length > 0, "the Pull");
    await settle();
    assert.equal(fake.repo.log.count("pull"), 1);
    assert.equal(fake.repo.log.writes().length, 1);
  });
}

for (const [why, event] of SINGLE) {
  test(`M1 control: a yes click with ${why} on the Discard card runs U1 then W1 and closes the card`, async () => {
    const { fake, m } = scene();
    const card = await openCard(m);
    m.click(nodeOf(card, "changes-confirm-yes"), event);
    await until(() => fake.writes().length === 2, "the Discard steps");
    await settle();
    assert.deepEqual(argsOf(fake.writes()), [U1("a.txt"), W1("a.txt")]);
    assert.ok(!drawn(m, "changes", "changes-confirm"), "the card is closed");
  });

  test(`M1 control: a yes click with ${why} on the Git tab's Pull card pulls once and closes the card`, async () => {
    const { fake, m } = scene();
    const card = await openPull(m);
    m.click(nodeOf(card, "git-confirm-yes"), event);
    await until(() => fake.repo.log.writes().length > 0, "the Pull");
    await settle();
    assert.equal(fake.repo.log.count("pull"), 1);
    assert.equal(fake.repo.log.writes().length, 1);
    assert.ok(!drawn(m, "git", "git-confirm"), "the card is closed");
  });
}

// ---- m1, AC26: the yes button of an open card while the other tab holds the lock ----

// As the locked card tests recognise a disabled git-act-* button: muted, no hover style, the reason as the tooltip.
// Whether it keeps an on_click is free; a press of it must do nothing, which each test shows on the exec log.
function assertYesDisabled(tree, id, reason) {
  const yes = nodeOf(tree, id), colors = colorsIn(yes);
  assert.ok(tipped(yes, reason), `${id} has the tooltip "${reason}", got ${JSON.stringify(tipsIn(yes))}`);
  assert.ok(colors.length > 0 && colors.every((c) => c === FULL.muted), `${id} is drawn in t.muted, got ${JSON.stringify(colors)}`);
  assert.ok(!hoverStyled(yes), `${id} has no hover style`);
}

function assertYesEnabled(tree, id) {
  const yes = nodeOf(tree, id);
  assert.equal(typeof yes.onClick, "function", `${id} has on_click`);
  assert.ok(!colorsIn(yes).includes(FULL.muted), `${id} is not muted`);
  assert.ok(!tipsIn(yes).some((tip) => / is running$/.test(tip)), `${id} says no running action`);
}

// The other tab's holder, started and held. Each answers { reason, release, done } over a scene whose two tabs are drawn.
const GIT_HOLDERS = {
  "a held Fetch": async ({ fake, m, hold }) => {
    const held = hold((cmd, args) => args.includes("fetch"));
    m.click(nodeOf(await gitReady(m), "git-act-fetch"));
    await until(() => held.started.length === 1, "the held Fetch");
    return { reason: "Fetch is running", release: held.release, done: () => fake.repo.log.count("fetch") === 1 };
  },
  "the held re-check of a Pull": async ({ fake, m, hold }) => {
    const card = await openPull(m);
    const held = hold((cmd, args) => args.includes("--porcelain=v2"));
    m.click(nodeOf(card, "git-confirm-yes"));
    await until(() => held.started.length === 1, "the held re-check");
    assert.equal(fake.repo.log.count("pull"), 0, "the Pull has not started");
    return { reason: "Pull is running", release: held.release, done: () => fake.repo.log.count("pull") === 1 };
  },
};

const DISCARD_HOLDERS = {
  "the held press read of a Discard": async ({ m, hold }) => {
    const held = hold((cmd, args) => args.includes("hash-object"));
    m.click(nodeOf(await hovered(m, "a.txt"), "changes-act-discard-a.txt"));
    await until(() => held.started.length === 1, "the held press read");
    return { reason: "Discard is running", release: held.release, done: () => drawn(m, "changes", "changes-confirm"), writes: [] };
  },
  "the held re-check of a Discard": async ({ fake, m, hold }) => {
    const card = await openCard(m);
    const held = hold((cmd, args) => args.includes("hash-object"));
    m.click(nodeOf(card, "changes-confirm-yes"));
    await until(() => held.started.length === 1, "the held re-check");
    return { reason: "Discard is running", release: held.release, done: () => fake.writes().length === 2, writes: [U1("a.txt"), W1("a.txt")] };
  },
  "a held Discard step": async ({ fake, m, hold }) => {
    const card = await openCard(m);
    const held = hold((cmd, args) => args.includes("restore") && args.includes("--staged"));
    m.click(nodeOf(card, "changes-confirm-yes"));
    await until(() => held.started.length === 1, "the held first step");
    return { reason: "Discard is running", release: held.release, done: () => fake.writes().length === 2, writes: [U1("a.txt"), W1("a.txt")] };
  },
  // Not a Discard: the Git card names whichever Changes action holds the lock.
  "a held Stage": async ({ fake, m, hold }) => {
    const held = hold((cmd, args) => args.includes("add"));
    m.click(nodeOf(await hovered(m, "a.txt"), "changes-act-stage-a.txt"));
    await until(() => held.started.length === 1, "the held Stage");
    return { reason: "Stage is running", release: held.release, done: () => fake.writes().length === 1, writes: [S1("a.txt")] };
  },
};

for (const [why, start] of Object.entries(GIT_HOLDERS)) {
  test(`AC26 during ${why} the Discard card's yes is drawn disabled and a press does nothing; once the lock is free it is enabled and runs`, async () => {
    const s = scene(), { fake, m } = s;
    await gitReady(m);
    const kept = nodeOf(await openCard(m), "changes-confirm-yes");
    assertYesEnabled(m.render("changes"), "changes-confirm-yes");
    const holder = await start(s);
    await settle();
    const busy = m.render("changes");
    assert.ok(findById(busy, "changes-confirm"), "the card stays open");
    assertYesDisabled(busy, "changes-confirm-yes", holder.reason);
    await settle();
    const before = fake.calls.length;
    m.click(nodeOf(busy, "changes-confirm-yes"));
    m.click(kept);
    await quiet();
    assert.equal(fake.calls.length, before, "the disabled yes and a kept one start no command");
    assert.ok(drawn(m, "changes", "changes-confirm"), "the card is still open");
    holder.release();
    await until(holder.done, "the end of the Git action");
    await quiet();
    assert.deepEqual(fake.writes(), [], "no Discard step ran");
    const free = m.render("changes");
    assertYesEnabled(free, "changes-confirm-yes");
    m.click(findById(free, "changes-confirm-yes"));
    await until(() => fake.writes().length === 2, "the Discard steps");
    await settle();
    assert.deepEqual(argsOf(fake.writes()), [U1("a.txt"), W1("a.txt")]);
  });

  test(`AC26 during ${why} Cancel still closes the Discard card, and nothing of it runs afterwards`, async () => {
    const s = scene(), { fake, m } = s;
    await gitReady(m);
    await openCard(m);
    const holder = await start(s);
    await settle();
    m.click(nodeOf(m.render("changes"), "changes-confirm-no"));
    await settle();
    assert.ok(!drawn(m, "changes", "changes-confirm"), "the card is closed");
    holder.release();
    await until(holder.done, "the end of the Git action");
    await quiet();
    assert.deepEqual(fake.writes(), []);
    assert.ok(!drawn(m, "changes", "changes-confirm"), "the card stays closed");
  });
}

for (const [why, start] of Object.entries(DISCARD_HOLDERS)) {
  test(`AC26 during ${why} the Pull card's yes is drawn disabled and a press does nothing; once the lock is free it is enabled and pulls`, async () => {
    const s = scene(), { fake, m } = s;
    const kept = nodeOf(await openPull(m), "git-confirm-yes");
    assertYesEnabled(m.render("git"), "git-confirm-yes");
    const holder = await start(s);
    await settle();
    const busy = m.render("git");
    assert.ok(findById(busy, "git-confirm"), "the card stays open");
    assertYesDisabled(busy, "git-confirm-yes", holder.reason);
    await settle();
    const before = fake.calls.length;
    m.click(nodeOf(busy, "git-confirm-yes"));
    m.click(kept);
    await quiet();
    assert.equal(fake.calls.length, before, "the disabled yes and a kept one start no command");
    assert.ok(drawn(m, "git", "git-confirm"), "the card is still open");
    holder.release();
    await until(holder.done, "the end of the Discard's work");
    await quiet();
    assert.deepEqual(argsOf(fake.repo.log.writes()), holder.writes, "no Pull ran");
    const free = m.render("git");
    assertYesEnabled(free, "git-confirm-yes");
    m.click(findById(free, "git-confirm-yes"));
    await until(() => fake.repo.log.count("pull") === 1, "the Pull");
    await settle();
    assert.equal(fake.repo.log.writes().length, holder.writes.length + 1, "one Pull");
  });

  test(`AC26 during ${why} Cancel still closes the Pull card, and no Pull runs afterwards`, async () => {
    const s = scene(), { fake, m } = s;
    await openPull(m);
    const holder = await start(s);
    await settle();
    m.click(nodeOf(m.render("git"), "git-confirm-no"));
    await settle();
    assert.ok(!drawn(m, "git", "git-confirm"), "the card is closed");
    holder.release();
    await until(holder.done, "the end of the Discard's work");
    await quiet();
    assert.equal(fake.repo.log.count("pull"), 0);
    assert.ok(!drawn(m, "git", "git-confirm"), "the card stays closed");
  });
}

// ---- m2, AC28: a failed Discard is always told ----

const STDERR = "error: unable to unlink old 'a.txt': Permission denied\n";

// A Discard of a.txt in /work/repo with its `restore --worktree` step in flight; fail() makes that step exit 1.
async function heldWorktreeStep() {
  const step = deferred();
  const s = scene(ONE, { write: (args) => (args.includes("--worktree") ? step.promise : null) });
  s.m.click(nodeOf(await openCard(s.m), "changes-confirm-yes"));
  await until(() => s.fake.writes().length === 2, "the held restore --worktree");
  await settle();
  assert.deepEqual(argsOf(s.fake.writes()), [U1("a.txt"), W1("a.txt")]);
  assert.deepEqual(state.toasts, [], "nothing is told before the end");
  return { ...s, fail: () => step.resolve({ code: 1, stdout: "", stderr: STDERR }) };
}

const focusOther = (fake) => { fake.setRepo({ root: OTHER }); focusRepo(OTHER); };

// The plan's AC28 notice: "<folder>: <title>", with the folder of the repo the Discard ran in.
function assertToldOnce() {
  assert.deepEqual(state.toasts.map((t) => t.title), ["repo: Discard failed"], "one notice, and it names the failure");
}

async function settledOnOther(m) {
  await m.apply();
  await until(() => { m.render("changes"); return m.watch.data.root === OTHER; }, "the read of the other repo");
  await quiet();
  assert.equal(findById(m.render("changes"), "changes-result"), null, "the other repo shows no panel of the first one");
}

test("AC28 a Discard that fails after the focus moved, before the other repo was read at all, gives one notice that names the failure", async () => {
  const { fake, m, fail } = await heldWorktreeStep();
  focusOther(fake);
  fail();
  await quiet();
  await settledOnOther(m);
  assertToldOnce();
});

test("AC28 a Discard that fails while the read of the other repo is in flight gives one notice that names the failure", async () => {
  const { fake, m, hold, fail } = await heldWorktreeStep();
  const read = hold((cmd, args) => cmd === "git" && args.includes("rev-parse") && args.includes(OTHER));
  focusOther(fake);
  m.render("changes"); // the redraw that sees the new focus starts its read
  await until(() => read.started.length > 0, "the held read of the other repo");
  fail();
  await quiet();
  m.render("changes");
  read.release();
  await settledOnOther(m);
  assertToldOnce();
});

test("AC28 control: the same failure after the other repo's read was applied gives one notice", async () => {
  const { fake, m, fail } = await heldWorktreeStep();
  focusOther(fake);
  await settledOnOther(m);
  fail();
  await quiet();
  await settledOnOther(m);
  assertToldOnce();
});

test("AC28 control: the same failure with no focus move shows the panel and gives no notice, also when the focus moves later", async () => {
  const { fake, m, fail } = await heldWorktreeStep();
  fail();
  const tree = await shows(m, "changes", "changes-result");
  await quiet();
  assert.ok(texts(findById(tree, "changes-result-title")).join(" ").includes("Discard failed"));
  assert.ok(texts(findById(tree, "changes-result-lines")).includes(STDERR.trim()));
  assert.ok(drawn(m, "changes", "changes-result"), "the panel stays");
  assert.deepEqual(state.toasts, []);
  focusOther(fake);
  await settledOnOther(m);
  assert.deepEqual(state.toasts, [], "a failure already shown in the panel is not told again");
});

// ---- m3, AC30: an operation that began while the tab was hidden ----

// The diff of a.txt open; the tab hidden as main.js does it; a read while hidden (a merge writes .git, so the folder
// watch fires); the tab shown again. No row is ever hovered after the operation begins.
async function diffBackFromHidden(names) {
  const { fake, m } = scene();
  const list = await shows(m, "changes", "change-a.txt");
  m.click(findById(list, "change-a.txt"));
  const open = await shows(m, "changes", "diff-act-discard");
  assert.ok(tipped(findById(open, "diff-act-discard"), "Discard changes"), "enabled before the tab is hidden");
  const sidebar = state.shared["herdsidian.sidebar"], layout = state.shared["herdsidian.sidebar-layout"];
  state.shared["herdsidian.sidebar"] = { tab: "files" };
  state.shared["herdsidian.sidebar-layout"] = { split: null };
  m.leave("changes");
  await settle();
  fakeOps(names);
  await m.apply();
  state.shared["herdsidian.sidebar"] = sidebar;
  state.shared["herdsidian.sidebar-layout"] = layout;
  for (let i = 0; i < 4; i++) { m.render("changes"); await settle(); }
  const tree = m.render("changes");
  assert.ok(findById(tree, "diff-view"), "the diff is still open");
  return { fake, m, tree };
}

test("AC30 with a diff open, a merge that began while the tab was hidden: diff-act-discard is disabled with 'Finish the merge first', with no hover", async () => {
  const { fake, m, tree } = await diffBackFromHidden(["MERGE_HEAD"]);
  const discard = nodeOf(tree, "diff-act-discard"), colors = colorsIn(discard);
  assert.ok(tipped(discard, "Finish the merge first"), `the tooltip is the reason, got ${JSON.stringify(tipsIn(discard))}`);
  assert.ok(colors.every((c) => c === FULL.muted), "muted");
  assert.ok(!hoverStyled(discard), "no hover style");
  assert.ok(tipped(nodeOf(tree, "diff-act-stage"), "Stage") && hoverStyled(findById(tree, "diff-act-stage")), "Stage stays enabled");
  const before = fake.calls.length;
  m.click(discard);
  await quiet();
  assert.equal(fake.calls.length, before, "a press starts no command");
  assert.ok(!drawn(m, "changes", "changes-confirm"), "no card");
});

test("AC30 control: with no merge the same diff-act-discard is enabled and opens the card", async () => {
  const { m, tree } = await diffBackFromHidden([]);
  const discard = nodeOf(tree, "diff-act-discard");
  assert.ok(tipped(discard, "Discard changes"));
  assert.ok(hoverStyled(discard), "it has a hover style");
  m.click(discard);
  await shows(m, "changes", "changes-confirm");
});

// ---- m5 (a): a row action kept from another repo ----

// The kept icons of the first repo: Stage and Discard of a.txt (" M"), Unstage of b.txt ("M ").
async function keptActions(m) {
  const a = await hovered(m, "a.txt");
  const kept = { stage: nodeOf(a, "changes-act-stage-a.txt"), discard: nodeOf(a, "changes-act-discard-a.txt") };
  kept.unstage = nodeOf(await hovered(m, "b.txt"), "changes-act-unstage-b.txt");
  return kept;
}

// `row`: the other repo's own Stage of a.txt, or null when it has no such row.
const MOVES = [
  { why: "another repo with the same paths in the same states", root: OTHER, on: null, row: true, table: null },
  { why: "another repo without those files", root: OTHER, on: null, row: false, table: { "a.txt": null, "b.txt": null, "z.txt": { xy: " M", add: 1, del: 0 } } },
  { why: "the same root on another machine, with the same paths in the same states", root: ROOT, on: "box", row: true, table: null },
];

for (const { why, root, on, row, table } of MOVES) {
  for (const action of ["stage", "unstage", "discard"]) {
    test(`m5 a ${action} handler kept from the first repo and pressed once the tab shows ${why} runs no write and opens no card`, async () => {
      const { fake, m } = scene(TWO);
      const kept = await keptActions(m);
      if (table) fake.set(table);
      fake.setRepo({ root, on });
      focusRepo(root, on);
      await m.apply();
      await until(() => { m.render("changes"); return m.watch.data.root === root && m.watch.data.on === on; }, "the other repo's list");
      await settle();
      m.click(kept[action]);
      await quiet();
      assert.deepEqual(fake.writes(), [], "no git write, in either repo");
      assert.deepEqual(fake.trashed, [], "no Trash call");
      assert.ok(!drawn(m, "changes", "changes-confirm"), "no card");
      if (!row) return;
      // Control: the row drawn for the repo shown now does run there.
      m.click(nodeOf(await hovered(m, "a.txt"), "changes-act-stage-a.txt"));
      await until(() => fake.writes().length > 0, "the Stage in the repo shown");
      await settle();
      assert.deepEqual(argsOf(fake.writes()), [S1("a.txt", root)]);
      assert.equal(fake.writes()[0][2]?.on ?? null, on);
    });
  }
}

test("m5 control: the same kept handlers run when the tab still shows their repo after a newer read", async () => {
  const { fake, m } = scene(TWO);
  const kept = await keptActions(m);
  await m.apply();
  m.render("changes");
  m.click(kept.stage);
  await until(() => fake.writes().length === 1, "the Stage");
  await quiet();
  m.click(kept.unstage);
  await until(() => fake.writes().length === 2, "the Unstage");
  await quiet();
  assert.deepEqual(argsOf(fake.writes()), [S1("a.txt"), U1("b.txt")]);
  m.click(kept.discard);
  await shows(m, "changes", "changes-confirm");
});

// ---- m5 (b): "D  x" and "?? x", two rows of one path (real git) ----

// x is committed, taken out of the index and edited on disk, so git lists it twice. `gone`: the file is not on disk, so
// only "D  x" is left. The real Trash is never called: the fake one moves the file into a temp folder.
function twoRows({ gone = false } = {}) {
  const dir = tempRepo({ files: { x: "committed\n", "keep.txt": "keep\n" }, commit: true });
  git(dir, "rm", "-q", "--cached", "x");
  const trash = fakeTrash(), io = realIo(dir, trash);
  if (gone) git(dir, "clean", "-q", "-f", "--", "x");
  else put(dir, "x", "only copy\n");
  state.readTextFile = io.readTextFile;
  state.exec = async (cmd, args, opts) => {
    if (!/(^|\/)trash$/.test(cmd)) return io.exec(cmd, args, opts);
    const moved = await trash(args.at(-1));
    return { stdout: "", stderr: moved.reason ?? "", code: moved.ok ? 0 : 1 };
  };
  focusRepo(dir);
  const m = mountBoth({ theme: FULL });
  // Polled while the mod's own git runs: an optional index lock here would make that write fail.
  const status = () => git(dir, "--no-optional-locks", "status", "--porcelain=v1", "-z").split("\0").filter(Boolean);
  const writes = () => argsOf(io.calls.filter(([cmd, args]) => cmd === "git" && args.includes("--literal-pathspecs")));
  return { dir, trash, m, status, writes };
}

// Both rows are `change-x`; git lists the tracked one first. The row is hovered, drawn again and its icon pressed.
async function pressRow({ m }, index, count, action) {
  const rowsIn = (tree) => walk(tree).filter((n) => n.nodeId === "change-x");
  await until(() => rowsIn(m.render("changes")).length === count, `${count} rows of x`);
  m.hover(rowsIn(m.render("changes"))[index], true);
  await settle();
  const row = rowsIn(m.render("changes"))[index];
  assert.deepEqual(["discard", "unstage", "stage"].filter((a) => findById(row, `changes-act-${a}-x`)),
    index === 0 ? ["discard", "unstage"] : ["discard", "stage"], "the icons of the row's own state");
  m.click(findById(row, `changes-act-${action}-x`));
}
const TRACKED = 0, UNTRACKED = 1;

test("m5 of 'D  x' and '?? x', Unstage on the tracked row puts HEAD's x back in the index", async () => {
  const s = twoRows();
  assert.deepEqual(s.status(), ["D  x", "?? x"]);
  await pressRow(s, TRACKED, 2, "unstage");
  await until(() => s.writes().length > 0 && s.status()[0] === " M x", "the Unstage");
  await quiet();
  assert.deepEqual(s.writes(), [U1("x", s.dir)]);
  assert.deepEqual(s.status(), [" M x"]);
  assert.equal(filesOf(s.dir).x.toString(), "only copy\n");
});

test("m5 of 'D  x' and '?? x', Stage on the untracked row adds the file on disk", async () => {
  const s = twoRows();
  await pressRow(s, UNTRACKED, 2, "stage");
  await until(() => s.writes().length > 0 && s.status()[0] === "M  x", "the Stage");
  await quiet();
  assert.deepEqual(s.writes(), [S1("x", s.dir)]);
  assert.deepEqual(s.status(), ["M  x"]);
  assert.equal(filesOf(s.dir).x.toString(), "only copy\n");
});

test("m5 of 'D  x' and '?? x', Discard on the untracked row asks for the Trash, and yes moves only that file", async () => {
  const s = twoRows();
  await pressRow(s, UNTRACKED, 2, "discard");
  const card = await shows(s.m, "changes", "changes-confirm");
  assert.equal(texts(findById(card, "changes-confirm-text")).join(""), "Move x to the Trash? Git does not track it, so the Trash will hold the only copy.");
  assert.deepEqual(s.trash.calls, [], "nothing before yes");
  s.m.click(nodeOf(card, "changes-confirm-yes"));
  await until(() => s.trash.moved.length === 1, "the Trash step");
  await quiet();
  assert.deepEqual(s.trash.calls, [`${s.dir}/x`]);
  assert.equal(s.trash.bytes(`${s.dir}/x`).toString(), "only copy\n");
  assert.deepEqual(s.writes(), [], "no index change");
  assert.deepEqual(s.status(), ["D  x"], "the staged delete stays");
});

test("m5 of 'D  x' and '?? x', Discard on the tracked row is the Restore of a delete: refused, as x is on disk", async () => {
  const s = twoRows();
  await pressRow(s, TRACKED, 2, "discard");
  const tree = await shows(s.m, "changes", "changes-result");
  await quiet();
  assert.ok(texts(findById(tree, "changes-result")).includes("x exists on disk now. Nothing was restored."));
  assert.ok(!drawn(s.m, "changes", "changes-confirm"), "no card");
  assert.deepEqual(s.writes(), []);
  assert.deepEqual(s.trash.calls, []);
  assert.deepEqual(s.status(), ["D  x", "?? x"]);
  assert.equal(filesOf(s.dir).x.toString(), "only copy\n");
});

test("m5 control: with x not on disk there is one row, 'D  x', and its Discard restores the file", async () => {
  const s = twoRows({ gone: true });
  assert.deepEqual(s.status(), ["D  x"]);
  await pressRow(s, TRACKED, 1, "discard");
  const card = await shows(s.m, "changes", "changes-confirm");
  assert.equal(texts(findById(card, "changes-confirm-text")).join(""), "Restore x from the last commit?");
  s.m.click(nodeOf(card, "changes-confirm-yes"));
  await until(() => s.writes().length === 2 && s.status().length === 0, "the Restore");
  await quiet();
  assert.deepEqual(s.writes(), [U1("x", s.dir), W1("x", s.dir)]);
  assert.equal(filesOf(s.dir).x.toString(), "committed\n");
  assert.deepEqual(s.trash.calls, []);
});
