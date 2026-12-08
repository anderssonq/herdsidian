// ChangesImages, the host controller of the Changes tab images: per row status, which io calls run; the side states;
// io failures; one copy per cache name; the cleanup after a copy; holds() and keep(). A fake io with held calls.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pngHex, gifHex, jpegHex } from "./support/images-kit.js";

// Mod modules load after the kit has set the runtime stubs.
const { ChangesImages } = await import("../mods/herdsidian/changes-images-main.js");
const { LIMITS, MAX_PIXELS, CACHE_FILE, cacheName } = await import("../mods/herdsidian/image-resolve.js");
const { QUIET } = await import("../mods/herdsidian/changes.js");

const ROOT = "/repo";
const MTIME = 1700000000;
const MIB = 1024 * 1024;
const SAFE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30"/></svg>';
const UNSAFE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><script>alert(1)</script></svg>';
const SVG_HEX = "3c7376672078";

const tick = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
const ext = (path) => path.match(/\.([^.]+)$/)[1].toLowerCase();
const oidFor = (path) => {
  let h = "";
  for (const ch of path) h += ch.charCodeAt(0).toString(16).padStart(2, "0");
  return h.padEnd(40, "0").slice(0, 40);
};
const blobName = (oid, path) => `hs-${oid.slice(0, 16)}.${ext(path)}`;
const hexFor = (path) => {
  const e = ext(path);
  if (e === "gif") return gifHex(80, 60);
  if (e === "jpg" || e === "jpeg") return jpegHex(640, 480);
  if (e === "svg") return SVG_HEX;
  return pngHex(1234, 777);
};
const treeOut = (path, { mode = "100644", type = "blob", oid = oidFor(path), size = 2000 } = {}) =>
  `${mode} ${type} ${oid} ${String(size).padStart(7)}\t${path}\0`;

const file = (over = {}) => ({ path: "a.png", status: "modified", ...over });
const list = (over = {}) => ({ root: ROOT, head: true, on: null, files: [], ...over });

// The io of the plan's contract, recorded. opts.work[path] and opts.head[path] shape each side; opts.svg[key] is the
// checked text of "before:<path>" or "after:<path>". hold(name) makes the next call of that name wait.
function fakeIo(opts = {}) {
  const calls = [], held = new Map(), nameOf = new Map();
  const work = (path) => ({ size: 1000, mtime: MTIME, regular: true, hex: hexFor(path), ...opts.work?.[path] });
  const head = (path) => ({ oid: oidFor(path), size: 2000, hex: hexFor(path), copied: true, ...opts.head?.[path] });
  const pathOfOid = new Map();
  const script = {
    exec: (cmd, args) => {
      const path = args.at(-1);
      if (!args.includes("ls-tree")) return { stdout: "", stderr: "", code: 0 };
      const h = head(path);
      pathOfOid.set(h.oid, path);
      return { stdout: h.stdout ?? treeOut(h.treePath ?? path, h), stderr: "", code: 0 };
    },
    locate: (root, rels) => {
      const w = work(rels[0]);
      if (w.found === false) return null;
      return { rootReal: w.rootReal ?? root, real: w.real ?? `${root}/${rels[0]}`, size: w.size, mtime: w.mtime, regular: w.regular };
    },
    ensure: ({ real, name }) => {
      nameOf.set(name, `after:${real.slice(ROOT.length + 1)}`);
      const rel = real.slice(ROOT.length + 1);
      return opts.ensure ? opts.ensure(real, name) : { ok: true, copied: work(rel).copied ?? true, hex: work(rel).hex };
    },
    ensureBlob: ({ oid, name }) => {
      const path = pathOfOid.get(oid);
      nameOf.set(name, `before:${path}`);
      if (opts.ensureBlob) return opts.ensureBlob(oid, name);
      const h = head(path);
      return { ok: true, copied: h.copied, hex: h.hex, size: h.size };
    },
    cachedText: (name) => opts.svg?.[nameOf.get(name)] ?? SAFE_SVG,
    cleanCache: () => ({ removed: 0, bytes: 0 }),
  };
  const io = { calls };
  for (const key of Object.keys(script)) {
    io[key] = (...args) => {
      calls.push([key, ...args]);
      const wait = held.get(key)?.shift();
      if (!wait) return Promise.resolve().then(() => script[key](...args));
      return wait.promise.then((given) => {
        if (given.fail) throw given.fail;
        return given.value.length ? given.value[0] : script[key](...args);
      });
    };
  }
  io.hold = (key) => {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    if (!held.has(key)) held.set(key, []);
    held.get(key).push({ promise });
    return { release: (...value) => resolve({ value }), fail: (fail) => resolve({ fail }) };
  };
  return io;
}

const made = (opts, view = () => []) => {
  const io = fakeIo(opts);
  return { io, images: new ChangesImages(view, io) };
};
const callsOf = (io, name) => io.calls.filter(([n]) => n === name);
const sideOf = (body, key) => body.image.sides.find((s) => s.key === key);
const keysOf = (body) => body.image.sides.map((s) => s.key);
const treeArgs = (root, path) => [...QUIET, "--literal-pathspecs", "-C", root, "ls-tree", "-l", "-z", "HEAD", "--", path];

// Which io calls run per row status (AC2-AC5)
test("an untracked file makes no git call: only the work-tree side, through locate and ensure", async () => {
  const { io, images } = made();
  const body = await images.body(list(), file({ status: "untracked" }));
  assert.deepEqual(keysOf(body), ["after"]);
  assert.equal(body.image.status, "untracked");
  assert.equal(callsOf(io, "exec").length, 0);
  assert.equal(callsOf(io, "ensureBlob").length, 0);
  assert.equal(callsOf(io, "locate").length, 1);
  assert.deepEqual(callsOf(io, "locate")[0].slice(1), [ROOT, ["a.png"]]);
  assert.equal(callsOf(io, "ensure").length, 1);
});

test("control: a modified file makes one ls-tree call with the exact args, and a blob copy", async () => {
  const { io, images } = made();
  const body = await images.body(list(), file());
  assert.deepEqual(keysOf(body), ["before", "after"]);
  assert.equal(callsOf(io, "exec").length, 1);
  const [, cmd, args] = callsOf(io, "exec")[0];
  assert.equal(cmd, "git");
  assert.deepEqual(args, treeArgs(ROOT, "a.png"));
  assert.equal(callsOf(io, "ensureBlob").length, 1);
  assert.equal(callsOf(io, "ensure").length, 1);
});

test("an added file shows only the after side and makes no git call", async () => {
  const { io, images } = made();
  const body = await images.body(list(), file({ status: "added" }));
  assert.deepEqual(keysOf(body), ["after"]);
  assert.equal(callsOf(io, "exec").length, 0);
  assert.equal(callsOf(io, "ensureBlob").length, 0);
});

test("a deleted file shows only the before side: no locate and no ensure", async () => {
  const { io, images } = made();
  const body = await images.body(list(), file({ status: "deleted" }));
  assert.deepEqual(keysOf(body), ["before"]);
  assert.equal(body.image.status, "deleted");
  assert.equal(callsOf(io, "locate").length, 0);
  assert.equal(callsOf(io, "ensure").length, 0);
  assert.equal(callsOf(io, "exec").length, 1);
  assert.equal(callsOf(io, "ensureBlob").length, 1);
});

test("a repo with no commit (head false) shows only the after side and makes no git call", async () => {
  for (const status of ["modified", "deleted", "renamed", "conflict", "added"]) {
    const { io, images } = made();
    const body = await images.body(list({ head: false }), file({ status, from: status === "renamed" ? "o.png" : undefined }));
    assert.deepEqual(keysOf(body), ["after"], status);
    assert.equal(callsOf(io, "exec").length, 0, status);
    assert.equal(callsOf(io, "ensureBlob").length, 0, status);
  }
});

test("a conflict shows before and after", async () => {
  const { images } = made();
  assert.deepEqual(keysOf(await images.body(list(), file({ status: "conflict" }))), ["before", "after"]);
});

test("a rename reads the before side from the old path and the after side from the new one", async () => {
  const { io, images } = made();
  const body = await images.body(list(), file({ status: "renamed", path: "new.png", from: "old.png" }));
  assert.deepEqual(keysOf(body), ["before", "after"]);
  assert.deepEqual(callsOf(io, "exec")[0][2], treeArgs(ROOT, "old.png"));
  assert.deepEqual(callsOf(io, "locate")[0].slice(1), [ROOT, ["new.png"]]);
  assert.equal(callsOf(io, "ensureBlob")[0][1].oid, oidFor("old.png"));
});

test("a rename with no from reads the before side from the path", async () => {
  const { io, images } = made();
  await images.body(list(), file({ status: "renamed", path: "new.png" }));
  assert.deepEqual(callsOf(io, "exec")[0][2], treeArgs(ROOT, "new.png"));
});

test("a rename that changes the extension names each side by its own extension", async () => {
  const { images } = made();
  const body = await images.body(list(), file({ status: "renamed", path: "new.jpg", from: "old.png" }));
  assert.equal(sideOf(body, "before").name, blobName(oidFor("old.png"), "old.png"));
  assert.match(sideOf(body, "after").name, /\.jpg$/);
});

// The calls and their arguments (AC8)
test("the work-tree side is checked and named like Notes: cacheName of the real path, size and mtime", async () => {
  const { io, images } = made({ work: { "a.png": { size: 4321, mtime: 1234 } } });
  const body = await images.body(list(), file({ status: "untracked" }));
  const want = cacheName(`${ROOT}/a.png`, 4321, 1234);
  const args = callsOf(io, "ensure")[0][1];
  assert.equal(args.name, want);
  assert.equal(args.real, `${ROOT}/a.png`);
  assert.equal(args.rootReal, ROOT);
  assert.equal(args.size, 4321);
  assert.equal(args.mtime, 1234);
  const side = sideOf(body, "after");
  assert.equal(side.status, "ready");
  assert.equal(side.name, want);
  assert.ok(CACHE_FILE.test(side.name));
  assert.ok(side.rel.endsWith(`/${want}`), side.rel);
  assert.deepEqual(side.natural, { w: 1234, h: 777 });
  assert.equal(side.size, 4321);
});

test("a changed file (new mtime or new size) gets a new cache name", async () => {
  const names = [];
  for (const work of [{ mtime: 1 }, { mtime: 2 }, { mtime: 1, size: 77 }]) {
    const { images } = made({ work: { "a.png": work } });
    names.push(sideOf(await images.body(list(), file({ status: "untracked" })), "after").name);
  }
  assert.equal(new Set(names).size, 3);
});

test("the blob side is named from the blob id and asked for the root, the id and that name", async () => {
  const { io, images } = made();
  const body = await images.body(list(), file({ status: "deleted" }));
  const oid = oidFor("a.png");
  const args = callsOf(io, "ensureBlob")[0][1];
  assert.equal(args.root, ROOT);
  assert.equal(args.oid, oid);
  assert.equal(args.name, blobName(oid, "a.png"));
  const side = sideOf(body, "before");
  assert.equal(side.status, "ready");
  assert.equal(side.name, blobName(oid, "a.png"));
  assert.ok(side.rel.endsWith(`/${side.name}`));
  assert.deepEqual(side.natural, { w: 1234, h: 777 });
  assert.equal(side.size, 2000);
});

test("a hidden folder is not a reason to refuse in Changes: a tracked image under .obsidian or node_modules previews", async () => {
  for (const path of [".obsidian/plugins/x/icon.png", "node_modules/p/x.png", ".git/x.png"]) {
    const { images } = made();
    const body = await images.body(list(), file({ status: "untracked", path }));
    assert.equal(sideOf(body, "after").status, "ready", path);
  }
});

test("a link that leaves the repo is refused on the work-tree side, and the before side still shows", async () => {
  const { io, images } = made({ work: { "a.png": { real: "/elsewhere/a.png" } } });
  const body = await images.body(list(), file());
  assert.equal(sideOf(body, "after").status, "bad");
  assert.equal(callsOf(io, "ensure").length, 0);
  assert.equal(sideOf(body, "before").status, "ready");
});

test("a work-tree file that is not found or not regular is bad, with no ensure", async () => {
  for (const work of [{ found: false }, { regular: false }]) {
    const { io, images } = made({ work: { "a.png": work } });
    const body = await images.body(list(), file({ status: "untracked" }));
    assert.deepEqual(sideOf(body, "after"), { key: "after", status: "bad" }, JSON.stringify(work));
    assert.equal(callsOf(io, "ensure").length, 0);
  }
});

test("each side resolves alone: both sides start before either answers (parallel)", async () => {
  const { io, images } = made();
  const exec = io.hold("exec"), locate = io.hold("locate");
  const pending = images.body(list(), file());
  await tick();
  assert.equal(callsOf(io, "exec").length, 1, "the before side started");
  assert.equal(callsOf(io, "locate").length, 1, "the after side started without waiting for the before side");
  exec.release();
  locate.release();
  assert.deepEqual(keysOf(await pending), ["before", "after"]);
});

// The side states (AC6)
test("an image over the byte limit is large with its size and no ensure; control: exactly the limit is ready", async () => {
  const over = LIMITS.imageBytes + 1;
  const { io, images } = made({ work: { "a.png": { size: over } }, head: { "a.png": { size: over } } });
  const body = await images.body(list(), file());
  assert.deepEqual(sideOf(body, "after"), { key: "after", status: "large", size: over });
  assert.deepEqual(sideOf(body, "before"), { key: "before", status: "large", size: over });
  assert.equal(callsOf(io, "ensure").length, 0);
  assert.equal(callsOf(io, "ensureBlob").length, 0);
  const at = made({ work: { "a.png": { size: LIMITS.imageBytes } }, head: { "a.png": { size: LIMITS.imageBytes } } });
  const ok = await at.images.body(list(), file());
  assert.equal(sideOf(ok, "after").status, "ready");
  assert.equal(sideOf(ok, "before").status, "ready");
});

test("one side too large does not stop the other", async () => {
  const { images } = made({ head: { "a.png": { size: LIMITS.imageBytes + 5 } } });
  const body = await images.body(list(), file());
  assert.equal(sideOf(body, "before").status, "large");
  assert.equal(sideOf(body, "after").status, "ready");
});

test("a copy with a header that is no image is bad on each side", async () => {
  const { images } = made({ work: { "a.png": { hex: "00112233445566778899" } }, head: { "a.png": { hex: "ffffffffffffffff" } } });
  const body = await images.body(list(), file());
  assert.deepEqual(sideOf(body, "after"), { key: "after", status: "bad" });
  assert.deepEqual(sideOf(body, "before"), { key: "before", status: "bad" });
});

test("a git LFS pointer as the HEAD blob is bad on the before side and the after side shows", async () => {
  const pointer = Buffer.from("version https://git-lfs.github.com/spec/v1\noid sha256:aa\nsize 9\n").toString("hex");
  const { images } = made({ head: { "a.png": { hex: pointer } } });
  const body = await images.body(list(), file());
  assert.equal(sideOf(body, "before").status, "bad");
  assert.equal(sideOf(body, "after").status, "ready");
});

test("an image over MAX_PIXELS is bad; control: exactly MAX_PIXELS is ready", async () => {
  const wide = pngHex(10000, MAX_PIXELS / 10000 + 1);
  const exact = pngHex(10000, MAX_PIXELS / 10000);
  const bad = made({ work: { "a.png": { hex: wide } }, head: { "a.png": { hex: wide } } });
  const body = await bad.images.body(list(), file());
  assert.equal(sideOf(body, "after").status, "bad");
  assert.equal(sideOf(body, "before").status, "bad");
  const ok = made({ work: { "a.png": { hex: exact } }, head: { "a.png": { hex: exact } } });
  const fine = await ok.images.body(list(), file());
  assert.equal(sideOf(fine, "after").status, "ready");
  assert.equal(sideOf(fine, "before").status, "ready");
});

test("a header with a zero size is not an image that may be shown", async () => {
  const { images } = made({ work: { "a.png": { hex: pngHex(0, 0) } } });
  assert.equal(sideOf(await images.body(list(), file({ status: "untracked" })), "after").status, "bad");
});

test("an unsafe SVG is bad; control: a safe SVG is ready", async () => {
  const { images } = made({ svg: { "after:a.svg": UNSAFE_SVG, "before:a.svg": SAFE_SVG } });
  const body = await images.body(list(), file({ path: "a.svg" }));
  assert.deepEqual(sideOf(body, "after"), { key: "after", status: "bad" });
  assert.equal(sideOf(body, "before").status, "ready");
});

// A lone SVG side that fails gives null (Decision 6, tested below): each failing side is checked next to a ready one.
test("an SVG over 1 MiB is bad on the work-tree side; control: exactly 1 MiB is ready", async () => {
  const over = made({ work: { "a.svg": { size: MIB + 1 } } });
  const body = await over.images.body(list(), file({ path: "a.svg" }));
  assert.equal(sideOf(body, "after").status, "bad");
  assert.equal(sideOf(body, "before").status, "ready");
  const at = made({ work: { "a.svg": { size: MIB } } });
  assert.equal(sideOf(await at.images.body(list(), file({ path: "a.svg" })), "after").status, "ready");
});

test("an SVG over 1 MiB is bad on the before side; control: exactly 1 MiB is ready", async () => {
  const over = made({ head: { "a.svg": { size: MIB + 1 } } });
  const body = await over.images.body(list(), file({ path: "a.svg" }));
  assert.equal(sideOf(body, "before").status, "bad");
  assert.equal(sideOf(body, "after").status, "ready");
  const at = made({ head: { "a.svg": { size: MIB } } });
  assert.equal(sideOf(await at.images.body(list(), file({ path: "a.svg" })), "before").status, "ready");
});

test("an SVG whose checked text is over 1 MiB is bad", async () => {
  const { images } = made({ svg: { "after:a.svg": `${SAFE_SVG}${" ".repeat(MIB)}` } });
  const body = await images.body(list(), file({ path: "a.svg" }));
  assert.equal(sideOf(body, "after").status, "bad");
  assert.equal(sideOf(body, "before").status, "ready");
});

test("an SVG whose text cannot be read is bad", async () => {
  const { io, images } = made();
  const read = io.cachedText;
  const blob = blobName(oidFor("a.svg"), "a.svg");
  io.cachedText = (name) => (name === blob ? read(name) : Promise.resolve(null));
  const body = await images.body(list(), file({ path: "a.svg" }));
  assert.equal(sideOf(body, "after").status, "bad");
  assert.equal(sideOf(body, "before").status, "ready");
});

test("an SVG with no side ready gives null; control: one side ready gives a body", async () => {
  const none = made({ svg: { "after:a.svg": UNSAFE_SVG, "before:a.svg": UNSAFE_SVG } });
  assert.equal(await none.images.body(list(), file({ path: "a.svg" })), null);
  const lone = made({ svg: { "after:a.svg": UNSAFE_SVG } });
  assert.equal(await lone.images.body(list(), file({ status: "untracked", path: "a.svg" })), null);
  const one = made({ svg: { "after:a.svg": UNSAFE_SVG, "before:a.svg": SAFE_SVG } });
  const body = await one.images.body(list(), file({ path: "a.svg" }));
  assert.ok(body?.image);
  assert.equal(sideOf(body, "before").status, "ready");
});

test("an SVG too large (no side ready) gives null as well", async () => {
  const { images } = made({ work: { "a.svg": { size: MIB + 1 } } });
  assert.equal(await images.body(list(), file({ status: "untracked", path: "a.svg" })), null);
});

test("a raster image with no side ready still gives a body with a bad notice for each side", async () => {
  const { images } = made({ work: { "a.png": { hex: "00" } }, head: { "a.png": { hex: "00" } } });
  const body = await images.body(list(), file());
  assert.ok(body?.image);
  assert.deepEqual(body.image.sides.map((s) => s.status), ["bad", "bad"]);
});

test("every raster extension, in any case, is a picture: png jpg jpeg gif webp", async () => {
  for (const path of ["a.PNG", "b.jpg", "c.JPeG", "d.gif"]) {
    const { images } = made();
    const body = await images.body(list(), file({ status: "untracked", path }));
    assert.equal(sideOf(body, "after").status, "ready", path);
  }
});

// The tree answer of git (a non-blob answer is a bad before side, the after side still shows)
test("a tree answer that is not one blob record is a bad before side; control: the good record is ready", async () => {
  const path = "a.png", oid = oidFor(path);
  const cases = {
    link: { stdout: treeOut(path, { mode: "120000" }) },
    folder: { stdout: treeOut(path, { mode: "040000", type: "tree", size: "-" }) },
    submodule: { stdout: treeOut(path, { mode: "160000", type: "commit", size: "-" }) },
    "another path": { stdout: treeOut("b.png") },
    empty: { stdout: "" },
    "size -": { stdout: treeOut(path, { size: "-" }) },
    "cut record": { stdout: `100644 blob ${oid}` },
    "bad id": { stdout: treeOut(path, { oid: "zz".repeat(20) }) },
    "two records": { stdout: treeOut(path) + treeOut(path) },
  };
  for (const [label, head] of Object.entries(cases)) {
    const { io, images } = made({ head: { [path]: head } });
    const body = await images.body(list(), file());
    assert.deepEqual(sideOf(body, "before"), { key: "before", status: "bad" }, label);
    assert.equal(callsOf(io, "ensureBlob").length, 0, `${label}: no blob copy`);
    assert.equal(sideOf(body, "after").status, "ready", `${label}: the after side shows`);
  }
  const good = made();
  assert.equal(sideOf(await good.images.body(list(), file()), "before").status, "ready");
});

test("an executable blob (100755) and a sha256 id are accepted", async () => {
  const path = "a.png";
  for (const head of [{ mode: "100755" }, { oid: "ab".repeat(32) }]) {
    const { images } = made({ head: { [path]: { stdout: treeOut(path, head), ...head } } });
    assert.equal(sideOf(await images.body(list(), file({ status: "deleted" })), "before").status, "ready", JSON.stringify(head));
  }
});

test("the tree record of a path with a tab is read as that path", async () => {
  const path = "d/a\tb.png";
  const { images } = made({ head: { [path]: { oid: oidFor("tab") } } });
  assert.equal(sideOf(await images.body(list(), file({ status: "deleted", path })), "before").status, "ready");
});

// io that fails: never throws, the side is bad
test("each io function that rejects makes its side bad and never throws", async () => {
  const boom = () => { throw new Error("boom"); };
  const cases = [
    ["exec", "before", {}],
    ["locate", "after", {}],
    ["ensure", "after", {}],
    ["ensureBlob", "before", {}],
    ["cachedText", "after", { path: "a.svg", only: "after" }],
  ];
  for (const [name, side, extra] of cases) {
    for (const mode of ["rejects", "throws"]) {
      const { io, images } = made();
      const fail = mode === "rejects" ? () => Promise.reject(new Error("boom")) : boom;
      // cachedText fails on the after side only, so the SVG keeps a ready side and a body.
      const blob = blobName(oidFor("a.svg"), "a.svg"), read = io[name];
      io[name] = extra.only ? (n, ...rest) => (n === blob ? read(n, ...rest) : fail()) : fail;
      const { only: _, ...over } = extra;
      const body = await images.body(list(), file({ path: "a.png", ...over }));
      const other = side === "before" ? "after" : "before";
      if (extra.path) {
        // An SVG with a bad side and a good one: the body exists and the failed side is bad.
        assert.ok(body?.image, `${name} ${mode}`);
      }
      assert.deepEqual(sideOf(body, side), { key: side, status: "bad" }, `${name} ${mode}`);
      assert.equal(sideOf(body, other).status, "ready", `${name} ${mode}: the other side shows`);
    }
  }
});

test("an io answer of a wrong shape makes its side bad", async () => {
  const answers = [
    ["locate", [undefined, null, 42, "x", { real: 5 }]],
    ["ensure", [undefined, null, 42, { ok: false }, { ok: false, reason: "cache" }, { ok: true }, { ok: true, copied: true }]],
    ["ensureBlob", [undefined, null, 42, { ok: false, reason: "gone" }, { ok: false, reason: "large" }, { ok: true }, { ok: true, copied: true }]],
    ["exec", [undefined, null, 42, {}, { stdout: 5 }]],
  ];
  for (const [name, list_] of answers) {
    for (const answer of list_) {
      const { io, images } = made();
      io[name] = () => Promise.resolve(answer);
      const body = await images.body(list(), file());
      const side = name === "locate" || name === "ensure" ? "after" : "before";
      assert.equal(sideOf(body, side).status, "bad", `${name} ${JSON.stringify(answer)}`);
    }
  }
});

test("a cleanCache that rejects or throws does not fail the body", async () => {
  for (const fail of [() => Promise.reject(new Error("x")), () => { throw new Error("x"); }]) {
    const { io, images } = made();
    io.cleanCache = fail;
    const body = await images.body(list(), file());
    assert.equal(sideOf(body, "after").status, "ready");
  }
});

test("a throwing view does not stop a body", async () => {
  const { images } = made({}, () => { throw new Error("no view"); });
  assert.ok((await images.body(list(), file())).image);
});

// One copy per cache name in flight
test("two reads of the same file at once make one ensure and one ensureBlob; both get the same states", async () => {
  const { io, images } = made();
  const copy = io.hold("ensure"), blob = io.hold("ensureBlob");
  const first = images.body(list(), file());
  const second = images.body(list(), file());
  await tick();
  assert.equal(callsOf(io, "ensure").length, 1);
  assert.equal(callsOf(io, "ensureBlob").length, 1);
  copy.release();
  blob.release();
  const [a, b] = await Promise.all([first, second]);
  assert.deepEqual(a, b);
  assert.equal(callsOf(io, "ensure").length, 1);
  assert.equal(callsOf(io, "ensureBlob").length, 1);
});

test("control: two different files at once make one ensure each", async () => {
  const { io, images } = made();
  const copy = io.hold("ensure");
  const other = io.hold("ensure");
  const first = images.body(list(), file({ status: "untracked", path: "a.png" }));
  const second = images.body(list(), file({ status: "untracked", path: "b.png" }));
  await tick();
  assert.equal(callsOf(io, "ensure").length, 2);
  copy.release();
  other.release();
  await Promise.all([first, second]);
});

test("after a copy ends, the same name can be copied again", async () => {
  const { io, images } = made();
  await images.body(list(), file({ status: "untracked" }));
  await images.body(list(), file({ status: "untracked" }));
  assert.equal(callsOf(io, "ensure").length, 2);
});

test("a copy that fails frees its name: the next read tries again", async () => {
  const { io, images } = made();
  const copy = io.hold("ensure");
  const first = images.body(list(), file({ status: "untracked" }));
  await tick();
  copy.fail(new Error("boom"));
  assert.equal(sideOf(await first, "after").status, "bad");
  assert.equal(sideOf(await images.body(list(), file({ status: "untracked" })), "after").status, "ready");
  assert.equal(callsOf(io, "ensure").length, 2);
});

// The cleanup after a copy
test("cleanCache runs after a copy, with a keep that has the shown names, and not after a hit", async () => {
  const { io, images } = made({ work: { "a.png": { copied: true } }, head: { "a.png": { copied: true } } });
  const body = await images.body(list(), file());
  await tick();
  const runs = callsOf(io, "cleanCache");
  assert.ok(runs.length >= 1 && runs.length <= 2, `one cleanup per body: ${runs.length}`);
  const keep = runs.at(-1)[1];
  assert.ok(keep instanceof Set);
  for (const side of body.image.sides) assert.ok(keep.has(side.name), side.name);

  const hit = made({ work: { "a.png": { copied: false } }, head: { "a.png": { copied: false } } });
  await hit.images.body(list(), file());
  await tick();
  assert.equal(callsOf(hit.io, "cleanCache").length, 0, "a hit writes nothing, so nothing to trim");
});

test("one copied side is enough for one cleanup; the cleanup runs once for one copy", async () => {
  const { io, images } = made({ work: { "a.png": { copied: true } }, head: { "a.png": { copied: false } } });
  await images.body(list(), file());
  await tick();
  assert.equal(callsOf(io, "cleanCache").length, 1);
});

test("a failed copy does not start a cleanup", async () => {
  const { io, images } = made({ ensure: () => ({ ok: false, reason: "copy" }) });
  await images.body(list(), file({ status: "untracked" }));
  await tick();
  assert.equal(callsOf(io, "cleanCache").length, 0);
});

// holds() and keep()
test("holds: a name in flight is held, and not held once the copy failed", async () => {
  const { io, images } = made();
  const copy = io.hold("ensure");
  const pending = images.body(list(), file({ status: "untracked" }));
  await tick();
  const name = callsOf(io, "ensure")[0][1].name;
  assert.equal(images.holds(name), true);
  assert.equal(images.keep().has(name), true);
  copy.fail(new Error("boom"));
  await pending;
  assert.equal(images.holds(name), false);
  assert.equal(images.keep().has(name), false);
});

test("holds: the names of the last body, and only the last body", async () => {
  const { images } = made();
  const first = await images.body(list(), file({ status: "untracked", path: "a.png" }));
  const a = sideOf(first, "after").name;
  assert.equal(images.holds(a), true);
  assert.equal(images.holds("hs-0000000000000000.png"), false);
  const second = await images.body(list(), file({ path: "b.png" }));
  const b = [sideOf(second, "before").name, sideOf(second, "after").name];
  for (const name of b) assert.equal(images.holds(name), true, name);
  assert.equal(images.holds(a), false, "the older body is let go");
});

test("holds: a name in a body the view holds, false after the view drops it", async () => {
  let kept = [];
  const { images } = made({}, () => kept);
  const old = await images.body(list(), file({ status: "untracked", path: "a.png" }));
  const a = sideOf(old, "after").name;
  await images.body(list(), file({ status: "untracked", path: "b.png" }));
  assert.equal(images.holds(a), false, "the view does not hold it yet");
  kept = [old];
  assert.equal(images.holds(a), true);
  assert.equal(images.keep().has(a), true);
  kept = [];
  assert.equal(images.holds(a), false);
  assert.equal(images.keep().has(a), false);
});

test("holds: a view with bodies that are not images changes nothing and never throws", async () => {
  const { images } = made({}, () => [null, undefined, { hunks: [] }, { notice: "x" }, { loading: true }, { image: { status: "modified", sides: [{ key: "after", status: "bad" }] } }]);
  assert.equal(images.holds("hs-0000000000000000.png"), false);
  assert.equal(images.keep().size, 0);
});

test("holds: a name that is not a string is not held", async () => {
  const { images } = made();
  await images.body(list(), file({ status: "untracked" }));
  for (const name of [undefined, null, 5, {}, ""]) assert.equal(images.holds(name), false);
});

test("keep: the same names as holds, as a Set", async () => {
  const { images } = made();
  const body = await images.body(list(), file());
  const keep = images.keep();
  assert.ok(keep instanceof Set);
  assert.deepEqual([...keep].sort(), body.image.sides.map((s) => s.name).sort());
  for (const name of keep) assert.equal(images.holds(name), true);
});

test("an image the list row names but whose body failed holds no name", async () => {
  const { images } = made({ work: { "a.png": { hex: "00" } } });
  await images.body(list(), file({ status: "untracked" }));
  assert.equal(images.keep().size, 0);
});
