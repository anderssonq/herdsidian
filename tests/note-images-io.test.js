// image-io.js with fake hosts: the arguments of every exec, the parsing of each answer, the failure paths,
// and the one delete call. No disk is touched; tests/note-images-fs.test.js runs the same steps on a real disk.
import "./support/mod-stubs.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { indexFiles } from "../mods/herdsidian/refs.js";
import { CACHE_FILE, CACHE_PART } from "../mods/herdsidian/image-resolve.js";

const io = await import("../mods/herdsidian/image-io.js");

const APP = "/app";
const REAL_DIR = "/real-app/herdsidian-cache/images";
const VAULT = "/vault/img";
const NAME = "hs-0123456789abcdef.png";
const PART = "hs-AbCd1234.part";
const nul = (...fields) => fields.map((f) => `${f}\0`).join("");
const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
const code = (n, stdout = "") => ({ code: n, stdout, stderr: "" });
// The exit codes of the ensure step (an assumption pinned here): 2 the cache folder, 3 the source changed, 4 the copy.
const EXIT = { cache: 2, changed: 3, copy: 4 };

// Fake deps. routes.sh, .find, .rm answer by program (a function of the arguments, or a value); every call is logged.
function fakes(routes = {}, files = {}, platform = "macos") {
  const calls = [];
  const answer = (route, args, fallback) => (typeof route === "function" ? route(args) : route ?? fallback);
  const deps = {
    calls,
    appHome: () => APP,
    platform,
    exec: async (cmd, args) => {
      calls.push([cmd, ...args]);
      const route = cmd === "sh" ? routes.sh : cmd === "find" ? routes.find : cmd === "/bin/rm" ? routes.rm : routes.other;
      const r = await answer(route, args, ok());
      if (r instanceof Error) throw r;
      return r;
    },
    readTextFile: async (path) => {
      calls.push(["readTextFile", path]);
      const v = typeof files === "function" ? files(path) : files[path];
      if (v instanceof Error) throw v;
      return v ?? null;
    },
  };
  return deps;
}
const rms = (deps) => deps.calls.filter(([cmd]) => cmd === "/bin/rm");
const scripts = (deps) => deps.calls.filter(([cmd]) => cmd === "sh").map(([, , script]) => script);
const boom = new Error("exec failed");

const FOUND = { rootReal: "/real/vault", real: "/real/vault/sub/a.png", size: 1234, mtime: 1700000000 };
const foundOut = (kind = "file") => nul(FOUND.rootReal, FOUND.real, FOUND.size, FOUND.mtime, kind);
const SRC = { ...FOUND, name: NAME };

// locate
test("locate runs one sh step with the vault and every candidate as arguments, never in the script", async () => {
  const deps = fakes({ sh: ok(foundOut()) });
  await io.locate(VAULT, ["sub/a b.png", "a.png"], deps);
  const [cmd, flag, script, ...rest] = deps.calls[0];
  assert.equal(cmd, "sh");
  assert.equal(flag, "-c");
  assert.deepEqual(rest.slice(-3), [VAULT, "sub/a b.png", "a.png"]);
  for (const text of [VAULT, "sub/a b.png", "a.png"]) assert.ok(!script.includes(text), `the script holds ${text}`);
  assert.equal(deps.calls.length, 1);
});

test("locate uses the same script for two different images", async () => {
  const deps = fakes({ sh: ok(foundOut()) });
  await io.locate(VAULT, ["one.png"], deps);
  await io.locate("/other/vault", ["two/three.png", "x.png"], deps);
  const [a, b] = scripts(deps);
  assert.equal(a, b);
});

test("locate parses the NUL-separated answer", async () => {
  const found = await io.locate(VAULT, ["a.png"], fakes({ sh: ok(foundOut("file")) }));
  assert.deepEqual(found, { ...FOUND, regular: true });
  const other = await io.locate(VAULT, ["a.png"], fakes({ sh: ok(foundOut("other")) }));
  assert.equal(other.regular, false);
  assert.equal(other.real, FOUND.real);
});

test("locate gives null for an empty answer, a non-zero code, a thrown exec and a cut answer", async () => {
  assert.equal(await io.locate(VAULT, ["a.png"], fakes({ sh: ok("") })), null);
  assert.equal(await io.locate(VAULT, ["a.png"], fakes({ sh: code(1) })), null);
  assert.equal(await io.locate(VAULT, ["a.png"], fakes({ sh: code(2, foundOut()) })), null);
  assert.equal(await io.locate(VAULT, ["a.png"], fakes({ sh: boom })), null);
  assert.equal(await io.locate(VAULT, ["a.png"], fakes({ sh: ok(nul(FOUND.rootReal, FOUND.real, FOUND.size)) })), null);
  assert.equal(await io.locate(VAULT, ["a.png"], fakes({ sh: ok(foundOut().slice(0, -3)) })), null);
});

// ensure
test("ensure passes every value as an argument and the script never holds one", async () => {
  const deps = fakes({ sh: ok(nul(REAL_DIR, "copied", "89504e47")) });
  await io.ensure(SRC, deps);
  const [cmd, flag, script, ...rest] = deps.calls[0];
  assert.equal(cmd, "sh");
  assert.equal(flag, "-c");
  for (const value of [APP, NAME, SRC.real, SRC.rootReal, String(SRC.size), String(SRC.mtime)]) {
    assert.ok(rest.includes(value), `${value} is an argument`);
    assert.ok(!script.includes(value), `the script holds ${value}`);
  }
});

test("ensure uses the same script for two different images", async () => {
  const deps = fakes({ sh: ok(nul(REAL_DIR, "copied", "89504e47")) });
  await io.ensure(SRC, deps);
  await io.ensure({ rootReal: "/r2", real: "/r2/z/q.gif", size: 9, mtime: 5, name: "hs-fedcba9876543210.gif" }, deps);
  const [a, b] = scripts(deps);
  assert.equal(a, b);
});

test("ensure gives the copied flag and the header bytes", async () => {
  assert.deepEqual(await io.ensure(SRC, fakes({ sh: ok(nul(REAL_DIR, "copied", "89504e47")) })), { ok: true, copied: true, hex: "89504e47" });
});

test("AC20 a hit copies nothing: copied is false", async () => {
  assert.deepEqual(await io.ensure(SRC, fakes({ sh: ok(nul(REAL_DIR, "hit", "89504e47")) })), { ok: true, copied: false, hex: "89504e47" });
});

test("ensure maps each exit code to its reason and never throws", async () => {
  for (const [reason, n] of Object.entries(EXIT)) {
    assert.deepEqual(await io.ensure(SRC, fakes({ sh: code(n, nul(REAL_DIR)) })), { ok: false, reason }, reason);
  }
  assert.deepEqual(await io.ensure(SRC, fakes({ sh: code(99) })), { ok: false, reason: "copy" });
  const thrown = await io.ensure(SRC, fakes({ sh: boom }));
  assert.equal(thrown.ok, false);
  assert.ok(["cache", "changed", "copy"].includes(thrown.reason));
  assert.equal((await io.ensure(SRC, fakes({ sh: ok("") }))).ok, false);
});

test("ensure removes a returned temp name through the one rm call, only when it is a part name", async () => {
  for (const exit of [EXIT.changed, EXIT.copy]) {
    const deps = fakes({ sh: code(exit, nul(REAL_DIR, PART)) });
    await io.ensure(SRC, deps);
    assert.deepEqual(rms(deps), [["/bin/rm", "-f", "--", `${REAL_DIR}/${PART}`]], `exit ${exit}`);
  }
});

test("ensure does not remove a returned name that is not a part name", async () => {
  for (const bad of ["../x", "notes.txt", "-rf", NAME, "hs-AbCd1234.part/..", "hs-short.part", ""]) {
    const deps = fakes({ sh: code(EXIT.changed, nul(REAL_DIR, bad)) });
    const r = await io.ensure(SRC, deps);
    assert.equal(r.ok, false);
    assert.equal(rms(deps).length, 0, JSON.stringify(bad));
  }
});

test("ensure does not remove anything on success", async () => {
  const deps = fakes({ sh: ok(nul(REAL_DIR, "copied", "89504e47")) });
  await io.ensure(SRC, deps);
  assert.equal(rms(deps).length, 0);
});

// vaultIndex
const APP_JSON = `${VAULT}/.obsidian/app.json`;
const listOut = (...rels) => nul(...rels.map((r) => `${VAULT}/${r}`));

test("vaultIndex gives the index of the vault's files and its attachment folder", async () => {
  const deps = fakes({ find: ok(listOut("n.md", "att/a.png", "b.png")) }, { [APP_JSON]: '{"attachmentFolderPath":"att"}' });
  const r = await io.vaultIndex(VAULT, deps);
  assert.deepEqual(r.index, indexFiles(["n.md", "att/a.png", "b.png"]));
  assert.deepEqual(r.folder, { kind: "fixed", path: "att" });
  assert.ok(deps.calls.some(([cmd, path]) => cmd === "readTextFile" && path === APP_JSON));
});

test("vaultIndex gives a null index when the list fails and still reads the attachment folder", async () => {
  for (const find of [code(1), boom, ok("a.png")]) {
    const r = await io.vaultIndex(VAULT, fakes({ find }, { [APP_JSON]: '{"attachmentFolderPath":"att"}' }));
    assert.equal(r.index, null);
    assert.deepEqual(r.folder, { kind: "fixed", path: "att" });
  }
});

test("AC9 a missing or invalid app.json gives a null folder and the index is still returned", async () => {
  for (const files of [{}, { [APP_JSON]: "{" }, { [APP_JSON]: '{"attachmentFolderPath":"../x"}' }, () => boom]) {
    const r = await io.vaultIndex(VAULT, fakes({ find: ok(listOut("a.png")) }, files));
    assert.equal(r.folder, null);
    assert.deepEqual(r.index, indexFiles(["a.png"]));
  }
});

// cleanCache and removeCached
const MIB = 1024 * 1024;
const now = () => Math.floor(Date.now() / 1000);
const entries = (...list) => nul(REAL_DIR, ...list.flatMap(([name, size, mtime]) => [name, size, mtime]));
const A = "hs-aaaaaaaaaaaaaaaa.png";
const B = "hs-bbbbbbbbbbbbbbbb.png";
const C = "hs-cccccccccccccccc.jpg";
const rmArgs = (name) => ["/bin/rm", "-f", "--", `${REAL_DIR}/${name}`];

test("cleanCache with a cache under the limit removes nothing", async () => {
  const deps = fakes({ sh: ok(entries([A, 10 * MIB, now() - 100], [B, 10 * MIB, now() - 50])) });
  const r = await io.cleanCache(new Set(), deps);
  assert.notEqual(r, null);
  assert.equal(rms(deps).length, 0);
});

test("cleanCache removes the least recently used file first, until the cache is under the limit", async () => {
  const deps = fakes({ sh: ok(entries([A, 120 * MIB, now() - 300], [B, 120 * MIB, now() - 100], [C, 10 * MIB, now() - 50])) });
  const r = await io.cleanCache(new Set(), deps);
  assert.notEqual(r, null);
  assert.deepEqual(rms(deps), [rmArgs(A)]);
});

test("cleanCache never removes a name in keep", async () => {
  const deps = fakes({ sh: ok(entries([A, 120 * MIB, now() - 300], [B, 120 * MIB, now() - 100])) });
  await io.cleanCache(new Set([A]), deps);
  assert.deepEqual(rms(deps), [rmArgs(B)]);
});

test("cleanCache removes a part file older than 10 minutes and keeps a fresh one", async () => {
  const deps = fakes({ sh: ok(entries([PART, 1000, now() - 1200], ["hs-ZyXw9876.part", 1000, now() - 5], [A, MIB, now() - 100])) });
  await io.cleanCache(new Set(), deps);
  assert.deepEqual(rms(deps), [rmArgs(PART)]);
});

test("cleanCache never removes a name that is not a cache name, whatever its size", async () => {
  const deps = fakes({ sh: ok(entries(["../x", 300 * MIB, 1], ["notes.txt", 300 * MIB, 1], ["-rf", 300 * MIB, 1], ["hs-short.png", 300 * MIB, 1], [`${A}/..`, 300 * MIB, 1], [A, 300 * MIB, 1])) });
  await io.cleanCache(new Set(), deps);
  assert.deepEqual(rms(deps), [rmArgs(A)]);
});

test("cleanCache returns null and removes nothing when the list step fails", async () => {
  for (const sh of [code(1), code(2, entries([A, 300 * MIB, 1])), boom, ok(""), ok(nul("relative/dir", A, 300 * MIB, 1))]) {
    const deps = fakes({ sh });
    assert.equal(await io.cleanCache(new Set(), deps), null);
    assert.equal(rms(deps).length, 0);
  }
});

test("cleanCache takes the cache folder from the list step's answer, not from the app home", async () => {
  const deps = fakes({ sh: ok(entries([A, 300 * MIB, 1])) });
  await io.cleanCache(new Set(), deps);
  assert.deepEqual(rms(deps), [rmArgs(A)]);
  assert.ok(!rms(deps)[0][3].startsWith(APP));
});

test("cleanCache does not throw when rm is rejected or fails", async () => {
  for (const rm of [boom, code(1)]) {
    const deps = fakes({ sh: ok(entries([A, 300 * MIB, 1])), rm });
    await assert.doesNotReject(io.cleanCache(new Set(), deps));
  }
});

test("removeCached reads the real cache folder, then runs exactly one rm with fixed arguments", async () => {
  for (const name of [NAME, "hs-fedcba9876543210.jpeg", PART]) {
    const deps = fakes({ sh: ok(nul(REAL_DIR)) });
    assert.equal(await io.removeCached(REAL_DIR, name, deps), true, name);
    assert.equal(deps.calls.length, 2, name);
    const [cmd, flag, , ...rest] = deps.calls[0];
    assert.deepEqual([cmd, flag, ...rest], ["sh", "-c", "herdsidian", APP, "dir"]);
    assert.deepEqual(deps.calls[1], ["/bin/rm", "-f", "--", `${REAL_DIR}/${name}`]);
  }
});

test("removeCached runs no rm when the real cache folder differs or cannot be read", async () => {
  for (const sh of [ok(nul("/other/herdsidian-cache/images")), code(1), boom]) {
    const deps = fakes({ sh });
    assert.equal(await io.removeCached(REAL_DIR, NAME, deps), false);
    assert.deepEqual(rms(deps), []);
  }
});

test("removeCached tests the name again and makes no call for any other name", async () => {
  for (const name of ["notes.txt", "../x", `${NAME}/..`, "-rf", "--", `${NAME}\n`, "hs-0123456789ABCDEF.png", "hs-0123456789abcdef.txt", "", "a.png"]) {
    const deps = fakes();
    assert.equal(await io.removeCached(REAL_DIR, name, deps), false, JSON.stringify(name));
    assert.equal(deps.calls.length, 0, JSON.stringify(name));
  }
  // The patterns agree with the exported ones.
  assert.ok(CACHE_FILE.test(NAME) && CACHE_PART.test(PART));
});

test("removeCached refuses a dir that is relative or is not the cache folder", async () => {
  for (const dir of ["", "herdsidian-cache/images", "/vault/img", APP, "/", "/x/herdsidian-cache", "/x/herdsidian-cache/images/..", `${REAL_DIR}/sub`, "/x/herdsidian-cache/imagesx"]) {
    const deps = fakes();
    assert.equal(await io.removeCached(dir, NAME, deps), false, JSON.stringify(dir));
    assert.equal(deps.calls.length, 0, JSON.stringify(dir));
  }
});

test("removeCached gives false and does not throw when rm is rejected or exits non-zero", async () => {
  for (const rm of [boom, code(1)]) {
    const deps = fakes({ sh: ok(nul(REAL_DIR)), rm });
    assert.equal(await io.removeCached(REAL_DIR, NAME, deps), false);
    assert.deepEqual(rms(deps), [rmArgs(NAME)]);
  }
});

// Every call, together
test("no script holds rm, -delete or trash, and the only direct program besides sh, find, open and xdg-open is /bin/rm", async () => {
  const deps = fakes({
    sh: ok(entries([A, 300 * MIB, 1], [PART, 1, 1])),
  }, { [APP_JSON]: "{}" });
  await io.vaultIndex(VAULT, deps);
  await io.locate(VAULT, ["a.png"], deps);
  await io.ensure(SRC, deps);
  await io.cleanCache(new Set(), deps);
  await io.removeCached(REAL_DIR, NAME, deps);
  await io.cachedText(NAME, deps);
  await io.openFile("/real/vault/a.png", deps);
  await io.revealFile("/real/vault/a.png", deps);
  const execs = deps.calls.filter(([cmd]) => cmd !== "readTextFile");
  assert.ok(execs.length >= 7);
  for (const script of scripts(deps)) assert.doesNotMatch(script, /\brm\b|-delete|trash/);
  for (const [cmd, ...args] of execs) {
    assert.ok(["sh", "find", "open", "xdg-open", "/bin/rm"].includes(cmd), cmd);
    if (cmd === "find") assert.ok(!args.includes("-delete"));
    if (cmd === "/bin/rm") {
      assert.equal(args.length, 3);
      assert.deepEqual(args.slice(0, 2), ["-f", "--"]);
      assert.ok(args[2].startsWith("/"));
    }
  }
  assert.ok(rms(deps).length >= 2);
});

// cachedText, openFile, revealFile
test("cachedText reads the cache file by its absolute path", async () => {
  const path = `${APP}/herdsidian-cache/images/${NAME}`;
  const deps = fakes({}, { [path]: "<svg/>" });
  assert.equal(await io.cachedText(NAME, deps), "<svg/>");
  assert.deepEqual(deps.calls, [["readTextFile", path]]);
  assert.equal(await io.cachedText(NAME, fakes({}, {})), null);
});

test("cachedText gives null and does not throw when the read fails", async () => {
  assert.equal(await io.cachedText(NAME, fakes({}, () => boom)), null);
});

test("openFile uses open on macOS and xdg-open elsewhere, with the path as an argument", async () => {
  const mac = fakes({}, {}, "macos");
  await io.openFile("/real/vault/a b.png", mac);
  assert.deepEqual(mac.calls, [["open", "/real/vault/a b.png"]]);
  const linux = fakes({}, {}, "linux");
  await io.openFile("/real/vault/a b.png", linux);
  assert.deepEqual(linux.calls, [["xdg-open", "/real/vault/a b.png"]]);
});

test("revealFile uses open -R", async () => {
  const deps = fakes();
  await io.revealFile("/real/vault/a b.png", deps);
  assert.deepEqual(deps.calls, [["open", "-R", "/real/vault/a b.png"]]);
});

test("openFile and revealFile do not throw when exec is rejected", async () => {
  const deps = fakes({ other: boom });
  await assert.doesNotReject(async () => { await io.openFile("/real/vault/a.png", deps); });
  await assert.doesNotReject(async () => { await io.revealFile("/real/vault/a.png", deps); });
});
