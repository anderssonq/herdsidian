// The pure rules of the Changes IDE layout (PR 6, TB3): the constants, the two-column rule, the diff column width, the mode key
// and the two texts. Written from the plan's Decision 2 and the `changes-ide.js` contract. The module loads lazily, so a
// missing export fails one test, not the file.
import { test } from "node:test";
import assert from "node:assert/strict";

let mod = null, failure = null;
try { mod = await import("../mods/herdsidian/changes-ide.js"); } catch (e) { failure = e; }
const api = () => { if (failure) throw failure; return mod; };

// Unknown widths (lesson 6): never two columns, whatever fullOn says.
const UNKNOWN_WIDTHS = [null, undefined, Number.NaN, "900", -1, Number.POSITIVE_INFINITY];
// Unknown full-width flags: only the boolean true counts.
const UNKNOWN_FULL = [1, "true", null, undefined, 0, "", {}];
// A value for a test label: strings are quoted, so "900" does not read as the number 900.
const show = (v) => (typeof v === "string" || (typeof v === "object" && v !== null) ? JSON.stringify(v) : String(v));

test("IDE is { list: 280, min: 760, band: 720 }", () => {
  assert.deepEqual({ ...api().IDE }, { list: 280, min: 760, band: 720 });
});

test("the two texts are word for word", () => {
  assert.equal(api().SELECT_TEXT, "Select a file to see its diff.");
  assert.equal(api().NARROW_TEXT, "Split needs 520 px for the diff: shown unified.");
});

// ---- twoColumns

test("twoColumns is true for (true, 760) and (true, 5000), and the result is the boolean true", () => {
  assert.equal(api().twoColumns(true, 760), true);
  assert.equal(api().twoColumns(true, 5000), true);
});

test("twoColumns control: 760 is the edge, a hair under it is one column, a hair over it is two", () => {
  assert.equal(api().twoColumns(true, 759.9), false);
  assert.equal(api().twoColumns(true, 759.999), false);
  assert.equal(api().twoColumns(true, 760.1), true);
});

test("twoColumns is false when full width is off, at any width", () => {
  for (const width of [0, 400, 760, 2000, 5000]) assert.equal(api().twoColumns(false, width), false, `width ${width}`);
});

for (const width of UNKNOWN_WIDTHS) {
  test(`twoColumns(true, ${show(width)}) is false (an unknown width never gives two columns)`, () => {
    assert.equal(api().twoColumns(true, width), false);
  });
}

for (const fullOn of UNKNOWN_FULL) {
  test(`twoColumns(${show(fullOn)}, 2000) is false (only fullOn === true counts)`, () => {
    assert.equal(api().twoColumns(fullOn, 2000), false);
    // Control: the same width with the real true does give two columns.
    assert.equal(api().twoColumns(true, 2000), true);
  });
}

test("twoColumns(true, 0) and a negative width are false", () => {
  assert.equal(api().twoColumns(true, 0), false);
  assert.equal(api().twoColumns(true, -760), false);
});

// ---- diffWidth

test("diffWidth(760) is 480 and diffWidth(1200) is 920", () => {
  assert.equal(api().diffWidth(760), 480);
  assert.equal(api().diffWidth(1200), 920);
});

test("diffWidth is the width less the list column (280)", () => {
  for (const width of [761, 900, 1500.5]) assert.equal(api().diffWidth(width), width - api().IDE.list, `width ${width}`);
});

// ---- modeKey

test('modeKey gives "normal" when full width is off, at any width', () => {
  for (const width of [0, 400, 760, 1200, null, undefined]) assert.equal(api().modeKey(false, width), "normal", `width ${width}`);
});

test('modeKey gives "full" for full width under 760 or with an unknown width', () => {
  for (const width of [0, 400, 759.9, null, undefined, Number.NaN, "900", -1, Number.POSITIVE_INFINITY]) {
    assert.equal(api().modeKey(true, width), "full", `width ${show(width)}`);
  }
});

test('modeKey gives "ide" for full width at 760 or more', () => {
  for (const width of [760, 760.1, 1200, 5000]) assert.equal(api().modeKey(true, width), "ide", `width ${width}`);
});

test('modeKey control: the same width flips from "normal" to "ide" only with full width on', () => {
  assert.equal(api().modeKey(false, 1200), "normal");
  assert.equal(api().modeKey(true, 1200), "ide");
});

for (const fullOn of UNKNOWN_FULL) {
  test(`modeKey(${show(fullOn)}, 2000) is never "ide" (an unknown flag is not full width)`, () => {
    assert.notEqual(api().modeKey(fullOn, 2000), "ide");
    // Control: the real true at the same width is "ide".
    assert.equal(api().modeKey(true, 2000), "ide");
  });
}

test("modeKey agrees with twoColumns: ide exactly when twoColumns is true", () => {
  const cases = [[true, 760], [true, 759.9], [true, 5000], [false, 2000], [true, null], [true, Number.NaN], [1, 2000], ["true", 2000], [null, 2000]];
  for (const [fullOn, width] of cases) {
    assert.equal(api().modeKey(fullOn, width) === "ide", api().twoColumns(fullOn, width), `${show(fullOn)}, ${show(width)}`);
  }
});
