// Changes Discard and case twins (critical: data). Two index or list paths whose folded key
// (`normalize("NFD").toLowerCase()`) is the same can be one file on a folding volume (APFS), so a Discard of one
// would write or trash the other one's bytes. The ruling "case twins, Andersson chose A": the gate reads
// `git -C <root> ls-files -z` inside readFileState (press and confirm) and refuses with "Case twin of <Q>: use a
// terminal" on every volume. G1 to G4 run on temp repos with the real git; G5 uses a fake io. The gate module loads
// lazily, so a missing module fails each test on its own, after its repo is proven right.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, lstatSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { tempRepo, git, put, filesOf, indexOf, fakeTrash, realIo, cleanTemps } from "./support/changes-actions-kit.js";

after(cleanTemps);

const NUL = "\0";
const show = (value) => JSON.stringify(value);
const NOT_RUN = "Discard did not run";
const twinText = (other) => `Case twin of ${other}: use a terminal`;
const PRESS_STALE = "The file changed. Check again.";
const CONFIRM_STALE = "The file changed since you asked. Nothing was discarded.";

// ---- Real git: reading the repo with plain git (never the code under test) ----

const headOf = (dir) => {
  try { return git(dir, "rev-parse", "--verify", "-q", "HEAD").trim(); } catch { return null; }
};

// The Changes list as the tab drew it: one row per `git status --porcelain=v1 -z` entry, and the HEAD commit.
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
const onDisk = (abs) => { try { lstatSync(abs); return true; } catch { return false; } };
const bytes = (dir, path) => readFileSync(join(dir, path));
const snapshot = (dir) => ({ files: filesOf(dir), index: indexOf(dir) });

// The git sub-command of an exec call: the first word after -C <dir> and the leading options.
function subOf(args) {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "-C" || args[i] === "-c") { i++; continue; }
    if (!args[i].startsWith("-")) return args[i];
  }
  return null;
}
const writesOf = (io) => io.calls.filter(([cmd, args]) => String(cmd).split("/").pop() === "git" && ["add", "restore", "rm"].includes(subOf(args)));

// ---- Real git: driving the gate as the tab does ----

const gateApi = () => import("../mods/herdsidian/changes-gate.js");
const whereOf = (dir) => Object.freeze({ cwd: dir, on: null });

// press("discard") on a row of the list the tab drew, then open(). latest() answers from that list.
async function pressAndOpen(dir, list, row, io) {
  const { ChangesGate } = await gateApi();
  const gate = new ChangesGate(io);
  const latest = (path) => list.rows.find((r) => r.path === path)?.xy ?? null;
  const ctx = Object.freeze({ root: dir, on: null, head: list.head, op: null, latest, note: null });
  const pressed = gate.press("discard", row, ctx);
  const opened = pressed === "read" ? await gate.open() : null;
  return { gate, pressed, opened };
}

// The outcome (and the gate's result panel) says `title` and holds `line`.
function assertSays(gate, out, title, line) {
  for (const [name, o] of [["returned", out], ["gate.result", gate.result]]) {
    assert.ok(o && typeof o === "object", `${name} is an outcome: ${show(o)}`);
    assert.equal(o.kind, "not-run", `${name} kind`);
    assert.equal(o.title, title, `${name} title`);
    assert.ok(Array.isArray(o.lines) && o.lines.includes(line), `${name} lines hold ${show(line)}: ${show(o.lines)}`);
  }
}

// A Discard of `row` with a twin found at the press: no card, the line `line`, no write, no Trash call, the work
// tree and the index the same, and each name in `kept` has the same bytes and the same index entry.
async function assertRefused(dir, row, line, kept) {
  const list = readList(dir);
  const io = realIo(dir, fakeTrash());
  const before = snapshot(dir);
  const keptBefore = kept.map((name) => [name, onDisk(join(dir, name)) ? bytes(dir, name) : null, indexEntry(dir, name)]);
  const { gate, pressed, opened } = await pressAndOpen(dir, list, row, io);
  assert.equal(pressed, "read", "press");
  assert.notEqual(opened, "card", "no card opens");
  assertSays(gate, opened, NOT_RUN, line);
  assert.equal(gate.card, null, "no card");
  assert.equal(await gate.confirm(whereOf(dir), null), null, "a confirm with no card runs nothing");
  assert.deepEqual(writesOf(io), [], "no git write");
  assert.deepEqual(io.trash.calls, [], "no Trash call");
  assert.deepEqual(snapshot(dir), before, "same work tree and index");
  for (const [name, data, entry] of keptBefore) {
    if (data === null) assert.equal(onDisk(join(dir, name)), false, `${show(name)} is still not on disk`);
    else assert.ok(bytes(dir, name).equals(data), `${show(name)} has the same bytes`);
    assert.equal(indexEntry(dir, name), entry, `${show(name)} has the same index entry`);
  }
}

// ---- Real git: the volume and the twin fixtures ----

const NFC = "ñandú.md".normalize("NFC");
const NFD = "ñandú.md".normalize("NFD");

// The volume: does a name in another letter case, or in the other Unicode form, open the same file? (APFS: both.)
const volume = (() => {
  const dir = tempRepo();
  put(dir, "Probe.txt", "x");
  put(dir, NFC, "x");
  return { caseFolds: existsSync(join(dir, "probe.txt")), normFolds: existsSync(join(dir, NFD)) };
})();

// Each pair: the plain name, its odd twin, and whether this volume opens one file for both.
const PAIRS = [
  { kind: "case", plain: "a.txt", odd: "A.txt", folds: volume.caseFolds },
  { kind: "Unicode form", plain: NFC, odd: NFD, folds: volume.normFolds },
];
const modeOf = (pair) => (pair.folds ? `${pair.kind} folds: one file on disk for both names` : `${pair.kind} kept: two files on disk`);

// An index entry written with argv kept as given (git on macOS composes argv by default), as AC16 does.
function indexOnly(dir, name, text) {
  writeFileSync(join(dir, ".git", "twin-blob"), text);
  const blob = git(dir, "hash-object", "-w", "--no-filters", "--", ".git/twin-blob").trim();
  git(dir, "-c", "core.precomposeunicode=false", "update-index", "--add", "--cacheinfo", `100644,${blob},${name}`);
}

const BASE_PLAIN = "base plain\n", BASE_ODD = "base odd\n";
const EDIT_SHARED = "an unsaved edit of the shared file\n", EDIT_PLAIN = "an edit of the plain name\n", EDIT_ODD = "an edit of the odd name\n";

// HEAD holds both names. edit: "both" lists both as " M"; "odd" lists only the odd name (the plain one is clean).
// Where the volume folds, the work tree has one file (the plain name's) for both names.
function trackedTwins(pair, edit) {
  const dir = tempRepo();
  put(dir, pair.plain, BASE_PLAIN);
  git(dir, "add", "--", pair.plain);
  indexOnly(dir, pair.odd, BASE_ODD);
  if (!pair.folds) put(dir, pair.odd, BASE_ODD);
  git(dir, "commit", "-q", "-m", "base");
  assert.notEqual(indexEntry(dir, pair.plain), null, "fixture: the plain name is in the index");
  assert.notEqual(indexEntry(dir, pair.odd), null, "fixture: the odd name is in the index");
  if (pair.folds && edit === "both") put(dir, pair.plain, EDIT_SHARED);
  if (!pair.folds && edit === "both") put(dir, pair.plain, EDIT_PLAIN);
  if (!pair.folds) put(dir, pair.odd, EDIT_ODD);
  const list = readList(dir);
  rowOf(list, pair.odd, " M");
  if (edit === "both") rowOf(list, pair.plain, " M");
  else assert.equal(list.rows.some((r) => r.path === pair.plain), false, `fixture: the plain name is clean: ${show(list.rows)}`);
  return dir;
}

// HEAD holds the plain name, edited (" M"); the odd name is only in the index ("AM").
function indexOnlyTwin(pair) {
  const dir = tempRepo();
  put(dir, pair.plain, BASE_PLAIN);
  git(dir, "add", "--", pair.plain);
  git(dir, "commit", "-q", "-m", "base");
  put(dir, pair.plain, pair.folds ? EDIT_SHARED : EDIT_PLAIN);
  indexOnly(dir, pair.odd, BASE_ODD);
  if (!pair.folds) put(dir, pair.odd, EDIT_ODD);
  const list = readList(dir);
  rowOf(list, pair.plain, " M");
  rowOf(list, pair.odd, "AM");
  return dir;
}

// ---- Control: no twin, the builder's steps run ----

test("control (no twin): a \" M\" Discard of a.txt next to b.txt runs U1 then W1 and restores a.txt", async (t) => {
  t.diagnostic(`volume mode: ${modeOf(PAIRS[0])}; ${modeOf(PAIRS[1])}`);
  const dir = tempRepo({ files: { "a.txt": BASE_PLAIN, "b.txt": "b\n" }, commit: true });
  put(dir, "a.txt", EDIT_PLAIN);
  const list = readList(dir);
  const io = realIo(dir, fakeTrash());
  const neighbour = [bytes(dir, "b.txt"), indexEntry(dir, "b.txt")];
  const { gate, pressed, opened } = await pressAndOpen(dir, list, rowOf(list, "a.txt", " M"), io);
  assert.equal(pressed, "read");
  assert.equal(opened, "card", `a card opens: ${show(gate.result)}`);
  const out = await gate.confirm(whereOf(dir), null);
  assert.equal(out?.kind, "done", `the Discard ran: ${show(out)}`);
  const G = ["-C", dir, "--literal-pathspecs"];
  assert.deepEqual(writesOf(io).map(([, args]) => args), [
    [...G, "restore", "--source=HEAD", "--staged", "--", "a.txt"],
    [...G, "restore", "--worktree", "--", "a.txt"],
  ]);
  assert.deepEqual(io.trash.calls, []);
  assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), BASE_PLAIN, "a.txt has HEAD's bytes");
  assert.ok(bytes(dir, "b.txt").equals(neighbour[0]), "b.txt has the same bytes");
  assert.equal(indexEntry(dir, "b.txt"), neighbour[1], "b.txt has the same index entry");
});

// ---- G1 (case) and G2 (Unicode form): both names in HEAD ----

for (const pair of PAIRS) {
  const g = pair.kind === "case" ? "G1" : "G2";

  test(`${g} (${modeOf(pair)}) tracked ${pair.kind} twins, both edited: a Discard of the odd name ${show(pair.odd)} is refused`, async (t) => {
    t.diagnostic(`volume mode: ${modeOf(pair)}`);
    const dir = trackedTwins(pair, "both");
    const row = rowOf(readList(dir), pair.odd, " M");
    const plainBytes = bytes(dir, pair.plain);
    await assertRefused(dir, row, twinText(pair.plain), [pair.plain, pair.odd]);
    assert.ok(bytes(dir, pair.plain).equals(plainBytes), `${show(pair.plain)} still holds its edit`);
    assert.equal(readFileSync(join(dir, pair.plain), "utf8"), pair.folds ? EDIT_SHARED : EDIT_PLAIN);
  });

  test(`${g} (${modeOf(pair)}) tracked ${pair.kind} twins, only the odd name listed: a Discard of ${show(pair.odd)} is refused`, async (t) => {
    t.diagnostic(`volume mode: ${modeOf(pair)}`);
    const dir = trackedTwins(pair, "odd");
    const row = rowOf(readList(dir), pair.odd, " M");
    await assertRefused(dir, row, twinText(pair.plain), [pair.plain, pair.odd]);
    assert.equal(readFileSync(join(dir, pair.plain), "utf8"), BASE_PLAIN, `${show(pair.plain)} keeps its bytes`);
  });

  test(`${g} (${modeOf(pair)}) tracked ${pair.kind} twins, both edited: a Discard of the plain name ${show(pair.plain)} is refused`, async (t) => {
    t.diagnostic(`volume mode: ${modeOf(pair)}`);
    const dir = trackedTwins(pair, "both");
    const row = rowOf(readList(dir), pair.plain, " M");
    await assertRefused(dir, row, twinText(pair.odd), [pair.plain, pair.odd]);
    assert.equal(readFileSync(join(dir, pair.plain), "utf8"), pair.folds ? EDIT_SHARED : EDIT_PLAIN, `${show(pair.plain)} still holds its edit`);
  });
}

// ---- G3: the odd name only in the index ("AM"), next to the edited plain name ----

for (const pair of PAIRS) {
  test(`G3 (${modeOf(pair)}) an index-only ${pair.kind} twin: a Discard of the "AM" odd name ${show(pair.odd)} is refused`, async (t) => {
    t.diagnostic(`volume mode: ${modeOf(pair)}`);
    const dir = indexOnlyTwin(pair);
    const row = rowOf(readList(dir), pair.odd, "AM");
    await assertRefused(dir, row, twinText(pair.plain), [pair.plain, pair.odd]);
    assert.equal(readFileSync(join(dir, pair.plain), "utf8"), pair.folds ? EDIT_SHARED : EDIT_PLAIN, `${show(pair.plain)} still holds its edit`);
  });

  test(`G3 (${modeOf(pair)}) an index-only ${pair.kind} twin: a Discard of the " M" plain name ${show(pair.plain)} is refused`, async (t) => {
    t.diagnostic(`volume mode: ${modeOf(pair)}`);
    const dir = indexOnlyTwin(pair);
    const row = rowOf(readList(dir), pair.plain, " M");
    await assertRefused(dir, row, twinText(pair.odd), [pair.plain, pair.odd]);
    assert.equal(readFileSync(join(dir, pair.plain), "utf8"), pair.folds ? EDIT_SHARED : EDIT_PLAIN, `${show(pair.plain)} still holds its edit`);
  });
}

// ---- G4: a case-only rename (git mv a.txt A.txt) and an edit ----

// The index holds only A.txt, so ls-files shows no twin: where the volume folds, a.txt opens A.txt's file and AC14
// stops the Discard; where it does not, the rename is undone as any other rename.
const CASE_MODE = modeOf(PAIRS[0]);
test(`G4 (${CASE_MODE}) a case-only rename with an edit: ${volume.caseFolds ? "nothing runs and A.txt keeps its bytes" : "the rename is undone"}`, async (t) => {
  t.diagnostic(`volume mode: ${CASE_MODE}`);
  const dir = tempRepo({ files: { "a.txt": BASE_PLAIN, "keep.txt": "keep\n" }, commit: true });
  git(dir, "mv", "--", "a.txt", "A.txt");
  put(dir, "A.txt", EDIT_ODD);
  const list = readList(dir);
  const row = rowOf(list, "A.txt", "RM");
  assert.equal(row.from, "a.txt", "fixture: a rename of a.txt");
  assert.deepEqual(git(dir, "ls-files", "-z").split(NUL).filter(Boolean).sort(), ["A.txt", "keep.txt"], "fixture: the index holds A.txt, not a.txt");
  const keep = [bytes(dir, "keep.txt"), indexEntry(dir, "keep.txt")];
  if (volume.caseFolds) {
    await assertRefused(dir, row, "a.txt exists on disk now. Nothing was restored.", ["A.txt", "keep.txt"]);
    assert.equal(readFileSync(join(dir, "A.txt"), "utf8"), EDIT_ODD, "A.txt keeps its bytes");
  } else {
    const io = realIo(dir, fakeTrash());
    const { gate, pressed, opened } = await pressAndOpen(dir, list, row, io);
    assert.equal(pressed, "read");
    assert.equal(opened, "card", `a card opens: ${show(gate.result)}`);
    const out = await gate.confirm(whereOf(dir), null);
    assert.equal(out?.kind, "done", `the Discard ran: ${show(out)}`);
    assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), BASE_PLAIN, "a.txt is back with HEAD's bytes");
    assert.equal(indexEntry(dir, "A.txt"), null, "A.txt is in no index entry");
    assert.notEqual(indexEntry(dir, "a.txt"), null, "a.txt is in the index");
    assert.deepEqual(io.trash.calls, [join(dir, "A.txt")], "one Trash call, for <root>/A.txt");
    assert.equal(io.trash.bytes(join(dir, "A.txt"))?.toString("utf8"), EDIT_ODD, "A.txt is in the Trash with its edit");
  }
  assert.ok(bytes(dir, "keep.txt").equals(keep[0]), "keep.txt has the same bytes");
  assert.equal(indexEntry(dir, "keep.txt"), keep[1], "keep.txt has the same index entry");
});

// ---- G5: a fake io; the twin read at the press and at the confirm ----

// The modules load lazily, so a missing one fails each G5 test, not the file as one load error.
let WriteLock, ChangesGate;
const loaded = Promise.all([import("../mods/herdsidian/git-lock.js"), gateApi()]).then(
  ([lock, gate]) => { ({ WriteLock } = lock); ({ ChangesGate } = gate); return null; },
  (error) => error);
const fakeTest = (name, fn) => test(name, async (t) => { const error = await loaded; if (error) throw error; return fn(t); });

const ROOT = "/work/repo";
const HERE = Object.freeze({ cwd: ROOT, on: null });
const NO_NOTE = Object.freeze({ path: null, dirty: false });
const H = "1a2b3c4" + "d".repeat(33);
const G = ["-C", ROOT, "--literal-pathspecs"];
const U1 = (path) => [...G, "restore", "--source=HEAD", "--staged", "--", path];
const W1 = (path) => [...G, "restore", "--worktree", "--", path];
const S1 = (path) => [...G, "add", "--", path];

const hashOf = (token) => createHash("sha1").update(String(token)).digest("hex");
const base = (cmd) => String(cmd).split("/").pop();

// The kind of a call: a read ("dirs" "status" "hash" "exists" "ls-files") or anything else, which counts as a write.
const READS = new Set(["dirs", "status", "hash", "exists", "ls-files"]);
function kindOf(cmd, args) {
  if (base(cmd) === "sh") return "exists";
  if (base(cmd) !== "git") return base(cmd);
  const sub = subOf(args);
  return { "rev-parse": "dirs", status: "status", "hash-object": "hash" }[sub] ?? sub ?? "git";
}

const done = (stdout = "", stderr = "", code = 0) => ({ stdout, stderr, code });
const dot = (xy) => xy.replace(/ /g, ".");

// One v2 record of a table entry (two for a rename: the record, then its `from`).
function records(path, e) {
  if (e.xy === "??") return [`? ${path}`];
  const hH = hashOf(`${path}:head`), hI = hashOf(e.indexBlob ?? `${path}:index`);
  if (e.from) return [`2 ${dot(e.xy)} N... 100644 100644 100644 ${hH} ${hI} ${e.xy[0]}100 ${path}`, e.from];
  return [`1 ${dot(e.xy)} N... 100644 100644 100644 ${hH} ${hI} ${path}`];
}

// An io = { exec, readTextFile, trash } over a file table { [path]: { xy, indexBlob, disk } } and an index list.
// index: the paths `ls-files -z` prints; null (default) gives every table path that is not untracked.
// fail: read kinds that exit 128; reject: kinds whose exec rejects. Every exec is in `calls` as [cmd, args, opts].
function fakeIo(spec = {}) {
  const live = { root: ROOT, head: H, fail: [], reject: [], index: null, ...spec };
  const table = {};
  for (const [path, e] of Object.entries(spec.table ?? {})) table[path] = { ...e };
  const calls = [], trashed = [];
  const rel = (p) => (typeof p === "string" && p.startsWith(`${live.root}/`) ? p.slice(live.root.length + 1) : p);
  const diskOf = (p) => (table[p] ? table[p].disk ?? `${p}:disk` : "absent");
  const indexList = () => live.index ?? Object.entries(table).filter(([, e]) => e.xy !== "??").map(([p]) => p);
  return {
    calls, trashed, live, table,
    set: (patch) => { Object.assign(live, patch); },
    kinds: () => calls.map(([cmd, args]) => kindOf(cmd, args)),
    writes: () => calls.filter(([cmd, args]) => !READS.has(kindOf(cmd, args))),
    clear: () => { calls.length = 0; trashed.length = 0; },
    exec: async (cmd, args, opts) => {
      calls.push([cmd, args, opts]);
      const kind = kindOf(cmd, args);
      if (live.reject.includes(kind)) throw new Error(`fake ${kind} rejection`);
      if (!READS.has(kind)) return done();
      if (live.fail.includes(kind)) return done("", `fatal: fake ${kind} failure\n`, 128);
      if (kind === "dirs") return done(`${live.root}\n${live.root}/.git\n`);
      if (kind === "status") {
        const out = [`# branch.oid ${live.head}`, "# branch.head main"];
        for (const [path, e] of Object.entries(table)) if (e.xy) out.push(...records(path, e));
        return done(out.map((r) => r + NUL).join(""));
      }
      if (kind === "ls-files") return done(indexList().map((p) => p + NUL).join(""));
      if (kind === "hash") {
        const disk = diskOf(rel(args[args.indexOf("--") + 1]));
        if (["absent", "other", "unknown"].includes(disk)) return done("", "fatal: could not open the file\n", 128);
        return done(`${hashOf(disk)}\n`);
      }
      return diskOf(rel(args.at(-1))) === "absent" ? done("", "", 1) : done();
    },
    readTextFile: async () => null,
    trash: async (...args) => { trashed.push(args); return { ok: true, reason: null }; },
  };
}

const row = (path, xy, from = null) => Object.freeze({ path, from, xy });
const ctxOf = (io) => Object.freeze({ root: ROOT, on: null, head: H, op: null, latest: (path) => io.table[path]?.xy ?? null, note: NO_NOTE });
const panel = (outcome) => (outcome ? [outcome.title, ...(outcome.lines ?? [])] : []);

// A gate on its own lock over a table with a.txt edited (" M"); the index spec is the test's.
function gateOn(spec = {}) {
  const io = fakeIo({ table: { "a.txt": { xy: " M" } }, ...spec });
  const lock = new WriteLock();
  return { io, lock, gate: new ChangesGate(io, lock) };
}

// Nothing was written, nothing went to the Trash, no card, the lock is free.
function assertNothingRan(io, gate, lock) {
  assert.deepEqual(io.writes(), []);
  assert.deepEqual(io.trashed, []);
  assert.equal(gate.card, null);
  assert.equal(lock.running, null);
  assert.equal(lock.checking, null);
}

for (const [kind, twin] of [["case", "A.txt"], ["Unicode form", null]]) {
  fakeTest(`G5 a ${kind} twin that shows only at the confirm read: nothing runs and the tab says Case twin`, async () => {
    const plain = twin ? "a.txt" : NFC, odd = twin ?? NFD;
    const io = fakeIo({ table: { [plain]: { xy: " M" } }, index: [plain] });
    const lock = new WriteLock();
    const gate = new ChangesGate(io, lock);
    assert.equal(gate.press("discard", row(plain, " M"), ctxOf(io)), "read");
    assert.equal(await gate.open(), "card", `no twin at the press: a card opens: ${show(gate.result)}`);
    io.set({ index: [plain, odd] });
    io.clear();
    const out = await gate.confirm(HERE, NO_NOTE);
    assertNothingRan(io, gate, lock);
    assert.ok(io.kinds().includes("ls-files"), `the confirm read the index: ${io.kinds().join(" ")}`);
    assert.equal(out?.kind, "not-run");
    assert.equal(gate.result?.title, NOT_RUN, show(gate.result));
    assert.ok(panel(gate.result).includes(twinText(odd)), show(gate.result));
  });
}

fakeTest("G5 a twin in the index at the press: no card, nothing runs, and the tab says Case twin of A.txt", async () => {
  const { io, gate, lock } = gateOn({ index: ["A.txt", "a.txt"] });
  assert.equal(gate.press("discard", row("a.txt", " M"), ctxOf(io)), "read");
  assert.notEqual(await gate.open(), "card");
  assertNothingRan(io, gate, lock);
  assert.equal(gate.result?.kind, "not-run");
  assert.equal(gate.result?.title, NOT_RUN);
  assert.ok(panel(gate.result).includes(twinText("A.txt")), show(gate.result));
});

fakeTest("G5 a twin only in the status list (an untracked A.txt): no card, nothing runs, and the tab says Case twin of A.txt", async () => {
  const { io, gate, lock } = gateOn({ table: { "a.txt": { xy: " M" }, "A.txt": { xy: "??" } }, index: ["a.txt"] });
  assert.equal(gate.press("discard", row("a.txt", " M"), ctxOf(io)), "read");
  assert.notEqual(await gate.open(), "card");
  assertNothingRan(io, gate, lock);
  assert.equal(gate.result?.kind, "not-run");
  assert.equal(gate.result?.title, NOT_RUN);
  assert.ok(panel(gate.result).includes(twinText("A.txt")), show(gate.result));
});

// A staged rename of old.txt to new.txt; old.txt is not on disk, so AC14 does not stop it. Q is checked against `from` too.
const RENAMED = Object.freeze({ table: { "new.txt": { xy: "R ", from: "old.txt" } } });
const renamedRow = row("new.txt", "R ", "old.txt");

fakeTest("G5 a twin of the rename's from (Old.txt) in the index at the press: no card, nothing runs, and the tab says Case twin of Old.txt", async () => {
  const { io, gate, lock } = gateOn({ ...RENAMED, index: ["new.txt", "Old.txt"] });
  assert.equal(gate.press("discard", renamedRow, ctxOf(io)), "read");
  const out = await gate.open();
  assert.notEqual(out, "card");
  assertNothingRan(io, gate, lock);
  assert.equal(gate.result?.kind, "not-run");
  assert.equal(gate.result?.title, NOT_RUN);
  assert.ok(panel(gate.result).includes(twinText("Old.txt")), show(gate.result));
});

fakeTest("G5 control: the same rename with the index [new.txt] opens a card", async () => {
  const { io, gate } = gateOn({ ...RENAMED, index: ["new.txt"] });
  assert.equal(gate.press("discard", renamedRow, ctxOf(io)), "read");
  assert.equal(await gate.open(), "card", show(gate.result));
  assert.equal(gate.card?.path, "new.txt");
  assert.deepEqual(io.writes(), []);
});

fakeTest("G5 a twin of the rename's from that shows only at the confirm read: nothing runs and the tab says Case twin of Old.txt", async () => {
  const { io, gate, lock } = gateOn({ ...RENAMED, index: ["new.txt"] });
  assert.equal(gate.press("discard", renamedRow, ctxOf(io)), "read");
  assert.equal(await gate.open(), "card", show(gate.result));
  io.set({ index: ["new.txt", "Old.txt"] });
  io.clear();
  const out = await gate.confirm(HERE, NO_NOTE);
  assertNothingRan(io, gate, lock);
  assert.equal(out?.kind, "not-run");
  assert.equal(gate.result?.title, NOT_RUN, show(gate.result));
  assert.ok(panel(gate.result).includes(twinText("Old.txt")), show(gate.result));
});

for (const [name, spec] of [["fails (exit 128)", { fail: ["ls-files"] }], ["rejects", { reject: ["ls-files"] }]]) {
  fakeTest(`G5 the ls-files read ${name} at the press: no card, nothing runs, the file changed`, async () => {
    const { io, gate, lock } = gateOn({ index: ["a.txt"], ...spec });
    assert.equal(gate.press("discard", row("a.txt", " M"), ctxOf(io)), "read");
    assert.notEqual(await gate.open(), "card");
    assertNothingRan(io, gate, lock);
    assert.equal(gate.result?.title, NOT_RUN);
    assert.ok(panel(gate.result).includes(PRESS_STALE), show(gate.result));
  });

  fakeTest(`G5 the ls-files read ${name} at the confirm: nothing runs, nothing was discarded`, async () => {
    const { io, gate, lock } = gateOn({ index: ["a.txt"] });
    assert.equal(gate.press("discard", row("a.txt", " M"), ctxOf(io)), "read");
    assert.equal(await gate.open(), "card", show(gate.result));
    io.set(spec);
    io.clear();
    const out = await gate.confirm(HERE, NO_NOTE);
    assertNothingRan(io, gate, lock);
    assert.equal(out?.kind, "not-run");
    assert.ok(panel(gate.result).includes(CONFIRM_STALE), show(gate.result));
  });
}

fakeTest("G5 control: an empty ls-files answer is no twin; the card opens and the confirm runs U1 then W1", async () => {
  const { io, gate, lock } = gateOn({ index: [] });
  assert.equal(gate.press("discard", row("a.txt", " M"), ctxOf(io)), "read");
  assert.equal(await gate.open(), "card", show(gate.result));
  io.clear();
  const out = await gate.confirm(HERE, NO_NOTE);
  assert.equal(out?.kind, "done", show(out));
  assert.deepEqual(io.writes().map(([cmd, args, opts]) => [base(cmd), args, opts]), [["git", U1("a.txt"), { on: null }], ["git", W1("a.txt"), { on: null }]]);
  assert.equal(lock.running, null);
});

fakeTest("G5 control: an index of a.txt and b.txt is no twin; the confirm runs U1 then W1", async () => {
  const { io, gate } = gateOn({ index: ["a.txt", "b.txt"] });
  assert.equal(gate.press("discard", row("a.txt", " M"), ctxOf(io)), "read");
  assert.equal(await gate.open(), "card", show(gate.result));
  io.clear();
  assert.equal((await gate.confirm(HERE, NO_NOTE))?.kind, "done");
  assert.deepEqual(io.writes().map(([, args]) => args), [U1("a.txt"), W1("a.txt")]);
});

fakeTest("G5 the twin read is git -C <root> ls-files -z with { on }, names no file, and runs at the press and at the confirm", async () => {
  const { io, gate } = gateOn({ index: ["a.txt"] });
  assert.equal(gate.press("discard", row("a.txt", " M"), ctxOf(io)), "read");
  assert.equal(await gate.open(), "card");
  const atPress = io.calls.filter(([cmd, args]) => kindOf(cmd, args) === "ls-files");
  io.clear();
  await gate.confirm(HERE, NO_NOTE);
  const atConfirm = io.calls.filter(([cmd, args]) => kindOf(cmd, args) === "ls-files");
  for (const [when, calls] of [["press", atPress], ["confirm", atConfirm]]) {
    assert.equal(calls.length, 1, `one ls-files read at the ${when}`);
    const [cmd, args, opts] = calls[0];
    assert.equal(base(cmd), "git");
    assert.equal(args[args.indexOf("-C") + 1], ROOT);
    assert.ok(args.includes("-z"), args.join(" "));
    assert.equal(args.includes("a.txt"), false, `names no file: ${args.join(" ")}`);
    assert.equal(opts?.on, null);
  }
});

for (const [action, xy, steps] of [["stage", " M", [S1("a.txt")]], ["unstage", "M ", [U1("a.txt")]]]) {
  fakeTest(`G5 ${action} is not guarded: with A.txt in the index, ${action} of a.txt runs`, async () => {
    const { io, gate } = gateOn({ table: { "a.txt": { xy } }, index: ["A.txt", "a.txt"] });
    assert.equal(gate.press(action, row("a.txt", xy), ctxOf(io)), "run");
    const out = await gate.run();
    assert.equal(out?.kind, "done", show(out));
    assert.deepEqual(io.writes().map(([, args]) => args), steps);
  });
}
