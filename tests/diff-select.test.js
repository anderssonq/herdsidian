// The pure side of the diff selection by character (spec .spec/herdsidian-diff-selection-specification.md, S1 to S5, S7, S8, S12,
// the rulings T1 to T6, T9 and C1 to C10): the column at an x, the word at a column, the drag machine, the selected parts of the real
// rows, the copy text, the reference and the block sent.
// Written from the spec. The module under test loads on its own: a missing file or a missing name fails the test that needs it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHunks } from "../mods/herdsidian/changes.js";
import * as diff from "../mods/herdsidian/diff.js";
const { unifiedRows, splitRows, wrapRows } = diff;
import { MAX_SEND_TEXT } from "../mods/herdsidian/text-menu.js";

let loaded = null, loadError = null;
try { loaded = await import("../mods/herdsidian/diff-select.js"); } catch (e) { loadError = e; }

// The export `name` of diff-select.js, or a failure that says what is missing.
function api(name) {
  if (!loaded) assert.fail(`mods/herdsidian/diff-select.js does not load: ${loadError?.code ?? ""} ${String(loadError?.message ?? "").split("\n")[0]}`);
  if (loaded[name] === undefined) assert.fail(`diff-select.js has no export "${name}"`);
  return loaded[name];
}
const machine = () => new (api("DiffSelect"))();

// The hunks of a patch body written as lines; the real parser numbers them.
const hunksOf = (...body) => parseHunks(["diff --git a/f b/f", "--- a/f", "+++ b/f", ...body, ""].join("\n"));
const range3 = (row, col, toRow, toCol, side = "right") => ({ from: { row, col }, to: { row: toRow, col: toCol }, side });
const textsOf = (lines) => lines.map((l) => l.text);
// A position, and a range of two of them in reading order.
const pos = (row, col) => ({ row, col });
const R = (r1, c1, r2, c2, side = "right") => ({ from: pos(r1, c1), to: pos(r2, c2), side });
// A press or a move at a position (rows are 20 px; a column is 8 px here, the machine does not read x for the column).
const at = (row, col = 0) => ({ x: 10 + col * 8, y: row * 20 + 10, pos: pos(row, col) });
const down = (row, col = 0, extra = {}) => ({ ...at(row, col), side: "right", shift: false, clicks: 1, ...extra });

// ---- The column at an x (C1) ----

const WIDTHS = { char: 8, wide: 12, emoji: 16 }; // a tab is 4 characters: 32

test("C1 colAt: the boundary nearest to x, by the midpoint of each character", () => {
  const col = api("colAt");
  assert.equal(col("abcd", 0, WIDTHS), 0);
  assert.equal(col("abcd", 3.9, WIDTHS), 0, "just before the midpoint of the first character");
  assert.equal(col("abcd", 4.1, WIDTHS), 1, "just after it");
  assert.equal(col("abcd", 16, WIDTHS), 2, "on a boundary");
  assert.equal(col("abcd", 19.9, WIDTHS), 2);
  assert.equal(col("abcd", 20.1, WIDTHS), 3);
});

test("C1 colAt: left of the code is 0 and right of the text is its end", () => {
  const col = api("colAt");
  assert.equal(col("abcd", -50, WIDTHS), 0);
  assert.equal(col("abcd", -0.001, WIDTHS), 0);
  assert.equal(col("abcd", 32, WIDTHS), 4, "exactly at the end");
  assert.equal(col("abcd", 5000, WIDTHS), 4);
  assert.equal(col("", 0, WIDTHS), 0, "empty text");
  assert.equal(col("", 77, WIDTHS), 0);
  assert.equal(col("", -9, WIDTHS), 0);
});

test("C1 colAt: a tab, a wide character and a narrow one each take their own width", () => {
  const col = api("colAt");
  // a 0-8, tab 8-40, wide 40-52, b 52-60: the boundaries 0, 1, 2, 3, 4.
  assert.equal(col("a\t漢b", 23, WIDTHS), 1, "left half of the tab");
  assert.equal(col("a\t漢b", 25, WIDTHS), 2, "right half of the tab");
  assert.equal(col("a\t漢b", 45, WIDTHS), 2, "left half of the wide character");
  assert.equal(col("a\t漢b", 47, WIDTHS), 3, "right half of it");
  assert.equal(col("a\t漢b", 55, WIDTHS), 3);
  assert.equal(col("a\t漢b", 57, WIDTHS), 4);
});

test("C1 colAt: an emoji is one code point of two UTF-16 units: the col is never between them", () => {
  const col = api("colAt");
  // a 0-8, the emoji 8-24 (cols 1 to 3), b 24-32.
  for (let x = -5; x <= 40; x += 0.5) {
    const c = col("a😀b", x, WIDTHS);
    assert.ok([0, 1, 3, 4].includes(c), `x ${x} gave col ${c}, inside the emoji`);
  }
  assert.equal(col("a😀b", 15, WIDTHS), 1);
  assert.equal(col("a😀b", 17, WIDTHS), 3);
  assert.equal(col("😀😀", 17, WIDTHS), 2, "after the first of two");
});

test("C1 colAt: a CJK character is one unit and takes the wide width", () => {
  const col = api("colAt");
  assert.equal(col("漢字", 5, WIDTHS), 0);
  assert.equal(col("漢字", 7, WIDTHS), 1);
  assert.equal(col("漢字", 17, WIDTHS), 1, "left half of the second");
  assert.equal(col("漢字", 19, WIDTHS), 2);
});

test("C1 colAt: fractional widths over 200 characters do not drift", () => {
  const col = api("colAt"), widths = { char: 7.68, wide: 15.36, emoji: 15.36 }, text = "a".repeat(200);
  for (const n of [0, 1, 37, 100, 137, 199, 200]) {
    assert.equal(col(text, n * 7.68, widths), n, `on boundary ${n}`);
    assert.equal(col(text, (n + 0.4) * 7.68, widths), n, `just right of ${n}`);
    if (n < 200) assert.equal(col(text, (n + 0.6) * 7.68, widths), n + 1, `just left of ${n + 1}`);
  }
  assert.equal(col(text, 200 * 7.68 + 40, widths), 200);
});

test("C1 colAt: the widths decide: the same x gives another col with another char width", () => {
  const col = api("colAt"), text = "a".repeat(40);
  assert.equal(col(text, 90, { char: 9, wide: 18, emoji: 18 }), 10);
  assert.equal(col(text, 90, { char: 7.68, wide: 15.36, emoji: 15.36 }), 12);
  // tab 0-32, x 32-40, tab 40-72 at 8 px; tab 0-28, x 28-35, tab 35-63 at 7 px.
  assert.equal(col("\tx\ty", 52, WIDTHS), 2);
  assert.equal(col("\tx\ty", 52, { char: 7, wide: 12, emoji: 16 }), 3, "a tab is 4 characters wide: 28 px here");
});

test("C12 colAt: text symbols are one character, emoji are not, with the widths measured in the host", () => {
  const col = api("colAt"), host = { char: 7.39, wide: 12, emoji: 16 };
  assert.equal(col("✓ ok 1 done", 7 * 7.39, host), 7, "just before done");
  assert.equal(col("✓ ✓ ✓ done", 6 * 7.39, host), 6);
  assert.equal(col("❯ run", 2 * 7.39, host), 2);
  assert.equal(col("✅ run", 16 + 7.39, host), 2, "an emoji of the same range is drawn as one");
  assert.equal(col("⚠\ufe0f run", 16 + 7.39, host), 3, "and so is a symbol with the emoji selector");
});

test("C12 colAt: no boundary inside a cluster, and a cluster has one width", () => {
  const col = api("colAt"), host = { char: 7.39, wide: 12, emoji: 16 };
  const accent = "cafe\u0301 = 1";
  assert.equal(col(accent, 4 * 7.39, host), 5, "after the accent, not before it");
  assert.equal(col(accent, 7 * 7.39, host), 8, "the rest of the line is not one off");
  for (const [text, length] of [["👨‍👩‍👧b", 8], ["👍🏽b", 4], ["🇦🇷b", 4]]) {
    for (let x = -3; x <= 30; x += 0.5) assert.ok([0, length, length + 1].includes(col(text, x, host)), `${text} at ${x}: ${col(text, x, host)}`);
    assert.equal(col(text, 16, host), length, text);
  }
});

test("C13 a double click on a word the wrap cuts selects all of it, from any piece, in split too", () => {
  const rows = wrapRows(unifiedRows(hunksOf("@@ -1 +1 @@", " let someLongIdentifierName = 1")), "unified", 10);
  assert.deepEqual(rows.slice(1).map((r) => r.text), ["let someLo", "ngIdentifi", "erName = 1"], "fixture");
  for (const [row, col] of [[1, 5], [2, 4], [3, 0], [3, 5]]) {
    const s = machine();
    s.press({ ...down(row, col), clicks: 2, rows });
    assert.deepEqual(s.range(), range3(1, 4, 3, 6), `from row ${row} col ${col}`);
    assert.deepEqual(textsOf(api("selectedLines")(rows, s.range())), ["someLongIdentifierName"]);
  }
  const whole = machine();
  whole.press({ ...down(1, 1), clicks: 2, rows });
  assert.deepEqual(whole.range(), range3(1, 0, 1, 3), "control: a word in one piece");
  const split = wrapRows(splitRows(hunksOf("@@ -1 +1 @@", "-abcdefghijkl", "+x")), "split", 5);
  const left = machine();
  left.press({ ...down(2, 1, { side: "left" }), clicks: 2, rows: split });
  assert.deepEqual(textsOf(api("selectedLines")(split, left.range())), ["abcdefghijkl"]);
});

test("C14 the first lines with no selected character are in the copy and not in what is sent nor in the reference", () => {
  const rows = unifiedRows(hunksOf("@@ -1,2 +1,3 @@", "-old text", "+new one", "+new two", " tail"));
  const menu = (from) => api("selectionMenu")({ lines: api("selectedLines")(rows, range3(from, rows[from].text.length, 3, 7)), path: "a.js", canOpen: false }).texts;
  assert.equal(menu(1).copy, "\nnew one\nnew two");
  assert.equal(menu(1).send, "a.js:1-2\n```js\nnew one\nnew two\n```", "no deleted line, so no diff fence");
  assert.equal(menu(2)["copy-ref"], "a.js:2", "from the end of line 1: only line 2");
  const full = api("selectionMenu")({ lines: api("selectedLines")(rows, range3(1, 0, 3, 7)), path: "a.js", canOpen: false }).texts;
  assert.equal(full.send, "a.js:1-2\n```diff\n-old text\n+new one\n+new two\n```", "control: with the deleted line selected");
});

test("C1 cellCols stays the kind of a character: 1, 2, or a tab", () => {
  const cellCols = diff.cellCols;
  if (typeof cellCols !== "function") assert.fail("diff.js has no export cellCols");
  assert.equal(cellCols("a"), 1);
  assert.equal(cellCols("é"), 1);
  assert.equal(cellCols("漢"), 2);
  assert.equal(cellCols("😀"), 2);
  assert.equal(cellCols("\t"), 4);
});

// ---- The word at a column (C3) ----

test("C3 wordAt: a run of letters, digits and underscores, in any script, with accents", () => {
  const word = api("wordAt");
  assert.deepEqual(word("foo_bar9 baz", 4), { from: 0, to: 8 });
  assert.deepEqual(word("naïve café", 2), { from: 0, to: 5 });
  assert.deepEqual(word("naïve café", 8), { from: 6, to: 10 });
  assert.deepEqual(word("漢字 ok", 1), { from: 0, to: 2 });
  assert.deepEqual(word("Привет мир", 3), { from: 0, to: 6 });
  assert.deepEqual(word("x = 123abc;", 6), { from: 4, to: 10 }, "digits and letters are one run");
});

test("C3 wordAt: a run of white space is one selection, tabs and spaces together", () => {
  const word = api("wordAt");
  assert.deepEqual(word("a   b", 2), { from: 1, to: 4 });
  assert.deepEqual(word("a \t b", 2), { from: 1, to: 4 });
  assert.deepEqual(word("   ", 1), { from: 0, to: 3 });
});

test("C3 wordAt: any other character is alone, an emoji whole", () => {
  const word = api("wordAt");
  assert.deepEqual(word("a.b", 1), { from: 1, to: 2 }, "the character that starts at the column");
  assert.deepEqual(word("f((x", 2), { from: 2, to: 3 }, "two brackets are two selections");
  assert.deepEqual(word("a😀b", 1), { from: 1, to: 3 }, "an emoji is two UTF-16 units and one character");
  assert.deepEqual(word("a-b", 1), { from: 1, to: 2 });
});

test("C3 wordAt: both ends of the text", () => {
  const word = api("wordAt");
  assert.deepEqual(word("foo bar", 0), { from: 0, to: 3 });
  assert.deepEqual(word("foo bar", 7), { from: 4, to: 7 }, "at the end: the last word");
  assert.deepEqual(word("end.", 4), { from: 3, to: 4 }, "at the end after punctuation");
  assert.deepEqual(word("x", 0), { from: 0, to: 1 });
  assert.deepEqual(word("x", 1), { from: 0, to: 1 });
  assert.deepEqual(word("", 0), { from: 0, to: 0 }, "empty text");
});

// ---- The drag machine ----

test("the constants of the contract: 4 px to start a drag, 20 px edge, 12 px strip, 50 ms step", () => {
  assert.equal(api("DRAG_PX"), 4);
  assert.equal(api("EDGE_PX"), 20);
  assert.equal(api("STRIP_PX"), 12);
  assert.equal(api("STEP_MS"), 50);
});

test("S1 a new machine selects nothing and is not dragging", () => {
  const s = machine();
  assert.equal(s.range(), null);
  assert.equal(s.dragging, false);
  assert.equal(s.move(at(3)), false, "a move with no press changes nothing");
  assert.equal(s.range(), null);
});

test("C2 a press with no drag selects nothing, and a release keeps it that way", () => {
  const s = machine();
  assert.equal(s.press(down(4, 3)), false, "nothing was selected, nothing changes");
  assert.equal(s.range(), null);
  assert.equal(s.dragging, false);
  s.release();
  assert.equal(s.range(), null);
});

test("T1 a move under 4 px starts no drag, even when the position changes; past 4 px it does (positive control)", () => {
  const s = machine();
  s.press({ x: 10, y: 100, pos: pos(5, 2), side: "right", shift: false, clicks: 1 });
  assert.equal(s.move({ x: 10, y: 103, pos: pos(5, 3) }), false);
  assert.equal(s.range(), null);
  assert.equal(s.dragging, false);
  assert.equal(s.move({ x: 10, y: 106, pos: pos(5, 3) }), true, "6 px from the press, though 3 px from the last move");
  assert.deepEqual(s.range(), R(5, 2, 5, 3));
  assert.equal(s.dragging, true);
});

test("T1 C2 a drag inside one row selects the characters between the two columns", () => {
  const s = machine();
  s.press({ x: 10, y: 100, pos: pos(5, 2), side: "right", shift: false, clicks: 1 });
  assert.equal(s.move({ x: 40, y: 101, pos: pos(5, 6) }), true);
  assert.deepEqual(s.range(), R(5, 2, 5, 6));
});

test("C2 two equal positions are no selection, also after a drag has started", () => {
  const s = machine();
  s.press({ x: 10, y: 100, pos: pos(5, 2), side: "right", shift: false, clicks: 1 });
  assert.equal(s.move({ x: 30, y: 100, pos: pos(5, 2) }), false, "past 4 px but on the same boundary");
  assert.equal(s.dragging, true);
  assert.equal(s.range(), null);
  s.move({ x: 50, y: 100, pos: pos(5, 5) });
  assert.deepEqual(s.range(), R(5, 2, 5, 5));
  assert.equal(s.move({ x: 20, y: 100, pos: pos(5, 2) }), true, "coming back to the anchor clears the selection");
  assert.equal(s.range(), null);
});

test("C1 a drag down gives the two positions in reading order", () => {
  const s = machine();
  s.press(down(3, 4));
  assert.equal(s.move(at(6, 2)), true);
  assert.deepEqual(s.range(), R(3, 4, 6, 2));
  assert.equal(s.dragging, true);
  s.move(at(8, 0));
  assert.deepEqual(s.range(), R(3, 4, 8, 0));
});

test("C1 a drag up swaps them: from is first in reading order", () => {
  const s = machine();
  s.press(down(6, 3));
  assert.equal(s.move(at(3, 5)), true);
  assert.deepEqual(s.range(), R(3, 5, 6, 3));
  s.move(at(1, 0));
  assert.deepEqual(s.range(), R(1, 0, 6, 3));
});

test("C1 in one row a drag to the left is in reading order too", () => {
  const s = machine();
  s.press(down(5, 6));
  s.move(at(5, 2));
  assert.deepEqual(s.range(), R(5, 2, 5, 6));
});

test("C1 the drag crosses its pressed position both ways", () => {
  const s = machine();
  s.press(down(5, 3));
  s.move(at(7, 1));
  assert.deepEqual(s.range(), R(5, 3, 7, 1));
  s.move(at(2, 4));
  assert.deepEqual(s.range(), R(2, 4, 5, 3));
  s.move(at(5, 3));
  assert.equal(s.range(), null, "back on the anchor");
});

test("C8 a move redraws only when the position changes: another col of the same row does", () => {
  const s = machine();
  s.press(down(3, 0));
  assert.equal(s.move({ x: 10, y: 130, pos: pos(6, 2) }), true);
  assert.equal(s.move({ x: 14, y: 135, pos: pos(6, 2) }), false, "same position, other pixel");
  assert.equal(s.move({ x: 14, y: 139, pos: pos(6, 2) }), false);
  assert.equal(s.move({ x: 22, y: 139, pos: pos(6, 3) }), true, "another col of the same row");
  assert.equal(s.move({ x: 22, y: 141, pos: pos(7, 3) }), true, "another row");
  assert.deepEqual(s.range(), R(3, 0, 7, 3));
});

test("T3 reach(pos) moves the end of a drag with no pixel (the edge scroll), and says whether it changed", () => {
  const s = machine();
  s.press(down(3, 1));
  s.move(at(6, 1));
  assert.equal(s.reach(pos(6, 1)), false);
  assert.equal(s.reach(pos(8, 2)), true);
  assert.deepEqual(s.range(), R(3, 1, 8, 2));
  assert.equal(s.dragging, true);
});

test("S1 a release ends the drag and keeps the selection; later moves change nothing", () => {
  const s = machine();
  s.press(down(3, 1));
  s.move(at(6, 2));
  s.release();
  assert.equal(s.dragging, false);
  assert.deepEqual(s.range(), R(3, 1, 6, 2));
  assert.equal(s.move(at(9, 4)), false);
  assert.deepEqual(s.range(), R(3, 1, 6, 2));
});

test("S4 a plain press clears the selection and tells the drawing changed; a second one changes nothing", () => {
  const s = machine();
  s.press(down(3, 1));
  s.move(at(6, 2));
  s.release();
  assert.equal(s.press(down(9, 0)), true);
  assert.equal(s.range(), null);
  s.release();
  assert.equal(s.press(down(10, 0)), false);
});

test("C2 a plain press keeps its position as the anchor: shift and a press select from it, and extend from the same start", () => {
  const s = machine();
  s.press(down(9, 3));
  s.release();
  assert.equal(s.press(down(4, 2, { shift: true })), true);
  assert.deepEqual(s.range(), R(4, 2, 9, 3));
  s.release();
  s.press(down(12, 1, { shift: true }));
  assert.deepEqual(s.range(), R(9, 3, 12, 1), "the start is the first press, not the last");
  s.release();
  s.press(down(9, 6, { shift: true }));
  assert.deepEqual(s.range(), R(9, 3, 9, 6), "in the same row");
  s.release();
  s.press(down(9, 3, { shift: true }));
  assert.equal(s.range(), null, "shift on the anchor itself: two equal positions");
});

test("C2 the start of a drag is the anchor of the next shift-press", () => {
  const s = machine();
  s.press(down(3, 2));
  s.move(at(6, 1));
  s.release();
  s.press(down(10, 4, { shift: true }));
  assert.deepEqual(s.range(), R(3, 2, 10, 4));
});

test("C2 shift with no anchor is a plain press, and its position becomes the anchor", () => {
  const s = machine();
  assert.equal(s.press(down(5, 2, { shift: true })), false);
  assert.equal(s.range(), null);
  s.release();
  s.press(down(8, 1, { shift: true }));
  assert.deepEqual(s.range(), R(5, 2, 8, 1));
});

test("S3 split: shift on the other side than the anchor is a plain press that moves the anchor there", () => {
  const s = machine();
  s.press(down(3, 2, { side: "left" }));
  s.release();
  s.press(down(6, 1, { side: "right", shift: true }));
  assert.equal(s.range(), null, "no selection across sides");
  s.release();
  s.press(down(9, 2, { side: "right", shift: true }));
  assert.deepEqual(s.range(), R(6, 1, 9, 2, "right"), "the right press is the anchor now");
});

test("S3 split: shift on the anchor's own side extends it (positive control for the other side)", () => {
  const s = machine();
  s.press(down(3, 2, { side: "left" }));
  s.release();
  s.press(down(7, 1, { side: "left", shift: true }));
  assert.deepEqual(s.range(), R(3, 2, 7, 1, "left"));
});

test("S3 split: a drag keeps the side of its press, left or right", () => {
  for (const side of ["left", "right"]) {
    const s = machine();
    s.press(down(2, 1, { side }));
    s.move({ ...at(5, 3), x: side === "left" ? 400 : 10 });
    assert.deepEqual(s.range(), R(2, 1, 5, 3, side));
  }
});

test("S1 a move with the button up ends the drag: the view calls release(), and nothing grows after it", () => {
  const s = machine();
  s.press(down(2, 1));
  s.move(at(4, 2));
  s.release();
  s.move(at(10, 3));
  assert.deepEqual(s.range(), R(2, 1, 4, 2));
});

test("C2 clear() drops the selection, the drag and the anchor", () => {
  const s = machine();
  s.press(down(2, 1));
  s.move(at(5, 2));
  assert.equal(s.clear(), true);
  assert.equal(s.range(), null);
  assert.equal(s.dragging, false);
  assert.equal(s.move(at(8, 1)), false, "the drag is gone");
  assert.equal(s.range(), null);
  s.press(down(9, 3, { shift: true }));
  s.release();
  assert.equal(s.range(), null, "no anchor left: shift is a plain press");
  assert.equal(machine().clear(), false, "nothing to clear");
});

test("S1 a second drag starts from its own press and forgets the first", () => {
  const s = machine();
  s.press(down(2, 1));
  s.move(at(5, 2));
  s.release();
  s.press(down(10, 3));
  s.move(at(12, 1));
  assert.deepEqual(s.range(), R(10, 3, 12, 1));
});

// ---- Double and triple click (C3) ----

// "naïve_1x   foo(bar)" has the words at 0-8, 11-14, 15-18; the spaces at 8-11; the second line is CJK; the third has a tab.
const WORDS = hunksOf("@@ -1,3 +1,3 @@", " naïve_1x   foo(bar)", " 漢字 ok", " \tx\ty");
const WORD_ROWS = unifiedRows(WORDS);
const click = (row, col, clicks, extra = {}) => ({ ...down(row, col), clicks, rows: WORD_ROWS, ...extra });

test("C3 a double click selects the word under it, on the press", () => {
  const s = machine();
  assert.equal(s.press(click(1, 3, 2)), true);
  assert.deepEqual(s.range(), R(1, 0, 1, 8), "letters, an accent, an underscore and digits");
  s.release();
  s.press(click(1, 12, 2));
  assert.deepEqual(s.range(), R(1, 11, 1, 14));
  s.release();
  s.press(click(1, 9, 2));
  assert.deepEqual(s.range(), R(1, 8, 1, 11), "a run of white space");
  s.release();
  s.press(click(2, 1, 2));
  assert.deepEqual(s.range(), R(2, 0, 2, 2), "CJK letters are a word");
});

test("C3 a plain press after a double click clears it and starts again", () => {
  const s = machine();
  s.press(click(1, 3, 2));
  s.release();
  assert.equal(s.press(click(1, 12, 1)), true);
  assert.equal(s.range(), null);
});

test("C3 a drag after a double click goes on from the start of the word, by character", () => {
  const s = machine();
  s.press(click(1, 12, 2));
  s.move({ x: 200, y: 30, pos: pos(1, 17) });
  assert.deepEqual(s.range(), R(1, 11, 1, 17), "not by word: the end is the character boundary");
  s.release();
  s.press(click(1, 12, 2));
  s.move({ x: 100, y: 50, pos: pos(2, 1) });
  assert.deepEqual(s.range(), R(1, 11, 2, 1), "over two rows");
});

test("C3 shift and a press after a double click select from the start of the word", () => {
  const s = machine();
  s.press(click(1, 12, 2));
  s.release();
  s.press(down(2, 2, { shift: true }));
  assert.deepEqual(s.range(), R(1, 11, 2, 2));
});

test("C3 a triple click selects the whole line, and four clicks or more are the same", () => {
  for (const clicks of [3, 4, 7]) {
    const s = machine();
    assert.equal(s.press(click(1, 12, clicks)), true);
    assert.deepEqual(s.range(), R(1, 0, 1, 19), `${clicks} clicks`);
  }
});

test("C3 a triple click on a wrapped line selects all its rows, from any piece", () => {
  const rows = wrapRows(unifiedRows(WRAP_HUNKS), "unified", 40);
  assert.equal(rows.length, 6, "fixture: title, head, three pieces, foot");
  for (const row of [2, 3, 4]) {
    const s = machine();
    s.press({ ...down(row, 3), clicks: 3, rows });
    assert.deepEqual(s.range(), R(2, 0, 4, 19), `from piece ${row}`);
  }
  const s = machine();
  s.press({ ...down(1, 1), clicks: 3, rows });
  assert.deepEqual(s.range(), R(1, 0, 1, 4), "positive control: a short line is one row");
});

test("C3 a triple click on a wrapped line in split takes the pieces of its own side", () => {
  const hunks = hunksOf("@@ -1,3 +1,2 @@", `-${LONG}`, "-second del", "+short add", " ctx");
  const rows = wrapRows(splitRows(hunks), "split", 40);
  const left = machine();
  left.press({ ...down(3, 2, { side: "left" }), clicks: 3, rows });
  assert.deepEqual(left.range(), R(1, 0, 3, 19, "left"));
  const right = machine();
  right.press({ ...down(2, 0, { side: "right" }), clicks: 3, rows });
  assert.deepEqual(right.range(), R(1, 0, 3, 0, "right"), "the short line and its empty pieces");
});

test("C3 a drag after a triple click goes on from the start of the line, by character", () => {
  const s = machine();
  s.press(click(1, 4, 3));
  s.move({ x: 100, y: 50, pos: pos(2, 1) });
  assert.deepEqual(s.range(), R(1, 0, 2, 1));
});

test("C3 shift after a triple click selects from the start of the line", () => {
  const s = machine();
  s.press(click(1, 4, 3));
  s.release();
  s.press(down(2, 2, { shift: true }));
  assert.deepEqual(s.range(), R(1, 0, 2, 2));
});

// ---- The rows ----

// Two hunks. Old numbers 1-5 and 20-22, new numbers 1-5 and 22-25: the second hunk's context lines have old != new.
const MAIN = [
  "@@ -1,5 +1,5 @@ function main() {",
  " keep", "-old line", "-old two", "+new line", "+new two", " tail", " more",
  "@@ -20,3 +22,4 @@ other",
  " c20", "+added", " c21", " c22",
];
const MAIN_HUNKS = hunksOf(...MAIN);
const U = unifiedRows(MAIN_HUNKS), S = splitRows(MAIN_HUNKS);
// The lines of a range of the unified or split rows.
const pick = (rows, r) => api("selectedLines")(rows, r);

test("fixture: the parsed hunks have the numbers the tests rely on", () => {
  assert.equal(MAIN_HUNKS.length, 2);
  const second = MAIN_HUNKS[1].lines;
  assert.deepEqual(second.map((l) => [l.kind, l.old, l.new]), [["context", 20, 22], ["add", null, 23], ["context", 21, 24], ["context", 22, 25]]);
  assert.equal(U.length, 13);
  assert.equal(S.length, 11);
  assert.equal(U[2].text, "old line");
  assert.equal(U[4].text, "new line");
});

test("C4 selectedLines: whole lines are the same as before, with their numbers and kinds", () => {
  assert.deepEqual(pick(U, R(2, 0, 5, 7)), [
    { kind: "del", old: 2, new: null, text: "old line" },
    { kind: "del", old: 3, new: null, text: "old two" },
    { kind: "add", old: null, new: 2, text: "new line" },
    { kind: "add", old: null, new: 3, text: "new two" },
  ]);
});

test("C4 selectedLines: the text is only the selected characters: the first line from its col, the last to its col", () => {
  assert.deepEqual(pick(U, R(2, 4, 4, 3)), [
    { kind: "del", old: 2, new: null, text: "line" },
    { kind: "del", old: 3, new: null, text: "old two" },
    { kind: "add", old: null, new: 2, text: "new" },
  ]);
  assert.deepEqual(textsOf(pick(U, R(2, 1, 2, 5))), ["ld l"], "inside one line");
  assert.deepEqual(textsOf(pick(U, R(6, 2, 12, 2))), ["il", "more", "c20", "added", "c21", "c2"], "over two hunks, with no title");
});

test("C4 selectedLines: a selection that ends at the start of a line leaves that line out", () => {
  assert.deepEqual(textsOf(pick(U, R(2, 4, 4, 0))), ["line", "old two"]);
  assert.deepEqual(textsOf(pick(U, R(2, 4, 3, 0))), ["line"], "two lines touched, the second only at its start");
  assert.deepEqual(textsOf(pick(U, R(2, 4, 4, 1))), ["line", "old two", "n"], "positive control: one character into it");
  assert.deepEqual(textsOf(pick(U, R(2, 0, 5, 7))), ["old line", "old two", "new line", "new two"]);
});

test("C4 selectedLines: a line may be selected from its end: its text is empty and the line stays", () => {
  assert.deepEqual(textsOf(pick(U, R(2, 8, 4, 3))), ["", "old two", "new"]);
});

test("C9 selectedLines: no character in a code line is no selection", () => {
  assert.deepEqual(pick(U, R(8, 0, 8, 0)), [], "a title");
  assert.deepEqual(pick(U, null), []);
  assert.deepEqual(pick(U, R(7, 4, 8, 0)), [], "from the end of a line to a title");
  assert.deepEqual(pick(U, R(2, 3, 2, 3)), [], "two equal positions");
});

test("S3 selectedLines: a title in the range is skipped; a range that starts on a title takes the line after it", () => {
  assert.deepEqual(textsOf(pick(U, R(8, 0, 9, 2))), ["c2"]);
  assert.deepEqual(textsOf(pick(U, R(7, 1, 9, 2))), ["ore", "c2"]);
});

test("S3 C4 split: only the side of the press, and a filler is never a line", () => {
  assert.deepEqual(textsOf(pick(S, R(1, 0, 10, 3, "left"))), ["keep", "old line", "old two", "tail", "more", "c20", "c21", "c22"]);
  assert.deepEqual(textsOf(pick(S, R(1, 0, 10, 3, "right"))), ["keep", "new line", "new two", "tail", "more", "c20", "added", "c21", "c22"]);
  assert.deepEqual(textsOf(pick(S, R(5, 1, 9, 2, "left"))), ["ore", "c20", "c2"], "partial, across a title and a filler");
  assert.deepEqual(textsOf(pick(S, R(5, 1, 9, 2, "right"))), ["ore", "c20", "added", "c2"]);
});

test("S3 split: the left side does not fall back to the right one on a filler (row 8 has a filler on the left)", () => {
  assert.equal(S[8].left, null, "fixture: the filler");
  assert.deepEqual(pick(S, R(8, 0, 8, 0, "left")), []);
  assert.deepEqual(textsOf(pick(S, R(8, 1, 8, 4, "right"))), ["dde"], "positive control: the right cell is a line");
});

test("C4 split: a context line has both numbers whichever side is selected", () => {
  const left = pick(S, R(7, 0, 10, 3, "left"));
  assert.deepEqual(left.map((l) => [l.kind, l.old, l.new, l.text]), [["context", 20, 22, "c20"], ["context", 21, 24, "c21"], ["context", 22, 25, "c22"]]);
  const right = pick(S, R(7, 0, 10, 3, "right"));
  assert.deepEqual(right.map((l) => [l.kind, l.old, l.new, l.text]), [["context", 20, 22, "c20"], ["add", null, 23, "added"], ["context", 21, 24, "c21"], ["context", 22, 25, "c22"]]);
});

test("S3 split: a deleted line on the left and its pair on the right keep their own kind and number", () => {
  assert.deepEqual(pick(S, R(2, 0, 3, 7, "left")).map((l) => [l.kind, l.old, l.new, l.text]), [["del", 2, null, "old line"], ["del", 3, null, "old two"]]);
  assert.deepEqual(pick(S, R(2, 0, 3, 7, "right")).map((l) => [l.kind, l.old, l.new, l.text]), [["add", null, 2, "new line"], ["add", null, 3, "new two"]]);
});

test("S3 a note ('No newline at end of file') is never in the text, unified or split", () => {
  const hunks = hunksOf("@@ -1 +1 @@", "-a", "\\ No newline at end of file", "+b", "\\ No newline at end of file");
  const unified = unifiedRows(hunks);
  assert.deepEqual(unified.map((r) => r.type), ["hunk", "line", "note", "line", "note"]);
  assert.deepEqual(textsOf(pick(unified, R(0, 0, 4, 0))), ["a", "b"]);
  assert.deepEqual(pick(unified, R(2, 0, 2, 0)), [], "a note alone");
  const split = splitRows(hunks);
  assert.equal(split.length, 3);
  assert.deepEqual(textsOf(pick(split, R(0, 0, 2, 0, "left"))), ["a"]);
  assert.deepEqual(textsOf(pick(split, R(0, 0, 2, 0, "right"))), ["b"]);
  assert.deepEqual(pick(split, R(2, 0, 2, 0, "right")), [], "the row of the two notes");
});

test("S3 only deleted lines: the lines have an old number and no new one", () => {
  const hunks = hunksOf("@@ -1,3 +1 @@", "-gone one", "-gone two", " stays");
  const rows = unifiedRows(hunks);
  assert.deepEqual(pick(rows, R(1, 0, 2, 8)), [{ kind: "del", old: 1, new: null, text: "gone one" }, { kind: "del", old: 2, new: null, text: "gone two" }]);
});

test("S5 tabs, emoji and empty lines: the text is the line's own, wrapped or not", () => {
  const hunks = hunksOf("@@ -1,3 +1,4 @@", " \ttab\tindent", " ", "+😀 smile 😀😀", " end");
  const whole = ["\ttab\tindent", "", "😀 smile 😀😀", "end"];
  const plain = unifiedRows(hunks);
  assert.deepEqual(textsOf(pick(plain, R(1, 0, 4, 3))), whole);
  const cut = wrapRows(plain, "unified", 5);
  assert.ok(cut.length > plain.length, "fixture: the narrow cut makes more rows");
  const last = cut.length - 1;
  assert.deepEqual(textsOf(pick(cut, R(1, 0, last, cut[last].text.length))), whole, "one line each, the pieces joined with nothing");
  assert.deepEqual(pick(cut, R(1, 0, last, cut[last].text.length)).map((l) => l.kind), ["context", "context", "add", "context"]);
});

// A line of 99 characters in a cut of 40: three rows (40, 40, 19).
const LONG = `A${"b".repeat(48)}M${"c".repeat(49)}`;
const WRAP_HUNKS = hunksOf("@@ -1,2 +1,3 @@", " head", `+${LONG}`, " foot");
const WRAPPED = wrapRows(unifiedRows(WRAP_HUNKS), "unified", 40);

test("C4 unified: a selection with both ends in different pieces of a wrapped line joins the pieces with nothing", () => {
  assert.equal(WRAPPED.length, 6, "fixture: title, head, three pieces, foot");
  assert.equal(WRAPPED[3].cont, true);
  assert.deepEqual(pick(WRAPPED, R(2, 35, 4, 5)), [{ kind: "add", old: null, new: 2, text: LONG.slice(35, 85) }]);
  assert.deepEqual(pick(WRAPPED, R(3, 3, 3, 9)), [{ kind: "add", old: null, new: 2, text: LONG.slice(43, 49) }], "inside one piece, with the numbers of the line");
  assert.deepEqual(textsOf(pick(WRAPPED, R(1, 2, 3, 4))), ["ad", LONG.slice(0, 44)]);
  assert.deepEqual(textsOf(pick(WRAPPED, R(3, 30, 5, 2))), [LONG.slice(70), "fo"]);
});

test("C4 a selection that ends at col 0 of a piece has the characters up to the end of the piece before; at col 0 of a line, not the line", () => {
  assert.deepEqual(textsOf(pick(WRAPPED, R(2, 35, 3, 0))), [LONG.slice(35, 40)]);
  assert.deepEqual(textsOf(pick(WRAPPED, R(1, 2, 2, 0))), ["ad"], "row 2 starts the long line: it is left out whole");
});

test("C4 split: a wrapped line and the short line beside it", () => {
  const hunks = hunksOf("@@ -1,3 +1,2 @@", `-${LONG}`, "-second del", "+short add", " ctx");
  const rows = wrapRows(splitRows(hunks), "split", 40);
  assert.equal(rows.length, 6, "fixture: title, three rows for the pair, the second deletion, the context");
  assert.equal(rows[2].right.cont, true, "the short side goes on with an empty cell of its own");
  assert.equal(rows[4].right, null, "a filler beside the second deletion");
  assert.deepEqual(pick(rows, R(1, 2, 2, 0, "right")), [{ kind: "add", old: null, new: 1, text: "ort add" }]);
  assert.deepEqual(textsOf(pick(rows, R(2, 10, 4, 6, "left"))), [LONG.slice(50), "second"]);
  assert.deepEqual(textsOf(pick(rows, R(4, 0, 5, 2, "right"))), ["ct"], "the filler is skipped");
});

// ---- touched and rowPart (C4, C9) ----

test("C4 C9 touched: the rows a selection has characters in, after C4; null when there is none", () => {
  const touched = api("touched");
  assert.deepEqual(touched(U, R(2, 4, 4, 3)), { from: 2, to: 4, side: "right" });
  assert.deepEqual(touched(U, R(2, 4, 4, 0)), { from: 2, to: 3, side: "right" }, "the last row is left out at col 0");
  assert.deepEqual(touched(U, R(2, 1, 2, 5)), { from: 2, to: 2, side: "right" });
  assert.equal(touched(U, R(8, 0, 8, 0)), null, "a title");
  assert.equal(touched(U, R(7, 4, 8, 0)), null, "from the end of a line to a title");
  assert.equal(touched(U, null), null);
  assert.deepEqual(touched(S, R(1, 0, 4, 2, "left")), { from: 1, to: 4, side: "left" });
  assert.equal(touched(S, R(8, 0, 8, 0, "left")), null, "a filler");
});

test("C4 touched: a wrapped line's rows from its first piece to its last", () => {
  assert.deepEqual(api("touched")(WRAPPED, R(2, 35, 4, 5)), { from: 2, to: 4, side: "right" });
});

test("C5 rowPart: the selected characters of each row, null outside", () => {
  const part = (rows, range, i) => api("rowPart")(rows, range, i);
  const r = R(2, 4, 4, 3);
  assert.deepEqual(part(U, r, 2), [4, 8]);
  assert.deepEqual(part(U, r, 3), [0, 7]);
  assert.deepEqual(part(U, r, 4), [0, 3]);
  assert.equal(part(U, r, 1), null);
  assert.equal(part(U, r, 5), null);
  assert.deepEqual(part(U, R(2, 1, 2, 5), 2), [1, 5], "inside one row");
  assert.equal(part(U, R(2, 4, 4, 0), 4), null, "C4: the row where it ends at col 0");
  assert.deepEqual(part(U, R(2, 4, 4, 0), 3), [0, 7]);
});

test("C5 rowPart: a title, a note and a filler have no part; the other side has none", () => {
  const part = (rows, range, i) => api("rowPart")(rows, range, i);
  assert.equal(part(U, R(6, 0, 12, 3), 8), null, "a title in the middle");
  assert.deepEqual(part(U, R(6, 0, 12, 3), 9), [0, 3]);
  assert.equal(part(S, R(7, 0, 10, 3, "left"), 8), null, "a filler on the left");
  assert.deepEqual(part(S, R(7, 0, 10, 3, "right"), 8), [0, 5]);
});

test("C5 rowPart: an empty line inside the selection is [0, 0]; where the selection ends on it, none", () => {
  const rows = unifiedRows(hunksOf("@@ -1,3 +1,3 @@", " alpha beta", " ", " gamma delta"));
  assert.equal(rows[2].text, "", "fixture: the empty line");
  const part = (range, i) => api("rowPart")(rows, range, i);
  assert.deepEqual(part(R(1, 6, 3, 5), 2), [0, 0], "in the middle");
  assert.deepEqual(part(R(2, 0, 3, 5), 2), [0, 0], "the selection starts on it");
  assert.equal(part(R(1, 6, 2, 0), 2), null, "the selection ends on it: C4 leaves it out");
  assert.deepEqual(part(R(1, 6, 3, 5), 1), [6, 10]);
  assert.deepEqual(part(R(1, 6, 3, 5), 3), [0, 5]);
});

// ---- One pass (S12, T9) ----

test("S12 T9 a copy of 2000 wrapped lines is one pass over the rows, not one search per row", () => {
  const lines = [];
  let old = 1, now = 1;
  for (let i = 0; i < 2000; i++) {
    const text = `line ${i} ${"x".repeat(95)}`;
    if (i % 4 === 0) lines.push({ kind: "context", old: old++, new: now++, text });
    else if (i % 4 === 2) lines.push({ kind: "del", old: old++, new: null, text });
    else lines.push({ kind: "add", old: null, new: now++, text });
  }
  const hunks = [{ oldStart: 1, oldCount: old - 1, newStart: 1, newCount: now - 1, section: "", lines }];
  const rows = wrapRows(unifiedRows(hunks), "unified", 40);
  assert.ok(rows.length >= 6000, `fixture: ${rows.length} rows`);
  let reads = 0;
  const counted = new Proxy(rows, { get(target, prop, receiver) { if (typeof prop === "string" && /^\d+$/.test(prop)) reads++; return Reflect.get(target, prop, receiver); } });
  const out = pick(counted, R(0, 0, rows.length - 1, rows.at(-1).text.length));
  assert.equal(out.length, 2000);
  assert.deepEqual(textsOf(out), lines.map((l) => l.text));
  assert.ok(reads <= 12 * rows.length, `${reads} reads of ${rows.length} rows`);
  const some = pick(counted, R(100, 10, 5000, 7));
  assert.ok(some.length > 1000, "a long range inside");
});

// ---- The copy text ----

const L = (kind, old, now, text) => ({ kind, old, new: now, text });

test("S5 selectionText: the whole text of each line, joined with a newline, no sign and no number", () => {
  const lines = [L("context", 1, 1, "  keep"), L("del", 2, null, ""), L("add", null, 2, "\tnew"), L("context", 3, 3, "end ")];
  assert.equal(api("selectionText")(lines), "  keep\n\n\tnew\nend ");
});

test("T5 selectionText is null for nothing and for white space only", () => {
  const text = api("selectionText");
  assert.equal(text([]), null);
  assert.equal(text([L("context", 1, 1, "")]), null);
  assert.equal(text([L("context", 1, 1, " "), L("add", null, 2, "\t"), L("add", null, 3, "")]), null);
  assert.equal(text([L("context", 1, 1, ""), L("add", null, 2, "x")]), "\nx", "positive control: one letter is text");
});

// ---- The reference ----

const NEW_LINES = [L("context", 4, 4, "a"), L("del", 5, null, "b"), L("add", null, 5, "c"), L("add", null, 6, "d")];

test("T5 selectionRef: path:from-to from the new numbers; a single line is path:n", () => {
  const ref = api("selectionRef");
  assert.equal(ref({ lines: NEW_LINES, path: "src/a.js" }), "src/a.js:4-6");
  assert.equal(ref({ lines: [L("add", null, 9, "x")], path: "src/a.js" }), "src/a.js:9");
  assert.equal(ref({ lines: NEW_LINES.slice(1, 3), path: "src/a.js" }), "src/a.js:5", "the deleted line has no new number");
});

test("T5 selectionRef: absolute with a worktree picked, and the path when the full one is not known", () => {
  const ref = api("selectionRef");
  assert.equal(ref({ lines: NEW_LINES, path: "src/a.js", full: "/work/repo/src/a.js", absolute: true }), "/work/repo/src/a.js:4-6");
  assert.equal(ref({ lines: NEW_LINES, path: "src/a.js", full: "/work/repo/src/a.js", absolute: false }), "src/a.js:4-6");
  assert.equal(ref({ lines: NEW_LINES, path: "src/a.js", full: null, absolute: true }), "src/a.js:4-6");
});

test("T5 selectionRef: only deleted lines give the path alone, absolute too", () => {
  const ref = api("selectionRef");
  const deleted = [L("del", 5, null, "b"), L("del", 6, null, "c")];
  assert.equal(ref({ lines: deleted, path: "src/a.js" }), "src/a.js");
  assert.equal(ref({ lines: deleted, path: "src/a.js", full: "/work/repo/src/a.js", absolute: true }), "/work/repo/src/a.js");
});

test("T5 selectionRef: in a commit it is 'path (commit <7 letters>)' with no line numbers", () => {
  const ref = api("selectionRef");
  const hash = `1a2b3c4${"d".repeat(33)}`;
  assert.equal(ref({ lines: NEW_LINES, path: "src/a.js", commit: hash }), "src/a.js (commit 1a2b3c4)");
  assert.equal(ref({ lines: [L("del", 5, null, "b")], path: "src/a.js", commit: hash }), "src/a.js (commit 1a2b3c4)");
  assert.equal(ref({ lines: NEW_LINES, path: "src/a.js", commit: null }), "src/a.js:4-6", "positive control: no commit, the lines");
});

test("T6 lineRef: the text of Copy path:line, or null with no new number and in a commit", () => {
  const ref = api("lineRef");
  assert.equal(ref({ lines: NEW_LINES, path: "src/a.js" }), "src/a.js:4-6");
  assert.equal(ref({ lines: NEW_LINES, path: "src/a.js", full: "/work/repo/src/a.js", absolute: true }), "/work/repo/src/a.js:4-6");
  assert.equal(ref({ lines: [L("del", 5, null, "b")], path: "src/a.js" }), null);
  assert.equal(ref({ lines: NEW_LINES, path: "src/a.js", commit: `1a2b3c4${"d".repeat(33)}` }), null);
});

test("S7 the reference of a real selection over two hunks: the first and last new number", () => {
  const lines = pick(U, R(6, 0, 12, 3));
  assert.equal(api("selectionRef")({ lines, path: "a.js" }), "a.js:4-25");
  const partial = pick(U, R(2, 4, 4, 3));
  assert.equal(api("selectionRef")({ lines: partial, path: "a.js" }), "a.js:2", "only the lines the selection touches");
  assert.equal(api("selectionRef")({ lines: pick(U, R(2, 4, 4, 0)), path: "a.js" }), "a.js", "C4: the line it ends at col 0 of is not named");
  assert.equal(api("selectionRef")({ lines: pick(U, R(2, 4, 4, 1)), path: "a.js" }), "a.js:2", "positive control");
});

// ---- The block sent ----

const block = (...args) => api("selectionBlock")(...args);

test("T5 Send with no deleted line: the reference, then the file's own language, no signs", () => {
  const lines = pick(U, R(4, 0, 7, 4));
  assert.equal(block({ lines, ref: "a.js:2-5", language: "js" }), "a.js:2-5\n```js\nnew line\nnew two\ntail\nmore\n```");
  assert.equal(block({ lines: pick(U, R(4, 4, 7, 2)), ref: "a.js:2-5", language: "js" }), "a.js:2-5\n```js\nline\nnew two\ntail\nmo\n```", "partial lines");
  assert.equal(block({ lines, ref: "a.js:2-5", language: "" }), "a.js:2-5\n```\nnew line\nnew two\ntail\nmore\n```", "a file with no extension");
});

test("T5 Send with a deleted line: a diff fence with a sign on every line, a space for context", () => {
  const lines = pick(U, R(1, 0, 5, 7));
  assert.equal(block({ lines, ref: "a.js:1-3", language: "js" }), "a.js:1-3\n```diff\n keep\n-old line\n-old two\n+new line\n+new two\n```");
  assert.equal(block({ lines: pick(U, R(1, 2, 4, 3)), ref: "a.js:1-2", language: "js" }), "a.js:1-2\n```diff\n ep\n-old line\n-old two\n+new\n```", "partial lines keep their signs");
});

test("T5 Send of only deleted lines is a diff fence under the path alone", () => {
  const lines = [L("del", 5, null, "gone")];
  assert.equal(block({ lines, ref: "a.js", language: "js" }), "a.js\n```diff\n-gone\n```");
});

test("T5 a fence longer than the backticks in the code, plain and diff", () => {
  assert.equal(block({ lines: [L("add", null, 1, "```"), L("add", null, 2, "x")], ref: "a.md:1-2", language: "md" }), "a.md:1-2\n````md\n```\nx\n````");
  assert.equal(block({ lines: [L("add", null, 1, "`````")], ref: "a.md:1", language: "md" }), "a.md:1\n``````md\n`````\n``````");
  assert.equal(block({ lines: [L("del", 1, null, "```"), L("add", null, 1, "ok")], ref: "a.md:1", language: "md" }), "a.md:1\n````diff\n-```\n+ok\n````");
});

test("T5 Send cuts at MAX_SEND_TEXT, plain and diff, and never inside an emoji", () => {
  const big = "x".repeat(MAX_SEND_TEXT + 500);
  const plain = block({ lines: [L("add", null, 1, big)], ref: "a.js:1", language: "js" });
  assert.ok(plain.startsWith("a.js:1\n```js\n"));
  assert.ok(plain.endsWith(`… (cut at ${MAX_SEND_TEXT} characters)\n\`\`\``), plain.slice(-80));
  assert.ok(plain.length < MAX_SEND_TEXT + 120, `${plain.length} characters`);
  const signed = block({ lines: [L("del", 1, null, big), L("add", null, 1, "y")], ref: "a.js:1", language: "js" });
  assert.ok(signed.startsWith("a.js:1\n```diff\n-xxx"));
  assert.ok(signed.includes(`(cut at ${MAX_SEND_TEXT} characters)`));
  assert.ok(signed.length < MAX_SEND_TEXT + 120);
  const emoji = block({ lines: [L("add", null, 1, `${"a".repeat(MAX_SEND_TEXT - 1)}😀b`)], ref: "a.js:1", language: "js" });
  assert.equal(/[\ud800-\udbff](?![\udc00-\udfff])/.test(emoji), false, "no lone high surrogate");
  assert.equal(block({ lines: [L("add", null, 1, "short")], ref: "a.js:1", language: "js" }).includes("cut at"), false, "positive control: short text is not cut");
});
