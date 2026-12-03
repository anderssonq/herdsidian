// Actions on the right file in two columns (critical, locked; AC19): in full width the list and the diff show together, so
// Stage, Unstage or Discard of one row must never touch the file that is open in the diff column, and the header's buttons
// must touch only that one. Every write is read from the fake git's exec log after the steps, or from the bytes and the
// index of a temp repo. The Discard at normal width is in PR 5's locked files. Written from the spec and the plan only.
import { state, settle, until, reset, wide, mountReal, mountBoth, fakeChanges, deferred, findById, walk, texts, tempRepo, put, git, filesOf,
  indexOf, cleanTemps, fakeCx, FULL } from "./support/changes-ide-kit.js";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";

// The stubs load with the kit, so the popup loads after it.
const { TextMenu } = await import("../mods/herdsidian/text-menu-view.js");

beforeEach(() => {
  reset();
  state.toasts = []; state.overlays = []; state.closed = []; state.props = {};
  state.viewport = { width: 1440, height: 900 };
});
after(cleanTemps);

const ROOT = "/work/repo";
const ACTIONS = ["discard", "stage", "unstage"];

// PR 5's binding arrays (`### The exact argument arrays`).
const G = ["-C", ROOT, "--literal-pathspecs"];
const S1 = (path) => [...G, "add", "--", path];
const U1 = (path) => [...G, "restore", "--source=HEAD", "--staged", "--", path];
const W1 = (path) => [...G, "restore", "--worktree", "--", path];
const STEPS = { discard: (path) => [U1(path), W1(path)], stage: (path) => [S1(path)], unstage: (path) => [U1(path)] };

const CARD_TEXT = (path) => `Discard all changes to ${path}? Staged and unstaged edits go back to the last commit. This cannot be undone.`;

// Every file has a staged and an unstaged part, so each row and the diff header offer the three actions.
const NAMES = ["a.txt", "b.txt", "c.txt"];
const TABLE = Object.fromEntries(NAMES.map((path) => [path, { xy: "MM", add: 1, del: 1 }]));

const patchOf = (path) => [`diff --git a/${path} b/${path}`, "index 1111111..2222222 100644", `--- a/${path}`, `+++ b/${path}`,
  "@@ -1 +1 @@", "-old", "+new", ""].join("\n");

// ---- Steps and reads, on fake and real git ----

const draw = (m) => m.render("changes");
const quiet = async () => { await settle(); await settle(); };
const ids = (tree) => walk(tree).map((n) => n.nodeId ?? "");

// The file the diff column's header names, and the rows drawn selected.
const openIn = (tree) => {
  const column = findById(tree, "changes-ide-diff");
  const header = column && findById(column, "diff-path");
  return header ? [...new Set(texts(header).filter((t) => NAMES.includes(t)))] : [];
};
const selectedIn = (tree) => walk(tree).filter((n) => (n.nodeId ?? "").startsWith("change-") && findById(n, "changes-ide-bar")).map((n) => n.nodeId.slice("change-".length));

function assertOpen(tree, path) {
  assert.deepEqual(openIn(tree), [path], `the diff column shows ${path}`);
  assert.deepEqual(selectedIn(tree), [path], `${path} is the one selected row`);
}

// Full width at 1200 px with the list read, and its frame checked. This is what is missing before the code exists.
async function twoColumns(m) {
  await wide(m);
  const tree = await until(() => { const t = draw(m); return findById(t, "change-a.txt") && findById(t, "change-b.txt") && t; }, "the rows");
  assert.ok(findById(tree, "changes-ide"), "two columns are drawn (changes-ide)");
  assert.ok(findById(tree, "changes-ide-list") && findById(tree, "changes-ide-diff"), "the list column and the diff column are drawn");
  return tree;
}

// A press of a row of the list. The list must still be there when a diff is open.
function pressRow(m, path) {
  const row = findById(draw(m), `change-${path}`);
  assert.ok(row, `the row of ${path} is in the list`);
  m.click(row);
}

// The header's buttons are drawn only once the diff is loaded (PR 5), so this waits for the loaded diff of `path`.
async function loaded(m, path) {
  const tree = await until(() => { const t = draw(m); return openIn(t).includes(path) && findById(t, "diff-act-discard") && t; }, `the loaded diff of ${path} in the diff column`);
  assertOpen(tree, path);
  return tree;
}

async function open(m, path) {
  pressRow(m, path);
  return loaded(m, path);
}

// The tree drawn with the pointer over the row of `path`: only then are its icons drawn (PR 5, AC1).
async function hovered(m, path) {
  m.hover(findById(draw(m), `change-${path}`), true);
  await settle();
  const tree = draw(m);
  assert.ok(ids(tree).some((id) => id.startsWith("changes-act-") && id.endsWith(`-${path}`)), `the pointer is over ${path}: its icons are drawn`);
  return tree;
}

function button(tree, id) {
  const node = findById(tree, id);
  assert.ok(node, `${id} is drawn`);
  assert.equal(typeof node.onClick, "function", `${id} has on_click`);
  return node;
}
const iconOf = (tree, action, path) => button(tree, `changes-act-${action}-${path}`);

// A click on a row's icon stops there: in the app it would go on to the row, and the row would open its file.
function pressIcon(m, node) {
  const before = m.stops.count;
  m.click(node);
  assert.ok(m.stops.count > before, "the click on the icon does not go on to the row");
}

// The Discard card, drawn once, in the band, and naming `path`.
async function cardFor(m, path) {
  const tree = await until(() => { const t = draw(m); return findById(t, "changes-confirm") && t; }, `the card of ${path}`);
  const band = findById(tree, "changes-ide-band");
  assert.ok(band, "changes-ide-band is drawn");
  assert.ok(findById(band, "changes-confirm"), "the card is in the band");
  assert.equal(ids(tree).filter((id) => id === "changes-confirm").length, 1, "the card is drawn once");
  assert.equal(cardText(tree), CARD_TEXT(path), `the card names ${path}`);
  return tree;
}
const cardText = (tree) => texts(findById(tree, "changes-confirm-text")).join("");
const yesOf = (tree) => button(tree, "changes-confirm-yes");

// ---- Fake git ----

// The fake git of TABLE and a wrapper over its exec: it answers the diff's patch read (git-kit answers it empty) and holds
// the calls a test picks with hold(match) until release().
async function scene() {
  const fake = fakeChanges({ root: ROOT, table: TABLE });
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
    const h = { match, started: [], release: () => { holds.splice(holds.indexOf(h), 1); gate.resolve(); }, promise: gate.promise };
    holds.push(h);
    return h;
  };
  const m = mountBoth({ theme: FULL });
  await twoColumns(m);
  return { fake, m, hold };
}

// Every write of the log (the kit's broad rule: what is not a known read is a write) is exactly `expected`, so no write
// names another file. Nothing went to the Trash.
function assertWrites(fake, expected, why) {
  const writes = fake.repo.log.writes();
  assert.deepEqual(writes.map(([, args]) => args), expected, why);
  for (const [cmd, , opts] of writes) {
    assert.equal(cmd, "git");
    assert.equal(opts?.on ?? null, null, "a local repo: on is null");
  }
  assert.deepEqual(fake.trashed, [], "nothing went to the Trash");
}

// Waits for the action's writes to end, then for any later one that should not be there.
async function ended(fake, m) {
  await until(() => fake.repo.log.writes().length > 0 && !m.lock.busy, "the write to end");
  await quiet();
}

// After the press of `action` on `path`: a Discard first asks, and its yes is pressed; then the writes are those of `path`.
async function finishOn(fake, m, action, path) {
  if (action === "discard") {
    const card = await cardFor(m, path);
    await quiet();
    assertWrites(fake, [], "no write before the confirm");
    m.click(yesOf(card));
  }
  await ended(fake, m);
  assertWrites(fake, STEPS[action](path), `${action} writes ${path} only`);
  const tree = draw(m);
  assert.equal(findById(tree, "changes-confirm"), null, "no card is left");
  assert.equal(findById(tree, "changes-result"), null, "a success draws no panel");
  return tree;
}

// The popup of the row, as Herdr opens it, then a press of one of its lines: it posts the request that consume() runs.
function chooseInMenu(m, path, action) {
  const before = state.overlays.length;
  m.rightClick(findById(draw(m), `change-${path}`));
  assert.equal(state.overlays.length, before + 1, "one popup opened");
  const overlay = state.overlays.at(-1);
  state.props = { overlay: overlay.id, textMenu: overlay.spec.props.textMenu };
  const cx = fakeCx(), menu = new TextMenu(cx);
  menu.render();
  menu.choose(action, cx);
}

// The second pair of each loop is the control: the same steps with the two files changed over write the other file.
for (const [shown, pressed] of [["a.txt", "b.txt"], ["b.txt", "a.txt"]]) {
  for (const action of ACTIONS) {
    test(`AC19 with ${shown} open, ${action} on the hover icon of ${pressed} writes ${pressed} only, and ${shown} stays open and selected`, async () => {
      const { fake, m } = await scene();
      await open(m, shown);
      pressIcon(m, iconOf(await hovered(m, pressed), action, pressed));
      if (action === "discard") assertOpen(await cardFor(m, pressed), shown);
      assertOpen(await finishOn(fake, m, action, pressed), shown);
    });

    test(`AC19 with ${shown} open, ${action} in the right-click menu of ${pressed} writes ${pressed} only, and ${shown} stays open and selected`, async () => {
      const { fake, m } = await scene();
      await open(m, shown);
      chooseInMenu(m, pressed, action);
      await quiet();
      assertWrites(fake, [], "the popup itself writes nothing");
      m.consume();
      assertOpen(await finishOn(fake, m, action, pressed), shown);
    });
  }
}

for (const action of ACTIONS) {
  test(`AC19 with a.txt open and the pointer over b.txt, the header's ${action} writes a.txt only`, async () => {
    const { fake, m } = await scene();
    await open(m, "a.txt");
    m.click(button(await hovered(m, "b.txt"), `diff-act-${action}`));
    assertOpen(await finishOn(fake, m, action, "a.txt"), "a.txt");
  });

  test(`AC19 the ${action} icon of b.txt kept from before a.txt was opened, pressed with a.txt open and the pointer over c.txt, writes b.txt only`, async () => {
    const { fake, m } = await scene();
    const kept = iconOf(await hovered(m, "b.txt"), action, "b.txt");
    await open(m, "a.txt");
    await hovered(m, "c.txt");
    m.click(kept);
    assertOpen(await finishOn(fake, m, action, "b.txt"), "a.txt");
  });
}

// ---- A kept header button, pressed after the open file moved on ----

const MOVES = [["a click on the row of b.txt", (m) => pressRow(m, "b.txt")], ["the key ]", (m) => m.key(draw(m), "]")]];

for (const [how, move] of MOVES) {
  for (const action of ACTIONS) {
    // Both answers are right: it acts on the file it was built for, or it does nothing. Any step on b.txt is the bug.
    test(`AC19 the header's ${action} of a.txt, kept and pressed after ${how} opened b.txt, acts on a.txt or does nothing`, async () => {
      const { fake, m } = await scene();
      const kept = button(await open(m, "a.txt"), `diff-act-${action}`);
      move(m);
      await loaded(m, "b.txt");
      m.click(kept);
      await quiet();
      await quiet();
      if (action === "discard") {
        assertWrites(fake, [], "no write before a confirm");
        const tree = draw(m);
        if (findById(tree, "changes-confirm")) {
          assert.equal(cardText(tree), CARD_TEXT("a.txt"), "a card names the file the button was built for");
          m.click(yesOf(tree));
          await ended(fake, m);
        }
      }
      const writes = fake.repo.log.writes();
      assertWrites(fake, writes.length ? STEPS[action]("a.txt") : [], "no write names b.txt");
      assertOpen(draw(m), "b.txt");
    });
  }

  test(`AC19 control: after ${how} opened b.txt, the header's own Discard writes b.txt only`, async () => {
    const { fake, m } = await scene();
    await open(m, "a.txt");
    move(m);
    m.click(button(await loaded(m, "b.txt"), "diff-act-discard"));
    assertOpen(await finishOn(fake, m, "discard", "b.txt"), "b.txt");
  });
}

test("AC19 the header's Discard of a.txt, kept and pressed while b.txt still loads over it, acts on a.txt or does nothing", async () => {
  const { fake, m, hold } = await scene();
  const kept = button(await open(m, "a.txt"), "diff-act-discard");
  const held = hold((cmd, args) => cmd === "git" && args.includes("-U3") && args.at(-1) === "b.txt");
  pressRow(m, "b.txt");
  await until(() => held.started.length > 0, "the held read of b.txt");
  m.click(kept);
  await quiet();
  await quiet();
  const tree = draw(m);
  if (findById(tree, "changes-confirm")) {
    assert.equal(cardText(tree), CARD_TEXT("a.txt"), "a card names the file the button was built for");
    m.click(yesOf(tree));
    await ended(fake, m);
  }
  const writes = fake.repo.log.writes();
  assertWrites(fake, writes.length ? STEPS.discard("a.txt") : [], "no write names b.txt");
  held.release();
  await loaded(m, "b.txt");
});

// ---- The open file changes while a Discard waits ----

// b.txt by its icon (a.txt open) and a.txt by the header: the card keeps its file when the diff column goes to c.txt.
const STARTS = [
  ["b.txt", "its icon", async (m) => pressIcon(m, iconOf(await hovered(m, "b.txt"), "discard", "b.txt"))],
  ["a.txt", "the header", async (m) => m.click(button(draw(m), "diff-act-discard"))],
];

for (const [path, from, press] of STARTS) {
  for (const which of ["kept from before", "drawn after"]) {
    test(`AC19 with the card of ${path} open (from ${from}), a row click opens c.txt: the card still names ${path}, and the yes ${which} the click writes ${path} only`, async () => {
      const { fake, m } = await scene();
      await open(m, "a.txt");
      await press(m);
      const before = await cardFor(m, path);
      await open(m, "c.txt");
      const now = await cardFor(m, path);
      assertWrites(fake, [], "the row click writes nothing");
      m.click(yesOf(which === "drawn after" ? now : before));
      await ended(fake, m);
      assertWrites(fake, STEPS.discard(path), `the confirm writes ${path} only`);
      assertOpen(draw(m), "c.txt");
    });
  }
}

const hashOfB = (cmd, args) => cmd === "git" && args.includes("hash-object") && args.at(-1) === "b.txt";

test("AC19 c.txt is opened while the press read of b.txt's Discard is held: the card then names b.txt, and its yes writes b.txt only", async () => {
  const { fake, m, hold } = await scene();
  await open(m, "a.txt");
  const tree = await hovered(m, "b.txt");
  const held = hold(hashOfB);
  pressIcon(m, iconOf(tree, "discard", "b.txt"));
  await until(() => held.started.length > 0, "the held press read");
  // The header's buttons may be disabled while the read runs, so this waits for the path only.
  pressRow(m, "c.txt");
  await until(() => openIn(draw(m)).includes("c.txt"), "c.txt in the diff column");
  held.release();
  assertOpen(await finishOn(fake, m, "discard", "b.txt"), "c.txt");
});

test("AC19 c.txt is opened while the re-check of b.txt's confirm is held: the writes are b.txt's only", async () => {
  const { fake, m, hold } = await scene();
  await open(m, "a.txt");
  pressIcon(m, iconOf(await hovered(m, "b.txt"), "discard", "b.txt"));
  const card = await cardFor(m, "b.txt");
  const held = hold(hashOfB);
  m.click(yesOf(card));
  await until(() => held.started.length > 0, "the held re-check");
  pressRow(m, "c.txt");
  await until(() => openIn(draw(m)).includes("c.txt"), "c.txt in the diff column");
  assertWrites(fake, [], "no write during the re-check");
  held.release();
  await ended(fake, m);
  assertWrites(fake, STEPS.discard("b.txt"), "the confirm writes b.txt only");
  assertOpen(draw(m), "c.txt");
});

// ---- Real git ----

// a.txt and b.txt committed, then edited. a.txt also has a staged part, so its index entry is neither HEAD's nor the disk's.
function editedRepo() {
  const dir = tempRepo({ files: { "a.txt": "a base\n", "b.txt": "b base\n" }, commit: true });
  put(dir, "a.txt", "a staged\n");
  git(dir, "add", "--", "a.txt");
  put(dir, "a.txt", "a staged\na not staged\n");
  put(dir, "b.txt", "b base\nb not staged\n");
  return dir;
}

const atHead = (dir, path) => Buffer.from(git(dir, "show", `HEAD:${path}`));
const entryOf = (dir, path) => indexOf(dir).find((line) => line.endsWith(`\t${path}`));
const blobOf = (dir, rev) => git(dir, "rev-parse", rev).trim();
const snapshot = (dir) => ({ files: filesOf(dir), index: indexOf(dir), head: blobOf(dir, "HEAD") });

// `drained`: no git command runs any more. The exec stub is shared by the whole file, so a read that outlives its test would
// reach the guard of the next one; each test waits for its last read, also when it fails.
async function realScene(t, shown) {
  const dir = editedRepo();
  assert.ok(!entryOf(dir, "a.txt").includes(blobOf(dir, "HEAD:a.txt")), "the index entry of a.txt differs from HEAD");
  const m = mountReal(dir, { theme: FULL });
  const run = state.exec;
  let running = 0;
  state.exec = async (...args) => {
    running++;
    try { return await run(...args); } finally { running--; }
  };
  const drained = async () => {
    let still = 0;
    await until(() => { still = running === 0 ? still + 1 : 0; return still === 3; }, "the last git command to end");
  };
  t.after(drained);
  await twoColumns(m);
  await open(m, shown);
  return { dir: m.dir, m, drained };
}

// Waits until the write that holds `word` was asked, the lock is free again and the list's new read is done.
async function realEnded({ m, drained }, word) {
  await until(() => m.calls.some(([cmd, args]) => cmd === "git" && args.includes(word)) && !m.lock.busy, `git ${word} to end`);
  await drained();
}

test("AC19 real git: with a.txt open, a confirmed Discard of b.txt restores b.txt; the bytes and the index entry of a.txt do not change", async (t) => {
  const real = await realScene(t, "a.txt"), { dir, m } = real;
  const before = snapshot(dir);
  pressIcon(m, iconOf(await hovered(m, "b.txt"), "discard", "b.txt"));
  const card = await cardFor(m, "b.txt");
  assert.deepEqual(snapshot(dir), before, "nothing changed before the confirm");
  m.click(yesOf(card));
  await realEnded(real, "--worktree");
  const now = snapshot(dir);
  assert.deepEqual(now.files["a.txt"], before.files["a.txt"], "the bytes of a.txt");
  assert.deepEqual(now.files, { ...before.files, "b.txt": atHead(dir, "b.txt") }, "b.txt is HEAD's, and no other file changed");
  assert.deepEqual(now.index, before.index, "the index did not change: the entry of b.txt was HEAD's already");
  assert.equal(now.head, before.head);
  assert.deepEqual(m.refused, []);
  assertOpen(await until(() => { const t = draw(m); return !findById(t, "change-b.txt") && t; }, "b.txt to leave the list"), "a.txt");
});

test("AC19 real git: with a.txt open, Stage on the row of b.txt changes the index entry of b.txt only", async (t) => {
  const real = await realScene(t, "a.txt"), { dir, m } = real;
  const before = snapshot(dir);
  pressIcon(m, iconOf(await hovered(m, "b.txt"), "stage", "b.txt"));
  await realEnded(real, "add");
  const now = snapshot(dir);
  const others = (index) => index.filter((line) => !line.endsWith("\tb.txt"));
  assert.deepEqual(others(now.index), others(before.index), "the entry of a.txt");
  assert.equal(git(dir, "show", ":b.txt"), "b base\nb not staged\n", "the index holds b.txt as it is on disk");
  assert.deepEqual(now.files, before.files, "no file on disk changed");
  assert.equal(now.head, before.head);
  assert.deepEqual(m.refused, []);
  assertOpen(draw(m), "a.txt");
});

test("AC19 real git, control: with b.txt open, a confirmed Discard of a.txt restores a.txt and its index entry; b.txt does not change", async (t) => {
  const real = await realScene(t, "b.txt"), { dir, m } = real;
  const before = snapshot(dir);
  pressIcon(m, iconOf(await hovered(m, "a.txt"), "discard", "a.txt"));
  m.click(yesOf(await cardFor(m, "a.txt")));
  await realEnded(real, "--worktree");
  const now = snapshot(dir);
  assert.deepEqual(now.files, { ...before.files, "a.txt": atHead(dir, "a.txt") }, "a.txt is HEAD's, and no other file changed");
  assert.ok(entryOf(dir, "a.txt").includes(blobOf(dir, "HEAD:a.txt")), "the index entry of a.txt is HEAD's");
  assert.equal(entryOf(dir, "b.txt"), before.index.find((line) => line.endsWith("\tb.txt")), "the index entry of b.txt");
  assert.equal(now.head, before.head);
  assert.deepEqual(m.refused, []);
  assertOpen(await until(() => { const t = draw(m); return !findById(t, "change-a.txt") && t; }, "a.txt to leave the list"), "b.txt");
});
