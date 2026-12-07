// Lint skips the local agent folder `.claude/` at the top of the repo (like .git and node_modules), and
// .gitignore lists it, so nothing personal there can be published. Every other file keeps the absolute-home-path
// check. Every case lints a throwaway copy of the repo (no .git); the real tree is never touched.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const repo = new URL("..", import.meta.url).pathname;
// Built in pieces so this file holds no absolute home path itself (lint would flag it).
const USER_PATH = "/Us" + "ers/someone/x", HOME_PATH = "/ho" + "me/someone/y";
const dirs = [];
let shared = null;

// The copy keeps `.claude` if the repo has one; the cases set it up themselves.
const copyRepo = () => {
  if (shared) return shared;
  shared = mkdtempSync(join(tmpdir(), "herdsidian-lint-claude-"));
  dirs.push(shared);
  cpSync(repo, shared, { recursive: true, filter: (src) => !/(^|\/)(\.git|node_modules)$/.test(src) });
  rmSync(join(shared, ".claude"), { recursive: true, force: true });
  return shared;
};

const lint = (cwd) => {
  const r = spawnSync(process.execPath, ["scripts/lint.js"], { cwd, encoding: "utf8" });
  return { code: r.status, stderr: r.stderr };
};

const put = (root, rel, text) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};

after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

test("a home path in .claude/settings.local.json does not fail lint", () => {
  const root = copyRepo();
  put(root, ".claude/settings.local.json", `{ "allow": ["Read(${USER_PATH})"] }\n`);
  put(root, ".claude/notes.md", `see ${USER_PATH} and ${HOME_PATH}\n`);
  try {
    const r = lint(root);
    assert.equal(r.code, 0, r.stderr);
    assert.ok(!r.stderr.includes(".claude"), r.stderr);
  } finally {
    rmSync(join(root, ".claude"), { recursive: true, force: true });
  }
});

test("a home path anywhere else still fails lint, each file named (also names that look like .claude)", () => {
  const root = copyRepo();
  const bad = [
    ["docs/x.md", `a path ${USER_PATH}\n`],
    ["mods/herdsidian/x.js", `// a path ${USER_PATH}\nexport const x = 1;\n`],
    ["mods/herdsidian/.claude-notes.md", `a path ${USER_PATH}\n`], // a file named like .claude is not skipped
    ["mods/herdsidian/.claude/notes.md", `a path ${USER_PATH}\n`], // only the top-level folder is skipped
  ];
  for (const [rel, text] of bad) put(root, rel, text);
  try {
    const r = lint(root);
    assert.equal(r.code, 1, r.stderr);
    const unnamed = bad.map(([rel]) => rel).filter((rel) => !r.stderr.split("\n").some((l) => l.startsWith(`${rel}:`) && l.includes("absolute home path")));
    assert.deepEqual(unnamed, [], `lint did not report these files:\n${r.stderr}`);
  } finally {
    for (const [rel] of bad) rmSync(join(root, rel), { force: true });
    rmSync(join(root, "mods/herdsidian/.claude"), { recursive: true, force: true });
  }
});

test("a top-level .claude that is a plain FILE with a home path fails lint, naming .claude (only a real folder is skipped)", () => {
  const root = copyRepo();
  put(root, ".claude", `a path ${USER_PATH}\n`);
  try {
    const r = lint(root);
    assert.equal(r.code, 1, r.stderr);
    assert.ok(r.stderr.split("\n").some((l) => l.startsWith(".claude:") && l.includes("absolute home path")), `lint did not report the .claude file:\n${r.stderr}`);
  } finally {
    rmSync(join(root, ".claude"), { recursive: true, force: true });
  }
});

test("a top-level .claude that is a SYMLINK to a folder outside the copy is not skipped: its home path fails lint", () => {
  const root = copyRepo();
  const outside = mkdtempSync(join(tmpdir(), "herdsidian-claude-target-"));
  dirs.push(outside);
  put(outside, "settings.local.json", `{ "allow": ["Read(${USER_PATH})"] }\n`);
  symlinkSync(outside, join(root, ".claude"));
  try {
    const r = lint(root);
    assert.equal(r.code, 1, r.stderr);
    assert.ok(r.stderr.split("\n").some((l) => l.startsWith(".claude") && l.includes("absolute home path")), `lint did not report the file behind the .claude link:\n${r.stderr}`);
  } finally {
    rmSync(join(root, ".claude"), { recursive: true, force: true });
  }
});

test(".gitignore ignores .claude as a folder, a file and a link: the line is exactly /.claude or .claude (no trailing slash)", () => {
  const lines = readFileSync(join(repo, ".gitignore"), "utf8").split("\n").map((l) => l.trim());
  assert.ok(lines.includes(".claude") || lines.includes("/.claude"), `.gitignore lines: ${lines.join(" | ")}`);
  assert.ok(!lines.includes(".claude/") && !lines.includes("/.claude/"), "a trailing slash ignores only a folder, not a .claude file or link");
});
