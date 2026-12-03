// A folder is never discarded (ADR-0018; AC19; ruling "C0-C5 review, blocker", critical: data). A work tree in the
// state "other" (it exists but is not a readable file: a folder, a socket, an unreadable file) never passes a Discard:
// open() refuses it with the press's stale text, and at confirm "other" counts as changed. The proven bug: an added
// path (`AD`) or the new path of a rename (`RD`) that became a folder sent the whole folder, with files git does not
// list, to the Trash. Real git on temp repos (the kit's realIo and fake Trash), then a small fake io as in the gate
// test. Written from the spec, the plan's contracts and the rulings. The gate module loads lazily, so a missing module
// fails each test on its own.
import { test as nodeTest, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tempRepo, git, put, filesOf, indexOf, fakeTrash, realIo, cleanTemps } from "./support/changes-actions-kit.js";

let WriteLock, ChangesGate;
const loaded = Promise.all([import("../mods/herdsidian/git-lock.js"), import("../mods/herdsidian/changes-gate.js")]).then(
  ([lock, gate]) => { ({ WriteLock } = lock); ({ ChangesGate } = gate); return null; },
  (error) => error);
const test = (name, fn) => nodeTest(name, async (t) => { const error = await loaded; if (error) throw error; return fn(t); });

after(cleanTemps);

const NUL = "\0";
const show = (value) => JSON.stringify(value);

// The plan's texts, word for word.
const NOT_RUN = "Discard did not run";
const PRESS_STALE = "The file changed. Check again.";
const CONFIRM_STALE = "The file changed since you asked. Nothing was discarded.";

// The plan's exact argument arrays, for a root.
const G = (root) => ["-C", root, "--literal-pathspecs"];
const S1 = (root, path) => [...G(root), "add", "--", path];
const U1 = (root, path) => [...G(root), "restore", "--source=HEAD", "--staged", "--", path];
const U2 = (root, from, path) => [...G(root), "restore", "--source=HEAD", "--staged", "--", from, path];
const U3 = (root, path) => [...G(root), "rm", "--cached", "--", path];
const W1 = (root, path) => [...G(root), "restore", "--worktree", "--", path];

const base = (cmd) => String(cmd).split("/").pop();

// The git sub-command: the first word after the leading options (-C and -c take a value).
function subOf(args) {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "-C" || args[i] === "-c") { i++; continue; }
    if (args[i].startsWith("-")) continue;
    return args[i];
  }
  return null;
}

// The outcome (and the gate's result panel) says `title` and holds `line`.
function assertSays(gate, out, title, line) {
  for (const [name, o] of [["returned", out], ["gate.result", gate.result]]) {
    assert.ok(o && typeof o === "object", `${name} is an outcome: ${show(o)}`);
    assert.equal(o.title, title, `${name} title`);
    assert.ok(Array.isArray(o.lines) && o.lines.includes(line), `${name} lines hold ${show(line)}: ${show(o.lines)}`);
  }
}

// =====================================================================================================================
// Real git
// =====================================================================================================================

const BASE = "one\ntwo\nthree\n";
const PRECIOUS = "a file git does not list\n";

const headOf = (dir) => {
  try { return git(dir, "rev-parse", "--verify", "-q", "HEAD").trim(); } catch { return null; }
};

// The Changes list as the tab drew it: one row per `git status --porcelain=v1 -z` entry, in git's order.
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

function rowOf(list, path, xy) {
  const row = list.rows.find((r) => r.path === path && r.xy === xy);
  assert.ok(row, `fixture: ${show(path)} is listed as ${show(xy)}; the list is ${show(list.rows)}`);
  return row;
}

const writesOf = (io) => io.calls.filter(([cmd, args]) => base(cmd) === "git" && ["add", "restore", "rm"].includes(subOf(args)));
const realWrites = (io) => writesOf(io).map(([, args, opts]) => [args, opts]);
const snapshot = (dir) => ({ files: filesOf(dir), index: indexOf(dir) });
const isFolder = (abs) => { try { return lstatSync(abs).isDirectory(); } catch { return false; } };
const whereOf = (dir) => Object.freeze({ cwd: dir, on: null });

// press("discard") on a row of the list the tab drew, then open(), as the tab drives the gate.
async function pressAndOpen(dir, list, row, io) {
  const gate = new ChangesGate(io);
  const latest = (path) => (list.rows.find((r) => r.path === path && r.xy === row.xy) ?? list.rows.find((r) => r.path === path))?.xy ?? null;
  const ctx = Object.freeze({ root: dir, on: null, head: list.head, op: null, latest, note: null });
  const pressed = gate.press("discard", row, ctx);
  const opened = pressed === "read" ? await gate.open() : null;
  return { gate, pressed, opened };
}

// A repo with commits (f.txt) or with no commit (f.txt staged only).
const repoOf = (commit) => {
  const dir = tempRepo({ files: { "f.txt": BASE }, commit });
  if (!commit) git(dir, "add", "--", "f.txt");
  return dir;
};

// Replaces the file at `path` with a folder that holds one file git does not list.
function folderAt(dir, path) {
  rmSync(join(dir, path), { force: true });
  mkdirSync(join(dir, path));
  put(dir, `${path}/precious.txt`, PRECIOUS);
}

// The refusal at the press, checked on the gate, the io and the bytes of the work tree and the index.
async function assertRefusedAtPress(dir, path, xy) {
  const list = readList(dir);
  const row = rowOf(list, path, xy);
  assert.ok(isFolder(join(dir, path)), `fixture: ${path} is a folder`);
  const io = realIo(dir, fakeTrash());
  const before = snapshot(dir);
  const { gate, pressed, opened } = await pressAndOpen(dir, list, row, io);
  assert.equal(pressed, "read", "press");
  assert.notEqual(opened, "card", "open() opens no card");
  assert.equal(gate.card, null, "no card");
  assertSays(gate, opened, NOT_RUN, PRESS_STALE);
  assert.equal(await gate.confirm(whereOf(dir), null), null, "a confirm with no card runs nothing");
  assert.deepEqual(writesOf(io), [], "no git write");
  assert.deepEqual(io.trash.calls, [], "no Trash call");
  assert.deepEqual(snapshot(dir), before, "same work tree and index");
  assert.ok(isFolder(join(dir, path)), `${path} is still a folder`);
  assert.equal(readFileSync(join(dir, path, "precious.txt"), "utf8"), PRECIOUS, "the unlisted file is there with its bytes");
}

// ---- The added path that became a folder (`AD`) ----

for (const commit of [true, false]) {
  const repo = commit ? "with commits" : "with no commit";

  test(`real git, ${repo}: an added x (AD) that became a folder with an unlisted file opens no card and runs nothing`, async () => {
    const dir = repoOf(commit);
    put(dir, "x", BASE);
    git(dir, "add", "--", "x");
    folderAt(dir, "x");
    await assertRefusedAtPress(dir, "x", "AD");
  });

  test(`real git, ${repo}, control: the same added x still a file (A ) opens a card and runs the index step, then the Trash of x`, async () => {
    const dir = repoOf(commit);
    put(dir, "x", BASE);
    git(dir, "add", "--", "x");
    const list = readList(dir);
    const row = rowOf(list, "x", "A ");
    const trash = fakeTrash();
    const io = realIo(dir, trash);
    const { gate, pressed, opened } = await pressAndOpen(dir, list, row, io);
    assert.equal(pressed, "read");
    assert.equal(opened, "card");
    const out = await gate.confirm(whereOf(dir), null);
    assert.equal(out?.kind, "done", show(out));
    assert.deepEqual(realWrites(io), [[commit ? U1(dir, "x") : U3(dir, "x"), { on: null }]]);
    assert.deepEqual(trash.calls, [join(dir, "x")], "one Trash call, for <root>/x");
    assert.ok(trash.bytes(join(dir, "x"))?.equals(Buffer.from(BASE)), "x is in the Trash with its bytes");
  });
}

test("real git: an AD card for an absent x, then x becomes a folder before the confirm: nothing runs", async () => {
  const dir = repoOf(true);
  put(dir, "x", BASE);
  git(dir, "add", "--", "x");
  rmSync(join(dir, "x"));
  const list = readList(dir);
  const io = realIo(dir, fakeTrash());
  const { gate, pressed, opened } = await pressAndOpen(dir, list, rowOf(list, "x", "AD"), io);
  assert.equal(pressed, "read");
  assert.equal(opened, "card");
  folderAt(dir, "x");
  rowOf(readList(dir), "x", "AD");
  const before = snapshot(dir);
  const out = await gate.confirm(whereOf(dir), null);
  assertSays(gate, out, NOT_RUN, CONFIRM_STALE);
  assert.equal(gate.card, null, "the card closed");
  assert.deepEqual(writesOf(io), [], "no git write");
  assert.deepEqual(io.trash.calls, [], "no Trash call");
  assert.deepEqual(snapshot(dir), before, "same work tree and index");
  assert.equal(readFileSync(join(dir, "x", "precious.txt"), "utf8"), PRECIOUS);
});

// ---- The new path of a rename that became a folder (`RD`) ----

test("real git: a renamed row (RD) whose new path became a folder with an unlisted file opens no card and runs nothing", async () => {
  const dir = tempRepo({ files: { "f.txt": BASE, "old.txt": BASE }, commit: true });
  git(dir, "mv", "--", "old.txt", "new.txt");
  folderAt(dir, "new.txt");
  assert.equal(rowOf(readList(dir), "new.txt", "RD").from, "old.txt", "fixture: a rename of old.txt");
  await assertRefusedAtPress(dir, "new.txt", "RD");
});

test("real git, control: the same rename with new.txt still a file (R ) opens a card and runs U2, W1 on old.txt, then the Trash of new.txt", async () => {
  const dir = tempRepo({ files: { "f.txt": BASE, "old.txt": BASE }, commit: true });
  git(dir, "mv", "--", "old.txt", "new.txt");
  const list = readList(dir);
  const row = rowOf(list, "new.txt", "R ");
  assert.equal(row.from, "old.txt", "fixture: a rename of old.txt");
  const trash = fakeTrash();
  const io = realIo(dir, trash);
  const { gate, pressed, opened } = await pressAndOpen(dir, list, row, io);
  assert.equal(pressed, "read");
  assert.equal(opened, "card");
  const out = await gate.confirm(whereOf(dir), null);
  assert.equal(out?.kind, "done", show(out));
  assert.deepEqual(realWrites(io), [[U2(dir, "old.txt", "new.txt"), { on: null }], [W1(dir, "old.txt"), { on: null }]]);
  assert.deepEqual(trash.calls, [join(dir, "new.txt")], "one Trash call, for <root>/new.txt");
  assert.equal(readFileSync(join(dir, "old.txt"), "utf8"), BASE, "old.txt is back");
});

// =====================================================================================================================
// A fake io (the pattern of changes-actions-gate.test.js)
// =====================================================================================================================

const ROOT = "/work/repo";
const HERE = Object.freeze({ cwd: ROOT, on: null });
const NO_NOTE = Object.freeze({ path: null, dirty: false });
const H = "1a2b3c4" + "d".repeat(33);

const hashOf = (token) => createHash("sha1").update(String(token)).digest("hex");

const READS = new Set(["dirs", "status", "hash", "exists", "ls-files"]);
function kindOf(cmd, args) {
  if (base(cmd) === "sh") return "exists";
  if (base(cmd) !== "git") return base(cmd);
  const sub = subOf(args);
  return { "rev-parse": "dirs", status: "status", "hash-object": "hash" }[sub] ?? sub ?? "git";
}

const done = (stdout = "", stderr = "", code = 0) => ({ stdout, stderr, code });
const dot = (xy) => xy.replace(/ /g, ".");

function records(path, e) {
  if (e.xy === "??") return [`? ${path}`];
  const mode = e.mode ?? "100644";
  const hH = hashOf(`${path}:head`), hI = hashOf(e.indexBlob ?? `${path}:index`);
  if (e.from) return [`2 ${dot(e.xy)} N... ${mode} ${mode} ${mode} ${hH} ${hI} ${e.xy[0]}100 ${path}`, e.from];
  return [`1 ${dot(e.xy)} N... ${mode} ${mode} ${mode} ${hH} ${hI} ${path}`];
}

function status2(live, table) {
  const out = [`# branch.oid ${live.head ?? "(initial)"}`, "# branch.head main"];
  for (const [path, e] of Object.entries(table)) if (e.xy) out.push(...records(path, e));
  return out.map((r) => r + NUL).join("");
}

// An io = { exec, readTextFile, trash } over a file table { [path]: { xy, from, indexBlob, disk } }. `disk`: "absent",
// "other" (exists, not a readable file: the existence check exits 0 and hash-object exits 128), or a token: a file whose
// hash-object prints hashOf(token); default `<path>:disk`. A path not in the table is absent.
function fakeIo(spec = {}) {
  const live = { root: ROOT, head: H, ...spec };
  const table = {};
  for (const [path, e] of Object.entries(spec.table ?? {})) table[path] = { ...e };
  const calls = [], trashed = [];
  const rel = (p) => (typeof p === "string" && p.startsWith(`${live.root}/`) ? p.slice(live.root.length + 1) : p);
  const diskOf = (p) => (table[p] ? table[p].disk ?? `${p}:disk` : "absent");
  return {
    calls, trashed, live, table,
    setFile: (patch) => { for (const [path, fields] of Object.entries(patch)) table[path] = { ...(table[path] ?? {}), ...fields }; },
    writes: () => calls.filter(([cmd, args]) => !READS.has(kindOf(cmd, args))),
    clear: () => { calls.length = 0; trashed.length = 0; },
    exec: async (cmd, args, opts) => {
      calls.push([cmd, args, opts]);
      const kind = kindOf(cmd, args);
      if (!READS.has(kind)) return done();
      if (kind === "dirs") return done(`${live.root}\n${live.root}/.git\n`);
      if (kind === "status") return done(status2(live, table));
      if (kind === "ls-files") return done("");
      if (kind === "hash") {
        const at = args.indexOf("--");
        const path = rel(at >= 0 ? args[at + 1] : args.at(-1));
        const disk = diskOf(path);
        if (disk === "absent" || disk === "other") return done("", `fatal: could not open '${path}' for reading\n`, 128);
        return done(`${hashOf(disk)}\n`);
      }
      return diskOf(rel(args.at(-1))) === "absent" ? done("", "", 1) : done();
    },
    readTextFile: async () => null,
    trash: async (abs) => {
      trashed.push(abs);
      if (table[rel(abs)]) table[rel(abs)].disk = "absent";
      return { ok: true, reason: null };
    },
  };
}

const row = (path, xy, from = null) => Object.freeze({ path, from, xy });

// Every Discard class that writes the work tree (W1) or calls the Trash, with its row, its table (the path a regular
// file) and the steps the plan's table gives for an unchanged card.
const CLASSES = {
  modified: { row: row("a.txt", " M"), table: { "a.txt": { xy: " M" } },
    steps: [U1(ROOT, "a.txt"), W1(ROOT, "a.txt")], trash: [] },
  partly: { row: row("a.txt", "MM"), table: { "a.txt": { xy: "MM" } },
    steps: [U1(ROOT, "a.txt"), W1(ROOT, "a.txt")], trash: [] },
  added: { row: row("new.txt", "A "), table: { "new.txt": { xy: "A " } },
    steps: [U1(ROOT, "new.txt")], trash: [`${ROOT}/new.txt`] },
  renamed: { row: row("new.txt", "R ", "old.txt"), table: { "new.txt": { xy: "R ", from: "old.txt" } },
    steps: [U2(ROOT, "old.txt", "new.txt"), W1(ROOT, "old.txt")], trash: [`${ROOT}/new.txt`] },
  copied: { row: row("copy.txt", "C ", "orig.txt"), table: { "copy.txt": { xy: "C ", from: "orig.txt" }, "orig.txt": {} },
    steps: [U1(ROOT, "copy.txt")], trash: [`${ROOT}/copy.txt`] },
  untracked: { row: row("x.txt", "??"), table: { "x.txt": { xy: "??" } },
    steps: [], trash: [`${ROOT}/x.txt`] },
};

const ctxOf = (io) => Object.freeze({ root: io.live.root, on: null, head: io.live.head, op: null,
  latest: (path) => io.table[path]?.xy ?? null, note: NO_NOTE });

// A gate on its own lock over a class's table, with the row's path in the disk state `disk` (none: a regular file).
function gateOn(name, disk = null) {
  const c = CLASSES[name];
  const io = fakeIo({ table: c.table });
  if (disk !== null) io.setFile({ [c.row.path]: { disk } });
  const lock = new WriteLock();
  return { io, lock, gate: new ChangesGate(io, lock), row: c.row };
}

// An open card over a regular file; the log starts empty.
async function cardFor(name) {
  const g = gateOn(name);
  assert.equal(g.gate.press("discard", g.row, ctxOf(g.io)), "read");
  assert.equal(await g.gate.open(), "card");
  assert.equal(g.gate.card?.path, g.row.path);
  g.io.clear();
  return g;
}

const panel = (outcome) => (outcome ? [outcome.title, ...(outcome.lines ?? [])] : []);
const gitWrites = (io) => io.writes().map(([cmd, args, opts]) => [base(cmd), args, opts]);

function assertNothingRan(io, gate, lock) {
  assert.deepEqual(io.writes(), [], "no write");
  assert.deepEqual(io.trashed, [], "no Trash call");
  assert.equal(gate.card, null, "no card");
  assert.equal(lock.running, null);
  assert.equal(lock.checking, null);
}

// ---- At the press ----

for (const name of Object.keys(CLASSES)) {
  test(`fake io: a ${name} row whose path is "other" at the press opens no card, runs nothing and says the file changed`, async () => {
    const { io, gate, lock, row: r } = gateOn(name, "other");
    assert.equal(gate.press("discard", r, ctxOf(io)), "read");
    const answer = await gate.open();
    assert.notEqual(answer, "card");
    assertNothingRan(io, gate, lock);
    assert.equal(gate.result?.title, NOT_RUN, show(gate.result));
    assert.ok(panel(gate.result).includes(PRESS_STALE), show(gate.result));
    assert.equal(await gate.confirm(HERE, NO_NOTE), null, "a confirm with no card runs nothing");
    assertNothingRan(io, gate, lock);
  });

  test(`fake io, control: the same ${name} row with a regular file at the press opens a card`, async () => {
    const { io, gate, row: r } = gateOn(name);
    assert.equal(gate.press("discard", r, ctxOf(io)), "read");
    assert.equal(await gate.open(), "card");
    assert.equal(gate.card?.path, r.path);
    assert.equal(gate.result, null);
    assert.deepEqual(io.writes(), []);
  });
}

test("fake io: an added row with no file at the press (AD) still opens its card: absent is not other", async () => {
  const io = fakeIo({ table: { "new.txt": { xy: "AD", disk: "absent" } } });
  const gate = new ChangesGate(io, new WriteLock());
  assert.equal(gate.press("discard", row("new.txt", "AD"), ctxOf(io)), "read");
  assert.equal(await gate.open(), "card");
});

test("fake io: the bug's row, an added path (AD) that is \"other\" at the press, opens no card and runs nothing", async () => {
  const io = fakeIo({ table: { "new.txt": { xy: "AD", disk: "other" } } });
  const lock = new WriteLock();
  const gate = new ChangesGate(io, lock);
  assert.equal(gate.press("discard", row("new.txt", "AD"), ctxOf(io)), "read");
  assert.notEqual(await gate.open(), "card");
  assertNothingRan(io, gate, lock);
  assert.ok(panel(gate.result).includes(PRESS_STALE), show(gate.result));
});

// ---- At the confirm ----

for (const [name, c] of Object.entries(CLASSES)) {
  test(`fake io: a ${name} card made on a regular file, "other" at the confirm: nothing runs, the card closes, the stale text`, async () => {
    const { io, gate, lock } = await cardFor(name);
    io.setFile({ [c.row.path]: { disk: "other" } });
    const outcome = await gate.confirm(HERE, NO_NOTE);
    assertNothingRan(io, gate, lock);
    assert.equal(outcome?.kind, "not-run", show(outcome));
    assert.equal(gate.result?.title, NOT_RUN, show(gate.result));
    assert.ok(panel(gate.result).includes(CONFIRM_STALE), show(gate.result));
  });

  test(`fake io, control: the same ${name} card with the file still a file runs its steps`, async () => {
    const { io, gate, lock } = await cardFor(name);
    const outcome = await gate.confirm(HERE, NO_NOTE);
    assert.equal(outcome?.kind, "done", show(outcome));
    assert.deepEqual(gitWrites(io), c.steps.map((args) => ["git", args, { on: null }]));
    assert.deepEqual(io.trashed, c.trash);
    assert.equal(gate.card, null);
    assert.equal(lock.running, null);
  });

  // A card that already holds "other" (made by hand: open() refuses it) meets "other" again at the confirm. The two
  // states are equal, so only the rule "other counts as changed" stops it; the control above is the same card unchanged.
  test(`fake io: a hand-made ${name} card whose disk is "other", still "other" at the confirm, runs nothing`, async () => {
    const { io, gate, lock } = await cardFor(name);
    gate.card = { ...gate.card, disk: "other" };
    io.setFile({ [c.row.path]: { disk: "other" } });
    const outcome = await gate.confirm(HERE, NO_NOTE);
    assertNothingRan(io, gate, lock);
    assert.equal(outcome?.kind, "not-run", show(outcome));
    assert.ok(panel(gate.result).includes(CONFIRM_STALE), show(gate.result));
  });
}

// ---- Stage and Unstage ----

// The rule is for Discard only (ruling "C0-C5 review": "never passes a Discard"; plan Decision 6: Stage and Unstage
// check only the latest XY and read no file state). Neither moves a work-tree file (AC21), so they run as before.
for (const [action, step] of [["stage", S1(ROOT, "new.txt")], ["unstage", U1(ROOT, "new.txt")]]) {
  test(`fake io: ${action} of an added row (AD) whose path is "other" is not changed by the rule: it runs its one step`, async () => {
    const io = fakeIo({ table: { "new.txt": { xy: "AD", disk: "other" } } });
    const lock = new WriteLock();
    const gate = new ChangesGate(io, lock);
    assert.equal(gate.press(action, row("new.txt", "AD"), ctxOf(io)), "run");
    const outcome = await gate.run();
    assert.equal(outcome?.kind, "done", show(outcome));
    assert.deepEqual(gitWrites(io), [["git", step, { on: null }]]);
    assert.deepEqual(io.trashed, []);
    assert.equal(lock.running, null);
  });
}
