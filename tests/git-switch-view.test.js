// The branch switch of the Git tab as drawn (critical: data; spec .spec/herdsidian-branch-switch-specification.md, Part A: A1 to A3,
// A6 click, A7, A10 to A15). Written from the spec only, through the kit's fake repo; every write is asserted through the exec log.
// The kit's fake refs have no worktree and no date, so state.exec is wrapped to add the two new fields of for-each-ref.
import { mountGit, fakeRepo, fakeOps, focusRepo, deferred, commitsOf, reset, state, findById, walk, texts, has, settle, during,
  agents, panes, focused } from "./support/git-kit.js";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

beforeEach(() => { reset(); state.toasts = []; state.runs = []; });

const T = { foreground: "#eeeeee", background: "#111111", chrome: "#222222", canvas: "#333333", raised: "#2a2a2a", accent: "#ff00aa",
  muted: "#999999", dim: "#555555", hover: "#444444", blocked: "#ffaa00", ansi1: "#ff0001", ansi2: "#00ff02",
  ansi3: "#ffff03", ansi4: "#0000ff", ansi5: "#ff00ff", ansi6: "#00ffff" };

const ROOT = "/work/repo";
const hex = (c) => c.repeat(40);
const COMMITS = commitsOf(`
  ${hex("3")} <- ${hex("2")} | third | Ann Lee <ann@example.com>
  ${hex("2")} <- ${hex("1")} | second | Ann Lee <ann@example.com>
  ${hex("1")} <- | first | Ann Lee <ann@example.com>
`);
const HEAD = hex("3");
const UPSTREAM = { remote: "origin", ref: "refs/heads/main", short: "origin/main" };
const MS = 1700000000000;
const local = (name, sha, at, extra = {}) => ({ kind: "local", name, sha, at, ...extra });
const remote = (name, sha, at) => ({ kind: "remote", name, sha, at });

// main is current; feat/w is in another worktree that is listed, feat/g in one that is not.
const REFS = [
  local("main", HEAD, MS + 500000), local("feat/a", hex("a"), MS + 3000000), local("feat/b", hex("b"), MS + 2000000),
  local("old", hex("c"), MS + 1000000), local("feat/w", hex("d"), MS + 2500000, { worktree: "/work/trees/w" }),
  local("feat/g", hex("e"), MS + 2600000, { worktree: "/work/trees/gone" }),
  remote("origin/main", HEAD, MS + 500000), remote("origin/feat/new", hex("f"), MS + 4000000), { kind: "tag", name: "v1", sha: hex("9") },
];
const FILES = { [HEAD]: [{ path: "a.txt", status: "modified", add: 1, del: 1 }] };
const PATCH = ["diff --git a/a.txt b/a.txt", "index 1111111..2222222 100644", "--- a/a.txt", "+++ b/a.txt", "@@ -1,2 +1,2 @@", " keep", "-old", "+new", ""].join("\n");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, what) {
  for (let i = 0; i < 60; i++) {
    const value = await check();
    if (value) return value;
    await sleep(15);
  }
  return assert.fail(`timed out waiting for ${what}`);
}

// The two new fields of the refs read, added to what the kit prints; the current branch prints this worktree's path, as git does.
function decorate(extras) {
  const inner = state.exec;
  state.exec = async (cmd, args, opts) => {
    const r = await inner(cmd, args, opts);
    if (cmd !== "git" || !args.includes("for-each-ref") || r.code !== 0) return r;
    const stdout = r.stdout.split("\n").map((line) => {
      if (!line) return line;
      const fields = line.split("\0"), x = extras[fields[0]] ?? {};
      return `${line}\0${x.worktree ?? (fields[6] === "*" ? ROOT : "")}\0${x.at ? Math.floor(x.at / 1000) : ""}`;
    }).join("\n");
    return { ...r, stdout };
  };
}
const extrasOf = (refs) => Object.fromEntries(refs.map((r) => [`${{ local: "refs/heads/", remote: "refs/remotes/", tag: "refs/tags/" }[r.kind]}${r.name}`, { at: r.at, worktree: r.worktree }]));
const plain = (refs) => refs.map(({ at, worktree, ...r }) => r);

// What GitTab reads from host.worktrees: trees, pick, location, pinned, shown, gitDir, refresh.
function fakeWorktrees(m, trees = [{ path: ROOT, branch: "main" }, { path: "/work/trees/w", branch: "feat/w" }]) {
  const w = { root: ROOT, trees, picks: [], refreshes: 0,
    pinned: () => null, shown: () => w.root, location: () => ({ cwd: w.root, on: null, space: "s1" }), gitDir: () => null,
    pick: (path) => { w.picks.push(path); }, refresh: () => { w.refreshes++; } };
  m.host.worktrees = w;
  return w;
}

async function scene({ repo = {}, refs = REFS, ops = [], trees, tab = "git" } = {}) {
  fakeOps(ops);
  const fake = fakeRepo({ commits: COMMITS, files: FILES, patches: { [`${HEAD}:a.txt`]: PATCH }, refs: plain(refs), branch: "main", upstream: UPSTREAM, ahead: 0, behind: 0,
    remotes: ["origin"], changed: 0, ...repo });
  decorate(extrasOf(refs));
  const m = mountGit({ theme: T, tab });
  const w = fakeWorktrees(m, trees);
  await until(() => { const t = m.render(); return findById(t, "git-actions") && (findById(t, "git-graph") || findById(t, "git-message")) && t; }, "the Git tab");
  await until(() => walk(m.render()).some((n) => /^git-file-/.test(n.nodeId ?? "")) || repo.commits?.length === 0 || repo.head === null, "the detail");
  await settle();
  return { m, repo: fake, w, tree: m.render() };
}

const toggleOf = (tree) => { const n = findById(tree, "git-branch-toggle"); assert.ok(n, "git-branch-toggle is drawn"); return n; };
const listOf = (tree) => findById(tree, "git-branches");
const rowsOf = (tree) => walk(tree).filter((n) => /^git-branch-row-/.test(n.nodeId ?? ""));
const rowId = (full) => `git-branch-row-${full}`;
const rowOf = (tree, full) => { const n = findById(tree, rowId(full)); assert.ok(n, `${rowId(full)} is drawn: ${JSON.stringify(rowsOf(tree).map((r) => r.nodeId))}`); return n; };
const writesOf = (repo) => repo.log.writes();
const switchesOf = (repo) => writesOf(repo).filter(([, args]) => args.includes("switch"));
const inputOf = (tree, id) => {
  const node = findById(tree, id);
  assert.ok(node, `${id} is drawn`);
  const input = node.kind === "input" ? node : walk(node).find((n) => n.kind === "input");
  assert.ok(input, `${id} holds an input`);
  return input.arg;
};
// The reason or any text can be the row's text or its tooltip.
const shows = (node, str) => walk(node).some((n) => n.kids.includes(str) || has(n, "tooltip", str));
const CLICK = { click_count: 1 };

async function openList(m) {
  m.click(toggleOf(m.render()), CLICK);
  return until(() => { const t = m.render(); return listOf(t) && t; }, "git-branches");
}
// The row's click, as a person's click on it, then the next frame.
// A row without a handler is a click that does nothing.
async function clickRow(m, full, event = CLICK) {
  const row = rowOf(m.render(), full);
  if (row.onClick) m.click(row, event);
  await settle();
  return m.render();
}
async function cardOf(m, full) {
  await openList(m);
  await clickRow(m, full);
  return until(() => { const t = m.render(); return findById(t, "git-confirm") && t; }, "git-confirm");
}

// ---------- A1 ----------

test("A1: git-branch-toggle wraps git-header; a click opens git-branches and a second click closes it, with no command", async () => {
  const { m, repo, tree } = await scene();
  const toggle = toggleOf(tree);
  assert.ok(walk(toggle).some((n) => n.nodeId === "git-header"), "git-header is inside the toggle");
  assert.equal(typeof toggle.onClick, "function");
  assert.equal(listOf(tree), null, "closed at the start");
  const before = repo.calls.length;
  const opened = await openList(m);
  await settle();
  assert.ok(listOf(opened));
  assert.equal(repo.calls.length, before, "opening starts no command");
  m.click(toggleOf(m.render()), CLICK);
  await settle();
  assert.equal(listOf(m.render()), null);
  assert.equal(repo.calls.length, before, "closing starts no command");
  assert.deepEqual(writesOf(repo), []);
});

test("A1: with no commit the branch line has no click", async () => {
  const { m, tree } = await scene({ refs: [], repo: { commits: [], head: null, upstream: null, remotes: [], refs: [] } });
  assert.ok(!findById(tree, "git-branch-toggle")?.onClick);
  await settle();
  assert.equal(listOf(m.render()), null);
});

test("A1: opening the list closes an open card, and no command runs", async () => {
  const { m, repo, tree } = await scene({ repo: { changed: 2 } });
  m.click(findById(tree, "git-act-stash"));
  await until(() => findById(m.render(), "git-confirm"), "the stash card");
  const before = repo.calls.length;
  await openList(m);
  assert.equal(findById(m.render(), "git-confirm"), null, "the card is gone");
  assert.equal(repo.calls.length, before);
  // A switch card too: the list is open now, a row opens the card, and the toggle closes the card again.
  await clickRow(m, "refs/heads/feat/a");
  assert.ok(findById(m.render(), "git-confirm"));
  await openList(m);
  assert.equal(findById(m.render(), "git-confirm"), null);
  assert.deepEqual(writesOf(repo), []);
});

// ---------- A2 ----------

test("A2: the local branches (current first, then newest first), then the remote ones with no local branch; no tag, no origin/main", async () => {
  const { m } = await scene();
  const tree = await openList(m);
  assert.deepEqual(rowsOf(tree).map((n) => n.nodeId), [
    "refs/heads/main", "refs/heads/feat/a", "refs/heads/feat/g", "refs/heads/feat/w", "refs/heads/feat/b", "refs/heads/old", "refs/remotes/origin/feat/new",
  ].map(rowId));
  for (const [id, name] of [["refs/heads/feat/a", "feat/a"], ["refs/remotes/origin/feat/new", "origin/feat/new"]]) {
    assert.ok(texts(findById(tree, rowId(id))).join(" ").includes(name), `${id} shows ${name}`);
  }
  assert.equal(findById(tree, "git-branches-more"), null);
  assert.equal(findById(tree, "git-branches-empty"), null);
});

test("A2: the filter is a case-insensitive substring of the name, and clearing it brings the rows back", async () => {
  const { m } = await scene();
  const tree = await openList(m);
  const input = inputOf(tree, "git-branches-filter");
  m.type(input, "FEAT/A");
  assert.deepEqual(rowsOf(m.render()).map((n) => n.nodeId), [rowId("refs/heads/feat/a")]);
  m.type(input, "origin");
  assert.deepEqual(rowsOf(m.render()).map((n) => n.nodeId), [rowId("refs/remotes/origin/feat/new")]);
  m.type(input, "Feat/");
  assert.deepEqual(rowsOf(m.render()).map((n) => n.nodeId), ["refs/heads/feat/a", "refs/heads/feat/g", "refs/heads/feat/w", "refs/heads/feat/b", "refs/remotes/origin/feat/new"].map(rowId));
  m.type(input, "");
  assert.equal(rowsOf(m.render()).length, 7);
});

test("A2: nothing matches shows git-branches-empty and no row, and a match shows no empty text", async () => {
  const { m } = await scene();
  const tree = await openList(m);
  const input = inputOf(tree, "git-branches-filter");
  m.type(input, "zzz-no-such-branch");
  const none = m.render();
  assert.ok(findById(none, "git-branches-empty"));
  assert.deepEqual(rowsOf(none), []);
  assert.equal(findById(none, "git-branches-more"), null);
  m.type(input, "old");
  assert.equal(findById(m.render(), "git-branches-empty"), null);
  assert.equal(rowsOf(m.render()).length, 1);
});

const many = (locals, remotes = 0) => [
  local("main", HEAD, MS + 1),
  ...Array.from({ length: locals - 1 }, (_, i) => local(`b${String(i + 1).padStart(2, "0")}`, hex("a"), MS + 1000000 - i * 1000)),
  ...Array.from({ length: remotes }, (_, i) => remote(`origin/r${String(i + 1).padStart(2, "0")}`, hex("b"), MS + 500000 - i * 1000)),
];

test("A2: at most 50 rows; git-branches-more says how many are not shown", async () => {
  const { m } = await scene({ refs: many(60) });
  const tree = await openList(m);
  assert.equal(rowsOf(tree).length, 50);
  assert.equal(rowsOf(tree)[0].nodeId, rowId("refs/heads/main"));
  assert.ok(findById(tree, rowId("refs/heads/b49")));
  assert.equal(findById(tree, rowId("refs/heads/b50")), null);
  assert.ok(/\b10\b/.test(texts(findById(tree, "git-branches-more")).join(" ")), JSON.stringify(texts(findById(tree, "git-branches-more"))));
});

test("A2: exactly 50 has no more text, 51 says 1, and the cap counts the remote rows after the local ones", async () => {
  let s = await scene({ refs: many(50) });
  let tree = await openList(s.m);
  assert.equal(rowsOf(tree).length, 50);
  assert.equal(findById(tree, "git-branches-more"), null);
  reset();
  s = await scene({ refs: many(51) });
  tree = await openList(s.m);
  assert.equal(rowsOf(tree).length, 50);
  assert.ok(/\b1\b/.test(texts(findById(tree, "git-branches-more")).join(" ")));
  reset();
  s = await scene({ refs: many(45, 10) });
  tree = await openList(s.m);
  const ids = rowsOf(tree).map((n) => n.nodeId);
  assert.equal(ids.length, 50);
  assert.equal(ids.filter((id) => id.includes("refs/remotes/")).length, 5);
  assert.ok(/\b5\b/.test(texts(findById(tree, "git-branches-more")).join(" ")));
});

test("A2: the cap counts the rows the filter matches: a filter that matches 3 of 60 shows 3 and no more text", async () => {
  const { m } = await scene({ refs: many(60) });
  const tree = await openList(m);
  m.type(inputOf(tree, "git-branches-filter"), "b0");
  const shown = m.render();
  assert.equal(rowsOf(shown).length, 9);
  assert.equal(findById(shown, "git-branches-more"), null);
});

// ---------- A3 ----------

test("A3: a click on a local row opens the confirm card with its text and the Switch button, closes the list and runs no write", async () => {
  const { m, repo } = await scene();
  await openList(m);
  const tree = await clickRow(m, "refs/heads/feat/a");
  assert.ok(findById(tree, "git-confirm"));
  assert.equal(listOf(tree), null, "the list is closed");
  assert.ok(texts(findById(tree, "git-confirm-text")).join(" ").includes("Switch to feat/a?"), JSON.stringify(texts(findById(tree, "git-confirm-text"))));
  assert.ok(texts(findById(tree, "git-confirm-yes")).includes("Switch"));
  await settle();
  assert.deepEqual(writesOf(repo), []);
});

test("A3: a remote row opens a card that creates the branch, with the exact remote command at confirm", async () => {
  const { m, repo } = await scene({ repo: { changed: 1 } });
  const tree = await cardOf(m, "refs/remotes/origin/feat/new");
  assert.equal(texts(findById(tree, "git-confirm-text")).join(" "),
    "Create feat/new from origin/feat/new and switch to it? Your changed file comes along; git stops if the switch would overwrite one.");
  assert.deepEqual(writesOf(repo), []);
  m.click(findById(tree, "git-confirm-yes"));
  await until(() => switchesOf(repo).length > 0, "the switch write");
  await settle();
  assert.equal(writesOf(repo).length, 2, "R1: track, then switch");
  const [[trackCmd, trackArgs, trackOpts], [cmd, args, opts]] = writesOf(repo);
  assert.equal(trackCmd, "git");
  assert.deepEqual(trackArgs, ["-C", ROOT, "branch", "--track", "feat/new", "refs/remotes/origin/feat/new"]);
  assert.equal(trackOpts.timeout, 120000);
  assert.equal(cmd, "git");
  assert.deepEqual(args, ["-C", ROOT, "switch", "--no-guess", "--no-overwrite-ignore", "--no-recurse-submodules", "feat/new"]);
  assert.equal(opts.timeout, 120000);
});

test("A3: confirming a local card runs exactly the local command, after the re-check reads", async () => {
  const { m, repo } = await scene({ repo: { changed: 3 } });
  const tree = await cardOf(m, "refs/heads/feat/a");
  assert.ok(texts(findById(tree, "git-confirm-text")).join(" ").includes("Your 3 changed files come along"));
  const mark = repo.calls.length;
  m.click(findById(tree, "git-confirm-yes"));
  await until(() => switchesOf(repo).length > 0, "the switch write");
  await settle();
  assert.equal(writesOf(repo).length, 1);
  const [cmd, args, opts] = writesOf(repo)[0];
  assert.equal(cmd, "git");
  assert.deepEqual(args, ["-C", ROOT, "switch", "--no-guess", "--no-overwrite-ignore", "--no-recurse-submodules", "feat/a"]);
  assert.equal(opts.timeout, 120000);
  const after = repo.calls.slice(mark), at = after.findIndex(([, a]) => a === args);
  assert.ok(after.slice(0, at).some(([, a]) => a.includes("--porcelain=v2")), "the repo is read again before the write");
  assert.ok(after.slice(0, at).some(([, a]) => a.includes("for-each-ref")));
});

test("A3: the second click of a double click on a row does nothing: no card, the list stays, and a single click still works", async () => {
  const { m, repo } = await scene();
  await openList(m);
  m.click(rowOf(m.render(), "refs/heads/feat/a"), { click_count: 2 });
  await settle();
  const tree = m.render();
  assert.equal(findById(tree, "git-confirm"), null);
  assert.ok(listOf(tree), "the list stays open");
  assert.deepEqual(writesOf(repo), []);
  const after = await clickRow(m, "refs/heads/feat/a", { click_count: 1 });
  assert.ok(findById(after, "git-confirm"), "control: a single click opens the card");
});

test("A3: the second click of a double click on the confirm button does nothing; a single click then runs one write", async () => {
  const { m, repo } = await scene();
  const tree = await cardOf(m, "refs/heads/feat/a");
  m.click(findById(tree, "git-confirm-yes"), { click_count: 2 });
  await settle();
  await settle();
  assert.deepEqual(writesOf(repo), []);
  assert.ok(findById(m.render(), "git-confirm"), "the card stays");
  m.click(findById(m.render(), "git-confirm-yes"), { click_count: 1 });
  await until(() => switchesOf(repo).length > 0, "the switch write");
  await settle();
  assert.equal(writesOf(repo).length, 1);
});

test("A3: git-confirm-no closes the switch card and runs nothing", async () => {
  const { m, repo } = await scene();
  const tree = await cardOf(m, "refs/heads/feat/a");
  const before = repo.calls.length;
  m.click(findById(tree, "git-confirm-no"));
  await settle();
  assert.equal(findById(m.render(), "git-confirm"), null);
  assert.equal(repo.calls.length, before);
  assert.deepEqual(writesOf(repo), []);
});

test("A3: a confirm of a switch that ends shows git-result with Switch done and Now on <local>", async () => {
  const { m } = await scene();
  const tree = await cardOf(m, "refs/heads/feat/a");
  m.click(findById(tree, "git-confirm-yes"));
  const result = await until(() => { const t = m.render(); return findById(t, "git-result") && t; }, "git-result");
  assert.ok(texts(findById(result, "git-result-title")).join(" ").includes("Switch done"));
  assert.ok(texts(findById(result, "git-result-lines")).includes("Now on feat/a"));
});

// ---------- A6: a click on a row with a reason ----------

const REASON_REFS = [
  local("main", HEAD, MS + 900), local("ok", hex("a"), MS + 800), local("-dash", hex("b"), MS + 700), local("feat", hex("c"), MS + 600),
  local("feat/w", hex("d"), MS + 500, { worktree: "/work/trees/w" }), local("feat/g", hex("e"), MS + 400, { worktree: "/work/trees/gone" }),
  remote("origin/feat/x", hex("f"), MS + 300), remote("upstream/z", hex("1"), MS + 200),
];
const REASON_ROWS = [
  ["refs/heads/main", "Current branch"], ["refs/heads/-dash", "Use a terminal for this name"], ["refs/remotes/origin/feat/x", "Conflicts with feat"],
  ["refs/remotes/upstream/z", "Unknown remote"],
];

for (const [full, reason] of REASON_ROWS) {
  test(`A6: the row ${full} says "${reason}" and a click opens no card, runs no write and picks no worktree`, async () => {
    const { m, repo, w } = await scene({ refs: REASON_REFS });
    const list = await openList(m);
    assert.ok(shows(rowOf(list, full), reason), `${full} shows ${reason}`);
    const tree = await clickRow(m, full);
    assert.equal(findById(tree, "git-confirm"), null);
    assert.deepEqual(writesOf(repo), []);
    assert.deepEqual(w.picks, []);
    await settle();
    assert.deepEqual(writesOf(repo), []);
  });
}

test("A6 control: in the same list the row without a reason opens its card", async () => {
  const { m } = await scene({ refs: REASON_REFS });
  await openList(m);
  assert.ok(shows(rowOf(m.render(), "refs/heads/ok"), "Current branch") === false);
  const tree = await clickRow(m, "refs/heads/ok");
  assert.ok(findById(tree, "git-confirm"));
});

test("A6: a branch another worktree has shows Open in <folder>; a click shows that worktree through the picker and writes nothing", async () => {
  const { m, repo, w } = await scene({ refs: REASON_REFS });
  const list = await openList(m);
  assert.ok(shows(rowOf(list, "refs/heads/feat/w"), "Open in w"));
  const tree = await clickRow(m, "refs/heads/feat/w");
  assert.deepEqual(w.picks, ["/work/trees/w"]);
  assert.equal(findById(tree, "git-confirm"), null);
  assert.deepEqual(writesOf(repo), []);
});

test("A6: a worktree that is not listed: the row says Open in <folder> and a click does nothing: no pick, no card, no write", async () => {
  const { m, repo, w } = await scene({ refs: REASON_REFS });
  const list = await openList(m);
  assert.ok(shows(rowOf(list, "refs/heads/feat/g"), "Open in gone"));
  const tree = await clickRow(m, "refs/heads/feat/g");
  assert.deepEqual(w.picks, []);
  assert.equal(findById(tree, "git-confirm"), null);
  assert.deepEqual(writesOf(repo), []);
});

// ---------- A7: the whole list disabled ----------

test("A7: with an operation in progress every row is disabled and the list says Finish the merge first", async () => {
  const { m, repo } = await scene({ ops: ["MERGE_HEAD"] });
  const tree = await openList(m);
  assert.ok(rowsOf(tree).length > 0);
  for (const row of rowsOf(tree)) assert.ok(!row.onClick, `${row.nodeId} has no click`);
  assert.ok(shows(listOf(tree), "Finish the merge first"));
  await settle();
  assert.equal(findById(m.render(), "git-confirm"), null);
  assert.deepEqual(writesOf(repo), []);
});

test("A7: with a conflict every row is disabled and the list says Resolve the conflicts first", async () => {
  const { m, repo } = await scene({ repo: { unmerged: 1, changed: 1 } });
  const tree = await openList(m);
  for (const row of rowsOf(tree)) assert.ok(!row.onClick, `${row.nodeId} has no click`);
  assert.ok(shows(listOf(tree), "Resolve the conflicts first"));
  assert.deepEqual(writesOf(repo), []);
});

test("A7: while an action runs the list opens disabled with <Action> is running, and the rows work again after it ends", async () => {
  const hold = deferred();
  const { m, repo } = await scene({ repo: { write: (args) => (args.includes("fetch") ? hold.promise : null) } });
  m.click(findById(m.render(), "git-act-fetch"));
  await until(() => repo.log.count("fetch") === 1, "the fetch write");
  await settle();
  const tree = await openList(m);
  for (const row of rowsOf(tree)) assert.ok(!row.onClick, `${row.nodeId} has no click`);
  assert.ok(shows(listOf(tree), "Fetch is running"));
  hold.resolve({ code: 0 });
  await settle();
  await settle();
  const after = m.render();
  const open = listOf(after) ? after : await openList(m);
  assert.equal(typeof rowOf(open, "refs/heads/feat/a").onClick, "function", "enabled again");
  assert.ok(!shows(listOf(open), "Fetch is running"));
});

test("A7 control: with no operation, no conflict and no action the rows have a click and no reason text of the list", async () => {
  const { m } = await scene();
  const tree = await openList(m);
  const enabled = rowsOf(tree).filter((row) => row.onClick);
  assert.ok(enabled.length >= 4, `${enabled.length} rows have a click`);
  for (const reason of ["Finish the merge first", "Resolve the conflicts first", "Fetch is running"]) assert.ok(!shows(listOf(tree), reason));
});

// ---------- A10: a list or row kept from before does nothing ----------

const CASES = [
  ["another repo", async ({ m, repo, w }) => {
    repo.set({ root: "/work/other" });
    w.root = "/work/other";
    focusRepo("/work/other");
    await m.apply();
  }],
  ["a worktree pick", async ({ m }) => { m.tab.moved(); }],
  ["another tab", async ({ m }) => { state.shared["herdsidian.sidebar"] = { tab: "changes" }; m.leave(); await settle(); state.shared["herdsidian.sidebar"] = { tab: "git" }; }],
  ["the rail", async ({ m }) => { m.leave(); }],
  ["a diff opened", async ({ m }) => {
    m.click(findById(m.render(), "git-file-a.txt"));
    await until(() => findById(m.render(), "diff-view"), "the diff");
  }],
  ["another action started: Fetch", async ({ m, repo }) => {
    m.click(findById(m.render(), "git-act-fetch"));
    await until(() => repo.log.count("fetch") === 1, "the fetch write");
  }],
  ["another action started: a Stash card", async ({ m }) => {
    m.click(findById(m.render(), "git-act-stash"));
    await until(() => findById(m.render(), "git-confirm"), "the stash card");
  }],
  ["the list closed by its toggle", async ({ m }) => { m.click(toggleOf(m.render()), CLICK); }],
];

for (const [why, trigger] of CASES) {
  test(`A10: after ${why} the list is closed and a row handler kept from before does nothing`, async () => {
    const s = await scene({ repo: { changed: 2 } });
    const list = await openList(s.m);
    const old = rowOf(list, "refs/heads/feat/a").onClick;
    assert.equal(typeof old, "function", "the row has a click");
    const kept = [old, rowOf(list, "refs/remotes/origin/feat/new").onClick, rowOf(list, "refs/heads/feat/w").onClick].filter(Boolean);

    await trigger(s);
    await settle();
    let tree = s.m.render();
    assert.equal(listOf(tree), null, "the list is closed");
    const cardText = () => texts(findById(s.m.render(), "git-confirm") ?? { kids: [], calls: [] }).join(" ");
    const before = cardText();
    const picks = s.w.picks.length, writes = writesOf(s.repo).length;

    for (const handler of kept) s.m.click({ onClick: handler }, CLICK);
    await settle();
    await settle();
    tree = s.m.render();
    assert.equal(listOf(tree), null, "still closed");
    assert.equal(cardText(), before, "no switch card opened, no other card replaced");
    assert.ok(!cardText().includes("Switch to") && !cardText().includes("Create feat/new"), cardText());
    assert.deepEqual(switchesOf(s.repo), []);
    assert.equal(writesOf(s.repo).length, writes);
    assert.equal(s.w.picks.length, picks);
  });
}

test("A10: after the diff is closed again the list is still closed, and the kept row does nothing", async () => {
  const s = await scene();
  const list = await openList(s.m);
  const old = rowOf(list, "refs/heads/feat/a").onClick;
  s.m.click(findById(s.m.render(), "git-file-a.txt"));
  const diff = await until(() => findById(s.m.render(), "diff-view") && s.m.render(), "the diff");
  assert.ok(diff);
  assert.equal(s.m.key(s.m.render(), "escape"), true, "escape closes the diff");
  await settle();
  const back = await until(() => { const t = s.m.render(); return findById(t, "git-graph") && t; }, "the graph again");
  assert.equal(listOf(back), null);
  s.m.click({ onClick: old }, CLICK);
  await settle();
  assert.equal(findById(s.m.render(), "git-confirm"), null);
  assert.deepEqual(writesOf(s.repo), []);
});

test("A10: a kept confirm of a switch card does nothing after another repo, a pick or leaving", async () => {
  for (const [why, trigger] of CASES.slice(0, 4)) {
    reset();
    const s = await scene();
    const tree = await cardOf(s.m, "refs/heads/feat/a");
    const yes = findById(tree, "git-confirm-yes").onClick;
    await trigger(s);
    await settle();
    s.m.click({ onClick: yes }, null);
    await settle();
    await settle();
    assert.deepEqual(switchesOf(s.repo), [], why);
  }
});

// ---------- A11 ----------

test("A11: Escape closes the list and the keyboard goes back to the pane that had it", async () => {
  focused({ pane: "p1" });
  const { m } = await scene();
  const tree = await openList(m);
  assert.ok(inputOf(tree, "git-branches-filter"));
  const handled = pressKey(m, tree, "git-branches-filter", "escape");
  await settle();
  assert.ok(handled, "escape was handled");
  assert.equal(listOf(m.render()), null);
  assert.deepEqual(state.runs.filter(([name]) => name === "pane.focus"), [["pane.focus", { pane: "p1" }]]);
});

test("A11: Enter in the filter does nothing: the list stays, no card opens and no command runs", async () => {
  const { m, repo } = await scene();
  const tree = await openList(m);
  const input = inputOf(tree, "git-branches-filter");
  m.type(input, "feat/a");
  assert.equal(rowsOf(m.render()).length, 1);
  const before = repo.calls.length;
  m.submit(input);
  await settle();
  const after = m.render();
  assert.ok(listOf(after), "the list stays open");
  assert.equal(findById(after, "git-confirm"), null);
  assert.equal(rowsOf(after).length, 1);
  assert.equal(repo.calls.length, before);
  assert.deepEqual(writesOf(repo), []);
  assert.deepEqual(state.runs.filter(([name]) => name === "pane.focus"), []);
});

// A keystroke as the window would deliver it: from the element up through its ancestors, until one stops it. true when stopped.
function pressKey(m, tree, id, keystroke) {
  const trail = [];
  const go = (n, up) => {
    if (!n || typeof n !== "object" || !("kids" in n)) return false;
    const next = [...up, n];
    if (n.nodeId === id) { trail.push(...next); return true; }
    return n.kids.some((k) => go(k, next));
  };
  go(tree, []);
  assert.ok(trail.length, `${id} is in the tree`);
  const before = m.stops.count;
  for (const node of [...trail].reverse()) {
    const handler = node.calls.find(([name]) => name === "on_key_down")?.[1].at(-1);
    if (!handler) continue;
    during(m.cx, (c) => handler({ keystroke }, c));
    if (m.stops.count > before) break;
  }
  return m.stops.count > before;
}

// ---------- A13: the agents in the folder ----------

const agent = (pane, status, name = "Claude Code", extra = {}) => ({ address: `t-${pane}`, space: "s1", pane, status, pane_name: pane, program: { key: name.toLowerCase(), name }, ...extra });
const NESTED = [{ path: ROOT, branch: "main" }, { path: `${ROOT}/trees/x`, branch: "x" }, { path: "/work/trees/w", branch: "feat/w" }];
const noteOf = (tree) => findById(tree, "git-confirm-note");
const noteText = (tree) => texts(noteOf(tree) ?? { kids: [], calls: [] }).join(" ");
const WORKING = "Claude Code is working in this folder; its files will change.";

async function noteScene(world) {
  const s = await scene({ trees: NESTED });
  panes(world.panes);
  agents(world.agents);
  return s;
}

test("A13: a working agent whose pane is in the worktree gives the note, inside the card, with the one-agent text", async () => {
  const s = await noteScene({ panes: [{ pane: "p1", cwd: `${ROOT}/src` }], agents: [agent("p1", "working")] });
  const tree = await cardOf(s.m, "refs/heads/feat/a");
  assert.ok(noteOf(tree), "git-confirm-note is drawn");
  assert.ok(walk(findById(tree, "git-confirm")).includes(noteOf(tree)), "inside git-confirm");
  assert.equal(noteText(tree), WORKING);
});

test("A13: a blocked agent counts, a pane at the root itself counts, and the remote card has the note too", async () => {
  const s = await noteScene({ panes: [{ pane: "p1", cwd: ROOT }], agents: [agent("p1", "blocked", "Codex")] });
  const tree = await cardOf(s.m, "refs/remotes/origin/feat/new");
  assert.equal(noteText(tree), "Codex is working in this folder; its files will change.");
});

test("A13: two agents give the plural text with the count", async () => {
  const s = await noteScene({ panes: [{ pane: "p1", cwd: `${ROOT}/src` }, { pane: "p2", cwd: ROOT }],
    agents: [agent("p1", "working"), agent("p2", "blocked", "Codex")] });
  const tree = await cardOf(s.m, "refs/heads/feat/a");
  assert.equal(noteText(tree), "2 agents are working in this folder; their files will change.");
});

test("A13: an idle agent, an agent in another folder and an agent in a nested worktree give no note", async () => {
  const s = await noteScene({ panes: [{ pane: "p1", cwd: ROOT }, { pane: "p2", cwd: "/work/elsewhere" }, { pane: "p3", cwd: `${ROOT}/trees/x/src` }],
    agents: [agent("p1", "idle"), agent("p2", "working"), agent("p3", "working", "Codex")] });
  const tree = await cardOf(s.m, "refs/heads/feat/a");
  assert.equal(noteOf(tree), null);
});

test("A13: an agent in the nested worktree is not counted, but the one at the shown root is: one agent, not two", async () => {
  const s = await noteScene({ panes: [{ pane: "p1", cwd: `${ROOT}/trees/x` }, { pane: "p2", cwd: `${ROOT}/docs` }],
    agents: [agent("p1", "working", "Codex"), agent("p2", "working")] });
  const tree = await cardOf(s.m, "refs/heads/feat/a");
  assert.equal(noteText(tree), WORKING);
});

test("A13: the note is read at each render: it appears, changes and goes with the agents while the card stays open", async () => {
  const s = await noteScene({ panes: [{ pane: "p1", cwd: ROOT }, { pane: "p2", cwd: ROOT }], agents: [agent("p1", "idle"), agent("p2", "idle", "Codex")] });
  let tree = await cardOf(s.m, "refs/heads/feat/a");
  assert.equal(noteOf(tree), null);
  agents([agent("p1", "working"), agent("p2", "idle", "Codex")]);
  assert.equal(noteText(s.m.render()), WORKING);
  agents([agent("p1", "working"), agent("p2", "blocked", "Codex")]);
  assert.equal(noteText(s.m.render()), "2 agents are working in this folder; their files will change.");
  agents([agent("p1", "idle"), agent("p2", "idle", "Codex")]);
  tree = s.m.render();
  assert.equal(noteOf(tree), null);
  assert.ok(findById(tree, "git-confirm"));
});

test("A13: the note warns and does not block: confirm still runs the one switch", async () => {
  const s = await noteScene({ panes: [{ pane: "p1", cwd: ROOT }], agents: [agent("p1", "working")] });
  const tree = await cardOf(s.m, "refs/heads/feat/a");
  assert.ok(noteOf(tree));
  assert.equal(typeof findById(tree, "git-confirm-yes").onClick, "function");
  s.m.click(findById(tree, "git-confirm-yes"));
  await until(() => switchesOf(s.repo).length > 0, "the switch write");
  await settle();
  assert.equal(writesOf(s.repo).length, 1);
});

// ---------- A14: Changes and the worktree list are read again ----------

test("A14: after a switch Changes and the worktree list are read again", async () => {
  const { m, repo, w } = await scene();
  const tree = await cardOf(m, "refs/heads/feat/a");
  await settle();
  const status = repo.log.count("status"), refreshes = w.refreshes;
  m.click(findById(tree, "git-confirm-yes"));
  await until(() => findById(m.render(), "git-result"), "git-result");
  await settle();
  await settle();
  m.render();
  assert.ok(repo.log.count("status") > status, `Changes read again: ${status} -> ${repo.log.count("status")}`);
  assert.ok(w.refreshes > refreshes, `the worktree list read again: ${refreshes} -> ${w.refreshes}`);
});

test("A14: also after a switch that failed", async () => {
  const { m, repo, w } = await scene({ repo: { write: (args) => (args.includes("switch") ? { code: 1, stderr: "fatal: nope\n" } : null) } });
  const tree = await cardOf(m, "refs/heads/feat/a");
  await settle();
  const status = repo.log.count("status"), refreshes = w.refreshes;
  m.click(findById(tree, "git-confirm-yes"));
  const result = await until(() => { const t = m.render(); return findById(t, "git-result") && t; }, "git-result");
  assert.ok(texts(findById(result, "git-result-title")).join(" ").includes("Switch failed"));
  await settle();
  await settle();
  m.render();
  assert.ok(repo.log.count("status") > status);
  assert.ok(w.refreshes > refreshes);
});

test("A14 control: a card that is cancelled reads neither again", async () => {
  const { m, repo, w } = await scene();
  const tree = await cardOf(m, "refs/heads/feat/a");
  await settle();
  const status = repo.log.count("status"), refreshes = w.refreshes;
  m.click(findById(tree, "git-confirm-no"));
  await settle();
  await settle();
  m.render();
  assert.equal(repo.log.count("status"), status);
  assert.equal(w.refreshes, refreshes);
});

// ---------- A15: the six buttons ----------

test("A15: the six buttons keep their ids and order, there is no Switch button, and Branch still asks for a name", async () => {
  const { m, repo, tree } = await scene();
  const ids = walk(findById(tree, "git-actions")).map((n) => n.nodeId).filter((id) => /^git-act-/.test(id ?? ""));
  assert.deepEqual(ids, ["git-act-fetch", "git-act-pull", "git-act-push", "git-act-branch", "git-act-stash", "git-act-pop"]);
  assert.equal(findById(tree, "git-act-switch"), null);
  m.click(findById(tree, "git-act-branch"));
  const card = await until(() => { const t = m.render(); return findById(t, "git-confirm") && t; }, "the branch card");
  assert.ok(findById(card, "git-confirm-input"), "Branch has its name input");
  assert.ok(texts(findById(card, "git-confirm-yes")).includes("Create branch"));
  assert.ok(texts(findById(card, "git-confirm-text")).join(" ").includes(`and switch to it? Your files do not change.`));
  assert.deepEqual(writesOf(repo), []);
});

test("A15: the Branch button is disabled for the reasons it had, and is not the switch list", async () => {
  const { tree } = await scene({ ops: ["MERGE_HEAD"] });
  assert.ok(!findById(tree, "git-act-branch")?.onClick);
  assert.ok(has(findById(tree, "git-act-branch"), "tooltip", "Finish the merge first"));
});
