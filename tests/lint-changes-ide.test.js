// Lint and docs of the Changes side-by-side view (AC23, version 1.8.0): the real tree passes lint, the new pure file stays
// pure, the tab reads the layout but never writes it, and the changelog, RELEASES and README carry the release.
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

// One throwaway copy of the repo for every case; the real tree is never touched.
const copyRepo = () => {
  if (shared) return shared;
  shared = mkdtempSync(join(tmpdir(), "herdsidian-lint-ide-"));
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

const real = (rel) => readFileSync(join(repo, rel), "utf8");

// ---- lint

test("AC23 the real tree passes lint", () => {
  const r = lint(repo);
  assert.equal(r.code, 0, r.stderr);
});

// Line 1 imports herdr, line 2 gpui-kit, line 3 gpui-base, and each line must be named.
const SPECS = ["herdr", "gpui-kit", "gpui-base"];
test("AC23 lint fails when mods/herdsidian/changes-ide.js imports herdr, gpui-kit or gpui-base", () => {
  const source = SPECS.map((spec, i) => `import { x${i} } from "${spec}";`).join("\n") + "\nexport const probe = [x0, x1, x2];\n";
  withFile("mods/herdsidian/changes-ide.js", source, () => {
    const r = lint(copyRepo());
    assert.equal(r.code, 1, r.stderr);
    SPECS.forEach((spec, i) => {
      assert.match(r.stderr, new RegExp(`mods/herdsidian/changes-ide\\.js: line ${i + 1}: pure file must not import herdr`), spec);
    });
  });
});

test("AC23 control: changes-ide-view.js is a view file and may import gpui-kit (the pure set is changes-ide only)", () => {
  withFile("mods/herdsidian/changes-ide-view.js", 'import { x } from "gpui-kit";\nexport const probe = x;\n', () => {
    const r = lint(copyRepo());
    assert.doesNotMatch(r.stderr, /changes-ide-view\.js: line \d+: pure file/);
  });
});

// ---- the tab reads the layout and never writes it (plan Decision 2)

// The code of a file with the comments taken out, so a comment that names a store is not a write.
const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").map((l) => l.replace(/(^|\s)\/\/.*$/, "$1")).join("\n");

// What in `text` writes the layout or the full-width store. Empty when nothing does.
const layoutWrites = (text) => {
  const src = code(text), found = [];
  for (const m of src.matchAll(/setShared\(\s*([^,)]*)/g)) {
    if (/SIDEBAR_FULL_STORE|sidebar-full/.test(m[1])) found.push(`setShared(${m[1].trim()})`);
  }
  // The store may only be read: with the import lines out, every use of the constant sits directly in `shared(...)`.
  const body = src.replace(/import\s*\{[^}]*\}\s*from\s*["'][^"']+["'];?/g, "");
  for (const m of body.matchAll(/SIDEBAR_FULL_STORE/g)) {
    if (!/\bshared\(\s*$/.test(body.slice(0, m.index))) found.push("SIDEBAR_FULL_STORE used outside shared()");
  }
  if (/sidebar-full/.test(src.replace(/shared\(\s*["'`]herdsidian\.sidebar-full["'`]\s*\)/g, ""))) found.push('the "sidebar-full" key outside a read');
  // A layout command: a "layout.<name>" string, or run / nextCommand imported from herdr.
  for (const m of src.matchAll(/["'`]layout\.[\w-]+/g)) found.push(`layout command ${m[0].slice(1)}`);
  for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']herdr["']/g)) {
    for (const name of m[1].split(",").map((s) => s.trim().split(/\s+as\s+/)[0])) if (name === "run" || name === "nextCommand") found.push(`imports ${name} from herdr`);
  }
  return found;
};

const VIEW = "mods/herdsidian/changes-view.js";

test("AC23 control: the check names a planted store write, a planted layout command and an imported run", () => {
  assert.ok(layoutWrites('setShared(SIDEBAR_FULL_STORE, null);').includes("setShared(SIDEBAR_FULL_STORE)"));
  assert.ok(layoutWrites('setShared("herdsidian.sidebar-full", { a: 1 });').length >= 1);
  assert.ok(layoutWrites('run("layout.resize", { id: "herdsidian", px: 300 });').length >= 1);
  assert.ok(layoutWrites('import { exec, run } from "herdr";').length >= 1);
  assert.ok(layoutWrites('const k = SIDEBAR_FULL_STORE;\nsetShared(k, null);').length >= 1);
  assert.deepEqual(layoutWrites('import { SIDEBAR_FULL_STORE } from "./sidebar.js";\nconst on = fullState(layout(), shared(SIDEBAR_FULL_STORE)).on;\nsetShared(CHANGES_KEY, { count: 1 });\n// setShared(SIDEBAR_FULL_STORE, null)\n'), []);
});

test("AC23 changes-view.js writes neither the layout nor the full-width store", () => {
  assert.deepEqual(layoutWrites(real(VIEW)), []);
});

// Proof that the check can fail on the real file: the same file with one write planted in a copy of the repo.
for (const [name, plant] of [
  ["a setShared of the full-width store", '\nsetShared(SIDEBAR_FULL_STORE, null);\n'],
  ["a setShared of the full-width key as a string", '\nsetShared("herdsidian.sidebar-full", null);\n'],
  ["a layout command", '\nconst probe = "layout.resize";\n'],
]) {
  test(`AC23 the check fails on changes-view.js with ${name} planted`, () => {
    withFile(VIEW, real(VIEW) + plant, () => {
      assert.notDeepEqual(layoutWrites(readFileSync(join(copyRepo(), VIEW), "utf8")), []);
    });
  });
}

// ---- the release (AC23, plan Decision 8)

test("AC23 RELEASES has 1.8.0 right before 1.7.0", () => {
  const i = RELEASES.indexOf("1.8.0");
  assert.ok(i >= 0, "1.8.0 is in RELEASES");
  assert.equal(RELEASES[i + 1], "1.7.0");
});

test("AC23 the copies of release.js name 1.8.0 right before 1.7.0 in their list", () => {
  for (const rel of ["mods/herdsidian/release.js", "mods/herdsidian-tabs/release.js"]) {
    assert.match(real(rel), /"1\.8\.0",\s*"1\.7\.0"/, rel);
  }
});

const SENTENCE = "**Changes side by side in full width.** In full width the Changes tab keeps the file list on the left and shows the diff on the right.";

// The lines of the `### New` part of the `## version` section.
const newItems = (text, version) => {
  const section = text.split(/^## /m).find((s) => s.startsWith(version));
  assert.ok(section, `a ${version} section`);
  const news = section.split(/^### /m).find((s) => s.startsWith("New"));
  assert.ok(news, `a "### New" under ${version}`);
  return news.split("\n").filter((l) => l.startsWith("- "));
};

test("AC23 the real 1.8.0 section has one item under New, with the spec's sentence", () => {
  assert.deepEqual(newItems(real("CHANGELOG.md"), "1.8.0"), [`- ${SENTENCE}`]);
});

test("AC23 the 1.8.0 heading is right before the 1.7.0 one, and the bundled copy has the same text", () => {
  const text = real("CHANGELOG.md");
  const versions = text.split("\n").filter((l) => l.startsWith("## ")).map((l) => l.slice(3).split(" ")[0]);
  const i = versions.indexOf("1.8.0");
  assert.ok(i >= 0, "a 1.8.0 heading");
  assert.equal(versions[i + 1], "1.7.0");
  assert.equal(real("mods/herdsidian/CHANGELOG.md"), text);
});

// ---- README

// The bullet of the features list that starts with `**name.**`: its text up to the next bullet.
const bulletAfter = (text, name) => {
  const bullets = text.split(/\n(?=- )/);
  const i = bullets.findIndex((b) => b.startsWith(`- **${name}.**`));
  assert.ok(i >= 0, `a "${name}" bullet`);
  return bullets[i + 1].replace(/\s+/g, " ");
};

test("AC23 the README features list has a bullet right after Changes diff that names the side-by-side view", () => {
  const bullet = bulletAfter(real("README.md"), "Changes diff");
  assert.match(bullet, /side by side/i);
  assert.ok(bullet.includes("keeps the file list on the left and shows the diff on the right"), bullet);
  assert.ok(bullet.includes("Click a file to change the diff; `[` and `]` move through the list"), bullet);
});

test("AC23 the README keys table row of Esc says it closes the diff in full width", () => {
  const row = real("README.md").split("\n").find((l) => l.startsWith("| `[` / `]` / `s` / `Esc`"));
  assert.ok(row, "the Esc row");
  assert.ok(row.includes("in full width: closes the diff"), row);
});
