// The rulings R1 to R7 of the branch switch (.spec/herdsidian-branch-switch-specification.md, "Rulings after the first Opus review").
// R1 and R2 replace the commands of A4: the assertions of the three older switch tests that pin the old commands are listed in the
// report of the author. Written from the rulings only. A name that does not exist yet fails the test that needs it, with a clear message.
import { mountGit, fakeRepo, fakeOps, focusRepo, deferred, commitsOf, reset, state, findById, walk, texts, settle } from "./support/git-kit.js";
import { test as nodeTest, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

beforeEach(() => { reset(); state.toasts = []; state.runs = []; });

let actions, run, lockMod;
const loaded = Promise.all([import("../mods/herdsidian/git-actions.js"), import("../mods/herdsidian/git-run.js"), import("../mods/herdsidian/git-lock.js")]).then(
  ([a, r, l]) => { actions = a; run = r; lockMod = l; return null; }, (error) => error);
const test = (name, fn) => nodeTest(name, async (t) => { const error = await loaded; if (error) throw error; return fn(t); });
const need = (mod, file, name) => {
  if (mod[name] === undefined) throw new Error(`${file} does not export ${name}: the ruling is not built yet`);
  return mod[name];
};
const A = (name) => need(actions, "git-actions.js", name);
const switchTargets = (s) => A("switchTargets")(s);
const switchCommand = (...a) => A("switchCommand")(...a);
const trackCommand = (...a) => A("trackCommand")(...a);
const readSnapshot = (...a) => need(run, "git-run.js", "readSnapshot")(...a);
const newGate = (io, lock) => new (need(run, "git-run.js", "ActionGate"))(io, lock);
const newLock = () => new (need(lockMod, "git-lock.js", "WriteLock"))();

const H = "1a2b3c4" + "d".repeat(33);
const sha = (c) => c.repeat(40);
const ROOT = "/work/repo";
const HERE = { cwd: ROOT, on: null };
const NUL = "\0";
const TIMEOUT = 120000;
const UP = { remote: "origin", ref: "refs/heads/main", short: "origin/main" };
const PREFIX = { local: "refs/heads/", remote: "refs/remotes/", tag: "refs/tags/" };
const ref = (kind, name, s, extra = {}) => ({ full: `${PREFIX[kind]}${name}`, name, kind, sha: s, ...extra });
const BASE_REFS = [ref("local", "main", H, { at: 1700000100000 }), ref("local", "feat/a", sha("a"), { at: 1700000300000 }), ref("remote", "origin/main", H),
  ref("remote", "origin/feat/new", sha("c"), { at: 1700000400000 })];

function snapOf(over = {}) {
  const s = { root: ROOT, gitDir: `${ROOT}/.git`, on: null, head: H, branch: "main", upstream: UP, ahead: 0, behind: 0, remotes: ["origin"],
    changed: 0, unmerged: 0, op: null, ops: [], stash: null, refs: BASE_REFS, ...over };
  s.refs = s.refs.map((r) => ({ ...r, current: r.kind === "local" && r.name === s.branch, ...(r.kind === "local" && r.name === s.branch ? { sha: s.head } : {}) }));
  return s;
}
const target = (snap, full) => {
  const all = switchTargets(snap), found = [...all.local, ...all.remote].find((t) => t.full === full);
  assert.ok(found, `${full} is a target`);
  return found;
};

// ---------- a fake io ----------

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
  return { "rev-parse": "dirs", status: "status", "for-each-ref": "refs", remote: "remotes", "check-ref-format": "check", stash: "stash-list" }[sub] ?? "other";
}
const WRITES = ["switch", "track", "fetch", "pull", "push", "stash"];
function status2(s) {
  const records = [`# branch.oid ${s.head ?? "(initial)"}`, `# branch.head ${s.branch ?? "(detached)"}`];
  if (s.branch && s.upstream) records.push(`# branch.upstream ${s.upstream.short}`, `# branch.ab +${s.ahead} -${s.behind}`);
  for (let i = 1; i <= s.changed; i++) records.push(`1 .M N... 100644 100644 100644 ${sha("a")} ${sha("b")} src/file${i}.js`);
  return records.map((r) => r + NUL).join("");
}
function refLines(s, nine) {
  return s.refs.map((r) => {
    const current = r.kind === "local" && r.name === s.branch, up = current ? s.upstream : null;
    const seven = [r.full, current ? s.head : r.sha, "", "", up?.remote ?? "", up?.ref ?? "", current ? "*" : " "];
    return (nine ? [...seven, r.worktree ?? (current ? s.root : ""), r.at == null ? "" : Math.floor(r.at / 1000)] : seven).join(NUL) + "\n";
  }).join("");
}
// state.write(kind, args, opts, live) -> a result, a promise or throws. state.refs: "" (as git 2.23+), "old" (git older than 2.23),
// or { stderr, code } (any other failure), or "reject".
function fakeIo(over = {}, extra = {}) {
  const live = snapOf(over), calls = [], st = { write: null, refs: "", ...extra };
  return {
    calls, live, state: st,
    set: (patch) => { Object.assign(live, patch); live.refs = snapOf({ ...live, ...patch }).refs; },
    kinds: () => calls.map(([cmd, args]) => kindOf(cmd, args)),
    writes: () => calls.filter(([cmd, args]) => WRITES.includes(kindOf(cmd, args))),
    exec: async (cmd, args, opts) => {
      calls.push([cmd, args, opts]);
      const kind = kindOf(cmd, args);
      if (WRITES.includes(kind)) {
        const reply = typeof st.write === "function" ? await st.write(kind, args, opts, live) : st.write;
        return { stdout: "", stderr: "", code: 0, ...(reply ?? {}) };
      }
      switch (kind) {
        case "dirs": return done(`${live.root}\n${live.root}/.git\n`);
        case "status": return done(status2(live));
        case "refs": {
          const nine = args.some((a) => a.includes("%(worktreepath)"));
          if (st.refs === "reject") throw new Error("fake refs rejection");
          if (st.refs && typeof st.refs === "object") return done("", st.refs.stderr, st.refs.code);
          if (nine && st.refs === "old") return done("", "fatal: unknown field name: worktreepath\n", 129);
          return done(refLines(live, nine));
        }
        case "remotes": return done(live.remotes.map((r) => `${r}\n`).join(""));
        default: return done();
      }
    },
    readTextFile: async (path) => (live.ops.some((name) => path.endsWith(`/${name}`)) ? "1\n" : null),
  };
}
async function opened(over = {}, full = "refs/remotes/origin/feat/new", extra = {}, lock) {
  const io = fakeIo(over, extra), snap = await readSnapshot(io, HERE), gate = newGate(io, lock), t = target(snap, full);
  io.calls.length = 0;
  assert.equal(gate.press("switch", snap, { full: t.full, sha: t.sha }), "card");
  return { io, gate, snap, t };
}
async function turns() {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setTimeout(resolve, 1));
}

// ---------- R1 and R2: the commands ----------

const LOCAL_ARGS = (root, name) => ["-C", root, "switch", "--no-guess", "--no-overwrite-ignore", "--no-recurse-submodules", name];

test("R2: the local command is exactly switch --no-guess --no-overwrite-ignore --no-recurse-submodules <local>, with 120000 ms", () => {
  const t = target(snapOf(), "refs/heads/feat/a");
  assert.deepEqual(switchCommand(ROOT, t), { cmd: "git", args: LOCAL_ARGS(ROOT, "feat/a"), timeout: TIMEOUT });
});

test("R2: switchCommand gives the same command for a remote target (its local name), and --track=direct is gone", () => {
  const snap = snapOf({ remotes: ["origin", "team/a"], refs: [...BASE_REFS, ref("remote", "team/a/x", sha("d"))] });
  assert.deepEqual(switchCommand(ROOT, target(snap, "refs/remotes/origin/feat/new")), { cmd: "git", args: LOCAL_ARGS(ROOT, "feat/new"), timeout: TIMEOUT });
  assert.deepEqual(switchCommand("/work/o", target(snap, "refs/remotes/team/a/x")), { cmd: "git", args: LOCAL_ARGS("/work/o", "x"), timeout: TIMEOUT });
  for (const full of ["refs/heads/feat/a", "refs/remotes/origin/feat/new"]) {
    const args = switchCommand(ROOT, target(snap, full)).args;
    assert.ok(!args.includes("--track=direct") && !args.includes("-c") && !args.includes("--track"), args.join(" "));
    assert.ok(!args.some((a) => a.startsWith("refs/")), args.join(" "));
  }
});

test("R1: trackCommand is exactly branch --track <local> refs/remotes/<remote>/<local>, with 120000 ms, for a remote with a slash too", () => {
  const snap = snapOf({ remotes: ["origin", "team/a"], refs: [...BASE_REFS, ref("remote", "team/a/x", sha("d"))] });
  assert.deepEqual(trackCommand(ROOT, target(snap, "refs/remotes/origin/feat/new")),
    { cmd: "git", args: ["-C", ROOT, "branch", "--track", "feat/new", "refs/remotes/origin/feat/new"], timeout: TIMEOUT });
  assert.deepEqual(trackCommand("/work/o", target(snap, "refs/remotes/team/a/x")),
    { cmd: "git", args: ["-C", "/work/o", "branch", "--track", "x", "refs/remotes/team/a/x"], timeout: TIMEOUT });
});

test("R1: commandOf of a switch card is switchCommand, for both kinds", () => {
  const snap = snapOf();
  for (const full of ["refs/heads/feat/a", "refs/remotes/origin/feat/new"]) {
    const t = target(snap, full);
    assert.deepEqual(A("commandOf")(A("cardOf")("switch", snap, t), ""), switchCommand(ROOT, t));
  }
});

const kindsOf = (io) => io.writes().map(([cmd, args]) => kindOf(cmd, args));

test("R1: a remote switch runs track then switch, exactly, each with the timeout and the machine; a local switch runs only the switch", async () => {
  const { io, gate, t } = await opened();
  const out = await gate.confirm(HERE, "");
  assert.deepEqual(kindsOf(io), ["track", "switch"]);
  assert.deepEqual(io.writes().map(([cmd, args, opts]) => [cmd, args, opts]), [
    ["git", trackCommand(ROOT, t).args, { on: null, timeout: TIMEOUT }], ["git", switchCommand(ROOT, t).args, { on: null, timeout: TIMEOUT }]]);
  assert.deepEqual([out.kind, out.title, out.lines], ["done", "Switch done", ["Now on feat/new"]]);
  const local = await opened({}, "refs/heads/feat/a");
  await local.gate.confirm(HERE, "");
  assert.deepEqual(kindsOf(local.io), ["switch"]);
});

test("R1: both commands run under one hold of the shared lock: running is never null between them, and nothing else can start", async () => {
  const first = deferred(), second = deferred();
  const lock = newLock();
  let value = null;
  const history = [];
  Object.defineProperty(lock, "running", { get: () => value, set: (v) => { history.push(v); value = v; } });
  const seen = [];
  const { io, gate, snap } = await opened({}, "refs/remotes/origin/feat/new", {
    write: (kind) => { seen.push([kind, value]); return kind === "track" ? first.promise : second.promise; } }, lock);
  const pending = gate.confirm(HERE, "");
  await turns();
  assert.deepEqual(kindsOf(io), ["track"]);
  assert.ok(lock.running, "held during the first command");
  assert.equal(gate.press("fetch", snap), null);
  first.resolve({ code: 0 });
  await turns();
  assert.deepEqual(kindsOf(io), ["track", "switch"]);
  assert.ok(lock.running, "held during the second command");
  assert.equal(gate.press("fetch", snap), null);
  assert.equal(await gate.confirm(HERE, ""), null);
  second.resolve({ code: 0 });
  await pending;
  assert.ok(seen.every(([, held]) => held), JSON.stringify(seen));
  assert.equal(lock.running, null);
  assert.equal(history.filter((v) => v === null).length, 1, `one release only: ${JSON.stringify(history)}`);
  assert.equal(history.at(-1), null);
});

test("R1: when the first command exits non-zero the second never runs, and the outcome is Switch failed with git's lines", async () => {
  const { io, gate } = await opened({}, "refs/remotes/origin/feat/new", { write: (kind) => (kind === "track" ? { code: 128, stderr: "fatal: cannot set up tracking information\n" } : null) });
  const out = await gate.confirm(HERE, "");
  assert.deepEqual(kindsOf(io), ["track"]);
  assert.deepEqual([out.kind, out.title], ["failed", "Switch failed"]);
  assert.ok(out.lines.includes("fatal: cannot set up tracking information"), JSON.stringify(out.lines));
  assert.equal(gate.running, null);
  assert.equal(gate.result, out);
});

test("R1: when the first command rejects the second never runs, and the outcome is Switch failed with the no-answer text", async () => {
  const { io, gate } = await opened({}, "refs/remotes/origin/feat/new", { write: (kind) => { if (kind === "track") throw new Error("stopped"); return null; } });
  const out = await gate.confirm(HERE, "");
  assert.deepEqual(kindsOf(io), ["track"]);
  assert.equal(out.title, "Switch failed");
  assert.equal(out.kind, "no-answer");
  assert.equal(out.lines[0], "Git did not answer in 120 s. Check the repo in a terminal before you try again.");
  assert.equal(gate.running, null);
});

test("R1: when the second command fails the outcome is as A9 says, after both ran", async () => {
  const { io, gate } = await opened({ changed: 1 }, "refs/remotes/origin/feat/new", { write: (kind) => (kind === "switch" ? { code: 1, stderr: "error: Your local changes to the following files would be overwritten by checkout:\nAborting\n" } : null) });
  const out = await gate.confirm(HERE, "");
  assert.deepEqual(kindsOf(io), ["track", "switch"]);
  assert.equal(out.title, "Switch failed");
  assert.ok(out.lines.includes("Stash or commit them, then switch."));
});

// ---------- R3: the branch that was created ----------

const failedSwitch = { code: 1, stderr: "error: Your local changes to the following files would be overwritten by checkout:\nAborting\n" };
const CREATED = "Branch feat/new was created; you are still on main.";
function cardOfFor(full, over = {}) { const snap = snapOf(over); return A("cardOf")("switch", snap, target(snap, full)); }

test("R3: a remote switch that did not end on <local>, with the local branch now there, ends its lines with Branch <local> was created; you are still on <old>", () => {
  const card = cardOfFor("refs/remotes/origin/feat/new");
  const fresh = snapOf({ refs: [...BASE_REFS, ref("local", "feat/new", sha("c"))] });
  const out = A("outcomeOf")(card, failedSwitch, { fresh });
  assert.equal(out.title, "Switch failed");
  assert.equal(out.lines.at(-1), CREATED);
  assert.ok(out.lines.includes("Stash or commit them, then switch."), "the older lines stay, before it");
  const none = A("noAnswerOf")(card, "stopped", { fresh });
  assert.equal(none.lines.at(-1), CREATED);
});

test("R3: the text for a detached HEAD says still on the same commit", () => {
  const card = cardOfFor("refs/remotes/origin/feat/new", { branch: null });
  const fresh = snapOf({ branch: null, refs: [...BASE_REFS, ref("local", "feat/new", sha("c"))] });
  assert.equal(A("outcomeOf")(card, failedSwitch, { fresh }).lines.at(-1), "Branch feat/new was created; you are still on the same commit.");
});

test("R3: no such line when the branch was not created, with no snapshot, for a local target, or on success", () => {
  const card = cardOfFor("refs/remotes/origin/feat/new");
  for (const fresh of [snapOf(), null, { error: "x" }]) assert.ok(!A("outcomeOf")(card, failedSwitch, { fresh }).lines.some((l) => l.includes("was created")), JSON.stringify(fresh?.branch));
  const local = cardOfFor("refs/heads/feat/a");
  const fresh = snapOf({ refs: [...BASE_REFS, ref("local", "feat/new", sha("c"))] });
  assert.ok(!A("outcomeOf")(local, failedSwitch, { fresh }).lines.some((l) => l.includes("was created")));
  assert.ok(!A("outcomeOf")(card, { code: 0, stdout: "", stderr: "" }, { fresh }).lines.some((l) => l.includes("was created")));
});

test("R3: on <local> after the failure it stays Switched, with an error, with no created line", () => {
  const card = cardOfFor("refs/remotes/origin/feat/new");
  const out = A("outcomeOf")(card, { code: 1, stderr: "hook\n" }, { fresh: snapOf({ branch: "feat/new", refs: [...BASE_REFS, ref("local", "feat/new", sha("c"))] }) });
  assert.equal(out.title, "Switched, with an error");
  assert.ok(!out.lines.some((l) => l.includes("was created")));
});

// ---------- R4: the folders ----------

const reasons = (locals, remotes, over = {}) => {
  const snap = snapOf({ refs: [ref("local", "main", H), ...locals.map((n, i) => ref("local", n, sha(String(i + 1)))), ...remotes.map((n, i) => ref("remote", `origin/${n}`, sha(String(i + 5))))], ...over });
  return { snap, of: (name) => target(snap, `refs/remotes/origin/${name}`).reason, localOf: (name) => target(snap, `refs/heads/${name}`).reason };
};

test("R4: Team/x against team/y is refused, with the local branch's name; the same spelling is not", () => {
  const r = reasons(["Team/x"], ["team/y"]);
  assert.equal(r.of("team/y"), "Conflicts with Team/x");
  const same = reasons(["team/x"], ["team/y"]);
  assert.equal(same.of("team/y"), null);
  assert.equal(reasons(["Team/x"], ["Team/y"]).of("Team/y"), null);
});

test("R4: it works the other way and for Unicode forms, folded", () => {
  assert.equal(reasons(["team/x"], ["Team/y"]).of("Team/y"), "Conflicts with team/x");
  assert.equal(reasons(["Café/x"], ["Café/y"]).of("Café/y"), "Conflicts with Café/x");
  assert.equal(reasons(["Café/x"], ["Café/y"]).of("Café/y"), null);
});

test("R4: nested folders: any folder of the path counts, and a different folder does not", () => {
  assert.equal(reasons(["a/Team/x"], ["a/team/y"]).of("a/team/y"), "Conflicts with a/Team/x");
  assert.equal(reasons(["a/Team/x"], ["A/team/y"]).of("A/team/y"), "Conflicts with a/Team/x");
  assert.equal(reasons(["Team/sub/x"], ["team/other/y"]).of("team/other/y"), "Conflicts with Team/sub/x");
  assert.equal(reasons(["a/team/x"], ["a/team/y"]).of("a/team/y"), null);
  assert.equal(reasons(["b/Team/x"], ["a/team/y"]).of("a/team/y"), null);
  assert.equal(reasons(["Teams/x"], ["team/y"]).of("team/y"), null);
  assert.equal(reasons(["Team"], ["team/y"]).of("team/y"), "Conflicts with Team", "a branch named like the folder is a conflict already");
});

test("R4: only a remote target is refused: the local branches stay open to each other, and a name with no folder is not affected", () => {
  const r = reasons(["Team/x", "team/y"], []);
  assert.equal(r.localOf("Team/x"), null);
  assert.equal(r.localOf("team/y"), null);
  assert.equal(reasons(["Team/x"], ["solo"]).of("solo"), null);
});

// ---------- R5: git older than 2.23 ----------

const refsReads = (io) => io.calls.filter(([cmd, args]) => kindOf(cmd, args) === "refs");

test("R5: unknown field name on the nine-field read gives one more read with the old seven fields, and oldGit: true", async () => {
  const io = fakeIo({}, { refs: "old" });
  const snap = await readSnapshot(io, HERE);
  assert.equal(snap.error, undefined);
  assert.equal(snap.oldGit, true);
  const reads = refsReads(io);
  assert.equal(reads.length, 2);
  const format = (args) => args.find((a) => a.startsWith("--format="));
  assert.ok(format(reads[0][1]).includes("%(worktreepath)"));
  assert.ok(!format(reads[1][1]).includes("worktreepath") && !format(reads[1][1]).includes("committerdate"));
  assert.equal(format(reads[1][1]).split("%00").length, 7);
  assert.deepEqual(snap.refs.map((r) => r.full), BASE_REFS.map((r) => r.full));
  for (const r of snap.refs) assert.ok(!r.worktree && (r.at === undefined || r.at === null));
  assert.equal(snap.branch, "main");
  assert.deepEqual(snap.remotes, ["origin"]);
});

test("R5: a modern git has one refs read and no oldGit", async () => {
  const io = fakeIo();
  const snap = await readSnapshot(io, HERE);
  assert.equal(refsReads(io).length, 1);
  assert.ok(!snap.oldGit);
});

test("R5: any other failure of the refs read is an error with exactly one refs read", async () => {
  for (const refs of [{ stderr: "fatal: not a git repository\n", code: 128 }, { stderr: "fatal: unknown field name: foo\n", code: 128 }, { stderr: "", code: 1 }, "reject"]) {
    const io = fakeIo({}, { refs });
    const snap = await readSnapshot(io, HERE);
    assert.ok(snap.error, JSON.stringify(refs));
    assert.equal(refsReads(io).length, 1, JSON.stringify(refs));
    assert.ok(!snap.oldGit);
  }
});

test("R5: a failing second read is an error", async () => {
  const io = fakeIo({}, { refs: "old" });
  const inner = io.exec;
  io.exec = async (cmd, args, opts) => (kindOf(cmd, args) === "refs" && !args.some((a) => a.includes("worktreepath")) ? done("", "fatal: broken\n", 128) : inner(cmd, args, opts));
  const snap = await readSnapshot(io, HERE);
  assert.ok(snap.error);
});

test("R5: disabledReason(switch) is Needs git 2.23 or newer, after the reasons Branch has; the other actions are as before", () => {
  const old = (over = {}) => snapOf({ oldGit: true, ...over });
  const d = (s, running = null) => A("disabledReason")("switch", s, running);
  assert.equal(d(old()), "Needs git 2.23 or newer");
  assert.equal(d(old(), { action: "pull" }), "Pull is running");
  assert.equal(d({ error: "x", oldGit: true }), "Cannot read the repo state");
  assert.equal(d(old({ head: null })), "No commits yet");
  assert.equal(d(old({ op: "merge" })), "Finish the merge first");
  assert.equal(d(old({ unmerged: 1 })), "Resolve the conflicts first");
  assert.equal(d(snapOf()), null);
  for (const action of ["fetch", "pull", "push", "branch", "stash", "pop"]) {
    assert.equal(A("disabledReason")(action, old({ ahead: 1, stash: { hash: sha("5"), message: "x" } }), null), A("disabledReason")(action, snapOf({ ahead: 1, stash: { hash: sha("5"), message: "x" } }), null), action);
  }
});

test("R5: press(switch) on an old git gives null and runs nothing; Branch still opens its card", async () => {
  const io = fakeIo({}, { refs: "old" });
  const snap = await readSnapshot(io, HERE), gate = newGate(io);
  assert.equal(gate.press("switch", snap, { full: "refs/heads/feat/a", sha: sha("a") }), null);
  assert.equal(gate.card, null);
  assert.equal(gate.press("branch", snap), "card");
  assert.deepEqual(io.writes(), []);
});

// ---------- the real repos ----------

const isolated = realpathSync(mkdtempSync(join(tmpdir(), "herdsidian-rulings-home-")));
const env = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))),
  GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
  HOME: isolated, XDG_CONFIG_HOME: isolated, GIT_ATTR_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0",
  GIT_AUTHOR_NAME: "Test Author", GIT_AUTHOR_EMAIL: "author@example.com",
  GIT_COMMITTER_NAME: "Test Committer", GIT_COMMITTER_EMAIL: "committer@example.com" };
const quiet = { env, cwd: isolated, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 24 };
const git = (dir, ...args) => execFileSync("git", ["-C", dir, ...args], quiet);
const read = (dir, ...args) => git(dir, ...args).trim();
const dirs = [isolated];
after(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); });
const put = (dir, name, text) => { mkdirSync(join(dir, name, ".."), { recursive: true }); writeFileSync(join(dir, name), text); };
const commit = (dir, name, text, message) => { put(dir, name, text); git(dir, "add", "-A"); git(dir, "commit", "-q", "-m", message); };
const temp = () => { const dir = realpathSync(mkdtempSync(join(tmpdir(), "herdsidian-rulings-repo-"))); dirs.push(dir); return dir; };

const pexec = promisify(execFile);
function realIo(log) {
  return {
    exec: async (cmd, args, opts = {}) => {
      log.push([cmd, args, opts]);
      try {
        const { stdout, stderr } = await pexec(cmd, args, { ...quiet, ...(opts.timeout ? { timeout: opts.timeout } : {}) });
        return { code: 0, stdout, stderr };
      } catch (error) {
        if (typeof error.code !== "number") throw error;
        return { code: error.code, stdout: String(error.stdout ?? ""), stderr: String(error.stderr ?? "") };
      }
    },
    readTextFile: async (path) => { try { return readFileSync(path, "utf8"); } catch { return null; } },
  };
}
const isWrite = ([cmd, args]) => cmd === "git" && (args.includes("switch") || (args.includes("branch") && args.includes("--track")));
function world() {
  const dir = temp(), origin = join(dir, "origin.git"), a = join(dir, "a");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin], quiet);
  mkdirSync(a);
  git(a, "init", "-q", "-b", "main");
  put(a, "a.txt", "one\ntwo\nthree\n");
  commit(a, "b.txt", "base\n", "base");
  git(a, "remote", "add", "origin", origin);
  git(a, "push", "-q", "-u", "origin", "main");
  return { dir, origin, a };
}
// A branch `name` on origin with the given files, fetched, and not kept locally.
function pushBranch(a, name, files) {
  git(a, "switch", "-q", "-c", name);
  for (const [file, text] of Object.entries(files)) put(a, file, text);
  git(a, "add", "-A");
  git(a, "commit", "-q", "-m", name);
  git(a, "push", "-q", "origin", name);
  git(a, "switch", "-q", "main");
  git(a, "branch", "-q", "-D", name);
  git(a, "fetch", "-q", "origin");
}
function tab(dir) {
  const log = [], io = realIo(log), where = { cwd: dir, on: null }, gate = newGate(io);
  return {
    log, io, gate,
    async open(full) {
      const snap = await readSnapshot(io, where), t = target(snap, full);
      return { snap, target: t, answer: gate.press("switch", snap, { full: t.full, sha: t.sha }) };
    },
    confirm: () => gate.confirm(where, ""),
    writes: () => log.filter(isWrite),
  };
}
// Not the refs: a failed first command may or may not leave the branch; HEAD, the index, the status and the bytes must stay.
function fingerprint(dir) {
  return { head: read(dir, "rev-parse", "HEAD"), branch: read(dir, "symbolic-ref", "-q", "HEAD"), index: read(dir, "ls-files", "-s"),
    status: git(dir, "status", "--porcelain=v2", "-z", "--ignored"), files: Object.fromEntries(["a.txt", "b.txt"].map((f) => [f, readFileSync(join(dir, f)).toString("base64")])) };
}
const EDIT = Buffer.from("one\nmy unsaved work ✓\nthree\n", "utf8");

test("R1 control on real git: the remote switch ends on the branch with its tracking, track then switch, the edit kept", async () => {
  const { a, origin } = world();
  pushBranch(a, "feat/new", { "c.txt": "new\n" });
  writeFileSync(join(a, "a.txt"), EDIT);
  const t = tab(a);
  assert.equal((await t.open("refs/remotes/origin/feat/new")).answer, "card");
  const out = await t.confirm();
  assert.deepEqual([out.kind, out.title, out.lines], ["done", "Switch done", ["Now on feat/new"]]);
  assert.equal(read(a, "symbolic-ref", "--short", "HEAD"), "feat/new");
  assert.equal(read(a, "config", "branch.feat/new.remote"), "origin");
  assert.equal(read(a, "config", "branch.feat/new.merge"), "refs/heads/feat/new");
  assert.equal(read(a, "rev-parse", "HEAD"), read(origin, "rev-parse", "refs/heads/feat/new"));
  assert.equal(readFileSync(join(a, "c.txt"), "utf8"), "new\n");
  assert.deepEqual(readFileSync(join(a, "a.txt")), EDIT);
  assert.deepEqual(t.writes().map(([, args]) => args.slice(2, 5)), [["branch", "--track", "feat/new"], ["switch", "--no-guess", "--no-overwrite-ignore"]]);
});

const REFUSED = [
  ["a narrowed fetch refspec", "feat/new", (a) => { git(a, "config", "--replace-all", "remote.origin.fetch", "+refs/heads/main:refs/remotes/origin/main"); }],
  ["two remotes on the same refs", "feat/new", (a, { origin }) => { git(a, "remote", "add", "other", origin); git(a, "config", "--replace-all", "remote.other.fetch", "+refs/heads/*:refs/remotes/origin/*"); }],
  ["a held .git/config.lock", "feat/new", (a) => { writeFileSync(join(a, ".git", "config.lock"), ""); }],
  ["a local symref head against feat2/x", "feat2/x", (a) => { git(a, "symbolic-ref", "refs/heads/feat2", "refs/heads/main"); }],
];
for (const [why, name, setup] of REFUSED) {
  test(`R1 on real git: ${why}: nothing of the working tree, the index or HEAD changes, with an unsaved edit`, async () => {
    const w = world(), { a } = w;
    pushBranch(a, name, { "c.txt": "new\n" });
    writeFileSync(join(a, "a.txt"), EDIT);
    setup(a, w);
    const before = fingerprint(a);
    const t = tab(a);

    const { answer } = await t.open(`refs/remotes/origin/${name}`);
    const out = answer === "card" ? await t.confirm() : null;

    assert.notEqual(out?.kind, "done");
    assert.deepEqual(fingerprint(a), before);
    assert.deepEqual(readFileSync(join(a, "a.txt")), EDIT);
    assert.equal(existsSync(join(a, "c.txt")), false, "the target's file never arrived");
    assert.ok(!t.log.some(([, args]) => args.includes("switch")), "the switch never ran");
  });
}

// R2: a submodule whose target commit tracks an ignored file.
test("R2 on real git: with submodule.recurse=true an ignored sub/.env that the target's submodule commit tracks keeps its bytes", async () => {
  const { dir, a } = world();
  const subOrigin = join(dir, "subrepo");
  mkdirSync(subOrigin);
  git(subOrigin, "init", "-q", "-b", "main");
  put(subOrigin, ".gitignore", ".env\n");
  commit(subOrigin, "lib.txt", "one\n", "sub one");
  const s1 = read(subOrigin, "rev-parse", "HEAD");
  put(subOrigin, ".env", "tracked by the target\n");
  put(subOrigin, "lib.txt", "two\n");
  git(subOrigin, "add", "-f", "--", ".env", "lib.txt");
  git(subOrigin, "commit", "-q", "-m", "sub two");
  const s2 = read(subOrigin, "rev-parse", "HEAD");
  // -c protocol.file.allow=always only here, to build the fixture.
  git(a, "-c", "protocol.file.allow=always", "submodule", "add", "-q", subOrigin, "sub");
  git(a, "-C", "sub", "checkout", "-q", s1);
  git(a, "add", "-A");
  git(a, "commit", "-q", "-m", "sub at one");
  git(a, "switch", "-q", "-c", "feat");
  git(a, "-C", "sub", "checkout", "-q", s2);
  git(a, "add", "-A");
  git(a, "commit", "-q", "-m", "sub at two");
  git(a, "switch", "-q", "--no-recurse-submodules", "main");
  git(a, "-C", "sub", "checkout", "-q", s1);
  const mine = Buffer.from("MY_SECRET=\u2713\n", "utf8");
  writeFileSync(join(a, "sub", ".env"), mine);
  git(a, "config", "submodule.recurse", "true");
  assert.equal(read(join(a, "sub"), "status", "--porcelain", "--ignored").includes("!! .env"), true, "fixture: .env is ignored in sub");
  const t = tab(a);

  assert.equal((await t.open("refs/heads/feat")).answer, "card");
  const out = await t.confirm();

  assert.deepEqual(readFileSync(join(a, "sub", ".env")), mine, "the ignored file is byte-equal");
  assert.equal(read(join(a, "sub"), "rev-parse", "HEAD"), s1, "the submodule was not moved");
  assert.equal(out.title, "Switch done");
  assert.deepEqual(t.writes()[0][1], LOCAL_ARGS(a, "feat"));
});

// ---------- R3 on real git ----------

const conflicting = (a) => { pushBranch(a, "feat/new", { "a.txt": "one\nFEAT\nthree\n" }); writeFileSync(join(a, "a.txt"), EDIT); };

test("R3 on real git: a remote switch refused by a conflicting edit leaves the created branch, and the panel says so, last", async () => {
  const { a } = world();
  conflicting(a);
  const t = tab(a);
  assert.equal((await t.open("refs/remotes/origin/feat/new")).answer, "card");
  const out = await t.confirm();
  assert.equal(out.title, "Switch failed");
  assert.equal(out.lines.at(-1), "Branch feat/new was created; you are still on main.", JSON.stringify(out.lines));
  assert.ok(out.lines.includes("Stash or commit them, then switch."));
  assert.equal(read(a, "rev-parse", "--verify", "-q", "refs/heads/feat/new").length, 40, "the branch was created and is kept");
  assert.equal(read(a, "symbolic-ref", "--short", "HEAD"), "main");
  assert.deepEqual(readFileSync(join(a, "a.txt")), EDIT);
  assert.equal(t.writes().length, 2);
});

test("R3 on real git: the text for a detached HEAD", async () => {
  const { a } = world();
  conflicting(a);
  git(a, "checkout", "-q", "--detach");
  const head = read(a, "rev-parse", "HEAD");
  const t = tab(a);
  assert.equal((await t.open("refs/remotes/origin/feat/new")).answer, "card");
  const out = await t.confirm();
  assert.equal(out.lines.at(-1), "Branch feat/new was created; you are still on the same commit.", JSON.stringify(out.lines));
  assert.equal(read(a, "rev-parse", "HEAD"), head);
});

test("R3 on real git: no such line when the branch was not created, or when a local target failed", async () => {
  const w = world(), { a } = w;
  pushBranch(a, "feat2/x", { "c.txt": "x\n" });
  git(a, "symbolic-ref", "refs/heads/feat2", "refs/heads/main");
  const t = tab(a), { answer } = await t.open("refs/remotes/origin/feat2/x");
  const out = answer === "card" ? await t.confirm() : null;
  assert.ok(!(out?.lines ?? []).some((l) => l.includes("was created")), JSON.stringify(out?.lines));
  const two = world();
  git(two.a, "switch", "-q", "-c", "feat");
  commit(two.a, "a.txt", "one\nFEAT\nthree\n", "feat edits a");
  git(two.a, "switch", "-q", "main");
  writeFileSync(join(two.a, "a.txt"), EDIT);
  const u = tab(two.a);
  assert.equal((await u.open("refs/heads/feat")).answer, "card");
  const failed = await u.confirm();
  assert.equal(failed.title, "Switch failed");
  assert.ok(!failed.lines.some((l) => l.includes("was created")), JSON.stringify(failed.lines));
});

// ---------- the drawn tab: R5, R6, R7 ----------

const T = { foreground: "#eeeeee", background: "#111111", chrome: "#222222", canvas: "#333333", raised: "#2a2a2a", accent: "#ff00aa",
  muted: "#999999", dim: "#555555", hover: "#444444", blocked: "#ffaa00", ansi1: "#ff0001", ansi2: "#00ff02",
  ansi3: "#ffff03", ansi4: "#0000ff", ansi5: "#ff00ff", ansi6: "#00ffff" };
const COMMITS = commitsOf(`
  ${sha("3")} <- ${sha("2")} | third | Ann Lee <ann@example.com>
  ${sha("2")} <- ${sha("1")} | second | Ann Lee <ann@example.com>
  ${sha("1")} <- | first | Ann Lee <ann@example.com>
`);
const VREFS = [{ kind: "local", name: "main", sha: sha("3") }, { kind: "local", name: "feat/a", sha: sha("a") }, { kind: "local", name: "feat/w", sha: sha("d") }];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, what) {
  for (let i = 0; i < 60; i++) {
    const value = await check();
    if (value) return value;
    await sleep(15);
  }
  return assert.fail(`timed out waiting for ${what}`);
}
// The refs read as the kit prints it (seven fields) plus the two new ones; `old` answers the way git older than 2.23 does.
function wrapRefs({ old = false } = {}) {
  const inner = state.exec;
  state.exec = async (cmd, args, opts) => {
    if (cmd === "git" && args.includes("for-each-ref")) {
      const nine = args.some((a) => a.includes("%(worktreepath)"));
      if (old && nine) { await inner(cmd, args, opts); return { code: 129, stdout: "", stderr: "fatal: unknown field name: worktreepath\n" }; }
      const r = await inner(cmd, args, opts);
      if (!nine) return r;
      return { ...r, stdout: r.stdout.split("\n").map((l) => (l ? `${l}\0${l.split("\0")[6] === "*" ? ROOT : l.startsWith("refs/heads/feat/w") ? "/work/trees/w" : ""}\0` : l)).join("\n") };
    }
    return inner(cmd, args, opts);
  };
}
function fakeWorktrees(m) {
  const w = { root: ROOT, trees: [{ path: ROOT, branch: "main" }, { path: "/work/trees/w", branch: "feat/w" }], picks: [],
    pinned: () => null, shown: () => w.root, location: () => ({ cwd: w.root, on: null, space: "s1" }), gitDir: () => null,
    pick: (path) => { w.picks.push(path); }, refresh: () => {} };
  m.host.worktrees = w;
  return w;
}
async function scene({ repo = {}, old = false } = {}) {
  fakeOps();
  const fake = fakeRepo({ commits: COMMITS, refs: VREFS, branch: "main", upstream: UP, ahead: 0, behind: 0, remotes: ["origin"], changed: 0, ...repo });
  wrapRefs({ old });
  const m = mountGit({ theme: T });
  const w = fakeWorktrees(m);
  await until(() => { const t = m.render(); return findById(t, "git-actions") && (findById(t, "git-graph") || findById(t, "git-message")) && t; }, "the Git tab");
  await until(() => walk(m.render()).some((n) => /^git-file-/.test(n.nodeId ?? "")) || true, "the detail");
  await settle();
  return { m, repo: fake, w };
}
const toggle = (m) => { const n = findById(m.render(), "git-branch-toggle"); assert.ok(n, "git-branch-toggle is drawn"); return n; };
const CLICK = { click_count: 1 };
async function openList(m) {
  m.click(toggle(m), CLICK);
  return until(() => { const t = m.render(); return findById(t, "git-branches") && t; }, "git-branches");
}

test("R5 drawn: on a git that does not know worktreepath the tab is drawn as in 1.9.0 and the six buttons work", async () => {
  const { m, repo } = await scene({ old: true });
  const tree = m.render();
  assert.ok(findById(tree, "git-graph"), "the graph is drawn");
  assert.equal(findById(tree, "git-message"), null, "no error message");
  for (const action of ["fetch", "pull", "push", "branch", "stash", "pop"]) assert.ok(findById(tree, `git-act-${action}`), action);
  assert.equal(typeof findById(tree, "git-act-fetch").onClick, "function");
  assert.equal(typeof findById(tree, "git-act-branch").onClick, "function");
  assert.equal(repo.log.count("refs") >= 2, true, "the old read happened");
  m.click(findById(tree, "git-act-branch"));
  assert.ok(await until(() => findById(m.render(), "git-confirm"), "the Branch card"));
  m.click(findById(m.render(), "git-confirm-no"));
  await settle();
  m.click(findById(m.render(), "git-act-fetch"));
  await until(() => repo.log.count("fetch") === 1, "the fetch write");
});

test("R5 drawn: another failure of the refs read draws the error state and reads the refs once more only per reload, not twice", async () => {
  fakeOps();
  const fake = fakeRepo({ commits: COMMITS, refs: VREFS, branch: "main", upstream: UP, remotes: ["origin"], fail: ["refs"] });
  const m = mountGit({ theme: T });
  fakeWorktrees(m);
  await until(() => { m.render(); return fake.log.count("refs") > 0; }, "the refs read");
  await settle();
  assert.equal(fake.log.count("refs"), 1, "no second read");
  assert.equal(findById(m.render(), "git-graph"), null);
});

const FETCH_OK = { write: (args) => (args.includes("fetch") ? { code: 0, stdout: "From origin\n" } : null) };

test("R6: while the list is open no result panel is drawn; it is back when the list closes", async () => {
  const { m } = await scene({ repo: FETCH_OK });
  m.click(findById(m.render(), "git-act-fetch"));
  await until(() => findById(m.render(), "git-result"), "git-result");
  await settle();
  assert.ok(findById(m.render(), "git-result"));
  const open = await openList(m);
  assert.equal(findById(open, "git-result"), null, "hidden while the list is open");
  assert.equal(findById(m.render(), "git-result"), null, "still hidden at the next frame");
  m.click(toggle(m), CLICK);
  await settle();
  const closed = m.render();
  assert.equal(findById(closed, "git-branches"), null);
  assert.ok(findById(closed, "git-result"), "back after the list closes");
  assert.ok(texts(findById(closed, "git-result-title")).join(" ").includes("Fetch done"));
});

test("R6: the list closes when the repo has no commit any more, and stays closed when the commits come back", async () => {
  const { m, repo } = await scene();
  await openList(m);
  repo.set({ commits: [], head: null, refs: [], upstream: null });
  await m.apply();
  await until(() => findById(m.render(), "git-message") && !findById(m.render(), "git-branches"), "the list to close");
  repo.set({ commits: COMMITS, head: undefined, refs: VREFS, upstream: UP });
  delete repo.spec.head;
  await m.apply();
  await until(() => findById(m.render(), "git-graph"), "the graph again");
  await settle();
  assert.equal(findById(m.render(), "git-branches"), null, "it was closed, so it stays closed");
});

test("R7: during an action a kept Open in row picks no worktree; with no action it does (control)", async () => {
  const { m, w } = await scene();
  const list = await openList(m);
  const row = findById(list, "git-branch-row-refs/heads/feat/w");
  assert.ok(row, "the Open in row is drawn");
  const kept = row.onClick;
  assert.equal(typeof kept, "function");
  m.tab.gate.lock.running = { action: "stage", root: ROOT, on: null };
  m.click({ onClick: kept }, CLICK);
  await settle();
  assert.deepEqual(w.picks, [], "no pick while another action runs");
  const during = m.render();
  const again = findById(during, "git-branch-row-refs/heads/feat/w");
  if (again?.onClick) m.click(again, CLICK);
  await settle();
  assert.deepEqual(w.picks, []);
  m.tab.gate.lock.running = null;
  const fresh = findById(m.render(), "git-branch-row-refs/heads/feat/w") ?? findById(await openList(m), "git-branch-row-refs/heads/feat/w");
  assert.equal(typeof fresh.onClick, "function");
  m.click(fresh, CLICK);
  await settle();
  assert.deepEqual(w.picks, ["/work/trees/w"], "control: with no action the same click picks");
});

test("R7: an action held from the Git tab itself: the row kept from before picks nothing", async () => {
  const hold = deferred();
  const { m, w, repo } = await scene({ repo: { write: (args) => (args.includes("fetch") ? hold.promise : null) } });
  const list = await openList(m);
  const kept = findById(list, "git-branch-row-refs/heads/feat/w").onClick;
  m.click(findById(m.render(), "git-act-fetch"));
  await until(() => repo.log.count("fetch") === 1, "the fetch write");
  await settle();
  m.click({ onClick: kept }, CLICK);
  await settle();
  assert.deepEqual(w.picks, []);
  hold.resolve({ code: 0 });
  await settle();
});
