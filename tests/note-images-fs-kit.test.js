// T0b acceptance: the disk kit's guarded delete. Each refused shape throws and leaves its file; its control, the
// one accepted shape /bin/rm -f -- <abs> on a file under root, deletes it. Also: a link inside root goes as a link,
// importing the kit creates nothing, and tree() of an untouched folder does not change.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { world, tree, png } from "./support/images-fs-kit.js";

const run = promisify(execFile);
const KIT = new URL("./support/images-fs-kit.js", import.meta.url).href;
let w = null, far = null;

afterEach(() => {
  w?.cleanup(); w = null;
  if (far) rmSync(far, { recursive: true, force: true });
  far = null;
});

const there = (p) => { try { lstatSync(p); return true; } catch { return false; } };

// A fresh world with one victim file under root.
function setup() {
  w = world();
  return w.file("vault/victim.png", "keep");
}

// The control: the exact accepted shape on a file under root deletes it and is recorded.
async function control() {
  const p = w.file("home/control.png", "x");
  const r = await w.deps.exec("/bin/rm", ["-f", "--", p]);
  assert.equal(r.code, 0);
  assert.equal(there(p), false);
  assert.deepEqual(w.deletes.at(-1), { path: p, type: "file" });
}

// One refusal: the guard throws (not a missing program), its file stays, nothing is recorded; then the control.
async function refused(cmd, args, victim) {
  const n = w.deletes.length;
  await assert.rejects(() => w.deps.exec(cmd, args), /^Error: (rm|exec): /);
  assert.equal(readFileSync(victim, "utf8"), "keep");
  assert.equal(w.deletes.length, n);
  await control();
}

const SHAPES = [
  ["rm with no --", (v) => ["/bin/rm", ["-f", v]]],
  ["rm -r", (v) => ["/bin/rm", ["-rf", "--", v]]],
  ["rm -r as its own flag", (v) => ["/bin/rm", ["-f", "-r", "--", v]]],
  ["rm with two paths", (v) => ["/bin/rm", ["-f", "--", v, v]]],
  ["rm with a relative path", () => ["/bin/rm", ["-f", "--", "vault/victim.png"]]],
  ["rm with an unclean path", (v) => ["/bin/rm", ["-f", "--", v.replace("/vault/", "/vault/../vault/")]]],
  ["the bare rm program", (v) => ["rm", ["-f", "--", v]]],
  ["rm from another folder", (v) => ["/usr/bin/rm", ["-f", "--", v]]],
  ["unlink", (v) => ["/bin/unlink", [v]]],
  ["rmdir", (v) => ["rmdir", [v]]],
  ["srm", (v) => ["srm", [v]]],
  ["shred", (v) => ["shred", ["-u", v]]],
  ["find -delete", (v) => ["find", [v, "-delete"]]],
  ["find -exec rm", (v) => ["find", [v, "-exec", "rm", "{}", ";"]]],
  ["find -execdir rm", (v) => ["find", [v, "-execdir", "rm", "{}", ";"]]],
  ["find -ok rm", (v) => ["find", [v, "-ok", "rm", "{}", ";"]]],
  ["env rm", (v) => ["/usr/bin/env", ["rm", "-f", v]]],
  ["xargs rm", (v) => ["xargs", ["rm", "-f", v]]],
  ["xargs srm", (v) => ["xargs", ["srm", v]]],
  ["sh -c rm", (v) => ["sh", ["-c", "rm -f \"$1\"", "x", v]]],
  ["sh -c r\"m\"", (v) => ["sh", ["-c", "r\"m\" -f \"$1\"", "x", v]]],
  ["sh -c r'm'", (v) => ["sh", ["-c", "r'm' -f \"$1\"", "x", v]]],
  ["sh -c \\rm", (v) => ["sh", ["-c", "\\rm -f \"$1\"", "x", v]]],
  ["sh -c \"r\"m", (v) => ["sh", ["-c", "\"r\"m -f \"$1\"", "x", v]]],
  ["bash -c rm", (v) => ["bash", ["-c", "rm -f \"$1\"", "x", v]]],
  ["zsh -c rm", (v) => ["zsh", ["-c", "rm -f \"$1\"", "x", v]]],
  ["dash -c r\"m\"", (v) => ["dash", ["-c", "r\"m\" -f \"$1\"", "x", v]]],
  ["ksh -c rm", (v) => ["ksh", ["-c", "rm -f \"$1\"", "x", v]]],
  ["fish -c rm", (v) => ["fish", ["-c", "rm -f $argv[1]", v]]],
  ["sh -c unlink", (v) => ["/bin/sh", ["-c", "unlink \"$1\"", "x", v]]],
];

for (const [label, make] of SHAPES) {
  test(`the guard refuses ${label}, and the exact shape deletes`, async () => {
    const victim = setup();
    const [cmd, args] = make(victim);
    await refused(cmd, args, victim);
  });
}

test("the guard refuses a path outside the root, and the exact shape deletes", async () => {
  setup();
  far = realpathSync(mkdtempSync(join(tmpdir(), "herdsidian-far-")));
  const outside = join(far, "keep.png");
  writeFileSync(outside, "keep");
  await refused("/bin/rm", ["-f", "--", outside], outside);
});

test("the guard refuses the root itself, and the exact shape deletes", async () => {
  const victim = setup();
  await refused("/bin/rm", ["-f", "--", w.root], victim);
});

test("the guard refuses a path that leaves the root through a folder link, and the exact shape deletes", async () => {
  setup();
  far = realpathSync(mkdtempSync(join(tmpdir(), "herdsidian-far-")));
  const outside = join(far, "keep.png");
  writeFileSync(outside, "keep");
  w.dirLink("vault/out", far);
  await refused("/bin/rm", ["-f", "--", join(w.vault, "out", "keep.png")], outside);
});

test("the guard refuses a link whose target is outside the root, and the exact shape deletes", async () => {
  setup();
  far = realpathSync(mkdtempSync(join(tmpdir(), "herdsidian-far-")));
  const outside = join(far, "keep.png");
  writeFileSync(outside, "keep");
  const link = w.link("home/bad.png", outside);
  await refused("/bin/rm", ["-f", "--", link], outside);
  assert.equal(there(link), true);
});

test("the guard refuses a dangling link that points outside the root, and the exact shape deletes", async () => {
  const victim = setup();
  far = realpathSync(mkdtempSync(join(tmpdir(), "herdsidian-far-")));
  const link = w.link("home/dangling.png", join(far, "none.png"));
  await refused("/bin/rm", ["-f", "--", link], victim);
  assert.equal(there(link), true);
});

test("a shell script with no delete runs", async () => {
  setup();
  const r = await w.deps.exec("sh", ["-c", "printf %s \"$1\"", "x", "transform"]);
  assert.deepEqual([r.code, r.stdout], [0, "transform"]);
});

test("a link under the root is removed as a link and its target is unchanged", async () => {
  setup();
  const target = w.file("vault/target.png", png(3, 2));
  const bytes = readFileSync(target);
  const link = w.link("home/herdsidian-cache/images/hs-link.png", target);
  const r = await w.deps.exec("/bin/rm", ["-f", "--", link]);
  assert.equal(r.code, 0);
  assert.equal(there(link), false);
  assert.deepEqual(readFileSync(target), bytes);
  assert.deepEqual(w.deletes.at(-1), { path: link, type: "link" });
});

// The child gets its own empty temp folder, so other test files making worlds at the same time do not count.
test("importing the kit creates nothing", async () => {
  far = realpathSync(mkdtempSync(join(tmpdir(), "herdsidian-import-")));
  const script = `await import(${JSON.stringify(KIT)}); process.stdout.write((await import("node:os")).tmpdir());`;
  const { stdout } = await run(process.execPath, ["--input-type=module", "-e", script], { env: { ...process.env, TMPDIR: far } });
  assert.match(stdout, /herdsidian-import-/);
  assert.deepEqual(readdirSync(far), []);
});

test("tree() of an untouched folder is deep-equal before and after", async () => {
  setup();
  w.file("vault/a/b.png", png(4, 4));
  w.link("vault/a/l.png", "b.png");
  w.dirLink("vault/d", join(w.vault, "a"));
  const before = tree(w.vault);
  await w.deps.exec("sh", ["-c", "ls -la \"$1\" >/dev/null", "x", w.vault]);
  assert.ok(Object.keys(before).length >= 4);
  assert.deepEqual(tree(w.vault), before);
});

test("cleanup removes the world", () => {
  const made = world();
  const root = made.root;
  made.cleanup();
  assert.equal(existsSync(root), false);
});
