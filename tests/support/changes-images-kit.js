// The test kit of the Changes image diff (plan herdsidian-changes-images, TA4): a fake image io with held calls, the header
// bytes of an image as hex, and a mounted Changes tab (one or two columns) that draws its diff through that io.
// It has no assertion and no product logic: it never computes a layout, a label, a box or a cache name.
// images-pre.js comes first: it sets the image() stub before any kit loads the mods. The mount is the one of the
// Changes IDE tests (changes-ide-kit.js), so one and two columns work the same way; this kit gives everything of it again.
import "./images-pre.js";
import { createHash } from "node:crypto";
import { crc32 } from "node:zlib";
import { state, settle, findById, walk, texts, fakeChanges, fakeOps, mountBoth, size } from "./changes-ide-kit.js";

export * from "./changes-ide-kit.js";

export const ROOT = "/work/repo";
export const CACHE = "herdsidian-cache/images";
export const IO_NAMES = ["exec", "locate", "ensure", "ensureBlob", "cachedText", "cleanCache"];
export const PATCH = ["diff --git a/f.svg b/f.svg", "index 1111111..2222222 100644", "--- a/f.svg", "+++ b/f.svg", "@@ -1 +1 @@", "-a", "+b", ""].join("\n");

// ---- Image header bytes (as hex, the way the io gives them) ----

const u32 = (n) => n.toString(16).padStart(8, "0");

// The signature and the IHDR chunk (8-bit RGBA) with its real CRC.
export function pngHex(w, h) {
  const body = Buffer.from(`49484452${u32(w)}${u32(h)}0806000000`, "hex");
  return `89504e470d0a1a0a0000000d${body.toString("hex")}${u32(crc32(body))}`;
}

// "<svg" as bytes: not a raster header, so the type is decided by the cached text.
export const SVG_HEX = "3c737667";
export const svgText = (w = 100, h = 50) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}"/></svg>`;
export const UNSAFE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>';

// An image the fake disk or the fake git object has: pixels, file size and mtime. hex and text override what the io answers.
export const img = (w, h, bytes = 35021, extra = {}) => ({ w, h, size: bytes, mtime: 1700000001, ...extra });

// A 40-hex blob id for a path, so a test can read the id the io gave.
export const oidOf = (path) => createHash("sha1").update(`head:${path}`).digest("hex");

// ---- The fake io ----

const hexOf = (spec) => spec.hex ?? (spec.text !== undefined ? SVG_HEX : pngHex(spec.w, spec.h));

// The io of the plan's contract, recorded as [name, ...args]. The disk is `work` ({ [path]: spec | null }) and the commit is
// `head` ({ [path]: spec | null }), read when a call runs, so a test can change a file between two reads.
// - exec answers `ls-tree` from `head` (a record of the same format as git's -l -z), or from tree[path] when a test gives the raw text.
// - script[name] replaces one function: a value, or a function of the arguments (it may return a promise or throw).
// - hold(name) makes the next call of that name wait until release(value); with no value it gets the normal answer.
export function fakeImageIo({ work = {}, head = {}, tree = {}, script = {} } = {}) {
  const calls = [], held = new Map(), cached = new Map();
  const io = { calls, work, head, tree };
  const byOid = () => Object.fromEntries(Object.entries(io.head).filter(([, spec]) => spec).map(([path, spec]) => [oidOf(path), spec]));
  const record = (path, spec) => `${spec.mode ?? "100644"} ${spec.type ?? "blob"} ${spec.oid ?? oidOf(path)} ${String(spec.size).padStart(7)}\t${path}\0`;
  const normal = {
    exec: (_cmd, args) => {
      if (!args.includes("ls-tree")) return { stdout: "", stderr: "", code: 0 };
      const path = args.at(-1);
      const out = path in io.tree ? io.tree[path] : io.head[path] ? record(path, io.head[path]) : "";
      return { stdout: out, stderr: "", code: 0 };
    },
    locate: (root, rels) => {
      const spec = io.work[rels[0]];
      if (!spec) return null;
      return { rootReal: root, real: spec.real ?? `${root}/${rels[0]}`, regular: spec.regular ?? true, size: spec.size, mtime: spec.mtime };
    },
    ensure: ({ rootReal, real, name }) => {
      const spec = io.work[real.slice(rootReal.length + 1)];
      if (!spec) return { ok: false, reason: "gone" };
      cached.set(name, spec.text);
      return { ok: true, copied: spec.copied ?? true, hex: hexOf(spec), size: spec.size };
    },
    ensureBlob: ({ oid, name }) => {
      const spec = byOid()[oid];
      if (!spec) return { ok: false, reason: "gone" };
      cached.set(name, spec.text);
      return { ok: true, copied: spec.copied ?? true, hex: hexOf(spec), size: spec.size };
    },
    cachedText: (name) => cached.get(name) ?? null,
    cleanCache: () => ({ bytes: 0 }),
  };
  const answer = (name, args) => {
    const given = name in script ? script[name] : normal[name];
    return typeof given === "function" ? given(...args) : given;
  };
  for (const name of IO_NAMES) {
    io[name] = (...args) => {
      calls.push([name, ...args]);
      const wait = held.get(name)?.shift();
      if (!wait) return Promise.resolve().then(() => answer(name, args));
      return wait.promise.then((given) => (given.length ? given[0] : answer(name, args)));
    };
  }
  io.hold = (name) => {
    if (!IO_NAMES.includes(name)) throw new Error(`fakeImageIo: no io function ${name}`);
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    if (!held.has(name)) held.set(name, []);
    held.get(name).push({ promise });
    return { release: (...value) => resolve(value) };
  };
  io.of = (name) => calls.filter(([n]) => n === name).map(([, ...args]) => args);
  return io;
}

// ---- The mounted tab ----

async function waitFor(fn, what) {
  for (let i = 0; i < 60; i++) {
    const value = fn();
    if (value) return value;
    await settle();
  }
  throw new Error(`timed out waiting for ${what}`);
}
export { waitFor };

// A Changes tab on a file table, with the fake image io set on its image holder (when the tab has one yet). The patch read
// answers `patch`; the file read of a text file answers a short text. Returns { m, fake, io, log, patches, render }.
//   table: fakeChanges' table. work, head, tree, script: fakeImageIo's. on: the machine of a remote repo. head: false is no commit.
//   noCommit: true for a repo with no commit.
export async function imageScene({ table = {}, work = {}, head = {}, tree = {}, script = {}, theme, patch = PATCH, noCommit = false, on = null } = {}) {
  const ops = fakeOps();
  const opRead = state.readTextFile;
  const fake = fakeChanges({ root: ROOT, table, ...(noCommit ? { head: null } : {}), ...(on ? { on } : {}) });
  const log = [], patches = [];
  const inner = state.exec;
  state.exec = async (cmd, args, opts = {}) => {
    log.push([cmd, args, opts]);
    if (cmd === "git" && args.includes("-U3")) {
      patches.push(args.at(-1));
      return { stdout: patch, stderr: "", code: 0 };
    }
    return inner(cmd, args, opts);
  };
  state.readTextFile = async (path, opts) => {
    if (path.includes("/.git/")) return opRead(path, opts);
    return "alpha\nbeta\n";
  };
  const io = fakeImageIo({ work, head, tree, script });
  const m = mountBoth(theme ? { theme } : {});
  if (m.changes.images) m.changes.images.io = io;
  const render = () => m.render("changes");
  render();
  await settle();
  return { m, fake, io, log, patches, ops, render };
}

// Opens the row of `path`; resolves with the tree when the diff shows (an image, text or a notice, no loading text).
export async function openImage(s, path) {
  s.m.click(findById(s.render(), `change-${path}`));
  return waitFor(() => {
    const t = s.render();
    return (findById(t, "diff-image") || findById(t, "diff-code") || findById(t, "diff-notice")) && !texts(t).includes("Loading diff…") && t;
  }, `the diff of ${path}`);
}

// Sets the width of the one-column tab (window px) and draws again.
export function widthTo(s, width) {
  size(s.m, s.render(), width);
  return s.render();
}

// ---- Readers of a tree ----

const lastArg = (node, name) => node.calls.findLast(([n]) => n === name)?.[1][0];

// Every image() node inside the image body: its path and the last w() and h() it was given, in tree order.
export const imagesIn = (tree) => {
  const body = findById(tree, "diff-image");
  return body ? walk(body).filter((n) => n.kind === "image").map((n) => ({ path: n.arg, w: lastArg(n, "w"), h: lastArg(n, "h") })) : [];
};
export const sideIds = (tree) => ["before", "after"].filter((key) => findById(tree, `diff-image-${key}`));
export const labelOf = (tree, key) => texts(findById(tree, `diff-image-label-${key}`) ?? { kids: [] }).join("");
export const metaOf = (tree, key) => texts(findById(tree, `diff-image-meta-${key}`) ?? { kids: [] }).join("");
export const noticeOf = (tree, key) => {
  const node = findById(tree, `diff-image-notice-${key}`);
  return node ? texts(node).join("") : null;
};
// The cache names of the copies the io was asked for.
export const workNames = (io) => io.of("ensure").map(([args]) => args.name);
export const blobNames = (io) => io.of("ensureBlob").map(([args]) => args.name);
