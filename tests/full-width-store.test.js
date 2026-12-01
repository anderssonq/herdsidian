// Full width as data (AC22, critical; and the pure part of AC25): readFull, fullOn, fullOff and fullState of
// lib/sidebar.js turn the layout tree and the stored record into plans, a round trip returns the very tree it started
// from, a restart needs only the tree and the record, and the real sidebar copy stores the record before its first
// layout command and clears it after its last one.
// Written from the spec and the plan's contracts only. Middle cases first: 500 and 1000 px, the left sidebar hidden.
// Never a literal for the block's max (SIDEBAR_WIDTH.max) or for the tab list (plan R11).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, settle, findById, FULL, fullLayout, apply, setViewport, mountSidebar } from "./support/full-width-kit.js";
// The kit's click (down, up, then on_click, as GPUI delivers it); full-width-kit's `click` is the palette row one.
import { click as clickNode } from "./support/sidebar-kit.js";

// A namespace import, so a missing export fails each test, not the whole file.
const sidebar = await import("../lib/sidebar.js");
const { SIDEBAR_WIDTH } = sidebar;

const BLOCK = "herdsidian";
const HIDE_LEFT = Object.freeze(["layout.hide", Object.freeze({ id: "sidebar" })]);
const HIDE_WORK = Object.freeze(["layout.hide", Object.freeze({ id: "work" })]);
const WEIGHT = Object.freeze(["layout.resize", Object.freeze({ id: BLOCK, weight: 1 })]);
const SHOW_WORK = Object.freeze(["layout.show", Object.freeze({ id: "work" })]);
const SHOW_LEFT = Object.freeze(["layout.show", Object.freeze({ id: "sidebar" })]);
const toPx = (px) => ["layout.resize", { id: BLOCK, px }];

// Freezes a value and everything in it, so a function that mutates its input throws.
function deepFreeze(value) {
  if (value && typeof value === "object") {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

// The kit's layout with the block's max tied to SIDEBAR_WIDTH.max, frozen.
const tree = (options = {}) => deepFreeze(fullLayout({ max: SIDEBAR_WIDTH.max, ...options }));
// A frozen copy of `t` after `change` edits the copy.
function edit(t, change) {
  const copy = structuredClone(t);
  change(copy);
  return deepFreeze(copy);
}
const without = (t, id) => edit(t, (c) => { c.children = c.children.filter((n) => n.id !== id); });
const blockOf = (t) => t.children.find((n) => n.id === BLOCK);

// Full width as the layout holds it: the block shown with a weight size, the work column and the left sidebar hidden.
const FULL_TREE = tree({ left: false, work: false, size: { weight: 1 } });
const record = (width, left = true, work = true) => deepFreeze({ width, left, work });
// A JSON round trip: what a restart reads back, with no object kept from before.
const reread = (value) => JSON.parse(JSON.stringify(value));

beforeEach(() => {
  // No viewport: no snap limit, so only the toggle acts.
  setViewport(null);
  state.props = {};
  state.closed = [];
  state.overlays = [];
});

// ---- The store key ----

test("AC22 the record lives in the shared store herdsidian.sidebar-full", () => {
  assert.equal(sidebar.SIDEBAR_FULL_STORE, "herdsidian.sidebar-full");
  assert.equal(sidebar.SIDEBAR_FULL_STORE, FULL);
});

// ---- readFull ----

test("AC22 readFull keeps a width of 500 and 1000 with both columns, and a stored false for left or work", () => {
  assert.deepEqual(sidebar.readFull(deepFreeze({ width: 500 })), { width: 500, left: true, work: true });
  assert.deepEqual(sidebar.readFull(record(1000)), { width: 1000, left: true, work: true });
  assert.deepEqual(sidebar.readFull(record(500, false)), { width: 500, left: false, work: true });
  assert.deepEqual(sidebar.readFull(record(500, true, false)), { width: 500, left: true, work: false });
  assert.deepEqual(sidebar.readFull(record(1000, false, false)), { width: 1000, left: false, work: false });
});

test("AC22 readFull keeps the rail", () => {
  assert.deepEqual(sidebar.readFull(deepFreeze({ width: "rail" })), { width: "rail", left: true, work: true });
  assert.deepEqual(sidebar.readFull(record("rail", false)), { width: "rail", left: false, work: true });
});

test("AC22 readFull reads left and work as false only when stored as false, and drops other keys", () => {
  assert.deepEqual(sidebar.readFull(deepFreeze({ width: 500, left: "no", work: 0 })), { width: 500, left: true, work: true });
  assert.deepEqual(sidebar.readFull(deepFreeze({ width: 500, left: null })), { width: 500, left: true, work: true });
  assert.deepEqual(sidebar.readFull(deepFreeze({ width: 500, left: false, work: true, on: true })), { width: 500, left: false, work: true });
});

test("AC22 readFull gives null for a value that is not a record or a width that is neither a number above 0 nor the rail", () => {
  const cases = [
    ["undefined", undefined],
    ["null", null],
    ["a string", "500"],
    ["a number", 500],
    ["an array", deepFreeze([500, true, true])],
    ["{}", deepFreeze({})],
    ["width 0", deepFreeze({ width: 0, left: true, work: true })],
    ["width -5", deepFreeze({ width: -5, left: true, work: true })],
    ['width "500"', deepFreeze({ width: "500", left: true, work: true })],
    ["width NaN", deepFreeze({ width: NaN, left: true, work: true })],
    ["width Infinity", deepFreeze({ width: Infinity, left: true, work: true })],
    ['width "Rail"', deepFreeze({ width: "Rail", left: true, work: true })],
    ["width null", deepFreeze({ width: null, left: true, work: true })],
  ];
  for (const [label, raw] of cases) {
    let got;
    assert.doesNotThrow(() => { got = sidebar.readFull(raw); }, label);
    assert.equal(got, null, label);
  }
});

test("AC22 readFull leaves its frozen input as it was", () => {
  const raw = deepFreeze({ width: 500, left: false, work: true, extra: [1] });
  assert.doesNotThrow(() => sidebar.readFull(raw));
  assert.deepEqual(raw, { width: 500, left: false, work: true, extra: [1] });
});

// ---- fullOn: the plan's table ----

test("AC22 fullOn from 500 px with both columns shown: the record, then hide left, hide work, weight 1", () => {
  const plan = sidebar.fullOn(tree({ width: 500 }));
  assert.deepEqual(plan.record, { width: 500, left: true, work: true });
  assert.deepEqual(plan.commands, [HIDE_LEFT, HIDE_WORK, WEIGHT]);
});

test("AC22 fullOn from 1000 px keeps 1000 as the width", () => {
  const plan = sidebar.fullOn(tree({ width: 1000 }));
  assert.deepEqual(plan.record, { width: 1000, left: true, work: true });
  assert.deepEqual(plan.commands, [HIDE_LEFT, HIDE_WORK, WEIGHT]);
});

test("AC22 fullOn with the left sidebar hidden before: left false and no hide for it", () => {
  const plan = sidebar.fullOn(tree({ width: 500, left: false }));
  assert.deepEqual(plan.record, { width: 500, left: false, work: true });
  assert.deepEqual(plan.commands, [HIDE_WORK, WEIGHT]);
});

test("AC22 fullOn with the work column hidden before: work false and no hide for it", () => {
  const plan = sidebar.fullOn(tree({ width: 500, work: false }));
  assert.deepEqual(plan.record, { width: 500, left: true, work: false });
  assert.deepEqual(plan.commands, [HIDE_LEFT, WEIGHT]);
});

test("AC22 fullOn from the rail (44 px) stores the rail", () => {
  const plan = sidebar.fullOn(tree({ width: 44 }));
  assert.deepEqual(plan.record, { width: "rail", left: true, work: true });
  assert.deepEqual(plan.commands, [HIDE_LEFT, HIDE_WORK, WEIGHT]);
});

test("AC22 fullOn at the rail boundary: 159 px is the rail, 160 px is a width", () => {
  assert.deepEqual(sidebar.fullOn(tree({ width: 159 })).record, { width: "rail", left: true, work: true });
  assert.deepEqual(sidebar.fullOn(tree({ width: 160 })).record, { width: 160, left: true, work: true });
});

test("AC22 fullOn keeps a px size as it is, also above the restore range", () => {
  assert.deepEqual(sidebar.fullOn(tree({ width: SIDEBAR_WIDTH.max })).record, { width: SIDEBAR_WIDTH.max, left: true, work: true });
  assert.deepEqual(sidebar.fullOn(tree({ width: SIDEBAR_WIDTH.max + 1 })).record, { width: SIDEBAR_WIDTH.max + 1, left: true, work: true });
});

test("AC22 fullOn with a weight size and the work column shown stores 380", () => {
  const plan = sidebar.fullOn(tree({ size: { weight: 1 } }));
  assert.deepEqual(plan.record, { width: 380, left: true, work: true });
  assert.deepEqual(plan.commands, [HIDE_LEFT, HIDE_WORK, WEIGHT]);
});

test("AC22 fullOn is null when full width is on already, from both columns or from the left sidebar shown", () => {
  assert.equal(sidebar.fullOn(FULL_TREE), null);
  assert.equal(sidebar.fullOn(tree({ work: false, size: { weight: 1 } })), null);
});

test("AC22 fullOn is null when the block is hidden", () => {
  // Control: the same layout with the block shown gives a plan.
  assert.ok(sidebar.fullOn(tree({ width: 500 })), "control: a plan with the block shown");
  assert.equal(sidebar.fullOn(tree({ width: 500, hidden: true })), null);
});

test("AC22 fullOn is null without a work column, with max 760 or one under SIDEBAR_WIDTH.max, and without the block", () => {
  // Control: the same layout with a work column and the full max gives a plan.
  assert.ok(sidebar.fullOn(tree({ width: 500 })), "control: a plan with the full layout");
  assert.equal(sidebar.fullOn(without(tree({ width: 500 }), "work")), null, "no work node");
  assert.equal(sidebar.fullOn(tree({ width: 500, max: 760 })), null, "max 760");
  assert.equal(sidebar.fullOn(tree({ width: 500, max: SIDEBAR_WIDTH.max - 1 })), null, "max one under");
  assert.equal(sidebar.fullOn(without(tree({ width: 500 }), BLOCK)), null, "no block");
});

test("AC22 fullOn with no max on the block, or a max above SIDEBAR_WIDTH.max, can turn on", () => {
  const plan = sidebar.fullOn(edit(tree({ width: 500 }), (c) => { delete blockOf(c).max; }));
  assert.deepEqual(plan?.record, { width: 500, left: true, work: true });
  const above = sidebar.fullOn(tree({ width: 500, max: SIDEBAR_WIDTH.max + 1 }));
  assert.deepEqual(above?.record, { width: 500, left: true, work: true });
});

test("AC22 fullOn and fullOff with no left sidebar node in the layout", () => {
  const plan = sidebar.fullOn(without(tree({ width: 500 }), "sidebar"));
  assert.deepEqual(plan.record, { width: 500, left: false, work: true });
  assert.deepEqual(plan.commands, [HIDE_WORK, WEIGHT]);
  const off = sidebar.fullOff(without(FULL_TREE, "sidebar"), record(500));
  assert.deepEqual(off.commands, [toPx(500), SHOW_WORK]);
});

// ---- fullOff: the plan's table ----

test("AC22 fullOff with a record of 500: resize to 500, show work, show the left sidebar, width 500", () => {
  const plan = sidebar.fullOff(FULL_TREE, record(500));
  assert.deepEqual(plan.commands, [toPx(500), SHOW_WORK, SHOW_LEFT]);
  assert.equal(plan.width, 500);
});

test("AC22 fullOff with a record of 1000 restores 1000", () => {
  const plan = sidebar.fullOff(FULL_TREE, record(1000));
  assert.deepEqual(plan.commands, [toPx(1000), SHOW_WORK, SHOW_LEFT]);
  assert.equal(plan.width, 1000);
});

test("AC22 fullOff with left false does not show the left sidebar", () => {
  const plan = sidebar.fullOff(FULL_TREE, record(500, false));
  assert.deepEqual(plan.commands, [toPx(500), SHOW_WORK]);
  assert.equal(plan.width, 500);
});

test("AC22 fullOff with work false does not show the work column", () => {
  const plan = sidebar.fullOff(tree({ work: false, size: { weight: 1 } }), record(500, true, false));
  assert.deepEqual(plan.commands, [toPx(500)]);
});

test("AC22 fullOff shows nothing that is shown already", () => {
  // The person showed the left sidebar and the work column with their own keys while full width was on.
  const plan = sidebar.fullOff(tree({ size: { weight: 1 } }), record(500));
  assert.deepEqual(plan.commands, [toPx(500)]);
});

test("AC22 fullOff from the rail record ends at 44 px with no width to keep", () => {
  const plan = sidebar.fullOff(FULL_TREE, record("rail"));
  assert.deepEqual(plan.commands, [toPx(44), SHOW_WORK, SHOW_LEFT]);
  assert.equal(plan.width, null);
});

test("AC22 fullOff restores 380 for a width outside 160..SIDEBAR_WIDTH.max", () => {
  for (const width of [159, SIDEBAR_WIDTH.max + 1, 1]) {
    const plan = sidebar.fullOff(FULL_TREE, record(width));
    assert.deepEqual(plan.commands, [toPx(380), SHOW_WORK, SHOW_LEFT], String(width));
    assert.equal(plan.width, 380, String(width));
  }
});

test("AC22 fullOff keeps the ends of the range: 160 and SIDEBAR_WIDTH.max", () => {
  assert.deepEqual(sidebar.fullOff(FULL_TREE, record(160)).commands, [toPx(160), SHOW_WORK, SHOW_LEFT]);
  const top = sidebar.fullOff(FULL_TREE, record(SIDEBAR_WIDTH.max));
  assert.deepEqual(top.commands, [toPx(SIDEBAR_WIDTH.max), SHOW_WORK, SHOW_LEFT]);
  assert.equal(top.width, SIDEBAR_WIDTH.max);
});

test("AC22 fullOff with a damaged record restores 380 with both columns shown", () => {
  for (const raw of [deepFreeze({ width: "abc", left: false, work: false }), deepFreeze({ width: 0, left: false }), "500", deepFreeze([500])]) {
    const plan = sidebar.fullOff(FULL_TREE, raw);
    assert.deepEqual(plan.commands, [toPx(380), SHOW_WORK, SHOW_LEFT], JSON.stringify(raw));
    assert.equal(plan.width, 380, JSON.stringify(raw));
  }
});

test("AC22 fullOff with no record restores 380 with both columns shown", () => {
  for (const raw of [undefined, null]) {
    const plan = sidebar.fullOff(FULL_TREE, raw);
    assert.deepEqual(plan.commands, [toPx(380), SHOW_WORK, SHOW_LEFT], String(raw));
    assert.equal(plan.width, 380, String(raw));
  }
});

test("AC22 fullOff with rail: true ends at 44 px and keeps the record's width as the width before", () => {
  const plan = sidebar.fullOff(FULL_TREE, record(500), { rail: true });
  assert.deepEqual(plan.commands, [toPx(44), SHOW_WORK, SHOW_LEFT]);
  assert.equal(plan.width, 500);
  const left = sidebar.fullOff(FULL_TREE, record(1000, false), { rail: true });
  assert.deepEqual(left.commands, [toPx(44), SHOW_WORK]);
  assert.equal(left.width, 1000);
  assert.equal(sidebar.fullOff(FULL_TREE, record("rail"), { rail: true }).width, null);
});

test("AC22 fullOff with rail: true and no record, or a width outside the range, keeps 380 as the width before", () => {
  const none = sidebar.fullOff(FULL_TREE, null, { rail: true });
  assert.deepEqual(none.commands, [toPx(44), SHOW_WORK, SHOW_LEFT]);
  assert.equal(none.width, 380);
  assert.equal(sidebar.fullOff(FULL_TREE, record(5), { rail: true }).width, 380);
});

test("AC22 fullOff is null when the layout cannot do full width", () => {
  // Control: the full layout gives a plan.
  assert.ok(sidebar.fullOff(FULL_TREE, record(500)), "control: a plan with the full layout");
  assert.equal(sidebar.fullOff(without(FULL_TREE, "work"), record(500)), null, "no work node");
  assert.equal(sidebar.fullOff(edit(FULL_TREE, (c) => { blockOf(c).max = 760; }), record(500)), null, "max 760");
});

// ---- Round trips through the simulator ----

// on, off, on, off from `start`: after each off the tree deep-equals the start; each on stores the same record.
function roundTrip(start, expected) {
  const records = [];
  let now = start;
  for (const round of [1, 2]) {
    const on = sidebar.fullOn(now);
    assert.ok(on, `round ${round}: a plan to turn on`);
    records.push(on.record);
    const stored = deepFreeze(structuredClone(on.record));
    now = deepFreeze(apply(now, on.commands));
    const s = sidebar.fullState(now, stored);
    assert.equal(s.on, true, `round ${round}: on after the commands`);
    assert.equal(s.settle, null, `round ${round}: nothing to settle while on`);
    assert.equal(blockOf(now).hidden, undefined, `round ${round}: the block is shown`);
    const off = sidebar.fullOff(now, stored);
    now = deepFreeze(apply(now, off.commands));
    assert.deepEqual(now, start, `round ${round}: off returns the start`);
    assert.equal(sidebar.fullState(now, null).on, false, `round ${round}: off after the commands`);
  }
  assert.deepEqual(records[0], expected);
  assert.deepEqual(records[1], records[0], "each on stores the same record");
}

test("AC22 on, off, on, off from 500 px returns the same tree and the same record", () => {
  roundTrip(tree({ width: 500 }), { width: 500, left: true, work: true });
});

test("AC22 on, off, on, off from 1000 px returns the same tree and the same record", () => {
  roundTrip(tree({ width: 1000 }), { width: 1000, left: true, work: true });
});

test("AC22 on, off, on, off with the left sidebar hidden keeps it hidden", () => {
  roundTrip(tree({ width: 500, left: false }), { width: 500, left: false, work: true });
});

test("AC22 on, off, on, off with the work column hidden before keeps it hidden", () => {
  roundTrip(tree({ width: 500, work: false }), { width: 500, left: true, work: false });
});

test("AC22 on, off, on, off from the rail: a rail stays a rail", () => {
  const start = tree({ width: 44 });
  roundTrip(start, { width: "rail", left: true, work: true });
});

test("AC22 the full tree after on is the full-width state of the layout", () => {
  const on = sidebar.fullOn(tree({ width: 500 }));
  assert.deepEqual(apply(tree({ width: 500 }), on.commands), FULL_TREE);
});

// ---- fullState ----

test("AC22 fullState: the full tree is on, with the record read", () => {
  const s = sidebar.fullState(FULL_TREE, record(500));
  assert.equal(s.can, true);
  assert.equal(s.on, true);
  assert.deepEqual(s.record, { width: 500, left: true, work: true });
  assert.equal(s.settle, null);
});

test("AC25 fullState: on comes from the layout alone, with no record or a damaged one", () => {
  for (const raw of [undefined, null, deepFreeze({ width: "abc" })]) {
    const s = sidebar.fullState(FULL_TREE, raw);
    assert.equal(s.on, true, JSON.stringify(raw));
    assert.equal(s.record, null, JSON.stringify(raw));
    assert.equal(s.settle, null, JSON.stringify(raw));
  }
});

test("AC22 fullState: a stored record does not make the layout on", () => {
  const s = sidebar.fullState(tree({ width: 500 }), record(500));
  assert.equal(s.can, true);
  assert.equal(s.on, false);
  assert.deepEqual(s.record, { width: 500, left: true, work: true });
});

test("AC22 fullState: not on with the work column shown, with the block hidden, or with a px size", () => {
  // Control: the full tree is on.
  assert.equal(sidebar.fullState(FULL_TREE, record(500)).on, true, "control");
  assert.equal(sidebar.fullState(tree({ left: false, size: { weight: 1 } }), record(500)).on, false, "work shown");
  assert.equal(sidebar.fullState(tree({ left: false, work: false, size: { weight: 1 }, hidden: true }), record(500)).on, false, "block hidden");
  assert.equal(sidebar.fullState(tree({ left: false, work: false, width: 500 }), record(500)).on, false, "px size");
});

test("AC22 fullState: can is false without a work column, with max 760, for {} and undefined", () => {
  // Control: the full layout can.
  assert.equal(sidebar.fullState(tree({ width: 500 }), null).can, true, "control");
  assert.equal(sidebar.fullState(edit(tree({ width: 500 }), (c) => { delete blockOf(c).max; }), null).can, true, "no max");
  assert.equal(sidebar.fullState(tree({ width: 500, max: SIDEBAR_WIDTH.max + 1 }), null).can, true, "max above");
  const cases = [
    ["no work node", without(FULL_TREE, "work")],
    ["no block", without(FULL_TREE, BLOCK)],
    ["max 760", edit(FULL_TREE, (c) => { blockOf(c).max = 760; })],
    ["max one under", edit(FULL_TREE, (c) => { blockOf(c).max = SIDEBAR_WIDTH.max - 1; })],
    ["{}", deepFreeze({})],
    ["undefined", undefined],
  ];
  for (const [label, t] of cases) {
    const s = sidebar.fullState(t, record(500));
    assert.equal(s.can, false, label);
    assert.equal(s.on, false, label);
    assert.equal(s.settle, null, label);
  }
});

// The settle table. Each row: the tree, the record, the commands (null: no settle).
const SETTLE_ROWS = [
  ["H yes, P no, a record: the fullOff commands", tree({ hidden: true, left: false, work: false, size: { weight: 1 } }), record(500), [toPx(500), SHOW_WORK, SHOW_LEFT]],
  ["H yes, P no, a record with left false", tree({ hidden: true, left: false, work: false, size: { weight: 1 } }), record(1000, false), [toPx(1000), SHOW_WORK]],
  ["H yes, P no, no record: the defaults", tree({ hidden: true, left: false, work: false, size: { weight: 1 } }), undefined, [toPx(380), SHOW_WORK, SHOW_LEFT]],
  ["H yes, P no, the rail record", tree({ hidden: true, left: false, work: false, size: { weight: 1 } }), record("rail"), [toPx(44), SHOW_WORK, SHOW_LEFT]],
  // Ruling: the window is never empty (R10 wins over the record), so work is shown; the left sidebar follows the record.
  ["H yes, P no, a record with work false: work is shown anyway", tree({ hidden: true, left: false, work: false, size: { weight: 1 } }), record(500, true, false), [toPx(500), SHOW_WORK, SHOW_LEFT]],
  ["H yes, P no, a record with left and work false: work is shown, left stays hidden", tree({ hidden: true, left: false, work: false, size: { weight: 1 } }), record(500, false, false), [toPx(500), SHOW_WORK]],
  ["H yes, P yes, a record: show work and left, no resize", tree({ hidden: true, left: false, work: false, width: 500 }), record(1000), [SHOW_WORK, SHOW_LEFT]],
  ["H yes, P yes, a record with left and work false: work is shown, left stays hidden", tree({ hidden: true, left: false, work: false, width: 500 }), record(1000, false, false), [SHOW_WORK]],
  ["H no, P yes, a record with work false: work is shown anyway", tree({ left: false, work: false, width: 700 }), record(500, true, false), [SHOW_WORK, SHOW_LEFT]],
  ["H no, P yes, a record: an edge drag, the px stays", tree({ left: false, work: false, width: 700 }), record(500), [SHOW_WORK, SHOW_LEFT]],
  ["H no, P yes, a record with left false", tree({ left: false, work: false, width: 700 }), record(500, false), [SHOW_WORK]],
  ["H no, P yes, a record, the left sidebar shown already", tree({ work: false, width: 700 }), record(500), [SHOW_WORK]],
  ["H yes, P yes, no record: work hidden by the person", tree({ hidden: true, work: false, width: 500 }), undefined, null],
  ["H no, P yes, no record: work hidden by the person", tree({ work: false, width: 500 }), undefined, null],
  ["H no, P yes, a damaged record: work hidden by the person", tree({ work: false, width: 500 }), deepFreeze({ width: 0 }), null],
  ["H no, P no, a record: this is on", FULL_TREE, record(500), null],
  ["H no, P no, no record: this is on", FULL_TREE, undefined, null],
  ["work shown: nothing to settle", tree({ hidden: true, size: { weight: 1 } }), record(500), null],
  ["cannot: max 760", edit(tree({ hidden: true, left: false, work: false, size: { weight: 1 } }), (c) => { blockOf(c).max = 760; }), record(500), null],
];

for (const [label, t, raw, commands] of SETTLE_ROWS) {
  test(`AC25 fullState settle: ${label}`, () => {
    const s = sidebar.fullState(t, raw);
    if (commands === null) {
      assert.equal(s.settle, null);
      return;
    }
    assert.ok(s.settle, "a settle is planned");
    assert.deepEqual(s.settle.commands, commands);
    // The window is never empty after the settle: the work column is shown.
    const after = apply(t, s.settle.commands);
    assert.equal(after.children.find((n) => n.id === "work").hidden, undefined, "work is shown after the settle");
  });
}

// ---- Restart (AC25) ----

// On from `start`, then a restart: the tree and the record read back as new objects, nothing kept from before.
function restartFrom(start, expected) {
  const on = sidebar.fullOn(start);
  const tree1 = deepFreeze(reread(apply(start, on.commands)));
  const raw = deepFreeze(reread(on.record));
  const s = sidebar.fullState(tree1, raw);
  assert.equal(s.on, true, "on after the restart");
  assert.deepEqual(s.record, expected);
  const off = sidebar.fullOff(deepFreeze(reread(tree1)), deepFreeze(reread(raw)));
  assert.deepEqual(apply(tree1, off.commands), start, "off restores the first width and columns");
}

test("AC25 after a restart in full width from 500 px, the state is on and off restores 500", () => {
  restartFrom(tree({ width: 500 }), { width: 500, left: true, work: true });
});

test("AC25 after a restart in full width from 1000 px with the left sidebar hidden, off restores exactly that", () => {
  restartFrom(tree({ width: 1000, left: false }), { width: 1000, left: false, work: true });
});

test("AC25 after a restart in full width from the rail, off restores the rail", () => {
  restartFrom(tree({ width: 44 }), { width: "rail", left: true, work: true });
});

// ---- No throw, no mutation ----

test("AC22 fullOn, fullOff and fullState never throw and give nothing for a tree that is not a layout", () => {
  const trees = [undefined, null, "x", 5, deepFreeze([]), deepFreeze({}), deepFreeze({ id: "root" }), deepFreeze({ id: "root", children: "x" }), deepFreeze({ id: "root", children: [null, 3, "x"] })];
  const raws = [undefined, null, "x", 5, deepFreeze([]), deepFreeze({}), record(500), record("rail")];
  for (const t of trees) {
    for (const raw of raws) {
      const label = `${JSON.stringify(t)} / ${JSON.stringify(raw)}`;
      let on, off, rail, s;
      assert.doesNotThrow(() => {
        on = sidebar.fullOn(t);
        off = sidebar.fullOff(t, raw);
        rail = sidebar.fullOff(t, raw, { rail: true });
        s = sidebar.fullState(t, raw);
      }, label);
      assert.equal(on, null, `fullOn: ${label}`);
      assert.equal(off, null, `fullOff: ${label}`);
      assert.equal(rail, null, `fullOff rail: ${label}`);
      assert.equal(s.can, false, `can: ${label}`);
      assert.equal(s.on, false, `on: ${label}`);
      assert.equal(s.settle, null, `settle: ${label}`);
    }
  }
});

test("AC22 fullOn, fullOff and fullState leave their frozen inputs as they were", () => {
  const start = tree({ width: 500, left: false });
  const raw = record(1000, false);
  const copies = [structuredClone(start), structuredClone(FULL_TREE), structuredClone(raw)];
  assert.doesNotThrow(() => {
    sidebar.fullOn(start);
    sidebar.fullOff(FULL_TREE, raw);
    sidebar.fullOff(FULL_TREE, raw, { rail: true });
    sidebar.fullState(FULL_TREE, raw);
    sidebar.fullState(SETTLE_ROWS[0][1], raw);
  });
  assert.deepEqual([start, FULL_TREE, raw], copies);
});

// ---- Through the real sidebar copy ----

const layoutRuns = () => state.runs.filter(([name]) => typeof name === "string" && name.startsWith("layout.")).map((r) => structuredClone(r));

// Replaces state.shared with a copy whose record key logs each write with the layout commands run before it.
function recordWrites() {
  const log = [];
  const store = { ...state.shared };
  let value = store[FULL];
  delete store[FULL];
  Object.defineProperty(store, FULL, {
    enumerable: true,
    configurable: true,
    get: () => value,
    set(next) {
      log.push({ value: next, before: layoutRuns() });
      value = next;
    },
  });
  state.shared = store;
  return log;
}

// The notes-full button of a fresh render.
function fullButton(mount, label = "the notes-full button is drawn") {
  const node = findById(mount.tree(), "notes-full");
  assert.ok(node, label);
  return node;
}

// Presses the notes-full button of a fresh render.
const pressFull = (mount) => clickNode(fullButton(mount), mount.cx);

// The layout commands ran: the kit's state.layout becomes the tree after them, and the record of runs empties.
function applyRuns() {
  state.layout = deepFreeze(apply(state.layout, state.runs));
  state.runs = [];
}

// The stored values by reference: a store that was not written keeps the very same object.
const refsOf = () => ({ ...state.shared });
function assertNoWrite(refs, label) {
  assert.deepEqual(Object.keys(state.shared).sort(), Object.keys(refs).sort(), `${label}: the store keys`);
  for (const key of Object.keys(refs)) assert.equal(state.shared[key], refs[key], `${label}: ${key}`);
}

test("AC22 the notes-full button stores the record before the first layout command", async () => {
  const mount = await mountSidebar({ layout: tree({ width: 500 }), shared: {} });
  const log = recordWrites();
  pressFull(mount);
  assert.equal(log.length, 1, "one write of the record");
  assert.deepEqual(log[0].value, { width: 500, left: true, work: true });
  assert.deepEqual(log[0].before, [], "no layout command before the record");
  assert.deepEqual(layoutRuns(), [HIDE_LEFT, HIDE_WORK, WEIGHT]);
});

test("AC22 the full command stores the record before the first layout command", async () => {
  state.shared = {};
  const log = recordWrites();
  await mountSidebar({ layout: tree({ width: 1000, left: false }), commands: ["full"] });
  assert.equal(log.length, 1, "one write of the record");
  assert.deepEqual(log[0].value, { width: 1000, left: false, work: true });
  assert.deepEqual(log[0].before, [], "no layout command before the record");
  assert.deepEqual(layoutRuns(), [HIDE_WORK, WEIGHT]);
});

test("AC22 the notes-full button in full width clears the record after the last layout command", async () => {
  const mount = await mountSidebar({ layout: FULL_TREE, shared: { [FULL]: record(500) } });
  const log = recordWrites();
  pressFull(mount);
  assert.equal(log.length, 1, "one write of the record");
  assert.equal(log[0].value ?? null, null, "the record is cleared");
  assert.deepEqual(log[0].before, [toPx(500), SHOW_WORK, SHOW_LEFT], "every layout command ran before the clear");
  assert.deepEqual(layoutRuns(), [toPx(500), SHOW_WORK, SHOW_LEFT], "no layout command after the clear");
});

test("AC22 the full command in full width clears the record after the last layout command", async () => {
  state.shared = { [FULL]: record(1000, false) };
  const log = recordWrites();
  await mountSidebar({ layout: FULL_TREE, commands: ["full"] });
  assert.equal(log.length, 1, "one write of the record");
  assert.equal(log[0].value ?? null, null, "the record is cleared");
  assert.deepEqual(log[0].before, [toPx(1000), SHOW_WORK]);
  assert.deepEqual(layoutRuns(), [toPx(1000), SHOW_WORK]);
});

test("AC22 a press of notes-full when the layout can no longer do full width writes nothing and runs nothing", async () => {
  // Control: with the full layout a press of the same button runs the plan.
  const control = await mountSidebar({ layout: tree({ width: 500 }), shared: {} });
  pressFull(control);
  assert.deepEqual(layoutRuns(), [HIDE_LEFT, HIDE_WORK, WEIGHT], "control: the press runs with the full layout");
  for (const [label, layout] of [["max 760", tree({ width: 500, max: 760 })], ["no work node", without(tree({ width: 500 }), "work")]]) {
    const stale = record(900, false, false);
    const mount = await mountSidebar({ layout: tree({ width: 500 }), shared: { [FULL]: stale } });
    // Control: with the full layout the button is drawn.
    const node = fullButton(mount, `${label}: control, the button is drawn`);
    await settle();
    state.layout = layout;
    state.runs = [];
    const log = recordWrites();
    const before = structuredClone(state.shared);
    const refs = refsOf();
    clickNode(node, mount.cx);
    assert.equal(log.length, 0, `${label}: no write of the record`);
    assertNoWrite(refs, `${label}: in the turn of the press`);
    assert.deepEqual(state.runs, [], `${label}: nothing runs`);
    await settle();
    assertNoWrite(refs, `${label}: after the press settles`);
    assert.deepEqual(state.shared, before, label);
    assert.deepEqual(state.runs, [], `${label}: nothing runs, settled`);
    assert.equal(log.length, 0, `${label}: no write of the record, settled`);
    assert.equal(state.shared[FULL], stale, `${label}: the stale record is the same object`);
  }
});

test("AC22 the full command when the layout cannot do full width writes nothing and runs nothing", async () => {
  const stale = record(900, false, false);
  // Control: with the full layout the same command reaches the copy and runs the plan.
  await mountSidebar({ layout: tree({ width: 500 }), shared: { [FULL]: stale }, commands: ["full"] });
  assert.deepEqual(layoutRuns(), [HIDE_LEFT, HIDE_WORK, WEIGHT], "control: the command runs with the full layout");
  for (const [label, layout] of [["max 760", tree({ width: 500, max: 760 })], ["no work node", without(tree({ width: 500 }), "work")]]) {
    await mountSidebar({ layout, shared: { [FULL]: stale } });
    const quiet = structuredClone(state.shared);
    state.shared = { [FULL]: stale };
    const log = recordWrites();
    await mountSidebar({ layout, commands: ["full"] });
    assert.equal(log.length, 0, `${label}: no write of the record`);
    assert.deepEqual(state.runs, [], `${label}: nothing runs`);
    assert.equal(state.shared[FULL], stale, `${label}: the stale record is the same object`);
    assert.deepEqual(state.shared, quiet, `${label}: the stores equal a mount with no command`);
  }
});

// ---- End to end: one case per state transition ----

test("AC22 on then off through the sidebar copy: the tree returns to 500 px with both columns, the record is cleared", async () => {
  const start = tree({ width: 500 });
  const mount = await mountSidebar({ layout: start, shared: {} });
  pressFull(mount);
  assert.deepEqual(state.shared[FULL], { width: 500, left: true, work: true });
  applyRuns();
  assert.deepEqual(state.layout, FULL_TREE, "full width after on");
  assert.equal(sidebar.fullState(state.layout, state.shared[FULL]).on, true);
  pressFull(mount);
  applyRuns();
  assert.deepEqual(state.layout, start, "the start after off");
  assert.equal(state.shared[FULL] ?? null, null, "the record is cleared");
});

test("AC25 on, restart, off through the sidebar copy: 1000 px with the left sidebar hidden comes back", async () => {
  const start = tree({ width: 1000, left: false });
  const first = await mountSidebar({ layout: start, shared: {} });
  pressFull(first);
  applyRuns();
  // The restart: a new copy, the tree and the record read back as new objects.
  const kept = reread(state.shared[FULL]);
  const second = await mountSidebar({ layout: deepFreeze(reread(state.layout)), shared: { [FULL]: kept } });
  assert.equal(sidebar.fullState(state.layout, state.shared[FULL]).on, true, "on after the restart");
  pressFull(second);
  applyRuns();
  assert.deepEqual(state.layout, start, "the start after off");
  assert.equal(state.shared[FULL] ?? null, null, "the record is cleared");
});

test("AC22 rail, on, off through the sidebar copy: a rail stays a rail", async () => {
  const start = tree({ width: 44 });
  const mount = await mountSidebar({ layout: start, shared: {}, commands: ["full"] });
  assert.deepEqual(state.shared[FULL], { width: "rail", left: true, work: true });
  applyRuns();
  assert.deepEqual(state.layout, FULL_TREE, "full width after on");
  pressFull(mount);
  assert.deepEqual(layoutRuns(), [toPx(44), SHOW_WORK, SHOW_LEFT]);
  applyRuns();
  assert.deepEqual(state.layout, start, "the rail after off");
  assert.equal(state.shared[FULL] ?? null, null, "the record is cleared");
});

// ---- Interleavings: another write between two presses, each its own test ----

test("AC22 a stale record in the store is replaced whole when full width turns on", async () => {
  const mount = await mountSidebar({ layout: tree({ width: 500 }), shared: { [FULL]: record(900, false, false) } });
  mount.tree();
  await settle();
  pressFull(mount);
  assert.deepEqual(state.shared[FULL], { width: 500, left: true, work: true });
  assert.deepEqual(layoutRuns(), [HIDE_LEFT, HIDE_WORK, WEIGHT]);
});

test("AC22 the record cleared by another copy while on: the press still turns off, at 380 with both columns", async () => {
  const mount = await mountSidebar({ layout: tree({ width: 500 }), shared: {} });
  pressFull(mount);
  applyRuns();
  // The button of the render before the other copy's write; it is pressed after that write.
  const node = fullButton(mount);
  state.shared[FULL] = null;
  mount.tree();
  await settle();
  const log = recordWrites();
  clickNode(node, mount.cx);
  assert.deepEqual(layoutRuns(), [toPx(380), SHOW_WORK, SHOW_LEFT], "off, not on again");
  assert.equal(log.length, 1, "one write of the record");
  assert.equal(log[0].value ?? null, null, "the record is cleared");
  assert.deepEqual(log[0].before, [toPx(380), SHOW_WORK, SHOW_LEFT], "after the last layout command");
  applyRuns();
  assert.deepEqual(state.layout, tree({ width: 380 }));
});

test("AC22 the left sidebar shown by the person while on: off does not show it again and restores the width", async () => {
  const start = tree({ width: 500 });
  const mount = await mountSidebar({ layout: start, shared: {} });
  pressFull(mount);
  applyRuns();
  // The button of the render before the person's key; it is pressed after it.
  const node = fullButton(mount);
  state.layout = deepFreeze(apply(state.layout, [SHOW_LEFT]));
  mount.tree();
  await settle();
  clickNode(node, mount.cx);
  assert.deepEqual(layoutRuns(), [toPx(500), SHOW_WORK]);
  applyRuns();
  assert.deepEqual(state.layout, start);
  assert.equal(state.shared[FULL] ?? null, null);
});

test("AC22 the record overwritten by another copy while on: off restores what the store holds at the press", async () => {
  const mount = await mountSidebar({ layout: tree({ width: 500 }), shared: {} });
  pressFull(mount);
  applyRuns();
  // The button of the render before the other copy's write; it is pressed after that write.
  const node = fullButton(mount);
  state.shared[FULL] = record(1000, false);
  mount.tree();
  await settle();
  clickNode(node, mount.cx);
  assert.deepEqual(layoutRuns(), [toPx(1000), SHOW_WORK], "the record is read at the press");
  applyRuns();
  assert.deepEqual(state.layout, tree({ width: 1000, left: false }));
});
