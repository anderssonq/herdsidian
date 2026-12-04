// Branch switch of the Git tab on real repos (critical: data; spec .spec/herdsidian-branch-switch-specification.md, "Measured" and A3 to A9).
// Each test builds repos in a temp folder and drives the real readSnapshot, the real builders and the real ActionGate through
// real git. "Nothing happened" is the exec log and the bytes, index, HEAD and refs of the repo.
import { test as nodeTest, after } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, chmodSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The modules load lazily: a name that does not exist yet fails each test with a clear message, not the file at import.
let actions, run;
const loaded = Promise.all([import("../mods/herdsidian/git-actions.js"), import("../mods/herdsidian/git-run.js")]).then(
  ([a, r]) => { actions = a; run = r; return null; }, (error) => error);
const test = (name, fn) => nodeTest(name, async (t) => { const error = await loaded; if (error) throw error; return fn(t); });
const need = (mod, file, name) => {
  if (mod[name] === undefined) throw new Error(`${file} does not export ${name}: the branch switch is not built yet`);
  return mod[name];
};
const switchTargets = (snap) => need(actions, "git-actions.js", "switchTargets")(snap);

// No user or system config, no inherited repo, a fixed author. Every inherited GIT_* key is dropped.
const isolated = realpathSync(mkdtempSync(join(tmpdir(), "herdsidian-switch-home-")));
const env = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))),
  GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
  HOME: isolated, XDG_CONFIG_HOME: isolated, GIT_ATTR_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0",
  GIT_AUTHOR_NAME: "Test Author", GIT_AUTHOR_EMAIL: "author@example.com",
  GIT_COMMITTER_NAME: "Test Committer", GIT_COMMITTER_EMAIL: "committer@example.com" };
// cwd is the isolated temp folder (outside any repo), so a command that forgets `-C` can never touch the real checkout.
const quiet = { env, cwd: isolated, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 24 };

const git = (dir, ...args) => execFileSync("git", ["-C", dir, ...args], quiet);
const read = (dir, ...args) => git(dir, ...args).trim();
const dirs = [isolated];
after(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); });

const put = (dir, name, text) => { mkdirSync(join(dir, name, ".."), { recursive: true }); writeFileSync(join(dir, name), text); };
const commit = (dir, name, text, message) => { put(dir, name, text); git(dir, "add", "-A"); git(dir, "commit", "-q", "-m", message); };
const temp = () => { const dir = realpathSync(mkdtempSync(join(tmpdir(), "herdsidian-switch-repo-"))); dirs.push(dir); return dir; };

// The io of the gate: real git, one process per exec, a non-zero exit is a result, a failure to run is a rejection.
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
const isSwitch = ([cmd, args]) => cmd === "git" && args.includes("switch");

// The repo `a`: main with a.txt and b.txt, a bare origin that has main, and a clone state as the Git tab would see it.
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

// A gate on the repo `dir`, with its io log. open(full) presses; confirm() confirms; nothing runs before confirm.
function tab(dir, where = { cwd: dir, on: null }) {
  const log = [], io = realIo(log), gate = new (need(run, "git-run.js", "ActionGate"))(io);
  const snapshot = () => need(run, "git-run.js", "readSnapshot")(io, where);
  return {
    log, io, gate, where, snapshot,
    // -> { snap, target, answer }
    async open(full) {
      const snap = await snapshot(), all = switchTargets(snap), t = [...all.local, ...all.remote].find((x) => x.full === full);
      assert.ok(t, `${full} is a target: ${JSON.stringify([...all.local, ...all.remote].map((x) => x.full))}`);
      return { snap, target: t, answer: gate.press("switch", snap, { full: t.full, sha: t.sha }) };
    },
    confirm: () => gate.confirm(where, ""),
    switches: () => log.filter(isSwitch),
  };
}

// What "nothing changed" means: HEAD, the branch, every ref, the index, the status and the bytes of every file.
function fingerprint(dir, files = ["a.txt", "b.txt"]) {
  return {
    head: read(dir, "rev-parse", "HEAD"), branch: read(dir, "symbolic-ref", "-q", "--short", "HEAD"),
    refs: read(dir, "for-each-ref", "--format=%(refname) %(objectname)"), index: read(dir, "ls-files", "-s"),
    status: git(dir, "status", "--porcelain=v2", "-z", "--ignored"), files: Object.fromEntries(files.map((f) => [f, readFileSync(join(dir, f)).toString("base64")])),
  };
}

// ---------- carried changes ----------

test("Measured: uncommitted changes are carried: an edit and a new file come along and git exits 0", async () => {
  const { a } = world();
  git(a, "switch", "-q", "-c", "feat");
  commit(a, "c.txt", "only on feat\n", "feat adds c");
  git(a, "switch", "-q", "main");
  const edit = Buffer.from("one\nmy unsaved edit ✓\nthree\n", "utf8");
  writeFileSync(join(a, "a.txt"), edit);
  put(a, "new.txt", "untracked\n");
  const t = tab(a);
  assert.equal((await t.open("refs/heads/feat")).answer, "card");
  assert.deepEqual(t.switches(), [], "no write before the confirm");

  const outcome = await t.confirm();

  assert.deepEqual([outcome.kind, outcome.title, outcome.lines], ["done", "Switch done", ["Now on feat"]]);
  assert.equal(read(a, "symbolic-ref", "--short", "HEAD"), "feat");
  assert.deepEqual(readFileSync(join(a, "a.txt")), edit);
  assert.equal(readFileSync(join(a, "new.txt"), "utf8"), "untracked\n");
  assert.equal(readFileSync(join(a, "c.txt"), "utf8"), "only on feat\n");
  assert.equal(t.switches().length, 1);
});

test("Measured: a file that differs between the two commits and is edited makes git refuse; the bytes, HEAD and index are intact", async () => {
  const { a } = world();
  git(a, "switch", "-q", "-c", "feat");
  commit(a, "a.txt", "one\nFEAT\nthree\n", "feat edits a");
  git(a, "switch", "-q", "main");
  const edit = Buffer.from("one\nmy unsaved work ✓\nthree\n", "utf8");
  writeFileSync(join(a, "a.txt"), edit);
  const before = fingerprint(a);
  const t = tab(a);
  assert.equal((await t.open("refs/heads/feat")).answer, "card");

  const outcome = await t.confirm();

  assert.equal(outcome.kind, "failed");
  assert.equal(outcome.title, "Switch failed");
  assert.ok(outcome.lines[0].includes("would be overwritten"), JSON.stringify(outcome.lines));
  assert.equal(outcome.lines.at(-1), "Stash or commit them, then switch.", JSON.stringify(outcome.lines));
  assert.ok(!outcome.lines.includes("Some files changed: check the repo in a terminal."), "the count did not move");
  assert.deepEqual(readFileSync(join(a, "a.txt")), edit);
  assert.deepEqual(fingerprint(a), before);
  assert.equal(t.switches().length, 1, "git was asked once and refused");
});

// ---------- an ignored file ----------

test("Measured: an ignored file that the target tracks is not overwritten (--no-overwrite-ignore): git refuses and the file is intact", async () => {
  const { a } = world();
  commit(a, ".gitignore", "*.log\n", "ignore logs");
  git(a, "switch", "-q", "-c", "feat");
  put(a, "secret.log", "tracked on feat\n");
  git(a, "add", "-f", "secret.log");
  git(a, "commit", "-q", "-m", "feat tracks the log");
  git(a, "switch", "-q", "main");
  const mine = Buffer.from("my ignored data ✓\n", "utf8");
  writeFileSync(join(a, "secret.log"), mine);
  const before = fingerprint(a, ["a.txt", "b.txt", "secret.log"]);
  const t = tab(a);
  assert.equal((await t.open("refs/heads/feat")).answer, "card");

  const outcome = await t.confirm();

  assert.equal(outcome.title, "Switch failed");
  assert.equal(outcome.kind, "failed");
  assert.deepEqual(readFileSync(join(a, "secret.log")), mine, "the ignored file is byte-equal");
  assert.deepEqual(fingerprint(a, ["a.txt", "b.txt", "secret.log"]), before);
  assert.equal(read(a, "symbolic-ref", "--short", "HEAD"), "main");
});

// ---------- a failing hook ----------

test("Measured: a post-checkout hook that exits 1: the branch changed, so the panel says Switched, with an error", async () => {
  const { a } = world();
  git(a, "switch", "-q", "-c", "feat");
  commit(a, "c.txt", "feat\n", "feat adds c");
  git(a, "switch", "-q", "main");
  const hook = join(a, ".git", "hooks", "post-checkout");
  mkdirSync(join(a, ".git", "hooks"), { recursive: true });
  writeFileSync(hook, "#!/bin/sh\necho 'hook says no' >&2\nexit 1\n");
  chmodSync(hook, 0o755);
  const t = tab(a);
  assert.equal((await t.open("refs/heads/feat")).answer, "card");

  const outcome = await t.confirm();

  assert.equal(read(a, "symbolic-ref", "--short", "HEAD"), "feat", "git did change the branch");
  assert.deepEqual([outcome.kind, outcome.title], ["failed", "Switched, with an error"]);
  assert.equal(outcome.lines[0], "Now on feat, but git reported an error (a hook can do this).");
  assert.equal(t.gate.result, outcome);
  assert.equal(t.gate.running, null);
});

test("Measured: the same hook on a remote switch (creates the branch) is Switched, with an error and the branch tracks", async () => {
  const { a, origin } = world();
  git(a, "switch", "-q", "-c", "feat/new");
  commit(a, "c.txt", "new\n", "feat/new");
  git(a, "push", "-q", "origin", "feat/new");
  git(a, "switch", "-q", "main");
  git(a, "branch", "-q", "-D", "feat/new");
  git(a, "fetch", "-q", "origin");
  const hook = join(a, ".git", "hooks", "post-checkout");
  mkdirSync(join(a, ".git", "hooks"), { recursive: true });
  writeFileSync(hook, "#!/bin/sh\nexit 1\n");
  chmodSync(hook, 0o755);
  const t = tab(a);
  assert.equal((await t.open("refs/remotes/origin/feat/new")).answer, "card");
  const outcome = await t.confirm();
  assert.deepEqual([outcome.kind, outcome.title, outcome.lines[0]], ["failed", "Switched, with an error", "Now on feat/new, but git reported an error (a hook can do this)."]);
  assert.equal(read(a, "rev-parse", "refs/heads/feat/new"), read(origin, "rev-parse", "refs/heads/feat/new"));
});

// ---------- the case that must never run ----------

test("Measured: a local feat against the remote branch origin/feat/x never opens a card, runs no switch and touches nothing", async () => {
  const { a } = world();
  git(a, "switch", "-q", "-c", "feat/x");
  commit(a, "c.txt", "x\n", "feat/x");
  git(a, "push", "-q", "origin", "feat/x");
  git(a, "switch", "-q", "main");
  git(a, "branch", "-q", "-D", "feat/x");
  git(a, "branch", "-q", "feat", "main");
  git(a, "fetch", "-q", "origin");
  put(a, "a.txt", "one\nedited\nthree\n");
  const before = fingerprint(a);
  const t = tab(a);

  const { target, answer } = await t.open("refs/remotes/origin/feat/x");

  assert.equal(target.reason, "Conflicts with feat");
  assert.equal(answer, null);
  assert.equal(t.gate.card, null);
  assert.equal(await t.confirm(), null);
  assert.deepEqual(t.switches(), []);
  assert.deepEqual(fingerprint(a), before);
  // The other direction: feat/x local, origin/feat remote.
  const other = world();
  git(other.a, "switch", "-q", "-c", "feat");
  commit(other.a, "c.txt", "f\n", "feat");
  git(other.a, "push", "-q", "origin", "feat");
  git(other.a, "switch", "-q", "main");
  git(other.a, "branch", "-q", "-D", "feat");
  git(other.a, "branch", "-q", "feat/x", "main");
  git(other.a, "fetch", "-q", "origin");
  const u = tab(other.a), opened = await u.open("refs/remotes/origin/feat");
  assert.equal(opened.target.reason, "Conflicts with feat/x");
  assert.equal(opened.answer, null);
  assert.deepEqual(u.switches(), []);
});

test("Measured control: with no conflicting name the same kind of remote branch is created and switched to", async () => {
  const { a } = world();
  git(a, "switch", "-q", "-c", "feat/x");
  commit(a, "c.txt", "x\n", "feat/x");
  git(a, "push", "-q", "origin", "feat/x");
  git(a, "switch", "-q", "main");
  git(a, "branch", "-q", "-D", "feat/x");
  git(a, "branch", "-q", "feature", "main");
  git(a, "fetch", "-q", "origin");
  const t = tab(a);
  assert.equal((await t.open("refs/remotes/origin/feat/x")).answer, "card");
  assert.equal((await t.confirm()).title, "Switch done");
  assert.equal(read(a, "symbolic-ref", "--short", "HEAD"), "feat/x");
});

// ---------- another worktree and a tag ----------

test("Measured: a branch that another worktree has shows Open in <folder>, never opens a card and runs no switch", async () => {
  const { dir, a } = world();
  git(a, "branch", "-q", "feat", "main");
  const other = join(dir, "wt-feat");
  git(a, "worktree", "add", "-q", other, "feat");
  const before = fingerprint(a);
  const t = tab(a);

  const { target, answer } = await t.open("refs/heads/feat");

  assert.equal(target.worktree, realpathSync(other));
  assert.equal(target.reason, "Open in wt-feat");
  assert.equal(answer, null);
  assert.equal(await t.confirm(), null);
  assert.deepEqual(t.switches(), []);
  assert.deepEqual(fingerprint(a), before);
  // The control: a branch no worktree has opens.
  git(a, "branch", "-q", "free", "main");
  assert.equal((await t.open("refs/heads/free")).answer, "card");
  // The worktree sees main as the other one.
  const inside = tab(other), seen = await inside.open("refs/heads/main");
  assert.equal(seen.target.reason, "Open in a");
});

test("Measured: a tag of the same name does not stop the switch: the branch wins and the tag stays", async () => {
  const { a } = world();
  git(a, "branch", "-q", "feat", "main");
  git(a, "switch", "-q", "feat");
  commit(a, "c.txt", "feat\n", "feat commit");
  git(a, "switch", "-q", "main");
  git(a, "tag", "feat", "main");
  const branch = read(a, "rev-parse", "refs/heads/feat"), tag = read(a, "rev-parse", "refs/tags/feat");
  assert.notEqual(branch, tag);
  const t = tab(a);

  const { snap, answer } = await t.open("refs/heads/feat");
  assert.equal(answer, "card");
  assert.ok(!switchTargets(snap).local.some((x) => x.full === "refs/tags/feat"), "a tag is not a target");
  const outcome = await t.confirm();

  assert.deepEqual([outcome.kind, outcome.title, outcome.lines], ["done", "Switch done", ["Now on feat"]]);
  // Not --short: with a tag of the same name git prints heads/feat.
  assert.equal(read(a, "symbolic-ref", "HEAD"), "refs/heads/feat");
  assert.equal(read(a, "rev-parse", "HEAD"), branch);
  assert.equal(read(a, "rev-parse", "refs/tags/feat"), tag);
});

// ---------- a remote ----------

test("Measured: a remote named team/a works with the full ref and the new branch tracks team/a", async () => {
  const { dir, a } = world();
  const team = join(dir, "team.git"), seed = join(dir, "seed");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", team], quiet);
  mkdirSync(seed);
  git(seed, "init", "-q", "-b", "main");
  commit(seed, "x.txt", "from team\n", "team work");
  git(seed, "remote", "add", "origin", team);
  git(seed, "push", "-q", "origin", "main:x");
  git(a, "remote", "add", "team/a", team);
  git(a, "fetch", "-q", "team/a");
  const t = tab(a);

  const { snap, target, answer } = await t.open("refs/remotes/team/a/x");

  assert.ok(snap.remotes.includes("team/a"));
  assert.deepEqual([target.remote, target.local, target.reason], ["team/a", "x", null]);
  assert.equal(answer, "card");
  assert.equal(actions.confirmText(t.gate.card), "Create x from team/a/x and switch to it?");
  const outcome = await t.confirm();

  assert.deepEqual([outcome.kind, outcome.title, outcome.lines], ["done", "Switch done", ["Now on x"]]);
  assert.equal(read(a, "symbolic-ref", "--short", "HEAD"), "x");
  assert.equal(read(a, "config", "branch.x.remote"), "team/a");
  assert.equal(read(a, "config", "branch.x.merge"), "refs/heads/x");
  assert.equal(read(a, "rev-parse", "HEAD"), read(team, "rev-parse", "refs/heads/x"));
});

test("Measured: creating a local branch from a remote one tracks it, keeps the changes and starts at the remote commit", async () => {
  const { a, origin } = world();
  git(a, "switch", "-q", "-c", "feat/new");
  commit(a, "c.txt", "new\n", "feat/new");
  git(a, "push", "-q", "origin", "feat/new");
  git(a, "switch", "-q", "main");
  git(a, "branch", "-q", "-D", "feat/new");
  git(a, "fetch", "-q", "origin");
  writeFileSync(join(a, "a.txt"), "one\nkeep me\nthree\n");
  const t = tab(a);

  const { target, answer } = await t.open("refs/remotes/origin/feat/new");
  assert.deepEqual([target.kind, target.local, target.remote, target.reason], ["remote", "feat/new", "origin", null]);
  assert.equal(answer, "card");
  assert.equal(actions.confirmText(t.gate.card), "Create feat/new from origin/feat/new and switch to it? Your changed file comes along; git stops if the switch would overwrite one.");
  const outcome = await t.confirm();

  assert.deepEqual([outcome.kind, outcome.title, outcome.lines], ["done", "Switch done", ["Now on feat/new"]]);
  assert.equal(read(a, "symbolic-ref", "--short", "HEAD"), "feat/new");
  assert.equal(read(a, "rev-parse", "HEAD"), read(origin, "rev-parse", "refs/heads/feat/new"));
  assert.equal(read(a, "config", "branch.feat/new.remote"), "origin");
  assert.equal(read(a, "config", "branch.feat/new.merge"), "refs/heads/feat/new");
  assert.equal(readFileSync(join(a, "a.txt"), "utf8"), "one\nkeep me\nthree\n");
  assert.equal(t.switches().length, 1);
  // R1 and R2: two commands, track then the local switch, each with the timeout.
  const both = t.log.filter(([cmd, args]) => cmd === "git" && (args.includes("switch") || args.includes("--track")));
  assert.deepEqual(both, [
    ["git", ["-C", a, "branch", "--track", "feat/new", "refs/remotes/origin/feat/new"], { on: null, timeout: 120000 }],
    ["git", ["-C", a, "switch", "--no-guess", "--no-overwrite-ignore", "--no-recurse-submodules", "feat/new"], { on: null, timeout: 120000 }]]);
});

test("Measured: a remote branch is never guessed: a local switch to a name that exists only on the remote is not a target", async () => {
  const { a } = world();
  git(a, "switch", "-q", "-c", "only-remote");
  commit(a, "c.txt", "r\n", "remote only");
  git(a, "push", "-q", "origin", "only-remote");
  git(a, "switch", "-q", "main");
  git(a, "branch", "-q", "-D", "only-remote");
  git(a, "fetch", "-q", "origin");
  const t = tab(a), snap = await t.snapshot(), all = switchTargets(snap);
  assert.ok(!all.local.some((x) => x.name === "only-remote"));
  assert.ok(all.remote.some((x) => x.name === "origin/only-remote"));
  assert.equal(t.gate.press("switch", snap, { full: "refs/heads/only-remote", sha: read(a, "rev-parse", "refs/remotes/origin/only-remote") }), null);
  assert.deepEqual(t.log.filter(isSwitch), []);
});

// ---------- the repo changes between the press and the confirm ----------

const CHANGES = [
  ["a commit on the current branch (HEAD moves)", (a) => { commit(a, "b.txt", "base2\n", "another commit"); }],
  ["another changed file (the count moves)", (a) => { put(a, "extra.txt", "x\n"); }],
  ["another tool switched to a third branch", (a) => { git(a, "switch", "-q", "third"); }],
  ["the target branch moved", (a) => { git(a, "update-ref", "refs/heads/feat", read(a, "rev-parse", "main")); }],
  ["the target branch was deleted", (a) => { git(a, "branch", "-q", "-D", "feat"); }],
  ["a merge started", (a) => { writeFileSync(join(a, ".git", "MERGE_HEAD"), `${read(a, "rev-parse", "HEAD")}\n`); }],
  ["another worktree took the target", (a) => { git(a, "worktree", "add", "-q", `${a}-other`, "feat"); }],
];

for (const [why, change] of CHANGES) {
  test(`A5 on real git: ${why} between press and confirm: stale, no switch, nothing touched`, async () => {
    const { a } = world();
    git(a, "switch", "-q", "-c", "feat");
    commit(a, "c.txt", "feat\n", "feat adds c");
    git(a, "switch", "-q", "main");
    git(a, "branch", "-q", "third", "main");
    put(a, "a.txt", "one\nmine\nthree\n");
    const t = tab(a);
    assert.equal((await t.open("refs/heads/feat")).answer, "card");
    change(a);
    const before = fingerprint(a);

    const outcome = await t.confirm();

    assert.deepEqual([outcome.kind, outcome.title, outcome.lines], ["stale", "Switch did not run", ["The repo changed since you asked. Check again."]]);
    assert.deepEqual(t.switches(), []);
    assert.deepEqual(fingerprint(a), before);
  });
}

test("A5 on real git control: nothing changes between press and confirm: one switch runs", async () => {
  const { a } = world();
  git(a, "switch", "-q", "-c", "feat");
  commit(a, "c.txt", "feat\n", "feat adds c");
  git(a, "switch", "-q", "main");
  put(a, "a.txt", "one\nmine\nthree\n");
  const t = tab(a);
  assert.equal((await t.open("refs/heads/feat")).answer, "card");
  assert.equal((await t.confirm()).title, "Switch done");
  assert.equal(t.switches().length, 1);
  assert.deepEqual(t.switches()[0], ["git", ["-C", a, "switch", "--no-guess", "--no-overwrite-ignore", "--no-recurse-submodules", "feat"], { on: null, timeout: 120000 }]);
});

test("A5 on real git: a switch confirmed twice runs once and the second confirm does nothing", async () => {
  const { a } = world();
  git(a, "switch", "-q", "-c", "feat");
  commit(a, "c.txt", "feat\n", "feat adds c");
  git(a, "switch", "-q", "main");
  const t = tab(a);
  assert.equal((await t.open("refs/heads/feat")).answer, "card");
  const both = await Promise.all([t.confirm(), t.confirm()]);
  assert.equal(both.filter(Boolean).length, 1);
  assert.equal(await t.confirm(), null);
  assert.equal(t.switches().length, 1);
});

test("A9 on real git: a switch that fails with a rejected exec reads the repo again and says what it finds", async () => {
  const { a } = world();
  git(a, "switch", "-q", "-c", "feat");
  commit(a, "c.txt", "feat\n", "feat adds c");
  git(a, "switch", "-q", "main");
  const t = tab(a);
  const real = t.io.exec;
  // The write runs for real (so the branch changes), but its answer is lost: the exec rejects.
  t.io.exec = async (cmd, args, opts) => {
    const result = await real(cmd, args, opts);
    if (isSwitch([cmd, args])) throw new Error("`herdr.exec`: git took longer than 120 s and was stopped");
    return result;
  };
  assert.equal((await t.open("refs/heads/feat")).answer, "card");
  const outcome = await t.confirm();
  assert.deepEqual([outcome.kind, outcome.title, outcome.lines[0]], ["failed", "Switched, with an error", "Now on feat, but git reported an error (a hook can do this)."]);
  assert.equal(read(a, "symbolic-ref", "--short", "HEAD"), "feat");
});
