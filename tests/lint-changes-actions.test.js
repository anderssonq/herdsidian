// Lint and docs of the Changes actions (AC40): the real tree passes lint, the three new pure files stay pure, the Trash
// command is named in one file, and the README and RECIPE disclosures name the writes.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const repo = new URL("..", import.meta.url).pathname;
const dirs = [];
let shared = null;

// One throwaway copy of the repo for every case; the real tree is never touched.
const copyRepo = () => {
  if (shared) return shared;
  shared = mkdtempSync(join(tmpdir(), "herdsidian-lint-actions-"));
  dirs.push(shared);
  cpSync(repo, shared, { recursive: true, filter: (src) => !/(^|\/)(\.git|node_modules)$/.test(src) });
  return shared;
};

const lint = (cwd) => {
  const r = spawnSync(process.execPath, ["scripts/lint.js"], { cwd, encoding: "utf8" });
  return { code: r.status, stderr: r.stderr };
};

// Run `fn` with `rel` of the copy set to `content`, then put the file back as it was (or remove it).
const withFile = (rel, content, fn) => {
  const path = join(copyRepo(), rel);
  const had = existsSync(path);
  const original = had ? readFileSync(path, "utf8") : null;
  writeFileSync(path, content);
  try { return fn(); }
  finally { if (had) writeFileSync(path, original); else rmSync(path, { force: true }); }
};

after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const herdsidian = join(repo, "mods/herdsidian");
const sources = (dir) => readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(".js")).map((f) => ({ file: f, text: readFileSync(join(dir, f), "utf8") }));

test("AC40 the real tree passes lint", () => {
  const r = lint(repo);
  assert.equal(r.code, 0, r.stderr);
});

// One lint run per file: line 1 imports herdr, line 2 gpui-kit, line 3 gpui-base, and each line must be named.
const SPECS = ["herdr", "gpui-kit", "gpui-base"];
for (const name of ["changes-actions", "changes-gate", "git-lock"]) {
  test(`AC40 lint fails when mods/herdsidian/${name}.js imports herdr, gpui-kit or gpui-base`, () => {
    const source = SPECS.map((spec, i) => `import { x${i} } from "${spec}";`).join("\n") + "\nexport const probe = [x0, x1, x2];\n";
    withFile(`mods/herdsidian/${name}.js`, source, () => {
      const r = lint(copyRepo());
      assert.equal(r.code, 1, r.stderr);
      SPECS.forEach((spec, i) => {
        assert.match(r.stderr, new RegExp(`mods/herdsidian/${name}\\.js: line ${i + 1}: pure file must not import herdr`), spec);
      });
    });
  });
}

test("AC40 control: a file that is not pure may import gpui-kit (the new pure set is the three names, not every file)", () => {
  withFile("mods/herdsidian/changes-actions-view.js", 'import { x } from "gpui-kit";\nexport const probe = x;\n', () => {
    const r = lint(copyRepo());
    assert.doesNotMatch(r.stderr, /changes-actions-view\.js: line \d+: pure file/);
  });
});

// ---- the Trash command is named in one file

test("AC18 control: vault-io.js names /usr/bin/trash", () => {
  assert.ok(readFileSync(join(herdsidian, "vault-io.js"), "utf8").includes("/usr/bin/trash"));
});

test("AC18 no file of mods/herdsidian except vault-io.js names /usr/bin/trash", () => {
  const naming = sources(herdsidian).filter((s) => s.text.includes("/usr/bin/trash")).map((s) => s.file);
  assert.deepEqual(naming, ["vault-io.js"]);
});

// ---- README and RECIPE disclosures (AC40)

// The text from a heading line to the next heading of the same level.
const sectionOf = (text, heading) => {
  const start = text.indexOf(`\n${heading}\n`);
  assert.ok(start >= 0, `a "${heading}" heading`);
  const rest = text.slice(start + heading.length + 2);
  const end = rest.search(/\n## /);
  return end < 0 ? rest : rest.slice(0, end);
};
// The bullets of RECIPE that start "- Disclosure: `herdsidian` " (not herdsidian-status and the others).
const herdsidianDisclosures = (text) => {
  const bullets = text.split(/\n(?=- )/).filter((b) => b.startsWith("- Disclosure: `herdsidian` "));
  assert.ok(bullets.length >= 1, "a herdsidian disclosure bullet");
  return bullets.join("\n");
};

const NAMES = [["Stage", /\bStage\b/], ["Unstage", /\bUnstage\b/], ["Discard", /\bDiscard\b/], ["the index", /\bindex\b/], ["the work tree", /\bwork tree\b/], ["the Trash", /\bTrash\b/]];
const missing = (text) => NAMES.filter(([, re]) => !re.test(text)).map(([name]) => name);

test("AC40 control: a text that names all six passes the check", () => {
  assert.deepEqual(missing("Stage, Unstage and Discard write to the index and the work tree; files go to the Trash."), []);
  assert.deepEqual(missing("Stage only"), ["Unstage", "Discard", "the index", "the work tree", "the Trash"]);
});

test("AC40 README 'What it runs and stores' names Stage, Unstage, Discard, the index, the work tree and the Trash", () => {
  const text = sectionOf(readFileSync(join(repo, "README.md"), "utf8"), "## What it runs and stores");
  assert.deepEqual(missing(text), []);
});

test("AC40 RECIPE's herdsidian disclosure names Stage, Unstage, Discard, the index, the work tree and the Trash", () => {
  const text = herdsidianDisclosures(readFileSync(join(repo, "RECIPE.md"), "utf8"));
  assert.deepEqual(missing(text), []);
});
