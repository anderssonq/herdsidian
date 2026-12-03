// The pure part of the worktree picker: the list output, the deepest worktree, the agents, and the absolute path:line.
import { test } from "node:test";
import assert from "node:assert/strict";
import { listArgs, parseWorktrees, deepest, agentsOf, nameOf } from "../mods/herdsidian/worktrees.js";
import { editorMenu, diffMenu } from "../mods/herdsidian/text-menu.js";
import { unifiedRows } from "../mods/herdsidian/diff.js";
import { parseHunks } from "../mods/herdsidian/changes.js";

const SHA = "a".repeat(40);
const z = (...records) => records.map((r) => r.join("\0") + "\0\0").join("");

test("AC8 the list command only reads and takes no optional lock", () => {
  assert.deepEqual(listArgs("/w/x"), ["--no-optional-locks", "-c", "core.fsmonitor=false", "-C", "/w/x", "worktree", "list", "--porcelain", "-z"]);
});

test("parseWorktrees: branch, slash in the branch, detached, bare, prunable and locked with reasons, spaces in the path", () => {
  const got = parseWorktrees(z(["worktree /w/bare", "bare"], ["worktree /w/a b", `HEAD ${SHA}`, "branch refs/heads/feat/x"],
    ["worktree /w/d", `HEAD ${SHA}`, "detached", "locked on a disk"], ["worktree /w/gone", `HEAD ${SHA}`, "detached", "prunable gitdir file points to non-existent location"]));
  assert.deepEqual(got.map((x) => x.path), ["/w/bare", "/w/a b", "/w/d", "/w/gone"]);
  assert.deepEqual(got.map((x) => x.branch), [null, "feat/x", null, null]);
  assert.deepEqual(got.map((x) => x.bare), [true, false, false, false]);
  assert.deepEqual(got.map((x) => x.prunable), [false, false, false, true]);
  assert.deepEqual(got.map((x) => x.locked), [false, false, true, false]);
  assert.deepEqual(got.map(nameOf), ["detached", "feat/x", "aaaaaaa", "aaaaaaa"]);
  assert.deepEqual(parseWorktrees(""), []);
});

test("deepest: a worktree inside another one wins; a folder that only starts with the same text does not", () => {
  const trees = [{ path: "/w/repo" }, { path: "/w/repo/.claude/worktrees/x" }, { path: "/w/repo-two" }];
  assert.equal(deepest(trees, null), null);
  assert.equal(deepest(trees, "/w/repo/src").path, "/w/repo");
  assert.equal(deepest(trees, "/w/repo/.claude/worktrees/x/src").path, "/w/repo/.claude/worktrees/x");
  assert.equal(deepest(trees, "/w/repo-two").path, "/w/repo-two");
  assert.equal(deepest(trees, "/elsewhere"), null);
});

test("agentsOf: by the pane's folder, and only on the repo's machine", () => {
  const trees = [{ path: "/w/repo" }, { path: "/w/two" }];
  const facts = { spaces: [{ id: "s1", machine: null }, { id: "s2", machine: "box" }],
    panes: [{ pane: "p1", cwd: "/w/two/src" }, { pane: "p2", cwd: "/w/two" }, { pane: "p3", cwd: null }],
    agents: [{ pane: "p1", space: "s1" }, { pane: "p2", space: "s2" }, { pane: "p3", space: "s1" }] };
  assert.deepEqual([...agentsOf(trees, { ...facts, on: null })], [["/w/two", [facts.agents[0]]]]);
  assert.deepEqual([...agentsOf(trees, { ...facts, on: "box" })], [["/w/two", [facts.agents[1]]]]);
});

test("AC10 the Files menu: absolute in Send and path:line while a worktree is picked, relative otherwise; the relative path stays", () => {
  const menu = (absolute) => editorMenu({ surface: "file", value: "one\ntwo\n", range: { start: 4, end: 7 }, path: "/w/two/a.js", rel: "a.js", absolute }).texts;
  assert.equal(menu(true)["copy-ref"], "/w/two/a.js:2");
  assert.ok(menu(true).send.includes("/w/two/a.js:2"));
  assert.equal(menu(true)["copy-rel"], "a.js");
  assert.equal(menu(false)["copy-ref"], "a.js:2");
  assert.ok(menu(false).send.includes("a.js:2") && !menu(false).send.includes("/w/two"));
});

test("AC10 the diff menu: absolute path:line while a worktree is picked", () => {
  const hunks = parseHunks("diff --git a/a.js b/a.js\n--- a/a.js\n+++ b/a.js\n@@ -1 +1 @@\n-old\n+new\n");
  const rows = unifiedRows(hunks);
  const ref = (absolute) => rows.map((_r, i) => diffMenu({ rows, hunks, index: i, side: null, path: "a.js", full: "/w/two/a.js", canOpen: true, absolute }).texts["copy-ref"]).find(Boolean);
  assert.equal(ref(true), "/w/two/a.js:1");
  assert.equal(ref(false), "a.js:1");
});
