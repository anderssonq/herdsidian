// Changes Discard on real repos (AC11, AC12, AC14, AC16, AC17, AC18, AC20; critical: data). Each test builds a temp
// repo with the real git, drives a ChangesGate as the tab does (press, open, confirm) over the kit's realIo, and checks
// the work tree and the index with plain git. The Trash is the kit's fake (a temp folder); the real Trash is never
// called. Written from the spec and the plan's `changes-gate.js` contract. The gate module loads lazily and after each
// fixture is checked, so a missing module fails each test on its own, after its repo is proven right.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, lstatSync, readFileSync, rmSync, cpSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempRepo, git, put, filesOf, indexOf, fakeTrash, realIo, cleanTemps } from "./support/changes-actions-kit.js";

const gateApi = () => import("../mods/herdsidian/changes-gate.js");

after(cleanTemps);

const NUL = "\0";
const show = (value) => JSON.stringify(value);
const BASE = "one\ntwo\nthree\nfour\nfive\n";
const STALE = "The file changed since you asked. Nothing was discarded.";
const CHANGED = "The file changed. Check again.";

// ---- Reading the repo with plain git (never the code under test) ----

const headOf = (dir) => {
  try { return git(dir, "rev-parse", "--verify", "-q", "HEAD").trim(); } catch { return null; }
};

// The Changes list as the tab drew it: one row per `git status --porcelain=v1 -z` entry, in git's order, and the
// HEAD commit of the same moment.
function readList(dir) {
  const parts = git(dir, "status", "--porcelain=v1", "-z").split(NUL);
  const rows = [];
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i]) continue;
    const xy = parts[i].slice(0, 2), path = parts[i].slice(3);
    rows.push(Object.freeze({ path, from: /[RC]/.test(xy) ? parts[++i] : null, xy }));
  }
  return Object.freeze({ rows: Object.freeze(rows), head: headOf(dir) });
}

// The row of `path` in the list, checked to have the XY the fixture means to build.
function rowOf(list, path, xy) {
  const row = list.rows.find((r) => r.path === path && r.xy === xy);
  assert.ok(row, `fixture: ${show(path)} is listed as ${show(xy)}; the list is ${show(list.rows)}`);
  return row;
}

const pathOfRecord = (record) => record.slice(record.indexOf("\t") + 1);
const indexEntry = (dir, path) => indexOf(dir).find((r) => pathOfRecord(r) === path) ?? null;
const inHead = (dir) => (headOf(dir) ? new Set(git(dir, "ls-tree", "-r", "-z", "--name-only", "HEAD").split(NUL).filter(Boolean)) : new Set());
const onDisk = (abs) => { try { lstatSync(abs); return true; } catch { return false; } };
const bytes = (dir, path) => readFileSync(join(dir, path));

// The empty output of a diff of one path, read literally.
const diffHead = (dir, path) => git(dir, "--literal-pathspecs", "diff", "HEAD", "--name-only", "-z", "--", path);
const diffCached = (dir, path) => git(dir, "--literal-pathspecs", "diff", "--cached", "--name-only", "-z", "--", path);

// The git sub-command of an exec call: the first word after -C <dir> and the leading options.
function subOf(args) {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "-C" || args[i] === "-c") { i++; continue; }
    if (!args[i].startsWith("-")) return args[i];
  }
  return null;
}
// The write calls of the io: git add, restore or rm. Read from the io's own call log after the steps.
const writesOf = (io) => io.calls.filter(([cmd, args]) => String(cmd).split("/").pop() === "git" && ["add", "restore", "rm"].includes(subOf(args)));

// ---- Driving the gate as the tab does ----

// press("discard") on a row of the list the tab drew, then open(). latest() answers from that list.
async function pressAndOpen(dir, list, row, io) {
  const { ChangesGate } = await gateApi();
  const gate = new ChangesGate(io);
  const latest = (path) => (list.rows.find((r) => r.path === path && r.xy === row.xy) ?? list.rows.find((r) => r.path === path))?.xy ?? null;
  const ctx = Object.freeze({ root: dir, on: null, head: list.head, op: null, latest, note: null });
  const pressed = gate.press("discard", row, ctx);
  const opened = pressed === "read" ? await gate.open() : null;
  return { gate, pressed, opened };
}

const whereOf = (dir) => Object.freeze({ cwd: dir, on: null });

// Every file on disk whose path is not in HEAD (untracked or only added), with its bytes: Discard may take these only
// to the Trash.
const notInHead = (dir) => { const head = inHead(dir); return Object.entries(filesOf(dir)).filter(([p]) => !head.has(p)); };

// AC18: each such file is still on disk with the same bytes, or it is in the fake Trash with those bytes.
function assertNoneRemoved(dir, away, trash) {
  for (const [path, before] of away) {
    const abs = join(dir, path);
    if (onDisk(abs)) assert.ok(bytes(dir, path).equals(before), `AC18: ${show(path)} is on disk with its bytes`);
    else assert.ok(trash.bytes(abs)?.equals(before), `AC18: ${show(path)} left the disk, so it is in the Trash with its last bytes`);
  }
}

// A confirmed Discard of the row (path, xy): press, open (a card), confirm. Checks AC18 on the way out.
async function discard(dir, path, xy, trash = fakeTrash()) {
  const list = readList(dir);
  const row = rowOf(list, path, xy);
  const io = realIo(dir, trash);
  const away = notInHead(dir);
  const { gate, pressed, opened } = await pressAndOpen(dir, list, row, io);
  assert.equal(pressed, "read", "press");
  assert.equal(opened, "card", "open");
  const out = await gate.confirm(whereOf(dir), null);
  assertNoneRemoved(dir, away, trash);
  return { gate, io, out, trash, row };
}

const assertDone = (out) => assert.equal(out?.kind, "done", `the Discard ran: ${show(out)}`);

// The outcome (and the gate's result panel) says `title` and holds `line`.
function assertSays(gate, out, title, line) {
  for (const [name, o] of [["returned", out], ["gate.result", gate.result]]) {
    assert.ok(o && typeof o === "object", `${name} is an outcome`);
    assert.equal(o.title, title, `${name} title`);
    assert.ok(Array.isArray(o.lines) && o.lines.includes(line), `${name} lines hold ${show(line)}: ${show(o.lines)}`);
  }
}

// The work tree and the index, to prove nothing was written.
const snapshot = (dir) => ({ files: filesOf(dir), index: indexOf(dir) });

// AC20: the path is back to HEAD in the work tree and the index.
function assertLikeHead(dir, path) {
  assert.equal(diffHead(dir, path), "", `git diff HEAD -- ${path} is empty`);
  assert.equal(diffCached(dir, path), "", `git diff --cached -- ${path} is empty`);
  assert.equal(readFileSync(join(dir, path), "utf8"), git(dir, "show", `HEAD:${path}`), `${path} has HEAD's bytes`);
}

// AC20: the path is in no index entry and its file is in the fake Trash with its last bytes.
function assertTrashed(dir, path, trash, last) {
  assert.equal(indexEntry(dir, path), null, `${path} is in no index entry`);
  assert.equal(onDisk(join(dir, path)), false, `${path} left the work tree`);
  assert.deepEqual(trash.calls, [join(dir, path)], "one Trash call, for <root>/<path>");
  assert.ok(trash.bytes(join(dir, path))?.equals(Buffer.from(last)), `${path} is in the Trash with its last bytes`);
}

// A repo with one commit of f.txt and keep.txt.
const committed = (files = {}) => tempRepo({ files: { "f.txt": BASE, "keep.txt": "keep\n", ...files }, commit: true });

// ---- Control for the whole file ----

test("control: a plain \" M\" Discard runs and restores the file from HEAD", async () => {
  const dir = committed();
  put(dir, "f.txt", "edited\n");
  const { out } = await discard(dir, "f.txt", " M");
  assertDone(out);
  assertLikeHead(dir, "f.txt");
});

// ---- AC20: tracked states, back to HEAD ----

const TRACKED = {
  " M": (dir) => put(dir, "f.txt", "edited\n"),
  "M ": (dir) => { put(dir, "f.txt", "staged\n"); git(dir, "add", "--", "f.txt"); },
  "MM": (dir) => { put(dir, "f.txt", "staged\n"); git(dir, "add", "--", "f.txt"); put(dir, "f.txt", "staged\nunstaged\n"); },
  " D": (dir) => rmSync(join(dir, "f.txt")),
  "D ": (dir) => git(dir, "rm", "-q", "--", "f.txt"),
  "MD": (dir) => { put(dir, "f.txt", "staged\n"); git(dir, "add", "--", "f.txt"); rmSync(join(dir, "f.txt")); },
};

for (const [xy, make] of Object.entries(TRACKED)) {
  test(`AC20 ${show(xy)}: after a confirmed Discard the file's bytes and index entry equal HEAD's`, async () => {
    const dir = committed();
    make(dir);
    const keep = snapshot(dir).index.filter((r) => pathOfRecord(r) === "keep.txt");
    const { out, trash } = await discard(dir, "f.txt", xy);
    assertDone(out);
    assertLikeHead(dir, "f.txt");
    assert.deepEqual(trash.calls, [], "a tracked Discard calls no Trash");
    assert.deepEqual(indexOf(dir).filter((r) => pathOfRecord(r) === "keep.txt"), keep, "keep.txt's index entry is the same");
  });
}

// ---- AC20: paths not in HEAD leave the index; their file goes to the Trash ----

const NEW = "new file\nline two\n";
const NOT_IN_HEAD = {
  "A ": (dir) => { put(dir, "n.txt", NEW); git(dir, "add", "--", "n.txt"); return NEW; },
  "AM": (dir) => { put(dir, "n.txt", NEW); git(dir, "add", "--", "n.txt"); put(dir, "n.txt", `${NEW}more\n`); return `${NEW}more\n`; },
  "AD": (dir) => { put(dir, "n.txt", NEW); git(dir, "add", "--", "n.txt"); rmSync(join(dir, "n.txt")); return null; },
  " A": (dir) => { put(dir, "n.txt", NEW); git(dir, "add", "-N", "--", "n.txt"); return NEW; },
  "??": (dir) => { put(dir, "n.txt", NEW); return NEW; },
};

for (const [xy, make] of Object.entries(NOT_IN_HEAD)) {
  test(`AC20 AC18 ${show(xy)} with commits: after a confirmed Discard n.txt is in no index entry and its file is in the Trash`, async () => {
    const dir = committed();
    const last = make(dir);
    const { out, trash } = await discard(dir, "n.txt", xy);
    assertDone(out);
    if (last === null) {
      assert.equal(indexEntry(dir, "n.txt"), null, "n.txt is in no index entry");
      assert.equal(onDisk(join(dir, "n.txt")), false, "n.txt is not on disk");
      assert.deepEqual(trash.calls, [], "no file on disk: no Trash call");
    } else {
      assertTrashed(dir, "n.txt", trash, last);
    }
    assertLikeHead(dir, "f.txt");
  });
}

for (const xy of ["A ", "AM", "AD", "??"]) {
  test(`AC20 AC18 ${show(xy)} in a repo with no commit: after a confirmed Discard n.txt is in no index entry and its file is in the Trash`, async () => {
    const dir = tempRepo({ files: { "other.txt": "other\n" } });
    git(dir, "add", "--", "other.txt");
    const last = NOT_IN_HEAD[xy](dir);
    const other = indexEntry(dir, "other.txt");
    const { out, trash } = await discard(dir, "n.txt", xy);
    assertDone(out);
    if (last === null) {
      assert.equal(indexEntry(dir, "n.txt"), null, "n.txt is in no index entry");
      assert.equal(onDisk(join(dir, "n.txt")), false, "n.txt is not on disk");
      assert.deepEqual(trash.calls, [], "no file on disk: no Trash call");
    } else {
      assertTrashed(dir, "n.txt", trash, last);
    }
    assert.equal(indexEntry(dir, "other.txt"), other, "other.txt keeps its index entry");
    assert.equal(readFileSync(join(dir, "other.txt"), "utf8"), "other\n");
  });
}

test("AC20 AC18 a staged rename: the old path is back from HEAD and the new path leaves the index for the Trash", async () => {
  const dir = committed({ "old.txt": BASE });
  git(dir, "mv", "--", "old.txt", "new.txt");
  const list = readList(dir);
  assert.equal(rowOf(list, "new.txt", "R ").from, "old.txt", "fixture: a rename of old.txt");
  const { out, trash } = await discard(dir, "new.txt", "R ");
  assertDone(out);
  assertLikeHead(dir, "old.txt");
  assertTrashed(dir, "new.txt", trash, BASE);
});

// A copy (status.renames=copies): git lists a copy only when its source changed too, so src.txt has a staged and an
// unstaged edit, and dup.txt is a staged copy of src.txt's HEAD bytes.
function copiedRepo() {
  const dir = committed({ "src.txt": BASE });
  git(dir, "config", "status.renames", "copies");
  put(dir, "dup.txt", BASE);
  put(dir, "src.txt", `${BASE}staged\n`);
  git(dir, "add", "--", "src.txt", "dup.txt");
  put(dir, "src.txt", `${BASE}staged\nunstaged\n`);
  const list = readList(dir);
  assert.equal(rowOf(list, "dup.txt", "C ").from, "src.txt", "fixture: dup.txt is a copy of src.txt");
  rowOf(list, "src.txt", "MM");
  return dir;
}

test("AC20 AC18 a copy: the copy leaves the index for the Trash", async () => {
  const dir = copiedRepo();
  const { out, trash } = await discard(dir, "dup.txt", "C ");
  assertDone(out);
  assertTrashed(dir, "dup.txt", trash, BASE);
});

test("AC17 a copy whose from has staged and unstaged edits: after the Discard, from has the same bytes and the same index entry", async () => {
  const dir = copiedRepo();
  const entry = indexEntry(dir, "src.txt");
  const before = bytes(dir, "src.txt");
  assert.notEqual(entry, null, "fixture: src.txt is in the index");
  const { out } = await discard(dir, "dup.txt", "C ");
  assertDone(out);
  assert.equal(indexEntry(dir, "src.txt"), entry, "src.txt's index entry is the same");
  assert.ok(bytes(dir, "src.txt").equals(before), "src.txt's bytes are the same");
  assert.notEqual(diffCached(dir, "src.txt"), "", "src.txt keeps its staged edit");
});

// ---- AC18: the Trash fails ----

test("AC18 \"A \": the Trash fails after the index step: the file stays on disk, untracked, and the result says so", async () => {
  const dir = committed();
  NOT_IN_HEAD["A "](dir);
  const { gate, out, trash } = await discard(dir, "n.txt", "A ", fakeTrash({ fail: "the Trash is full" }));
  assert.deepEqual(trash.calls, [join(dir, "n.txt")], "the Trash was asked for <root>/n.txt");
  assertSays(gate, out, "Discard failed", "n.txt is out of the index but still on disk: the Trash is full");
  assert.equal(readFileSync(join(dir, "n.txt"), "utf8"), NEW, "n.txt is on disk with its bytes");
  assert.ok(readList(dir).rows.some((r) => r.path === "n.txt" && r.xy === "??"), "n.txt is untracked now");
});

test("AC18 \"??\": the Trash fails: the file stays on disk, untracked, and the result says so", async () => {
  const dir = committed();
  NOT_IN_HEAD["??"](dir);
  const { gate, out, trash, io } = await discard(dir, "n.txt", "??", fakeTrash({ fail: "the Trash is full" }));
  assert.deepEqual(trash.calls, [join(dir, "n.txt")]);
  assertSays(gate, out, "Discard failed", "n.txt was not moved to the Trash: the Trash is full");
  assert.equal(readFileSync(join(dir, "n.txt"), "utf8"), NEW, "n.txt is on disk with its bytes");
  assert.ok(readList(dir).rows.some((r) => r.path === "n.txt" && r.xy === "??"), "n.txt is still untracked");
  assert.deepEqual(writesOf(io), [], "an untracked Discard runs no git write");
});

// ---- AC12: a change between the card and the confirm ----

test("AC12 an agent-like write between the card and the confirm keeps \" M\" and changes the content: nothing runs", async () => {
  const dir = committed();
  put(dir, "f.txt", "edited\n");
  const list = readList(dir);
  const io = realIo(dir, fakeTrash());
  const { gate, pressed, opened } = await pressAndOpen(dir, list, rowOf(list, "f.txt", " M"), io);
  assert.equal(pressed, "read");
  assert.equal(opened, "card");
  put(dir, "f.txt", "edited again by an agent\n");
  rowOf(readList(dir), "f.txt", " M");
  const before = snapshot(dir);
  const out = await gate.confirm(whereOf(dir), null);
  assertSays(gate, out, "Discard did not run", STALE);
  assert.equal(gate.card, null, "the card closed");
  assert.deepEqual(writesOf(io), [], "no git write");
  assert.deepEqual(io.trash.calls, [], "no Trash call");
  assert.deepEqual(snapshot(dir), before, "same work tree and index");
  assert.equal(readFileSync(join(dir, "f.txt"), "utf8"), "edited again by an agent\n");
});

test("AC12 a second git add between the card and the confirm changes the index blob with the same \"MM\": nothing runs", async () => {
  const dir = committed();
  TRACKED.MM(dir);
  const list = readList(dir);
  const io = realIo(dir, fakeTrash());
  const { gate, pressed, opened } = await pressAndOpen(dir, list, rowOf(list, "f.txt", "MM"), io);
  assert.equal(pressed, "read");
  assert.equal(opened, "card");
  const blob = indexEntry(dir, "f.txt");
  const work = bytes(dir, "f.txt");
  put(dir, "f.txt", "staged again by an agent\n");
  git(dir, "add", "--", "f.txt");
  // The work tree gets its old bytes back: only the index blob differs from the card.
  writeFileSync(join(dir, "f.txt"), work);
  rowOf(readList(dir), "f.txt", "MM");
  assert.notEqual(indexEntry(dir, "f.txt"), blob, "fixture: the index blob changed");
  assert.ok(bytes(dir, "f.txt").equals(work), "fixture: the work tree has the bytes it had at the card");
  const before = snapshot(dir);
  const out = await gate.confirm(whereOf(dir), null);
  assertSays(gate, out, "Discard did not run", STALE);
  assert.equal(gate.card, null, "the card closed");
  assert.deepEqual(writesOf(io), [], "no git write");
  assert.deepEqual(io.trash.calls, [], "no Trash call");
  assert.deepEqual(snapshot(dir), before, "same work tree and index");
});

// ---- AC14: a file came back at the path Discard would restore ----

test("AC14 a staged delete (\"D \") with a new file at the path made after the card: nothing runs", async () => {
  const dir = committed();
  TRACKED["D "](dir);
  const list = readList(dir);
  const io = realIo(dir, fakeTrash());
  const { gate, pressed, opened } = await pressAndOpen(dir, list, rowOf(list, "f.txt", "D "), io);
  assert.equal(pressed, "read");
  assert.equal(opened, "card");
  put(dir, "f.txt", "a new file\n");
  const before = snapshot(dir);
  const out = await gate.confirm(whereOf(dir), null);
  assertSays(gate, out, "Discard did not run", "f.txt exists on disk now. Nothing was restored.");
  assert.equal(gate.card, null, "the card closed");
  assert.deepEqual(writesOf(io), [], "no git write");
  assert.deepEqual(io.trash.calls, [], "no Trash call");
  assert.deepEqual(snapshot(dir), before, "same work tree and index");
  assert.equal(readFileSync(join(dir, "f.txt"), "utf8"), "a new file\n", "the new file has its bytes");
});

test("AC14 a staged delete (\"D \") with a new file at the path before the press: no card, nothing runs", async () => {
  const dir = committed();
  TRACKED["D "](dir);
  put(dir, "f.txt", "a new file\n");
  const list = readList(dir);
  const io = realIo(dir, fakeTrash());
  const before = snapshot(dir);
  const { gate, pressed, opened } = await pressAndOpen(dir, list, rowOf(list, "f.txt", "D "), io);
  assert.equal(pressed, "read");
  assert.notEqual(opened, "card");
  assertSays(gate, opened, "Discard did not run", "f.txt exists on disk now. Nothing was restored.");
  assert.equal(gate.card, null, "no card");
  assert.equal(await gate.confirm(whereOf(dir), null), null, "a confirm with no card runs nothing");
  assert.deepEqual(writesOf(io), [], "no git write");
  assert.deepEqual(io.trash.calls, [], "no Trash call");
  assert.deepEqual(snapshot(dir), before, "same work tree and index");
});

test("AC14 a staged rename with a new file at from made after the card: nothing runs", async () => {
  const dir = committed({ "old.txt": BASE });
  git(dir, "mv", "--", "old.txt", "new.txt");
  const list = readList(dir);
  const io = realIo(dir, fakeTrash());
  const { gate, pressed, opened } = await pressAndOpen(dir, list, rowOf(list, "new.txt", "R "), io);
  assert.equal(pressed, "read");
  assert.equal(opened, "card");
  put(dir, "old.txt", "old came back\n");
  const before = snapshot(dir);
  const out = await gate.confirm(whereOf(dir), null);
  assertSays(gate, out, "Discard did not run", "old.txt exists on disk now. Nothing was restored.");
  assert.equal(gate.card, null, "the card closed");
  assert.deepEqual(writesOf(io), [], "no git write");
  assert.deepEqual(io.trash.calls, [], "no Trash call");
  assert.deepEqual(snapshot(dir), before, "same work tree and index");
  assert.equal(readFileSync(join(dir, "old.txt"), "utf8"), "old came back\n", "the new file at from has its bytes");
});

test("AC14 a staged rename with a new file at from before the press: no card, nothing runs", async () => {
  const dir = committed({ "old.txt": BASE });
  git(dir, "mv", "--", "old.txt", "new.txt");
  put(dir, "old.txt", "old came back\n");
  const list = readList(dir);
  const io = realIo(dir, fakeTrash());
  const before = snapshot(dir);
  const { gate, pressed, opened } = await pressAndOpen(dir, list, rowOf(list, "new.txt", "R "), io);
  assert.equal(pressed, "read");
  assert.notEqual(opened, "card");
  assertSays(gate, opened, "Discard did not run", "old.txt exists on disk now. Nothing was restored.");
  assert.equal(gate.card, null, "no card");
  assert.deepEqual(writesOf(io), [], "no git write");
  assert.deepEqual(io.trash.calls, [], "no Trash call");
  assert.deepEqual(snapshot(dir), before, "same work tree and index");
});

// ---- AC11: the list is stale at the press ----

test("AC11 the row is \" M\" but the file was staged before the press: no card, nothing runs", async () => {
  const dir = committed();
  put(dir, "f.txt", "edited\n");
  const list = readList(dir);
  const row = rowOf(list, "f.txt", " M");
  git(dir, "add", "--", "f.txt");
  rowOf(readList(dir), "f.txt", "M ");
  const io = realIo(dir, fakeTrash());
  const before = snapshot(dir);
  const { gate, pressed, opened } = await pressAndOpen(dir, list, row, io);
  assert.equal(pressed, "read");
  assert.notEqual(opened, "card");
  assertSays(gate, opened, "Discard did not run", CHANGED);
  assert.equal(gate.card, null, "no card");
  assert.deepEqual(writesOf(io), [], "no git write");
  assert.deepEqual(snapshot(dir), before, "same work tree and index");
});

// ---- AC16: Discard touches only the paths of its row ----

const NFC = "ñandú.md".normalize("NFC");
const NFD = "ñandú.md".normalize("NFD");
const NAMES = ["a.txt", "a.txt.bak", "ab.txt", "x", "*.txt", "a?.txt", "[ab].txt", ":(top)x", ":/x", "with space.txt",
  "it's \"quoted\".txt", "$(x)", "-rf", "--force", "line\nbreak.txt", NFC, NFD, "A.txt"];

// The volume: does a name in another letter case, or in the other Unicode form, open the same file? (APFS: both.)
const volume = (() => {
  const dir = tempRepo();
  put(dir, "Probe.txt", "x");
  put(dir, NFC, "x");
  return { caseFolds: existsSync(join(dir, "probe.txt")), normFolds: existsSync(join(dir, NFD)) };
})();
// A twin that cannot be its own file here lives in the index only (and has no untracked copy).
const twin = (name) => (name === "A.txt" && volume.caseFolds) || (name === NFD && volume.normFolds);
const MODE = [
  volume.caseFolds ? "case folds: A.txt is in the index only" : "case kept: A.txt is a file",
  volume.normFolds ? "Unicode forms fold: the NFD name is in the index only" : "Unicode forms kept: the NFD name is a file",
].join("; ");

// Each name three ways: <name> with a staged and an unstaged edit ("MM"), <name>~s staged ("M "), <name>~u untracked.
const VARIANTS = [["", "MM"], ["~s", "M "], ["~u", "??"]];

let template = null;
// One repo with every name in every way it can take on this volume, built once and copied for each Discard.
function namesTemplate() {
  if (template) return template;
  const dir = tempRepo();
  const files = NAMES.filter((n) => !twin(n));
  for (const n of files) { put(dir, n, `base ${n}\n`); put(dir, `${n}~s`, `base ${n}~s\n`); }
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "base");
  for (const n of files) { put(dir, n, `staged ${n}\n`); put(dir, `${n}~s`, `staged ${n}~s\n`); }
  git(dir, "add", "-A");
  // The twins: index entries only, written with argv kept as given (git on macOS composes argv by default).
  for (const n of NAMES.filter(twin)) {
    for (const v of ["", "~s"]) {
      writeFileSync(join(dir, ".git", "twin-blob"), `twin ${n}${v}\n`);
      const blob = git(dir, "hash-object", "-w", "--no-filters", "--", ".git/twin-blob").trim();
      git(dir, "-c", "core.precomposeunicode=false", "update-index", "--add", "--cacheinfo", `100644,${blob},${n}${v}`);
    }
  }
  for (const n of files) { put(dir, n, `staged ${n}\nunstaged\n`); put(dir, `${n}~u`, `untracked ${n}\n`); }
  const list = readList(dir);
  for (const n of files) for (const [v, xy] of VARIANTS) rowOf(list, `${n}${v}`, xy);
  for (const n of NAMES.filter(twin)) for (const v of ["", "~s"]) assert.notEqual(indexEntry(dir, `${n}${v}`), null, `fixture: twin ${show(n + v)} is in the index`);
  template = dir;
  return dir;
}

// A fresh copy of the template repo.
function namesRepo() {
  const dir = tempRepo();
  rmSync(join(dir, ".git"), { recursive: true, force: true });
  cpSync(namesTemplate(), dir, { recursive: true });
  return dir;
}

const without = (records, path) => records.filter((r) => pathOfRecord(r) !== path);
function filesWithout(files, path) {
  const out = { ...files };
  delete out[path];
  return out;
}

// A name with a case or Unicode twin is refused by the twin guard (ruling A, every volume): here it is only a
// neighbour; its Discard is tested in changes-actions-twin.test.js.
const fold = (s) => s.normalize("NFD").toLowerCase();
const TARGETS = NAMES.filter((n) => NAMES.filter((m) => fold(m) === fold(n)).length === 1);
for (const name of TARGETS) {
  test(`AC16 (${MODE}) a Discard of ${show(name)}, ${show(`${name}~s`)} and ${show(`${name}~u`)} changes no other path in the work tree or the index`, async (t) => {
    t.diagnostic(`volume mode: ${MODE}`);
    for (const [v, xy] of VARIANTS) {
      const path = `${name}${v}`;
      const dir = namesRepo();
      const before = snapshot(dir);
      const last = bytes(dir, path);
      const { out, trash } = await discard(dir, path, xy);
      assertDone(out);
      // Control: the target itself did change, so "the others are the same" is not a Discard that ran nothing.
      if (xy === "??") {
        assert.equal(onDisk(join(dir, path)), false, `${show(path)} left the work tree`);
        assert.ok(trash.bytes(join(dir, path))?.equals(last), `${show(path)} is in the Trash with its bytes`);
      } else {
        assert.equal(diffHead(dir, path), "", `${show(path)} is like HEAD in the work tree`);
        assert.equal(diffCached(dir, path), "", `${show(path)} is like HEAD in the index`);
      }
      const after = snapshot(dir);
      assert.deepEqual(Object.keys(filesWithout(after.files, path)).sort(), Object.keys(filesWithout(before.files, path)).sort(), `${show(path)}: same other files`);
      for (const [other, data] of Object.entries(filesWithout(before.files, path))) {
        assert.ok(Buffer.isBuffer(data) && after.files[other].equals(data), `${show(path)}: ${show(other)} has the same bytes`);
      }
      assert.deepEqual(without(after.index, path), without(before.index, path), `${show(path)}: every other index entry is the same`);
    }
  });
}
