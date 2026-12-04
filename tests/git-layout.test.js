// The look of the Git tab in 1.10.0 (spec .spec/herdsidian-branch-switch-specification.md, Part B: B1 to B3): the six
// actions with their names and one main button, the commit's facts in two lines, and more room for Agents than for Spaces.
import { mountGit, fakeRepo, fakeOps, commitsOf, themeOf, call, reset, state, findById, walk, texts, has, settle } from "./support/git-kit.js";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { selectTokens, tokens } from "../mods/herdsidian/tokens.js";

beforeEach(() => { reset(); state.toasts = []; });

const ACTIONS = ["fetch", "pull", "push", "branch", "stash", "pop"];
const COMMITS = commitsOf(`
  ${"2".repeat(40)} <- ${"1".repeat(40)} | second | Ann Lee <ann@example.com>
  ${"1".repeat(40)} <- | first | Ann Lee <ann@example.com>
`);
const UPSTREAM = { remote: "origin", ref: "refs/heads/main", short: "origin/main" };

async function open(over = {}, ops = []) {
  fakeOps(ops);
  fakeRepo({ commits: COMMITS, upstream: UPSTREAM, ahead: 0, behind: 0, remotes: ["origin"], files: { ["2".repeat(40)]: [{ path: "a.txt", add: 1, del: 1 }] }, ...over });
  const m = mountGit();
  for (let i = 0; i < 60; i++) {
    if (findById(m.render(), "git-actions") && findById(m.render(), "git-detail-stats")) break;
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  await settle();
  return m.render();
}
const NAMES = { fetch: "Fetch", pull: "Pull", push: "Push", branch: "Branch", stash: "Stash", pop: "Pop" };
const labels = (tree) => Object.fromEntries(ACTIONS.map((a) => [a, texts(findById(tree, `git-act-${a}`)).join(" ")]));
const filled = (tree) => ACTIONS.filter((a) => findById(tree, `git-act-${a}`).calls.some(([name]) => name === "bg"));

for (const [why, over, ops, want] of [
  ["level with the remote", {}, [], { fetch: "Fetch" }],
  ["behind", { behind: 3 }, [], { pull: "Pull 3" }],
  ["behind and ahead: first Pull", { behind: 3, ahead: 2 }, [], { pull: "Pull 3" }],
  ["ahead", { ahead: 2 }, [], { push: "Push 2" }],
  ["no upstream: Push publishes", { upstream: null }, [], { push: "Push" }],
  ["behind with a merge in progress: Pull cannot run", { behind: 3 }, ["MERGE_HEAD"], { fetch: "Fetch" }],
  ["no remote", { upstream: null, remotes: [] }, [], { fetch: "Fetch" }],
  ["detached HEAD", { branch: null, upstream: null }, [], { fetch: "Fetch" }],
]) {
  test(`B1 the main button, ${why}: ${Object.values(want)[0]}`, async () => {
    const tree = await open(over, ops);
    // Every name is always there; the count is on the main one only.
    assert.deepEqual(labels(tree), { ...NAMES, ...want });
    assert.deepEqual(filled(tree), Object.keys(want), "only the main one has a fill");
  });
}

test("B1 each button is 44 px high, in the old order, with no dot; the tooltip says what asks first", async () => {
  const tree = await open({ ahead: 1, changed: 1 });
  const ids = walk(findById(tree, "git-actions")).map((n) => n.nodeId).filter((id) => id && id !== "git-actions");
  assert.deepEqual(ids, ACTIONS.map((a) => `git-act-${a}`));
  for (const a of ACTIONS) assert.ok(has(findById(tree, `git-act-${a}`), "h", 44), a);
  assert.ok(has(findById(tree, "git-act-push"), "tooltip", "Push 1: asks first"), "the count is in the tooltip too: a narrow sidebar cuts the name");
  assert.ok(has(findById(tree, "git-act-stash"), "tooltip", "Stash: asks first"));
  assert.ok(has(findById(tree, "git-act-fetch"), "tooltip", "Fetch all remotes"));
});

test("B1 a name never takes a second line", async () => {
  const tree = await open({ behind: 1200 });
  for (const a of ACTIONS) assert.ok(walk(findById(tree, `git-act-${a}`)).some((n) => call(n, "truncate") && texts(n).length === 1), a);
});

test("B1 the main button has the fill and text of selectTokens; while an action runs it has the neutral fill and muted text", async () => {
  fakeOps();
  fakeRepo({ commits: COMMITS, upstream: UPSTREAM, ahead: 2, behind: 0, remotes: ["origin"] });
  const t = themeOf("midnight_light"), m = mountGit({ theme: t });
  for (let i = 0; i < 60 && !findById(m.render(), "git-actions"); i++) await new Promise((resolve) => setTimeout(resolve, 15));
  const push = () => findById(m.render(), "git-act-push");
  assert.ok(has(push(), "bg", selectTokens(t).fill) && has(push(), "text_color", selectTokens(t).text));
  m.tab.gate.lock.running = { action: "stage", root: "/work/repo", on: null };
  assert.ok(has(push(), "bg", tokens(t).pill) && has(push(), "text_color", t.muted));
});

// The direct child of git-detail that holds the element.
const lineOf = (tree, id) => findById(tree, "git-detail").kids.findIndex((kid) => walk(kid).some((n) => n.nodeId === id));

test("B2 author, time, hash and Copy hash are one line; parents and totals are the next one", async () => {
  const tree = await open();
  const first = lineOf(tree, "git-detail-author");
  for (const id of ["git-detail-time", "git-detail-hash", "git-copy-hash"]) assert.equal(lineOf(tree, id), first, id);
  assert.equal(lineOf(tree, "git-detail-parents"), first + 1);
  assert.equal(lineOf(tree, "git-detail-stats"), first + 1);
});

test("B3 Agents gets twice the height of Spaces", () => {
  const layout = JSON.parse(readFileSync(new URL("../layouts/herdsidian.json", import.meta.url), "utf8"));
  const lists = layout.children.find((n) => n.id === "sidebar").children.find((n) => n.id === "sidebar-lists").children;
  assert.deepEqual(lists.map((n) => [n.id, n.size]), [["spaces", { weight: 1 }], ["agents", { weight: 2 }]]);
});
