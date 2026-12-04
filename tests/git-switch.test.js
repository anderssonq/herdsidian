// Branch switch of the Git tab, the pure part and the gate (critical: data; spec .spec/herdsidian-branch-switch-specification.md,
// Part A: A2, A4 to A9, A12, A15 and the contracts of git-log.js, git-actions.js and git-run.js). Written from the spec only.
// A small io answers the reads from a plain object and records every exec as [cmd, args, opts].
import { test as nodeTest } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// The modules load lazily, and a name that does not exist yet fails the test that needs it, with a clear message.
let actions, run, log, lock;
const loaded = Promise.all([import("../mods/herdsidian/git-actions.js"), import("../mods/herdsidian/git-run.js"),
  import("../mods/herdsidian/git-log.js"), import("../mods/herdsidian/git-lock.js")]).then(
  ([a, r, l, k]) => { actions = a; run = r; log = l; lock = k; return null; }, (error) => error);
const test = (name, fn) => nodeTest(name, async (t) => { const error = await loaded; if (error) throw error; return fn(t); });
const need = (mod, file, name) => {
  if (mod[name] === undefined) throw new Error(`${file} does not export ${name}: the branch switch is not built yet`);
  return mod[name];
};
const A = (name) => need(actions, "git-actions.js", name);
const switchTargets = (...a) => A("switchTargets")(...a);
const switchCommand = (...a) => A("switchCommand")(...a);
const trackCommand = (...a) => A("trackCommand")(...a);
const cardOf = (...a) => A("cardOf")(...a);
const confirmText = (...a) => A("confirmText")(...a);
const sameForAction = (...a) => A("sameForAction")(...a);
const commandOf = (...a) => A("commandOf")(...a);
const outcomeOf = (...a) => A("outcomeOf")(...a);
const noAnswerOf = (...a) => A("noAnswerOf")(...a);
const disabledReason = (...a) => A("disabledReason")(...a);
const readSnapshot = (...a) => need(run, "git-run.js", "readSnapshot")(...a);
const newGate = (io, shared) => new (need(run, "git-run.js", "ActionGate"))(io, shared);
const newLock = () => new (need(lock, "git-lock.js", "WriteLock"))();

const H = "1a2b3c4" + "d".repeat(33);
const H2 = "5e6f708" + "9".repeat(33);
const sha = (c) => c.repeat(40);
const ROOT = "/work/repo";
const HERE = { cwd: ROOT, on: null };
const NUL = "\0";
const STALE = "The repo changed since you asked. Check again.";
const TIMEOUT = 120000;
const UP = { remote: "origin", ref: "refs/heads/main", short: "origin/main" };

// ---------- the snapshots ----------

const PREFIX = { local: "refs/heads/", remote: "refs/remotes/", tag: "refs/tags/" };
// A ref as parseRefs gives it (plus worktree and at, the two new fields). `at` is in ms.
const ref = (kind, name, sha1, extra = {}) => ({ full: `${PREFIX[kind]}${name}`, name, kind, sha: sha1, ...extra });
const DEFAULT_REFS = [
  ref("local", "main", H, { at: 1700000100000 }), ref("local", "feat/a", sha("a"), { at: 1700000300000 }),
  ref("local", "feat/b", sha("b"), { at: 1700000200000 }), ref("remote", "origin/main", H, { at: 1700000100000 }),
  ref("remote", "origin/feat/new", sha("c"), { at: 1700000400000 }), ref("tag", "v1", sha("e")),
];

// A snapshot as readSnapshot gives it. `current` is derived from the branch, the current ref has the head's sha.
function snapOf(over = {}) {
  const s = { root: ROOT, gitDir: `${ROOT}/.git`, on: null, head: H, branch: "main", upstream: UP, ahead: 0, behind: 0, remotes: ["origin"],
    changed: 0, unmerged: 0, op: null, ops: [], stash: null, refs: DEFAULT_REFS, ...over };
  s.refs = s.refs.map((r) => ({ ...r, current: r.kind === "local" && r.name === s.branch, ...(r.kind === "local" && r.name === s.branch ? { sha: s.head } : {}) }));
  return s;
}
const target = (snap, full) => {
  const all = switchTargets(snap);
  const found = [...all.local, ...all.remote].find((t) => t.full === full);
  assert.ok(found, `${full} is a target: ${JSON.stringify([...all.local, ...all.remote].map((t) => t.full))}`);
  return found;
};
const reasonOf = (snap, full) => target(snap, full).reason;

// ---------- the io ----------

const done = (stdout = "", stderr = "", code = 0) => ({ stdout, stderr, code });
function subOf(args) {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "-C" || args[i] === "-c") { i++; continue; }
    if (args[i].startsWith("-")) continue;
    return args[i];
  }
  return null;
}
function kindOf(cmd, args) {
  if (cmd === "env") return ["fetch", "pull", "push"].find((k) => args.includes(k)) ?? "env";
  const sub = subOf(args);
  if (sub === "switch") return "switch";
  if (sub === "branch") return "track";
  if (sub === "stash") return { push: "stash", pop: "pop", list: "stash-list" }[args[args.indexOf("stash") + 1]] ?? "stash-other";
  return { "rev-parse": "dirs", status: "status", "for-each-ref": "refs", remote: "remotes", "check-ref-format": "check" }[sub] ?? "other";
}
const WRITES = ["fetch", "pull", "push", "switch", "track", "stash", "pop", "env"];

function status2(s) {
  const records = [`# branch.oid ${s.head ?? "(initial)"}`, `# branch.head ${s.branch ?? "(detached)"}`];
  if (s.branch && s.upstream) records.push(`# branch.upstream ${s.upstream.short}`, `# branch.ab +${s.ahead} -${s.behind}`);
  if (s.stash) records.push("# stash 1");
  for (let i = 1; i <= s.changed; i++) records.push(`1 .M N... 100644 100644 100644 ${sha("a")} ${sha("b")} src/file${i}.js`);
  for (let i = 1; i <= s.unmerged; i++) records.push(`u UU N... 100644 100644 100644 100644 ${sha("a")} ${sha("b")} ${sha("c")} src/conflict${i}.js`);
  return records.map((r) => r + NUL).join("");
}
// The nine fields of the new refs format: refname, object, peeled, symref, upstream remote, upstream ref, HEAD, worktree path, date.
function refLines(s) {
  return s.refs.map((r) => {
    const current = r.kind === "local" && r.name === s.branch, up = current ? s.upstream : null;
    return [r.full, current ? s.head : r.sha, "", "", up?.remote ?? "", up?.ref ?? "", current ? "*" : " ",
      r.worktree ?? (current ? s.root : ""), r.at == null ? "" : Math.floor(r.at / 1000)].join(NUL) + "\n";
  }).join("");
}

// io = { exec, readTextFile }. `live` is a snapshot as snapOf gives it; set() changes it. spec.write: a result or a function
// (cmd, args, opts) that returns one, a promise, or throws. hold: { kind: promise } a call of that kind waits on.
function fakeIo(over = {}, extra = {}) {
  const live = { ...snapOf(over) }, calls = [], files = [];
  const state = { write: null, hold: {}, fail: [], reject: [], ...extra };
  const io = {
    calls, files, live, state,
    set: (patch) => { Object.assign(live, patch); live.refs = snapOf({ ...live, ...patch }).refs; },
    clear: () => { calls.length = 0; files.length = 0; },
    writes: () => calls.filter(([cmd, args]) => WRITES.includes(kindOf(cmd, args))),
    kinds: () => calls.map(([cmd, args]) => kindOf(cmd, args)),
    exec: async (cmd, args, opts) => {
      calls.push([cmd, args, opts]);
      const kind = kindOf(cmd, args);
      if (state.hold[kind]) await state.hold[kind];
      if (WRITES.includes(kind)) {
        const reply = typeof state.write === "function" ? await state.write(cmd, args, opts, live) : state.write;
        return { stdout: "", stderr: "", code: 0, ...(reply ?? {}) };
      }
      if (state.reject.includes(kind)) throw new Error(`fake ${kind} rejection`);
      if (state.fail.includes(kind)) return done("", `fatal: fake ${kind} failure\n`, 128);
      switch (kind) {
        case "dirs": return done(`${live.root}\n${live.root}/.git\n`);
        case "status": return done(status2(live));
        case "refs": return done(refLines(live));
        case "remotes": return done(live.remotes.map((r) => `${r}\n`).join(""));
        case "stash-list": return done(live.stash ? `${live.stash.hash}${NUL}${live.stash.message}\n` : "");
        default: return done();
      }
    },
    readTextFile: async (path) => (live.ops.some((name) => path.endsWith(`/${name}`)) ? "1\n" : null),
  };
  return io;
}
function deferred() {
  const hold = {};
  hold.promise = new Promise((resolve, reject) => { hold.resolve = resolve; hold.reject = reject; });
  return hold;
}
async function turns(count = 5) {
  for (let i = 0; i < count; i++) await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setTimeout(resolve, 1));
}

// A gate with an open switch card for `full`, from a snapshot read through the same io; the log starts empty.
async function opened(over = {}, full = "refs/heads/feat/a", extra = {}, shared) {
  // A hold waits only for the reads after this first one.
  const io = fakeIo(over, { ...extra, hold: {} });
  const snap = await readSnapshot(io, HERE);
  io.state.hold = extra.hold ?? {};
  const gate = newGate(io, shared);
  const t = target(snap, full);
  io.clear();
  assert.equal(gate.press("switch", snap, { full: t.full, sha: t.sha }), "card", `press switch ${full}`);
  return { io, gate, snap, t };
}
const switches = (io) => io.writes().filter(([cmd, args]) => kindOf(cmd, args) === "switch");

// ---------- A15: the six buttons ----------

test("A15: LABELS has Switch and the old labels, ACTIONS is the same six in the same order", () => {
  assert.equal(A("LABELS").switch, "Switch");
  assert.deepEqual(A("LABELS"), { fetch: "Fetch", pull: "Pull", push: "Push", branch: "Branch", stash: "Stash", pop: "Pop",
    stage: "Stage", unstage: "Unstage", discard: "Discard", switch: "Switch" });
  assert.deepEqual(A("ACTIONS"), ["fetch", "pull", "push", "branch", "stash", "pop"]);
});

test("A15: press with a third argument on another action is unchanged", async () => {
  const io = fakeIo({ changed: 2 });
  const snap = await readSnapshot(io, HERE);
  const extra = { full: "refs/heads/feat/a", sha: sha("a") };
  for (const action of ["pull", "push", "branch", "stash", "pop"]) {
    const plain = newGate(io), withThird = newGate(io);
    const s = { ...snap, stash: { hash: sha("5"), message: "On main: wip" }, ahead: 1, behind: 0 };
    assert.equal(withThird.press(action, s, extra), plain.press(action, s), action);
    assert.deepEqual(withThird.card, plain.card, action);
    assert.equal("target" in (withThird.card ?? {}), false, `${action} card has no target`);
  }
  const fetch = newGate(io);
  assert.equal(fetch.press("fetch", snap, extra), "run");
  assert.equal(fetch.card, null);
});

// ---------- the new fields of git-log.js ----------

test("refsArgs ends its format with %(worktreepath) and %(committerdate:unix), after %(HEAD)", () => {
  const args = need(log, "git-log.js", "refsArgs")(ROOT);
  const format = args.find((a) => a.startsWith("--format=")).slice("--format=".length);
  assert.ok(format.endsWith("%(HEAD)%00%(worktreepath)%00%(committerdate:unix)"), format);
  assert.equal(format.split("%00").length, 9);
  assert.ok(format.startsWith("%(refname)%00%(objectname)%00%(*objectname)%00%(symref)%00%(upstream:remotename)%00%(upstream:remoteref)%00%(HEAD)"));
  assert.deepEqual(args.slice(args.indexOf("for-each-ref") + 2), ["refs/heads", "refs/remotes", "refs/tags"]);
});

const line9 = (full, o, { peeled = "", symref = "", remote = "", upref = "", head = " ", tree = "", date = "" } = {}) =>
  [full, o, peeled, symref, remote, upref, head, tree, date].join(NUL) + "\n";

test("parseRefs gives worktree and at (ms) for a ref that has them", () => {
  const { refs } = need(log, "git-log.js", "parseRefs")(
    line9("refs/heads/feat/a", sha("a"), { tree: "/work/trees/a", date: "1700000123" }) + line9("refs/remotes/origin/x", sha("b"), { date: "1700000456" }));
  assert.equal(refs[0].worktree, "/work/trees/a");
  assert.equal(refs[0].at, 1700000123000);
  assert.equal(refs[1].at, 1700000456000);
  assert.ok(!refs[1].worktree);
  assert.deepEqual([refs[0].full, refs[0].name, refs[0].kind, refs[0].sha, refs[0].current], ["refs/heads/feat/a", "feat/a", "local", sha("a"), false]);
});

test("parseRefs drops the worktree of the current branch (it is this worktree) and an empty worktree", () => {
  const { refs, upstream } = need(log, "git-log.js", "parseRefs")(
    line9("refs/heads/main", H, { head: "*", remote: "origin", upref: "refs/heads/main", tree: ROOT, date: "1700000001" })
    + line9("refs/heads/other", sha("b"), { tree: "", date: "1700000002" }));
  assert.ok(!refs[0].worktree, JSON.stringify(refs[0]));
  assert.equal(refs[0].current, true);
  assert.equal(refs[0].at, 1700000001000);
  assert.ok(!refs[1].worktree);
  assert.deepEqual(upstream, { remote: "origin", ref: "refs/heads/main" });
});

test("parseRefs gives no at when the date is empty or not a number", () => {
  const { refs } = need(log, "git-log.js", "parseRefs")(line9("refs/heads/a", sha("a"), { date: "" }) + line9("refs/heads/b", sha("b"), { date: "soon" }));
  for (const r of refs) assert.ok(r.at === undefined || r.at === null, JSON.stringify(r));
});

test("parseRefs reads a line of the old seven fields as before, with no worktree and no at", () => {
  const old = [`refs/heads/main`, H, "", "", "origin", "refs/heads/main", "*"].join(NUL) + "\n";
  const { refs, upstream } = need(log, "git-log.js", "parseRefs")(old + ["refs/tags/v1", sha("e"), H, "", "", "", " "].join(NUL) + "\n");
  assert.deepEqual([refs[0].full, refs[0].name, refs[0].kind, refs[0].sha, refs[0].current], ["refs/heads/main", "main", "local", H, true]);
  assert.equal(refs[1].sha, H, "a peeled tag gives its commit");
  for (const r of refs) { assert.ok(!r.worktree); assert.ok(r.at === undefined || r.at === null); }
  assert.deepEqual(upstream, { remote: "origin", ref: "refs/heads/main" });
});

test("readSnapshot gives the worktree and at of each ref from the new format", async () => {
  const io = fakeIo({ refs: [...DEFAULT_REFS, ref("local", "feat/w", sha("d"), { worktree: "/work/trees/w", at: 1700000500000 })] });
  const snap = await readSnapshot(io, HERE);
  const w = snap.refs.find((r) => r.name === "feat/w");
  assert.equal(w.worktree, "/work/trees/w");
  assert.equal(w.at, 1700000500000);
  assert.ok(!snap.refs.find((r) => r.name === "main").worktree);
});

// ---------- A2: the order of switchTargets ----------

const ORDER_REFS = [
  ref("local", "main", sha("0"), { at: 1700000100000 }), ref("local", "zed", sha("1"), { at: 1700000500000 }),
  ref("local", "amy", sha("2"), { at: 1700000500000 }), ref("local", "mid", sha("3"), { at: 1700000300000 }), ref("local", "nil", sha("4")),
  ref("remote", "origin/r-old", sha("5"), { at: 1700000100000 }), ref("remote", "origin/r-new", sha("6"), { at: 1700000900000 }),
  ref("remote", "origin/r-b", sha("7"), { at: 1700000500000 }), ref("remote", "origin/r-a", sha("8"), { at: 1700000500000 }),
  ref("remote", "origin/zed", sha("9"), { at: 1700000800000 }), ref("remote", "origin/main", sha("0")), ref("tag", "v1", sha("f")),
];

test("A2: local branches are the current one first, then newest commit first, then name; a branch with no date is last", () => {
  const { local } = switchTargets(snapOf({ refs: ORDER_REFS }));
  assert.deepEqual(local.map((t) => t.name), ["main", "amy", "zed", "mid", "nil"]);
});

test("A2: remote branches follow, newest first then name, and leave out a name that has a local branch", () => {
  const { remote } = switchTargets(snapOf({ refs: ORDER_REFS }));
  assert.deepEqual(remote.map((t) => t.name), ["origin/r-new", "origin/r-a", "origin/r-b", "origin/r-old"]);
});

test("A2: with HEAD detached no local branch is first because of it, and tags are never targets", () => {
  const { local, remote } = switchTargets(snapOf({ branch: null, refs: ORDER_REFS }));
  assert.deepEqual(local.map((t) => t.name), ["amy", "zed", "mid", "main", "nil"]);
  assert.ok(![...local, ...remote].some((t) => t.name === "v1"));
});

test("switchTargets gives the whole Target shape for a local and a remote branch", () => {
  const snap = snapOf({ refs: [...DEFAULT_REFS, ref("local", "feat/w", sha("d"), { worktree: "/work/trees/w" })] });
  assert.deepEqual(target(snap, "refs/heads/feat/a"), { full: "refs/heads/feat/a", kind: "local", name: "feat/a", local: "feat/a", remote: null,
    sha: sha("a"), at: 1700000300000, worktree: null, reason: null });
  assert.deepEqual(target(snap, "refs/remotes/origin/feat/new"), { full: "refs/remotes/origin/feat/new", kind: "remote", name: "origin/feat/new",
    local: "feat/new", remote: "origin", sha: sha("c"), at: 1700000400000, worktree: null, reason: null });
  const w = target(snap, "refs/heads/feat/w");
  assert.equal(w.at, null);
  assert.equal(w.worktree, "/work/trees/w");
});

test("A2: origin/main is not a target while main exists, and is one once main is gone", () => {
  assert.ok(!switchTargets(snapOf()).remote.some((t) => t.name === "origin/main"));
  const snap = snapOf({ branch: "feat/a", refs: DEFAULT_REFS.filter((r) => r.full !== "refs/heads/main") });
  assert.ok(switchTargets(snap).remote.some((t) => t.name === "origin/main"));
});

test("a remote with a slash: team/a/x is local x from the remote team/a, whole ref kept", () => {
  const snap = snapOf({ remotes: ["origin", "team/a"], refs: [...DEFAULT_REFS, ref("remote", "team/a/x", sha("d"))] });
  const t = target(snap, "refs/remotes/team/a/x");
  assert.equal(t.name, "team/a/x");
  assert.equal(t.remote, "team/a");
  assert.equal(t.local, "x");
  assert.equal(t.reason, null);
  // R1 and R2: a remote target is two commands, track then the local switch.
  assert.deepEqual(trackCommand(ROOT, t).args.slice(-3), ["--track", "x", "refs/remotes/team/a/x"]);
  assert.deepEqual(switchCommand(ROOT, t).args.slice(-1), ["x"]);
});

// ---------- A6: the reasons ----------

const REASONS = [
  { why: "the current branch", refs: [ref("local", "main", H), ref("local", "feat/a", sha("a"))],
    expect: { "refs/heads/main": "Current branch", "refs/heads/feat/a": null } },
  { why: "another worktree has it (Open in <folder>)", refs: [ref("local", "main", H), ref("local", "feat/a", sha("a"), { worktree: "/work/trees/feat-a" }), ref("local", "feat/b", sha("b"))],
    expect: { "refs/heads/feat/a": "Open in feat-a", "refs/heads/feat/b": null } },
  { why: "a name that starts with - or is HEAD or @", refs: [ref("local", "main", H), ref("local", "-dash", sha("a")), ref("local", "HEAD", sha("b")), ref("local", "@", sha("c")),
    ref("local", "HEADS", sha("d")), ref("local", "feat/-x", sha("e")), ref("local", "@x", sha("f")), ref("local", "a-b", sha("1"))],
  expect: { "refs/heads/-dash": "Use a terminal for this name", "refs/heads/HEAD": "Use a terminal for this name", "refs/heads/@": "Use a terminal for this name",
    "refs/heads/HEADS": null, "refs/heads/feat/-x": null, "refs/heads/@x": null, "refs/heads/a-b": null } },
  { why: "a remote branch whose local name starts with - or is @", refs: [ref("local", "main", H), ref("remote", "origin/-x", sha("a")), ref("remote", "origin/@", sha("b")), ref("remote", "origin/y", sha("c"))],
    expect: { "refs/remotes/origin/-x": "Use a terminal for this name", "refs/remotes/origin/@": "Use a terminal for this name", "refs/remotes/origin/y": null } },
  { why: "no remote of the snapshot is a prefix (Unknown remote)", remotes: ["origin"],
    refs: [ref("local", "main", H), ref("remote", "upstream/foo", sha("a")), ref("remote", "origin2/foo", sha("b")), ref("remote", "origin/foo", sha("c"))],
    expect: { "refs/remotes/upstream/foo": "Unknown remote", "refs/remotes/origin2/foo": "Unknown remote", "refs/remotes/origin/foo": null } },
  { why: "the snapshot has no remote at all", remotes: [], refs: [ref("local", "main", H), ref("remote", "origin/foo", sha("a"))],
    expect: { "refs/remotes/origin/foo": "Unknown remote" } },
  { why: "more than one remote is a prefix", remotes: ["team", "team/a"],
    refs: [ref("local", "main", H), ref("remote", "team/a/x", sha("a")), ref("remote", "team/b/x", sha("b"))],
    expect: { "refs/remotes/team/a/x": "Several remotes match: use a terminal", "refs/remotes/team/b/x": null } },
  { why: "the matching remote starts with -", remotes: ["-r", "origin"],
    refs: [ref("local", "main", H), ref("remote", "-r/foo", sha("a")), ref("remote", "origin/foo", sha("b"))],
    expect: { "refs/remotes/-r/foo": "A remote name starts with -: use a terminal", "refs/remotes/origin/foo": null } },
  { why: "another local branch is the name in another case", refs: [ref("local", "main", H), ref("local", "Feat", sha("a")), ref("local", "feat", sha("b")), ref("local", "feat2", sha("c"))],
    expect: { "refs/heads/Feat": "Conflicts with feat", "refs/heads/feat": "Conflicts with Feat", "refs/heads/feat2": null } },
  { why: "another local branch is the name in another Unicode form", refs: [ref("local", "main", H), ref("local", "café", sha("a")), ref("local", "café", sha("b")), ref("local", "cafe", sha("c"))],
    expect: { "refs/heads/café": "Conflicts with café", "refs/heads/café": "Conflicts with café", "refs/heads/cafe": null } },
  { why: "two local names where one is a folder of the other do not conflict (remote only)", refs: [ref("local", "main", H), ref("local", "feat", sha("a")), ref("local", "feat/x", sha("b"))],
    expect: { "refs/heads/feat": null, "refs/heads/feat/x": null } },
  { why: "a remote branch under the folder of a local branch (feat against feat/x)", refs: [ref("local", "main", H), ref("local", "feat", sha("a")), ref("remote", "origin/feat/x", sha("b")), ref("remote", "origin/feature", sha("c")), ref("remote", "origin/other/y", sha("d"))],
    expect: { "refs/remotes/origin/feat/x": "Conflicts with feat", "refs/remotes/origin/feature": null, "refs/remotes/origin/other/y": null } },
  { why: "a remote branch that is the folder of a local branch (feat/x against feat)", refs: [ref("local", "main", H), ref("local", "feat/x", sha("a")), ref("remote", "origin/feat", sha("b")), ref("remote", "origin/feat/y", sha("c"))],
    expect: { "refs/remotes/origin/feat": "Conflicts with feat/x", "refs/remotes/origin/feat/y": null } },
  { why: "a remote branch in another case or form than a local branch", refs: [ref("local", "main", H), ref("local", "feat", sha("a")), ref("remote", "origin/Feat", sha("b")), ref("remote", "origin/FEAT/x", sha("c")), ref("remote", "origin/featx", sha("d"))],
    expect: { "refs/remotes/origin/Feat": "Conflicts with feat", "refs/remotes/origin/FEAT/x": "Conflicts with feat", "refs/remotes/origin/featx": null } },
  { why: "the current branch counts as another local branch for a remote one", branch: "feat", refs: [ref("local", "feat", sha("a")), ref("remote", "origin/feat/x", sha("b"))],
    expect: { "refs/remotes/origin/feat/x": "Conflicts with feat", "refs/heads/feat": "Current branch" } },
];

for (const { why, expect, refs, remotes, branch } of REASONS) {
  test(`A6: ${why}`, () => {
    const snap = snapOf({ refs, ...(remotes ? { remotes } : {}), ...(branch !== undefined ? { branch } : {}) });
    for (const [full, reason] of Object.entries(expect)) assert.equal(reasonOf(snap, full), reason, full);
  });
}

test("A6: the first reason wins: current, then worktree, then the name, then the remote, then a conflict", () => {
  const snap = snapOf({ remotes: ["origin"], refs: [
    ref("local", "main", H, { worktree: "/work/trees/main" }), ref("local", "-w", sha("a"), { worktree: "/work/trees/dash" }),
    ref("local", "HEAD", sha("b")), ref("remote", "upstream/feat/x", sha("d")), ref("local", "feat", sha("e")),
    ref("remote", "origin/@", sha("f")), ref("remote", "origin/-z", sha("1")) ] });
  assert.equal(reasonOf(snap, "refs/heads/main"), "Current branch");
  assert.equal(reasonOf(snap, "refs/heads/-w"), "Open in dash");
  assert.equal(reasonOf(snap, "refs/heads/HEAD"), "Use a terminal for this name");
  assert.equal(reasonOf(snap, "refs/remotes/upstream/feat/x"), "Unknown remote");
  assert.equal(reasonOf(snap, "refs/remotes/origin/@"), "Use a terminal for this name");
  assert.equal(reasonOf(snap, "refs/remotes/origin/-z"), "Use a terminal for this name");
});

test("A6: a target with a reason never opens a card and leaves the gate as it was; the control opens one", async () => {
  const refs = [...DEFAULT_REFS, ref("local", "feat/w", sha("d"), { worktree: "/work/trees/w" }), ref("local", "-d", sha("e")), ref("remote", "upstream/z", sha("f"))];
  const io = fakeIo({ refs });
  const snap = await readSnapshot(io, HERE);
  for (const full of ["refs/heads/main", "refs/heads/feat/w", "refs/heads/-d", "refs/remotes/upstream/z"]) {
    const t = target(snap, full);
    assert.ok(t.reason, full);
    const gate = newGate(io);
    assert.equal(gate.press("switch", snap, { full, sha: t.sha }), null, full);
    assert.equal(gate.card, null, full);
  }
  const ok = target(snap, "refs/heads/feat/a");
  assert.equal(ok.reason, null);
  const gate = newGate(io);
  assert.equal(gate.press("switch", snap, { full: ok.full, sha: ok.sha }), "card");
  assert.equal(gate.card.action, "switch");
});

// ---------- A4: the commands ----------

test("A4: the local command, exactly, with a 120000 ms timeout", () => {
  const t = target(snapOf(), "refs/heads/feat/a");
  assert.deepEqual(switchCommand(ROOT, t), { cmd: "git", args: ["-C", ROOT, "switch", "--no-guess", "--no-overwrite-ignore", "--no-recurse-submodules", "feat/a"], timeout: TIMEOUT });
});

test("A4: the remote command, exactly, with a 120000 ms timeout", () => {
  const t = target(snapOf(), "refs/remotes/origin/feat/new");
  assert.deepEqual(trackCommand(ROOT, t), { cmd: "git", args: ["-C", ROOT, "branch", "--track", "feat/new", "refs/remotes/origin/feat/new"], timeout: TIMEOUT });
  assert.deepEqual(switchCommand(ROOT, t), { cmd: "git", args: ["-C", ROOT, "switch", "--no-guess", "--no-overwrite-ignore", "--no-recurse-submodules", "feat/new"], timeout: TIMEOUT });
});

test("A4: a remote with a slash uses its full ref and the name after the remote", () => {
  const snap = snapOf({ remotes: ["origin", "team/a"], refs: [...DEFAULT_REFS, ref("remote", "team/a/feat/x", sha("d"))] });
  const t = target(snap, "refs/remotes/team/a/feat/x");
  assert.deepEqual(trackCommand("/work/other", t).args, ["-C", "/work/other", "branch", "--track", "feat/x", "refs/remotes/team/a/feat/x"]);
  assert.deepEqual(switchCommand("/work/other", t).args, ["-C", "/work/other", "switch", "--no-guess", "--no-overwrite-ignore", "--no-recurse-submodules", "feat/x"]);
});

test("A4: commandOf of a switch card is switchCommand, and noAnswerOf reads its timeout (120 s)", () => {
  const snap = snapOf({ refs: DEFAULT_REFS });
  for (const full of ["refs/heads/feat/a", "refs/remotes/origin/feat/new"]) {
    const t = target(snap, full), card = cardOf("switch", snap, t);
    assert.deepEqual(commandOf(card, ""), switchCommand(ROOT, t));
    assert.deepEqual(commandOf(card, "ignored text"), switchCommand(ROOT, t), "the input is not used");
  }
});

const FORBIDDEN = ["--force", "-f", "--discard-changes", "-m", "--merge", "--detach", "-d", "--ignore-other-worktrees", "--orphan", "-C", "-B", "--force-create"];
test("no switch builder output has force, discard, merge, detach, ignore-other-worktrees or -C after switch", async () => {
  const snap = snapOf({ remotes: ["origin", "team/a"], refs: [...DEFAULT_REFS, ref("remote", "team/a/x", sha("d")), ref("local", "force", sha("e")), ref("local", "merge", sha("f"))] });
  const all = switchTargets(snap), builds = [];
  for (const t of [...all.local, ...all.remote].filter((x) => !x.reason)) {
    builds.push(switchCommand(ROOT, t));
    builds.push(commandOf(cardOf("switch", snap, t), ""));
  }
  assert.ok(builds.length >= 6);
  for (const { cmd, args } of builds) {
    assert.equal(cmd, "git");
    const after = args.slice(args.indexOf("switch") + 1);
    for (const flag of FORBIDDEN) assert.ok(!after.includes(flag), `${flag} in ${args.join(" ")}`);
    assert.ok(after.includes("--no-overwrite-ignore") && after.includes("--no-recurse-submodules"), args.join(" "));
    assert.equal(args.filter((a) => a === "-C").length, 1);
    assert.equal(args[0], "-C");
  }
  const io = fakeIo({}, { write: () => ({ code: 0 }) });
  const read = await readSnapshot(io, HERE), t = target(read, "refs/heads/feat/a"), gate = newGate(io);
  gate.press("switch", read, { full: t.full, sha: t.sha });
  await gate.confirm(HERE, "");
  const [[, args]] = switches(io);
  for (const flag of FORBIDDEN) assert.ok(!args.slice(args.indexOf("switch") + 1).includes(flag), `${flag} in the run command`);
});

test("the file scan finds switchCommand only in git-actions.js and git-run.js", () => {
  const found = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith(".js") && readFileSync(path, "utf8").includes("switchCommand")) found.push(name);
    }
  };
  const base = new URL("..", import.meta.url).pathname;
  for (const dir of ["mods", "lib"]) walk(join(base, dir));
  assert.ok(found.includes("git-actions.js"), "git-actions.js has the builder");
  assert.deepEqual(found.filter((name) => !["git-actions.js", "git-run.js"].includes(name)), []);
});

test("the file scan finds trackCommand only in git-actions.js and git-run.js", () => {
  const found = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith(".js") && readFileSync(path, "utf8").includes("trackCommand")) found.push(name);
    }
  };
  const base = new URL("..", import.meta.url).pathname;
  for (const dir of ["mods", "lib"]) walk(join(base, dir));
  assert.ok(found.includes("git-actions.js"), "git-actions.js has the track builder");
  assert.deepEqual(found.filter((name) => !["git-actions.js", "git-run.js"].includes(name)), []);
});

// ---------- A7: disabledReason ----------

test("A7: disabledReason(switch) is as Branch: running, error, no commit, operation, conflicts", () => {
  const snap = snapOf();
  assert.equal(disabledReason("switch", snap, null), null);
  assert.equal(disabledReason("switch", snap, { action: "pull" }), "Pull is running");
  assert.equal(disabledReason("switch", snap, { action: "switch" }), "Switch is running");
  assert.equal(disabledReason("switch", snap, { action: "stage" }), "Stage is running");
  assert.equal(disabledReason("switch", { error: "x" }, null), "Cannot read the repo state");
  assert.equal(disabledReason("switch", null, null), "Cannot read the repo state");
  assert.equal(disabledReason("switch", snapOf({ head: null }), null), "No commits yet");
  assert.equal(disabledReason("switch", snapOf({ op: "merge" }), null), "Finish the merge first");
  assert.equal(disabledReason("switch", snapOf({ op: "rebase" }), null), "Finish the rebase first");
  assert.equal(disabledReason("switch", snapOf({ unmerged: 2 }), null), "Resolve the conflicts first");
  for (const s of [snapOf({ op: "merge" }), snapOf({ unmerged: 1 }), snapOf({ head: null }), snapOf({ branch: null }), snapOf({ remotes: [] }), snapOf({ changed: 4 })]) {
    assert.equal(disabledReason("switch", s, null), disabledReason("branch", s, null), JSON.stringify([s.op, s.unmerged, s.head, s.branch, s.remotes, s.changed]));
  }
});

test("A7: changed files, a detached HEAD and no remote do not disable a switch", () => {
  for (const s of [snapOf({ changed: 5 }), snapOf({ branch: null }), snapOf({ remotes: [], upstream: null })]) assert.equal(disabledReason("switch", s, null), null);
});

test("A7: press while another action runs, while its card is being checked, or on a disabled repo gives null", async () => {
  const io = fakeIo();
  const snap = await readSnapshot(io, HERE), t = target(snap, "refs/heads/feat/a"), third = { full: t.full, sha: t.sha };
  const shared = newLock();
  const gate = newGate(io, shared);
  shared.running = { action: "stage", root: ROOT, on: null };
  assert.equal(gate.press("switch", snap, third), null);
  shared.running = null;
  shared.checking = { action: "discard", root: ROOT, on: null };
  assert.equal(gate.press("switch", snap, third), null);
  shared.checking = null;
  for (const bad of [snapOf({ op: "merge" }), snapOf({ unmerged: 1 }), snapOf({ head: null })]) assert.equal(gate.press("switch", bad, third), null);
  assert.equal(gate.card, null);
  assert.equal(gate.press("switch", snap, third), "card");
});

// ---------- press ----------

test("press(switch) opens a card with the target, runs nothing, and the card is cardOf(switch)", async () => {
  const { io, gate, snap, t } = await opened();
  assert.equal(gate.card.action, "switch");
  assert.deepEqual(gate.card.target, t);
  assert.deepEqual(gate.card, cardOf("switch", snap, t));
  assert.equal(gate.card.root, ROOT);
  assert.equal(gate.card.on, null);
  assert.equal(gate.card.head, snap.head);
  assert.equal(gate.card.branch, "main");
  assert.equal(gate.card.changed, 0);
  await turns();
  assert.deepEqual(io.calls, []);
});

test("press(switch) with an unknown ref, another sha, a reason or no third argument gives null and changes nothing", async () => {
  const refs = [...DEFAULT_REFS, ref("local", "feat/w", sha("d"), { worktree: "/work/trees/w" })];
  const io = fakeIo({ refs, ahead: 1, stash: { hash: sha("5"), message: "On main: wip" } });
  const snap = await readSnapshot(io, HERE), good = target(snap, "refs/heads/feat/a");
  const gate = newGate(io);
  // An open Pull card and a pending Fetch stay, and the Fetch still runs.
  assert.equal(gate.press("pull", snap), "card");
  const card = gate.card;
  const bads = [{ full: "refs/heads/nope", sha: sha("a") }, { full: good.full, sha: sha("9") }, { full: "refs/heads/feat/w", sha: sha("d") }, { full: "refs/heads/main", sha: H },
    { full: "refs/tags/v1", sha: sha("e") }, undefined, {}];
  for (const third of bads) {
    assert.equal(gate.press("switch", snap, third), null, JSON.stringify(third));
    assert.equal(gate.card, card, "the open card is kept");
    assert.equal(gate.nameError, null);
  }
  const g2 = newGate(io);
  assert.equal(g2.press("fetch", snap), "run");
  for (const third of bads) assert.equal(g2.press("switch", snap, third), null, JSON.stringify(third));
  io.clear();
  const outcome = await g2.run();
  assert.equal(outcome?.title, "Fetch done", "the pending Fetch was not cleared");
  assert.equal(io.writes().length, 1);
  assert.equal(gate.press("switch", snap, { full: good.full, sha: good.sha }), "card");
});

test("press(switch) finds the target by its full ref: a local feat/a and a tag feat/a are told apart", async () => {
  const refs = [...DEFAULT_REFS, ref("tag", "feat/a", sha("f"))];
  const io = fakeIo({ refs });
  const snap = await readSnapshot(io, HERE), gate = newGate(io);
  assert.equal(gate.press("switch", snap, { full: "refs/tags/feat/a", sha: sha("f") }), null);
  assert.equal(gate.press("switch", snap, { full: "refs/heads/feat/a", sha: sha("a") }), "card");
  assert.equal(gate.card.target.full, "refs/heads/feat/a");
});

// ---------- A12: the card text ----------

const textOf = (over, full = "refs/heads/feat/a") => { const snap = snapOf(over), t = target(snap, full); return confirmText(cardOf("switch", snap, t)); };
const COME = "git stops if the switch would overwrite one.";

test("A12: a local switch with no changed files says only Switch to <local>?", () => {
  assert.equal(textOf({}), "Switch to feat/a?");
});

test("A12: N changed files come along, with one changed file in the singular", () => {
  assert.equal(textOf({ changed: 3 }), `Switch to feat/a? Your 3 changed files come along; ${COME}`);
  assert.equal(textOf({ changed: 1 }), `Switch to feat/a? Your changed file comes along; ${COME}`);
  assert.equal(textOf({ changed: 12 }), `Switch to feat/a? Your 12 changed files come along; ${COME}`);
});

test("A12: a remote branch says Create <local> from <remote>/<local> and switch to it?", () => {
  assert.equal(textOf({}, "refs/remotes/origin/feat/new"), "Create feat/new from origin/feat/new and switch to it?");
  assert.equal(textOf({ changed: 2 }, "refs/remotes/origin/feat/new"), `Create feat/new from origin/feat/new and switch to it? Your 2 changed files come along; ${COME}`);
  const refs = [...DEFAULT_REFS, ref("remote", "team/a/x", sha("d"))];
  assert.equal(textOf({ remotes: ["origin", "team/a"], refs }, "refs/remotes/team/a/x"), "Create x from team/a/x and switch to it?");
});

test("A12: a detached HEAD adds the 7 characters of the hash and the warning, after the changed files", () => {
  const detached = `HEAD is detached at ${H.slice(0, 7)}: commits on no branch are left behind, so keep that hash.`;
  assert.equal(textOf({ branch: null }), `Switch to feat/a? ${detached}`);
  assert.equal(textOf({ branch: null, changed: 1 }), `Switch to feat/a? Your changed file comes along; ${COME} ${detached}`);
  assert.equal(textOf({ branch: null, changed: 2 }, "refs/remotes/origin/feat/new"), `Create feat/new from origin/feat/new and switch to it? Your 2 changed files come along; ${COME} ${detached}`);
  assert.ok(!textOf({ branch: "main" }).includes("detached"));
});

// ---------- A5: the re-check ----------

const MUTATIONS = [
  { field: "root", live: { root: "/work/other" } },
  { field: "machine", live: { on: "other-box" }, on: "other-box" },
  { field: "branch", live: { branch: "side", refs: [...DEFAULT_REFS, ref("local", "side", H)] } },
  { field: "upstream", live: { upstream: { remote: "origin", ref: "refs/heads/elsewhere", short: "origin/elsewhere" } } },
  { field: "operation", live: { op: "merge", ops: ["MERGE_HEAD"] } },
  { field: "HEAD", live: { head: H2 } },
  { field: "changed count", live: { changed: 1 } },
  { field: "the target's sha", live: { refs: DEFAULT_REFS.map((r) => (r.full === "refs/heads/feat/a" ? { ...r, sha: sha("9") } : r)) } },
  { field: "the target's full ref (gone)", live: { refs: DEFAULT_REFS.filter((r) => r.full !== "refs/heads/feat/a") } },
  { field: "a reason of the target (another worktree has it)", live: { refs: DEFAULT_REFS.map((r) => (r.full === "refs/heads/feat/a" ? { ...r, worktree: "/work/trees/a" } : r)) } },
];

test("A5 control: the repo unchanged runs exactly one write, the switch, with its command", async () => {
  const { io, gate, t } = await opened({ changed: 2 });
  const outcome = await gate.confirm(HERE, "");
  assert.equal(io.writes().length, 1);
  assert.deepEqual(io.writes()[0].slice(0, 2), [switchCommand(ROOT, t).cmd, switchCommand(ROOT, t).args]);
  assert.equal(outcome.kind, "done");
});

test("A5 control: another branch moving, a new tag and a changed upstream count do not stop the switch", async () => {
  const { io, gate } = await opened({ changed: 2, ahead: 1 });
  io.set({ ahead: 4, behind: 2, refs: [...DEFAULT_REFS.map((r) => (r.full === "refs/heads/feat/b" ? { ...r, sha: sha("8") } : r)), ref("tag", "v2", sha("7")), ref("local", "extra", sha("6"))] });
  const outcome = await gate.confirm(HERE, "");
  assert.equal(io.writes().length, 1, JSON.stringify(outcome));
  assert.equal(outcome.kind, "done");
});

for (const m of MUTATIONS) {
  test(`A5: ${m.field} differs at confirm: nothing runs and the outcome is stale`, async () => {
    const { io, gate } = await opened({ changed: 2 });
    io.set(m.live);
    const where = m.on ? { cwd: ROOT, on: m.on } : HERE;
    const outcome = await gate.confirm(where, "");
    assert.deepEqual(io.writes(), []);
    assert.equal(outcome.kind, "stale");
    assert.equal(outcome.title, "Switch did not run");
    assert.deepEqual(outcome.lines, [STALE]);
    assert.equal(gate.result, outcome);
    assert.equal(gate.card, null);
  });

  test(`A5 pure: sameForAction is false when ${m.field} differs and true for the same snapshot`, () => {
    const snap = snapOf({ changed: 2 }), t = target(snap, "refs/heads/feat/a"), card = cardOf("switch", snap, t);
    assert.equal(sameForAction(card, snapOf({ changed: 2 })), true);
    assert.equal(sameForAction(card, snapOf({ changed: 2, ...m.live })), false);
  });
}

test("A5: a remote target that now has a local branch of its name, a new folder conflict, or another sha runs nothing", async () => {
  const full = "refs/remotes/origin/feat/new";
  const cases = [
    ["a local branch of that name appeared", { refs: [...DEFAULT_REFS, ref("local", "feat/new", sha("c"))] }],
    ["a local branch is now its folder", { refs: [...DEFAULT_REFS, ref("local", "feat", sha("c"))] }],
    ["the remote branch moved", { refs: DEFAULT_REFS.map((r) => (r.full === full ? { ...r, sha: sha("9") } : r)) }],
    ["the remote branch is gone", { refs: DEFAULT_REFS.filter((r) => r.full !== full) }],
    ["the remote was removed", { remotes: ["other"] }],
  ];
  for (const [why, live] of cases) {
    const { io, gate } = await opened({}, full);
    io.set(live);
    const outcome = await gate.confirm(HERE, "");
    assert.deepEqual(io.writes(), [], why);
    assert.equal(outcome.kind, "stale", why);
  }
  const { io, gate } = await opened({}, full);
  assert.equal((await gate.confirm(HERE, "")).kind, "done");
  assert.equal(io.writes().length, 2, "R1: track, then switch");
  assert.deepEqual(io.writes()[0][1].slice(-3), ["--track", "feat/new", full]);
  assert.deepEqual(io.writes()[1][1].slice(-1), ["feat/new"]);
});

test("A5: a repo that cannot be read at confirm runs nothing", async () => {
  const { io, gate } = await opened();
  io.state.fail = ["status"];
  const outcome = await gate.confirm(HERE, "");
  assert.deepEqual(io.writes(), []);
  assert.equal(outcome.kind, "stale");
});

test("A5: confirm of a switch makes no name check and reads the repo before the one write", async () => {
  const { io, gate } = await opened();
  await gate.confirm(HERE, "typed text that must be ignored");
  const kinds = io.kinds();
  assert.ok(!kinds.includes("check"), kinds.join(","));
  assert.equal(kinds.filter((k) => k === "switch").length, 1);
  const at = kinds.indexOf("switch");
  assert.ok(kinds.slice(0, at).includes("dirs") && kinds.slice(0, at).includes("status") && kinds.slice(0, at).includes("refs"), kinds.join(","));
  assert.equal(gate.nameError, null);
});

test("A5: the write goes to the machine of the card, with the 120000 ms timeout, in the one exec", async () => {
  const io = fakeIo({ on: "box" });
  const snap = await readSnapshot(io, { cwd: ROOT, on: "box" }), t = target(snap, "refs/heads/feat/a"), gate = newGate(io);
  gate.press("switch", snap, { full: t.full, sha: t.sha });
  io.clear();
  await gate.confirm({ cwd: ROOT, on: "box" }, "");
  assert.equal(switches(io).length, 1);
  assert.deepEqual(switches(io)[0][2], { on: "box", timeout: TIMEOUT });
  for (const [, , opts] of io.calls) assert.equal(opts.on, "box");
});

// ---------- A8: one write at a time ----------

test("A8: the running field of the shared lock names the switch while it runs, and goes after", async () => {
  const hold = deferred();
  const shared = newLock();
  const { io, gate } = await opened({}, "refs/heads/feat/a", { write: () => hold.promise }, shared);
  const pending = gate.confirm(HERE, "");
  await turns();
  assert.deepEqual(shared.running, { action: "switch", root: ROOT, on: null });
  assert.equal(switches(io).length, 1);
  hold.resolve({ code: 0 });
  await pending;
  assert.equal(shared.running, null);
  assert.equal(shared.checking, null);
});

test("A8: while the switch is re-checking, a Fetch press, a run, another press and a second confirm do nothing", async () => {
  const hold = deferred();
  const { io, gate, snap, t } = await opened({}, "refs/heads/feat/a", { hold: { status: hold.promise } });
  const first = gate.confirm(HERE, "");
  await turns();
  assert.equal(gate.confirming, true);
  assert.equal(gate.press("fetch", snap), null);
  assert.equal(await gate.run(), null);
  assert.equal(gate.press("switch", snap, { full: t.full, sha: t.sha }), null);
  assert.equal(await gate.confirm(HERE, ""), null);
  hold.resolve();
  const outcome = await first;
  assert.equal(outcome.kind, "done");
  assert.deepEqual(io.writes().map(([cmd, args]) => kindOf(cmd, args)), ["switch"]);
});

test("A8: two confirms started together run one write", async () => {
  const { io, gate } = await opened();
  const [one, two] = await Promise.all([gate.confirm(HERE, ""), gate.confirm(HERE, "")]);
  assert.equal([one, two].filter(Boolean).length, 1);
  assert.equal(io.writes().length, 1);
  assert.equal(await gate.confirm(HERE, ""), null, "the card is used");
  assert.equal(io.writes().length, 1);
});

test("A8: a second confirm while the write is held does nothing", async () => {
  const hold = deferred();
  const { io, gate } = await opened({}, "refs/heads/feat/a", { write: () => hold.promise });
  const first = gate.confirm(HERE, "");
  await turns();
  assert.equal(await gate.confirm(HERE, ""), null);
  hold.resolve({ code: 0 });
  await first;
  assert.equal(io.writes().length, 1);
});

test("A8: a Fetch pending from before is replaced by the switch card: run does nothing and the only write is the switch", async () => {
  const io = fakeIo({ changed: 1, ahead: 1 });
  const snap = await readSnapshot(io, HERE), t = target(snap, "refs/heads/feat/a"), gate = newGate(io);
  io.clear();
  assert.equal(gate.press("fetch", snap), "run");
  assert.equal(gate.press("switch", snap, { full: t.full, sha: t.sha }), "card");
  assert.equal(await gate.run(), null);
  assert.deepEqual(io.writes(), []);
  await gate.confirm(HERE, "");
  assert.deepEqual(io.writes().map(([cmd, args]) => kindOf(cmd, args)), ["switch"]);
});

test("A8: a Fetch pressed after the switch card replaces it: the confirm does nothing and the only write is the Fetch", async () => {
  const { io, gate, snap } = await opened();
  assert.equal(gate.press("fetch", snap), "run");
  assert.equal(await gate.confirm(HERE, ""), null);
  assert.deepEqual(io.writes(), []);
  await gate.run();
  assert.deepEqual(io.writes().map(([cmd, args]) => kindOf(cmd, args)), ["fetch"]);
});

test("A8: while a Fetch runs, a switch press and a switch confirm do nothing", async () => {
  const hold = deferred();
  const io = fakeIo({}, { write: () => hold.promise });
  const snap = await readSnapshot(io, HERE), t = target(snap, "refs/heads/feat/a"), gate = newGate(io);
  assert.equal(gate.press("fetch", snap), "run");
  const fetching = gate.run();
  await turns();
  assert.equal(gate.press("switch", snap, { full: t.full, sha: t.sha }), null);
  assert.equal(await gate.confirm(HERE, ""), null);
  hold.resolve({ code: 0 });
  await fetching;
  assert.deepEqual(io.writes().map(([cmd, args]) => kindOf(cmd, args)), ["fetch"]);
});

test("A8: a drop or a cancel while the re-check is held: the confirm ends with no write", async () => {
  for (const leave of ["drop", "cancel"]) {
    const hold = deferred();
    const { io, gate } = await opened({}, "refs/heads/feat/a", { hold: { refs: hold.promise } });
    const pending = gate.confirm(HERE, "");
    await turns();
    gate[leave]();
    hold.resolve();
    assert.equal(await pending, null, leave);
    assert.deepEqual(io.writes(), [], leave);
    assert.equal(gate.card, null, leave);
  }
});

test("A8: a new card pressed while the re-check is held cannot happen, and one pressed after the drop is not confirmed by the old confirm", async () => {
  const hold = deferred();
  const { io, gate, snap } = await opened({}, "refs/heads/feat/a", { hold: { refs: hold.promise } });
  const pending = gate.confirm(HERE, "");
  await turns();
  gate.drop();
  const t = target(snap, "refs/heads/feat/b");
  assert.equal(gate.press("switch", snap, { full: t.full, sha: t.sha }), null, "the re-check still holds the lock");
  hold.resolve();
  assert.equal(await pending, null);
  assert.deepEqual(io.writes(), []);
});

test("A8: a drop while the write is held does not stop it nor start a second one", async () => {
  const hold = deferred();
  const { io, gate } = await opened({}, "refs/heads/feat/a", { write: () => hold.promise });
  const pending = gate.confirm(HERE, "");
  await turns();
  gate.drop(ROOT, null);
  assert.ok(gate.running, "still running");
  hold.resolve({ code: 0 });
  const outcome = await pending;
  assert.equal(outcome.kind, "done");
  assert.equal(io.writes().length, 1);
  assert.equal(gate.running, null);
});

test("A8: a card of another gate that shares the lock cannot confirm while the lock is held", async () => {
  const shared = newLock();
  const { io, gate } = await opened({}, "refs/heads/feat/a", {}, shared);
  shared.running = { action: "stage", root: ROOT, on: null };
  assert.equal(await gate.confirm(HERE, ""), null);
  assert.deepEqual(io.writes(), []);
  shared.running = null;
  assert.equal((await gate.confirm(HERE, "")).kind, "done");
  assert.equal(io.writes().length, 1);
});

// ---------- A9: the outcome ----------

const OVERWRITE = "error: Your local changes to the following files would be overwritten by checkout:\nAborting\n";
const failed = (stderr, code = 1) => ({ code, stdout: "", stderr });
const cardFor = (full, over = {}) => { const snap = snapOf(over), t = target(snap, full); return { snap, t, card: cardOf("switch", snap, t) }; };
const on = (branch, changed = 0) => snapOf({ branch, changed });

test("A9: exit 0 gives Switch done and Now on <local>, for a local and a remote target", () => {
  const a = cardFor("refs/heads/feat/a"), b = cardFor("refs/remotes/origin/feat/new");
  const one = outcomeOf(a.card, { code: 0, stdout: "", stderr: "Switched to branch 'feat/a'\n" }, { fresh: null });
  assert.deepEqual([one.kind, one.title, one.lines], ["done", "Switch done", ["Now on feat/a"]]);
  assert.equal(one.action, "switch");
  assert.equal(one.root, ROOT);
  const two = outcomeOf(b.card, { code: 0, stdout: "", stderr: "branch 'feat/new' set up to track 'origin/feat/new'.\nSwitched to a new branch 'feat/new'\n" }, { fresh: on("feat/new") });
  assert.deepEqual([two.kind, two.title, two.lines], ["done", "Switch done", ["Now on feat/new"]]);
});

test("A9: an exit other than 0, with the repo now on <local> and not before, is Switched, with an error", () => {
  const a = cardFor("refs/heads/feat/a"), b = cardFor("refs/remotes/origin/feat/new");
  const line = (name) => `Now on ${name}, but git reported an error (a hook can do this).`;
  const one = outcomeOf(a.card, failed("error: post-checkout hook failed\n"), { fresh: on("feat/a") });
  assert.deepEqual([one.kind, one.title, one.lines[0]], ["failed", "Switched, with an error", line("feat/a")]);
  const two = outcomeOf(b.card, failed("hook said no\n", 128), { fresh: on("feat/new") });
  assert.deepEqual([two.kind, two.title, two.lines[0]], ["failed", "Switched, with an error", line("feat/new")]);
  const three = noAnswerOf(a.card, "timed out", { fresh: on("feat/a") });
  assert.deepEqual([three.kind, three.title, three.lines[0]], ["failed", "Switched, with an error", line("feat/a")]);
});

test("A9: not on <local> now, or on it before, or no snapshot, is Switch failed", () => {
  const a = cardFor("refs/heads/feat/a");
  for (const fresh of [on("main"), on("feat/b"), on("feat/A"), on(null), null, { error: "Cannot read" }]) {
    const out = outcomeOf(a.card, failed("fatal: nope\n"), { fresh });
    assert.equal(out.title, "Switch failed", JSON.stringify(fresh));
    assert.equal(out.kind, "failed");
    assert.ok(!out.lines.some((l) => l.startsWith("Now on")), JSON.stringify(fresh));
  }
  // The card was made on feat/a itself (it was on it before): exit 1 and still on it is a plain failure.
  const before = cardFor("refs/heads/feat/a", { branch: "feat/a" });
  const out = outcomeOf(before.card, failed("fatal: nope\n"), { fresh: on("feat/a") });
  assert.equal(out.title, "Switch failed");
  assert.equal(noAnswerOf(before.card, "x", { fresh: on("feat/a") }).title, "Switch failed");
});

test("A9: Switch failed shows git's lines, with no hint, and the full output for Copy", () => {
  const a = cardFor("refs/heads/feat/a");
  const out = outcomeOf(a.card, { code: 128, stdout: "out line\n", stderr: "hint: a hint\nfatal: invalid reference: feat/a\n" }, { fresh: on("main") });
  assert.deepEqual(out.lines, ["fatal: invalid reference: feat/a"]);
  assert.ok(out.full.includes("fatal: invalid reference: feat/a") && out.full.includes("out line"));
});

test("A9: git saying local changes would be overwritten adds the Stash or commit line, after git's lines; any other failure does not", () => {
  const a = cardFor("refs/heads/feat/a", { changed: 2 });
  const out = outcomeOf(a.card, failed(OVERWRITE), { fresh: on("main", 2) });
  assert.deepEqual(out.lines, ["error: Your local changes to the following files would be overwritten by checkout:", "Aborting", "Stash or commit them, then switch."]);
  for (const stderr of ["fatal: invalid reference: x\n", "error: pathspec 'x' did not match\n", "fatal: a branch is expected\n"]) {
    assert.ok(!outcomeOf(a.card, failed(stderr), { fresh: on("main", 2) }).lines.includes("Stash or commit them, then switch."), stderr);
  }
  // Exit 0 never has it, and Switched, with an error does not need it.
  assert.ok(!outcomeOf(a.card, { code: 0, stdout: "", stderr: OVERWRITE }, { fresh: null }).lines.includes("Stash or commit them, then switch."));
});

test("A9: a changed count that is not the card's adds Some files changed; the same count or no snapshot does not", () => {
  const a = cardFor("refs/heads/feat/a", { changed: 2 }), more = "Some files changed: check the repo in a terminal.";
  assert.deepEqual(outcomeOf(a.card, failed("fatal: nope\n"), { fresh: on("main", 3) }).lines, ["fatal: nope", more]);
  assert.deepEqual(outcomeOf(a.card, failed("fatal: nope\n"), { fresh: on("main", 0) }).lines, ["fatal: nope", more]);
  assert.deepEqual(outcomeOf(a.card, failed("fatal: nope\n"), { fresh: on("main", 2) }).lines, ["fatal: nope"]);
  assert.deepEqual(outcomeOf(a.card, failed("fatal: nope\n"), { fresh: null }).lines, ["fatal: nope"]);
  assert.deepEqual(outcomeOf(a.card, failed(OVERWRITE), { fresh: on("main", 3) }).lines.slice(-2), ["Stash or commit them, then switch.", more]);
});

test("A9: no answer keeps the existing text and adds the lines that apply", () => {
  const a = cardFor("refs/heads/feat/a", { changed: 2 }), text = "Git did not answer in 120 s. Check the repo in a terminal before you try again.";
  const none = noAnswerOf(a.card, "`herdr.exec`: stopped", { fresh: null });
  assert.deepEqual([none.kind, none.title, none.lines, none.full], ["no-answer", "Switch failed", [text], "`herdr.exec`: stopped"]);
  assert.deepEqual(noAnswerOf(a.card, "x", { fresh: on("main", 2) }).lines, [text]);
  assert.deepEqual(noAnswerOf(a.card, "x", { fresh: on("main", 5) }).lines, [text, "Some files changed: check the repo in a terminal."]);
  assert.equal(noAnswerOf(a.card, "x", { fresh: on("main", 5) }).kind, "no-answer");
  assert.deepEqual(noAnswerOf(a.card, "x", { fresh: { error: "Cannot read" } }).lines, [text]);
});

test("A9: the other actions' outcomes are as before", () => {
  const snap = snapOf({ ahead: 1 });
  const pull = cardOf("pull", snap);
  assert.deepEqual(outcomeOf(pull, failed("fatal: x\n")).lines, ["fatal: x"]);
  assert.equal(outcomeOf(pull, { code: 0, stdout: "Already up to date.\n" }).title, "Pull done");
  assert.equal(noAnswerOf(pull, "x").lines[0], "Git did not answer in 120 s. Check the repo in a terminal before you try again.");
});

// The gate: every branch of A9 through a confirm.
const afterWrite = (io) => { const at = io.kinds().indexOf("switch"); return at < 0 ? [] : io.kinds().slice(at + 1); };

test("A9 gate: exit 0 is Switch done and the repo is not read again by the gate", async () => {
  const { io, gate } = await opened({ changed: 1 });
  const out = await gate.confirm(HERE, "");
  assert.deepEqual([out.kind, out.title, out.lines], ["done", "Switch done", ["Now on feat/a"]]);
  assert.equal(gate.result, out);
  assert.deepEqual(afterWrite(io), []);
});

test("A9 gate: a failed switch that left the branch reads the repo once more and is Switch failed with the stash line", async () => {
  const { io, gate } = await opened({ changed: 2 }, "refs/heads/feat/a", { write: () => failed(OVERWRITE) });
  const out = await gate.confirm(HERE, "");
  assert.deepEqual([out.kind, out.title], ["failed", "Switch failed"]);
  assert.equal(out.lines.at(-1), "Stash or commit them, then switch.");
  assert.equal(io.writes().length, 1);
  const after = afterWrite(io);
  assert.equal(after.filter((k) => k === "dirs").length, 1, after.join(","));
  assert.ok(after.includes("status") && after.includes("refs"), after.join(","));
});

test("A9 gate: a failed switch with the branch now <local> is Switched, with an error (a hook that exits 1)", async () => {
  const { io, gate } = await opened({}, "refs/heads/feat/a", { write: (_c, _a, _o, live) => { Object.assign(live, snapOf({ branch: "feat/a", refs: DEFAULT_REFS })); return failed("error: post-checkout hook failed\n"); } });
  const out = await gate.confirm(HERE, "");
  assert.deepEqual([out.kind, out.title, out.lines[0]], ["failed", "Switched, with an error", "Now on feat/a, but git reported an error (a hook can do this)."]);
  assert.equal(gate.result, out);
});

test("A9 gate: a remote switch that made the branch and failed is Switched, with an error", async () => {
  const create = (_c, args, _o, live) => { if (!args.includes("switch")) return null; live.refs = [...live.refs, ref("local", "feat/new", sha("c"))]; live.branch = "feat/new"; return failed("hook\n"); };
  const { gate } = await opened({}, "refs/remotes/origin/feat/new", { write: create });
  const out = await gate.confirm(HERE, "");
  assert.deepEqual([out.title, out.lines[0]], ["Switched, with an error", "Now on feat/new, but git reported an error (a hook can do this)."]);
});

test("A9 gate: a rejected exec with the branch unchanged is Switch failed, kind no-answer, and the repo is read again", async () => {
  const { io, gate } = await opened({}, "refs/heads/feat/a", { write: () => { throw new Error("`herdr.exec`: git took longer than 120 s and was stopped"); } });
  const out = await gate.confirm(HERE, "");
  assert.deepEqual([out.kind, out.title], ["no-answer", "Switch failed"]);
  assert.equal(out.lines[0], "Git did not answer in 120 s. Check the repo in a terminal before you try again.");
  assert.ok(out.full.includes("took longer than 120 s"));
  assert.equal(afterWrite(io).filter((k) => k === "dirs").length, 1);
});

test("A9 gate: a rejected exec with the branch now <local> is Switched, with an error", async () => {
  const { gate } = await opened({}, "refs/heads/feat/a", { write: (_c, _a, _o, live) => { Object.assign(live, snapOf({ branch: "feat/a" })); throw new Error("stopped"); } });
  const out = await gate.confirm(HERE, "");
  assert.deepEqual([out.kind, out.title, out.lines[0]], ["failed", "Switched, with an error", "Now on feat/a, but git reported an error (a hook can do this)."]);
});

test("A9 gate: a rejected exec with changed files that moved adds Some files changed", async () => {
  const { gate } = await opened({ changed: 2 }, "refs/heads/feat/a", { write: (_c, _a, _o, live) => { live.changed = 6; throw new Error("stopped"); } });
  const out = await gate.confirm(HERE, "");
  assert.deepEqual(out.lines.slice(-1), ["Some files changed: check the repo in a terminal."]);
  assert.equal(out.title, "Switch failed");
});

test("A9 gate: when the second read fails, the outcome is still Switch failed, with no throw", async () => {
  for (const mode of ["fail", "reject"]) {
    const { io, gate } = await opened({}, "refs/heads/feat/a", { write: (_c, _a, _o, live) => { io.state[mode] = ["dirs"]; return failed("fatal: nope\n"); } });
    const out = await gate.confirm(HERE, "");
    assert.deepEqual([out.kind, out.title, out.lines], ["failed", "Switch failed", ["fatal: nope"]], mode);
    assert.equal(gate.running, null);
  }
});

test("A9 gate: the lock stays held while the snapshot is read again", async () => {
  const hold = deferred();
  const shared = newLock();
  // Only the reads that come after the write wait: the write itself puts the hold in place.
  const { io, gate, snap } = await opened({}, "refs/heads/feat/a", { write: () => { io.state.hold = { dirs: hold.promise }; return failed("fatal: nope\n"); } }, shared);
  const pending = gate.confirm(HERE, "");
  await until(() => afterWrite(io).includes("dirs"));
  assert.ok(shared.running, "running while the second read is held");
  assert.equal(gate.press("fetch", snap), null);
  assert.equal(gate.press("switch", snap, { full: "refs/heads/feat/b", sha: sha("b") }), null);
  assert.equal(gate.result, null, "no result yet");
  hold.resolve();
  const out = await pending;
  assert.equal(shared.running, null);
  assert.equal(gate.result, out);
  assert.equal(io.writes().length, 1);
});

async function until(ready) {
  for (let i = 0; i < 500; i++) {
    if (ready()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error("the condition never held");
}

test("A9 gate: the second read goes to the folder and the machine of the card", async () => {
  const io = fakeIo({ on: "box" }, { write: () => failed("fatal: nope\n") });
  const snap = await readSnapshot(io, { cwd: ROOT, on: "box" }), t = target(snap, "refs/heads/feat/a"), gate = newGate(io);
  gate.press("switch", snap, { full: t.full, sha: t.sha });
  io.clear();
  await gate.confirm({ cwd: ROOT, on: "box" }, "");
  const at = io.kinds().indexOf("switch"), later = io.calls.slice(at + 1);
  assert.ok(later.length >= 4);
  for (const [, args, opts] of later) { assert.equal(opts.on, "box"); assert.equal(args[args.indexOf("-C") + 1], ROOT); }
});
