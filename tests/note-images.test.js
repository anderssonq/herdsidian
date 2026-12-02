// The embed model of note images: what is an embed, how a note is cut, sizes, row texts, the image menu.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  IMAGE_EXT, LIMITS, isImageName, parseSize, noteModel, blocksModel, fitSize, columnOf, hostOf, embedItem,
} from "../mods/herdsidian/note-images.js";
import { attachmentFolder, candidates } from "../mods/herdsidian/image-resolve.js";
import { indexFiles, rewriteNote, buildRewrite } from "../mods/herdsidian/refs.js";
import { render } from "../mods/herdsidian/notes.js";
import { toLines, splitBlocks } from "../mods/herdsidian/marks.js";
import { extractLinks } from "../mods/herdsidian/graph.js";
import * as menu from "../mods/herdsidian/text-menu.js";

const embedsOf = (text) => noteModel(text).embeds;
const one = (text) => {
  const embeds = embedsOf(text);
  assert.equal(embeds.length, 1, `one embed in ${JSON.stringify(text)}`);
  return embeds[0];
};
const none = (v) => v === null || v === undefined;
const parts = (text, linked) => noteModel(text, linked).groups[0].parts;
const zero = (text) => ({ embeds: [], groups: [{ block: null, parts: [{ kind: "text", markdown: render(text) }] }] });
const ids = (items) => items.map((r) => (r.sep ? "-" : r.id));
const texts = (ps) => ps.filter((p) => p.kind === "text");

// AC1
test("AC1 each written form gives one image embed with its syntax, target, alt and size", () => {
  const cases = [
    ["![[a.png]]", { syntax: "wiki", target: "a.png" }],
    ["![[sub/a.png]]", { syntax: "wiki", target: "sub/a.png" }],
    ["![[a.png|300]]", { syntax: "wiki", target: "a.png", width: 300 }],
    ["![[a.png|300x200]]", { syntax: "wiki", target: "a.png", width: 300, height: 200 }],
    ["![[a.png|A caption]]", { syntax: "wiki", target: "a.png", alt: "A caption" }],
    ["![alt](a.png)", { syntax: "md", target: "a.png", alt: "alt" }],
    ["![alt](sub/a%20b.png)", { syntax: "md", target: "sub/a b.png", alt: "alt" }],
    ["![alt](<sub/a b.png>)", { syntax: "md", target: "sub/a b.png", alt: "alt" }],
    ["![alt|300](a.png)", { syntax: "md", target: "a.png", alt: "alt", width: 300 }],
    ["![a|b|300](a.png)", { syntax: "md", target: "a.png", alt: "a|b", width: 300 }],
    ["![alt](../att/a.png)", { syntax: "md", target: "../att/a.png", alt: "alt" }],
    ['![alt](a.png "title")', { syntax: "md", target: "a.png", alt: "alt" }],
    ["![alt](a.png#page=2)", { syntax: "md", target: "a.png", alt: "alt" }],
  ];
  for (const [text, want] of cases) {
    const e = embedsOf(text);
    assert.equal(e.length, 1, text);
    assert.equal(e[0].kind, "image", text);
    assert.equal(e[0].n, 0, text);
    for (const [k, v] of Object.entries(want)) assert.equal(e[0][k], v, `${text}: ${k}`);
    if (!("width" in want)) assert.ok(none(e[0].width), `${text}: no width`);
    if (!("height" in want)) assert.ok(none(e[0].height), `${text}: no height`);
  }
});

test("AC1 every image extension, in lower and upper case, is an image embed", () => {
  for (const ext of ["png", "jpg", "jpeg", "gif", "webp", "svg"]) assert.ok(IMAGE_EXT.includes(ext), ext);
  for (const ext of IMAGE_EXT) {
    assert.equal(one(`![[a.${ext}]]`).kind, "image", ext);
    assert.equal(one(`![[a.${ext.toUpperCase()}]]`).kind, "image", ext.toUpperCase());
    assert.equal(one(`![x](a.${ext.toUpperCase()})`).kind, "image", `md ${ext}`);
    assert.equal(isImageName(`a.${ext}`), true);
    assert.equal(isImageName(`a.${ext.toUpperCase()}`), true);
  }
  assert.equal(isImageName("a.pdf"), false);
  assert.equal(isImageName("a"), false);
  assert.equal(isImageName("a.notanimage"), false);
});

test("AC1 a refused target (an absolute path) is still an image embed, with a null target", () => {
  const e = one("![](/etc/x.png)");
  assert.equal(e.kind, "image");
  assert.equal(e.target, null);
});

test("AC1 a name is the last path segment as written, cut to 80 characters", () => {
  assert.equal(one("![[sub/dir/a.png]]").name, "a.png");
  assert.equal(Array.from(one(`![[${"a".repeat(200)}.png]]`).name).length, 80);
});

// parseSize
test("parseSize reads a width, with or without a height", () => {
  const w = parseSize("300");
  assert.equal(w.width, 300);
  assert.ok(none(w.height));
  assert.ok(!w.alt);
  assert.equal(parseSize(" 300 ").width, 300);
  const wh = parseSize("300x200");
  assert.equal(wh.width, 300);
  assert.equal(wh.height, 200);
});

test("parseSize treats everything else as alt text", () => {
  for (const text of ["0", "300x", "x200", "300 px", "A caption", "123456"]) {
    const r = parseSize(text);
    assert.ok(none(r.width), `${text}: no width`);
    assert.ok(none(r.height), `${text}: no height`);
    assert.equal(r.alt, text);
  }
});

// AC2
test("AC2 code keeps an embed as written: the model has no embed and the text is render() of the source", () => {
  for (const text of [
    "```\n![[a.png]]\n![x](a.png)\n```\n",
    "Inline `![[a.png]]` code\n",
    "~~~\n![[a.png]]\n~~~\n",
    "before\n\n```md\n![alt](b.png)\n```\n\nafter\n",
  ]) assert.deepEqual(noteModel(text), zero(text), text);
});

test("AC2 note embeds and other non-embeds keep today's render", () => {
  for (const text of [
    "![[Note]]", "![[Note.md]]", "![[Note|x]]", "![alt](doc.pdf)", "![x](data:image/png;base64,AAAA)", '<img src="a.png">',
  ]) assert.deepEqual(noteModel(text), zero(text), text);
});

test("AC2 other file embeds are kind file, in any extension that is not an image or a note", () => {
  for (const name of ["x.pdf", "x.mp4", "x.notanimage"]) {
    const e = one(`![[${name}]]`);
    assert.equal(e.kind, "file", name);
    assert.equal(e.target, name);
  }
});

test("AC2 a file embed stays in its text view: the same code-style name, a link only once it is linked", () => {
  const text = "See ![[x.pdf]] now\n";
  const model = noteModel(text);
  assert.equal(model.groups[0].parts.length, 1);
  assert.deepEqual(model.groups[0].parts, [{ kind: "text", markdown: render(text) }]);
  const e = model.embeds[0];
  assert.equal(e.n, 0);
  const linked = parts(text, new Set([e.key]));
  assert.equal(linked.length, 1);
  assert.equal(linked[0].markdown, "See [`x.pdf`](hsfile:0) now\n");
  // A key that is not the embed's changes nothing.
  assert.deepEqual(parts(text, new Set(["file\nother.pdf"])), model.groups[0].parts);
});

test("AC2 only the linked file embed becomes a link", () => {
  const text = "![[a.pdf]] and ![[b.pdf]]\n";
  const [a, b] = embedsOf(text);
  assert.equal(parts(text, new Set([b.key]))[0].markdown, "`a.pdf` and [`b.pdf`](hsfile:1)\n");
  assert.equal(a.n, 0);
  assert.equal(b.n, 1);
});

// AC4
test("AC4 a remote image is kind remote with its url and host, never a target", () => {
  for (const url of ["https://example.com/a/b.png?q=1", "http://example.com/a.png", "HTTPS://example.com/a.png"]) {
    const e = one(`![x](${url})`);
    assert.equal(e.kind, "remote", url);
    assert.equal(e.url, url);
    assert.ok(none(e.target), `${url}: no target`);
    assert.equal(hostOf(e.url), "example.com");
  }
});

test("hostOf gives the host, and an empty string when the text cannot be read", () => {
  assert.equal(hostOf("https://example.com/a/b.png?q=1"), "example.com");
  assert.equal(hostOf("not a url"), "");
  assert.equal(hostOf(""), "");
});

test("a linked image gives one embed with the link target", () => {
  const e = one("[![alt](a.png)](Note.md)");
  assert.equal(e.kind, "image");
  assert.equal(e.target, "a.png");
  assert.equal(e.link, "Note.md");
  assert.ok(none(one("![alt](a.png)").link));
});

// The zero-embed rule
test("a note with no embed is exactly one text part, render() of the note", () => {
  for (const text of [
    "# Title\n\nSome text.\n",
    "---\ntitle: x\ntags: [a]\n---\n# T\nBody\n",
    "- one\n- two\n  - nested\n",
    "| a | b |\n|---|---|\n| 1 | 2 |\n",
    "```js\nconst x = '![[x.png]]';\n```\n",
    "See [[Other note]] and [[Other|alias]] and ![[Embedded note]]\n",
    "line one\r\nline two\r\n\r\n![x](doc.pdf)\r\n",
    "",
    "> quote\n> more\n",
    "text with `![[x.png]]` inside a span\n",
  ]) assert.deepEqual(noteModel(text), zero(text), JSON.stringify(text));
});

test("a note with U+E000 or U+E001 is not cut: the zero-embed result", () => {
  for (const mark of ["", ""]) {
    const text = `a${mark}b\n![[a.png]]\nc\n`;
    assert.deepEqual(noteModel(text), zero(text));
  }
});

// The cut
test("an embed alone on its line cuts the note into text, embed, text", () => {
  const ps = parts("Intro\n![[a.png]]\nOutro\n");
  assert.deepEqual(ps.map((p) => p.kind), ["text", "embed", "text"]);
  assert.equal(ps[0].markdown.trimEnd(), render("Intro\n").trimEnd());
  assert.equal(ps[1].n, 0);
  assert.equal(ps[2].markdown.trimEnd(), render("Outro\n").trimEnd());
});

test("an embed with a wikilink around it keeps render() on each side", () => {
  const ps = parts("See [[Other]] here\n\n![[a.png]]\n\nand [[Third|t]]\n");
  assert.deepEqual(ps.map((p) => p.kind), ["text", "embed", "text"]);
  assert.match(ps[0].markdown, /\[Other\]\(note:Other\)/);
  assert.match(ps[2].markdown, /\[t\]\(note:Third\)/);
});

test("an embed inside a line makes the text before and after two parts", () => {
  const ps = parts("Before ![[a.png]] after\n");
  assert.deepEqual(ps.map((p) => p.kind), ["text", "embed", "text"]);
  assert.equal(ps[0].markdown.trim(), "Before");
  assert.equal(ps[2].markdown.trim(), "after");
});

test("a list, quote or heading marker before an embed makes no marker-only part", () => {
  for (const text of ["- ![[a.png]]\n", "> ![[a.png]]\n", "## ![[a.png]]\n", "1. ![[a.png]]\n"]) {
    const ps = parts(text);
    assert.equal(ps.filter((p) => p.kind === "embed").length, 1, text);
    for (const p of texts(ps)) {
      assert.notEqual(p.markdown, "", text);
      assert.doesNotMatch(p.markdown, /^\s*(?:[-*+]|\d+[.)]|>+|#{1,6})\s*$/, text);
    }
  }
});

test("two embeds on one line give two embed parts in order", () => {
  const ps = parts("![[a.png]] and ![[b.png]]\n");
  assert.deepEqual(ps.filter((p) => p.kind === "embed").map((p) => p.n), [0, 1]);
  assert.deepEqual(ps.map((p) => p.kind), ["embed", "text", "embed"]);
  assert.equal(ps[1].markdown.trim(), "and");
});

test("the frontmatter stays in the first part", () => {
  const ps = parts("---\ntitle: x\n---\n# T\n![[a.png]]\nafter\n");
  assert.equal(ps[0].kind, "text");
  assert.ok(ps[0].markdown.startsWith("```yaml\ntitle: x\n```"));
  assert.equal(ps[0].markdown.trimEnd(), render("---\ntitle: x\n---\n# T\n").trimEnd());
});

test("a later part that looks like frontmatter is not read as frontmatter", () => {
  const ps = parts("Intro\n![[a.png]]\n---\nk: v\n---\nmore\n");
  const last = texts(ps).at(-1);
  assert.match(last.markdown, /k: v/);
  assert.doesNotMatch(last.markdown, /```yaml/);
  // Control: the same lines at the top of a note are frontmatter.
  assert.match(render("---\nk: v\n---\nmore\n"), /```yaml/);
});

// Tables
test("a table is never cut: an image becomes a link and the embed is inTable", () => {
  const text = "| a | b |\n|---|---|\n| ![[a.png]] | x |\n";
  const model = noteModel(text);
  assert.equal(model.groups[0].parts.length, 1);
  assert.equal(model.groups[0].parts[0].kind, "text");
  assert.match(model.groups[0].parts[0].markdown, /\[a\.png\]\(hsimg:0\)/);
  assert.doesNotMatch(model.groups[0].parts[0].markdown, /!\[/);
  assert.equal(model.embeds.length, 1);
  assert.equal(model.embeds[0].inTable, true);
});

test("a table image with alt text is a link named by the alt", () => {
  const model = noteModel("| a |\n|---|\n| ![[a.png|Cap]] |\n");
  assert.match(model.groups[0].parts[0].markdown, /\[Cap\]\(hsimg:0\)/);
});

test("a remote image in a table is a plain link to its URL", () => {
  const model = noteModel("| a |\n|---|\n| ![x](https://example.com/a.png) |\n");
  assert.equal(model.groups[0].parts.length, 1);
  assert.match(model.groups[0].parts[0].markdown, /\]\(https:\/\/example\.com\/a\.png\)/);
  assert.doesNotMatch(model.groups[0].parts[0].markdown, /!\[/);
  assert.equal(model.embeds[0].kind, "remote");
  assert.equal(model.embeds[0].inTable, true);
});

test("an embed outside a table is not inTable", () => {
  assert.equal(one("![[a.png]]").inTable, false);
});

// Numbers
test("n runs 0, 1, 2 in source order over every kind", () => {
  const embeds = embedsOf("![[a.png]]\n\n![[x.pdf]]\n\n![r](https://example.com/a.png)\n\n![b](b.png)\n");
  assert.deepEqual(embeds.map((e) => e.n), [0, 1, 2, 3]);
  assert.deepEqual(embeds.map((e) => e.kind), ["image", "file", "remote", "image"]);
});

test("every embed has a key made of its kind and target, and the same file gives the same key", () => {
  const [a, b, c] = embedsOf("![[a.png]]\n\n![](a.png)\n\n![[b.png]]\n");
  assert.equal(a.key, `image\na.png`);
  assert.equal(a.key, b.key);
  assert.notEqual(a.key, c.key);
});

test("blocksModel gives the same embeds and n as noteModel, and null parts for a block with no embed", () => {
  const text = "# Title\n\nPlain para\n\n![[a.png]]\n\n- item\n- ![x](b.png)\n\nlast ![[x.pdf]]\n";
  const lines = toLines(text);
  const blocks = splitBlocks(lines);
  const model = blocksModel(lines, blocks);
  assert.deepEqual(model.embeds, noteModel(lines.join("\n")).embeds);
  assert.deepEqual(model.groups.map((g) => g.block), blocks.map((_b, i) => i));
  const withEmbed = new Set(model.embeds.map((e) => blocks.findIndex((b) => lines.slice(b.start, b.end).join("\n").includes(e.name))));
  for (const g of model.groups) assert.equal(g.parts === null, !withEmbed.has(g.block), `block ${g.block}`);
  assert.ok(model.groups.some((g) => g.parts === null));
  assert.ok(model.groups.some((g) => g.parts?.some((p) => p.kind === "embed")));
});

test("blocksModel with a linked file embed writes the link in its block", () => {
  const lines = toLines("para\n\nsee ![[x.pdf]] here\n");
  const blocks = splitBlocks(lines);
  const key = blocksModel(lines, blocks).embeds[0].key;
  const group = blocksModel(lines, blocks, new Set([key])).groups.find((g) => g.parts);
  assert.match(group.parts[0].markdown, /\[`x\.pdf`\]\(hsfile:0\)/);
});

test("blocksModel of a note with no embed has no parts anywhere", () => {
  const lines = toLines("# T\n\npara\n");
  const model = blocksModel(lines, splitBlocks(lines));
  assert.deepEqual(model.embeds, []);
  assert.ok(model.groups.every((g) => g.parts === null));
});

// AC3
const near = (a, b, tol = 1) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const whole = (r) => { assert.ok(Number.isInteger(r.w) && r.w >= 1, `w ${r.w}`); assert.ok(Number.isInteger(r.h) && r.h >= 1, `h ${r.h}`); };

test("AC3 fitSize shrinks a wide image to the column and keeps the ratio", () => {
  const r = fitSize({ natural: { w: 1234, h: 777 }, asked: null, column: 500 });
  assert.equal(r.w, 500);
  near(r.h, (500 * 777) / 1234);
  whole(r);
});

test("AC3 fitSize never enlarges an image with no size", () => {
  assert.deepEqual(fitSize({ natural: { w: 120, h: 80 }, asked: null, column: 500 }), { w: 120, h: 80 });
  assert.deepEqual(fitSize({ natural: { w: 120, h: 80 }, asked: { width: null, height: null }, column: 500 }), { w: 120, h: 80 });
});

test("AC3 fitSize with |300 gives 300 wide, also for a small image, and the ratio", () => {
  assert.deepEqual(fitSize({ natural: { w: 2000, h: 1000 }, asked: { width: 300, height: null }, column: 500 }), { w: 300, h: 150 });
  const small = fitSize({ natural: { w: 120, h: 80 }, asked: { width: 300, height: null }, column: 500 });
  assert.equal(small.w, 300);
  near(small.h, 200);
});

test("AC3 fitSize with |300 in a column of 200 gives the column", () => {
  assert.deepEqual(fitSize({ natural: { w: 2000, h: 1000 }, asked: { width: 300, height: null }, column: 200 }), { w: 200, h: 100 });
});

test("AC3 fitSize with |300x200 gives that box, and scales both sides in a narrow column", () => {
  assert.deepEqual(fitSize({ natural: { w: 1000, h: 1000 }, asked: { width: 300, height: 200 }, column: 500 }), { w: 300, h: 200 });
  assert.deepEqual(fitSize({ natural: { w: 1000, h: 1000 }, asked: { width: 300, height: 200 }, column: 150 }), { w: 150, h: 100 });
});

test("AC3 fitSize with no natural size is a 4:3 box at the column width", () => {
  const r = fitSize({ natural: null, asked: null, column: 500 });
  assert.equal(r.w, 500);
  near(r.h, 375);
  const asked = fitSize({ natural: null, asked: { width: 300, height: null }, column: 500 });
  assert.equal(asked.w, 300);
  near(asked.h, 225);
});

test("AC3 fitSize gives whole numbers of at least 1 and does not throw on a 0 or NaN column", () => {
  whole(fitSize({ natural: { w: 1234, h: 777 }, asked: null, column: 333 }));
  whole(fitSize({ natural: { w: 3, h: 1000 }, asked: null, column: 500 }));
  for (const column of [0, NaN, -5, undefined]) {
    assert.doesNotThrow(() => fitSize({ natural: { w: 1234, h: 777 }, asked: null, column }), String(column));
    assert.doesNotThrow(() => fitSize({ natural: null, asked: { width: 300, height: null }, column }), String(column));
  }
});

test("columnOf is the measured width minus the 32 px padding, then the layout, then the viewport", () => {
  assert.equal(columnOf({ measured: 500, layoutPx: 380, viewport: 1920 }), 468);
  assert.equal(columnOf({ measured: null, layoutPx: 380, viewport: 1920 }), 348);
  assert.equal(columnOf({ measured: null, layoutPx: null, viewport: 1920 }), 1888);
  assert.equal(columnOf({}), 348);
  assert.equal(columnOf({ measured: null, layoutPx: null, viewport: null }), 348);
});

test("columnOf is never under 64", () => {
  assert.equal(columnOf({ measured: 40 }), 64);
  assert.equal(columnOf({ layoutPx: 50 }), 64);
  assert.equal(columnOf({ viewport: 10 }), 64);
});

// AC9
test("AC9 attachmentFolder is null for no text, invalid JSON, a non-object and a bad path", () => {
  const app = (value) => JSON.stringify({ attachmentFolderPath: value });
  for (const text of [null, undefined, "", "{", "[]", "5", "{}", app(5), app(""), app("../x"), app("a/../b"), app("/abs"), app("a\\b"), app(null), app(["x"])]) {
    assert.equal(attachmentFolder(text), null, JSON.stringify(text));
  }
});

test("AC9 attachmentFolder reads its four kinds", () => {
  const app = (value) => JSON.stringify({ attachmentFolderPath: value });
  assert.equal(attachmentFolder(app("/")).kind, "root");
  assert.equal(attachmentFolder(app("./")).kind, "note");
  assert.equal(attachmentFolder(app(".")).kind, "note");
  const below = attachmentFolder(app("./sub"));
  assert.equal(below.kind, "below");
  assert.equal(below.path, "sub");
  const fixed = attachmentFolder(app("attachments"));
  assert.equal(fixed.kind, "fixed");
  assert.equal(fixed.path, "attachments");
});

test("AC9 with no attachment folder, candidates still gives steps 1, 2 and 4", () => {
  const index = indexFiles(["notes/sub/x.png", "sub/x.png", "att/deep/sub/y.png", "far/away/sub/y.png"]);
  assert.deepEqual(candidates(index, null, "notes", "sub/x.png").slice(0, 2), ["notes/sub/x.png", "sub/x.png"]);
  assert.deepEqual(candidates(index, null, "notes", "sub/y.png"), ["att/deep/sub/y.png"]);
});

// AC11 and AC15
const embedOf = (text) => one(text);
const BIG = LIMITS.imageBytes + 1;
const mbUp = (bytes) => (Math.ceil((bytes / 1048576) * 10) / 10).toString();
const state = (status, extra = {}) => ({ status, ...extra });

test("AC11 a ready image is an image item sized by fitSize, with the alt as its tip", () => {
  const e = embedOf("![a cat](a.png)");
  const natural = { w: 1234, h: 777 };
  const item = embedItem(e, state("ready", { rel: "herdsidian-cache/images/hs-0123456789abcdef.png", real: "/vault/a.png", natural }), 500);
  const size = fitSize({ natural, asked: { width: e.width, height: e.height }, column: 500 });
  assert.equal(item.kind, "image");
  assert.equal(item.id, "note-image-0");
  assert.equal(item.rel, "herdsidian-cache/images/hs-0123456789abcdef.png");
  assert.equal(item.w, size.w);
  assert.equal(item.h, size.h);
  assert.equal(item.tip, "a cat");
});

test("AC11 a ready image with a size and no alt has no tip", () => {
  const e = embedOf("![[a.png|300]]");
  const item = embedItem(e, state("ready", { rel: "herdsidian-cache/images/hs-0123456789abcdef.png", real: "/vault/a.png", natural: { w: 2000, h: 1000 } }), 500);
  assert.equal(item.w, 300);
  assert.equal(item.h, 150);
  assert.ok(none(item.tip));
  assert.equal(item.id, "note-image-0");
});

test("AC11 the id of an image item is its embed number", () => {
  const e = embedsOf("![[a.png]]\n\n![[b.png]]\n")[1];
  assert.equal(embedItem(e, state("ready", { rel: "herdsidian-cache/images/hs-0123456789abcdef.png", real: "/vault/b.png", natural: { w: 10, h: 10 } }), 500).id, "note-image-1");
});

const rowText = (item) => String(item.text);

test("AC11 no state and loading give the Loading row", () => {
  const e = embedOf("![[a.png]]");
  for (const s of [undefined, state("loading")]) {
    const item = embedItem(e, s, 500);
    assert.notEqual(item.kind, "image");
    assert.equal(item.id, "note-image-row-0");
    assert.equal(rowText(item), "Loading a.png…");
    assert.ok(!item.action);
  }
});

test("AC11 a missing image gives its row, also when the target was refused", () => {
  const item = embedItem(embedOf("![[a.png]]"), state("missing"), 500);
  assert.equal(item.id, "note-image-row-0");
  assert.equal(rowText(item), "Image not found: a.png");
  assert.ok(!item.action);
  const refused = embedItem(embedOf("![](/etc/x.png)"), state("missing"), 500);
  assert.equal(rowText(refused), "Image not found: x.png");
});

test("AC11 an image outside the vault gives its row and no action", () => {
  const item = embedItem(embedOf("![[a.png]]"), state("outside"), 500);
  assert.equal(item.id, "note-image-row-0");
  assert.equal(rowText(item), "Image outside the vault: a.png");
  assert.ok(!item.action);
});

test("AC11 a large image gives its size, rounded up to one decimal, and an Open action", () => {
  const item = embedItem(embedOf("![[a.png]]"), state("large", { real: "/vault/a.png", size: BIG, mb: BIG / 1048576 }), 500);
  assert.equal(item.id, "note-image-row-0");
  assert.equal(rowText(item), `Image too large (${mbUp(BIG)} MB)`);
  assert.equal(item.action.id, "note-image-open-0");
  assert.equal(item.action.label, "Open");
  const more = 3 * LIMITS.imageBytes + 1;
  assert.equal(rowText(embedItem(embedOf("![[a.png]]"), state("large", { real: "/vault/a.png", size: more, mb: more / 1048576 }), 500)), `Image too large (${mbUp(more)} MB)`);
});

test("AC11 a bad image gives the Cannot show row, with Open only when its real path is known", () => {
  const known = embedItem(embedOf("![[a.png]]"), state("bad", { real: "/vault/a.png" }), 500);
  assert.equal(known.id, "note-image-row-0");
  assert.equal(rowText(known), "Cannot show a.png");
  assert.equal(known.action.id, "note-image-open-0");
  assert.equal(known.action.label, "Open");
  const unknown = embedItem(embedOf("![[a.png]]"), state("bad", { real: null }), 500);
  assert.equal(rowText(unknown), "Cannot show a.png");
  assert.ok(!unknown.action);
});

test("AC11 a long name is cut to 80 characters in the row", () => {
  const e = embedOf(`![[${"a".repeat(200)}.png]]`);
  assert.equal(rowText(embedItem(e, state("missing"), 500)), `Image not found: ${e.name}`);
  assert.equal(Array.from(e.name).length, 80);
});

test("AC15 an idle image gives the Show image row with its own action id", () => {
  const e = embedsOf("![[a.png]]\n\n![[b.png]]\n")[1];
  const item = embedItem(e, state("idle"), 500);
  assert.equal(rowText(item), "Show image");
  assert.ok([item.id, item.action?.id].includes("note-image-show-1"));
});

test("AC4 a remote image gives one row with the host, then the alt text when there is one", () => {
  const plain = embedItem(embedOf("![](https://example.com/a.png)"), undefined, 500);
  assert.equal(plain.id, "note-image-remote-0");
  assert.ok(rowText(plain).startsWith("Remote image · example.com"));
  const alt = embedItem(embedOf("![A cat](https://example.com/a.png)"), undefined, 500);
  assert.equal(alt.id, "note-image-remote-0");
  assert.ok(rowText(alt).startsWith("Remote image · example.com"));
  assert.ok(rowText(alt).includes("A cat"));
  assert.ok(!rowText(plain).includes("A cat"));
});

test("LIMITS holds the per-note and cache limits, and a per-image limit", () => {
  assert.equal(LIMITS.perNote, 50);
  assert.equal(LIMITS.cacheBytes, 200 * 1024 * 1024);
  assert.ok(Number.isInteger(LIMITS.imageBytes) && LIMITS.imageBytes > 0);
  assert.deepEqual(Object.keys(LIMITS).sort(), ["cacheBytes", "imageBytes", "perNote"]);
});

// AC13 menu rows
test("AC13 imageMenu has two live rows, the copy text is the path, and reveal-image is a Notes op", () => {
  const m = menu.imageMenu({ path: "/vault/sub/a.png" });
  const rows = m.items.filter((r) => !r.sep);
  assert.deepEqual(rows.map((r) => r.label), ["Copy image path", "Reveal in Finder"]);
  assert.deepEqual(rows.map((r) => r.id), ["copy-image-path", "reveal-image"]);
  assert.ok(rows.every((r) => !r.disabled));
  assert.equal(m.texts["copy-image-path"], "/vault/sub/a.png");
  assert.ok(menu.NOTES_OPS.includes("reveal-image"));
});

test("AC13 the four old menu surfaces are unchanged", () => {
  assert.deepEqual(ids(menu.textMenuItems("read", [])), ["copy", "copy-md", "send", "-", "copy-path", "edit"]);
  assert.deepEqual(ids(menu.textMenuItems("edit", [])), ["cut", "copy", "paste", "select-all", "-", "send", "copy-path"]);
  assert.deepEqual(ids(menu.textMenuItems("file", [])), ["copy", "select-all", "-", "copy-ref", "copy-rel", "copy-path", "send"]);
  assert.deepEqual(ids(menu.textMenuItems("diff", [])), ["copy-line", "copy-hunk", "-", "copy-ref", "copy-path", "open-files"]);
});

// AC23
test("AC23 extractLinks ignores image embeds as before", () => {
  assert.deepEqual(extractLinks("![[shot.png]]"), []);
  const text = "![[shot.png]] ![alt](a.png) [[Other]] ![r](https://example.com/a.png)\n";
  assert.deepEqual(extractLinks(text), extractLinks("[[Other]]"));
});

test("AC23 a rename still rewrites an image link as before", () => {
  const ctx = buildRewrite({ from: "att", to: "media", isDir: true, notes: ["h.md"], files: ["att/shot.png"] });
  const out = rewriteNote(ctx, "h.md", "![[att/shot.png]]");
  assert.equal(out.text, "![[media/shot.png]]");
  assert.equal(out.changed, 1);
  assert.equal(out.failed, 0);
});
