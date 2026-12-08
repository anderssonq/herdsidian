// The HEAD side of Changes images on a real shell, real git and temp folders (plan Decisions 3 and 4, AC8,
// critical: access and data). ensureBlob writes only the committed bytes of a blob, proves a hit by its content,
// makes nothing before the size and type checks pass, refuses every link or folder in the cache's way and never
// leaves a temp file. treeArgs is run on real git, and the work-tree side runs the Notes steps on a repo root.
import "./support/mod-stubs.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { world, png, tree } from "./support/images-fs-kit.js";

const io = await import("../mods/herdsidian/image-io.js");
const res = await import("../mods/herdsidian/image-resolve.js");
// The new module may be missing before the code lands: each test then fails on the export it needs.
const model = await import("../mods/herdsidian/changes-images.js").catch(() => ({}));

function need(mod, name, file) {
  assert.equal(typeof mod[name], "function", `${file} exports ${name}`);
  return mod[name];
}
const ensureBlob = (...args) => need(io, "ensureBlob", "image-io.js")(...args);
const M = (name) => need(model, name, "changes-images.js");

// No user or system config and no inherited repo for any git this process starts, the product's included
// (tests/git-repo.test.js convention): every inherited GIT_* key is dropped first.
for (const key of Object.keys(process.env)) if (key.startsWith("GIT_")) delete process.env[key];
process.env.GIT_CONFIG_GLOBAL = "/dev/null";
process.env.GIT_CONFIG_NOSYSTEM = "1";

// Test setup runs git directly (never through the product); no hook, signing or background work gets in the way.
const GIT = execFileSync("/bin/sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
const SETUP = [
  "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", "-c", "core.hooksPath=/dev/null",
  "-c", "core.fsmonitor=false", "-c", "maintenance.auto=false", "-c", "gc.auto=0",
];
const git = (repo, ...args) => execFileSync(GIT, [...SETUP, "-C", repo, ...args], { encoding: "utf8" });
const gitIn = (repo, input, ...args) => execFileSync(GIT, [...SETUP, "-C", repo, ...args], { encoding: "utf8", input });

// Whether this git can make a sha256 repo; probed once in its own temp folder.
const SHA256 = (() => {
  const dir = mkdtempSync(join(tmpdir(), "herdsidian-sha256-"));
  try {
    execFileSync(GIT, ["init", "-q", "--object-format=sha256", dir], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
})();

const worlds = [];
afterEach(() => { while (worlds.length) worlds.pop().cleanup(); });

// A world whose vault folder is a git repo, with every exec recorded (and every call the kit refused).
function make({ format } = {}) {
  const w = world();
  worlds.push(w);
  const inner = w.deps.exec;
  w.calls = [];
  w.refused = [];
  w.deps.exec = async (cmd, args = [], opts = {}) => {
    w.calls.push([cmd, [...args]]);
    try { return await inner(cmd, args, opts); } catch (e) { w.refused.push([cmd, [...args], String(e?.message ?? e)]); throw e; }
  };
  w.repo = w.vault;
  git(w.repo, "init", "-q", ...(format ? [`--object-format=${format}`] : []));
  w.rel = (rel, bytes) => w.file(join("vault", rel), bytes);
  w.commit = () => { git(w.repo, "add", "-A"); git(w.repo, "commit", "-q", "-m", "c"); };
  w.blob = (rel) => git(w.repo, "rev-parse", `HEAD:${rel}`).trim();
  return w;
}

const noRefusal = (w) => assert.deepEqual(w.refused, [], "the kit refused no call");
const typeOf = (p) => {
  try { const s = lstatSync(p); return s.isSymbolicLink() ? "link" : s.isFile() ? "file" : s.isDirectory() ? "dir" : "other"; } catch { return "missing"; }
};
const entries = (dir) => (typeOf(dir) === "dir" ? readdirSync(dir).sort() : []);
const nameOf = (oid, ext = "png") => `hs-${oid.slice(0, 16)}.${ext}`;
const headHex = (bytes) => bytes.subarray(0, 4096).toString("hex");
const setUsed = (path, secondsAgo) => { const t = Math.floor(Date.now() / 1000) - secondsAgo; utimesSync(path, t, t); };
// No temp file anywhere in the world, whatever path the code took.
const noPart = (w) => assert.deepEqual(Object.keys(tree(w.root) ?? {}).filter((rel) => rel.endsWith(".part")), [], "no .part file left");
const nothingMade = (w) => assert.equal(typeOf(join(w.home, "herdsidian-cache")), "missing", "no cache folder was made");

const IMG = () => png(1234, 777);
const SECRET = () => png(31, 17);

// A repo with a.png committed; the work tree then moves on, so only the HEAD bytes can be the blob's.
function committed() {
  const w = make();
  const bytes = IMG();
  w.rel("a.png", bytes);
  w.commit();
  writeFileSync(join(w.repo, "a.png"), png(10, 10));
  const oid = w.blob("a.png");
  return { w, bytes, oid, name: nameOf(oid), file: join(w.cache, nameOf(oid)) };
}

// ---- the blob in the cache ----

test("ensureBlob writes the committed bytes under the cache name and nothing else, and the repo is unchanged", async () => {
  const { w, bytes, oid, name, file } = committed();
  const repoBefore = tree(w.repo), outsideBefore = tree(w.outside);
  const r = await ensureBlob({ root: w.repo, oid, name }, w.deps);
  assert.deepEqual(r, { ok: true, copied: true, hex: headHex(bytes), size: bytes.length });
  assert.equal(typeOf(file), "file");
  assert.deepEqual(readFileSync(file), bytes, "the HEAD bytes, not the work tree's");
  assert.deepEqual(entries(w.cache), [name], "only the cache file");
  assert.deepEqual(Object.keys(tree(w.home)), ["herdsidian-cache", join("herdsidian-cache", "images"), join("herdsidian-cache", "images", name)]);
  assert.deepEqual(tree(w.repo), repoBefore, "git wrote nothing in the repo");
  assert.deepEqual(tree(w.outside), outsideBefore);
  assert.deepEqual(w.deletes, []);
  noRefusal(w);
});

test("ensureBlob: a second call is a hit, writes nothing and marks the copy as used", async () => {
  const { w, bytes, oid, name, file } = committed();
  assert.equal((await ensureBlob({ root: w.repo, oid, name }, w.deps)).copied, true);
  setUsed(file, 3600);
  const ino = statSync(file).ino, before = statSync(file).mtimeMs;
  const r = await ensureBlob({ root: w.repo, oid, name }, w.deps);
  assert.deepEqual(r, { ok: true, copied: false, hex: headHex(bytes), size: bytes.length });
  assert.equal(statSync(file).ino, ino, "the same inode");
  assert.ok(statSync(file).mtimeMs > before, "its mtime moves forward");
  assert.deepEqual(readFileSync(file), bytes);
  assert.deepEqual(entries(w.cache), [name]);
  assert.deepEqual(w.deletes, []);
  noPart(w);
  noRefusal(w);
});

test("ensureBlob: a planted same-size file at the cache name is replaced, not served", async () => {
  const { w, bytes, oid, name, file } = committed();
  mkdirSync(w.cache, { recursive: true });
  writeFileSync(file, Buffer.alloc(bytes.length, 0x41));
  const r = await ensureBlob({ root: w.repo, oid, name }, w.deps);
  assert.deepEqual(r, { ok: true, copied: true, hex: headHex(bytes), size: bytes.length });
  assert.deepEqual(readFileSync(file), bytes, "the cache file now holds the blob");
  assert.deepEqual(entries(w.cache), [name]);
  noPart(w);
  noRefusal(w);
});

test("ensureBlob control: a planted file with the blob's exact bytes is a hit (the content is the proof)", async () => {
  const { w, bytes, oid, name, file } = committed();
  mkdirSync(w.cache, { recursive: true });
  writeFileSync(file, bytes);
  const r = await ensureBlob({ root: w.repo, oid, name }, w.deps);
  assert.deepEqual(r, { ok: true, copied: false, hex: headHex(bytes), size: bytes.length });
  noRefusal(w);
});

test("ensureBlob: a hard link at the cache name to a same-size outside file is replaced, never written in place", async () => {
  const { w, bytes, oid, name, file } = committed();
  const other = Buffer.alloc(bytes.length, 0x43);
  const victim = w.file("outside/victim.bin", other);
  mkdirSync(w.cache, { recursive: true });
  linkSync(victim, file);
  assert.equal(statSync(file).ino, statSync(victim).ino, "setup: one inode");
  const r = await ensureBlob({ root: w.repo, oid, name }, w.deps);
  assert.deepEqual(r, { ok: true, copied: true, hex: headHex(bytes), size: bytes.length });
  assert.deepEqual(readFileSync(file), bytes, "the cache name holds the blob");
  assert.deepEqual(readFileSync(victim), other, "the victim keeps its bytes");
  assert.notEqual(statSync(file).ino, statSync(victim).ino, "the cache name is a new file");
  noPart(w);
  noRefusal(w);
});

// The repo's own clean filter and eol attribute: set after the commit, so only a filtered hash-object runs them.
function filtered() {
  const w = make();
  const png1 = IMG();
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">\n<rect width="1" height="1"/>\n</svg>\n');
  w.rel(".gitattributes", "*.png filter=x\n*.svg text eol=crlf\n");
  w.rel("a.png", png1);
  w.rel("a.svg", svg);
  w.commit();
  const mark = join(w.root, "filter-ran");
  const clean = w.file("filter/clean.sh", `#!/bin/sh\necho x >> '${mark}'\ncat\n`);
  chmodSync(clean, 0o755);
  git(w.repo, "config", "filter.x.clean", clean);
  return { w, png: png1, svg, mark };
}

test("ensureBlob: hash-object runs with no filters: a repo's clean filter never runs on a copy or a hit", async () => {
  const { w, png: bytes, mark } = filtered();
  const oid = w.blob("a.png"), name = nameOf(oid), file = join(w.cache, name);
  const first = await ensureBlob({ root: w.repo, oid, name }, w.deps);
  assert.deepEqual(first, { ok: true, copied: true, hex: headHex(bytes), size: bytes.length });
  const again = await ensureBlob({ root: w.repo, oid, name }, w.deps);
  assert.deepEqual(again, { ok: true, copied: false, hex: headHex(bytes), size: bytes.length });
  assert.deepEqual(readFileSync(file), bytes);
  assert.equal(typeOf(mark), "missing", "the clean filter never ran");
  noRefusal(w);
});

test("ensureBlob: hash-object runs with no filters: a CRLF variant of an LF SVG blob is replaced, not served", async () => {
  const { w, svg } = filtered();
  const oid = w.blob("a.svg"), name = nameOf(oid, "svg"), file = join(w.cache, name);
  assert.deepEqual(Buffer.from(git(w.repo, "cat-file", "blob", oid), "utf8"), svg, "setup: the blob is LF");
  mkdirSync(w.cache, { recursive: true });
  writeFileSync(file, svg.toString("utf8").replace(/\n/g, "\r\n"));
  const r = await ensureBlob({ root: w.repo, oid, name }, w.deps);
  assert.deepEqual(r, { ok: true, copied: true, hex: headHex(svg), size: svg.length });
  assert.deepEqual(readFileSync(file), svg, "the cache holds the LF blob");
  noPart(w);
  noRefusal(w);
});

test("ensureBlob: a repo root with a space, quotes and $(...) and an app home with a space are only arguments", async () => {
  const w = make();
  const repo = join(w.root, `re po'$(touch MARK)"x`);
  mkdirSync(repo);
  git(repo, "init", "-q");
  const bytes = IMG();
  writeFileSync(join(repo, "a.png"), bytes);
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "c");
  const oid = git(repo, "rev-parse", "HEAD:a.png").trim(), name = nameOf(oid);
  const home = join(w.root, "ho me");
  mkdirSync(home);
  const before = new Set(Object.keys(tree(w.root)));
  const cwd = process.cwd();
  process.chdir(w.root);
  let r;
  try {
    r = await ensureBlob({ root: repo, oid, name }, { ...w.deps, appHome: () => home });
  } finally {
    process.chdir(cwd);
  }
  assert.deepEqual(r, { ok: true, copied: true, hex: headHex(bytes), size: bytes.length });
  assert.deepEqual(readFileSync(join(home, "herdsidian-cache", "images", name)), bytes);
  assert.equal(typeOf(join(w.root, "MARK")), "missing", "no command ran from the root's name");
  assert.equal(typeOf(join(cwd, "MARK")), "missing");
  const added = Object.keys(tree(w.root)).filter((rel) => !before.has(rel));
  const cacheRel = join("ho me", "herdsidian-cache");
  assert.deepEqual(added.sort(), [cacheRel, join(cacheRel, "images"), join(cacheRel, "images", name)], "nothing outside the cache");
  noRefusal(w);
});

// ---- refused before anything is made ----

test("ensureBlob: a blob over max is large and nothing is made, not even the folder; at max it is copied", async () => {
  const { w, bytes, oid, name, file } = committed();
  const homeBefore = tree(w.home);
  assert.deepEqual(await ensureBlob({ root: w.repo, oid, name, max: bytes.length - 1 }, w.deps), { ok: false, reason: "large" });
  nothingMade(w);
  assert.deepEqual(tree(w.home), homeBefore);
  const r = await ensureBlob({ root: w.repo, oid, name, max: bytes.length }, w.deps);
  assert.equal(r.ok, true, "control: exactly max is copied");
  assert.deepEqual(readFileSync(file), bytes);
  noRefusal(w);
});

test("ensureBlob: a tree id, a commit id, a tag id and a missing id are gone and nothing is made", async () => {
  const { w, bytes, oid, name } = committed();
  git(w.repo, "tag", "-a", "v1", "-m", "t");
  const ids = {
    tree: git(w.repo, "rev-parse", "HEAD^{tree}").trim(),
    commit: git(w.repo, "rev-parse", "HEAD").trim(),
    tag: git(w.repo, "rev-parse", "v1").trim(),
    missing40: "0123456789abcdef0123456789abcdef01234567",
    missing64: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  };
  for (const [label, id] of Object.entries(ids)) {
    assert.deepEqual(await ensureBlob({ root: w.repo, oid: id, name: nameOf(id) }, w.deps), { ok: false, reason: "gone" }, label);
    nothingMade(w);
  }
  assert.deepEqual(w.deletes, []);
  const r = await ensureBlob({ root: w.repo, oid, name }, w.deps);
  assert.deepEqual(r, { ok: true, copied: true, hex: headHex(bytes), size: bytes.length }, "control: the blob id");
  noRefusal(w);
});

test("ensureBlob: a root that is not a repo is gone and nothing is made", async () => {
  const { w, oid, name } = committed();
  assert.deepEqual(await ensureBlob({ root: w.outside, oid, name }, w.deps), { ok: false, reason: "gone" });
  nothingMade(w);
  noRefusal(w);
});

// ---- the cache's way: links and folders ----

test("ensureBlob: herdsidian-cache/images as a link is refused as cache and nothing is written through it", async () => {
  const { w, oid, name } = committed();
  w.file("outside/imgs/keep.txt", "keep\n");
  w.dirLink("home/herdsidian-cache/images", join(w.outside, "imgs"));
  const before = tree(w.outside);
  assert.deepEqual(await ensureBlob({ root: w.repo, oid, name }, w.deps), { ok: false, reason: "cache" });
  assert.deepEqual(tree(w.outside), before);
  assert.equal(typeOf(w.cache), "link", "the link stays");
  noPart(w);
  noRefusal(w);
});

test("ensureBlob: herdsidian-cache as a link is refused as cache and nothing is written through it", async () => {
  const { w, oid, name } = committed();
  w.file("outside/keep.txt", "keep\n");
  w.dirLink("home/herdsidian-cache", w.outside);
  const before = tree(w.outside);
  assert.deepEqual(await ensureBlob({ root: w.repo, oid, name }, w.deps), { ok: false, reason: "cache" });
  assert.deepEqual(tree(w.outside), before);
  noPart(w);
  noRefusal(w);
});

test("ensureBlob: a link at the cache name is refused as cache, stays a link, and its target is untouched", async () => {
  const { w, oid, name, file } = committed();
  const victim = w.file("outside/victim.txt", "victim\n");
  mkdirSync(w.cache, { recursive: true });
  w.link(join("home/herdsidian-cache/images", name), victim);
  const before = tree(w.outside);
  assert.deepEqual(await ensureBlob({ root: w.repo, oid, name }, w.deps), { ok: false, reason: "cache" });
  assert.equal(typeOf(file), "link");
  assert.equal(readFileSync(victim, "utf8"), "victim\n");
  assert.deepEqual(tree(w.outside), before);
  noPart(w);
  noRefusal(w);
});

test("ensureBlob: a link at the cache name to a file with the blob's exact bytes is still refused, never a hit", async () => {
  const { w, bytes, oid, name, file } = committed();
  const twin = w.file("outside/twin.png", bytes);
  mkdirSync(w.cache, { recursive: true });
  w.link(join("home/herdsidian-cache/images", name), twin);
  assert.deepEqual(await ensureBlob({ root: w.repo, oid, name }, w.deps), { ok: false, reason: "cache" });
  assert.equal(typeOf(file), "link");
  assert.deepEqual(readFileSync(twin), bytes);
  noPart(w);
  noRefusal(w);
});

test("ensureBlob: a folder at the cache name is refused as cache and stays with its content", async () => {
  const { w, oid, name } = committed();
  w.file(join("home/herdsidian-cache/images", name, "inner.txt"), "inner\n");
  const before = tree(w.cache);
  assert.deepEqual(await ensureBlob({ root: w.repo, oid, name }, w.deps), { ok: false, reason: "cache" });
  assert.deepEqual(tree(w.cache), before);
  noPart(w);
  noRefusal(w);
});

test("ensureBlob: an app home reached through a link writes only in the real cache folder", async () => {
  const { w, bytes, oid, name, file } = committed();
  const hl = w.dirLink("homelink", w.home);
  const r = await ensureBlob({ root: w.repo, oid, name }, { ...w.deps, appHome: () => hl });
  assert.equal(r.ok, true);
  assert.deepEqual(readFileSync(file), bytes);
  assert.equal(typeOf(join(w.home, "herdsidian-cache")), "dir");
  noRefusal(w);
});

// ---- failures after the temp file exists ----

// A git in front of the real one on PATH: on `cat-file blob` it runs `action` (shell text built here from test
// paths only) and marks that it ran. Every other git call goes to the real git. PATH is put back after fn.
async function withGitShim(w, action, fn) {
  const mark = join(w.root, "shim-ran");
  const text = ["#!/bin/sh", 'case " $* " in', `  *" cat-file blob "*) echo x >> '${mark}'; ${action} ;;`, "esac", `exec '${GIT}' "$@"`, ""].join("\n");
  const shim = w.file("shim/git", text);
  chmodSync(shim, 0o755);
  const path = process.env.PATH;
  process.env.PATH = `${join(w.root, "shim")}:${path}`;
  try {
    await fn();
  } finally {
    process.env.PATH = path;
  }
  assert.equal(typeOf(mark), "file", "the blob was written through `git cat-file blob` (the shim ran)");
}

// The one delete of a failed run: the temp part file, directly in the real cache folder.
function partRemoved(w) {
  assert.equal(w.deletes.length, 1, "one delete");
  const [d] = w.deletes;
  assert.equal(join(w.cache, basename(d.path)), d.path, "directly in the cache folder");
  assert.match(basename(d.path), /^hs-[A-Za-z0-9]{8}\.part$/);
  assert.equal(d.type, "file");
}

test("ensureBlob control: through the shim with no action the blob is copied", async () => {
  const { w, bytes, oid, name, file } = committed();
  await withGitShim(w, ":", async () => {
    assert.deepEqual(await ensureBlob({ root: w.repo, oid, name }, w.deps), { ok: true, copied: true, hex: headHex(bytes), size: bytes.length });
  });
  assert.deepEqual(readFileSync(file), bytes);
  noRefusal(w);
});

test("ensureBlob: bytes of the right size that are not the blob are copy, and the part is removed", async () => {
  const { w, bytes, oid, name, file } = committed();
  const fake = w.file("outside/fake.bin", Buffer.alloc(bytes.length, 0x42));
  await withGitShim(w, `cat '${fake}'; exit 0`, async () => {
    assert.deepEqual(await ensureBlob({ root: w.repo, oid, name }, w.deps), { ok: false, reason: "copy" });
  });
  assert.equal(typeOf(file), "missing", "nothing at the cache name");
  partRemoved(w);
  noPart(w);
  noRefusal(w);
});

test("ensureBlob: fewer bytes than the blob's size are copy, and the part is removed", async () => {
  const { w, bytes, oid, name, file } = committed();
  const fake = w.file("outside/short.bin", bytes.subarray(0, bytes.length - 1));
  await withGitShim(w, `cat '${fake}'; exit 0`, async () => {
    assert.deepEqual(await ensureBlob({ root: w.repo, oid, name }, w.deps), { ok: false, reason: "copy" });
  });
  assert.equal(typeOf(file), "missing");
  partRemoved(w);
  noPart(w);
  noRefusal(w);
});

test("ensureBlob: a link put at the cache name during the write is cache, stays, its target intact, and the part is removed", async () => {
  const { w, oid, name, file } = committed();
  const victim = w.file("outside/victim.txt", "victim\n");
  mkdirSync(w.cache, { recursive: true });
  await withGitShim(w, `ln -s '${victim}' '${file}'`, async () => {
    assert.deepEqual(await ensureBlob({ root: w.repo, oid, name }, w.deps), { ok: false, reason: "cache" });
  });
  assert.equal(typeOf(file), "link", "the link stays");
  assert.equal(readFileSync(victim, "utf8"), "victim\n", "the victim is unchanged");
  partRemoved(w);
  noPart(w);
  noRefusal(w);
});

test("ensureBlob: a folder put at the cache name during the write is cache, stays, and the part is removed", async () => {
  const { w, oid, name, file } = committed();
  mkdirSync(w.cache, { recursive: true });
  await withGitShim(w, `mkdir '${file}'`, async () => {
    assert.deepEqual(await ensureBlob({ root: w.repo, oid, name }, w.deps), { ok: false, reason: "cache" });
  });
  assert.equal(typeOf(file), "dir", "the folder stays");
  assert.deepEqual(entries(file), []);
  partRemoved(w);
  noPart(w);
  noRefusal(w);
});

// ---- sha256 ----

test("ensureBlob: a sha256 repo's blob is copied under its first 16 hex and is a hit the second time", { skip: SHA256 ? false : "this git has no sha256 object format" }, async () => {
  const w = make({ format: "sha256" });
  const bytes = IMG();
  w.rel("a.png", bytes);
  w.commit();
  const oid = w.blob("a.png");
  assert.equal(oid.length, 64);
  const name = nameOf(oid);
  assert.deepEqual(await ensureBlob({ root: w.repo, oid, name }, w.deps), { ok: true, copied: true, hex: headHex(bytes), size: bytes.length });
  assert.deepEqual(readFileSync(join(w.cache, name)), bytes);
  assert.deepEqual(await ensureBlob({ root: w.repo, oid, name }, w.deps), { ok: true, copied: false, hex: headHex(bytes), size: bytes.length });
  noPart(w);
  noRefusal(w);
});

// ---- treeArgs and parseTree on real git ----

async function lsTree(w, path) {
  const r = await w.deps.exec("git", M("treeArgs")(w.repo, path));
  assert.equal(r.code, 0, `ls-tree ${JSON.stringify(path)} exits 0`);
  return { stdout: r.stdout, records: r.stdout.split("\0").filter(Boolean) };
}

test("treeArgs on real git: a name with *, :(top), a space or a newline names only itself", async () => {
  const w = make();
  const files = { "a*.png": png(1, 1), "ab.png": png(2, 2), "a1.png": png(3, 3), "x.png": png(4, 4), ":(top)x.png": png(5, 5), "a b\nc.png": png(6, 6), "a b.png": png(7, 7) };
  for (const [rel, bytes] of Object.entries(files)) w.rel(rel, bytes);
  w.commit();
  for (const path of ["a*.png", ":(top)x.png", "a b\nc.png", "ab.png"]) {
    const { stdout, records } = await lsTree(w, path);
    assert.equal(records.length, 1, `${JSON.stringify(path)}: one record`);
    assert.ok(records[0].endsWith(`\t${path}`), `${JSON.stringify(path)}: the record is its own`);
    const oid = gitIn(w.repo, files[path], "hash-object", "--stdin").trim();
    assert.deepEqual(M("parseTree")(stdout, path), { oid, size: files[path].length }, JSON.stringify(path));
  }
  noRefusal(w);
});

test("treeArgs on real git: a link entry, a folder and a missing path give no blob", async () => {
  const w = make();
  w.rel("x.png", png(4, 4));
  w.rel("d/y.png", png(8, 8));
  w.link("vault/l.png", "x.png");
  w.commit();
  const link = await lsTree(w, "l.png");
  assert.equal(link.records.length, 1);
  assert.match(link.records[0], /^120000 blob /);
  assert.equal(M("parseTree")(link.stdout, "l.png"), null, "a link");
  const dir = await lsTree(w, "d");
  assert.equal(dir.records.length, 1);
  assert.match(dir.records[0], /^040000 tree /);
  assert.equal(M("parseTree")(dir.stdout, "d"), null, "a folder");
  const missing = await lsTree(w, "nothing.png");
  assert.equal(missing.stdout, "");
  assert.equal(M("parseTree")(missing.stdout, "nothing.png"), null, "a missing path");
  const inner = await lsTree(w, "d/y.png");
  assert.deepEqual(M("parseTree")(inner.stdout, "d/y.png"), { oid: w.blob("d/y.png"), size: png(8, 8).length }, "control: a file in the folder");
  noRefusal(w);
});

// ---- the work-tree side: Notes steps on a repo root ----

async function workTree(w, rel) {
  const found = await io.locate(w.repo, [rel], w.deps);
  assert.ok(found, `locate finds ${rel}`);
  return { found, open: res.classify(found.rootReal, found, res.LIMITS, { hidden: false }), notes: res.classify(found.rootReal, found) };
}

test("work tree: a file under .obsidian/ or node_modules/ previews with hidden off and is copied; the default still hides it", async () => {
  const w = make();
  for (const rel of [".obsidian/plugins/x/icon.png", "node_modules/pkg/y.png"]) {
    const bytes = png(40 + rel.length, 30);
    w.rel(rel, bytes);
    const { found, open, notes } = await workTree(w, rel);
    assert.equal(notes.status, "missing", `${rel}: control, the Notes default hides it`);
    assert.equal(open.status, "ok", `${rel}: hidden off`);
    const name = res.cacheName(open.real, open.size, open.mtime);
    const r = await io.ensure({ rootReal: found.rootReal, real: open.real, size: open.size, mtime: open.mtime, name }, w.deps);
    assert.equal(r.ok, true, rel);
    assert.deepEqual(readFileSync(join(w.cache, name)), bytes, `${rel}: the copy has the file's bytes`);
  }
  noRefusal(w);
});

// A guard more than a red test: today's classify already answers outside before its hidden test, and hidden off
// must keep that order, also for a link under a hidden segment.
test("work tree: a file or folder link that leaves the repo is outside with hidden off, also under .obsidian/", async () => {
  const w = make();
  w.file("outside/secret.png", SECRET());
  w.link("vault/out.png", "../outside/secret.png");
  w.dirLink("vault/ext", "../outside");
  w.link("vault/.obsidian/out.png", "../../outside/secret.png");
  w.rel("in.png", IMG());
  const control = await workTree(w, "in.png");
  assert.equal(control.open.status, "ok", "control: a file inside the repo");
  for (const rel of ["out.png", "ext/secret.png", ".obsidian/out.png"]) {
    const { open } = await workTree(w, rel);
    assert.equal(open.status, "outside", rel);
  }
  noRefusal(w);
});
