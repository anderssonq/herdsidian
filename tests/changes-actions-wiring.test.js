// The wiring of the critical Changes rules in the real Notes class (mods/herdsidian/main.js): the Git and Changes tabs of
// one sidebar share one write lock (AC26), a Discard knows the open note and its unsaved edits (AC15), and an open Discard
// card goes when the Changes tab is left, hidden or the rail shows (AC13). Nothing here builds a host: every step is a
// press of a drawn node of Notes' own render. "Nothing ran" is read from the exec log after settle().
import { element } from "./support/mod-stubs.js";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

// A mod binds each runtime export once, at load: the split's native elements must be on the stub before any kit loads one.
const { "gpui-base": base } = globalThis.__herdsidianStubs;
base.v_resizable = (id) => element("resizable", id).id(id);
base.resizable_panel = () => element("resizable-panel");

// The fake git first (it focuses a repo the mods read), then the sidebar kit, which mounts the real Notes.
const { fakeChanges, fakeFiles, HEAD, state, reset, settle, deferred, findById, walk, texts, has } = await import("./support/changes-actions-kit.js");
const { mountNotes, handler, STORE, LAYOUT_STORE } = await import("./support/sidebar-kit.js");
const { toggleHidden, SIDEBAR_HIDDEN_STORE } = await import("../mods/herdsidian/sidebar.js");

beforeEach(() => { reset(); state.toasts = []; localStorage.removeItem("width"); });

const ROOT = "/work/repo", VAULT = `${ROOT}/notes`;
const NOTE_TEXT = "Save or discard the note's edits first.";
const SAVED = "# A note\n";

const G = ["-C", ROOT, "--literal-pathspecs"];
const S1 = (path) => [...G, "add", "--", path];
const U1 = (path) => [...G, "restore", "--source=HEAD", "--staged", "--", path];
const W1 = (path) => [...G, "restore", "--worktree", "--", path];

const COMMITS = [{ hash: HEAD, parents: [], author: "Ann Lee", email: "ann@example.com", at: 1700000000000, subject: "first" }];
const GIT_REPO = { commits: COMMITS, upstream: { remote: "origin", ref: "refs/heads/main", short: "origin/main" }, ahead: 2, behind: 0,
  remotes: ["origin"], stash: { hash: "5".repeat(40), message: "On main: wip" } };
const TABLE = { "a.txt": { xy: " M", add: 1, del: 0 }, "notes/a.md": { xy: " M", add: 1, del: 0 } };

// The sidebar of one repo whose folder "notes" is the vault. `below`: the tab under Changes in a split, or none.
async function open({ below = null, write } = {}) {
  const fake = fakeChanges({ ...GIT_REPO, table: TABLE, ...(write ? { write } : {}) });
  const inner = state.exec;
  // Notes lists the vault folder with one sh script; its other answers are the kit's.
  state.exec = async (cmd, args, opts = {}) => {
    if (cmd === "sh" && args.at(-1) === VAULT) return { stdout: "f\0a.md\0f\0b.md\0", stderr: "", code: 0 };
    return inner(cmd, args, opts);
  };
  fakeFiles({ [`${VAULT}/a.md`]: SAVED, [`${VAULT}/b.md`]: SAVED });
  const { view, cx } = await mountNotes({ vault: VAULT, tab: "changes", layout: below ? { split: { top: "changes", below } } : undefined });
  cx.sleep = () => settle();
  const app = {
    fake, view, cx,
    render: () => view.render(cx),
    click: (id, tree = view.render(cx)) => {
      const node = findById(tree, id);
      assert.equal(typeof node?.onClick, "function", `${id} is drawn with on_click`);
      return node.onClick(null, cx);
    },
  };
  await shows(app, "change-a.txt");
  return app;
}

async function until(check, what) {
  for (let i = 0; i < 150; i++) {
    const value = await check();
    if (value) return value;
    await settle();
  }
  return assert.fail(`timed out waiting for ${what}`);
}
const quiet = async () => { await settle(); await settle(); };
const shows = (app, id) => until(() => { const t = app.render(); return findById(t, id) && t; }, id);
const drawn = (app, id) => Boolean(findById(app.render(), id));
const argsOf = (calls) => calls.map(([, args]) => args);
const tipped = (node, tip) => walk(node).some((n) => has(n, "tooltip", tip));

// The row hovered and drawn again: its icons show.
async function hovered(app, path) {
  handler(findById(await shows(app, `change-${path}`), `change-${path}`), "on_hover")(true, app.cx);
  await settle();
  return app.render();
}

async function openCard(app, path) {
  app.click(`changes-act-discard-${path}`, await hovered(app, path));
  const tree = await shows(app, "changes-confirm");
  await settle();
  return findById(tree, "changes-confirm-yes");
}

// A press of a node kept from an older render adds no call at all: no read, no write, no Trash.
async function assertPressRunsNothing(app, node, why) {
  await settle();
  const before = app.fake.calls.length;
  node.onClick?.(null, app.cx);
  await quiet();
  assert.equal(app.fake.calls.length, before, `${why} adds no call`);
}

// ---- AC26: one lock for both tabs of one sidebar ----

const gitReady = (app) => until(() => { const t = app.render(); return findById(t, "git-act-fetch")?.onClick && t; }, "an enabled Git tab");

test("AC26 a held Stage of the Changes tab refuses Fetch and an open Pull card of the Git tab; once it ends both run", async () => {
  const hold = deferred();
  const app = await open({ below: "git", write: (args) => (args.includes("add") ? hold.promise : null) });
  app.click("git-act-pull", await gitReady(app));
  const pull = findById(await shows(app, "git-confirm"), "git-confirm-yes");
  const fetch = findById(app.render(), "git-act-fetch");
  app.click("changes-act-stage-a.txt", await hovered(app, "a.txt"));
  await until(() => app.fake.writes().length === 1, "the held Stage");
  await settle();
  await assertPressRunsNothing(app, fetch, "a Fetch pressed during the Stage");
  await assertPressRunsNothing(app, pull, "the Pull confirmed during the Stage");
  assert.deepEqual(argsOf(app.fake.repo.log.writes()), [S1("a.txt")], "the Stage is the only write");
  assert.ok(tipped(findById(app.render(), "git-act-fetch"), "Stage is running"), "the Git tab names the holder");
  hold.resolve({ code: 0, stdout: "", stderr: "" });
  await quiet();
  app.click("git-confirm-yes");
  await until(() => app.fake.repo.log.count("pull") === 1, "control: the Pull after the Stage");
  await quiet();
  app.click("git-act-fetch", await gitReady(app));
  await until(() => app.fake.repo.log.count("fetch") === 1, "control: the Fetch after the Pull");
});

test("AC26 a held Fetch of the Git tab refuses Stage, Discard and an open Discard card of the Changes tab; once it ends they run", async () => {
  const hold = deferred();
  const app = await open({ below: "git", write: (args) => (args.includes("fetch") ? hold.promise : null) });
  await gitReady(app);
  const row = await hovered(app, "a.txt");
  const stage = findById(row, "changes-act-stage-a.txt"), discard = findById(row, "changes-act-discard-a.txt");
  const yes = await openCard(app, "a.txt");
  app.click("git-act-fetch");
  await until(() => app.fake.repo.log.count("fetch") === 1, "the held Fetch");
  await settle();
  await assertPressRunsNothing(app, yes, "the Discard confirmed during the Fetch");
  await assertPressRunsNothing(app, stage, "a Stage pressed during the Fetch");
  await assertPressRunsNothing(app, discard, "a Discard pressed during the Fetch");
  assert.equal(app.fake.repo.log.writes().length, 1, "the Fetch is the only write");
  assert.deepEqual(app.fake.writes(), []);
  assert.ok(tipped(findById(await hovered(app, "a.txt"), "changes-act-stage-a.txt"), "Fetch is running"), "the Changes tab names the holder");
  hold.resolve({ code: 0, stdout: "", stderr: "" });
  await quiet();
  app.click("changes-act-stage-a.txt", await hovered(app, "a.txt"));
  await until(() => app.fake.writes().length === 1, "control: the Stage after the Fetch");
  await quiet();
  const later = await openCard(app, "a.txt");
  later.onClick(null, app.cx);
  await until(() => app.fake.writes().length === 3, "control: the Discard after the Stage");
  assert.deepEqual(argsOf(app.fake.writes()), [S1("a.txt"), U1("a.txt"), W1("a.txt")]);
});

// ---- AC15: the open note and its unsaved edits ----

// The note opened from the tree, in Edit mode. type(text) is what the editor does on a key: the new value, then "change".
async function openNote(app, name) {
  app.click(`note-${name}`, await shows(app, `note-${name}`));
  app.click("mode-edit", await shows(app, "mode-edit"));
  const editor = walk(app.render()).find((n) => n.kind === "editor")?.arg;
  assert.equal(editor?.value(), SAVED, "the editor holds the saved text");
  return { type: (text) => { editor.set_value(text); editor.fire("change", {}, app.cx); } };
}

test("AC15 host.note() follows the open note: no note, opened, edited, edited back, edited again, another note, closed", async () => {
  const app = await open({ below: "notes" });
  const note = () => app.view.host.note();
  assert.deepEqual(note(), { path: null, dirty: false });
  const a = await openNote(app, "a.md");
  assert.deepEqual(note(), { path: `${VAULT}/a.md`, dirty: false });
  a.type(`${SAVED}more`);
  assert.deepEqual(note(), { path: `${VAULT}/a.md`, dirty: true });
  a.type(SAVED);
  assert.deepEqual(note(), { path: `${VAULT}/a.md`, dirty: false });
  app.click("notes-back");
  await settle();
  assert.deepEqual(note(), { path: null, dirty: false });
  const b = await openNote(app, "b.md");
  b.type("other");
  assert.deepEqual(note(), { path: `${VAULT}/b.md`, dirty: true });
});

test("AC15 a Discard of the note that is open and dirty is refused: no card, no read of the file, no write, and the note text in the panel", async () => {
  const app = await open({ below: "notes" });
  const note = await openNote(app, "a.md");
  note.type(`${SAVED}more`);
  app.click("changes-act-discard-notes/a.md", await hovered(app, "notes/a.md"));
  const tree = await shows(app, "changes-result");
  await quiet();
  assert.ok(texts(findById(tree, "changes-result")).includes(NOTE_TEXT));
  assert.ok(!drawn(app, "changes-confirm"), "no card");
  assert.equal(app.fake.count("hash"), 0, "the file state was not read");
  assert.deepEqual(app.fake.writes(), []);
  assert.deepEqual(app.fake.trashed, []);
  // Control: the edit taken back, the same press opens the card and yes runs.
  note.type(SAVED);
  const yes = await openCard(app, "notes/a.md");
  yes.onClick(null, app.cx);
  await until(() => app.fake.writes().length === 2, "the Discard steps");
  assert.deepEqual(argsOf(app.fake.writes()), [U1("notes/a.md"), W1("notes/a.md")]);
});

test("AC15 a note edited after its Discard card opened: yes runs nothing and the panel says the note text", async () => {
  const app = await open({ below: "notes" });
  const note = await openNote(app, "a.md");
  const yes = await openCard(app, "notes/a.md");
  note.type(`${SAVED}more`);
  yes.onClick(null, app.cx);
  const tree = await shows(app, "changes-result");
  await quiet();
  assert.ok(texts(findById(tree, "changes-result")).includes(NOTE_TEXT));
  assert.ok(!drawn(app, "changes-confirm"), "the card is closed");
  assert.deepEqual(app.fake.writes(), []);
  assert.deepEqual(app.fake.trashed, []);
});

test("AC15 control: with another note open and dirty, the Discard of notes/a.md opens its card", async () => {
  const app = await open({ below: "notes" });
  (await openNote(app, "b.md")).type("other");
  await openCard(app, "notes/a.md");
  assert.ok(!drawn(app, "changes-result"), "no refusal");
});

// ---- AC13: leaving the Changes tab ----

const setWidth = (px) => { state.layout = { id: "root", children: [{ id: "herdsidian", size: { px } }] }; };
// One press of a "Sidebar tabs" setting, as the palette stores it.
const toggleChanges = () => {
  const plan = toggleHidden(state.shared[STORE], state.shared[LAYOUT_STORE], state.shared[SIDEBAR_HIDDEN_STORE], "changes");
  if ("tab" in plan) state.shared[STORE] = { tab: plan.tab };
  state.shared[SIDEBAR_HIDDEN_STORE] = plan.hidden;
};

const LEAVES = [
  { why: "another tab is selected", go: (app) => app.click("sidebar-tab-files"), back: (app) => app.click("sidebar-tab-changes") },
  { why: "the Changes tab is hidden", go: toggleChanges, back: (app) => { toggleChanges(); app.render(); app.click("sidebar-tab-changes"); } },
  // Only the list is written: the stored tab still names Changes, as in the moment before the sidebar repairs it.
  { why: "the Changes tab is hidden while the stored tab still names it", go: () => { state.shared[SIDEBAR_HIDDEN_STORE] = ["changes"]; },
    back: () => { state.shared[SIDEBAR_HIDDEN_STORE] = []; state.shared[STORE] = { tab: "changes" }; } },
  { why: "the rail shows", go: () => setWidth(44), back: () => setWidth(380) },
];

for (const { why, go, back } of LEAVES) {
  test(`AC13 an open Discard card is gone after ${why}: not drawn when Changes shows again, and a kept yes runs nothing`, async () => {
    const app = await open();
    const yes = await openCard(app, "a.txt");
    go(app);
    assert.ok(!drawn(app, "tab-changes"), "the Changes tab is not drawn");
    assert.ok(!drawn(app, "changes-confirm"));
    await settle();
    back(app);
    await shows(app, "change-a.txt");
    await quiet();
    assert.ok(!drawn(app, "changes-confirm"), "the card did not come back");
    await assertPressRunsNothing(app, yes, "the kept yes");
    assert.deepEqual(app.fake.writes(), []);
    assert.deepEqual(app.fake.trashed, []);
    assert.ok(!drawn(app, "changes-result"), "no panel");
  });

  test(`AC13 a kept yes pressed while Changes is not drawn, after ${why}, runs nothing`, async () => {
    const app = await open();
    const yes = await openCard(app, "a.txt");
    go(app);
    assert.ok(!drawn(app, "tab-changes"), "the Changes tab is not drawn");
    await assertPressRunsNothing(app, yes, "the kept yes");
    assert.deepEqual(app.fake.writes(), []);
    assert.deepEqual(app.fake.trashed, []);
  });
}

test("AC13 control: with the Changes tab drawn all the time, the card stays across redraws and its kept yes runs the steps", async () => {
  const app = await open();
  const yes = await openCard(app, "a.txt");
  for (let i = 0; i < 3; i++) { app.render(); await settle(); }
  assert.ok(drawn(app, "changes-confirm"), "the card is still open");
  yes.onClick(null, app.cx);
  await until(() => app.fake.writes().length === 2, "the Discard steps");
  assert.deepEqual(argsOf(app.fake.writes()), [U1("a.txt"), W1("a.txt")]);
});
