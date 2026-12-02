import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanTarget, attachmentFolder, candidates, classify, CACHE_FILE, CACHE_PART, cacheName, cleanupPlan, svgSafe,
} from "../mods/herdsidian/image-resolve.js";
import { IMAGE_EXT, LIMITS } from "../mods/herdsidian/note-images.js";
import { HIDDEN } from "../mods/herdsidian/notes.js";
import { findAttachment, indexFiles } from "../mods/herdsidian/refs.js";

// Critical (lock): AC5, AC6 (pure rules), AC8, AC18 (the name), AC19 (the plan) and svgSafe. Nothing that grows is pinned here.

const att = (path) => attachmentFolder(JSON.stringify({ attachmentFolderPath: path }));
const idx = (files) => indexFiles(files);
const first = (files, folder, noteDir, target) => candidates(idx(files), folder, noteDir, target)[0];

function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}

// A seeded shuffle, so a failing order can be replayed.
function shuffler(seed) {
  let s = seed >>> 0;
  const next = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
  return (list) => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
}

// ---- cleanTarget

test("cleanTarget decodes a Markdown destination once: %20 is a space", () => {
  assert.equal(cleanTarget("sub/a%20b.png", "md"), "sub/a b.png");
});

test("cleanTarget keeps a plain space (the <…> form is cut by the caller)", () => {
  assert.equal(cleanTarget("sub/a b.png", "md"), "sub/a b.png");
  assert.equal(cleanTarget("sub/a b.png", "wiki"), "sub/a b.png");
});

test("cleanTarget does not cut a #fragment: that is the caller's job", () => {
  assert.equal(cleanTarget("a.png#page=2", "md"), "a.png#page=2");
});

test("cleanTarget keeps a bad escape as written", () => {
  assert.equal(cleanTarget("a%zz.png", "md"), "a%zz.png");
});

test("cleanTarget refuses empty, absolute, home, scheme and drive targets in both syntaxes", () => {
  assert.equal(cleanTarget("sub/a.png", "md"), "sub/a.png", "control: a plain relative target passes");
  for (const syntax of ["md", "wiki"]) {
    for (const written of ["", "/etc/x.png", "~/x.png", "file:///x.png", "https://example.com/x.png", "C:\\x.png", "c:/x.png"]) {
      assert.equal(cleanTarget(written, syntax), null, `${syntax}: ${JSON.stringify(written)}`);
    }
  }
});

test("cleanTarget refuses a NUL and a backslash, raw or encoded", () => {
  assert.equal(cleanTarget("sub/a.png", "md"), "sub/a.png", "control");
  for (const syntax of ["md", "wiki"]) {
    assert.equal(cleanTarget("a\0.png", syntax), null, `${syntax}: raw NUL`);
    assert.equal(cleanTarget("sub\\a.png", syntax), null, `${syntax}: raw backslash`);
  }
  assert.equal(cleanTarget("a%00.png", "md"), null);
  assert.equal(cleanTarget("sub%5ca.png", "md"), null);
  assert.equal(cleanTarget("sub%5Ca.png", "md"), null);
});

test("cleanTarget checks after decoding: an encoded / or ~ is refused", () => {
  assert.equal(cleanTarget("%2fetc/x.png", "md"), null);
  assert.equal(cleanTarget("%7e/x.png", "md"), null);
  assert.equal(cleanTarget("file%3a///x.png", "md"), null);
});

test("cleanTarget decodes %2e%2e once into .. (the escape rule of candidates then applies)", () => {
  assert.equal(cleanTarget("%2e%2e/%2e%2e/x.png", "md"), "../../x.png");
});

test("cleanTarget decodes only once: %252e stays the literal %2e", () => {
  assert.equal(cleanTarget("%252e%252e/x.png", "md"), "%2e%2e/x.png");
});

test("cleanTarget never decodes a wikilink target", () => {
  assert.equal(cleanTarget("a%20b.png", "wiki"), "a%20b.png");
  assert.equal(cleanTarget("%2e%2e/x.png", "wiki"), "%2e%2e/x.png");
});

// ---- the attachment folder used below (AC9 itself is tested in note-images.test.js)

test("the attachment folders used by these tests have the contract kinds", () => {
  assert.equal(att("/").kind, "root");
  assert.equal(att("./").kind, "note");
  assert.equal(att("./sub").kind, "below");
  assert.equal(att("attachments").kind, "fixed");
});

// ---- AC5 order

const STEPS = [
  ["a.png", ["notes/deep/a.png", "a.png", "attachments/a.png", "z/a.png"]],
  ["sub/a.png", ["notes/deep/sub/a.png", "sub/a.png", "attachments/sub/a.png", "z/sub/a.png"]],
];

for (const [target, hits] of STEPS) {
  test(`AC5: ${target} from notes/deep: step 1, then 2, then 3, then 4, shown by removing the winner each time`, () => {
    const folder = att("attachments");
    let files = [...hits, "other/b.png"];
    for (const winner of hits) {
      assert.equal(first(files, folder, "notes/deep", target), winner, `with ${files.join(", ")}`);
      files = files.filter((f) => f !== winner);
    }
    assert.deepEqual(candidates(idx(files), folder, "notes/deep", target), [], "nothing left: no candidate");
  });
}

test("AC5: ../att/a.png from notes/deep: step 1 before step 3 before step 4", () => {
  const folder = att("media/x");
  const files = ["notes/att/a.png", "media/att/a.png", "other/b.png"];
  assert.equal(first(files, folder, "notes/deep", "../att/a.png"), "notes/att/a.png");
  assert.equal(first(["media/att/a.png", "media/x/att/a.png", "other/b.png"], folder, "notes/deep", "../att/a.png"), "media/att/a.png", "step 3 before step 4");
  assert.equal(first(["media/x/att/a.png", "other/b.png"], folder, "notes/deep", "../att/a.png"), "media/x/att/a.png", "then step 4");
});

test("AC5: with no list, each attachment folder kind gives its step-3 path, with no repeats", () => {
  assert.deepEqual(candidates(null, att("attachments"), "notes/deep", "a.png"), ["notes/deep/a.png", "a.png", "attachments/a.png"]);
  assert.deepEqual(candidates(null, att("media/img"), "notes/deep", "a.png"), ["notes/deep/a.png", "a.png", "media/img/a.png"]);
  assert.deepEqual(candidates(null, att("./sub"), "notes/deep", "a.png"), ["notes/deep/a.png", "a.png", "notes/deep/sub/a.png"]);
  assert.deepEqual(candidates(null, att("./"), "notes/deep", "a.png"), ["notes/deep/a.png", "a.png"]);
  assert.deepEqual(candidates(null, att("/"), "notes/deep", "a.png"), ["notes/deep/a.png", "a.png"]);
});

test("AC5: folder null skips step 3", () => {
  assert.equal(candidates(null, att("attachments"), "notes/deep", "a.png").length, 3, "control: a folder adds step 3");
  assert.deepEqual(candidates(null, null, "notes/deep", "a.png"), ["notes/deep/a.png", "a.png"]);
});

test("AC5: step 3 is tried with a list too: a fixed folder that is a link is kept", () => {
  const files = ["attachments", "other/b.png"];
  assert.deepEqual(candidates(idx(files), att("attachments"), "notes/deep", "a.png"), ["attachments/a.png"]);
  assert.deepEqual(candidates(idx(files), null, "notes/deep", "a.png"), [], "control: no folder, no candidate");
});

test("AC5: the step-4 tie-break follows each attachment folder kind", () => {
  const files = ["b/a.png", "notes/deep/sub/q/a.png", "attachments/q/a.png", "notes/deep/q/a.png"];
  const pick = (folder) => candidates(idx(files), folder, "notes/deep", "a.png");
  assert.deepEqual(pick(null), ["b/a.png"]);
  assert.deepEqual(pick(att("/")), ["b/a.png"]);
  assert.deepEqual(pick(att("./")), ["notes/deep/q/a.png"]);
  assert.deepEqual(pick(att("./sub")), ["notes/deep/sub/q/a.png"]);
  assert.deepEqual(pick(att("attachments")), ["attachments/q/a.png"]);
});

// ---- AC5 step 4

test("AC5 step 4: a hit under the attachment folder wins over one with fewer segments", () => {
  assert.deepEqual(candidates(idx(["q/a.png", "att/deep/a.png"]), att("att"), "", "a.png"), ["att/deep/a.png"]);
});

test("AC5 step 4: under the folder means under att/, not a name that starts with att", () => {
  assert.deepEqual(candidates(idx(["attic/a.png", "att/x/a.png"]), att("att"), "", "a.png"), ["att/x/a.png"]);
});

test("AC5 step 4: none under the folder: the fewest segments win", () => {
  assert.deepEqual(candidates(idx(["x/y/a.png", "q/a.png"]), att("att"), "", "a.png"), ["q/a.png"]);
  assert.deepEqual(candidates(idx(["x/y/a.png", "q/a.png"]), null, "", "a.png"), ["q/a.png"]);
});

test("AC5 step 4: equal segments: the fewest code points win (not UTF-16 units)", () => {
  assert.deepEqual(candidates(idx(["ab/a.png", "c/a.png"]), null, "", "a.png"), ["c/a.png"]);
  // One emoji is one code point but two UTF-16 units; "xy" is two of each.
  assert.deepEqual(candidates(idx(["xy/a.png", "\u{1F600}/a.png"]), null, "", "a.png"), ["\u{1F600}/a.png"]);
});

test("AC5 step 4: equal segments and code points: code point order wins (a non-BMP character beside a BMP one)", () => {
  // U+FF41 sorts before U+1F600 by code point, after it by UTF-16 unit.
  assert.deepEqual(candidates(idx(["\u{1F600}/a.png", "\uFF41/a.png"]), null, "", "a.png"), ["\uFF41/a.png"]);
  assert.deepEqual(candidates(idx(["d/a.png", "c/a.png"]), null, "", "a.png"), ["c/a.png"]);
});

test("AC5 step 4: a path ending matches at a segment edge only", () => {
  assert.deepEqual(candidates(idx(["x/sub/a.png"]), null, "", "sub/a.png"), ["x/sub/a.png"], "control");
  assert.deepEqual(candidates(idx(["xsub/a.png"]), null, "", "sub/a.png"), []);
});

test("AC5 step 4: shuffled list orders give the same one result (50 shuffles)", () => {
  const files = [
    "q/r/a.png", "att/zz/a.png", "att/b/a.png", "att/\u{1F600}/a.png", "att/\uFF41/a.png", "att/x/y/a.png", "attic/a.png",
    "b/a.png", "att/bb/a.png", "other/c.png",
  ];
  const folder = att("att");
  const want = ["att/b/a.png"];
  assert.deepEqual(candidates(idx(files), folder, "", "a.png"), want);
  const shuffle = shuffler(20261202);
  for (let i = 0; i < 50; i++) {
    const order = shuffle(files);
    assert.deepEqual(candidates(idx(order), folder, "", "a.png"), want, order.join(", "));
  }
});

test("AC5 step 4: the tie between the BMP and the non-BMP name is stable under shuffles", () => {
  const files = ["att/\u{1F600}/a.png", "att/\uFF41/a.png", "z/y/a.png"];
  const shuffle = shuffler(7);
  for (let i = 0; i < 50; i++) {
    assert.deepEqual(candidates(idx(shuffle(files)), att("att"), "", "a.png"), ["att/\uFF41/a.png"]);
  }
});

// ---- names

test("names: case is ignored and the listed path comes back", () => {
  assert.deepEqual(candidates(idx(["a.png"]), null, "", "A.PNG"), ["a.png"]);
  assert.deepEqual(candidates(idx(["Sub/A.png"]), null, "", "sub/a.PNG"), ["Sub/A.png"]);
  assert.deepEqual(candidates(idx(["x/sub/a.PNG"]), null, "", "SUB/A.png"), ["x/sub/a.PNG"], "step 4 too");
});

test("names: NFD and NFC compare equal and the listed form comes back", () => {
  const nfc = "caf\u00e9.png", nfd = "cafe\u0301.png";
  assert.deepEqual(candidates(idx([nfc]), null, "", nfd), [nfc]);
  assert.deepEqual(candidates(idx([nfd]), null, "", nfc), [nfd]);
  assert.deepEqual(candidates(idx([`x/${nfc}`]), null, "", nfd), [`x/${nfc}`], "step 4 too");
});

// ---- AC6 the escape rule

test("AC6: from the root, ../x.png and ../../x.png give nothing, also when x.png is listed", () => {
  const files = ["x.png", "a/x.png", "etc/x.png"];
  assert.equal(candidates(idx(files), null, "", "x.png")[0], "x.png", "control: the plain target finds it");
  assert.deepEqual(candidates(idx(files), null, "", "../../x.png"), []);
  assert.deepEqual(candidates(idx(files), null, "", "../x.png"), []);
  assert.deepEqual(candidates(idx(files), att("attachments"), "", "../x.png"), []);
  assert.deepEqual(candidates(null, null, "", "../x.png"), []);
  assert.deepEqual(candidates(null, att("attachments"), "", "../../x.png"), []);
});

test("AC6: a .. inside the target that climbs above the root gives nothing", () => {
  assert.deepEqual(candidates(idx(["x.png"]), null, "", "a/../x.png"), ["x.png"], "control: it stays inside");
  assert.deepEqual(candidates(idx(["x.png"]), null, "", "sub/../../x.png"), []);
});

test("AC6: from a/n.md, ../../etc/x.png gives nothing, not even through the folder or the ending", () => {
  const files = ["etc/x.png", "x.png", "m/etc/x.png", "m/n/etc/x.png"];
  assert.equal(candidates(idx(files), att("m/n"), "a", "etc/x.png")[0], "etc/x.png", "control");
  assert.deepEqual(candidates(idx(files), att("m/n"), "a", "../../etc/x.png"), []);
  assert.deepEqual(candidates(idx(files), null, "a", "../../etc/x.png"), []);
  assert.deepEqual(candidates(null, att("m/n"), "a", "../../etc/x.png"), []);
});

test("AC6: from a/b/n.md, ../../etc/x.png is etc/x.png when listed", () => {
  assert.equal(first(["etc/x.png"], null, "a/b", "../../etc/x.png"), "etc/x.png");
  assert.equal(first(["etc/x.png", "x.png"], att("m"), "a/b", "../../etc/x.png"), "etc/x.png");
});

// ---- possible folder links

test("a listed entry that may be a folder link keeps a path below it", () => {
  assert.deepEqual(candidates(idx(["linked", "other/y.png"]), null, "", "linked/x.png"), ["linked/x.png"]);
  assert.deepEqual(candidates(idx(["a/linked"]), null, "a", "linked/x.png"), ["a/linked/x.png"]);
});

test("an unlisted path with no listed prefix is never asked of the disk", () => {
  assert.equal(candidates(idx(["linked", "other/y.png"]), null, "", "linked/x.png").length, 1, "control");
  assert.deepEqual(candidates(idx(["linked", "other/y.png"]), null, "", "nolink/x.png"), []);
  assert.deepEqual(candidates(idx(["linkedx", "other/y.png"]), null, "", "linked/x.png"), [], "a prefix is a whole segment");
});

// ---- AC8 hidden folders

const hiddenTargets = () => [
  ...[...HIDDEN].map((h) => `${h}/x.png`),
  ...[...HIDDEN].map((h) => `sub/${h}/x.png`),
  ...[...HIDDEN].map((h) => `${h.toUpperCase()}/x.png`),
];

test("AC8: the hidden list holds the four pruned folders", () => {
  for (const h of [".obsidian", ".git", ".trash", "node_modules"]) assert.ok(HIDDEN.has(h), h);
});

test("AC8: an explicit path into a hidden folder gives nothing, also when the list holds it by mistake", () => {
  assert.deepEqual(candidates(idx(["trash/x.png"]), null, "", "trash/x.png"), ["trash/x.png"], "control");
  const targets = hiddenTargets();
  assert.ok(targets.includes(".TRASH/x.png") && targets.includes("sub/.git/x.png"));
  for (const target of targets) {
    assert.deepEqual(candidates(idx([...targets, target]), att("attachments"), "", target), [], target);
    assert.deepEqual(candidates(idx([...targets, target]), null, "sub", target), [], `${target} from sub`);
  }
});

test("AC8: with no list, a hidden target gives nothing", () => {
  assert.deepEqual(candidates(null, null, "", "trash/x.png"), ["trash/x.png"], "control");
  for (const target of hiddenTargets()) assert.deepEqual(candidates(null, att("attachments"), "", target), [], target);
});

test("AC8: a hidden folder reached through .. gives nothing", () => {
  assert.equal(candidates(idx(["git/x.png"]), null, "sub", "../git/x.png")[0], "git/x.png", "control");
  assert.deepEqual(candidates(idx([".git/x.png"]), null, "sub", "../.git/x.png"), []);
  assert.deepEqual(candidates(null, null, "sub", "../.git/x.png"), []);
});

test("AC8: a listed hidden entry is not a folder-link prefix", () => {
  assert.deepEqual(candidates(idx(["linked"]), null, "", "linked/x.png"), ["linked/x.png"], "control");
  for (const h of HIDDEN) assert.deepEqual(candidates(idx([h]), null, "", `${h}/x.png`), [], h);
});

test("AC8: step 4 never returns a path with a hidden segment, even when the list holds one", () => {
  const hidden = [...HIDDEN].flatMap((h) => [`${h}/x.png`, `sub/${h}/x.png`, `${h.toUpperCase()}/deep/x.png`]);
  // The hidden paths have the fewest segments, so a step 4 that kept them would pick one.
  assert.deepEqual(candidates(idx([...hidden, "trash/deep/x.png"]), null, "", "x.png"), ["trash/deep/x.png"], "control: a visible hit");
  assert.deepEqual(candidates(idx(hidden), null, "", "x.png"), []);
  assert.deepEqual(candidates(idx(hidden), att("attachments"), "", "x.png"), []);
});

test("AC8: names that only look hidden are searched", () => {
  for (const dir of ["trash", ".trashy", "my.git", "node_modules2", "obsidian"]) {
    assert.deepEqual(candidates(idx([`${dir}/x.png`]), null, "", `${dir}/x.png`), [`${dir}/x.png`], dir);
  }
});

// ---- no list

test("no list: the literal step paths, in order, and no step 4", () => {
  assert.deepEqual(candidates(null, att("attachments"), "notes/deep", "a.png"), ["notes/deep/a.png", "a.png", "attachments/a.png"]);
  assert.deepEqual(candidates(null, att("attachments"), "", "a.png"), ["a.png", "attachments/a.png"], "no repeats");
  assert.deepEqual(candidates(null, null, "notes/deep", "sub/a.png"), ["notes/deep/sub/a.png", "sub/a.png"]);
});

// ---- the same file as a rename (findAttachment)

const RENAME_CASES = [
  ["same folder first", "d", "att/x.png", ["att/x.png", "d/att/x.png"], "file"],
  ["the root second", "n", "att/x.png", ["att/x.png", "z/att/x.png"], "file"],
  ["one path ending", "", "att/y.png", ["z/att/y.png", "p/s.png"], "file"],
  ["a bare name in a folder", "", "shot.png", ["att/shot.png"], "file"],
  ["two folders with the same ending", "", "s.png", ["p/s.png", "q/s.png"], "several"],
  ["two endings, one shorter", "", "att/s.png", ["a/b/att/s.png", "c/att/s.png"], "several"],
  ["nothing found", "", "none.png", ["a.png", "att/other.png"], "none"],
  ["../ from a note", "notes", "../att/s.png", ["att/s.png"], "file"],
  ["../../ from a deep note", "a/b", "../../att/x.png", ["att/x.png"], "file"],
  ["../ to another file", "a/b", "../att/x.png", ["a/att/x.png", "att/x.png"], "file"],
  ["../ to an ending", "notes", "../att/s.png", ["z/att/s.png"], "file"],
  ["./ form", "d", "./att/x.png", ["d/att/x.png", "att/x.png"], "file"],
  ["holder in the folder", "att", "att/s.png", ["att/s.png"], "file"],
  ["case differences", "", "ATT/Shot.PNG", ["att/shot.png"], "file"],
  ["Unicode form and case", "", "cafe\u0301/x.PNG", ["Caf\u00e9/X.png"], "file"],
  ["twins under case folding", "", "a/x.png", ["a/x.png", "A/x.png"], "several"],
];

test("rename equality: the table covers a file, several and none", () => {
  const kinds = new Set(RENAME_CASES.map((c) => c[4]));
  assert.deepEqual([...kinds].sort(), ["file", "none", "several"]);
  assert.ok(RENAME_CASES.length >= 12);
});

for (const [name, noteDir, target, files, kind] of RENAME_CASES) {
  test(`rename equality: ${name}: candidates()[0] is the file findAttachment finds`, () => {
    const found = findAttachment(idx(files), noteDir, target);
    const got = candidates(idx(files), null, noteDir, target);
    if (kind === "none") {
      assert.equal(found, null);
      assert.equal(got[0], undefined);
    } else if (kind === "file") {
      assert.ok(found?.file, JSON.stringify(found));
      assert.equal(got[0], found.file);
    } else {
      assert.ok(found?.several?.length > 1, JSON.stringify(found));
      assert.ok(found.several.includes(got[0]), `${got[0]} in ${found.several.join(", ")}`);
    }
  });
}

// ---- classify

const R = "/vault/real";
const found = (real, { size = 1234567, mtime = 1765000000, regular = true } = {}) => ({ rootReal: R, real, size, mtime, regular });

test("classify: nothing found is missing", () => {
  assert.equal(classify(R, null).status, "missing");
});

test("classify: a regular file under the real root is ok, with its real path, size and mtime", () => {
  const r = classify(R, found(`${R}/sub/a.png`));
  assert.equal(r.status, "ok");
  assert.equal(r.real, `${R}/sub/a.png`);
  assert.equal(r.size, 1234567);
  assert.equal(r.mtime, 1765000000);
});

test("classify: the root itself and a sibling whose name starts the same are outside", () => {
  assert.equal(classify(R, found(`${R}/a.png`)).status, "ok", "control");
  assert.equal(classify(R, found(R)).status, "outside");
  assert.equal(classify(R, found(`${R}x/a.png`)).status, "outside");
  assert.equal(classify(R, found("/vault/other/a.png")).status, "outside");
  assert.equal(classify(R, found("/etc/a.png")).status, "outside");
});

test("classify: outside stops there, before the hidden, regular and size checks", () => {
  assert.equal(classify(R, found("/out/.trash/a.png")).status, "outside");
  assert.equal(classify(R, found("/out/a.png", { regular: false })).status, "outside");
  assert.equal(classify(R, found("/out/a.png", { size: LIMITS.imageBytes + 1 })).status, "outside");
});

test("classify: a hidden segment in the real path is missing", () => {
  assert.equal(classify(R, found(`${R}/trash/a.png`)).status, "ok", "control");
  for (const h of HIDDEN) {
    assert.equal(classify(R, found(`${R}/${h}/a.png`)).status, "missing", h);
    assert.equal(classify(R, found(`${R}/sub/${h}/a.png`)).status, "missing", `sub/${h}`);
    assert.equal(classify(R, found(`${R}/${h.toUpperCase()}/a.png`)).status, "missing", h.toUpperCase());
  }
  assert.equal(classify(R, found(`${R}/.git/a.png`, { regular: false })).status, "missing", "hidden before not regular");
});

test("classify: not a regular file is bad, before the size check", () => {
  assert.equal(classify(R, found(`${R}/a.png`, { regular: false })).status, "bad");
  assert.equal(classify(R, found(`${R}/a.png`, { regular: false, size: LIMITS.imageBytes + 1 })).status, "bad");
});

test("classify: the size limit: equal is ok, one byte more is large", () => {
  assert.equal(classify(R, found(`${R}/a.png`, { size: LIMITS.imageBytes })).status, "ok");
  const large = classify(R, found(`${R}/a.png`, { size: LIMITS.imageBytes + 1 }));
  assert.equal(large.status, "large");
  assert.equal(large.real, `${R}/a.png`);
});

test("classify: the limits argument is used", () => {
  assert.equal(classify(R, found(`${R}/a.png`, { size: 10 }), { ...LIMITS, imageBytes: 10 }).status, "ok");
  assert.equal(classify(R, found(`${R}/a.png`, { size: 11 }), { ...LIMITS, imageBytes: 10 }).status, "large");
});

test("classify: a root of / or empty gives missing for everything", () => {
  assert.equal(classify("/", { ...found("/a.png"), rootReal: "/" }).status, "missing");
  assert.equal(classify("/", { ...found("/etc/a.png"), rootReal: "/" }).status, "missing");
  assert.equal(classify("", { ...found("/a.png"), rootReal: "" }).status, "missing");
  assert.equal(classify("", { ...found("a.png"), rootReal: "" }).status, "missing");
});

// ---- CACHE_FILE, CACHE_PART

test("CACHE_FILE matches hs- with 16 lower hex and each image extension, and nothing else", () => {
  for (const ext of IMAGE_EXT) {
    const name = `hs-0123456789abcdef.${ext}`;
    assert.ok(CACHE_FILE.test(name) && CACHE_FILE.test(name), `${name} (twice: no stateful flag)`);
  }
  for (const name of [
    "hs-0123456789ABCDEF.png", "hs-0123456789abcde.png", "hs-0123456789abcdef0.png", "hs-0123456789abcdef.txt",
    "hs-0123456789abcdef.notanimage", "hs-0123456789abcdef.png/..", "x/hs-0123456789abcdef.png", "../hs-0123456789abcdef.png",
    "hs-0123456789abcdef.png\n", "\nhs-0123456789abcdef.png", "hs-0123456789abcdef.png.part", "a.png", "hs-1.png", "",
  ]) assert.equal(CACHE_FILE.test(name), false, JSON.stringify(name));
});

test("CACHE_PART matches hs- with 8 letters or digits and .part, and nothing else", () => {
  assert.ok(CACHE_PART.test("hs-AbCd1234.part") && CACHE_PART.test("hs-AbCd1234.part"));
  for (const name of [
    "hs-AbCd123.part", "hs-AbCd12345.part", "hs-AbCd1234.part/..", "../hs-AbCd1234.part", "x/hs-AbCd1234.part",
    "hs-AbCd1234.part\n", "hs-AbCd-234.part", "hs-AbCd1234.png", "hs-0123456789abcdef.png", "",
  ]) assert.equal(CACHE_PART.test(name), false, JSON.stringify(name));
});

// ---- AC18 cacheName

test("AC18 cacheName: matches CACHE_FILE and has no /", () => {
  const name = cacheName("/vault/real/sub/Photo.png", 1234567, 1765000000);
  assert.ok(CACHE_FILE.test(name), name);
  assert.ok(!name.includes("/"));
});

test("AC18 cacheName: ends with the real file's extension in lower case, for each image extension", () => {
  assert.ok(cacheName("/vault/real/A.PNG", 1234, 777).endsWith(".png"));
  assert.ok(cacheName("/vault/real/b.JPEG", 1234, 777).endsWith(".jpeg"));
  for (const ext of IMAGE_EXT) {
    for (const written of [ext, ext.toUpperCase()]) {
      const name = cacheName(`/vault/real/x.${written}`, 1234, 777);
      assert.ok(CACHE_FILE.test(name) && name.endsWith(`.${ext}`), `${written}: ${name}`);
    }
  }
});

test("AC18 cacheName: the same inputs give the same name", () => {
  assert.equal(cacheName("/vault/real/a.png", 1234567, 1765000000), cacheName("/vault/real/a.png", 1234567, 1765000000));
});

test("AC18 cacheName: a different path, size or mtime gives a different name", () => {
  const base = cacheName("/vault/real/a.png", 1234567, 1765000000);
  assert.notEqual(cacheName("/vault/real/b.png", 1234567, 1765000000), base);
  assert.notEqual(cacheName("/vault/real/a.png", 1234568, 1765000000), base);
  assert.notEqual(cacheName("/vault/real/a.png", 1234567, 1765000001), base);
});

test("AC18 cacheName: the same relative path in two vaults gives two names", () => {
  assert.notEqual(cacheName("/vaults/one/img/a.png", 1000, 1765000000), cacheName("/vaults/two/img/a.png", 1000, 1765000000));
});

test("AC18 cacheName: size and mtime cannot run into each other", () => {
  assert.notEqual(cacheName("/vault/real/a.png", 12, 3), cacheName("/vault/real/a.png", 1, 23));
  assert.notEqual(cacheName("/vault/real/a.png", 12, 3), cacheName("/vault/real/a.png", 123, 0));
});

test("AC18 cacheName: 300 changes of one input give 300 names", () => {
  const names = new Set();
  for (let i = 0; i < 300; i++) names.add(cacheName("/vault/real/a.png", 1234567, 1765000000 + i));
  assert.equal(names.size, 300);
});

test("AC18 cacheName: null for an extension that is not an image", () => {
  assert.ok(cacheName("/vault/real/a.png", 1, 2), "control");
  assert.equal(cacheName("/vault/real/a.notanimage", 1, 2), null);
  assert.equal(cacheName("/vault/real/noext", 1, 2), null);
  assert.equal(cacheName("/vault/real/a.b/noext", 1, 2), null);
  assert.equal(cacheName("/vault/real/a.md", 1, 2), null);
});

// ---- AC19 cleanupPlan

const hs = (i) => `hs-${i.toString(16).padStart(16, "0")}.png`;
const NOW = 2_000_000_000;
// `keep` is "the names of the open note"; the contract fixes no type, so it answers both `has` and `includes`.
const keepOf = (...names) => Object.freeze(Object.assign([...names], { has: (n) => names.includes(n) }));
const plan = (entries, limit, keep = keepOf()) => cleanupPlan(deepFreeze(entries), deepFreeze({ limit, now: NOW, keep }));
const three = () => [
  { name: hs(3), size: 1000, used: NOW - 100 },
  { name: hs(1), size: 1000, used: NOW - 300 },
  { name: hs(2), size: 1000, used: NOW - 200 },
];

test("AC19 cleanupPlan: under the limit removes nothing", () => {
  assert.deepEqual(plan(three(), 3500), []);
});

test("AC19 cleanupPlan: over the limit removes the oldest-used first until the total fits", () => {
  assert.deepEqual(plan(three(), 2500), [hs(1)]);
  assert.deepEqual(plan(three(), 1500), [hs(1), hs(2)]);
  assert.deepEqual(plan(three(), 0), [hs(1), hs(2), hs(3)]);
});

test("AC19 cleanupPlan: a total equal to the limit removes nothing; one byte over removes one", () => {
  assert.deepEqual(plan(three(), 3000), []);
  assert.deepEqual(plan(three(), 2999), [hs(1)]);
  assert.deepEqual(plan(three(), 2000), [hs(1)]);
  assert.deepEqual(plan(three(), 1999), [hs(1), hs(2)]);
});

test("AC19 cleanupPlan: a name in keep is never returned, and the next oldest goes instead", () => {
  assert.deepEqual(plan(three(), 2500), [hs(1)], "control");
  assert.deepEqual(plan(three(), 2500, keepOf(hs(1))), [hs(2)]);
});

test("AC19 cleanupPlan: keep holds also when the rest cannot get under the limit", () => {
  assert.deepEqual(plan(three(), 500, keepOf(hs(1))), [hs(2), hs(3)]);
  assert.deepEqual(plan(three(), 0, keepOf(hs(1), hs(2), hs(3))), []);
});

test("AC19 cleanupPlan: ties on used go by name", () => {
  const entries = [
    { name: hs(0xb), size: 1000, used: NOW - 500 },
    { name: hs(0xa), size: 1000, used: NOW - 500 },
    { name: hs(0xc), size: 1000, used: NOW - 10 },
  ];
  assert.deepEqual(plan(entries, 2500), [hs(0xa)]);
  assert.deepEqual(plan([...entries].reverse(), 2500), [hs(0xa)]);
});

test("AC19 cleanupPlan: a part file older than 600 s always goes, a newer one never", () => {
  // 600001 is over 600 s read as seconds or as milliseconds; 599 is under in both.
  const old = { name: "hs-AbCd1234.part", size: 10, used: NOW - 600001 };
  const fresh = { name: "hs-ZyXw9876.part", size: 10, used: NOW - 599 };
  assert.deepEqual(plan([old, fresh, ...three()], 1e12), [old.name]);
  const tight = plan([old, fresh, ...three()], 0);
  assert.ok(tight.includes(old.name));
  assert.ok(!tight.includes(fresh.name));
  assert.deepEqual(plan([fresh], 0), []);
});

test("AC19 cleanupPlan: names that match neither pattern are never returned, whatever their size", () => {
  const bad = ["a.png", "hs-1.png", "../x", "hs-0123456789abcdef.png/..", "hs-0123456789abcdef.txt", "hs-0123456789ABCDEF.png",
    "x/hs-0123456789abcdef.png", "../hs-AbCd1234.part", "hs-abc.part", "hs-0123456789abcdef.png\n", ".", ".."];
  const entries = [...bad.map((name) => ({ name, size: 1e9, used: NOW - 1e9 })), { name: hs(9), size: 1000, used: NOW - 50 }];
  assert.deepEqual(plan(entries, 0), [hs(9)], "only the valid one, which is the control");
});

test("AC19 cleanupPlan: an ignored entry does not count toward the total", () => {
  const entries = [...three(), { name: "notes.txt", size: 1e9, used: NOW - 1e9 }, { name: hs(7), size: Number.NaN, used: NOW - 1e9 }];
  assert.deepEqual(plan(entries, 3000), []);
});

test("AC19 cleanupPlan: bad sizes and bad times are ignored", () => {
  const bad = [
    { name: hs(0x10), size: -1, used: NOW - 1e6 }, { name: hs(0x11), size: Number.NaN, used: NOW - 1e6 },
    { name: hs(0x12), size: Infinity, used: NOW - 1e6 }, { name: hs(0x13), size: "1000", used: NOW - 1e6 },
    { name: hs(0x14), size: null, used: NOW - 1e6 }, { name: hs(0x15), size: 1000, used: Number.NaN },
    { name: hs(0x16), size: 1000, used: null }, { name: hs(0x17), size: 1000, used: "old" },
    { name: hs(0x18), size: 1000 }, { name: hs(0x19), size: 1000, used: Infinity },
  ];
  assert.deepEqual(plan([...bad, ...three()], 0), [hs(1), hs(2), hs(3)]);
});

test("AC19 cleanupPlan: frozen inputs are not mutated and the result has no repeats", () => {
  const entries = deepFreeze([...three(), { name: "hs-AbCd1234.part", size: 5, used: NOW - 600001 }]);
  const before = JSON.stringify(entries);
  const out = cleanupPlan(entries, deepFreeze({ limit: 0, now: NOW, keep: keepOf() }));
  assert.equal(JSON.stringify(entries), before);
  assert.equal(new Set(out).size, out.length);
  assert.equal(out.length, 4);
});

// ---- svgSafe

const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="10" height="10">${body}</svg>`;

test("svgSafe: a plain shape file is safe", () => {
  assert.equal(svgSafe(svg('<rect width="10" height="10" fill="red"/>')), true);
  assert.equal(svgSafe('<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>'), true);
});

test("svgSafe: local references, data: images, a plain <a href>, url(#g) and xmlns:xlink are safe", () => {
  assert.equal(svgSafe(svg('<defs><g id="a"/></defs><use href="#a"/>')), true);
  assert.equal(svgSafe(svg('<use xlink:href="#a"/>')), true);
  assert.equal(svgSafe(svg('<image href="data:image/png;base64,iVBORw0KGgo=" width="5" height="5"/>')), true);
  assert.equal(svgSafe(svg('<a href="https://example.com/page"><text>x</text></a>')), true);
  assert.equal(svgSafe(svg('<linearGradient id="g"/><rect fill="url(#g)" width="5" height="5"/>')), true);
  assert.equal(svgSafe(svg('<rect style="fill:url(#g)" width="5" height="5"/>')), true);
  assert.equal(svgSafe(svg("<style>.a { fill: url(#g); }</style>")), true);
  assert.equal(svgSafe(svg("")), true);
});

const UNSAFE = [
  ["an external <image href>", '<image href="https://example.com/a.png"/>'],
  ["a relative <image xlink:href>", '<image xlink:href="../x.png"/>'],
  ["a file: <image href>", '<image href="file:///etc/x.png"/>'],
  ["a <use> of another file", '<use href="other.svg#a"/>'],
  ["a <feImage> of another file", '<filter id="f"><feImage href="x.png"/></filter>'],
  ["a <script>", "<script>alert(1)</script>"],
  ["a <script href>", '<script href="x.js"/>'],
  ["a <link href>", '<link href="x.css" rel="stylesheet"/>'],
  ["an <iframe src>", '<iframe src="https://example.com/"/>'],
  ["a CSS @import", "<style>@import url(x.css);</style>"],
  ["a style url(https://…)", '<rect style="fill:url(https://example.com/p.svg#g)"/>'],
  ["a style url('x.png')", "<style>.a { background: url('x.png'); }</style>"],
  ["a quoted url with spaces", '<style>.a { background: url( "https://example.com/y.png" ); }</style>'],
  ["upper case <IMAGE HREF>", '<IMAGE HREF="https://example.com/a.png"/>'],
  ["upper case <SCRIPT>", "<SCRIPT>alert(1)</SCRIPT>"],
  ["upper case @IMPORT", "<style>@IMPORT url(x.css);</style>"],
  ["upper case URL(", '<rect style="fill:URL(https://example.com/p.svg#g)"/>'],
  ["single quotes", "<image href='https://example.com/a.png'/>"],
  ["single-quoted xlink", "<image xlink:href='../x.png'/>"],
  ["a newline inside the tag", '<image\n  width="5"\n  href="https://example.com/a.png"\n/>'],
  ["a newline before xlink:href", "<image x=\"0\"\n xlink:href='../x.png'/>"],
  ["spaces around =", '<image href = "https://example.com/a.png"/>'],
];

for (const [name, body] of UNSAFE) {
  test(`svgSafe: refuses ${name}`, () => {
    assert.equal(svgSafe(svg('<rect width="1" height="1"/>')), true, "control");
    assert.equal(svgSafe(svg(body)), false);
  });
}

test("svgSafe: refuses an <!ENTITY and an <?xml-stylesheet", () => {
  assert.equal(svgSafe('<?xml version="1.0"?>\n<!DOCTYPE svg [ <!ENTITY x SYSTEM "file:///etc/passwd"> ]>\n<svg xmlns="http://www.w3.org/2000/svg"><text>&x;</text></svg>'), false);
  assert.equal(svgSafe('<?xml version="1.0"?>\n<!DOCTYPE svg [ <!entity x "y"> ]>\n<svg xmlns="http://www.w3.org/2000/svg"/>'), false);
  assert.equal(svgSafe('<?xml-stylesheet type="text/css" href="x.css"?>\n<svg xmlns="http://www.w3.org/2000/svg"/>'), false);
  assert.equal(svgSafe("<?XML-STYLESHEET href='x.css'?>\n<svg xmlns=\"http://www.w3.org/2000/svg\"/>"), false);
});

test("svgSafe: text that is not SVG is true (the header check decides the type)", () => {
  assert.equal(svgSafe("hello world"), true);
  assert.equal(svgSafe("\u0089PNG\r\n\u001a\n"), true);
});

test("svgSafe: never throws for an empty text or 1 MiB of <", { timeout: 10000 }, () => {
  assert.equal(typeof svgSafe(""), "boolean");
  assert.equal(typeof svgSafe("<".repeat(1024 * 1024)), "boolean");
  assert.equal(typeof svgSafe("<image href=".repeat(80000)), "boolean");
  assert.equal(typeof svgSafe("url(".repeat(200000)), "boolean");
});
