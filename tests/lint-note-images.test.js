// Lint rules of the note images (AC24): no fs/promises in a mod, no -delete string, the one scoped rm call of
// image-io.js, and the three new pure files. Every case runs on a throwaway copy of the repo.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const repo = new URL("..", import.meta.url).pathname;
const dirs = [];
let shared = null;

const MAIN = "mods/herdsidian/main.js";
const PANE = "mods/herdsidian-pane/main.js";
const VAULT_IO = "mods/herdsidian/vault-io.js";
const IMAGE_IO = "mods/herdsidian/image-io.js";
const EXEMPT = 'await deps.exec("/bin/rm", ["-f", "--", path]);';

const copyRepo = () => {
  if (shared) return shared;
  shared = mkdtempSync(join(tmpdir(), "herdsidian-lint-images-"));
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

const current = (rel) => readFileSync(join(copyRepo(), rel), "utf8");
// A valid function holding `lines`, one per line, so a line is exactly the text under test.
const probe = (...lines) => `\nasync function lintProbe(deps, path, a, b, x) {\n${lines.map((l) => `  ${l}\n`).join("")}}\n`;
// A minimal image-io.js of the copy: the cases do not depend on the real one.
const imageIo = (...lines) => `export async function removeCached(dir, name, deps) {\n  const path = dir + "/" + name;\n${lines.map((l) => `  ${l}\n`).join("")}}\n`;

const pass = (r) => assert.equal(r.code, 0, r.stderr);
const fail = (r, pattern) => {
  assert.equal(r.code, 1, r.stderr);
  assert.match(r.stderr, pattern);
};
const RULE4 = /line \d+: no rm, rmdir or unlink/;
const RULE4_OR_ONE = /line \d+: (?:no rm, rmdir or unlink|.*one delete call only)/;

test("AC24 a clean copy passes lint", () => {
  pass(lint());
});

// fs/promises
test("AC24 an fs/promises import fails in mods/herdsidian/main.js and in mods/herdsidian-pane/main.js", () => {
  for (const rel of [MAIN, PANE]) {
    withChanges({ [rel]: `import * as fs from "fs/promises";\n${current(rel)}` }, () => fail(lint(), new RegExp(`${rel.replace(/[./]/g, "\\$&")}: line 1: .*fs/promises`)));
  }
});

test("AC24 an fs/promises import fails in image-io.js too, and the same file without it passes", () => {
  withChanges({ [IMAGE_IO]: imageIo(EXEMPT) }, () => pass(lint()));
  withChanges({ [IMAGE_IO]: `import * as fs from "fs/promises";\n${imageIo(EXEMPT)}` }, () => fail(lint(), /image-io\.js: line 1: .*fs\/promises/));
});

test("AC24 the other fs/promises import forms fail", () => {
  for (const line of ['import { unlink } from "fs/promises";', "import { unlink } from 'fs/promises';", 'import fs from "fs/promises";']) {
    withChanges({ [MAIN]: `${line}\n${current(MAIN)}` }, () => fail(lint(), /fs\/promises/));
  }
});

// The one scoped rm call
test("AC24 the exact exempt line passes in image-io.js", () => {
  withChanges({ [IMAGE_IO]: imageIo(EXEMPT) }, () => pass(lint()));
});

test("AC24 each other rm shape fails in image-io.js with rule 4's message", () => {
  for (const line of [
    'await deps.exec("/bin/rm", ["-rf", "--", path]);',
    'await deps.exec("/bin/rm", ["-f", path]);',
    'await deps.exec("/bin/rm", ["-f", "--", a, b]);',
    'await deps.exec("rm", ["-f", "--", path]);',
    'await deps.exec("/bin/rmdir", [path]);',
    'await deps.exec("/usr/bin/unlink", [path]);',
    'await deps.exec("sh", ["-c", "rm -f x"]);',
    'await deps.exec("/bin/rm", ["-f", "--", "/etc/passwd"]);',
    `${EXEMPT} exec("rm", [x]);`,
  ]) {
    withChanges({ [IMAGE_IO]: imageIo(EXEMPT, line) }, () => fail(lint(), RULE4), line);
    // Without the exempt line beside it, so one bad line is the only match.
    withChanges({ [IMAGE_IO]: imageIo(line) }, () => fail(lint(), RULE4), line);
  }
});

test("AC24 a second exempt line in image-io.js fails: one delete call only", () => {
  withChanges({ [IMAGE_IO]: imageIo(EXEMPT, EXEMPT) }, () => fail(lint(), RULE4_OR_ONE));
  withChanges({ [IMAGE_IO]: imageIo(EXEMPT, 'if (x) await deps.exec("/bin/rm", ["-f", "--", path]);') }, () => fail(lint(), RULE4_OR_ONE));
});

test("AC24 the exempt line fails in main.js and vault-io.js: the exception is for one file", () => {
  for (const rel of [MAIN, VAULT_IO]) {
    withChanges({ [rel]: current(rel) + probe(EXEMPT) }, () => fail(lint(), RULE4));
  }
});

test("AC24 the old rm shapes still fail in main.js", () => {
  for (const line of ['exec("rm", ["x"]);', 'exec("/bin/rm", ["x"]);', 'exec("unlink", ["x"]);']) {
    withChanges({ [MAIN]: current(MAIN) + probe(line) }, () => fail(lint(), RULE4), line);
  }
});

// -delete
test("AC24 a string with -delete fails in mods/herdsidian/vault-io.js and passes in another mod", () => {
  const line = 'const probe = "find . -delete";';
  withChanges({ [VAULT_IO]: current(VAULT_IO) + probe(line) }, () => fail(lint(), /vault-io\.js: line \d+: .*-delete/));
  withChanges({ [PANE]: current(PANE) + probe(line) }, () => pass(lint()));
});

test("AC24 a -delete string fails in any mods/herdsidian file, in the other quote forms", () => {
  for (const line of ["const probe = 'find . -delete';", "const probe = `find . -delete`;", 'exec("find", [".", "-delete"]);']) {
    withChanges({ [VAULT_IO]: current(VAULT_IO) + probe(line) }, () => fail(lint(), /-delete/), line);
  }
});

// Pure files
test("AC24 a herdr import fails in note-images.js, image-resolve.js and image-size.js, as in a pure file", () => {
  for (const name of ["note-images", "image-resolve", "image-size"]) {
    const rel = `mods/herdsidian/${name}.js`;
    withChanges({ [rel]: "export const x = 1;\n" }, () => pass(lint()));
    withChanges({ [rel]: 'import { exec } from "herdr";\nexport const x = 1;\n' }, () => fail(lint(), new RegExp(`${name}\\.js: line 1: pure file must not import herdr`)));
    withChanges({ [rel]: 'import "gpui-kit";\nexport const x = 1;\n' }, () => fail(lint(), new RegExp(`${name}\\.js: line 1: pure file must not import`)));
  }
});

test("AC24 a herdr import is allowed in image-io.js, which is a host file", () => {
  withChanges({ [IMAGE_IO]: `import { exec } from "herdr";\n${imageIo(EXEMPT)}` }, () => pass(lint()));
});
