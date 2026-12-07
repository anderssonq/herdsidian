// Lint and Herdr's QuickJS: mods run without `structuredClone` (a live migration failed on it), so a mod file
// that calls it fails the lint, naming the file. Every case lints a throwaway copy of the repo.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const repo = new URL("..", import.meta.url).pathname;
const dirs = [];
after(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); });

let shared = null;
function copyRepo() {
  if (shared) return shared;
  shared = mkdtempSync(join(tmpdir(), "herdsidian-lint-quickjs-"));
  dirs.push(shared);
  cpSync(repo, shared, { recursive: true, filter: (src) => !/(^|\/)(\.git|\.claude|node_modules|_to_delete)$/.test(src) });
  return shared;
}

const lint = (cwd) => {
  const r = spawnSync(process.execPath, ["scripts/lint.js"], { cwd, encoding: "utf8" });
  return { code: r.status, out: `${r.stdout}\n${r.stderr}` };
};

// Lints the copy with `line` added to `rel`, then puts the file back.
function withLine(rel, line, fn) {
  const root = copyRepo(), path = join(root, rel);
  const before = readFileSync(path, "utf8");
  try {
    appendFileSync(path, line);
    return fn(lint(root));
  } finally {
    writeFileSync(path, before);
  }
}

test("the clean copy passes the lint", () => {
  const r = lint(copyRepo());
  assert.equal(r.code, 0, r.out);
});

test("a structuredClone call in a mod file fails the lint and names the file", () => {
  for (const rel of ["mods/herdsidian-tabs/main.js", "mods/guide-agents/main.js"]) {
    withLine(rel, "\nexport const quickjsProbe = (x) => structuredClone(x);\n", (r) => {
      assert.equal(r.code, 1, `${rel}: ${r.out}`);
      assert.match(r.out, new RegExp(rel.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")));
      assert.match(r.out, /structuredClone/);
    });
  }
});

test("after the edit is put back, the copy passes again", () => {
  withLine("mods/herdsidian-tabs/main.js", "\nexport const quickjsProbe = (x) => structuredClone(x);\n", () => {});
  const r = lint(copyRepo());
  assert.equal(r.code, 0, r.out);
});
