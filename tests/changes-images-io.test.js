// image-io.js for the Changes images (plan Decisions 4 and 5, AC8, critical: access and data) with fake hosts:
// ensureBlob refuses every bad input before any exec, sends one fixed script with the values as arguments, reads
// each answer strictly and removes a left temp file only through the one rm; holdCache makes cleanCache keep what
// a holder shows, asked again before each delete. No disk is touched; tests/changes-images-fs.test.js runs the
// same step on a real shell and real git.
import "./support/mod-stubs.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";

const io = await import("../mods/herdsidian/image-io.js");

// Each test fails on the export it needs while the code is missing, not on a TypeError.
function need(name) {
  assert.equal(typeof io[name], "function", `image-io.js exports ${name}`);
  return io[name];
}

const APP = "/app";
const REAL_DIR = "/real-app/herdsidian-cache/images";
const ROOT = "/work/repo";
const OID = "0123456789abcdef0123456789abcdef01234567";
const OID64 = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";
const NAME = "hs-0123456789abcdef.png";
const NAME64 = "hs-fedcba9876543210.gif";
const PART = "hs-AbCd1234.part";
const HEX = "89504e470d0a1a0a";
const MAX_DEFAULT = String(10 * 1024 * 1024);
const nul = (...fields) => fields.map((f) => `${f}\0`).join("");
const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
const code = (n, stdout = "") => ({ code: n, stdout, stderr: "" });
const boom = new Error("exec failed");
// The exit codes of the blob step (plan contract): 2 the cache folder, 3 not a blob, 4 the copy, 6 too large.
const EXIT = { cache: 2, gone: 3, copy: 4, large: 6 };
const REASONS = ["cache", "gone", "large", "copy"];

// The answers of a good run: a hit prints the folder, hit, hex, size; a copy prints the part name first.
const HIT = () => ok(nul(REAL_DIR, "hit", HEX, "1234"));
const COPIED = () => ok(nul(REAL_DIR, PART, "copied", HEX, "1234"));

// Fake deps. routes.sh and .rm answer by program (a function of the arguments, or a value); every call is logged.
function fakes(routes = {}, home = () => APP) {
  const calls = [];
  const answer = (route, args, fallback) => (typeof route === "function" ? route(args) : route ?? fallback);
  return {
    calls,
    appHome: home,
    platform: "macos",
    exec: async (cmd, args) => {
      calls.push([cmd, ...args]);
      const route = cmd === "sh" ? routes.sh : cmd === "/bin/rm" ? routes.rm : routes.other;
      const r = await answer(route, args, ok());
      if (r instanceof Error) throw r;
      return r;
    },
    readTextFile: async () => null,
  };
}
const rms = (deps) => deps.calls.filter(([cmd]) => cmd === "/bin/rm");
const scripts = (deps) => deps.calls.filter(([cmd]) => cmd === "sh").map(([, , script]) => script);
const GOOD = { root: ROOT, oid: OID, name: NAME };
const failed = (r, label) => {
  assert.equal(r?.ok, false, `${label}: not ok`);
  assert.ok(REASONS.includes(r.reason), `${label}: a known reason, got ${JSON.stringify(r?.reason)}`);
};

// ---- ensureBlob: refused before any exec ----

test("ensureBlob control: good inputs make exactly one exec call", async () => {
  const deps = fakes({ sh: COPIED() });
  const r = await need("ensureBlob")(GOOD, deps);
  assert.equal(r.ok, true);
  assert.equal(deps.calls.length, 1);
});

test("ensureBlob: a root that is not absolute makes no exec call", async () => {
  for (const root of ["", "repo", "./repo", "~/repo", "../repo", null, undefined, 42, "/re\0po"]) {
    const deps = fakes({ sh: COPIED() });
    const r = await need("ensureBlob")({ ...GOOD, root }, deps);
    failed(r, JSON.stringify(root));
    assert.deepEqual(deps.calls, [], `${JSON.stringify(root)}: no exec call`);
  }
});

test("ensureBlob: an oid that is not 40 or 64 lower-case hex makes no exec call", async () => {
  const bad = [
    "", OID.toUpperCase(), OID.slice(0, 39), `${OID}8`, OID64.slice(0, 63), `${OID64}0`, `${OID.slice(0, 39)}g`,
    `${OID}\n`, ` ${OID}`, `-${OID.slice(1)}`, "HEAD", "HEAD:a.png", `${OID.slice(0, 20)}/${OID.slice(21)}`,
    null, undefined, 123,
  ];
  for (const oid of bad) {
    const deps = fakes({ sh: COPIED() });
    const r = await need("ensureBlob")({ ...GOOD, oid }, deps);
    failed(r, JSON.stringify(oid));
    assert.deepEqual(deps.calls, [], `${JSON.stringify(oid)}: no exec call`);
  }
});

test("ensureBlob control: a 64-hex oid with its own name makes one exec call", async () => {
  const deps = fakes({ sh: ok(nul(REAL_DIR, PART, "copied", "47494638", "9")) });
  const r = await need("ensureBlob")({ root: ROOT, oid: OID64, name: NAME64 }, deps);
  assert.equal(r.ok, true);
  assert.equal(deps.calls.length, 1);
});

test("ensureBlob: a name that is not a cache file name makes no exec call", async () => {
  const bad = [
    "", "a.png", PART, "hs-0123456789abcdef.txt", "hs-0123456789abcdef", "hs-0123456789ABCDEF.png", `${NAME}\n`,
    `../${NAME}`, `${NAME}/..`, `sub/${NAME}`, "-rf", null, undefined,
  ];
  for (const name of bad) {
    const deps = fakes({ sh: COPIED() });
    const r = await need("ensureBlob")({ ...GOOD, name }, deps);
    failed(r, JSON.stringify(name));
    assert.deepEqual(deps.calls, [], `${JSON.stringify(name)}: no exec call`);
  }
});

test("ensureBlob: a cache name that is not tied to the oid makes no exec call", async () => {
  // Each is a valid cache name; none starts with hs-<first 16 hex of the oid>.
  const bad = [
    "hs-fedcba9876543210.png", // another blob's name
    "hs-123456789abcdef0.png", // the oid shifted by one
    "hs-0123456789abcdee.png", // the last digit off
    "hs-89abcdef01234567.png", // a later part of the oid
  ];
  for (const name of bad) {
    const deps = fakes({ sh: COPIED() });
    const r = await need("ensureBlob")({ ...GOOD, name }, deps);
    failed(r, name);
    assert.deepEqual(deps.calls, [], `${name}: no exec call`);
  }
  // The 64-hex case: the name of its first 16 hex only.
  const deps = fakes({ sh: COPIED() });
  failed(await need("ensureBlob")({ root: ROOT, oid: OID64, name: NAME }, deps), "64-hex oid with a 40-hex name");
  assert.deepEqual(deps.calls, []);
  // Control: every image type of the same oid is tied to it.
  for (const ext of ["png", "jpg", "jpeg", "gif", "webp", "svg"]) {
    const d = fakes({ sh: HIT() });
    assert.equal((await need("ensureBlob")({ ...GOOD, name: `hs-0123456789abcdef.${ext}` }, d)).ok, true, ext);
    assert.equal(d.calls.length, 1, ext);
  }
});

// Assumption: an app home that is not absolute, or that throws, is refused as ensure() does (no exec call).
test("ensureBlob: an app home that is not absolute or throws makes no exec call", async () => {
  for (const home of [() => "", () => "app", () => null, () => { throw boom; }]) {
    const deps = fakes({ sh: COPIED() }, home);
    const r = await need("ensureBlob")(GOOD, deps);
    failed(r, String(home));
    assert.deepEqual(deps.calls, []);
  }
});

// ---- ensureBlob: the one call ----

test("ensureBlob sends the exact call: sh -c <script> herdsidian home root oid name headBytes max", async () => {
  const deps = fakes({ sh: COPIED() });
  await need("ensureBlob")(GOOD, deps);
  const [cmd, flag, script, ...rest] = deps.calls[0];
  assert.equal(cmd, "sh");
  assert.equal(flag, "-c");
  assert.equal(typeof script, "string");
  assert.deepEqual(rest, ["herdsidian", APP, ROOT, OID, NAME, "4096", MAX_DEFAULT]);
});

test("ensureBlob passes 262144 header bytes for a JPEG and the caller's max", async () => {
  for (const ext of ["jpg", "jpeg"]) {
    const deps = fakes({ sh: HIT() });
    await need("ensureBlob")({ ...GOOD, name: `hs-0123456789abcdef.${ext}`, max: 2048 }, deps);
    const [, , , ...rest] = deps.calls[0];
    assert.deepEqual(rest, ["herdsidian", APP, ROOT, OID, `hs-0123456789abcdef.${ext}`, "262144", "2048"], ext);
  }
});

test("ensureBlob: no value is inside the script text, and two blobs use the same script", async () => {
  // Ids that are not the hex alphabet in order, so a script may spell out [0123456789abcdef].
  const oid = "3f9c1e7a5b2d4c6e8f0a1b3c5d7e9f2a4c6e8b0d";
  const oid64 = "9e4b7c2a6f1d8e3b5a0c7f4e2d9b6a1c8e5f3d0b7a4c1e9f6b2d8a5c3e0f7b4d";
  const name = `hs-${oid.slice(0, 16)}.png`, name64 = `hs-${oid64.slice(0, 16)}.gif`;
  const deps = fakes({ sh: COPIED() });
  await need("ensureBlob")({ root: ROOT, oid, name, max: 777777 }, deps);
  await need("ensureBlob")({ root: "/other/root two", oid: oid64, name: name64, max: 5 }, deps);
  const [a, b] = scripts(deps);
  assert.equal(deps.calls.length, 2, "both calls ran");
  assert.equal(a, b, "one fixed script");
  for (const value of [APP, ROOT, oid, oid.slice(0, 16), name, "777777", "/other/root two", oid64, oid64.slice(0, 16), name64]) {
    assert.ok(!a.includes(value), `the script holds ${value}`);
  }
});

test("ensureBlob: a max that is not a non-negative safe integer makes no exec call", async () => {
  for (const max of [NaN, -1, "1e3", "10", Infinity, -Infinity, 1.5, null, 2 ** 53, {}]) {
    const deps = fakes({ sh: COPIED() });
    const r = await need("ensureBlob")({ ...GOOD, max }, deps);
    failed(r, String(max));
    assert.deepEqual(deps.calls, [], `${String(max)}: no exec call`);
  }
  // Control: 0 and a normal integer each make one call with that max.
  for (const max of [0, 2048]) {
    const deps = fakes({ sh: COPIED() });
    await need("ensureBlob")({ ...GOOD, max }, deps);
    assert.equal(deps.calls.length, 1, String(max));
    assert.equal(deps.calls[0].at(-1), String(max));
  }
});

test("ensureBlob: a missing or null argument resolves to not ok with no exec call", async () => {
  for (const arg of [undefined, null]) {
    const deps = fakes({ sh: COPIED() });
    const r = await need("ensureBlob")(arg, deps);
    assert.equal(r?.ok, false, String(arg));
    assert.deepEqual(deps.calls, [], `${String(arg)}: no exec call`);
  }
  await assert.doesNotReject(async () => {
    assert.equal((await need("ensureBlob")())?.ok, false, "no argument at all");
  });
});

test("ensureBlob: the script has no delete and keeps git off the network", async () => {
  const deps = fakes({ sh: COPIED() });
  await need("ensureBlob")(GOOD, deps);
  const [script] = scripts(deps);
  assert.doesNotMatch(script, /\brm\b|-delete|trash|unlink/);
  assert.match(script, /GIT_NO_LAZY_FETCH=1/);
});

// ---- ensureBlob: the answers ----

test("ensureBlob: a hit gives copied false, the header hex and the size", async () => {
  assert.deepEqual(await need("ensureBlob")(GOOD, fakes({ sh: HIT() })), { ok: true, copied: false, hex: HEX, size: 1234 });
});

test("ensureBlob: a copy (part name, then copied) gives copied true, the header hex and the size", async () => {
  assert.deepEqual(await need("ensureBlob")(GOOD, fakes({ sh: COPIED() })), { ok: true, copied: true, hex: HEX, size: 1234 });
});

test("ensureBlob: each exit code gives its reason", async () => {
  for (const [reason, n] of Object.entries(EXIT)) {
    assert.deepEqual(await need("ensureBlob")(GOOD, fakes({ sh: code(n, nul(REAL_DIR)) })), { ok: false, reason }, reason);
    assert.deepEqual(await need("ensureBlob")(GOOD, fakes({ sh: code(n) })), { ok: false, reason }, `${reason}, no output`);
  }
});

// Assumption: an exit code outside the contract is a failed copy, as in ensure().
test("ensureBlob: an unknown exit code is copy", async () => {
  for (const n of [1, 5, 99, -1]) {
    assert.deepEqual(await need("ensureBlob")(GOOD, fakes({ sh: code(n, nul(REAL_DIR)) })), { ok: false, reason: "copy" }, String(n));
  }
});

test("ensureBlob: a throwing exec is copy and never throws", async () => {
  const deps = fakes({ sh: boom });
  await assert.doesNotReject(async () => {
    assert.deepEqual(await need("ensureBlob")(GOOD, deps), { ok: false, reason: "copy" });
  });
  assert.deepEqual(rms(deps), []);
});

test("ensureBlob: an answer whose cache folder is not a clean absolute cache folder is refused", async () => {
  assert.equal((await need("ensureBlob")(GOOD, fakes({ sh: HIT() }))).ok, true, "control");
  const dirs = ["/tmp/evil", "relative/herdsidian-cache/images", "/x/../herdsidian-cache/images", "/x\n/herdsidian-cache/images", "", "/herdsidian-cache/imagesx", "/x/./herdsidian-cache/images"];
  for (const dir of dirs) {
    for (const sh of [ok(nul(dir, "hit", HEX, "1234")), ok(nul(dir, PART, "copied", HEX, "1234"))]) {
      const deps = fakes({ sh });
      failed(await need("ensureBlob")(GOOD, deps), JSON.stringify(dir));
      assert.deepEqual(rms(deps), [], `${JSON.stringify(dir)}: no rm`);
    }
  }
});

test("ensureBlob: a success answer of the wrong shape is refused", async () => {
  const bad = [
    ok(""),
    ok(nul(REAL_DIR)),
    ok(nul(REAL_DIR, "hit", HEX)), // no size
    ok(nul(REAL_DIR, "hit", HEX, "12a4")), // size not digits
    ok(nul(REAL_DIR, "hit", HEX, "")), // empty size
    ok(nul(REAL_DIR, "hit", "89PNG", "1234")), // hex not hex
    ok(nul(REAL_DIR, "done", HEX, "1234")), // unknown status
    ok(nul(REAL_DIR, "hit", HEX, "1234").slice(0, -1)), // cut: no last NUL
    ok(nul(REAL_DIR, "../x", "copied", HEX, "1234")), // not a part name before copied
    ok(nul(REAL_DIR, "hit", HEX, "1234", "extra")), // one field too many
  ];
  for (const sh of bad) failed(await need("ensureBlob")(GOOD, fakes({ sh })), JSON.stringify(sh.stdout));
});

// ---- ensureBlob: the left temp file ----

test("ensureBlob: a part name printed before a failure is removed through the one rm call", async () => {
  for (const n of [EXIT.cache, EXIT.gone, EXIT.copy, EXIT.large, 99]) {
    const deps = fakes({ sh: code(n, nul(REAL_DIR, PART)) });
    failed(await need("ensureBlob")(GOOD, deps), `exit ${n}`);
    assert.deepEqual(rms(deps), [["/bin/rm", "-f", "--", `${REAL_DIR}/${PART}`]], `exit ${n}`);
  }
});

test("ensureBlob: a printed name that is not a part name is never removed", async () => {
  for (const bad of ["../x", "notes.txt", "-rf", NAME, `${PART}/..`, "hs-short.part", "", `${PART}\n`]) {
    const deps = fakes({ sh: code(EXIT.copy, nul(REAL_DIR, bad)) });
    failed(await need("ensureBlob")(GOOD, deps), JSON.stringify(bad));
    assert.deepEqual(rms(deps), [], JSON.stringify(bad));
  }
});

test("ensureBlob: a part name in a folder that is not the cache folder is never removed", async () => {
  for (const dir of ["/tmp/evil", "relative/herdsidian-cache/images", "/x/../herdsidian-cache/images"]) {
    const deps = fakes({ sh: code(EXIT.copy, nul(dir, PART)) });
    failed(await need("ensureBlob")(GOOD, deps), dir);
    assert.deepEqual(rms(deps), [], dir);
  }
});

test("ensureBlob: success and a hit remove nothing", async () => {
  for (const sh of [HIT(), COPIED()]) {
    const deps = fakes({ sh });
    assert.equal((await need("ensureBlob")(GOOD, deps)).ok, true);
    assert.deepEqual(rms(deps), []);
  }
});

test("ensureBlob: a rejected rm of the part does not throw", async () => {
  for (const rm of [boom, code(1)]) {
    const deps = fakes({ sh: code(EXIT.copy, nul(REAL_DIR, PART)), rm });
    await assert.doesNotReject(async () => {
      assert.deepEqual(await need("ensureBlob")(GOOD, deps), { ok: false, reason: "copy" });
    });
  }
});

// ---- holdCache and cleanCache ----

const MIB = 1024 * 1024;
const now = () => Math.floor(Date.now() / 1000);
const entries = (...list) => nul(REAL_DIR, ...list.flatMap(([name, size, mtime]) => [name, size, mtime]));
const A = "hs-aaaaaaaaaaaaaaaa.png";
const B = "hs-bbbbbbbbbbbbbbbb.png";
const rmArgs = (name) => ["/bin/rm", "-f", "--", `${REAL_DIR}/${name}`];
// Two 300 MiB copies over the 200 MiB limit: with nothing kept both go, A (used longest ago) first.
const twoBig = () => fakes({ sh: ok(entries([A, 300 * MIB, now() - 300], [B, 300 * MIB, now() - 100])) });

// Every holder a test registers is released after it, also when an assertion fails.
const held = [];
afterEach(() => { while (held.length) held.pop()(); });
function hold(has) {
  const release = need("holdCache")(has);
  assert.equal(typeof release, "function", "holdCache gives a release function");
  held.push(release);
  return release;
}

test("cleanCache control: with no holder and no keep both copies go, oldest first", async () => {
  need("holdCache");
  const deps = twoBig();
  await io.cleanCache(new Set(), deps);
  assert.deepEqual(rms(deps), [rmArgs(A), rmArgs(B)]);
});

test("holdCache: a name a holder holds stays", async () => {
  hold((name) => name === A);
  const deps = twoBig();
  const r = await io.cleanCache(new Set(), deps);
  assert.notEqual(r, null);
  assert.deepEqual(rms(deps), [rmArgs(B)]);
});

test("holdCache: any of two holders keeps its name", async () => {
  hold((name) => name === A);
  hold((name) => name === B);
  const deps = twoBig();
  await io.cleanCache(new Set(), deps);
  assert.deepEqual(rms(deps), []);
});

test("holdCache: after the release the name goes and the holder is not asked again", async () => {
  const asked = [];
  const release = hold((name) => { asked.push(name); return name === A; });
  release();
  asked.length = 0;
  const deps = twoBig();
  await io.cleanCache(new Set(), deps);
  assert.deepEqual(rms(deps), [rmArgs(A), rmArgs(B)]);
  assert.deepEqual(asked, [], "a released holder is not asked");
});

test("holdCache: a release called twice removes only its own holder", async () => {
  const release = hold((name) => name === A);
  hold((name) => name === B);
  release();
  release();
  const deps = twoBig();
  await io.cleanCache(new Set(), deps);
  assert.deepEqual(rms(deps), [rmArgs(A)], "A's holder is gone, B's holder still keeps B");
});

test("holdCache: a holder that throws keeps every name", async () => {
  hold(() => { throw boom; });
  const deps = twoBig();
  await assert.doesNotReject(io.cleanCache(new Set(), deps));
  assert.deepEqual(rms(deps), []);
});

test("holdCache: a holder that starts to hold after the plan is made still saves the name (asked again before each rm)", async () => {
  let removedOne = false;
  hold((name) => removedOne && name === B);
  const deps = twoBig();
  const exec = deps.exec;
  deps.exec = async (cmd, args) => {
    const r = await exec(cmd, args);
    if (cmd === "/bin/rm") removedOne = true;
    return r;
  };
  await io.cleanCache(new Set(), deps);
  assert.deepEqual(rms(deps), [rmArgs(A)], "B became held after A's rm and stays");
});

test("holdCache: a holder that starts to throw after the plan is made still saves the name", async () => {
  let removedOne = false;
  hold(() => { if (removedOne) throw boom; return false; });
  const deps = twoBig();
  const exec = deps.exec;
  deps.exec = async (cmd, args) => {
    const r = await exec(cmd, args);
    if (cmd === "/bin/rm") removedOne = true;
    return r;
  };
  await assert.doesNotReject(io.cleanCache(new Set(), deps));
  assert.deepEqual(rms(deps), [rmArgs(A)]);
});

test("holdCache: keep alone works as before, with or without a holder that holds nothing", async () => {
  const deps = twoBig();
  await io.cleanCache(new Set([A]), deps);
  assert.deepEqual(rms(deps), [rmArgs(B)], "keep alone");
  hold(() => false);
  const deps2 = twoBig();
  await io.cleanCache(new Set([A]), deps2);
  assert.deepEqual(rms(deps2), [rmArgs(B)], "keep with a holder that holds nothing");
});

test("holdCache: a name that keep holds after the plan is made is saved too", async () => {
  need("holdCache");
  let removedOne = false;
  const keep = { has: (name) => removedOne && name === B };
  const deps = twoBig();
  const exec = deps.exec;
  deps.exec = async (cmd, args) => {
    const r = await exec(cmd, args);
    if (cmd === "/bin/rm") removedOne = true;
    return r;
  };
  await io.cleanCache(keep, deps);
  assert.deepEqual(rms(deps), [rmArgs(A)]);
});
