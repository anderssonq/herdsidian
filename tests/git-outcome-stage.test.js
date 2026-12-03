// Two bugs, tests written before the fix.
// Bug 1, the Git tab: an action ends right after the focus moved to a pane of another repo that the watch has not read yet.
// The tab still thinks the old repo is shown, sends no notice, then loads the new repo and the panel goes: a failure is
// never told. The rule is the one of the Changes tab (AC28).
// Bug 2, the Changes tab: while the last status read failed, the tab keeps the last good list, and Stage and Unstage still
// ran from it (the header of the open diff, a kept row icon, a kept menu request). A file that became a conflict meanwhile
// was marked as resolved by `git add`. Discard is not changed: it makes its own read at the press.
// Every "nothing ran" claim is read from the exec log after settle(), and has a control where the same steps do run.
import { fakeChanges, mountBoth, fakeOps, FULL, state, reset, settle, deferred, focusRepo, findById, walk, texts, fakeCx,
  wide } from "./support/changes-ide-kit.js";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

// The popup loads after the kit has set the stubs.
const { TextMenu } = await import("../mods/herdsidian/text-menu-view.js");

beforeEach(() => {
  reset();
  state.toasts = []; state.overlays = []; state.closed = []; state.props = {};
  state.viewport = { width: 1440, height: 900 };
});

const ROOT = "/work/repo", SUB = `${ROOT}/sub`, OTHER = "/work/other";

async function until(check, what) {
  for (let i = 0; i < 300; i++) {
    const value = await check();
    if (value) return value;
    await settle();
  }
  return assert.fail(`timed out waiting for ${what}`);
}
const quiet = async () => { await settle(); await settle(); };
const argsOf = (calls) => calls.map(([, args]) => args);
const nodeOf = (tree, id) => {
  const node = findById(tree, id);
  assert.ok(node, `${id} is drawn`);
  return node;
};
const tipsIn = (node) => walk(node).flatMap((n) => n.calls.filter(([name]) => name === "tooltip").map(([, args]) => String(args[0])));
const hoverStyled = (node) => walk(node).some((n) => n.calls.some(([name]) => name === "hover"));

const patchOf = (path) => [`diff --git a/${path} b/${path}`, "index 1111111..2222222 100644", `--- a/${path}`, `+++ b/${path}`,
  "@@ -1 +1 @@", "-old", "+new", ""].join("\n");

// Both tabs over the fake git. hold(match) keeps the matching calls waiting until release().
function scene(over = {}) {
  fakeOps(); // a file read under /.git/ answers null: no merge, no rebase
  const fake = fakeChanges({ root: ROOT, ...over });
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

// ================= Bug 1: the Git tab =================

const COMMITS = [{ hash: "1".repeat(40), parents: [], author: "Ann Lee", email: "ann@example.com", at: 1700000000000, subject: "first" }];
// Every Git action is enabled: an upstream, 2 commits ahead, a stash.
const GIT_REPO = { commits: COMMITS, upstream: { remote: "origin", ref: "refs/heads/main", short: "origin/main" }, ahead: 2, behind: 0,
  remotes: ["origin"], stash: { hash: "5".repeat(40), message: "On main: wip" } };
const ONE = { "a.txt": { xy: " M", add: 1, del: 0 } };
const STDERR = "fatal: unable to access 'origin': could not resolve host\nhint: check the network\n";

// A scene whose `kind` write (fetch or pull) waits; end() gives it its answer. `started()`: the write began.
function gitScene(kind) {
  const step = deferred();
  let began = 0;
  const s = scene({ ...GIT_REPO, table: ONE, write: (args) => { if (!args.includes(kind)) return null; began++; return step.promise; } });
  return { ...s, started: () => began, fails: () => step.resolve({ code: 1, stdout: "", stderr: STDERR }), succeeds: () => step.resolve({ code: 0, stdout: "", stderr: "" }) };
}

const gitReady = (m) => until(() => { const t = m.render("git"); return findById(t, "git-actions") && (findById(t, "git-graph") || findById(t, "git-message")) && t; }, "the Git tab");

async function startFetch(s) {
  s.m.click(nodeOf(await gitReady(s.m), "git-act-fetch"));
  await until(() => s.started() === 1, "the held Fetch");
}

async function startPull(s) {
  s.m.click(nodeOf(await gitReady(s.m), "git-act-pull"));
  const card = await until(() => { const t = s.m.render("git"); return findById(t, "git-confirm") && t; }, "the Pull card");
  await settle();
  s.m.click(nodeOf(card, "git-confirm-yes"));
  await until(() => s.started() === 1, "the held Pull");
}

// The folder of the focused pane moves to `cwd`, a folder of `root`. The watch has not read it yet.
function moveFocus(fake, cwd, root) {
  fake.setRepo({ root });
  focusRepo(cwd);
}

const redraw = (m) => { m.render("changes"); return m.render("git"); };

// Reads the focused folder and lets everything end.
async function settledOn(m, root) {
  await m.apply();
  await until(() => { redraw(m); return m.watch.data.root === root; }, `the read of ${root}`);
  await quiet();
  for (let i = 0; i < 3; i++) { redraw(m); await settle(); }
}

const titles = () => state.toasts.map((t) => t.title);
const OLD_PANEL = "the other repo shows no panel of the old one";

const ACTION_CASES = [
  { name: "a held Fetch that fails", start: startFetch, kind: "fetch", end: (s) => s.fails(), title: "repo: Fetch failed", level: "error" },
  { name: "a Pull confirmed on its card that fails", start: startPull, kind: "pull", end: (s) => s.fails(), title: "repo: Pull failed", level: "error" },
  { name: "a held Fetch that succeeds", start: startFetch, kind: "fetch", end: (s) => s.succeeds(), title: "repo: Fetch done", level: "success" },
];

for (const c of ACTION_CASES) {
  test(`Git tab: ${c.name} after the focus moved to another repo that is not read yet gives one notice, and no panel of the old repo is drawn`, async () => {
    const s = gitScene(c.kind);
    await c.start(s);
    moveFocus(s.fake, OTHER, OTHER);
    assert.ok(!s.fake.calls.some(([, args]) => args.includes(OTHER) && args.includes("rev-parse")), "the other repo is not read yet");
    c.end(s);
    await quiet();
    await settledOn(s.m, OTHER);
    assert.deepEqual(titles(), [c.title], "one notice, titled with the folder and the outcome");
    assert.equal(state.toasts[0].level, c.level);
    assert.equal(findById(redraw(s.m), "git-result"), null, OLD_PANEL);
    assert.equal(s.fake.repo.log.count(c.kind), 1, "the action ran once");
  });

  test(`Git tab: ${c.name} while the read of the other repo is in flight gives one notice, and no panel of the old repo is drawn`, async () => {
    const s = gitScene(c.kind);
    await c.start(s);
    const read = s.hold((cmd, args) => cmd === "git" && args.includes("rev-parse") && args.includes(OTHER));
    moveFocus(s.fake, OTHER, OTHER);
    redraw(s.m); // the redraw that sees the new focus starts its read
    await until(() => read.started.length > 0, "the held read of the other repo");
    c.end(s);
    await quiet();
    redraw(s.m);
    read.release();
    await settledOn(s.m, OTHER);
    assert.deepEqual(titles(), [c.title], "one notice, titled with the folder and the outcome");
    assert.equal(findById(redraw(s.m), "git-result"), null, OLD_PANEL);
  });
}

test("Git tab: a held Fetch that fails after the focus moved to a subfolder of the same repo gives one notice, and the panel of the failure stays with Copy", async () => {
  const s = gitScene("fetch");
  await startFetch(s);
  moveFocus(s.fake, SUB, ROOT);
  assert.ok(!s.fake.calls.some(([, args]) => args.includes(SUB) && args.includes("rev-parse")), "the subfolder is not read yet");
  s.fails();
  await quiet();
  await settledOn(s.m, ROOT);
  assert.ok(s.fake.calls.some(([, args]) => args.includes(SUB) && args.includes("rev-parse")), "the subfolder was read");
  assert.deepEqual(titles(), ["repo: Fetch failed"], "one notice");
  const tree = redraw(s.m);
  const panel = nodeOf(tree, "git-result");
  assert.ok(texts(panel).join(" ").includes("Fetch failed"));
  assert.ok(texts(panel).includes(STDERR.split("\n")[0]), "git's line is in the panel");
  s.m.click(nodeOf(tree, "git-result-copy"));
  assert.ok(s.m.cx.clipboard.at(-1)?.includes(STDERR.trim()), "Copy gives git's full text");
});

test("Git tab control: a held Fetch that fails with no focus move shows the panel and gives no notice, also when the focus moves later", async () => {
  const s = gitScene("fetch");
  await startFetch(s);
  s.fails();
  const tree = await until(() => { const t = s.m.render("git"); return findById(t, "git-result") && t; }, "the panel");
  await quiet();
  assert.ok(texts(nodeOf(tree, "git-result")).join(" ").includes("Fetch failed"));
  assert.ok(findById(redraw(s.m), "git-result"), "the panel stays");
  assert.deepEqual(state.toasts, []);
  moveFocus(s.fake, OTHER, OTHER);
  await settledOn(s.m, OTHER);
  assert.deepEqual(state.toasts, [], "a failure already shown in the panel is not told again");
  assert.equal(s.fake.repo.log.count("fetch"), 1);
});

test("Git tab control: the same failure after the other repo was read gives one notice", async () => {
  const s = gitScene("fetch");
  await startFetch(s);
  moveFocus(s.fake, OTHER, OTHER);
  await settledOn(s.m, OTHER);
  s.fails();
  await quiet();
  await settledOn(s.m, OTHER);
  assert.deepEqual(titles(), ["repo: Fetch failed"]);
  assert.equal(findById(redraw(s.m), "git-result"), null, OLD_PANEL);
});

// ================= Bug 2: Stage and Unstage while the last read failed =================

const FILES = { "a.txt": { xy: " M", add: 1, del: 0 }, "b.txt": { xy: "M ", add: 2, del: 1 } };
const G = ["-C", ROOT, "--literal-pathspecs"];
const WRITE = { stage: (path) => [...G, "add", "--", path], unstage: (path) => [...G, "restore", "--source=HEAD", "--staged", "--", path] };
// The file each action works on: a.txt has an unstaged change, b.txt a staged one.
const FILE_OF = { stage: "a.txt", unstage: "b.txt" };
const LABEL = { stage: "Stage", unstage: "Unstage" };
const STALE = "The file changed. Check again.";
const BROKEN = ["status", "status2"];

const MODES = [["normal width", false], ["two columns", true]];

// The tab at the width, a row of `path` hovered (its icons are kept), the diff of `path` open and loaded.
async function openAt(s, { two, path }) {
  const { m } = s;
  if (two) await wide(m);
  else { m.render("changes"); await settle(); }
  const row = await until(() => findById(m.render("changes"), `change-${path}`), `the row of ${path}`);
  m.hover(row, true);
  await settle();
  const icons = {};
  for (const action of ["stage", "unstage"]) icons[action] = findById(m.render("changes"), `changes-act-${action}-${path}`);
  m.hover(findById(m.render("changes"), `change-${path}`), false);
  m.click(findById(m.render("changes"), `change-${path}`));
  const tree = await until(() => { const t = m.render("changes"); return findById(t, "diff-act-discard") && findById(t, "diff-code") && t; }, `the diff of ${path}`);
  return { icons, tree };
}

// The last read fails: the tab keeps its last good list.
async function breakRead(s) {
  s.fake.setRepo({ fail: BROKEN });
  await s.m.apply();
  await settle();
  s.m.render("changes");
  assert.equal(s.m.watch.data.state, "error", "the last read failed");
}

async function mendRead(s) {
  s.fake.setRepo({ fail: [] });
  await s.m.apply();
  await settle();
  await until(() => s.m.watch.data.state === "ready" && s.m.render("changes"), "a good read");
}

const panelOf = (m) => findById(m.render("changes"), "changes-result");

// The press does nothing but tell the file changed, and reads git again.
async function assertDidNotRun(s, action, before) {
  await quiet();
  assert.deepEqual(s.fake.writes(), [], "no write ran");
  assert.deepEqual(s.fake.trashed, [], "no Trash call");
  const panel = await until(() => panelOf(s.m), "the result panel");
  assert.ok(texts(panel).join(" ").includes(`${LABEL[action]} did not run`), `the panel says "${LABEL[action]} did not run", got ${JSON.stringify(texts(panel))}`);
  assert.ok(texts(panel).includes(STALE), `the panel says "${STALE}"`);
  assert.ok(s.fake.count("status") > before, "a new status read started");
}

// After a good read the same header button works again, and only once.
async function assertWorksAgain(s, action) {
  await mendRead(s);
  const path = FILE_OF[action];
  s.m.click(nodeOf(s.m.render("changes"), `diff-act-${action}`));
  await until(() => s.fake.writes().length > 0, `the ${action}`);
  await quiet();
  assert.deepEqual(argsOf(s.fake.writes()), [WRITE[action](path)], "control: the button runs after a good read");
}

for (const [mode, two] of MODES) {
  for (const action of ["stage", "unstage"]) {
    const path = FILE_OF[action];

    test(`${mode}: ${action} from the header of the open diff while the last read failed runs no write, says it did not run, and reads again`, async () => {
      const s = scene({ table: FILES });
      await openAt(s, { two, path });
      await breakRead(s);
      const button = findById(s.m.render("changes"), `diff-act-${action}`);
      assert.ok(button, "the header button is drawn");
      const before = s.fake.count("status");
      s.m.click(button);
      await assertDidNotRun(s, action, before);
      await assertWorksAgain(s, action);
    });

    test(`${mode}: ${action} from a header button kept from before the failure runs no write, says it did not run, and reads again`, async () => {
      const s = scene({ table: FILES });
      const { tree } = await openAt(s, { two, path });
      const kept = nodeOf(tree, `diff-act-${action}`);
      await breakRead(s);
      const before = s.fake.count("status");
      s.m.click(kept);
      await assertDidNotRun(s, action, before);
      await assertWorksAgain(s, action);
    });

    test(`${mode}: ${action} from a row icon kept from before the failure runs no write, says it did not run, and reads again`, async () => {
      const s = scene({ table: FILES });
      const { icons } = await openAt(s, { two, path });
      assert.ok(icons[action], `control: the row of ${path} had the ${action} icon`);
      await breakRead(s);
      const before = s.fake.count("status");
      s.m.click(icons[action]);
      await assertDidNotRun(s, action, before);
      await assertWorksAgain(s, action);
    });

    test(`${mode}: ${action} from a menu request kept from before the failure runs no write, says it did not run, and reads again`, async () => {
      const s = scene({ table: FILES });
      await listAt(s, two, path);
      // The popup of the row opens while the list is good; its line is chosen after the read failed.
      const popup = openPopup(s.m, path);
      await breakRead(s);
      const before = s.fake.count("status");
      choose(popup, action);
      s.m.consume();
      await assertDidNotRun(s, action, before);
      // Control: after a good read, a new popup and the same line write the file once.
      await mendRead(s);
      choose(openPopup(s.m, path), action);
      s.m.consume();
      await until(() => s.fake.writes().length > 0, `the ${action}`);
      await quiet();
      assert.deepEqual(argsOf(s.fake.writes()), [WRITE[action](path)], "control: the menu line runs after a good read");
    });
  }
}

// The list alone, at the width, with its rows drawn.
async function listAt(s, two, path) {
  if (two) await wide(s.m);
  else { s.m.render("changes"); await settle(); }
  await until(() => findById(s.m.render("changes"), `change-${path}`), `the row of ${path}`);
}

// The popup of a row, as Herdr opens it: the overlay the right-click made.
function openPopup(m, path) {
  const before = state.overlays.length;
  m.rightClick(findById(m.render("changes"), `change-${path}`));
  assert.equal(state.overlays.length, before + 1, "one popup opened");
  const overlay = state.overlays.at(-1);
  return { id: overlay.id, textMenu: overlay.spec.props.textMenu };
}

// A press of one line of that popup: it posts the request that consume() runs.
function choose(popup, action) {
  state.props = { overlay: popup.id, textMenu: popup.textMenu };
  const cx = fakeCx(), menu = new TextMenu(cx);
  menu.render();
  menu.choose(action, cx);
}

// ---- Controls with no failure, a conflict, and Discard ----

for (const [mode, two] of MODES) {
  for (const action of ["stage", "unstage"]) {
    test(`${mode} control: ${action} from the header with a good list runs the write once and gives no did-not-run panel`, async () => {
      const s = scene({ table: FILES });
      const path = FILE_OF[action];
      await openAt(s, { two, path });
      s.m.click(nodeOf(s.m.render("changes"), `diff-act-${action}`));
      await until(() => s.fake.writes().length > 0, `the ${action}`);
      await quiet();
      assert.deepEqual(argsOf(s.fake.writes()), [WRITE[action](path)]);
      assert.equal(panelOf(s.m), null, "a success draws no panel");
    });

    // The file became a conflict while the read was failing. After the next good read the button is disabled.
    test(`${mode}: ${action} on a file that became a conflict while the last read failed runs no write; after a good read the button is disabled with "Resolve the conflict first"`, async () => {
      const s = scene({ table: FILES });
      const path = FILE_OF[action];
      const { tree } = await openAt(s, { two, path });
      const kept = nodeOf(tree, `diff-act-${action}`);
      await breakRead(s);
      s.fake.set({ [path]: { xy: "UU" } });
      const before = s.fake.count("status");
      s.m.click(kept);
      await assertDidNotRun(s, action, before);
      s.fake.setRepo({ fail: [] });
      await s.m.apply();
      await settle();
      await until(() => s.m.watch.data.state === "ready" && s.m.render("changes"), "a good read");
      for (let i = 0; i < 3; i++) { s.m.render("changes"); await settle(); }
      const button = nodeOf(s.m.render("changes"), `diff-act-${action}`);
      assert.ok(tipsIn(button).includes("Resolve the conflict first"), `the tooltip is the reason, got ${JSON.stringify(tipsIn(button))}`);
      assert.ok(!hoverStyled(button), "no hover style");
      s.m.click(button);
      await quiet();
      assert.deepEqual(s.fake.writes(), [], "a press of the disabled button writes nothing");
    });
  }

  // Discard is not changed: its own read at the press decides.
  test(`${mode}: Discard from the header while only the list read failed still reads at the press and opens its card`, async () => {
    const s = scene({ table: FILES });
    const { tree } = await openAt(s, { two, path: "a.txt" });
    const kept = nodeOf(tree, "diff-act-discard");
    s.fake.setRepo({ fail: ["status"] });
    await s.m.apply();
    await settle();
    assert.equal(s.m.watch.data.state, "error", "the list read failed");
    const reads = s.fake.count("hash");
    s.m.click(kept);
    const card = await until(() => { const t = s.m.render("changes"); return findById(t, "changes-confirm") && t; }, "the card");
    assert.ok(card);
    assert.ok(s.fake.count("hash") > reads, "the press made its own read");
    assert.deepEqual(s.fake.writes(), [], "nothing is discarded before yes");
  });

  test(`${mode}: Discard from the header while every status read fails refuses by its own read, with no card and no write`, async () => {
    const s = scene({ table: FILES });
    const { tree } = await openAt(s, { two, path: "a.txt" });
    const kept = nodeOf(tree, "diff-act-discard");
    await breakRead(s);
    const reads = s.fake.count("status2");
    s.m.click(kept);
    const panel = await until(() => panelOf(s.m), "the result panel");
    await quiet();
    assert.ok(texts(panel).join(" ").includes("Discard did not run"));
    assert.ok(s.fake.count("status2") > reads, "the press made its own read");
    assert.equal(findById(s.m.render("changes"), "changes-confirm"), null, "no card");
    assert.deepEqual(s.fake.writes(), []);
    assert.deepEqual(s.fake.trashed, []);
  });
}

// ---- Git drawn first, Changes last: Changes owns the watch's apply hook ----

// The watch has one onApply hook and the tab drawn last owns it. With this order the Git tab's own repo stays the old one
// after the watch applied the new repo, until the next redraw.
const redrawGitFirst = (m) => { m.render("git"); return m.render("changes"); };

async function settledGitFirst(m, root) {
  for (let i = 0; i < 4; i++) { redrawGitFirst(m); await settle(); }
  await until(() => { redrawGitFirst(m); return m.watch.data.root === root; }, `the read of ${root}`);
  await quiet();
  for (let i = 0; i < 3; i++) { redrawGitFirst(m); await settle(); }
}

const ORDER_CASES = [
  { name: "a held Fetch", start: startFetch, kind: "fetch", title: "repo: Fetch failed" },
  { name: "a Pull confirmed on its card", start: startPull, kind: "pull", title: "repo: Pull failed" },
];

for (const c of ORDER_CASES) {
  test(`Git tab drawn first, Changes last: ${c.name} that fails after the other repo's read was applied with no redraw gives one notice and no panel of the old repo`, async () => {
    const s = gitScene(c.kind);
    await c.start(s);
    redrawGitFirst(s.m);
    moveFocus(s.fake, OTHER, OTHER);
    await s.m.apply();
    await until(() => s.m.watch.data.root === OTHER, "the applied read of the other repo");
    s.fails();
    await quiet();
    await settledGitFirst(s.m, OTHER);
    assert.deepEqual(titles(), [c.title], "one notice");
    assert.equal(findById(redrawGitFirst(s.m) && s.m.render("git"), "git-result"), null, OLD_PANEL);
  });

  test(`Git tab drawn first, Changes last, control: ${c.name} that fails with no focus move shows the panel and gives no notice`, async () => {
    const s = gitScene(c.kind);
    await c.start(s);
    redrawGitFirst(s.m);
    s.fails();
    await until(() => { redrawGitFirst(s.m); return findById(s.m.render("git"), "git-result"); }, "the panel");
    await settledGitFirst(s.m, ROOT);
    assert.ok(findById(s.m.render("git"), "git-result"), "the panel stays");
    assert.deepEqual(state.toasts, []);
  });
}
