// Lint rules of the changes images (AC24 scope): the two pure files of the feature (changes-images.js and
// image-check.js) import no herdr, gpui-kit or gpui-base, and image-io.js keeps exactly one delete call.
// Every case runs on a throwaway copy of the repo.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const repo = new URL("..", import.meta.url).pathname;
const dirs = [];
let shared = null;

const IMAGE_IO = "mods/herdsidian/image-io.js";
const PURE = ["changes-images", "image-check"].map((n) => `mods/herdsidian/${n}.js`);
const EXEMPT = 'await deps.exec("/bin/rm", ["-f", "--", path]);';

const copyRepo = () => {
  if (shared) return shared;
  shared = mkdtempSync(join(tmpdir(), "herdsidian-lint-changes-images-"));
  dirs.push(shared);
  cpSync(repo, shared, { recursive: true, filter: (src) => !/(^|\/)(\.git|node_modules)$/.test(src) });
  return shared;
};

const lint = () => {
  const r = spawnSync(process.execPath, ["scripts/lint.js"], { cwd: copyRepo(), encoding: "utf8" });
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

// A minimal image-io.js of the copy: the cases do not depend on the real one.
const imageIo = (...lines) => `export async function removeCached(dir, name, deps) {\n  const path = dir + "/" + name;\n${lines.map((l) => `  ${l}\n`).join("")}}\n`;

const pass = (r) => assert.equal(r.code, 0, r.stderr);
const fail = (r, pattern) => {
  assert.equal(r.code, 1, r.stderr);
  assert.match(r.stderr, pattern);
};

test("AC24 a clean copy passes lint", () => {
  pass(lint());
});

test("AC24 a pure file with no host import passes lint in changes-images.js and image-check.js", () => {
  for (const rel of PURE) {
    withChanges({ [rel]: "export const x = 1;\n" }, () => pass(lint()));
  }
});

// Pure files: no herdr, gpui-kit or gpui-base import
test("AC24 a herdr import fails in changes-images.js and image-check.js (pure-module rule)", () => {
  for (const rel of PURE) {
    const name = rel.split("/").pop().replace(/\.js$/, "");
    withChanges({ [rel]: 'import { exec } from "herdr";\nexport const x = 1;\n' }, () =>
      fail(lint(), new RegExp(`${name}\\.js: line 1: pure file must not import herdr, gpui-kit or gpui-base`)));
  }
});

test("AC24 a gpui-kit import fails in changes-images.js and image-check.js (pure-module rule)", () => {
  for (const rel of PURE) {
    const name = rel.split("/").pop().replace(/\.js$/, "");
    withChanges({ [rel]: 'import { paint } from "gpui-kit";\nexport const x = 1;\n' }, () =>
      fail(lint(), new RegExp(`${name}\\.js: line 1: pure file must not import herdr, gpui-kit or gpui-base`)));
  }
});

// image-io.js: exactly one delete call
test("AC24 image-io.js with the one exempt rm line passes lint", () => {
  withChanges({ [IMAGE_IO]: imageIo(EXEMPT) }, () => pass(lint()));
});

test("AC24 image-io.js with a second delete call fails: one delete call only", () => {
  withChanges({ [IMAGE_IO]: imageIo(EXEMPT, EXEMPT) }, () => fail(lint(), /image-io\.js: line \d+: image-io\.js: one delete call only/));
});
