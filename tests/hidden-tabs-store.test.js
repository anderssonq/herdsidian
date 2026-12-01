// The hidden sidebar tabs as data (AC2, AC3, AC4, AC6, critical): readHidden, enabledTabs, resolveSidebar,
// toggleHidden and shownTabs never let a hidden tab be drawn or every tab be hidden, the real palette writes only the
// hidden list (and the tab or split it must fix) in one turn, and a stored hidden tab is never drawn.
// Written from the spec and the plan's contracts only. Middle cases first: Files or Changes, a non-canonical order.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  state,
  settle,
  findById,
  walk,
  cxWithSleep,
  mountNotes,
  mountPalette,
  row,
  click,
  text,
  STORE,
  LAYOUT_STORE,
  HIDDEN,
  SETTINGS,
  FIVE,
} from "./support/onboarding-kit.js";

// A namespace import, so a missing export fails each test, not the whole file.
const sidebar = await import("../lib/sidebar.js");
const { readSettings } = await import("../lib/keys.js");

const CANONICAL = Object.freeze(["notes", "files", "changes", "git"]);
// Non-canonical orders: the first enabled tab differs from the canonical first and from order[0].
const MIDDLE = Object.freeze(["git", "notes", "changes", "files"]);
const FILES_SECOND = Object.freeze(["git", "files", "changes", "notes"]);
const FILES_OVER_CHANGES = Object.freeze({ top: "files", below: "changes" });
// Every setting set away from its default, so a write that drops or resets one shows.
const NON_DEFAULT = Object.freeze({ keyHints: "off", usageInStatus: false, contextInSidebar: false });

// Freezes a value and everything in it, so a function that mutates its input throws.
function deepFreeze(value) {
  if (value && typeof value === "object") {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

// The ids of `list` in the order of `tabs`.
const canonical = (list, tabs = CANONICAL) => tabs.filter((id) => list.includes(id));

// What a stored hidden list must read as: the valid ids in canonical order, or none when it names them all.
function normalized(raw, tabs = CANONICAL) {
  if (!Array.isArray(raw)) return [];
  const ids = canonical(raw, tabs);
  return ids.length === tabs.length ? [] : ids;
}

// Every subset of the four tabs, from none to all four.
const SUBSETS = Array.from({ length: 16 }, (_, mask) => CANONICAL.filter((_, i) => mask & (1 << i)));

// null, and every ordered pair of two different tabs.
const PAIRS = [null, ...CANONICAL.flatMap((top) => CANONICAL.filter((below) => below !== top).map((below) => ({ top, below })))];

// Every order of the items.
const permutations = (items) =>
  items.length <= 1 ? [items] : items.flatMap((first, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [first, ...rest]));

const segments = (tree) =>
  walk(tree)
    .map((n) => n.nodeId)
    .filter((id) => CANONICAL.some((tab) => id === `sidebar-tab-${tab}`))
    .map((id) => id.slice("sidebar-tab-".length));
const railIcons = (tree) =>
  walk(tree)
    .map((n) => n.nodeId)
    .filter((id) => CANONICAL.some((tab) => id === `sidebar-rail-${tab}`))
    .map((id) => id.slice("sidebar-rail-".length));
// The element that tells which tab body is drawn.
const MARK = { notes: "notes-tree", files: "tab-files", changes: "tab-changes", git: "tab-git" };
const bodies = (tree) => CANONICAL.filter((tab) => findById(tree, MARK[tab]));

// Presses a "Sidebar tabs" row of the mounted palette, on a fresh render.
function pressRow(palette, id) {
  const tree = palette.tree();
  assert.ok(row(tree, `tab-${id}`), `the row tab-${id} is drawn`);
  return click(tree, `tab-${id}`, palette.cx);
}

// A mounted palette with the stores set after the mount (the mount clears them).
async function paletteWith(stores) {
  const palette = await mountPalette();
  for (const [key, value] of Object.entries(stores)) state.shared[key] = structuredClone(value);
  return palette;
}

// The stored values by reference: a store that was not written keeps the very same object.
const refsOf = () => ({ ...state.shared });

// No store was written: the same keys, each holding the same reference as in `refs`.
function assertNoWrite(refs, label = "no store is written") {
  assert.deepEqual(Object.keys(state.shared).sort(), Object.keys(refs).sort(), `${label}: the store keys`);
  for (const key of Object.keys(refs)) assert.equal(state.shared[key], refs[key], `${label}: ${key}`);
}

const namesAll = (list) => Array.isArray(list) && CANONICAL.every((id) => list.includes(id));

// A palette mount leaves overlay props behind; a Notes mount after it must start as the sidebar copy.
beforeEach(() => {
  state.props = {};
  state.closed = [];
  state.overlays = [];
});

// ---- AC2: the read ----

test("AC2 readHidden keeps valid ids in canonical order and drops repeats and unknown ids", () => {
  assert.deepEqual(sidebar.readHidden(deepFreeze(["changes", "files"])), ["files", "changes"]);
  assert.deepEqual(sidebar.readHidden(deepFreeze(["git", "files", "x", "files"])), ["files", "git"]);
  assert.deepEqual(sidebar.readHidden(deepFreeze(["git"])), ["git"]);
  assert.deepEqual(sidebar.readHidden(deepFreeze(["git", "git", "x"])), ["git"]);
  assert.deepEqual(sidebar.readHidden(deepFreeze(["browser", "Files", 3, null, "changes"])), ["changes"]);
});

test("AC2 readHidden gives nothing hidden for a value that is not an array, an empty list, or a list of every tab", () => {
  const cases = [
    ["undefined", undefined],
    ["null", null],
    ['"git"', "git"],
    ["{}", deepFreeze({})],
    ["an array-like object", deepFreeze({ 0: "git", length: 1 })],
    ["a number", 3],
    ["[]", deepFreeze([])],
    ["all four ids, in a middle order", deepFreeze(["git", "notes", "changes", "files"])],
    ["all four ids plus x", deepFreeze(["files", "x", "git", "notes", "changes"])],
    ["all four ids with repeats", deepFreeze(["files", "files", "git", "notes", "changes", "git"])],
  ];
  for (const [label, raw] of cases) assert.deepEqual(sidebar.readHidden(raw), [], label);
});

test("AC2 readHidden over a 5-id tab list: 4 hidden stay hidden, 5 hidden read as none", () => {
  assert.deepEqual(sidebar.readHidden(deepFreeze(["browser", "git", "notes", "files"]), FIVE), ["notes", "files", "git", "browser"]);
  assert.deepEqual(sidebar.readHidden(deepFreeze(["git", "notes", "changes", "files"]), FIVE), ["notes", "files", "changes", "git"]);
  assert.deepEqual(sidebar.readHidden(deepFreeze(["browser", "git", "notes", "files", "changes"]), FIVE), []);
  assert.deepEqual(sidebar.readHidden(deepFreeze(["browser"])), [], "browser is unknown to the 4-id list");
});

test("AC2 readHidden never throws and always gives a valid, unique, canonical list that leaves a tab enabled", () => {
  const raws = [
    undefined, null, "git", 0, true, {}, [], ["git"], ["git", "git", "x"], ["notes", "files", "changes", "git"],
    ["notes", "files", "changes", "git", "x"], [null, {}, [], "files"], ["changes", "notes", "changes"],
    ...SUBSETS, ...SUBSETS.map((s) => [...s].reverse()),
  ].map(deepFreeze);
  for (const raw of raws) {
    let hidden;
    assert.doesNotThrow(() => {
      hidden = sidebar.readHidden(raw);
    }, JSON.stringify(raw));
    const label = JSON.stringify(raw);
    assert.ok(Array.isArray(hidden), label);
    assert.deepEqual(hidden, normalized(raw), label);
    assert.equal(new Set(hidden).size, hidden.length, label);
    assert.ok(hidden.length < CANONICAL.length, label);
    assert.ok(sidebar.enabledTabs(hidden).length >= 1, label);
  }
  for (const raw of [["browser", "git", "notes", "files"], FIVE, ["git"], "x", null].map(deepFreeze)) {
    const hidden = sidebar.readHidden(raw, FIVE);
    assert.deepEqual(hidden, normalized(raw, FIVE), JSON.stringify(raw));
    assert.ok(sidebar.enabledTabs(hidden, FIVE).length >= 1, JSON.stringify(raw));
  }
});

test("AC2 enabledTabs is the order without the hidden ids, never empty", () => {
  assert.deepEqual(sidebar.enabledTabs(deepFreeze(["files"]), MIDDLE), ["git", "notes", "changes"]);
  assert.deepEqual(sidebar.enabledTabs(deepFreeze(["files", "git"]), MIDDLE), ["notes", "changes"]);
  assert.deepEqual(sidebar.enabledTabs(deepFreeze([]), MIDDLE), [...MIDDLE]);
  assert.deepEqual(sidebar.enabledTabs(deepFreeze(["notes", "changes", "git"])), ["files"]);
  assert.deepEqual(sidebar.enabledTabs(deepFreeze([])), [...CANONICAL]);
  assert.deepEqual(sidebar.enabledTabs(deepFreeze(["notes", "files", "git", "browser"]), FIVE), ["changes"]);
  for (const subset of SUBSETS) {
    const hidden = sidebar.readHidden(deepFreeze([...subset]));
    assert.ok(sidebar.enabledTabs(hidden, MIDDLE).length >= 1, JSON.stringify(subset));
  }
});

test("AC2 the read leaves its frozen inputs as they were", () => {
  const raw = deepFreeze(["git", "files", "x", "files"]);
  const order = MIDDLE;
  assert.doesNotThrow(() => sidebar.readHidden(raw));
  assert.doesNotThrow(() => sidebar.enabledTabs(deepFreeze(["files"]), order));
  assert.deepEqual(raw, ["git", "files", "x", "files"]);
  assert.deepEqual(order, ["git", "notes", "changes", "files"]);
});

// ---- AC3: the at-least-one rule, pure ----

test("AC3 toggleHidden hides a middle tab that is not the stored tab: the new list only", () => {
  const plan = sidebar.toggleHidden(deepFreeze({ tab: "git" }), deepFreeze({ order: [...MIDDLE] }), deepFreeze([]), "files");
  assert.deepEqual(plan, { hidden: ["files"] });
  const second = sidebar.toggleHidden(deepFreeze({ tab: "git" }), deepFreeze({ order: [...MIDDLE] }), deepFreeze(["files"]), "changes");
  assert.deepEqual(second, { hidden: ["files", "changes"] });
});

test("AC3 toggleHidden shows a hidden tab: the new list only", () => {
  const plan = sidebar.toggleHidden(deepFreeze({ tab: "notes" }), deepFreeze({ order: [...MIDDLE] }), deepFreeze(["files", "git"]), "git");
  assert.deepEqual(plan, { hidden: ["files"] });
  const last = sidebar.toggleHidden(deepFreeze({ tab: "changes" }), deepFreeze({ order: [...MIDDLE] }), deepFreeze(["notes", "files", "git"]), "files");
  assert.deepEqual(last, { hidden: ["notes", "git"] });
});

test("AC3 toggleHidden gives null for the last enabled tab", () => {
  const stores = [deepFreeze({ tab: "changes" }), deepFreeze({ order: [...MIDDLE] })];
  assert.equal(sidebar.toggleHidden(...stores, deepFreeze(["notes", "files", "git"]), "changes"), null);
  assert.equal(sidebar.toggleHidden(deepFreeze({ tab: "notes" }), stores[1], deepFreeze(["notes", "changes", "git"]), "files"), null);
  assert.equal(sidebar.toggleHidden(deepFreeze({ tab: "browser" }), undefined, deepFreeze(["notes", "files", "changes", "git"]), "browser", FIVE), null);
});

test("AC3 toggleHidden gives null for an unknown id", () => {
  const stores = [deepFreeze({ tab: "files" }), deepFreeze({ order: [...MIDDLE] }), deepFreeze(["git"])];
  for (const id of ["x", "browser", "Files", "", undefined, null, 3]) {
    assert.equal(sidebar.toggleHidden(...stores, id), null, String(id));
  }
});

test("AC3 toggleHidden over a 5-id list hides a fourth tab and refuses the fifth", () => {
  const plan = sidebar.toggleHidden(deepFreeze({ tab: "browser" }), undefined, deepFreeze(["notes", "files", "git"]), "changes", FIVE);
  assert.deepEqual(plan?.hidden, ["notes", "files", "changes", "git"]);
  assert.equal(sidebar.toggleHidden(deepFreeze({ tab: "browser" }), undefined, deepFreeze(["notes", "files", "changes", "git"]), "browser", FIVE), null);
});

test("AC3 toggleHidden reads a bad stored list as nothing hidden, so any hide is a plan", () => {
  for (const raw of [undefined, null, "git", {}, ["notes", "files", "changes", "git"]].map(deepFreeze)) {
    const plan = sidebar.toggleHidden(deepFreeze({ tab: "git" }), deepFreeze({ order: [...MIDDLE] }), raw, "files");
    assert.deepEqual(plan, { hidden: ["files"] }, JSON.stringify(raw));
  }
});

test("AC3 toggleHidden: every hide while two or more tabs are enabled is a plan; the last one is null; no plan hides all", () => {
  for (const tab of CANONICAL) {
    for (const subset of SUBSETS.slice(0, 15)) {
      const enabled = CANONICAL.filter((id) => !subset.includes(id));
      for (const id of CANONICAL) {
        const label = `tab ${tab}, hidden ${subset}, press ${id}`;
        const plan = sidebar.toggleHidden(deepFreeze({ tab }), deepFreeze({ order: [...MIDDLE] }), deepFreeze([...subset]), id);
        if (subset.includes(id)) {
          assert.deepEqual(plan, { hidden: subset.filter((h) => h !== id) }, label);
        } else if (enabled.length === 1) {
          assert.equal(plan, null, label);
        } else {
          assert.ok(plan, label);
          assert.deepEqual(plan.hidden, canonical([...subset, id]), label);
          assert.ok(!namesAll(plan.hidden), label);
        }
      }
    }
  }
});

// ---- AC3: the at-least-one rule, through the real palette ----

test("AC3 with one enabled tab its row reads Shown with the reason, and a press changes no store", async () => {
  const palette = await paletteWith({
    [STORE]: { tab: "changes" },
    [LAYOUT_STORE]: { order: [...MIDDLE], split: null, splitTop: 240 },
    [HIDDEN]: ["notes", "files", "git"],
    [SETTINGS]: { ...NON_DEFAULT },
  });
  assert.ok(row(palette.tree(), "tab-changes"), "the row tab-changes is drawn");
  const only = text(row(palette.tree(), "tab-changes"));
  assert.ok(only.includes("Shown"), only);
  assert.ok(only.includes("At least one tab stays shown"), only);
  for (const id of ["notes", "files", "git"]) {
    const got = text(row(palette.tree(), `tab-${id}`));
    assert.ok(got.includes("Hidden"), `${id}: ${got}`);
  }
  const before = structuredClone(state.shared);
  const refs = refsOf();
  pressRow(palette, "changes");
  assertNoWrite(refs, "in the turn of the press");
  await settle();
  assertNoWrite(refs, "after the press settles");
  assert.deepEqual(state.shared, before);
  const after = text(row(palette.tree(), "tab-changes"));
  assert.ok(after.includes("Shown") && after.includes("At least one tab stays shown"), after);
});

// Every order of pressing the four rows, from nothing hidden: three hides are stored, the fourth press is refused.
for (const order of permutations([...CANONICAL])) {
  test(`AC3 pressing the rows in the order ${order.join(", ")} never stores a list that hides every tab`, async () => {
    const palette = await paletteWith({
      [STORE]: { tab: "files" },
      [LAYOUT_STORE]: { order: [...MIDDLE], split: null, splitTop: 240 },
      [SETTINGS]: { ...NON_DEFAULT },
    });
    const settings = state.shared[SETTINGS];
    const layout = state.shared[LAYOUT_STORE];
    for (const [i, id] of order.entries()) {
      const pressed = `after ${order.slice(0, i + 1)}`;
      const before = structuredClone(state.shared);
      const refs = refsOf();
      pressRow(palette, id);
      const stored = state.shared[HIDDEN];
      assert.ok(!namesAll(stored), `${pressed}: ${JSON.stringify(stored)}`);
      assert.equal(state.shared[SETTINGS], settings, `${pressed}: the settings store is not written`);
      assert.equal(state.shared[LAYOUT_STORE], layout, `${pressed}: no split, so the layout store is not written`);
      if (i < 3) {
        assert.deepEqual(stored, canonical(order.slice(0, i + 1)), pressed);
      } else {
        assertNoWrite(refs, "the press on the last enabled tab");
        await settle();
        assertNoWrite(refs, "the press on the last enabled tab, settled");
        assert.deepEqual(state.shared, before, "the press on the last enabled tab changes no store");
      }
      const tab = state.shared[STORE]?.tab;
      assert.ok(!stored.includes(tab), `stored tab ${tab} is hidden ${pressed}`);
    }
    const last = text(row(palette.tree(), `tab-${order[3]}`));
    assert.ok(last.includes("At least one tab stays shown"), last);
  });
}

// ---- AC4: no other setting changes ----

test("AC4 hiding then showing a middle tab leaves the settings, the order and splitTop as they were", async () => {
  const layout = { order: [...MIDDLE], split: null, splitTop: 240 };
  const palette = await paletteWith({
    [STORE]: { tab: "git" },
    [LAYOUT_STORE]: layout,
    [SETTINGS]: { ...NON_DEFAULT },
  });
  const refs = refsOf();
  // Neither the settings, the layout nor the stored tab is written: the same objects stay.
  const untouched = (label) => {
    for (const key of [SETTINGS, LAYOUT_STORE, STORE]) assert.equal(state.shared[key], refs[key], `${label}: ${key}`);
  };
  pressRow(palette, "files");
  assert.deepEqual(state.shared[HIDDEN], ["files"], "the hide ran (control)");
  untouched("hide files");
  assert.deepEqual(state.shared[SETTINGS], NON_DEFAULT);
  assert.deepEqual(state.shared[LAYOUT_STORE], layout);
  assert.deepEqual(state.shared[STORE], { tab: "git" });
  pressRow(palette, "changes");
  untouched("hide changes");
  pressRow(palette, "files");
  untouched("show files");
  assert.deepEqual(state.shared[HIDDEN], ["changes"], "the show ran (control)");
  assert.deepEqual(state.shared[SETTINGS], NON_DEFAULT);
  assert.deepEqual(state.shared[LAYOUT_STORE], layout);
  assert.deepEqual(state.shared[STORE], { tab: "git" });
});

test("AC4 hiding the bottom of the split closes it and keeps the order and splitTop", async () => {
  const palette = await paletteWith({
    [STORE]: { tab: "files" },
    [LAYOUT_STORE]: { order: [...FILES_SECOND], split: { ...FILES_OVER_CHANGES }, splitTop: 240 },
    [SETTINGS]: { ...NON_DEFAULT },
  });
  const refs = refsOf();
  pressRow(palette, "changes");
  assert.deepEqual(state.shared[HIDDEN], ["changes"]);
  assert.equal(state.shared[SETTINGS], refs[SETTINGS], "the settings store is not written");
  assert.equal(state.shared[STORE], refs[STORE], "the stored tab is not written");
  assert.deepEqual(state.shared[LAYOUT_STORE], { order: [...FILES_SECOND], split: null, splitTop: 240 });
  assert.deepEqual(state.shared[SETTINGS], NON_DEFAULT);
  assert.deepEqual(state.shared[STORE], { tab: "files" });
});

test("AC4 hiding a tab outside the split leaves the whole layout store", async () => {
  const layout = { order: [...FILES_SECOND], split: { ...FILES_OVER_CHANGES }, splitTop: 240 };
  const palette = await paletteWith({ [STORE]: { tab: "files" }, [LAYOUT_STORE]: layout, [SETTINGS]: { ...NON_DEFAULT } });
  const refs = refsOf();
  pressRow(palette, "git");
  assert.deepEqual(state.shared[HIDDEN], ["git"], "the hide ran (control)");
  assert.equal(state.shared[LAYOUT_STORE], refs[LAYOUT_STORE], "the layout store is not written");
  assert.equal(state.shared[SETTINGS], refs[SETTINGS], "the settings store is not written");
  assert.equal(state.shared[STORE], refs[STORE], "the stored tab is not written");
  assert.deepEqual(state.shared[LAYOUT_STORE], layout);
  assert.deepEqual(state.shared[SETTINGS], NON_DEFAULT);
});

test("AC4 a refused press writes nothing, with the settings set away from their defaults", async () => {
  const palette = await paletteWith({
    [STORE]: { tab: "files" },
    [LAYOUT_STORE]: { order: [...FILES_SECOND], split: null, splitTop: 240 },
    [HIDDEN]: ["notes", "changes", "git"],
    [SETTINGS]: { ...NON_DEFAULT },
  });
  const before = structuredClone(state.shared);
  const refs = refsOf();
  pressRow(palette, "files");
  assertNoWrite(refs, "in the turn of the press");
  await settle();
  assertNoWrite(refs, "after the press settles");
  assert.deepEqual(state.shared, before);
});

test("AC4 the hidden list is never written into herdsidian.settings", async () => {
  const palette = await paletteWith({
    [STORE]: { tab: "notes" },
    [LAYOUT_STORE]: { order: [...MIDDLE] },
    [SETTINGS]: { ...NON_DEFAULT },
  });
  const settings = state.shared[SETTINGS];
  const layout = state.shared[LAYOUT_STORE];
  for (const id of ["changes", "files", "git", "notes", "files"]) {
    pressRow(palette, id);
    assert.equal(state.shared[SETTINGS], settings, `press ${id}: the settings store is not written`);
    assert.equal(state.shared[LAYOUT_STORE], layout, `press ${id}: no split, so the layout store is not written`);
  }
  assert.deepEqual(state.shared[HIDDEN], ["changes", "git"], "the presses ran (control)");
  assert.deepEqual(Object.keys(state.shared[SETTINGS]).sort(), Object.keys(NON_DEFAULT).sort());
  assert.deepEqual(state.shared[SETTINGS], NON_DEFAULT);
});

test("AC4 stored settings with no hidden list read as today, and nothing is hidden", () => {
  assert.deepEqual(readSettings(deepFreeze({ keyHints: "always", usageInStatus: false })), {
    keyHints: "always",
    usageInStatus: false,
    contextInSidebar: true,
  });
  assert.deepEqual(readSettings(deepFreeze({ ...NON_DEFAULT })), NON_DEFAULT);
  assert.deepEqual(readSettings(undefined), { keyHints: "modifier", usageInStatus: true, contextInSidebar: true });
  assert.deepEqual(sidebar.readHidden(undefined), []);
  assert.deepEqual(sidebar.readHidden(deepFreeze({ ...NON_DEFAULT })), []);
});

// ---- AC6: the selected tab gets hidden, through the palette ----

// Hides the stored tab Files with Git already hidden: the first enabled tab of the stored order is Changes,
// not the canonical first (Notes) and not order[0] (Git).
async function hideStoredTab(layoutTree) {
  const palette = await paletteWith({
    [STORE]: { tab: "files" },
    [LAYOUT_STORE]: { order: [...FILES_SECOND], split: null, splitTop: 240 },
    [HIDDEN]: ["git"],
    [SETTINGS]: { ...NON_DEFAULT },
  });
  if (layoutTree) state.layout = layoutTree;
  const refs = refsOf();
  pressRow(palette, "files");
  // Read in the same turn as the press: no awaited step between them.
  const tab = state.shared[STORE];
  const hidden = state.shared[HIDDEN];
  assert.equal(state.shared[SETTINGS], refs[SETTINGS], "the settings store is not written");
  assert.equal(state.shared[LAYOUT_STORE], refs[LAYOUT_STORE], "no split, so the layout store is not written");
  return { tab, hidden };
}

test("AC6 hiding the stored tab stores the first enabled tab of the stored order in the same turn", async () => {
  const { tab, hidden } = await hideStoredTab();
  assert.deepEqual(hidden, ["files", "git"]);
  assert.deepEqual(tab, { tab: "changes" });
  assert.deepEqual(state.shared[LAYOUT_STORE], { order: [...FILES_SECOND], split: null, splitTop: 240 });
});

test("AC6 hiding the stored tab while the sidebar block is hidden stores the first enabled tab in the same turn", async () => {
  const { tab, hidden } = await hideStoredTab({ id: "root", children: [{ id: "herdsidian", hidden: true, size: { px: 380 } }] });
  assert.deepEqual(hidden, ["files", "git"]);
  assert.deepEqual(tab, { tab: "changes" });
});

test("AC6 hiding the stored tab while the sidebar is in the rail stores the first enabled tab in the same turn", async () => {
  const { tab, hidden } = await hideStoredTab({ id: "root", children: [{ id: "herdsidian", size: { px: 44 } }] });
  assert.deepEqual(hidden, ["files", "git"]);
  assert.deepEqual(tab, { tab: "changes" });
});

test("AC6 hiding the stored tab at the top of a split stores the next tab and closes the split in the same turn", async () => {
  const palette = await paletteWith({
    [STORE]: { tab: "files" },
    [LAYOUT_STORE]: { order: [...FILES_SECOND], split: { ...FILES_OVER_CHANGES }, splitTop: 240 },
    [SETTINGS]: { ...NON_DEFAULT },
  });
  const settings = state.shared[SETTINGS];
  pressRow(palette, "files");
  // Read in the same turn as the press: no awaited step between them.
  assert.deepEqual(state.shared[STORE], { tab: "git" });
  assert.deepEqual(state.shared[LAYOUT_STORE], { order: [...FILES_SECOND], split: null, splitTop: 240 });
  assert.deepEqual(state.shared[HIDDEN], ["files"]);
  assert.equal(state.shared[SETTINGS], settings, "the settings store is not written");
});

// ---- AC6: the pure plan ----

test("AC6 toggleHidden on the stored tab plans the first tab of the new enabled order", () => {
  const plan = sidebar.toggleHidden(deepFreeze({ tab: "files" }), deepFreeze({ order: [...FILES_SECOND] }), deepFreeze(["git"]), "files");
  assert.deepEqual(plan, { hidden: ["files", "git"], tab: "changes" });
});

test("AC6 toggleHidden with no stored tab: the tab reads as Notes, so hiding Notes plans the first enabled tab", () => {
  assert.deepEqual(sidebar.toggleHidden(undefined, deepFreeze({ order: [...MIDDLE] }), deepFreeze([]), "notes"), {
    hidden: ["notes"],
    tab: "git",
  });
  assert.deepEqual(sidebar.toggleHidden(deepFreeze({ tab: "x" }), deepFreeze({ order: [...FILES_SECOND] }), deepFreeze(["git"]), "notes"), {
    hidden: ["notes", "git"],
    tab: "files",
  });
  assert.deepEqual(sidebar.toggleHidden(undefined, deepFreeze({ order: [...MIDDLE] }), deepFreeze([]), "files"), { hidden: ["files"] });
});

test("AC6 toggleHidden on a tab of the stored pair plans split null; on another tab it plans no split", () => {
  const layout = deepFreeze({ order: [...FILES_SECOND], split: { ...FILES_OVER_CHANGES }, splitTop: 240 });
  assert.deepEqual(sidebar.toggleHidden(deepFreeze({ tab: "files" }), layout, deepFreeze([]), "changes"), { hidden: ["changes"], split: null });
  assert.deepEqual(sidebar.toggleHidden(deepFreeze({ tab: "files" }), layout, deepFreeze([]), "files"), {
    hidden: ["files"],
    tab: "git",
    split: null,
  });
  assert.deepEqual(sidebar.toggleHidden(deepFreeze({ tab: "files" }), layout, deepFreeze([]), "git"), { hidden: ["git"] });
});

test("AC6 toggleHidden: the tab and split parts follow the stored tab and pair for every case", () => {
  const pairs = [null, FILES_OVER_CHANGES, { top: "git", below: "notes" }, { top: "changes", below: "files" }];
  for (const tab of CANONICAL) {
    for (const pair of pairs) {
      for (const subset of SUBSETS.slice(0, 15)) {
        if (subset.includes(tab) || (pair && (subset.includes(pair.top) || subset.includes(pair.below)))) continue;
        for (const id of CANONICAL) {
          if (subset.includes(id)) continue;
          const label = `tab ${tab}, pair ${JSON.stringify(pair)}, hidden ${subset}, hide ${id}`;
          const layout = deepFreeze({ order: [...MIDDLE], split: pair && { ...pair }, splitTop: 240 });
          const plan = sidebar.toggleHidden(deepFreeze({ tab }), layout, deepFreeze([...subset]), id);
          if (CANONICAL.filter((x) => !subset.includes(x)).length === 1) {
            assert.equal(plan, null, label);
            continue;
          }
          const hidden = canonical([...subset, id]);
          if (id === tab) assert.equal(plan.tab, MIDDLE.find((x) => !hidden.includes(x)), label);
          else assert.ok(!("tab" in plan), label);
          if (pair && (pair.top === id || pair.below === id)) assert.ok("split" in plan && plan.split === null, label);
          else assert.ok(!("split" in plan), label);
        }
      }
    }
  }
});

test("AC6 toggleHidden leaves its frozen inputs as they were", () => {
  const s = deepFreeze({ tab: "files" });
  const l = deepFreeze({ order: [...FILES_SECOND], split: { ...FILES_OVER_CHANGES }, splitTop: 240 });
  const h = deepFreeze(["git"]);
  assert.doesNotThrow(() => sidebar.toggleHidden(s, l, h, "files"));
  assert.doesNotThrow(() => sidebar.toggleHidden(s, l, h, "git"));
  assert.deepEqual(s, { tab: "files" });
  assert.deepEqual(l, { order: [...FILES_SECOND], split: { ...FILES_OVER_CHANGES }, splitTop: 240 });
  assert.deepEqual(h, ["git"]);
});

// ---- AC6: resolveSidebar never draws a hidden tab ----

test("AC6 resolveSidebar reads a stored hidden tab as the first enabled tab of the stored order and asks to repair it", () => {
  const r = sidebar.resolveSidebar(deepFreeze({ tab: "files" }), deepFreeze({ order: [...FILES_SECOND], splitTop: 240 }), deepFreeze(["git", "files"]));
  assert.equal(r.tab, "changes");
  assert.equal(r.bottom, null);
  assert.deepEqual(r.order, ["changes", "notes"]);
  assert.deepEqual(r.hidden, ["files", "git"]);
  assert.deepEqual(r.repair, { tab: "changes" });
});

test("AC6 resolveSidebar with a pair whose top is hidden: no bottom, the tab moves, split null in the repair", () => {
  const r = sidebar.resolveSidebar(
    deepFreeze({ tab: "files" }),
    deepFreeze({ order: [...FILES_SECOND], split: { ...FILES_OVER_CHANGES }, splitTop: 240 }),
    deepFreeze(["files"]),
  );
  assert.equal(r.tab, "git");
  assert.equal(r.bottom, null);
  assert.deepEqual(r.order, ["git", "changes", "notes"]);
  assert.deepEqual(r.repair, { tab: "git", split: null });
});

test("AC6 resolveSidebar with a pair whose bottom is hidden: the tab stays, no bottom, split null in the repair", () => {
  const r = sidebar.resolveSidebar(
    deepFreeze({ tab: "files" }),
    deepFreeze({ order: [...FILES_SECOND], split: { ...FILES_OVER_CHANGES }, splitTop: 240 }),
    deepFreeze(["changes"]),
  );
  assert.equal(r.tab, "files");
  assert.equal(r.bottom, null);
  assert.deepEqual(r.order, ["git", "files", "notes"]);
  assert.equal(r.splitTop, 240);
  assert.deepEqual(r.repair, { split: null });
});

test("AC6 resolveSidebar with a third tab over a pair that names a hidden tab: no bottom", () => {
  const r = sidebar.resolveSidebar(
    deepFreeze({ tab: "git" }),
    deepFreeze({ order: [...MIDDLE], split: { ...FILES_OVER_CHANGES }, splitTop: 240 }),
    deepFreeze(["files"]),
  );
  assert.equal(r.tab, "git");
  assert.equal(r.bottom, null);
  assert.ok("split" in (r.repair ?? {}) && r.repair.split === null, JSON.stringify(r.repair));
});

test("AC6 resolveSidebar keeps a pair with no hidden tab and enabled tabs as today", () => {
  const r = sidebar.resolveSidebar(
    deepFreeze({ tab: "files" }),
    deepFreeze({ order: [...FILES_SECOND], split: { ...FILES_OVER_CHANGES }, splitTop: 240 }),
    deepFreeze(["git"]),
  );
  assert.equal(r.tab, "files");
  assert.equal(r.bottom, "changes");
  assert.deepEqual(r.order, ["files", "changes", "notes"]);
  assert.equal(r.repair, null);
});

test("AC6 resolveSidebar and shownTabs never give a hidden tab or bottom, for every stored tab, pair and hidden list", () => {
  const hiddenRaws = [...SUBSETS, null, "git", {}];
  for (const order of [CANONICAL, MIDDLE]) {
    for (const tab of [...CANONICAL, "x", undefined]) {
      for (const pair of PAIRS) {
        for (const hiddenRaw of hiddenRaws) {
          const s = deepFreeze(tab === undefined ? {} : { tab });
          const l = deepFreeze({ order: [...order], split: pair && { ...pair }, splitTop: 240 });
          const h = deepFreeze(Array.isArray(hiddenRaw) ? [...hiddenRaw] : hiddenRaw);
          const label = `order ${order}, tab ${tab}, pair ${JSON.stringify(pair)}, hidden ${JSON.stringify(hiddenRaw)}`;
          const hidden = normalized(hiddenRaw);
          let r;
          assert.doesNotThrow(() => {
            r = sidebar.resolveSidebar(s, l, h);
          }, label);
          assert.deepEqual(r.hidden, hidden, label);
          assert.deepEqual(r.order, order.filter((id) => !hidden.includes(id)), label);
          assert.ok(!hidden.includes(r.tab), `tab: ${label}`);
          assert.ok(r.order.includes(r.tab), `tab in order: ${label}`);
          if (CANONICAL.includes(tab) && !hidden.includes(tab)) assert.equal(r.tab, tab, label);
          if (CANONICAL.includes(tab) && hidden.includes(tab)) {
            assert.equal(r.tab, r.order[0], label);
            assert.equal(r.repair?.tab, r.order[0], `repair: ${label}`);
          }
          assert.ok(r.bottom === null || (!hidden.includes(r.bottom) && r.bottom !== r.tab && r.order.includes(r.bottom)), `bottom: ${label}`);
          if (pair && (hidden.includes(pair.top) || hidden.includes(pair.below))) {
            assert.equal(r.bottom, null, label);
            assert.ok(r.repair && "split" in r.repair && r.repair.split === null, `repair: ${label}`);
          }
          if (pair && !hidden.includes(pair.top) && !hidden.includes(pair.below)) {
            assert.equal(r.bottom, sidebar.resolveSplit(r.tab, pair).bottom, label);
          }
          // Nothing to put right: an enabled stored tab, no pair on a hidden tab, and no split fix.
          const pairOk = !pair || (!hidden.includes(pair.top) && !hidden.includes(pair.below));
          if (CANONICAL.includes(tab) && !hidden.includes(tab) && pairOk && !sidebar.resolveSplit(tab, pair).fix) {
            assert.equal(r.repair, null, `no repair: ${label}`);
          }
          const shown = sidebar.shownTabs(s, l, h);
          assert.ok(shown.every((id) => !hidden.includes(id)), `shownTabs ${shown}: ${label}`);
          assert.deepEqual(shown, r.bottom ? [r.tab, r.bottom] : [r.tab], `shownTabs: ${label}`);
        }
      }
    }
  }
});

test("AC6 shownTabs with a hidden list never includes a hidden id", () => {
  const layout = deepFreeze({ order: [...FILES_SECOND], split: { ...FILES_OVER_CHANGES } });
  assert.deepEqual(sidebar.shownTabs(deepFreeze({ tab: "files" }), layout, deepFreeze(["changes"])), ["files"]);
  assert.deepEqual(sidebar.shownTabs(deepFreeze({ tab: "files" }), layout, deepFreeze(["files"])), ["git"]);
  assert.deepEqual(sidebar.shownTabs(deepFreeze({ tab: "git" }), layout, deepFreeze(["git", "files"])), ["changes"]);
  assert.deepEqual(sidebar.shownTabs(deepFreeze({ tab: "changes" }), layout, deepFreeze(["git"])), ["changes", "files"]);
});

test("AC6 with the hidden argument undefined, resolveSidebar and shownTabs equal today's readSidebar and resolveSplit", () => {
  const sidebars = [undefined, null, {}, { tab: "x" }, { tab: "files" }, { tab: "changes" }, { tab: "git" }, { tab: "notes" }];
  const layouts = [
    undefined,
    null,
    "files",
    {},
    { order: [...MIDDLE] },
    { order: [...FILES_SECOND], split: { ...FILES_OVER_CHANGES }, splitTop: 240 },
    { order: [...MIDDLE], split: { top: "git", below: "notes" }, splitTop: 180 },
    { order: ["git", "git", "x"], split: { top: "files", below: "files" } },
    { split: { top: "nope", below: "changes" } },
  ];
  for (const sRaw of sidebars) {
    for (const lRaw of layouts) {
      const s = deepFreeze(structuredClone(sRaw));
      const l = deepFreeze(structuredClone(lRaw));
      const label = `${JSON.stringify(sRaw)} / ${JSON.stringify(lRaw)}`;
      const { tab } = sidebar.readSidebar(s);
      const layout = sidebar.readSidebarLayout(l);
      const { bottom, fix } = sidebar.resolveSplit(tab, layout.split);
      const r = sidebar.resolveSidebar(s, l, undefined);
      assert.equal(r.tab, tab, label);
      assert.equal(r.bottom, bottom, label);
      assert.deepEqual(r.order, layout.order, label);
      assert.deepEqual(r.hidden, [], label);
      assert.equal(r.splitTop, layout.splitTop, label);
      assert.deepEqual(r.repair, fix ? { split: fix } : null, label);
      assert.deepEqual(sidebar.shownTabs(s, l, undefined), bottom ? [tab, bottom] : [tab], label);
    }
  }
  assert.deepEqual(sidebar.shownTabs({ tab: "changes" }, { split: FILES_OVER_CHANGES }, undefined), ["changes", "files"]);
  assert.deepEqual(sidebar.shownTabs(undefined, undefined, undefined), ["notes"]);
});

test("AC6 resolveSidebar leaves its frozen inputs as they were", () => {
  const s = deepFreeze({ tab: "files" });
  const l = deepFreeze({ order: [...FILES_SECOND], split: { ...FILES_OVER_CHANGES }, splitTop: 240 });
  const h = deepFreeze(["files"]);
  assert.doesNotThrow(() => sidebar.resolveSidebar(s, l, h));
  assert.doesNotThrow(() => sidebar.shownTabs(s, l, h));
  assert.deepEqual(s, { tab: "files" });
  assert.deepEqual(l, { order: [...FILES_SECOND], split: { ...FILES_OVER_CHANGES }, splitTop: 240 });
  assert.deepEqual(h, ["files"]);
});

// ---- AC6: the R4 race in the mounted sidebar, both write orders ----

// The sidebar after a stored hidden tab: a render right away, and a render after the deferred repair.
async function renderTwice(view) {
  const cx = cxWithSleep();
  const first = view.render(cx);
  await settle();
  return [first, view.render(cx)];
}

// The rail draws icons and no tab body; the wide sidebar draws segments and at least one body.
function assertNotDrawn(tree, id, label, { rail = false } = {}) {
  // Controls: the sidebar is drawn, so "not drawn" is not true of an empty tree.
  if (rail) assert.ok(railIcons(tree).length >= 1, `${label}: no rail icon is drawn`);
  else {
    assert.ok(segments(tree).length >= 1, `${label}: no segment is drawn`);
    assert.ok(bodies(tree).length >= 1, `${label}: no tab body is drawn`);
  }
  assert.ok(!segments(tree).includes(id), `${label}: segment ${segments(tree)}`);
  assert.ok(!railIcons(tree).includes(id), `${label}: rail ${railIcons(tree)}`);
  assert.ok(!bodies(tree).includes(id), `${label}: bodies ${bodies(tree)}`);
}

// The checks after the second write of the race: Files is never drawn, and the stored tab is put right.
function assertRaceEnd([first, second], rail) {
  assertNotDrawn(first, "files", "first render", { rail });
  assertNotDrawn(second, "files", "after the repair", { rail });
  assert.deepEqual(rail ? railIcons(second) : segments(second), ["git", "changes", "notes"]);
  assert.deepEqual(state.shared[STORE], { tab: "git" }, "the stored tab is repaired to the first enabled tab");
}

for (const [width, place] of [[380, "the tab control"], [44, "the rail"]]) {
  const rail = width === 44;

  test(`AC6 R4 race in ${place}: the list is stored first, then a key writes the hidden tab; it is never drawn`, async () => {
    const { view } = await mountNotes({ width, tab: "notes", layout: { order: [...FILES_SECOND] } });
    state.shared[HIDDEN] = ["files"];
    await renderTwice(view);
    state.shared[STORE] = { tab: "files" };
    assertRaceEnd(await renderTwice(view), rail);
  });

  test(`AC6 R4 race in ${place}: a key writes the tab first, then the list hides it; it is never drawn`, async () => {
    const { view } = await mountNotes({ width, tab: "notes", layout: { order: [...FILES_SECOND] } });
    state.shared[STORE] = { tab: "files" };
    const [, shown] = await renderTwice(view);
    // Control: before the list hides it, Files is drawn.
    if (rail) assert.ok(railIcons(shown).includes("files"), `rail ${railIcons(shown)}`);
    else {
      assert.ok(segments(shown).includes("files"), `segment ${segments(shown)}`);
      assert.ok(bodies(shown).includes("files"), `bodies ${bodies(shown)}`);
    }
    state.shared[HIDDEN] = ["files"];
    assertRaceEnd(await renderTwice(view), rail);
  });
}

test("AC6 a split whose top gets hidden draws neither section with the hidden tab", async () => {
  const { view } = await mountNotes({
    tab: "files",
    layout: { order: [...FILES_SECOND], split: { ...FILES_OVER_CHANGES }, splitTop: 240 },
  });
  state.shared[HIDDEN] = ["files"];
  const [first, second] = await renderTwice(view);
  assertNotDrawn(first, "files", "first render");
  assertNotDrawn(second, "files", "after the repair");
  assert.deepEqual(bodies(second), ["git"]);
  assert.deepEqual(state.shared[STORE], { tab: "git" }, "the stored tab is repaired");
  assert.equal(state.shared[LAYOUT_STORE]?.split, null, "the split is repaired");
});

test("AC6 a split whose bottom gets hidden draws neither section with the hidden tab", async () => {
  const { view } = await mountNotes({
    tab: "files",
    layout: { order: [...FILES_SECOND], split: { ...FILES_OVER_CHANGES }, splitTop: 240 },
  });
  state.shared[HIDDEN] = ["changes"];
  const [first, second] = await renderTwice(view);
  assertNotDrawn(first, "changes", "first render");
  assertNotDrawn(second, "changes", "after the repair");
  assert.deepEqual(bodies(second), ["files"]);
  assert.deepEqual(state.shared[STORE], { tab: "files" }, "the stored tab stays");
  assert.equal(state.shared[LAYOUT_STORE]?.split, null, "the split is repaired");
});
