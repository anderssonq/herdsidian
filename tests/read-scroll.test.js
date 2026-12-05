// The reader keeps its scroll position when its text views are drawn anew (read-scroll.js), and blocks with marks are as
// far apart as in one text (marks.js). That Herdr then stays where it was is a live check.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, fakeCx, settle, findById, walk } from "./support/mod-stubs.js";

let at, tops;
globalThis.__herdsidianStubs["gpui-base"].ScrollHandle = { new: () => ({ offset: () => ({ x: 0, y: at }), viewport_size: () => ({ width: 300, height: 500 }),
  scroll_to_item: (i) => { tops.push(i); } }) };
const { default: Notes } = await import("../mods/herdsidian/main.js");
const { blockGaps, changeMarks } = await import("../mods/herdsidian/marks.js");

const VAULT = "/vault/scroll", NOTE = "n.md", PATH = `${VAULT}/${NOTE}`, TEXT = "# Title\n\nFirst\n\nSecond\n";
beforeEach(() => {
  at = 0; tops = [];
  state.shared = {}; state.files = { [PATH]: TEXT, [`${VAULT}/other.md`]: "Other\n" }; state.layout = { id: "root", children: [] };
  localStorage.setItem("vault", VAULT);
});

const open = async () => {
  const view = new Notes(), cx = fakeCx(), sleeps = [];
  cx.sleep = (ms) => new Promise((resolve) => { sleeps.push({ ms, resolve }); });
  view.init({}, cx);
  await settle();
  view.open(NOTE, cx);
  await settle();
  tops = []; sleeps.length = 0;
  return { view, cx, sleeps };
};
const outside = async ({ view, cx }, text) => { state.files[PATH] = text; view.refreshNote(cx, [PATH]); await settle(); };
const reader = ({ view, cx }) => findById(view.render(cx), "notes-read");
// The height held: the min_h of the box inside the scroll area, 0 when it holds none, undefined with no box.
const heldAt = (s) => walk(reader(s)).slice(1).flatMap((n) => n.calls).find(([name]) => name === "min_h")?.[1][0];
const sized = (s, height) => walk(reader(s)).flatMap((n) => n.calls).find(([name]) => name === "on_size_change")[1][0]({ width: 300, height }, s.cx);

test("an outside change holds the height the position needs, until the text has it", async () => {
  const s = await open();
  at = 700;
  await outside(s, TEXT.replace("First", "First!"));
  assert.equal(heldAt(s), 1200);
  sized(s, 0);
  assert.equal(heldAt(s), 1200, "a view with no text yet does not end it");
  sized(s, 1200);
  assert.equal(heldAt(s), 0, "the box stays: without it Herdr makes the text views again");
  assert.deepEqual(tops, []);
});

test("the marks going away hold it too, and so does an undone change", async () => {
  const s = await open();
  await outside(s, TEXT.replace("First", "First!"));
  at = 700;
  s.view.clearMarks(s.cx);
  assert.equal(heldAt(s), 1200);
});

test("a note that got shorter lets go once its height is still", async () => {
  const s = await open();
  at = 700;
  await outside(s, "# Title\n");
  sized(s, 40);
  await settle();
  sized(s, 60);
  await settle();
  const waits = s.sleeps.filter(({ ms }) => ms === 300);
  assert.equal(waits.length, 2);
  waits[0].resolve();
  await settle();
  assert.equal(heldAt(s), 1200, "the height changed since");
  waits[1].resolve();
  await settle();
  assert.equal(heldAt(s), 0);
});

test("a second change while the first one settles: the hold still ends, with no size event", async () => {
  const s = await open();
  at = 700;
  await outside(s, "# Title\n");
  sized(s, 60);
  await settle();
  await outside(s, "# Title!\n");
  const next = async () => { s.sleeps.filter(({ ms }) => ms === 300).at(-1).resolve(); await settle(); };
  await next();
  assert.equal(heldAt(s), 1200, "the wait began again");
  await next();
  assert.equal(heldAt(s), 0);
});

test("at the top nothing is held", async () => {
  const s = await open();
  await outside(s, TEXT.replace("First", "First!"));
  assert.equal(heldAt(s), undefined);
});

test("another note starts at its top, also from a note with marks", async () => {
  const s = await open();
  await outside(s, TEXT.replace("First", "First!"));
  at = 700;
  s.view.open("other.md", s.cx);
  await settle();
  assert.equal(s.view.note, "other.md");
  assert.equal(heldAt(s), undefined);
  assert.deepEqual(tops, [0]);
});

test("reading the same note again does not go to the top", async () => {
  const s = await open();
  at = 700;
  s.view.read(NOTE, s.cx, "read");
  await settle();
  assert.deepEqual(tops, []);
});

test("in Edit the cursor stays where it was, inside the new text", async () => {
  const s = await open();
  s.view.setMode("edit");
  s.view.editor.selected_range = () => ({ start: 4, end: 999 });
  await outside(s, "# Title two\n");
  assert.deepEqual(s.view.editor.calls.slice(-2), [["set_value", "# Title two\n"], ["set_selected_range", { start: 4, end: 12 }]]);
});

test("blockGaps: the spaces measured in Herdr", () => {
  const gap = (a, b) => blockGaps([a, b])[1];
  assert.equal(blockGaps(["# A", "b"])[0], 0);
  assert.deepEqual([gap("a", "b"), gap("a", "- b"), gap("```\na\n```", "b")], [10, 10, 10]);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => gap("a", `${"#".repeat(n)} b`)), [26, 28, 21, 18, 17, 16]);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => gap(`${"#".repeat(n)} a`, "b")), [8, 6, 5, 5, 4, 4]);
  assert.deepEqual([gap("# a", "# b"), gap("## a", "## b"), gap("### a", "# b"), gap("# a", "###### b")], [14, 10, 11, 11]);
  assert.deepEqual([gap("---", "a"), gap("a", "---"), gap("---", "# b"), gap("---", "## b"), gap("# a", "* * *")], [21, 21, 26, 28, 21]);
});

test("blockGaps reads the lines that touch, and a block that draws nothing takes no space", () => {
  assert.deepEqual(blockGaps(["# A\ntext", "b"]), [0, 10]);
  assert.deepEqual(blockGaps(["a", "", "## b"]), [0, 0, 28]);
  assert.deepEqual(blockGaps(["", "a"]), [0, 0]);
});

test("a marked note draws the gaps above its blocks", async () => {
  const s = await open();
  await outside(s, TEXT.replace("First", "First!"));
  assert.deepEqual(s.view.marks.gaps, [0, 8, 10]);
  const margins = walk(reader(s)).flatMap((n) => n.calls).filter(([name]) => name === "mt").map(([, [px]]) => px);
  assert.deepEqual(margins, [0, 8, 10]);
  assert.deepEqual(changeMarks(TEXT, TEXT), null);
});
