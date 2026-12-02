// Hardening of the note-image access checks (AC6, AC7, AC11 limit, AC18, AC19, critical: access and data). Each test
// closes a gap a break-it run found: a check whose removal no other test noticed. Fake hosts first, then a real
// shell on temp folders (tests/support/images-fs-kit.js).
import "./support/mod-stubs.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { world, png } from "./support/images-fs-kit.js";
import { classify, cacheName, LIMITS } from "../mods/herdsidian/image-resolve.js";

const io = await import("../mods/herdsidian/image-io.js");

const nul = (...fields) => fields.map((f) => `${f}\0`).join("");
const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
const NAME = "hs-0123456789abcdef.png";
const REAL_DIR = "/real-app/herdsidian-cache/images";

// Fake deps: sh answers with `sh` (a value or a function of the arguments), every other program exits 0; every
// call is logged.
function fakes(sh = ok()) {
  const calls = [];
  return {
    calls,
    appHome: () => "/app",
    platform: "macos",
    exec: async (cmd, args) => {
      calls.push([cmd, ...args]);
      return cmd === "sh" ? (typeof sh === "function" ? sh(args) : sh) : ok();
    },
    readTextFile: async () => null,
  };
}
const rms = (deps) => deps.calls.filter(([cmd]) => cmd === "/bin/rm");

// ---- classify: confinement and the size limit (pure) ----

const file = (real, size = 100) => ({ real, size, mtime: 1700000000, regular: true });

test("AC6 classify: a sibling folder that has the root as a string prefix is not inside the vault", () => {
  assert.equal(classify("/vault", file("/vault/a.png")).status, "ok", "control: a file inside the root");
  for (const [root, real] of [["/vault", "/vault2x/a.png"], ["/vault", "/vaultx.png"], ["/vault/", "/vault-b/a.png"], ["/a/v", "/a/vv/x.png"]]) {
    assert.equal(classify(root, file(real)).status, "outside", `${real} under root ${root}`);
  }
});

test("AC6 classify: a real path with a .., . or empty segment is not inside the vault", () => {
  assert.equal(classify("/v", file("/v/etc/x.png")).status, "ok", "control");
  for (const real of ["/v/../etc/x.png", "/v/a/../../etc/x.png", "/v/./x.png", "/v//x.png", "/v/a/.."]) {
    assert.equal(classify("/v", file(real)).status, "outside", real);
  }
});

// The spec's 10 MB (ruling 2026-12-02) is 10 MiB, the unit the 20 MB limit used before (AC11: 20971521 bytes is over).
const TEN_MB = 10 * 1024 * 1024;

test("AC11 limit: the default limit is the spec's 10 MB", () => {
  assert.equal(LIMITS.imageBytes, TEN_MB);
});

// Only the test above pins the number; this one reads it from LIMITS (ruling: tests read the exported constant).
test("AC11 limit: with the default limits a file at the limit is shown and one byte more is too large", () => {
  const max = LIMITS.imageBytes;
  const at = classify("/v", file("/v/a.png", max));
  assert.equal(at.status, "ok", "exactly the limit");
  assert.equal(at.size, max);
  const over = classify("/v", file("/v/a.png", max + 1));
  assert.equal(over.status, "large", "the limit and one byte");
  assert.equal(over.size, max + 1);
  assert.equal(classify("/v", file("/v/a.png", max + 2)).status, "large", "the limit and two bytes");
  assert.equal(classify("/v", file("/v/a.png", 2 * max)).status, "large", "twice the limit");
});

// ---- cacheName: every input is in the name (AC18) ----

test("AC18 cacheName: a different mtime or a different real path gives a different name", () => {
  const base = cacheName("/v/a.png", 1234, 1700000000);
  assert.notEqual(cacheName("/v/a.png", 1234, 1700000001), base, "same file, same size, new mtime");
  assert.notEqual(cacheName("/w/a.png", 1234, 1700000000), base, "same size and mtime, other real path");
  assert.equal(cacheName("/v/a.png", 1234, 1700000000), base, "control: the same inputs give the same name");
});

// ---- ensure, removeCached, locate with fake hosts ----

test("AC18 ensure: a bad cache name is refused with no exec call", async () => {
  const SRC = { rootReal: "/real/vault", real: "/real/vault/a.png", size: 10, mtime: 5 };
  const control = fakes(ok(nul(REAL_DIR, "copied", "89504e47")));
  assert.equal((await io.ensure({ ...SRC, name: NAME }, control)).ok, true, "control: a cache name");
  for (const name of ["../x", "a/b.png", "", "hs-0123456789ABCDEF.png", `${NAME}\n`, `../${NAME}`, "hs-AbCd1234.part"]) {
    const deps = fakes(ok(nul(REAL_DIR, "copied", "89504e47")));
    const r = await io.ensure({ ...SRC, name }, deps);
    assert.equal(r.ok, false, JSON.stringify(name));
    assert.equal(typeof r.reason, "string", JSON.stringify(name));
    assert.deepEqual(deps.calls, [], `${JSON.stringify(name)}: no exec call`);
  }
});

test("AC18 ensure: an answer whose cache folder is not a clean absolute cache folder is refused", async () => {
  const SRC = { rootReal: "/real/vault", real: "/real/vault/a.png", size: 10, mtime: 5, name: NAME };
  assert.equal((await io.ensure(SRC, fakes(ok(nul(REAL_DIR, "copied", "89504e47"))))).ok, true, "control");
  for (const dir of ["/tmp/evil", "relative/herdsidian-cache/images", "/x/../herdsidian-cache/images", "/x\n/herdsidian-cache/images", "", "/herdsidian-cache/imagesx"]) {
    for (const status of ["copied", "hit"]) {
      const r = await io.ensure(SRC, fakes(ok(nul(dir, status, "89504e47"))));
      assert.equal(r.ok, false, `${JSON.stringify(dir)} ${status}`);
    }
  }
});

test("AC19 removeCached: a dir with a .. segment or a newline runs no rm, even when the shell echoes it", async () => {
  assert.equal(await io.removeCached(REAL_DIR, NAME, fakes(ok(nul(REAL_DIR)))), true, "control");
  for (const dir of ["/x/herdsidian-cache/images/../herdsidian-cache/images", "/x/../herdsidian-cache/images", "/x\n/herdsidian-cache/images", "/x/./herdsidian-cache/images"]) {
    const deps = fakes(ok(nul(dir)));
    assert.equal(await io.removeCached(dir, NAME, deps), false, JSON.stringify(dir));
    assert.deepEqual(rms(deps), [], `${JSON.stringify(dir)}: no rm`);
  }
});

test("AC6 locate: an answer with a relative or empty vault root is refused", async () => {
  const answer = (root) => ok(nul(root, "/real/vault/a.png", 10, 5, "file"));
  assert.notEqual(await io.locate("/vault", ["a.png"], fakes(answer("/real/vault"))), null, "control");
  for (const root of ["real/vault", "", "./vault", "~/vault"]) {
    assert.equal(await io.locate("/vault", ["a.png"], fakes(answer(root))), null, JSON.stringify(root));
  }
});

// ---- ensure on a real shell ----

const worlds = [];
afterEach(() => { while (worlds.length) worlds.pop().cleanup(); });

function make() {
  const w = world();
  worlds.push(w);
  w.rel = (rel, bytes) => w.file(join("vault", rel), bytes);
  return w;
}

const IMG = () => png(1234, 777);
const SECRET = () => png(31, 17);
const cacheEntries = (w) => { try { return readdirSync(w.cache).sort(); } catch { return []; } };

// The ensure input the controller builds from a locate answer, with rootReal and real overridable.
async function source(w, vault, rel, over = {}) {
  const found = await io.locate(vault, [rel], w.deps);
  assert.ok(found, `locate finds ${rel}`);
  const src = { rootReal: found.rootReal, real: found.real, size: found.size, mtime: found.mtime, ...over };
  return { ...src, name: cacheName(src.real, src.size, src.mtime) };
}

test("AC6 ensure: a real path outside rootReal is refused as changed and nothing is copied", async () => {
  const w = make();
  w.file("outside/secret.png", SECRET());
  const control = await io.ensure(await source(w, w.outside, "secret.png"), w.deps);
  assert.equal(control.ok, true, "control: the same file with its own root is copied");
  const w2 = make();
  w2.file("outside/secret.png", SECRET());
  const src = await source(w2, w2.outside, "secret.png", { rootReal: w2.vault });
  assert.deepEqual(await io.ensure(src, w2.deps), { ok: false, reason: "changed" });
  assert.deepEqual(cacheEntries(w2), []);
});

test("AC7 ensure: a real path that is a link is refused as changed, even to a file inside the vault", async () => {
  const w = make();
  w.rel("a.png", IMG());
  w.link("vault/l.png", "a.png");
  const src = await source(w, w.vault, "a.png", { real: join(w.vault, "l.png") });
  assert.deepEqual(await io.ensure(src, w.deps), { ok: false, reason: "changed" });
  assert.deepEqual(cacheEntries(w), []);
  assert.deepEqual(w.deletes, [], "refused before any temp copy was made, so nothing was removed");
  const control = await io.ensure(await source(w, w.vault, "a.png"), w.deps);
  assert.equal(control.ok, true, "control: the real path itself is copied");
});

test("AC6 ensure: a vault root reached through a link is refused as changed", async () => {
  const w = make();
  w.rel("a.png", IMG());
  const vault2 = w.dirLink("vault2", w.vault);
  for (const real of [join(vault2, "a.png"), join(w.vault, "a.png")]) {
    const src = await source(w, w.vault, "a.png", { rootReal: vault2, real });
    assert.deepEqual(await io.ensure(src, w.deps), { ok: false, reason: "changed" }, real);
  }
  assert.deepEqual(cacheEntries(w), []);
  assert.deepEqual(w.deletes, [], "refused before any temp copy was made");
});

test("AC7 ensure: a same-size source whose mtime changed after locate is refused as changed", async () => {
  const w = make();
  const path = w.rel("a.png", IMG());
  const t = Math.floor(Date.now() / 1000) - 5000;
  utimesSync(path, t, t);
  const src = await source(w, w.vault, "a.png");
  utimesSync(path, t - 1000, t - 1000);
  assert.deepEqual(await io.ensure(src, w.deps), { ok: false, reason: "changed" });
  assert.deepEqual(cacheEntries(w), [], "no copy and no part file");
  const control = await io.ensure(await source(w, w.vault, "a.png"), w.deps);
  assert.equal(control.ok, true, "control: located again, it is copied");
});

test("AC18 ensure: a planted file at the cache name with other bytes and size is not served as a hit", async () => {
  const w = make();
  const bytes = IMG();
  w.rel("a.png", bytes);
  const src = await source(w, w.vault, "a.png");
  mkdirSync(w.cache, { recursive: true });
  writeFileSync(join(w.cache, src.name), Buffer.alloc(10, 0x41));
  const r = await io.ensure(src, w.deps);
  assert.equal(r.ok, true);
  assert.equal(r.copied, true, "not a hit: the source was copied");
  assert.deepEqual(readFileSync(join(w.cache, src.name)), bytes, "the cache file holds the source's bytes");
  assert.deepEqual(cacheEntries(w), [src.name], "no part file left");
});
