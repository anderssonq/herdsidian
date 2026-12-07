// Lint and the status assets: the six shape files of lib/status/ are copied into the mods that draw a mark,
// a mod that calls statusMark( or needsPill( carries all six, the two header-dots.svg are equal, and the two
// ring/ folders are equal. Every case lints a throwaway copy of the repo; the real tree is never touched.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const repo = new URL("..", import.meta.url).pathname;
const dirs = [];
let shared = null;

const SHAPES = ["working", "blocked", "blocked-mark", "done", "idle", "unknown"].map((n) => `${n}.svg`);
// The 7 mods that draw a mark (plan P9).
const DRAWING_MODS = ["herdsidian-tabs", "guide-agents", "guide-spaces", "herdsidian-pane", "herdsidian", "herdsidian-toast", "herdsidian-status"];
// A mod that does not draw one: calling statusMark( or needsPill( there needs the six files it does not have.
const OTHER_MOD = "herdsidian-chrome";
const DRIFT = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0"/></svg>\n';

const copyRepo = () => {
  if (shared) return shared;
  shared = mkdtempSync(join(tmpdir(), "herdsidian-lint-status-"));
  dirs.push(shared);
  cpSync(repo, shared, { recursive: true, filter: (src) => !/(^|\/)(\.git|\.claude|node_modules)$/.test(src) });
  return shared;
};

const lint = (cwd) => {
  const r = spawnSync(process.execPath, ["scripts/lint.js"], { cwd, encoding: "utf8" });
  return { code: r.status, stderr: r.stderr };
};

// Run `fn` after `edit(root)`, then put every path `edit` touched back as it was.
const withEdits = (paths, edit, fn) => {
  const root = copyRepo();
  const saved = paths.map((rel) => {
    const path = join(root, rel);
    return { path, text: existsSync(path) ? readFileSync(path, "utf8") : null };
  });
  const dirsBefore = new Set(paths.map((rel) => dirname(join(root, rel))).filter((d) => existsSync(d)));
  try { edit(root); return fn(root); }
  finally {
    for (const { path, text } of saved) {
      if (text === null) rmSync(path, { force: true });
      else { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); }
    }
    for (const d of new Set(paths.map((rel) => dirname(join(root, rel))))) {
      if (!dirsBefore.has(d)) rmSync(d, { recursive: true, force: true });
    }
  }
};

const put = (root, rel, text) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};

after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const callProbe = "\nexport const probeMark = () => statusMark(null, \"idle\", 12, \"tabs\", \"probe\");\n";
const needsProbe = "\nexport const probePill = () => needsPill(null, null, null, \"probe\");\n";

// ---- plain file checks (no lint run)
test("the clean tree has the six shape files in lib/status/ and in each of the 7 mods that draw a mark", () => {
  const missing = [];
  for (const file of SHAPES) {
    if (!existsSync(join(repo, "lib/status", file))) missing.push(`lib/status/${file}`);
    for (const mod of DRAWING_MODS) if (!existsSync(join(repo, "mods", mod, "status", file))) missing.push(`mods/${mod}/status/${file}`);
  }
  assert.deepEqual(missing, []);
});

test("the two ring/ folders of the clean tree list the same 21 files", () => {
  const list = (dir) => (existsSync(join(repo, dir)) ? readdirSync(join(repo, dir)).sort() : []);
  assert.equal(list("mods/herdsidian-status/ring").length, 21);
  assert.deepEqual(list("mods/herdsidian-status/ring"), list("mods/guide-agents/ring"));
});

// ---- lint runs: three, each over a copy with many cases applied at once; every case has its own assertion
test("lint run 1: the clean copy passes", () => {
  const r = lint(copyRepo());
  assert.equal(r.code, 0, r.stderr);
});

test("lint run 2: every drift of a copied asset is reported, each by its path", () => {
  const driftOf = [];
  for (const mod of DRAWING_MODS) for (const file of SHAPES) driftOf.push(`mods/${mod}/status/${file}`);
  const oneByte = "mods/herdsidian-tabs/status/done.svg"; // lib/status/done.svg plus one byte
  const chromeDots = "mods/herdsidian-chrome/header-dots.svg";
  const changed = "mods/guide-agents/ring/ring-050.svg", extra = "mods/herdsidian-status/ring/ring-999.svg", missing = "mods/herdsidian-status/ring/ring-000.svg";
  const libDone = join(repo, "lib/status/done.svg");
  const touched = [...driftOf, chromeDots, changed, extra, missing];
  withEdits(touched, (root) => {
    for (const rel of driftOf) put(root, rel, rel === oneByte ? (existsSync(libDone) ? readFileSync(libDone, "utf8") : DRIFT) + "\n" : DRIFT);
    put(root, chromeDots, readFileSync(join(root, chromeDots), "utf8") + "<!-- drift -->\n");
    put(root, changed, (existsSync(join(root, changed)) ? readFileSync(join(root, changed), "utf8") : "") + "<!-- drift -->\n");
    put(root, extra, DRIFT);
    rmSync(join(root, missing), { force: true });
  }, () => {
    const r = lint(copyRepo());
    assert.equal(r.code, 1, r.stderr);
    const unnamed = [];
    for (const rel of driftOf) if (!r.stderr.includes(rel)) unnamed.push(`${rel} (${rel === oneByte ? "one byte more than lib/status" : "differs from lib/status"})`);
    if (!r.stderr.includes("header-dots.svg")) unnamed.push("header-dots.svg (the two differ)");
    for (const [rel, what] of [[changed, "ring: a changed file"], [extra, "ring: an extra file"], [missing, "ring: a missing file"]]) {
      if (!r.stderr.includes(rel.split("/").pop())) unnamed.push(`${rel} (${what})`);
    }
    assert.deepEqual(unnamed, [], `lint did not name these cases:\n${r.stderr}`);
  });
});

test("lint run 3: a mod that calls statusMark( or needsPill( without its six files is reported, each by mod and file", () => {
  const lacking = SHAPES.map((file, i) => ({ mod: DRAWING_MODS[i], file }));
  const bare = [{ mod: OTHER_MOD, call: callProbe, what: "calls statusMark( with no files" }];
  const PROBE = "mods/zz-probe/main.js"; // a throwaway mod that calls only needsPill( and has no status files
  const touched = [PROBE];
  for (const { mod, file } of lacking) touched.push(`mods/${mod}/main.js`, `mods/${mod}/status/${file}`);
  for (const { mod } of bare) touched.push(`mods/${mod}/main.js`, ...SHAPES.map((f) => `mods/${mod}/status/${f}`));
  withEdits(touched, (root) => {
    for (const { mod, file } of lacking) {
      put(root, `mods/${mod}/main.js`, readFileSync(join(root, `mods/${mod}/main.js`), "utf8") + callProbe);
      rmSync(join(root, `mods/${mod}/status/${file}`), { force: true });
    }
    for (const { mod, call } of bare) {
      put(root, `mods/${mod}/main.js`, readFileSync(join(root, `mods/${mod}/main.js`), "utf8") + call);
      for (const f of SHAPES) rmSync(join(root, `mods/${mod}/status/${f}`), { force: true });
    }
    put(root, PROBE, "export default class Probe {}\n" + needsProbe);
  }, () => {
    const r = lint(copyRepo());
    assert.equal(r.code, 1, r.stderr);
    const lines = r.stderr.split("\n");
    const unnamed = [];
    for (const { mod, file } of lacking) {
      if (!lines.some((l) => l.includes(`mods/${mod}`) && l.includes(file))) unnamed.push(`mods/${mod} lacks ${file} (statusMark( caller)`);
    }
    for (const { mod, what } of bare) if (!lines.some((l) => l.includes(`mods/${mod}`) && SHAPES.some((f) => l.includes(f)))) unnamed.push(`mods/${mod} ${what}`);
    if (!lines.some((l) => l.includes("mods/zz-probe") && SHAPES.some((f) => l.includes(f)))) unnamed.push("mods/zz-probe calls needsPill( only, with no files");
    assert.deepEqual(unnamed, [], `lint did not name these cases:\n${r.stderr}`);
  });
});
