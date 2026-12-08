import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isImagePath, previews, imageSides, treeArgs, parseTree, imageModel, sideLabel, sideText, metaText, namesOf,
} from "../mods/herdsidian/changes-images.js";
import { classify, blobCacheName, OID, CACHE_FILE } from "../mods/herdsidian/image-resolve.js";
import { QUIET } from "../mods/herdsidian/changes.js";
import { IMAGE_EXT, LIMITS } from "../mods/herdsidian/note-images.js";
import { HIDDEN } from "../mods/herdsidian/notes.js";

// Pure rules of images in the Changes tab diff (AC1-AC10 model side).

const OID40 = "0123456789abcdef0123456789abcdef01234567";
const OID64 = "0123456789abcdef".repeat(4);

// ---- isImagePath (AC1)

test("isImagePath: each IMAGE_EXT in lower, upper and mixed case, with and without folders", () => {
  assert.ok(IMAGE_EXT.length > 0);
  for (const ext of IMAGE_EXT) {
    const mixed = ext.split("").map((c, i) => (i % 2 ? c : c.toUpperCase())).join("");
    for (const e of [ext, ext.toUpperCase(), mixed]) {
      assert.equal(isImagePath(`a.${e}`), true, `a.${e}`);
      assert.equal(isImagePath(`sub/dir/a b.${e}`), true, `sub/dir/a b.${e}`);
    }
  }
});

test("isImagePath: controls are not images", () => {
  for (const path of ["a.png.txt", "a", "png", "a.bin", "a.pngx", "a.png/b", "dir.png/file", "a.", ""]) {
    assert.equal(isImagePath(path), false, JSON.stringify(path));
  }
});

// ---- previews (AC7)

test("previews: an image in a local repo is true", () => {
  assert.equal(previews({ path: "a.png" }, { on: null }), true);
  assert.equal(previews({ path: "a.PNG" }, {}), true, "no on at all is local");
});

test("previews: a remote repo (on is set) is false, the control is local", () => {
  assert.equal(previews({ path: "a.png" }, { on: null }), true, "control");
  assert.equal(previews({ path: "a.png" }, { on: "ssh-host" }), false);
  assert.equal(previews({ path: "a.png" }, { on: { id: 1 } }), false);
});

test("previews: a file that is not an image is false", () => {
  assert.equal(previews({ path: "a.bin" }, { on: null }), false);
  assert.equal(previews({ path: "a.png.txt" }, { on: null }), false);
});

// ---- imageSides (AC2-AC5)

const side = (key, path) => ({ key, path });

test("imageSides: no commit (head false) gives only the after side, for every status", () => {
  for (const status of ["untracked", "added", "deleted", "renamed", "modified", "conflict"]) {
    assert.deepEqual(imageSides({ path: "a.png", status }, false), [side("after", "a.png")], status);
  }
  assert.deepEqual(imageSides({ path: "b.png", from: "a.png", status: "renamed" }, false), [side("after", "b.png")]);
});

test("imageSides: untracked and added give only after", () => {
  assert.deepEqual(imageSides({ path: "a.png", status: "untracked" }, true), [side("after", "a.png")]);
  assert.deepEqual(imageSides({ path: "a.png", status: "added" }, true), [side("after", "a.png")]);
});

test("imageSides: deleted gives only before, with the control of modified giving both", () => {
  assert.deepEqual(imageSides({ path: "a.png", status: "modified" }, true), [side("before", "a.png"), side("after", "a.png")], "control");
  assert.deepEqual(imageSides({ path: "a.png", status: "deleted" }, true), [side("before", "a.png")]);
});

test("imageSides: modified and conflict give before then after, same path", () => {
  for (const status of ["modified", "conflict"]) {
    assert.deepEqual(imageSides({ path: "d/a.png", status }, true), [side("before", "d/a.png"), side("after", "d/a.png")], status);
  }
});

test("imageSides: renamed reads before from `from`, after from the path", () => {
  assert.deepEqual(
    imageSides({ path: "new.png", from: "old.png", status: "renamed" }, true),
    [side("before", "old.png"), side("after", "new.png")],
  );
});

test("imageSides: renamed with no `from` uses the path for both sides", () => {
  assert.deepEqual(
    imageSides({ path: "a.png", status: "renamed" }, true),
    [side("before", "a.png"), side("after", "a.png")],
  );
  assert.deepEqual(
    imageSides({ path: "a.png", from: null, status: "renamed" }, true),
    [side("before", "a.png"), side("after", "a.png")],
  );
});

test("imageSides: `from` is ignored for a status that is not renamed", () => {
  assert.deepEqual(
    imageSides({ path: "a.png", from: "old.png", status: "modified" }, true),
    [side("before", "a.png"), side("after", "a.png")],
  );
});

// ---- treeArgs

test("treeArgs: the exact array", () => {
  assert.deepEqual(
    treeArgs("/repo", "d/a.png"),
    [...QUIET, "--literal-pathspecs", "-C", "/repo", "ls-tree", "-l", "-z", "HEAD", "--", "d/a.png"],
  );
  assert.deepEqual(treeArgs("/r", "a*.png").slice(0, QUIET.length), QUIET);
  assert.equal(treeArgs("/r", "a*.png").at(-1), "a*.png", "the path is passed as it is, as one argument");
});

test("treeArgs: a path that looks like an option or a pathspec stays one argument after `--`", () => {
  const args = treeArgs("/r", "--help");
  assert.equal(args.at(-1), "--help");
  assert.equal(args.at(-2), "--");
  assert.equal(treeArgs("/r", ":(top)x.png").at(-1), ":(top)x.png");
});

// ---- parseTree

const record = (mode, type, oid, size, path) => `${mode} ${type} ${oid} ${String(size).padStart(7)}\t${path}\0`;

test("parseTree: a 100644 blob gives its oid and numeric size (control for the refusals)", () => {
  assert.deepEqual(parseTree(record("100644", "blob", OID40, 1234, "a.png"), "a.png"), { oid: OID40, size: 1234 });
});

test("parseTree: a 100755 blob is accepted", () => {
  assert.deepEqual(parseTree(record("100755", "blob", OID40, 9, "a.png"), "a.png"), { oid: OID40, size: 9 });
});

test("parseTree: a 64-hex id (sha256 repo) is accepted", () => {
  assert.deepEqual(parseTree(record("100644", "blob", OID64, 5, "a.png"), "a.png"), { oid: OID64, size: 5 });
});

test("parseTree: a link (120000) is refused", () => {
  assert.equal(parseTree(record("120000", "blob", OID40, 5, "a.png"), "a.png"), null);
});

test("parseTree: a folder (type tree) is refused", () => {
  assert.equal(parseTree(record("040000", "tree", OID40, "-", "a.png"), "a.png"), null);
});

test("parseTree: a submodule (commit) is refused", () => {
  assert.equal(parseTree(record("160000", "commit", OID40, "-", "a.png"), "a.png"), null);
});

test("parseTree: a record for another path is refused", () => {
  assert.equal(parseTree(record("100644", "blob", OID40, 5, "b.png"), "a.png"), null);
  assert.equal(parseTree(record("100644", "blob", OID40, 5, "dir/a.png"), "a.png"), null);
  assert.equal(parseTree(record("100644", "blob", OID40, 5, "A.png"), "a.png"), null, "case matters");
});

test("parseTree: empty output (a missing path) is refused", () => {
  assert.equal(parseTree("", "a.png"), null);
  assert.equal(parseTree("\0", "a.png"), null);
});

test("parseTree: a size of - is refused even for a blob", () => {
  assert.equal(parseTree(record("100644", "blob", OID40, "-", "a.png"), "a.png"), null);
});

test("parseTree: a size that is not a number is refused", () => {
  assert.equal(parseTree(record("100644", "blob", OID40, "12x", "a.png"), "a.png"), null);
  assert.equal(parseTree(record("100644", "blob", OID40, "-5", "a.png"), "a.png"), null);
});

test("parseTree: a bad id is refused (short, long, upper case, not hex)", () => {
  for (const oid of [OID40.slice(1), OID40 + "0", OID40.toUpperCase(), "z".repeat(40), OID64.slice(1)]) {
    assert.equal(parseTree(record("100644", "blob", oid, 5, "a.png"), "a.png"), null, oid);
  }
});

test("parseTree: another mode is refused (100664, 100600, 0)", () => {
  for (const mode of ["100664", "100600", "000000", "100", ""]) {
    assert.equal(parseTree(record(mode, "blob", OID40, 5, "a.png"), "a.png"), null, mode);
  }
});

test("parseTree: a cut record is refused", () => {
  const whole = record("100644", "blob", OID40, 5, "a.png");
  for (const cut of [whole.slice(0, 10), whole.slice(0, 50), `100644 blob ${OID40}`, `100644 blob ${OID40}      5`]) {
    assert.equal(parseTree(cut, "a.png"), null, JSON.stringify(cut));
  }
});

test("parseTree: a path with a tab and a newline reads whole", () => {
  const path = "d/we\tird\nname.png";
  assert.deepEqual(parseTree(record("100644", "blob", OID40, 77, path), path), { oid: OID40, size: 77 });
  assert.equal(parseTree(record("100644", "blob", OID40, 77, path), "d/we"), null);
  assert.equal(parseTree(record("100644", "blob", OID40, 77, path), "d/we\tird"), null);
});

test("parseTree: more than one record is refused", () => {
  const two = record("100644", "blob", OID40, 5, "a.png") + record("100644", "blob", OID40, 5, "a.png");
  assert.equal(parseTree(two, "a.png"), null);
});

test("parseTree: never throws on odd input", () => {
  for (const bad of [null, undefined, 5, {}, "\t", "\t\0", " \t "]) {
    assert.doesNotThrow(() => parseTree(bad, "a.png"));
    assert.equal(parseTree(bad, "a.png"), null);
  }
});

// ---- imageModel (AC3, AC10)

const NAT = { w: 1234, h: 777 };
const ready = (key, extra = {}) => ({ key, status: "ready", rel: `herdsidian-cache/images/hs-${key}.png`, name: `hs-${key}.png`, natural: NAT, size: 35021, ...extra });
const body = (...sides) => ({ status: "modified", sides });
const two = body(ready("before"), ready("after"));

test("imageModel: two sides at 519 is a stack, at 520 is a row", () => {
  assert.equal(imageModel(two, 519).layout, "stack");
  assert.equal(imageModel(two, 520).layout, "row");
  assert.equal(imageModel(two, 760).layout, "row");
});

test("imageModel: an unknown width is a stack", () => {
  for (const w of [null, undefined, NaN, 0]) assert.equal(imageModel(two, w).layout, "stack", String(w));
});

test("imageModel: one side is a stack at any width", () => {
  assert.equal(imageModel(body(ready("after")), 900).layout, "stack");
  assert.equal(imageModel(body(ready("before")), 900).layout, "stack");
});

test("imageModel: boxes at 500 (stack, column 476) and 760 (row, column 362) for 1234 x 777", () => {
  const stack = imageModel(two, 500);
  assert.equal(stack.layout, "stack");
  for (const s of stack.sides) {
    assert.equal(s.kind, "image");
    assert.equal(s.w, 476);
    assert.equal(s.h, 300);
  }
  const row = imageModel(two, 760);
  assert.equal(row.layout, "row");
  for (const s of row.sides) {
    assert.equal(s.w, 362);
    assert.equal(s.h, 228);
  }
});

test("imageModel: a box is never wider than the column", () => {
  for (const width of [100, 300, 519, 520, 760, 1400]) {
    const m = imageModel(two, width);
    const column = m.layout === "row" ? Math.floor((width - 24 - 12) / 2) : width - 24;
    for (const s of m.sides) assert.ok(s.w <= Math.max(1, column), `${width}: ${s.w} > ${column}`);
  }
});

test("imageModel: an image is never scaled up", () => {
  const small = body({ ...ready("after"), natural: { w: 100, h: 50 } });
  const m = imageModel(small, 760);
  assert.equal(m.sides[0].w, 100);
  assert.equal(m.sides[0].h, 50);
  const wide = imageModel(two, 3000);
  assert.equal(wide.sides[0].w, 1234, "control: a big column shows the natural width");
  assert.equal(wide.sides[0].h, 777);
});

test("imageModel: an unknown natural size is 4:3 of the column", () => {
  const unknown = body({ ...ready("after"), natural: null });
  const m = imageModel(unknown, 500);
  assert.equal(m.sides[0].w, 476);
  assert.equal(m.sides[0].h, 357);
});

test("imageModel: an image side carries key, label, meta and rel", () => {
  const m = imageModel(two, 760);
  assert.deepEqual(m.sides.map((s) => s.key), ["before", "after"]);
  assert.deepEqual(m.sides.map((s) => s.label), ["Before", "After"]);
  assert.equal(m.sides[0].rel, "herdsidian-cache/images/hs-before.png");
  assert.equal(m.sides[1].rel, "herdsidian-cache/images/hs-after.png");
  assert.equal(m.sides[0].meta, "1234 × 777 · 34.2 KB");
});

test("imageModel: a large or bad side becomes a notice, the other side still shows", () => {
  const m = imageModel(body({ key: "before", status: "large", size: LIMITS.imageBytes + 1 }, ready("after")), 760);
  assert.equal(m.sides[0].kind, "notice");
  assert.equal(m.sides[0].key, "before");
  assert.equal(m.sides[0].text, "Image too large to preview");
  assert.equal(m.sides[1].kind, "image");
  const bad = imageModel(body({ key: "before", status: "bad" }, ready("after")), 760);
  assert.equal(bad.sides[0].kind, "notice");
  assert.equal(bad.sides[0].text, "Cannot preview this image");
  assert.equal(bad.sides[0].label, "Before");
});

test("imageModel: the labels follow the row status", () => {
  const only = (status, key) => imageModel({ status, sides: [ready(key)] }, 760).sides[0].label;
  assert.equal(only("untracked", "after"), "New");
  assert.equal(only("added", "after"), "New");
  assert.equal(only("deleted", "before"), "Deleted");
});

test("imageModel: does not change its input", () => {
  const input = Object.freeze({ status: "modified", sides: Object.freeze([Object.freeze(ready("before")), Object.freeze(ready("after"))]) });
  assert.doesNotThrow(() => imageModel(input, 760));
});

// ---- sideLabel

test("sideLabel: untracked and added are New", () => {
  assert.equal(sideLabel("after", "untracked"), "New");
  assert.equal(sideLabel("after", "added"), "New");
});

test("sideLabel: deleted is Deleted", () => {
  assert.equal(sideLabel("before", "deleted"), "Deleted");
});

test("sideLabel: other statuses are Before and After", () => {
  for (const status of ["modified", "renamed", "conflict"]) {
    assert.equal(sideLabel("before", status), "Before", status);
    assert.equal(sideLabel("after", status), "After", status);
  }
});

// ---- sideText

test("sideText: large says too large, every other failure says cannot preview", () => {
  assert.equal(sideText({ key: "before", status: "large", size: 1 }), "Image too large to preview");
  assert.equal(sideText({ key: "before", status: "bad" }), "Cannot preview this image");
  assert.equal(sideText({ key: "after", status: "missing" }), "Cannot preview this image");
  assert.equal(sideText({ key: "after", status: "anything" }), "Cannot preview this image");
});

// ---- metaText

test("metaText: pixels and size together", () => {
  assert.equal(metaText({ natural: { w: 1234, h: 777 }, size: 35021 }), "1234 × 777 · 34.2 KB");
});

test("metaText: units B, KB and MB, 1024 based, one decimal for KB and MB", () => {
  assert.equal(metaText({ natural: null, size: 512 }), "512 B");
  assert.equal(metaText({ natural: null, size: 1023 }), "1023 B");
  assert.equal(metaText({ natural: null, size: 1024 }), "1.0 KB");
  assert.equal(metaText({ natural: null, size: 1536 }), "1.5 KB");
  assert.equal(metaText({ natural: null, size: 1048576 }), "1.0 MB");
  assert.equal(metaText({ natural: null, size: 3 * 1048576 }), "3.0 MB");
  assert.equal(metaText({ natural: null, size: 5767168 }), "5.5 MB");
});

test("metaText: no pixels known gives the size alone", () => {
  assert.equal(metaText({ natural: null, size: 35021 }), "34.2 KB");
  assert.equal(metaText({ size: 35021 }), "34.2 KB");
});

test("metaText: pixels with no size gives the pixels alone", () => {
  assert.equal(metaText({ natural: { w: 10, h: 20 } }), "10 × 20");
});

test("metaText: nothing known gives no line", () => {
  assert.ok(!metaText({ natural: null, size: null }));
  assert.ok(!metaText({}));
});

// ---- namesOf

test("namesOf: the cache names of the ready sides, none for a notice side", () => {
  const b = { image: { status: "modified", sides: [ready("before"), { key: "after", status: "bad" }] } };
  assert.deepEqual(namesOf(b), ["hs-before.png"]);
  const both = { image: { status: "modified", sides: [ready("before"), ready("after")] } };
  assert.deepEqual(namesOf(both), ["hs-before.png", "hs-after.png"]);
  assert.deepEqual(namesOf({ image: { status: "added", sides: [{ key: "after", status: "large", size: 1 }] } }), []);
});

test("namesOf: a body that is not an image body has no names", () => {
  assert.deepEqual(namesOf({ notice: "x" }), []);
  assert.deepEqual(namesOf({ loading: true }), []);
  assert.deepEqual(namesOf(null), []);
  assert.deepEqual(namesOf(undefined), []);
});

// ---- blobCacheName

test("blobCacheName: hs-, the first 16 hex of the oid and the lower case extension, matching CACHE_FILE", () => {
  assert.equal(blobCacheName(OID40, "a.png"), "hs-0123456789abcdef.png");
  assert.equal(blobCacheName(OID40, "d/e/A.PNG"), "hs-0123456789abcdef.png");
  for (const ext of IMAGE_EXT) {
    const name = blobCacheName(OID40, `x.${ext}`);
    assert.ok(CACHE_FILE.test(name), name);
    assert.ok(CACHE_FILE.test(blobCacheName(OID64, `x.${ext.toUpperCase()}`)), ext);
  }
});

test("blobCacheName: the same oid gives the same name, another extension or oid another name", () => {
  assert.equal(blobCacheName(OID40, "a.png"), blobCacheName(OID40, "other/b.png"));
  assert.notEqual(blobCacheName(OID40, "a.png"), blobCacheName(OID40, "a.jpg"));
  assert.notEqual(blobCacheName(OID40, "a.png"), blobCacheName(`f${OID40.slice(1)}`, "a.png"));
  assert.equal(blobCacheName(OID64, "a.png"), "hs-0123456789abcdef.png", "a 64 hex id uses its first 16 too");
});

test("blobCacheName: a bad oid is null (the control above is a good one)", () => {
  assert.notEqual(blobCacheName(OID40, "a.png"), null, "control");
  for (const oid of [OID40.slice(1), OID40 + "0", OID40.toUpperCase(), "z".repeat(40), "", null, undefined, 5]) {
    assert.equal(blobCacheName(oid, "a.png"), null, String(oid));
  }
});

test("blobCacheName: a path that is not an image type is null", () => {
  for (const path of ["a.txt", "a", "a.png.txt", "a.bin", ""]) {
    assert.equal(blobCacheName(OID40, path), null, JSON.stringify(path));
  }
});

// ---- OID

test("OID: 40 or 64 lower hex only, stateless", () => {
  assert.ok(OID.test(OID40) && OID.test(OID40), "twice: no stateful flag");
  assert.ok(OID.test(OID64));
  for (const bad of [OID40.slice(1), OID40 + "0", OID64 + "0", OID40.toUpperCase(), "", ` ${OID40}`, `${OID40}\n`]) {
    assert.equal(OID.test(bad), false, JSON.stringify(bad));
  }
});

// ---- classify with { hidden: false } (Decision 3)

const R = "/repo";
const found = (real, { size = 1234567, mtime = 1765000000, regular = true } = {}) => ({ rootReal: R, real, size, mtime, regular });

test("classify hidden:false: a .obsidian path is ok, the default is the control and says missing", () => {
  const f = found(`${R}/.obsidian/plugins/x/icon.png`);
  assert.equal(classify(R, f).status, "missing", "control: default");
  assert.equal(classify(R, f, LIMITS, { hidden: true }).status, "missing", "control: explicit true");
  const r = classify(R, f, LIMITS, { hidden: false });
  assert.equal(r.status, "ok");
  assert.equal(r.real, `${R}/.obsidian/plugins/x/icon.png`);
  assert.equal(r.size, 1234567);
  assert.equal(r.mtime, 1765000000);
});

test("classify hidden:false: node_modules and every HIDDEN segment are ok, at any depth and case", () => {
  assert.equal(classify(R, found(`${R}/node_modules/x.png`)).status, "missing", "control");
  assert.equal(classify(R, found(`${R}/node_modules/x.png`), LIMITS, { hidden: false }).status, "ok");
  for (const h of HIDDEN) {
    assert.equal(classify(R, found(`${R}/${h}/a.png`)).status, "missing", `control ${h}`);
    assert.equal(classify(R, found(`${R}/${h}/a.png`), LIMITS, { hidden: false }).status, "ok", h);
    assert.equal(classify(R, found(`${R}/sub/${h}/a.png`), LIMITS, { hidden: false }).status, "ok", `sub/${h}`);
    assert.equal(classify(R, found(`${R}/${h.toUpperCase()}/a.png`), LIMITS, { hidden: false }).status, "ok", h.toUpperCase());
  }
});

test("classify hidden:false: a path that leaves the root is still outside", () => {
  assert.equal(classify(R, found(`${R}/a.png`), LIMITS, { hidden: false }).status, "ok", "control");
  for (const real of [R, `${R}x/a.png`, "/etc/a.png", "/out/.git/a.png", "/out/node_modules/a.png"]) {
    assert.equal(classify(R, found(real), LIMITS, { hidden: false }).status, "outside", real);
  }
  assert.equal(classify(R, found("/out/a.png", { regular: false }), LIMITS, { hidden: false }).status, "outside");
});

test("classify hidden:false: the regular and size checks still apply", () => {
  const real = `${R}/.git/a.png`;
  assert.equal(classify(R, found(real, { regular: false }), LIMITS, { hidden: false }).status, "bad");
  assert.equal(classify(R, found(real, { size: LIMITS.imageBytes }), LIMITS, { hidden: false }).status, "ok");
  assert.equal(classify(R, found(real, { size: LIMITS.imageBytes + 1 }), LIMITS, { hidden: false }).status, "large");
});

test("classify hidden:false: nothing found is still missing", () => {
  assert.equal(classify(R, null, LIMITS, { hidden: false }).status, "missing");
});

test("classify: an empty options object keeps the default (hidden segments are missing)", () => {
  assert.equal(classify(R, found(`${R}/.git/a.png`), LIMITS, {}).status, "missing");
  assert.equal(classify(R, found(`${R}/.git/a.png`), undefined, undefined).status, "missing");
});
