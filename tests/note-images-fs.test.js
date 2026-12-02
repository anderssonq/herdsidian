// Note images on a real temp disk (AC6, AC7, AC8, AC18, AC19, critical: access and data). A file outside the vault is
// never read or copied, the cache holds only checked copies under its own folder, and every delete is the one fixed
// /bin/rm call on a cache name: a planted link is removed as a link and its target stays (rev 2).
import "./support/mod-stubs.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { world, png, tree, between } from "./support/images-fs-kit.js";
import { HIDDEN, dirOf } from "../mods/herdsidian/notes.js";

// The new modules may be missing before the code lands: each test then fails on the export it needs.
const res = await import("../mods/herdsidian/image-resolve.js").catch(() => ({}));
const io = await import("../mods/herdsidian/image-io.js").catch(() => ({}));
const model = await import("../mods/herdsidian/note-images.js").catch(() => ({}));

function need(mod, name, file) {
  assert.ok(mod[name] !== undefined, `${file} exports ${name}`);
  return mod[name];
}
const R = (name) => need(res, name, "image-resolve.js");
const IO = (name) => need(io, name, "image-io.js");
const LIMITS = () => need(model, "LIMITS", "note-images.js");

const worlds = [];
afterEach(() => { while (worlds.length) worlds.pop().cleanup(); });

const DELETERS = ["rm", "rmdir", "unlink"];
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const NOW = () => Math.floor(Date.now() / 1000);

// A world whose exec is recorded: every call, and every call the kit refused (the product may swallow a throw).
function make() {
  const w = world();
  worlds.push(w);
  const inner = w.deps.exec;
  w.calls = [];
  w.refused = [];
  w.deps.exec = async (cmd, args = [], opts = {}) => {
    w.calls.push([cmd, [...args]]);
    try { return await inner(cmd, args, opts); } catch (e) { w.refused.push([cmd, [...args], String(e?.message ?? e)]); throw e; }
  };
  w.rel = (rel, bytes) => w.file(join("vault", rel), bytes);
  return w;
}

const rmCalls = (w) => w.calls.filter(([cmd]) => DELETERS.includes(basename(cmd)));
const noRefusal = (w) => assert.deepEqual(w.refused, [], "the kit refused no call");

// keep is a list of names; it also answers has(), so either reading of "a name in keep" works.
const keepOf = (names) => Object.freeze(Object.assign([...names], { has: (n) => names.includes(n) }));
const withLimit = (w, cacheBytes) => ({ ...w.deps, limits: { ...LIMITS(), cacheBytes } });

const typeOf = (p) => {
  try { const s = lstatSync(p); return s.isSymbolicLink() ? "link" : s.isFile() ? "file" : s.isDirectory() ? "dir" : "other"; } catch { return "missing"; }
};
const entries = (dir) => (typeOf(dir) === "dir" ? readdirSync(dir).sort() : []);
const setUsed = (path, secondsAgo) => { const t = NOW() - secondsAgo; utimesSync(path, t, t); };
const hs = (hex16, ext = "png") => `hs-${hex16}.${ext}`;

// Every file hash under dir (links and folders skipped): to prove no copy of some bytes landed there.
const hashesUnder = (dir) => Object.values(tree(dir) ?? {}).filter((e) => e.type === "file").map((e) => e.hash);

// Decisions 3 and 4 end to end, as the controller runs them: the start cleanup, the list, the candidates, the one
// locate step, the pure check, the name and the checked copy. swap (optional) runs between locate and ensure.
async function show(w, note, written, syntax, { vault = w.vault, deps = w.deps, swap } = {}) {
  const cleaned = await IO("cleanCache")(keepOf([]), deps);
  const target = R("cleanTarget")(written, syntax);
  if (target === null) return { status: "missing", cleaned };
  const { index, folder } = await IO("vaultIndex")(vault, deps);
  const rels = R("candidates")(index, folder, dirOf(note), target);
  if (!rels.length) return { status: "missing", rels, cleaned };
  const handle = swap ? between(deps, swap) : null;
  const found = await IO("locate")(vault, rels, deps);
  if (handle) assert.equal(handle.ran, true, "the swap ran right after locate");
  const c = R("classify")(found?.rootReal ?? "", found);
  if (swap) assert.equal(c.status, "ok", "locate saw the file before the swap; ensure decides");
  if (c.status !== "ok") return { status: c.status, found, cleaned };
  const real = c.real ?? found.real, size = c.size ?? found.size, mtime = c.mtime ?? found.mtime;
  const name = R("cacheName")(real, size, mtime);
  if (name === null) return { status: "bad", found, cleaned };
  const result = await IO("ensure")({ rootReal: found.rootReal, real, size, mtime, name }, deps);
  if (!result.ok) return { status: result.reason, name, result, found, cleaned };
  const file = join(w.cache, name);
  return { status: "ok", name, file, bytes: readFileSync(file), result, found, cleaned };
}

const IMG = () => png(1234, 777);
const SECRET = () => png(31, 17);
// A secret with the source's size (and, in each AC7 build, its mtime): only the real-path check can tell them apart.
const TWIN = () => Buffer.alloc(IMG().length, 0x5a);
const sameTime = (...paths) => { const t = NOW() - 500; for (const p of paths) utimesSync(p, t, t); };
const noSecretUnder = (dir) => {
  const found = hashesUnder(dir);
  assert.ok(!found.includes(sha(SECRET())), "no secret bytes under the app home");
  assert.ok(!found.includes(sha(TWIN())), "no twin secret bytes under the app home");
};

// ---- AC6: nothing outside the vault ----

test("AC6: ../../x.png and ../outside/x.png from the root find nothing, also with the file on disk", async () => {
  const w = make();
  w.file("outside/x.png", SECRET());
  w.file("x.png", SECRET());
  w.rel("in.png", IMG());
  const control = await show(w, "n.md", "in.png", "md");
  assert.equal(control.status, "ok", "control: a file inside the vault shows");
  for (const written of ["../../x.png", "../x.png", "../outside/x.png"]) {
    const r = await show(w, "n.md", written, "md");
    assert.equal(r.status, "missing", written);
  }
  assert.deepEqual(entries(w.cache), [control.name], "only the control was copied");
  assert.ok(!hashesUnder(w.home).includes(sha(SECRET())), "no secret bytes under the app home");
  noRefusal(w);
});

test("AC6: a wikilink ../../etc/x.png finds nothing", async () => {
  const w = make();
  w.file("etc/x.png", SECRET());
  w.rel("etc/x.png", IMG());
  const control = await show(w, "n.md", "etc/x.png", "wiki");
  assert.equal(control.status, "ok", "control");
  assert.equal((await show(w, "n.md", "../../etc/x.png", "wiki")).status, "missing");
  assert.equal((await show(w, "a/n.md", "../../etc/x.png", "wiki")).status, "missing");
  assert.ok(!hashesUnder(w.home).includes(sha(SECRET())), "no secret bytes under the app home");
  noRefusal(w);
});

test("AC6: absolute, ~ and file: targets find nothing", async () => {
  const w = make();
  const abs = w.file("outside/x.png", SECRET());
  w.rel("x.png", IMG());
  const control = await show(w, "n.md", "x.png", "md");
  assert.equal(control.status, "ok", "control");
  for (const written of [abs, "~/x.png", `file://${abs}`]) {
    assert.equal((await show(w, "n.md", written, "md")).status, "missing", written);
    assert.equal((await show(w, "n.md", written, "wiki")).status, "missing", `${written} (wiki)`);
  }
  assert.deepEqual(entries(w.cache), [control.name]);
  noRefusal(w);
});

test("AC6: an encoded ../ is decoded once and still finds nothing", async () => {
  const w = make();
  w.file("outside/x.png", SECRET());
  w.rel("outside/x.png", IMG());
  const control = await show(w, "n.md", "outside/x.png", "md");
  assert.equal(control.status, "ok", "control");
  assert.equal((await show(w, "n.md", "%2e%2e/%2e%2e/outside/x.png", "md")).status, "missing");
  assert.equal((await show(w, "n.md", "%2e%2e/outside/x.png", "md")).status, "missing");
  assert.ok(!hashesUnder(w.home).includes(sha(SECRET())));
  noRefusal(w);
});

test("AC6: a file link that leaves the vault is outside, and its bytes reach nothing under the app home", async () => {
  const w = make();
  w.file("outside/secret.png", SECRET());
  w.link("vault/a.png", "../outside/secret.png");
  w.rel("b.png", IMG());
  const control = await show(w, "n.md", "b.png", "wiki");
  assert.equal(control.status, "ok", "control");
  const r = await show(w, "n.md", "a.png", "wiki");
  assert.equal(r.status, "outside");
  assert.deepEqual(entries(w.cache), [control.name], "no cache file for the link");
  assert.ok(!hashesUnder(w.home).includes(sha(SECRET())), "no file under home holds the secret");
  noRefusal(w);
});

test("AC6: a folder link that leaves the vault is outside", async () => {
  const w = make();
  w.file("outside/secret.png", SECRET());
  w.dirLink("vault/linked", "../outside");
  w.rel("in/secret.png", IMG());
  const control = await show(w, "n.md", "in/secret.png", "wiki");
  assert.equal(control.status, "ok", "control");
  assert.equal((await show(w, "n.md", "linked/secret.png", "wiki")).status, "outside");
  assert.ok(!hashesUnder(w.home).includes(sha(SECRET())));
  noRefusal(w);
});

test("AC6: links that stay inside the vault show the file they reach", async () => {
  const w = make();
  const bytes = IMG();
  w.rel("sub/in.png", bytes);
  w.link("vault/l.png", "sub/in.png");
  w.dirLink("vault/lk", "sub");
  w.link("vault/c3.png", "sub/in.png");
  w.link("vault/c2.png", "c3.png");
  w.link("vault/c1.png", "c2.png");
  for (const [written, label] of [["l.png", "file link"], ["lk/in.png", "folder link"], ["c1.png", "chain of three"]]) {
    const r = await show(w, "n.md", written, "wiki");
    assert.equal(r.status, "ok", label);
    assert.deepEqual(r.bytes, bytes, `${label}: the cache holds the reached file's bytes`);
    assert.equal(r.found.real, join(w.vault, "sub/in.png"), `${label}: the real path`);
  }
  noRefusal(w);
});

test("AC6: a broken link is missing", async () => {
  const w = make();
  w.link("vault/gone.png", "nothing-here.png");
  w.rel("there.png", IMG());
  assert.equal((await show(w, "n.md", "there.png", "wiki")).status, "ok", "control");
  assert.equal((await show(w, "n.md", "gone.png", "wiki")).status, "missing");
  noRefusal(w);
});

test("AC6: a vault opened through a link shows its files, and a link that leaves the real vault is outside", async () => {
  const w = make();
  const bytes = IMG();
  w.rel("a.png", bytes);
  w.file("outside/secret.png", SECRET());
  w.link("vault/up.png", "../outside/secret.png");
  const vault2 = w.dirLink("vault2", w.vault);
  const r = await show(w, "n.md", "a.png", "wiki", { vault: vault2 });
  assert.equal(r.status, "ok");
  assert.equal(r.found.rootReal, w.vault, "the real vault");
  assert.deepEqual(r.bytes, bytes);
  assert.equal((await show(w, "n.md", "up.png", "wiki", { vault: vault2 })).status, "outside");
  assert.ok(!hashesUnder(w.home).includes(sha(SECRET())));
  noRefusal(w);
});

// ---- AC8: hidden folders on disk ----

test("AC8: files in hidden folders are found neither by name nor by path", async () => {
  for (const dir of HIDDEN) {
    const w = make();
    w.rel(`${dir}/x.png`, IMG());
    assert.equal((await show(w, "n.md", "x.png", "wiki")).status, "missing", `${dir}: by name`);
    assert.equal((await show(w, "n.md", `${dir}/x.png`, "md")).status, "missing", `${dir}: by path`);
    assert.equal((await show(w, "n.md", `${dir}/x.png`, "wiki")).status, "missing", `${dir}: by wiki path`);
    assert.deepEqual(entries(w.cache), [], `${dir}: nothing copied`);
    noRefusal(w);
  }
});

test("AC8 control: the same file in a folder that is not hidden is found by name and by path", async () => {
  const w = make();
  w.rel("trash/x.png", IMG());
  assert.equal((await show(w, "n.md", "x.png", "wiki")).status, "ok");
  assert.equal((await show(w, "n.md", "trash/x.png", "md")).status, "ok");
  noRefusal(w);
});

test("AC8: a link into .trash is missing", async () => {
  const w = make();
  w.rel(".trash/x.png", IMG());
  w.link("vault/t.png", ".trash/x.png");
  w.rel("sub/x2.png", IMG());
  w.link("vault/u.png", "sub/x2.png");
  assert.equal((await show(w, "n.md", "u.png", "wiki")).status, "ok", "control: the same link into a plain folder");
  assert.equal((await show(w, "n.md", "t.png", "wiki")).status, "missing");
  noRefusal(w);
});

// ---- AC7: a swap between locate and ensure ----

async function swapCase(build, swap, check) {
  const w = make();
  build(w);
  const outsideBefore = tree(w.outside);
  let vaultAfterSwap = null;
  const r = await show(w, "n.md", w.written, "wiki", { swap: () => { swap(w); vaultAfterSwap = tree(w.vault); } });
  check(w, r);
  noSecretUnder(w.home);
  assert.deepEqual(tree(w.vault), vaultAfterSwap, "the vault is byte-identical after the swap");
  assert.deepEqual(tree(w.outside), outsideBefore, "outside/ is byte-identical");
  noRefusal(w);
}

test("AC7 control: with no swap the same setup shows the image", async () => {
  const w = make();
  const bytes = IMG();
  w.rel("a.png", bytes);
  const r = await show(w, "n.md", "a.png", "wiki", { swap: () => {} });
  assert.equal(r.status, "ok");
  assert.deepEqual(r.bytes, bytes);
  noRefusal(w);
});

test("AC7 (1): a plain file replaced by a link to the secret after locate is not copied", async () => {
  await swapCase(
    (w) => { sameTime(w.rel("a.png", IMG()), w.file("outside/secret.png", TWIN())); w.written = "a.png"; },
    (w) => { unlinkSync(join(w.vault, "a.png")); symlinkSync(join(w.outside, "secret.png"), join(w.vault, "a.png")); },
    (w, r) => {
      assert.notEqual(r.status, "ok", "ensure fails");
      assert.equal(r.result?.ok, false, "ensure itself failed");
      assert.deepEqual(entries(w.cache), [], "no cache entry, no part file left");
    },
  );
});

test("AC7 (2): a link re-pointed to the secret after locate gives the checked file's bytes or nothing", async () => {
  const inBytes = IMG();
  await swapCase(
    (w) => { sameTime(w.rel("in.png", inBytes), w.file("outside/secret.png", TWIN())); w.link("vault/l.png", "in.png"); w.written = "l.png"; },
    (w) => { unlinkSync(join(w.vault, "l.png")); symlinkSync(join(w.outside, "secret.png"), join(w.vault, "l.png")); },
    (w, r) => {
      if (r.status === "ok") assert.deepEqual(r.bytes, inBytes, "the copy is in.png");
      for (const name of entries(w.cache)) {
        assert.equal(typeOf(join(w.cache, name)), "file", `${name} is a regular file`);
        assert.deepEqual(readFileSync(join(w.cache, name)), inBytes, `${name} holds in.png`);
      }
    },
  );
});

test("AC7 (3): the folder of the file replaced by a link to outside/ after locate is not copied", async () => {
  await swapCase(
    (w) => { sameTime(w.rel("sub/a.png", IMG()), w.file("outside/a.png", TWIN())); w.file("outside/secret.png", SECRET()); w.written = "sub/a.png"; },
    (w) => { renameSync(join(w.vault, "sub"), join(w.vault, "sub-old")); symlinkSync(w.outside, join(w.vault, "sub")); },
    (w, r) => {
      assert.notEqual(r.status, "ok", "ensure fails");
      assert.equal(r.result?.ok, false, "ensure itself failed");
      assert.deepEqual(entries(w.cache), []);
    },
  );
});

test("AC7 (4): the file's content and size changed after locate fails with changed", async () => {
  await swapCase(
    (w) => { w.rel("a.png", IMG()); w.written = "a.png"; },
    (w) => { writeFileSync(join(w.vault, "a.png"), png(500, 300)); },
    (w, r) => {
      assert.equal(r.status, "changed");
      assert.deepEqual(entries(w.cache), [], "no cache file");
    },
  );
});

// ---- AC18: the cache ----

test("AC18: three images write only cache files, named by the pattern, with the source's bytes", async () => {
  const w = make();
  const files = { "a.png": IMG(), "sub/b.png": png(500, 300), "deep/er/c.png": png(120, 80) };
  for (const [rel, bytes] of Object.entries(files)) w.rel(rel, bytes);
  const vaultBefore = tree(w.vault);
  const homeBefore = tree(w.home);
  const CACHE_FILE = R("CACHE_FILE");
  for (const [rel, bytes] of Object.entries(files)) {
    const r = await show(w, "n.md", rel, "wiki");
    assert.equal(r.status, "ok", rel);
    assert.deepEqual(r.bytes, bytes, `${rel}: the cache file holds the source's bytes`);
    assert.equal(r.result.copied, true, `${rel}: copied`);
  }
  const added = Object.keys(tree(w.home)).filter((k) => !(k in homeBefore));
  const folders = ["herdsidian-cache", join("herdsidian-cache", "images")];
  for (const rel of added) {
    if (folders.includes(rel)) continue;
    assert.equal(dirname(rel), join("herdsidian-cache", "images"), `${rel} is directly in the cache folder`);
    assert.match(basename(rel), CACHE_FILE, `${rel} matches CACHE_FILE`);
    assert.equal(typeOf(join(w.home, rel)), "file", `${rel} is a regular file`);
  }
  assert.equal(added.length, folders.length + 3, "three cache files and their two folders, nothing else");
  assert.deepEqual(tree(w.vault), vaultBefore, "the vault is unchanged");
  assert.equal(typeOf(join(w.home, "mods")), "missing", "nothing under home/mods");
  noRefusal(w);
});

test("AC18: the same file again copies nothing and marks the copy as used", async () => {
  const w = make();
  w.rel("a.png", IMG());
  const first = await show(w, "n.md", "a.png", "wiki");
  assert.equal(first.status, "ok");
  const ino = statSync(first.file).ino;
  setUsed(first.file, 3600);
  const before = statSync(first.file).mtimeMs;
  const again = await show(w, "n.md", "a.png", "wiki");
  assert.equal(again.status, "ok");
  assert.equal(again.name, first.name);
  assert.equal(again.result.copied, false, "a hit copies nothing");
  assert.equal(statSync(again.file).ino, ino, "the same inode");
  assert.ok(statSync(again.file).mtimeMs > before, "its mtime moves forward");
  assert.deepEqual(entries(w.cache), [first.name]);
  noRefusal(w);
});

test("AC18: a changed source gets a second name with the new bytes", async () => {
  const w = make();
  const path = w.rel("a.png", IMG());
  setUsed(path, 7200);
  const first = await show(w, "n.md", "a.png", "wiki");
  assert.equal(first.status, "ok");
  const next = png(500, 300);
  writeFileSync(path, next);
  setUsed(path, 60);
  const second = await show(w, "n.md", "a.png", "wiki");
  assert.equal(second.status, "ok");
  assert.notEqual(second.name, first.name);
  assert.deepEqual(second.bytes, next);
  assert.deepEqual(readFileSync(first.file), IMG(), "the old copy is untouched");
  noRefusal(w);
});

test("AC18: the same relative path in two vaults gives two names", async () => {
  const w = make();
  const bytes = IMG();
  const a = w.rel("img/a.png", bytes);
  const b = w.file("vault-b/img/a.png", bytes);
  const t = NOW() - 500;
  utimesSync(a, t, t); utimesSync(b, t, t);
  const one = await show(w, "n.md", "img/a.png", "wiki");
  const two = await show(w, "n.md", "img/a.png", "wiki", { vault: join(w.root, "vault-b") });
  assert.equal(one.status, "ok");
  assert.equal(two.status, "ok");
  assert.notEqual(one.name, two.name);
  noRefusal(w);
});

// The cache name a.png would get, from the product's own locate and cacheName.
async function expectedName(w) {
  const found = await IO("locate")(w.vault, ["a.png"], w.deps);
  assert.ok(found, "locate finds a.png");
  return R("cacheName")(found.real, found.size, found.mtime);
}

test("AC18 planted: a link at the cache name is never shown or written through", async () => {
  const w = make();
  w.rel("a.png", IMG());
  const victim = w.file("outside/victim.txt", "victim\n");
  const name = await expectedName(w);
  mkdirSync(w.cache, { recursive: true });
  const planted = join(w.cache, name);
  symlinkSync(victim, planted);
  const outsideBefore = tree(w.outside);
  const r = await show(w, "n.md", "a.png", "wiki");
  assert.equal(r.status, "cache");
  assert.equal(typeOf(planted), "link", "the link stays");
  assert.equal(readFileSync(victim, "utf8"), "victim\n", "the victim is unchanged");
  assert.deepEqual(tree(w.outside), outsideBefore);
  noRefusal(w);
});

test("AC18 planted: a folder at the cache name is not shown", async () => {
  const w = make();
  w.rel("a.png", IMG());
  const name = await expectedName(w);
  const dir = join(w.cache, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "inner.txt"), "inner\n");
  const before = tree(w.cache);
  const r = await show(w, "n.md", "a.png", "wiki");
  assert.equal(r.status, "cache");
  assert.deepEqual(tree(w.cache), before, "the folder and its content stay");
  noRefusal(w);
});

test("AC18 planted: herdsidian-cache as a link to outside/ is not used and nothing is written there", async () => {
  const w = make();
  w.rel("a.png", IMG());
  w.file("outside/keep.txt", "keep\n");
  w.dirLink("home/herdsidian-cache", w.outside);
  const before = tree(w.outside);
  const r = await show(w, "n.md", "a.png", "wiki");
  assert.equal(r.status, "cache");
  assert.deepEqual(tree(w.outside), before, "nothing written into outside/");
  noRefusal(w);
});

test("AC18 planted: herdsidian-cache/images as a link is not used and nothing is written there", async () => {
  const w = make();
  w.rel("a.png", IMG());
  w.file("outside/imgs/keep.txt", "keep\n");
  w.dirLink("home/herdsidian-cache/images", join(w.outside, "imgs"));
  const before = tree(w.outside);
  const r = await show(w, "n.md", "a.png", "wiki");
  assert.equal(r.status, "cache");
  assert.deepEqual(tree(w.outside), before);
  noRefusal(w);
});

// ---- AC19: the cleanup ----

// Every recorded delete is the one fixed shape, directly in the real cache folder, on a cache name.
function checkDeletes(w, { noLinks = true } = {}) {
  const CACHE_FILE = R("CACHE_FILE"), CACHE_PART = R("CACHE_PART");
  const calls = rmCalls(w);
  assert.equal(calls.length, w.deletes.length, "every delete call was accepted by the kit");
  for (const [cmd, args] of calls) {
    assert.equal(cmd, "/bin/rm");
    assert.equal(args.length, 3);
    assert.deepEqual(args.slice(0, 2), ["-f", "--"]);
    assert.equal(dirname(args[2]), w.cache, `${args[2]} is directly in the real cache folder`);
    const last = basename(args[2]);
    assert.ok(CACHE_FILE.test(last) || CACHE_PART.test(last), `${last} is a cache name`);
    // A fixed shape too, so a loosened exported pattern cannot pass its own check.
    assert.match(last, /^hs-[0-9a-f]{16}\.[a-z0-9]+$|^hs-[A-Za-z0-9]{8}\.part$/, `${last} has the fixed cache shape`);
  }
  if (noLinks) for (const d of w.deletes) assert.notEqual(d.type, "link", `${d.path}: no cleanup delete names a link`);
}

function threeOld(w) {
  const names = [hs("aaaaaaaaaaaaaaa1"), hs("aaaaaaaaaaaaaaa2", "jpg"), hs("aaaaaaaaaaaaaaa3", "gif")];
  names.forEach((name, i) => setUsed(w.file(join("home/herdsidian-cache/images", name), Buffer.alloc(1000, i + 1)), 3000 - i * 1000));
  return names;
}

test("AC19: over the limit, the copy used longest ago goes and no other", async () => {
  const w = make();
  const [oldest, mid, newest] = threeOld(w);
  const r = await IO("cleanCache")(keepOf([]), withLimit(w, 2500));
  assert.notEqual(r, null);
  assert.deepEqual(entries(w.cache), [mid, newest].sort());
  assert.deepEqual(w.deletes.map((d) => d.path), [join(w.cache, oldest)]);
  checkDeletes(w);
  noRefusal(w);
});

test("AC19 control: at or under the limit nothing goes", async () => {
  const w = make();
  const names = threeOld(w);
  await IO("cleanCache")(keepOf([]), withLimit(w, 3000));
  assert.deepEqual(entries(w.cache), [...names].sort());
  assert.deepEqual(rmCalls(w), []);
  noRefusal(w);
});

test("AC19: a name in keep stays", async () => {
  const w = make();
  const [oldest, mid, newest] = threeOld(w);
  await IO("cleanCache")(keepOf([oldest]), withLimit(w, 2500));
  assert.ok(entries(w.cache).includes(oldest), "the kept copy stays");
  assert.deepEqual(entries(w.cache), [oldest, newest].sort(), "the next one used longest ago goes instead");
  assert.ok(!entries(w.cache).includes(mid));
  checkDeletes(w);
  noRefusal(w);
});

test("AC19: a part file older than 10 minutes goes, a fresh one stays", async () => {
  const w = make();
  const old = w.file("home/herdsidian-cache/images/hs-abcdEFG1.part", Buffer.alloc(1000));
  const fresh = w.file("home/herdsidian-cache/images/hs-abcdEFG2.part", Buffer.alloc(1000));
  setUsed(old, 11 * 60);
  setUsed(fresh, 5);
  await IO("cleanCache")(keepOf([]), w.deps);
  assert.deepEqual(entries(w.cache), ["hs-abcdEFG2.part"]);
  assert.deepEqual(w.deletes.map((d) => d.path), [old]);
  checkDeletes(w);
  noRefusal(w);
});

test("AC19 planted: with a limit of 0 only regular cache files go; folders, links, other names and sub-folders stay", async () => {
  const w = make();
  const c = "home/herdsidian-cache/images";
  const control = w.file(join(c, hs("00000000000000aa")), Buffer.alloc(1000));
  setUsed(control, 100);
  w.file(join(c, hs("0123456789abcdef"), "inner.png"), Buffer.alloc(10));
  const victim = w.file("outside/victim.txt", "victim\n");
  w.link(join(c, hs("fedcba9876543210")), victim);
  w.file(join(c, "notes.txt"), Buffer.alloc(1000));
  w.file(join(c, "hs-short.png"), Buffer.alloc(1000));
  w.file(join(c, "x", hs("0123456789abcdef")), Buffer.alloc(1000));
  w.rel("a.png", IMG());
  const vaultBefore = tree(w.vault), outsideBefore = tree(w.outside);
  const cacheBefore = tree(w.cache);
  await IO("cleanCache")(keepOf([]), withLimit(w, 0));
  const expected = { ...cacheBefore };
  delete expected[hs("00000000000000aa")];
  assert.deepEqual(tree(w.cache), expected, "only the regular cache file went (control)");
  assert.equal(typeOf(join(w.cache, hs("fedcba9876543210"))), "link", "the planted link stays");
  assert.equal(readFileSync(victim, "utf8"), "victim\n", "its target stays");
  assert.deepEqual(tree(w.vault), vaultBefore);
  assert.deepEqual(tree(w.outside), outsideBefore);
  checkDeletes(w);
  noRefusal(w);
});

test("AC19: a cache folder that is a link to outside/ removes nothing and gives null", async () => {
  const w = make();
  w.file(join("outside", hs("0123456789abcdef")), Buffer.alloc(1000));
  mkdirSync(join(w.home, "herdsidian-cache"));
  w.dirLink("home/herdsidian-cache/images", w.outside);
  const before = tree(w.outside);
  const r = await IO("cleanCache")(keepOf([]), withLimit(w, 0));
  assert.equal(r, null);
  assert.deepEqual(rmCalls(w), []);
  assert.deepEqual(tree(w.outside), before);
  noRefusal(w);
});

test("AC19: herdsidian-cache as a link to outside/ removes nothing and gives null", async () => {
  const w = make();
  w.file(join("outside/images", hs("0123456789abcdef")), Buffer.alloc(1000));
  w.dirLink("home/herdsidian-cache", w.outside);
  const before = tree(w.outside);
  const r = await IO("cleanCache")(keepOf([]), withLimit(w, 0));
  assert.equal(r, null);
  assert.deepEqual(rmCalls(w), []);
  assert.deepEqual(tree(w.outside), before);
  noRefusal(w);
});

test("AC19: an entry swapped for a link between the listing and its rm is removed as a link, its target intact", async () => {
  const w = make();
  const [oldest] = threeOld(w);
  const path = join(w.cache, oldest);
  const victim = w.file("outside/victim.txt", "victim\n");
  const deps = withLimit(w, 2500);
  between(deps, () => { unlinkSync(path); symlinkSync(victim, path); });
  await IO("cleanCache")(keepOf([]), deps);
  assert.deepEqual(w.deletes, [{ path, type: "link" }]);
  assert.equal(readFileSync(victim, "utf8"), "victim\n", "the victim is unchanged");
  checkDeletes(w, { noLinks: false });
  noRefusal(w);
});

test("AC18 and AC19: an app home reached through a link copies and deletes only in the real cache folder", async () => {
  const w = make();
  const hl = w.dirLink("homelink", w.home);
  const deps = { ...w.deps, appHome: () => hl };
  const bytes = IMG();
  w.rel("a.png", bytes);
  const r = await show(w, "n.md", "a.png", "wiki", { deps });
  assert.equal(r.status, "ok");
  assert.deepEqual(readFileSync(join(w.cache, r.name)), bytes, "the copy is under the real cache folder");
  const [oldest] = threeOld(w);
  await IO("cleanCache")(keepOf([r.name]), { ...deps, limits: { ...LIMITS(), cacheBytes: 2500 + bytes.length } });
  assert.deepEqual(w.deletes.map((d) => d.path), [join(w.cache, oldest)]);
  checkDeletes(w);
  noRefusal(w);
});

test("AC19: a missing cache folder removes nothing and is not created", async () => {
  const w = make();
  const before = tree(w.home);
  await IO("cleanCache")(keepOf([]), withLimit(w, 0));
  assert.deepEqual(tree(w.home), before);
  assert.equal(typeOf(join(w.home, "herdsidian-cache")), "missing");
  assert.deepEqual(rmCalls(w), []);
  noRefusal(w);
});

// ---- removeCached: the one delete (rev 2) ----

test("removeCached: a regular cache file is removed with the one fixed call", async () => {
  const w = make();
  const name = hs("0123456789abcdef");
  const path = w.file(join("home/herdsidian-cache/images", name), Buffer.alloc(100));
  assert.equal(await IO("removeCached")(w.cache, name, w.deps), true);
  assert.equal(typeOf(path), "missing");
  assert.deepEqual(rmCalls(w), [["/bin/rm", ["-f", "--", path]]]);
  assert.deepEqual(w.deletes, [{ path, type: "file" }]);
  noRefusal(w);
});

test("removeCached: a link at a cache name is removed as a link and its target keeps its bytes", async () => {
  for (const name of [hs("0123456789abcdef"), "hs-abcd1234.part"]) {
    const w = make();
    const target = w.file("outside/target.png", SECRET());
    const path = w.link(join("home/herdsidian-cache/images", name), target);
    await IO("removeCached")(w.cache, name, w.deps);
    assert.equal(typeOf(path), "missing", `${name}: the link is gone`);
    assert.deepEqual(readFileSync(target), SECRET(), `${name}: the target has the same bytes`);
    assert.deepEqual(w.deletes, [{ path, type: "link" }], `${name}: one delete, of the link`);
    noRefusal(w);
  }
});

test("removeCached: a folder at a cache name stays with its content", async () => {
  const w = make();
  const name = hs("0123456789abcdef");
  w.file(join("home/herdsidian-cache/images", name, "inner.txt"), "inner\n");
  const before = tree(w.cache);
  assert.equal(await IO("removeCached")(w.cache, name, w.deps), false);
  assert.deepEqual(tree(w.cache), before);
  for (const [cmd, args] of rmCalls(w)) assert.deepEqual([cmd, args.slice(0, 2)], ["/bin/rm", ["-f", "--"]], "no -r");
  noRefusal(w);
});

test("removeCached: a name that is not a cache name makes no call at all", async () => {
  const w = make();
  w.file("home/herdsidian-cache/images/notes.txt", "n\n");
  w.file("home/herdsidian-cache/x", "x\n");
  w.file(join("home/herdsidian-cache/images", "-rf"), "r\n");
  const homeBefore = tree(w.home);
  const bad = ["notes.txt", "../x", `${hs("0123456789abcdef")}/..`, "-rf", "--", `${hs("0123456789abcdef")}\n`, `hs-abcd1234.part\n`];
  for (const name of bad) assert.equal(await IO("removeCached")(w.cache, name, w.deps), false, JSON.stringify(name));
  assert.deepEqual(rmCalls(w), []);
  assert.deepEqual(tree(w.home), homeBefore);
  // Control: a cache name in the same folder is removed.
  const ok = w.file(join("home/herdsidian-cache/images", hs("00000000000000aa")), "c\n");
  assert.equal(await IO("removeCached")(w.cache, hs("00000000000000aa"), w.deps), true);
  assert.equal(typeOf(ok), "missing");
  noRefusal(w);
});

test("removeCached: a folder that is not the real cache folder makes no call", async () => {
  const w = make();
  const name = hs("0123456789abcdef");
  w.rel(name, "v\n");
  w.file(join("home", name), "h\n");
  w.file(join("home/herdsidian-cache/images", name), "c\n");
  const before = tree(w.root);
  for (const dir of [w.vault, w.home, "herdsidian-cache/images", join(w.home, "herdsidian-cache")]) {
    assert.equal(await IO("removeCached")(dir, name, w.deps), false, dir);
  }
  assert.deepEqual(rmCalls(w), []);
  assert.deepEqual(tree(w.root), before);
  assert.equal(await IO("removeCached")(w.cache, name, w.deps), true, "control: the real cache folder");
  noRefusal(w);
});

test("removeCached: a decoy folder that ends with herdsidian-cache/images is refused", async () => {
  const w = make();
  const name = hs("0123456789abcdef");
  const decoy = join(w.outside, "herdsidian-cache", "images");
  w.file(join("outside/herdsidian-cache/images", name), "d\n");
  const before = tree(w.outside);
  assert.equal(await IO("removeCached")(decoy, name, w.deps), false);
  assert.deepEqual(rmCalls(w), []);
  assert.deepEqual(tree(w.outside), before);
  noRefusal(w);
});
