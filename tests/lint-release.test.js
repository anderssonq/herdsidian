// Lint rules of the release (AC23): the changelog headings, the bundled copy, the release.js copies and the pure files.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RELEASES } from "../lib/release.js";

const repo = new URL("..", import.meta.url).pathname;
const dirs = [];
let shared = null;

const ROOT = "CHANGELOG.md";
const COPY = "mods/herdsidian/CHANGELOG.md";
// The oldest versions stay pinned, so an old entry cannot be dropped. Newer releases are checked against RELEASES.
const PINNED_OLD = ["1.6.0", "1.5.0", "1.4.0", "1.3.0", "1.2.0", "1.1.0", "1.0.0"];

// One throwaway copy of the repo for every case; the real tree is never touched.
const copyRepo = () => {
  if (shared) return shared;
  shared = mkdtempSync(join(tmpdir(), "herdsidian-lint-release-"));
  dirs.push(shared);
  cpSync(repo, shared, { recursive: true, filter: (src) => !/(^|\/)(\.git|node_modules)$/.test(src) });
  return shared;
};

const lint = (cwd) => {
  const r = spawnSync(process.execPath, ["scripts/lint.js"], { cwd, encoding: "utf8" });
  return { code: r.status, stderr: r.stderr };
};

after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

// Apply `changes` ({ rel: content | null }) to the copy (null removes the file), run `fn`, then put every file back.
const withChanges = (changes, fn) => {
  const root = copyRepo();
  const saved = Object.keys(changes).map((rel) => {
    const path = join(root, rel);
    return { path, original: existsSync(path) ? readFileSync(path, "utf8") : null };
  });
  try {
    for (const [rel, content] of Object.entries(changes)) {
      const path = join(root, rel);
      if (content === null) rmSync(path, { force: true });
      else writeFileSync(path, content);
    }
    return fn();
  } finally {
    for (const { path, original } of saved) {
      if (original === null) rmSync(path, { force: true });
      else writeFileSync(path, original);
    }
  }
};

const real = (rel) => readFileSync(join(repo, rel), "utf8");
const headings = (text) => text.split("\n").filter((l) => l.startsWith("## "));

// The same edit of the changelog in the root file and in its bundled copy, so only the rule under test fires.
const editBoth = (edit, fn) => {
  const text = edit(real(ROOT));
  return withChanges({ [ROOT]: text, [COPY]: text }, fn);
};

const expectFail = (r, pattern) => {
  assert.equal(r.code, 1, r.stderr);
  assert.match(r.stderr, pattern);
};

test("AC23 a clean copy passes lint", () => {
  const r = lint(copyRepo());
  assert.equal(r.code, 0, r.stderr);
});

test("AC23 lint fails when the root CHANGELOG.md is removed", () => {
  withChanges({ [ROOT]: null }, () => expectFail(lint(copyRepo()), /CHANGELOG\.md: missing/));
});

test('AC23 lint fails on a heading "## 1.4"', () => {
  editBoth((t) => t.replace(/^## 1\.4\.0.*$/m, "## 1.4"), () => expectFail(lint(copyRepo()), /heading must be "## x\.y\.z"/));
});

test("AC23 lint fails when two versions are swapped", () => {
  editBoth((t) => t.replace(/^## 1\.3\.0.*$/m, "## @@").replace(/^## 1\.2\.0.*$/m, "## 1.3.0").replace("## @@", "## 1.2.0"), () => expectFail(lint(copyRepo()), /versions must go down/));
});

test("AC23 lint fails when the first heading differs from RELEASES", () => {
  editBoth((t) => t.replace(/^## 1\.4\.0/m, "## 1.4.1"), () => expectFail(lint(copyRepo()), /differ from RELEASES/));
});

test("AC23 lint fails when mods/herdsidian/CHANGELOG.md differs by one byte from the root file", () => {
  const text = real(COPY);
  withChanges({ [COPY]: `${text}x` }, () => expectFail(lint(copyRepo()), /differs from CHANGELOG\.md/));
});

test("AC23 lint fails when mods/herdsidian/CHANGELOG.md is missing", () => {
  withChanges({ [COPY]: null }, () => expectFail(lint(copyRepo()), /differs from CHANGELOG\.md/));
});

test("AC23 lint fails when mods/herdsidian-tabs/release.js differs from lib/release.js", () => {
  const rel = "mods/herdsidian-tabs/release.js";
  const text = real(rel);
  withChanges({ [rel]: `${text}\n` }, () => expectFail(lint(copyRepo()), /mods\/herdsidian-tabs\/release\.js.*differs from lib\/release\.js/));
});

test('AC23 lint fails when mods/herdsidian/changelog.js imports "herdr"', () => {
  const rel = "mods/herdsidian/changelog.js";
  const text = real(rel);
  withChanges({ [rel]: `${text}\nimport "herdr";\n` }, () => expectFail(lint(copyRepo()), /mods\/herdsidian\/changelog\.js: line \d+: pure file must not import herdr/));
});

test("AC23 a heading with a date suffix passes lint", () => {
  editBoth((t) => t.replace(/^## 1\.4\.0.*$/m, "## 1.4.0 - 2026-12-01"), () => {
    const r = lint(copyRepo());
    assert.equal(r.code, 0, r.stderr);
  });
});

test("AC23 the real CHANGELOG.md has an entry for each of RELEASES and keeps the old ones", () => {
  const versions = headings(real(ROOT)).map((h) => h.slice(3).split(" ")[0]);
  assert.deepEqual(versions, RELEASES);
  assert.deepEqual(versions.slice(-PINNED_OLD.length), PINNED_OLD);
});

test("AC23 the real 1.7.0 section has two items under New", () => {
  const text = real(ROOT);
  const section = text.split(/^## /m).find((s) => s.startsWith("1.7.0"));
  assert.ok(section, "no 1.7.0 section");
  const news = section.split(/^### /m).find((s) => s.startsWith("New"));
  assert.ok(news, "no ### New under 1.7.0");
  assert.equal(news.split("\n").filter((l) => l.startsWith("- ")).length, 2);
});

test("AC23 the real 1.6.0 section has two items under New", () => {
  const text = real(ROOT);
  const section = text.split(/^## /m).find((s) => s.startsWith("1.6.0"));
  assert.ok(section, "no 1.6.0 section");
  const news = section.split(/^### /m).find((s) => s.startsWith("New"));
  assert.ok(news, "no ### New under 1.6.0");
  assert.equal(news.split("\n").filter((l) => l.startsWith("- ")).length, 2);
});

test("AC23 the real 1.5.0 section has two items under New", () => {
  const text = real(ROOT);
  const section = text.split(/^## /m).find((s) => s.startsWith("1.5.0"));
  assert.ok(section, "no 1.5.0 section");
  const news = section.split(/^### /m).find((s) => s.startsWith("New"));
  assert.ok(news, "no ### New under 1.5.0");
  assert.equal(news.split("\n").filter((l) => l.startsWith("- ")).length, 2);
});

test("AC23 the real 1.4.0 section has three items under New", () => {
  const text = real(ROOT);
  const section = text.split(/^## /m).find((s) => s.startsWith("1.4.0"));
  assert.ok(section, "no 1.4.0 section");
  const news = section.split(/^### /m).find((s) => s.startsWith("New"));
  assert.ok(news, "no ### New under 1.4.0");
  assert.equal(news.split("\n").filter((l) => l.startsWith("- ")).length, 3);
});
