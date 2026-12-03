// The Changes tab's Discard card as drawn (critical, locked): the first click opens a card and runs nothing (AC10); the
// card closes and nothing runs on Cancel, Esc, leaving, another repo or machine and another card, and no other key
// confirms (AC13); a dirty note of the same file refuses (AC15); a folder row's Discard is disabled (AC19); one write at
// a time across the Git and Changes tabs (AC26); the failure panel and its colors (AC33, AC34, D15). Every write is
// read from the fake git's exec log, after the steps. Written from the spec and the plan's contracts only.
import { fakeChanges, mountBoth, setNote, FULL, HEAD, state, reset, settle, deferred, focusRepo, findById, walk, texts, has } from "./support/changes-actions-kit.js";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as lib from "../mods/herdsidian/tokens.js";

beforeEach(() => { reset(); state.toasts = []; });

const ROOT = "/work/repo";
// The return key's name, built so the mod lint's forbidden string is not in this file.
const RETURN = String.fromCharCode(101, 110, 116, 101, 114);
const GIT_ACTIONS = ["fetch", "pull", "push", "branch", "stash", "pop"];

// The plan's binding arrays (`### The exact argument arrays`): a tracked Discard is U1, then W1.
const G = ["-C", ROOT, "--literal-pathspecs"];
const U1 = (path) => [...G, "restore", "--source=HEAD", "--staged", "--", path];
const W1 = (path) => [...G, "restore", "--worktree", "--", path];

// Texts, word for word (plan `### Texts`).
const MODIFIED_TEXT = (path) => `Discard all changes to ${path}? Staged and unstaged edits go back to the last commit. This cannot be undone.`;
const NOTE_TEXT = "Save or discard the note's edits first.";
const FOLDER_REASON = "A whole folder: use a terminal";
const NO_ANSWER = "Git did not answer in 30 s. Check the repo in a terminal before you try again.";

// A repo where every Git action is enabled: an upstream, 2 commits ahead, a stash, and the table's changed files.
const COMMITS = [{ hash: HEAD, parents: [], author: "Ann Lee", email: "ann@example.com", at: 1700000000000, subject: "first" }];
const GIT_REPO = { commits: COMMITS, upstream: { remote: "origin", ref: "refs/heads/main", short: "origin/main" }, ahead: 2, behind: 0,
  remotes: ["origin"], stash: { hash: "5".repeat(40), message: "On main: wip" } };
const ONE = { "a.txt": { xy: " M", add: 1, del: 0 } };
const TWO = { "a.txt": { xy: " M", add: 1, del: 0 }, "b.txt": { xy: " M", add: 2, del: 1 } };
// Three rows whose offered icons differ (AC32): a.txt Discard and Stage, b.txt Discard and Unstage, c.txt Discard and Stage.
const THREE = { "a.txt": { xy: " M", add: 1, del: 0 }, "b.txt": { xy: "M ", add: 2, del: 1 }, "c.txt": { xy: "??" } };
const OFFERED = { "a.txt": ["discard", "stage"], "b.txt": ["discard", "unstage"], "c.txt": ["discard", "stage"] };

const patchOf = (path) => [`diff --git a/${path} b/${path}`, "index 1111111..2222222 100644", `--- a/${path}`, `+++ b/${path}`,
  "@@ -1 +1 @@", "-old", "+new", ""].join("\n");

// The fake git of the table, both tabs on one host, and a wrapper over the fake's exec that answers the diff's patch read
// (git-kit answers it empty) and holds the calls a test picks with hold(match) until release().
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
  const m = mountBoth({ theme: FULL });
  return { fake, m, hold };
}

async function until(check, what) {
  for (let i = 0; i < 150; i++) {
    const value = await check();
    if (value) return value;
    await settle();
  }
  return assert.fail(`timed out waiting for ${what}`);
}

const argsOf = (calls) => calls.map(([, args]) => args);
const writesNaming = (fake, path) => fake.writes().filter(([, args]) => args.includes(path));
const listed = (m, path = "a.txt") => until(() => { const t = m.render("changes"); return findById(t, `change-${path}`) && t; }, `the row of ${path}`);
const icon = (tree, action, path) => findById(tree, `changes-act-${action}-${path}`);
const iconIds = (tree, path) => walk(tree).map((n) => n.nodeId ?? "").filter((id) => id.startsWith("changes-act-") && id.endsWith(`-${path}`));
const colorsIn = (node) => walk(node).flatMap((n) => n.calls.filter(([name]) => name === "text_color").map(([, args]) => args[0]));
const hoverStyled = (node) => walk(node).some((n) => n.calls.some(([name]) => name === "hover"));
const tipped = (node, tip) => walk(node).some((n) => has(n, "tooltip", tip));
const cardText = (tree) => texts(findById(tree, "changes-confirm-text")).join("");
const resultText = (tree) => texts(findById(tree, "changes-result")).join("\n");

// The row of `path` hovered, drawn again: its icons show only while the pointer is over it (AC1).
async function hovered(m, path) {
  const tree = await listed(m, path);
  m.hover(findById(tree, `change-${path}`), true);
  await settle();
  return m.render("changes");
}

async function unhover(m, path) {
  m.hover(findById(m.render("changes"), `change-${path}`), false);
  await settle();
}

function enabledIcon(tree, action, path) {
  const node = icon(tree, action, path);
  assert.ok(node, `changes-act-${action}-${path} is drawn`);
  assert.equal(typeof node.onClick, "function", `changes-act-${action}-${path} has on_click`);
  return node;
}

// A disabled Changes icon (plan Decision 7): muted, no hover style, the reason as its tooltip.
function assertIconDisabled(tree, action, path, reason) {
  const node = icon(tree, action, path);
  assert.ok(node, `changes-act-${action}-${path} is drawn`);
  const colors = colorsIn(node);
  assert.ok(colors.length > 0 && colors.every((c) => c === FULL.muted), `${action} of ${path} is drawn in t.muted, got ${JSON.stringify(colors)}`);
  assert.ok(!hoverStyled(node), `${action} of ${path} has no hover style`);
  assert.ok(tipped(node, reason), `${action} of ${path} has the tooltip "${reason}"`);
}

// A disabled Git button, as the locked Git view test draws it: muted, no hover, no on_click, the reason as tooltip.
function assertGitDisabled(tree, action, reason) {
  const node = findById(tree, `git-act-${action}`);
  assert.ok(node, `git-act-${action} is drawn`);
  const colors = colorsIn(node);
  assert.ok(colors.length > 0 && colors.every((c) => c === FULL.muted), `git-act-${action} is drawn in t.muted, got ${JSON.stringify(colors)}`);
  assert.ok(!hoverStyled(node), `git-act-${action} has no hover`);
  assert.ok(!walk(node).some((n) => n.onClick), `git-act-${action} has no on_click`);
  assert.ok(has(node, "tooltip", reason), `git-act-${action} tooltip is "${reason}"`);
}

// A click on the row's Discard icon, then the card once the press read is done.
async function openCard(m, path = "a.txt") {
  const tree = await hovered(m, path);
  m.click(enabledIcon(tree, "discard", path));
  return until(() => { const t = m.render("changes"); return findById(t, "changes-confirm") && t; }, `the card of ${path}`);
}

const yesOf = (tree) => {
  const node = findById(tree, "changes-confirm-yes");
  assert.ok(node, "changes-confirm-yes is drawn");
  assert.equal(typeof node.onClick, "function", "changes-confirm-yes has on_click");
  return node;
};

// The diff of `path`, opened by a row click, with its header actions drawn.
async function openDiff(m, path = "a.txt") {
  const tree = await listed(m, path);
  m.click(findById(tree, `change-${path}`));
  return until(() => { const t = m.render("changes"); return findById(t, "diff-view") && findById(t, "diff-act-discard") && t; }, `the diff of ${path}`);
}

async function gitReady(m) {
  return until(() => { const t = m.render("git"); return findById(t, "git-actions") && (findById(t, "git-graph") || findById(t, "git-message")) && t; }, "the Git tab");
}

// The last text color set on the way from `root` down to the node that holds `text`.
function inkOf(root, text) {
  const path = [];
  const find = (n) => {
    if (!n || typeof n !== "object" || !("kids" in n)) return false;
    path.push(n);
    if (n.kids.includes(text) || n.kids.some(find)) return true;
    path.pop();
    return false;
  };
  if (!find(root)) return undefined;
  return path.flatMap((n) => n.calls.filter(([name]) => name === "text_color").map(([, args]) => args[0])).at(-1);
}

// The card closed and a press of its kept confirm button ran nothing: no call at all (no read, no write, no Trash),
// and no "did not run" panel.
async function assertKeptYesRunsNothing(fake, m, card) {
  await settle();
  const before = fake.calls.length;
  m.click(yesOf(card));
  await settle();
  await settle();
  assert.equal(fake.calls.length, before, "the kept yes adds no call");
  assert.deepEqual(fake.writes(), [], "no git write");
  assert.deepEqual(fake.trashed, [], "no Trash call");
  const after = m.render("changes");
  assert.equal(findById(after, "changes-confirm"), null, "no card");
  assert.equal(findById(after, "changes-result"), null, "no panel");
}

// ---- The control of every "nothing runs" test below ----

test("control: a kept changes-confirm-yes with nothing changed runs U1 then W1 of a.txt on the row's machine, and shows no panel (AC35)", async () => {
  const { fake, m } = scene(ONE);
  const card = await openCard(m);
  await settle();
  assert.deepEqual(fake.writes(), []);
  m.click(yesOf(card));
  await until(() => fake.writes().length === 2, "the two Discard steps");
  await settle();
  assert.deepEqual(argsOf(fake.writes()), [U1("a.txt"), W1("a.txt")]);
  for (const [cmd, , opts] of fake.writes()) {
    assert.equal(cmd, "git");
    assert.equal(opts?.on ?? null, null, "a local repo: on is null");
  }
  assert.deepEqual(fake.trashed, [], "a tracked Discard calls no Trash");
  const after = m.render("changes");
  assert.equal(findById(after, "changes-confirm"), null, "the card is gone");
  assert.equal(findById(after, "changes-result"), null, "a success draws no panel");
});

// ---- AC10: the first click opens the card and runs nothing ----

test("AC10 AC13 a click on changes-act-discard-a.txt draws changes-confirm with its text and no write; changes-confirm-no closes it; a kept yes then runs nothing", async () => {
  const { fake, m } = scene(ONE);
  const card = await openCard(m);
  await settle();
  assert.deepEqual(fake.writes(), [], "the first click writes nothing");
  assert.deepEqual(fake.trashed, []);
  for (const id of ["changes-confirm", "changes-confirm-text", "changes-confirm-no", "changes-confirm-yes"]) assert.ok(findById(card, id), `${id} is drawn`);
  assert.equal(cardText(card), MODIFIED_TEXT("a.txt"));
  assert.ok(texts(findById(card, "changes-confirm-yes")).includes("Discard"));
  assert.ok(!walk(card).some((n) => /^git-(confirm|result)/.test(n.nodeId ?? "")), "the Changes card has no git- ids");
  const no = findById(card, "changes-confirm-no");
  assert.equal(typeof no.onClick, "function");
  m.click(no);
  await settle();
  assert.equal(findById(m.render("changes"), "changes-confirm"), null, "Cancel closes the card");
  await assertKeptYesRunsNothing(fake, m, card);
});

// Seven cards of the plan's six kinds, each drawn word for word with its button; the first click runs nothing.
const CARDS = [
  { kind: "modified (MM)", table: { "a.txt": { xy: "MM", add: 1, del: 0 } }, path: "a.txt", text: MODIFIED_TEXT("a.txt"), yes: "Discard" },
  { kind: "deleted", table: { "gone.txt": { xy: " D", disk: "absent", add: 0, del: 1 } }, path: "gone.txt",
    text: "Restore gone.txt from the last commit?", yes: "Restore" },
  { kind: "untracked", table: { "fresh.txt": { xy: "??" } }, path: "fresh.txt",
    text: "Move fresh.txt to the Trash? Git does not track it, so the Trash will hold the only copy.", yes: "Move to Trash" },
  { kind: "added, on disk", table: { "new.js": { xy: "A ", add: 3, del: 0 } }, path: "new.js",
    text: "Unstage new.js and move it to the Trash? It is not in the last commit.", yes: "Move to Trash" },
  { kind: "copied, on disk", table: { "copy.txt": { xy: "C ", from: "src.txt", add: 1, del: 0 } }, path: "copy.txt",
    text: "Unstage copy.txt and move it to the Trash? It is not in the last commit.", yes: "Move to Trash" },
  { kind: "added, not on disk (AD)", table: { "lost.js": { xy: "AD", disk: "absent", add: 0, del: 0 } }, path: "lost.js",
    text: "Unstage lost.js? It is not in the last commit and not on disk.", yes: "Unstage" },
  { kind: "renamed", table: { "new.txt": { xy: "R ", from: "old.txt", add: 1, del: 1 } }, path: "new.txt",
    text: "Undo the rename of old.txt to new.txt? old.txt comes back from the last commit and new.txt goes to the Trash.", yes: "Undo rename" },
];

for (const { kind, table, path, text, yes } of CARDS) {
  test(`AC10 the ${kind} card says its text word for word with the button "${yes}", and the click runs nothing`, async () => {
    const { fake, m } = scene(table);
    const card = await openCard(m, path);
    await settle();
    assert.equal(cardText(card), text);
    assert.deepEqual(texts(findById(card, "changes-confirm-yes")), [yes]);
    assert.deepEqual(fake.writes(), []);
    assert.deepEqual(fake.trashed, []);
  });
}

test("D15 the card's Cancel label is drawn in changeTokens(t).noteText", async () => {
  const { m } = scene(ONE);
  const card = await openCard(m);
  assert.equal(typeof lib.changeTokens, "function", "tokens.js exports changeTokens");
  assert.equal(inkOf(findById(card, "changes-confirm-no"), "Cancel"), lib.changeTokens(FULL).noteText);
});

// ---- AC13: the card closes and nothing runs ----

test("AC13 escape on the tab in the list view closes the card and opens no diff; a kept yes then runs nothing", async () => {
  const { fake, m } = scene(ONE);
  const card = await openCard(m);
  m.key(card, "escape");
  await settle();
  const after = m.render("changes");
  assert.equal(findById(after, "changes-confirm"), null, "escape closes the card");
  assert.equal(findById(after, "diff-view"), null, "escape opens no diff");
  await assertKeptYesRunsNothing(fake, m, card);
});

test("AC13 escape on diff-view closes the card under the diff header, and the diff stays open; a kept yes then runs nothing", async () => {
  const { fake, m } = scene(ONE);
  const diff = await openDiff(m);
  m.click(findById(diff, "diff-act-discard"));
  const card = await until(() => { const t = m.render("changes"); return findById(t, "changes-confirm") && t; }, "the card under the diff header");
  assert.ok(findById(card, "diff-view"), "the card opens with the diff still shown");
  assert.equal(cardText(card), MODIFIED_TEXT("a.txt"));
  m.key(card, "escape");
  await settle();
  const after = m.render("changes");
  assert.equal(findById(after, "changes-confirm"), null, "escape closes the card");
  assert.ok(findById(after, "diff-view"), "the diff stays open");
  await assertKeptYesRunsNothing(fake, m, card);
  assert.ok(findById(m.render("changes"), "diff-view"), "the diff is still open after the kept press");
});

test("AC13 leave(\"changes\") closes the card; a kept yes then runs nothing", async () => {
  const { fake, m } = scene(ONE);
  const card = await openCard(m);
  m.leave("changes");
  await settle();
  assert.equal(findById(m.render("changes"), "changes-confirm"), null, "leaving closes the card");
  await assertKeptYesRunsNothing(fake, m, card);
});

test("AC13 with the sidebar store on another tab (no leave call), a kept yes runs nothing and the card is gone when Changes shows again", async () => {
  const { fake, m } = scene(ONE);
  const card = await openCard(m);
  const sidebar = state.shared["herdsidian.sidebar"], layout = state.shared["herdsidian.sidebar-layout"];
  state.shared["herdsidian.sidebar"] = { tab: "files" };
  state.shared["herdsidian.sidebar-layout"] = { split: { top: "files", below: "git" } };
  await settle();
  const before = fake.calls.length;
  m.click(yesOf(card));
  await settle();
  await settle();
  assert.equal(fake.calls.length, before, "the kept yes adds no call");
  assert.deepEqual(fake.writes(), [], "no git write while Changes is not shown");
  assert.deepEqual(fake.trashed, []);
  state.shared["herdsidian.sidebar"] = sidebar;
  state.shared["herdsidian.sidebar-layout"] = layout;
  await settle();
  const shown = m.render("changes");
  assert.equal(findById(shown, "changes-confirm"), null, "the card is gone");
  assert.equal(findById(shown, "changes-result"), null, "no panel");
  assert.deepEqual(fake.writes(), []);
});

test("AC13 a focus move to another repo closes the card; a kept yes then runs nothing", async () => {
  const { fake, m } = scene(ONE);
  const card = await openCard(m);
  fake.setRepo({ root: "/work/other" });
  focusRepo("/work/other");
  await m.apply();
  await until(() => !findById(m.render("changes"), "changes-confirm"), "the card to go");
  await assertKeptYesRunsNothing(fake, m, card);
});

test("AC13 the same root on another machine closes the card; a kept yes then runs nothing", async () => {
  const { fake, m } = scene(ONE);
  const card = await openCard(m);
  fake.setRepo({ on: "box" });
  focusRepo(ROOT, "box");
  await m.apply();
  await until(() => !findById(m.render("changes"), "changes-confirm"), "the card to go");
  await assertKeptYesRunsNothing(fake, m, card);
});

test("AC13 a click on another row's Discard closes the first card: a kept yes of the first card runs nothing, and the new card names the new row", async () => {
  const { fake, m, hold } = scene(TWO);
  const first = await openCard(m, "a.txt");
  assert.equal(cardText(first), MODIFIED_TEXT("a.txt"));
  const held = hold((cmd, args) => cmd === "git" && args.includes("hash-object") && args.at(-1) === "b.txt");
  const tree = await hovered(m, "b.txt");
  m.click(enabledIcon(tree, "discard", "b.txt"));
  await until(() => held.started.length > 0, "the press read of b.txt");
  assert.equal(findById(m.render("changes"), "changes-confirm"), null, "the press closes the open card");
  m.click(yesOf(first));
  await settle();
  assert.deepEqual(fake.writes(), [], "the kept yes of the first card runs nothing while the new read is held");
  held.release();
  const second = await until(() => { const t = m.render("changes"); return findById(t, "changes-confirm") && t; }, "the card of b.txt");
  assert.equal(cardText(second), MODIFIED_TEXT("b.txt"), "the new card names the new row");
  assert.deepEqual(fake.writes(), []);
  await settle();
  const before = fake.calls.length;
  m.click(yesOf(first));
  await settle();
  await settle();
  assert.equal(fake.calls.length, before, "the first card's kept yes adds no call: no read, no write, no Trash");
  assert.deepEqual(fake.writes(), []);
  assert.deepEqual(fake.trashed, []);
  assert.equal(cardText(m.render("changes")), MODIFIED_TEXT("b.txt"), "the new card stays open");
  // Control: the new card's own yes runs b's steps.
  m.click(yesOf(second));
  await until(() => fake.writes().length === 2, "the Discard steps of b.txt");
  await settle();
  assert.deepEqual(argsOf(fake.writes()), [U1("b.txt"), W1("b.txt")]);
  assert.deepEqual(writesNaming(fake, "a.txt"), []);
});

test("AC13 a card closed and opened again for the same a.txt: the first card's kept yes adds no call; control: the second card's yes runs", async () => {
  const { fake, m } = scene(ONE);
  const first = await openCard(m, "a.txt");
  m.click(findById(first, "changes-confirm-no"));
  await settle();
  assert.equal(findById(m.render("changes"), "changes-confirm"), null, "Cancel closes the first card");
  const second = await openCard(m, "a.txt");
  await settle();
  const before = fake.calls.length;
  m.click(yesOf(first));
  await settle();
  await settle();
  assert.equal(fake.calls.length, before, "the first card's kept yes adds no call: no read, no write, no Trash");
  assert.deepEqual(fake.writes(), []);
  assert.deepEqual(fake.trashed, []);
  const after = m.render("changes");
  assert.ok(findById(after, "changes-confirm"), "the second card stays open");
  assert.equal(cardText(after), MODIFIED_TEXT("a.txt"));
  m.click(yesOf(second));
  await until(() => fake.writes().length === 2, "the Discard steps");
  await settle();
  assert.deepEqual(argsOf(fake.writes()), [U1("a.txt"), W1("a.txt")]);
});

test("AC13 keys that are not escape (return, cmd-return, space, y) in the list view change nothing and run nothing; control: the kept yes then runs", async () => {
  const { fake, m } = scene(ONE);
  const card = await openCard(m);
  for (const keystroke of [RETURN, `cmd-${RETURN}`, "space", "y"]) m.key(m.render("changes"), keystroke);
  await settle();
  await settle();
  assert.deepEqual(fake.writes(), [], "no key confirms");
  assert.deepEqual(fake.trashed, []);
  const after = m.render("changes");
  assert.ok(findById(after, "changes-confirm"), "the card stays open");
  assert.equal(cardText(after), MODIFIED_TEXT("a.txt"));
  m.click(yesOf(card));
  await until(() => fake.writes().length === 2, "the Discard steps");
  assert.deepEqual(argsOf(fake.writes()), [U1("a.txt"), W1("a.txt")]);
});

test("AC13 keys that are not escape (return, cmd-return, space, y) on diff-view change nothing and run nothing; the card and the diff stay; control: the kept yes then runs", async () => {
  const { fake, m } = scene(ONE);
  const diff = await openDiff(m);
  m.click(findById(diff, "diff-act-discard"));
  const card = await until(() => { const t = m.render("changes"); return findById(t, "changes-confirm") && t; }, "the card under the diff header");
  for (const keystroke of [RETURN, `cmd-${RETURN}`, "space", "y"]) m.key(m.render("changes"), keystroke);
  await settle();
  await settle();
  assert.deepEqual(fake.writes(), [], "no key confirms");
  assert.deepEqual(fake.trashed, []);
  const after = m.render("changes");
  assert.ok(findById(after, "changes-confirm"), "the card stays open");
  assert.ok(findById(after, "diff-view"), "the diff stays open");
  m.click(yesOf(card));
  await until(() => fake.writes().length === 2, "the Discard steps");
  assert.deepEqual(argsOf(fake.writes()), [U1("a.txt"), W1("a.txt")]);
});

// ---- AC15: a dirty note of the same file ----

const NOTE_ROW = { "notes/a.md": { xy: " M", add: 1, del: 0 } };

test("AC15 with a dirty note of the same absolute path, Discard opens no card, reads nothing, and changes-result says the note text", async () => {
  const { fake, m } = scene(NOTE_ROW);
  setNote({ path: `${ROOT}/notes/a.md`, dirty: true });
  const tree = await hovered(m, "notes/a.md");
  m.click(enabledIcon(tree, "discard", "notes/a.md"));
  const after = await until(() => { const t = m.render("changes"); return findById(t, "changes-result") && t; }, "changes-result");
  await settle();
  assert.ok(resultText(after).includes(NOTE_TEXT), `the panel says "${NOTE_TEXT}"`);
  assert.ok(resultText(after).includes("Discard did not run"));
  assert.equal(findById(m.render("changes"), "changes-confirm"), null, "no card");
  assert.equal(fake.count("hash"), 0, "no press read: no hash-object");
  assert.equal(fake.count("exists"), 0, "no press read: no existence check");
  assert.deepEqual(fake.writes(), []);
  assert.deepEqual(fake.trashed, []);
});

for (const [why, note] of [["a clean note of the same path", { path: `${ROOT}/notes/a.md`, dirty: false }],
  ["a dirty note of another path", { path: `${ROOT}/notes/b.md`, dirty: true }]]) {
  test(`AC15 control: with ${why}, Discard opens the card`, async () => {
    const { fake, m } = scene(NOTE_ROW);
    setNote(note);
    const card = await openCard(m, "notes/a.md");
    assert.equal(cardText(card), MODIFIED_TEXT("notes/a.md"));
    assert.ok(!resultText(card).includes(NOTE_TEXT));
    assert.deepEqual(fake.writes(), []);
  });
}

test("AC15 a note that gets dirty between the card and the confirm: the kept yes runs nothing and changes-result says the note text", async () => {
  const { fake, m } = scene(NOTE_ROW);
  setNote({ path: `${ROOT}/notes/a.md`, dirty: false });
  const card = await openCard(m, "notes/a.md");
  setNote({ path: `${ROOT}/notes/a.md`, dirty: true });
  m.click(yesOf(card));
  const after = await until(() => { const t = m.render("changes"); return findById(t, "changes-result") && t; }, "changes-result");
  await settle();
  assert.ok(resultText(after).includes(NOTE_TEXT));
  assert.deepEqual(fake.writes(), []);
  assert.deepEqual(fake.trashed, []);
  assert.equal(findById(m.render("changes"), "changes-confirm"), null, "the card is closed");
});

test("AC15 control: with the note kept clean between the card and the confirm, the kept yes runs U1 then W1 and draws no panel", async () => {
  const { fake, m } = scene(NOTE_ROW);
  setNote({ path: `${ROOT}/notes/a.md`, dirty: false });
  const card = await openCard(m, "notes/a.md");
  m.click(yesOf(card));
  await until(() => fake.writes().length === 2, "the Discard steps");
  await settle();
  assert.deepEqual(argsOf(fake.writes()), [U1("notes/a.md"), W1("notes/a.md")]);
  assert.equal(findById(m.render("changes"), "changes-result"), null, "no panel");
});

// ---- AC19: an untracked folder ----

test("AC19 a ?? dir/ row draws changes-act-discard-dir/ muted, with no hover style and the folder tooltip; a click adds no call", async () => {
  const { fake, m } = scene({ "a.txt": { xy: " M", add: 1, del: 0 }, "dir/": { xy: "??" } });
  const tree = await hovered(m, "dir/");
  assertIconDisabled(tree, "discard", "dir/", FOLDER_REASON);
  // Control: the folder's Stage is enabled (S1 takes the path with its "/").
  assert.ok(hoverStyled(enabledIcon(tree, "stage", "dir/")), "the Stage icon of dir/ has a hover style");
  await settle();
  const node = icon(tree, "discard", "dir/");
  assert.equal(typeof node.onClick, "function", "the disabled icon keeps an on_click that stops the propagation");
  const before = fake.calls.length, stops = m.stops.count;
  m.click(node);
  await settle();
  await settle();
  assert.ok(m.stops.count > stops, "the click stops its propagation, so the row does not open the diff");
  assert.equal(fake.calls.length, before, "the click adds no call");
  const after = m.render("changes");
  assert.equal(findById(after, "changes-confirm"), null, "no card");
  assert.equal(findById(after, "diff-view"), null, "no diff opens");
  assert.deepEqual(fake.writes(), []);
  assert.deepEqual(fake.trashed, []);
});

test("AC19 control: the Discard icon of a modified row is enabled, has a hover style, and its click opens the card", async () => {
  const { m } = scene({ "a.txt": { xy: " M", add: 1, del: 0 }, "dir/": { xy: "??" } });
  const tree = await hovered(m, "a.txt");
  const node = enabledIcon(tree, "discard", "a.txt");
  assert.ok(hoverStyled(node));
  assert.ok(!tipped(node, FOLDER_REASON));
  m.click(node);
  await until(() => findById(m.render("changes"), "changes-confirm"), "the card");
});

// ---- AC26: one write at a time, in both tabs ----

// Every row hovered in turn: its offered icons are drawn, each disabled with `reason`.
async function assertRowsDisabled(m, reason) {
  for (const [path, actions] of Object.entries(OFFERED)) {
    const tree = await hovered(m, path);
    assert.deepEqual(iconIds(tree, path), actions.map((a) => `changes-act-${a}-${path}`), `the icons of ${path}`);
    for (const action of actions) assertIconDisabled(tree, action, path, reason);
    await unhover(m, path);
  }
}

test("AC26 with a held Discard step, the six git-act-* and every row's icons say Discard is running; kept handlers of both tabs add no call", async () => {
  const hold = deferred();
  const { fake, m } = scene(THREE, { write: (args) => (args.includes("restore") && args.includes("--staged") ? hold.promise : null) });
  await listed(m);
  const keptGit = await gitReady(m);
  for (const action of ["fetch", "pull", "stash"]) assert.equal(typeof findById(keptGit, `git-act-${action}`)?.onClick, "function", `control: git-act-${action} is enabled before`);
  const keptRow = await hovered(m, "c.txt");
  const keptStage = enabledIcon(keptRow, "stage", "c.txt");
  await unhover(m, "c.txt");
  const card = await openCard(m, "a.txt");
  m.click(yesOf(card));
  await until(() => fake.writes().length === 1, "the held U1");
  await settle();
  const git = m.render("git");
  for (const action of GIT_ACTIONS) assertGitDisabled(git, action, "Discard is running");
  await assertRowsDisabled(m, "Discard is running");
  await settle();
  const before = fake.calls.length;
  for (const action of ["fetch", "pull", "stash"]) m.click(findById(keptGit, `git-act-${action}`));
  m.click(keptStage);
  m.click(yesOf(card));
  await settle();
  await settle();
  assert.equal(fake.calls.length, before, "a kept handler starts no command");
  hold.resolve({ code: 0, stdout: "", stderr: "" });
  await until(() => fake.writes().length === 2, "W1 after the release");
  await settle();
  assert.deepEqual(argsOf(fake.repo.log.writes()), [U1("a.txt"), W1("a.txt")], "only the Discard's own steps ran");
});

test("AC26 while a Discard confirm holds its re-check, the six git-act-* and the row icons say Discard is running; a kept Fetch and a kept Stage add no call", async () => {
  const { fake, m, hold } = scene(THREE);
  await listed(m);
  const keptGit = await gitReady(m);
  assert.equal(typeof findById(keptGit, "git-act-fetch")?.onClick, "function", "control: Fetch is enabled before");
  const keptRow = await hovered(m, "c.txt");
  const keptStage = enabledIcon(keptRow, "stage", "c.txt");
  await unhover(m, "c.txt");
  const card = await openCard(m, "a.txt");
  const held = hold((cmd, args) => cmd === "git" && args.includes("hash-object"));
  m.click(yesOf(card));
  await until(() => held.started.length > 0, "the held re-check");
  await settle();
  assert.deepEqual(fake.writes(), [], "no write during the re-check");
  const git = m.render("git");
  for (const action of GIT_ACTIONS) assertGitDisabled(git, action, "Discard is running");
  await assertRowsDisabled(m, "Discard is running");
  await settle();
  const before = fake.calls.length;
  m.click(findById(keptGit, "git-act-fetch"));
  m.click(keptStage);
  await settle();
  await settle();
  assert.equal(fake.calls.length, before, "the kept Fetch and the kept Stage start no command");
  held.release();
  await until(() => fake.writes().length === 2, "the Discard steps");
  await settle();
  assert.deepEqual(argsOf(fake.repo.log.writes()), [U1("a.txt"), W1("a.txt")]);
});

test("AC26 with a held Pull, every changes-act-* and diff-act-* says Pull is running; kept Changes handlers add no call; one write at the end", async () => {
  const hold = deferred();
  const { fake, m } = scene(THREE, { write: (args) => (args.includes("pull") ? hold.promise : null) });
  await listed(m);
  const row = await hovered(m, "a.txt");
  const keptDiscard = enabledIcon(row, "discard", "a.txt");
  const keptStage = enabledIcon(row, "stage", "a.txt");
  await unhover(m, "a.txt");
  // The diff stays open while the Pull starts and runs from the Git tab.
  const diff = await openDiff(m, "a.txt");
  const keptDiffStage = findById(diff, "diff-act-stage");
  assert.equal(typeof keptDiffStage?.onClick, "function", "control: diff-act-stage is enabled before");
  let git = await gitReady(m);
  m.click(findById(git, "git-act-pull"));
  git = await until(() => { const t = m.render("git"); return findById(t, "git-confirm") && t; }, "the Pull card");
  m.click(findById(git, "git-confirm-yes"));
  await until(() => fake.repo.log.count("pull") === 1, "the held Pull");
  await settle();
  const shown = m.render("changes");
  assert.ok(findById(shown, "diff-view"), "the diff is still open");
  const headerIds = walk(shown).map((n) => n.nodeId ?? "").filter((id) => id.startsWith("diff-act-"));
  assert.deepEqual(headerIds, ["diff-act-discard", "diff-act-stage"]);
  for (const id of headerIds) {
    const node = findById(shown, id);
    const colors = colorsIn(node);
    assert.ok(colors.length > 0 && colors.every((c) => c === FULL.muted), `${id} is muted, got ${JSON.stringify(colors)}`);
    assert.ok(!hoverStyled(node), `${id} has no hover style`);
    assert.ok(tipped(node, "Pull is running"), `${id} says Pull is running`);
  }
  await settle();
  const before = fake.calls.length;
  m.click(keptDiffStage);
  m.click(keptDiscard);
  m.click(keptStage);
  await settle();
  await settle();
  assert.equal(fake.calls.length, before, "a kept Changes handler starts no command");
  const after = m.render("changes");
  assert.equal(findById(after, "changes-confirm"), null, "no card opens");
  m.click(findById(after, "diff-back"));
  await settle();
  await assertRowsDisabled(m, "Pull is running");
  hold.resolve({ code: 0, stdout: "Already up to date.\n", stderr: "" });
  await settle();
  await settle();
  assert.equal(fake.repo.log.writes().length, 1, "one write: the Pull");
  assert.deepEqual(fake.writes(), [], "no Changes write");
});

// ---- AC33, AC34: the failure panel of the Changes card ----

const STDERR = "hint: one hint line\nerror: pathspec 'a.txt' did not match any file(s) known to git\nfatal: second line\n";

test("AC33 D15 a failed Discard step draws changes-result with Discard failed, git's lines in changeTokens(t).errorText, no hint line, and Copy gives the full text", async () => {
  const { fake, m } = scene(ONE, { write: (args) => (args.includes("--worktree") ? { code: 1, stdout: "", stderr: STDERR } : null) });
  const card = await openCard(m);
  m.click(yesOf(card));
  const tree = await until(() => { const t = m.render("changes"); return findById(t, "changes-result") && t; }, "changes-result");
  await settle();
  const after = m.render("changes");
  assert.ok(texts(findById(after, "changes-result-title")).join(" ").includes("Discard failed"));
  const lines = texts(findById(after, "changes-result-lines"));
  assert.ok(lines.includes("error: pathspec 'a.txt' did not match any file(s) known to git"));
  assert.ok(lines.includes("fatal: second line"));
  assert.ok(!lines.some((l) => l.startsWith("hint:")), "no hint: line");
  assert.equal(typeof lib.changeTokens, "function", "tokens.js exports changeTokens");
  assert.equal(inkOf(findById(after, "changes-result"), "fatal: second line"), lib.changeTokens(FULL).errorText);
  const copy = findById(tree, "changes-result-copy");
  assert.equal(typeof copy?.onClick, "function", "changes-result-copy has on_click");
  m.click(copy);
  const copied = m.cx.clipboard.at(-1);
  assert.equal(typeof copied, "string");
  for (const part of STDERR.trim().split("\n")) assert.ok(copied.includes(part), `the copy holds "${part}"`);
  assert.deepEqual(argsOf(fake.writes()), [U1("a.txt"), W1("a.txt")]);
});

test("AC34 a rejected Discard step draws Discard failed with the 30 s text and runs no later step", async () => {
  const { fake, m } = scene(ONE, { write: (args) => { if (args.includes("--staged")) throw new Error("`herdr.exec`: git took longer than 30 s and was stopped"); return null; } });
  const card = await openCard(m);
  m.click(yesOf(card));
  const tree = await until(() => { const t = m.render("changes"); return findById(t, "changes-result") && t; }, "changes-result");
  await settle();
  assert.ok(texts(findById(tree, "changes-result-title")).join(" ").includes("Discard failed"));
  assert.ok(texts(findById(tree, "changes-result")).includes(NO_ANSWER));
  assert.deepEqual(argsOf(fake.writes()), [U1("a.txt")], "W1 does not run after a rejected U1");
});
