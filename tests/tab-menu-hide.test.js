// "Hide tab" in the right-click menu of a sidebar tab (AC33 to AC36): the menu opens on the top tab too, it draws the
// split row (when there is one) and then "Hide tab", the press applies the palette's hide, a stale menu writes nothing,
// and Open below / Close below behave as before.
// Written from the acceptance criteria only: the tests go through the real right-click and the real popup copy, and
// assert outcomes (overlay opened, rows drawn, stores written by reference, overlay closed), not the props shape.
// Middle cases first: a non-canonical order (git, notes, changes, files) and Files or Changes as the tab.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, fakeCx, findById, walk, settle, handler, STORE, LAYOUT_STORE, HIDDEN, SETTINGS } from "./support/onboarding-kit.js";
import { placeMenu } from "../mods/herdsidian/actions.js";

const { default: Notes } = await import("../mods/herdsidian/main.js");

const MIDDLE = Object.freeze(["git", "notes", "changes", "files"]);
const FILES_SECOND = Object.freeze(["git", "files", "changes", "notes"]);
const FILES_OVER_CHANGES = Object.freeze({ top: "files", below: "changes" });
const VIEWPORT = Object.freeze({ width: 1000, height: 700 });
const POINTER = Object.freeze({ position: { x: 600, y: 100 } });
// Every setting set away from its default, so a write that drops or resets one shows.
const NON_DEFAULT = Object.freeze({ keyHints: "off", usageInStatus: false, contextInSidebar: false });

const HIDE = "sidebar-menu-hide";
const OPEN = "sidebar-menu-open-below";
const CLOSE = "sidebar-menu-close-below";

const texts = (node) => walk(node).flatMap((n) => n.kids.filter((k) => typeof k === "string")).join("");
const seg = (tree, id) => findById(tree, `sidebar-tab-${id}`);
// The ids of the menu rows, in the order they are drawn (the root `sidebar-menu` is not a row).
const rowIds = (tree) => walk(tree).map((n) => n.nodeId).filter((id) => typeof id === "string" && id.startsWith("sidebar-menu-"));
const refsOf = () => ({ ...state.shared });

function assertNoWrite(refs, label = "no store is written") {
  assert.deepEqual(Object.keys(state.shared).sort(), Object.keys(refs).sort(), `${label}: the store keys`);
  for (const key of Object.keys(refs)) assert.equal(state.shared[key], refs[key], `${label}: ${key}`);
}

beforeEach(() => {
  state.props = {};
  state.overlays = [];
  state.closed = [];
  state.viewport = VIEWPORT;
});

// The sidebar as main.js builds it, every store set before init.
async function mount({ tab, layout, hidden, settings } = {}) {
  state.shared = {};
  state.runs = []; state.toasts = []; state.commands = []; state.files = {};
  state.layout = { id: "root", children: [{ id: "herdsidian", size: { px: 380 } }] };
  localStorage.setItem("vault", "/vault/my notes");
  if (tab !== undefined) state.shared[STORE] = { tab };
  if (layout !== undefined) state.shared[LAYOUT_STORE] = structuredClone(layout);
  if (hidden !== undefined) state.shared[HIDDEN] = [...hidden];
  if (settings !== undefined) state.shared[SETTINGS] = { ...settings };
  const view = new Notes(), cx = fakeCx();
  view.init({}, cx);
  await settle();
  return { view, cx, tree: view.render(cx) };
}

// A right-click on a tab segment. Returns the overlay spec that opened, or null when none did.
function rightClick(sidebar, id) {
  const node = seg(sidebar.tree, id);
  assert.ok(node, `control: the segment ${id} is drawn`);
  const right = handler(node, "on_mouse_down", "right");
  assert.equal(typeof right, "function", `control: the segment ${id} has a right-click handler`);
  state.overlays = [];
  right(POINTER, sidebar.cx);
  assert.ok(state.overlays.length <= 1, "at most one overlay opens");
  return state.overlays[0]?.spec ?? null;
}

// The popup copy of the herdsidian mod, as Herdr opens it from the spec the right-click gave.
function mountMenu(spec) {
  assert.equal(spec.mod, "herdsidian");
  assert.equal(spec.kind, "popup");
  state.props = { overlay: "menu-1", ...spec.props };
  const view = new Notes(), cx = fakeCx();
  view.init({}, cx);
  const tree = view.render(cx);
  state.props = {};
  state.closed = [];
  return { view, cx, tree };
}

// Right-click a tab, open the popup, and check the rows it draws (ids, then labels).
function openMenu(sidebar, id, expected, labels) {
  const spec = rightClick(sidebar, id);
  assert.ok(spec, `a right-click on ${id} opens a menu`);
  const menu = mountMenu(spec);
  assert.ok(findById(menu.tree, "sidebar-menu"), "control: the menu root is drawn");
  assert.deepEqual(rowIds(menu.tree), expected, `the rows of the menu on ${id}`);
  labels.forEach((label, i) => assert.equal(texts(findById(menu.tree, expected[i])), label, expected[i]));
  return { ...menu, spec };
}

// Like openMenu, for the guards of the existing rows: only the split row is checked, whatever else the menu draws.
function openRow(sidebar, id, row, label) {
  const spec = rightClick(sidebar, id);
  assert.ok(spec, `a right-click on ${id} opens a menu`);
  const menu = mountMenu(spec);
  assert.ok(findById(menu.tree, row), `the row ${row} is drawn`);
  assert.equal(texts(findById(menu.tree, row)), label);
  return menu;
}

const press = (menu, id) => findById(menu.tree, id).onClick({}, menu.cx);

// ---- AC33: when the menu opens and what it shows ----

test("AC33 the top tab of 4 enabled tabs opens a menu with only Hide tab", async () => {
  const sidebar = await mount({ tab: "changes", layout: { order: [...MIDDLE] } });
  openMenu(sidebar, "changes", [HIDE], ["Hide tab"]);
});

test("AC33 opening and drawing the menu writes nothing", async () => {
  const sidebar = await mount({ tab: "git", layout: { order: [...MIDDLE] }, settings: NON_DEFAULT });
  const refs = refsOf();
  const spec = rightClick(sidebar, "files");
  assert.ok(spec, "a right-click on files opens a menu");
  const menu = mountMenu(spec);
  assert.deepEqual(rowIds(menu.tree), [OPEN, HIDE], "control: the menu is drawn");
  assertNoWrite(refs, "after the menu renders");
});

test("AC33 the menu on the top tab fits one row, the menu on another tab fits two", async () => {
  const sidebar = await mount({ tab: "files", layout: { order: [...FILES_SECOND] } });
  const top = rightClick(sidebar, "files");
  assert.ok(top, "the top tab opens a menu");
  const one = placeMenu(POINTER.position, 1, VIEWPORT, 1);
  assert.equal(top.height, one.height, "one row high");
  const other = rightClick(sidebar, "git");
  assert.ok(other, "another tab opens a menu");
  const two = placeMenu(POINTER.position, 2, VIEWPORT, 1);
  assert.equal(other.height, two.height, "two rows high");
  assert.ok(two.height > one.height, "control: two rows are higher than one");
  const menu = mountMenu(other);
  assert.deepEqual(rowIds(menu.tree), [OPEN, HIDE]);
  assert.equal(findById(menu.tree, "sidebar-menu").calls.findLast(([n]) => n === "h")?.[1][0], two.height, "the popup root has the height of its spec");
});

test("AC33 a tab that is not the top shows Open below, then Hide tab", async () => {
  const sidebar = await mount({ tab: "git", layout: { order: [...MIDDLE] } });
  openMenu(sidebar, "files", [OPEN, HIDE], ["Open below", "Hide tab"]);
  openMenu(sidebar, "changes", [OPEN, HIDE], ["Open below", "Hide tab"]);
});

test("AC33 with a split the bottom tab shows Close below, then Hide tab", async () => {
  const sidebar = await mount({ tab: "files", layout: { order: [...FILES_SECOND], split: { ...FILES_OVER_CHANGES }, splitTop: 240 } });
  openMenu(sidebar, "changes", [CLOSE, HIDE], ["Close below", "Hide tab"]);
});

test("AC33 with a split the top tab shows only Hide tab, and a third tab shows Open below, then Hide tab", async () => {
  const sidebar = await mount({ tab: "files", layout: { order: [...FILES_SECOND], split: { ...FILES_OVER_CHANGES }, splitTop: 240 } });
  openMenu(sidebar, "files", [HIDE], ["Hide tab"]);
  openMenu(sidebar, "git", [OPEN, HIDE], ["Open below", "Hide tab"]);
});

test("AC33 with exactly two enabled tabs the top tab still opens the menu, with Hide tab", async () => {
  const sidebar = await mount({ tab: "files", layout: { order: [...FILES_SECOND] }, hidden: ["git", "notes"] });
  assert.ok(seg(sidebar.tree, "changes"), "control: the other enabled tab is drawn");
  assert.equal(seg(sidebar.tree, "git"), null, "control: a hidden tab has no segment");
  openMenu(sidebar, "files", [HIDE], ["Hide tab"]);
  openMenu(sidebar, "changes", [OPEN, HIDE], ["Open below", "Hide tab"]);
});

test("AC33 with one enabled tab a right-click opens no menu", async () => {
  const sidebar = await mount({ tab: "git", layout: { order: [...MIDDLE] }, hidden: ["notes", "files", "changes"] });
  assert.equal(rightClick(sidebar, "git"), null);
  assert.deepEqual(state.overlays, []);
});

// ---- AC34: the press applies the palette's hide ----

test("AC34 Hide tab on a middle tab writes only the hidden list, and the menu closes", async () => {
  const sidebar = await mount({ tab: "git", layout: { order: [...MIDDLE], split: null, splitTop: 240 }, settings: NON_DEFAULT });
  const menu = openMenu(sidebar, "files", [OPEN, HIDE], ["Open below", "Hide tab"]);
  const refs = refsOf();
  press(menu, HIDE);
  // Read in the same turn as the press: no awaited step between them.
  assert.deepEqual(state.shared[HIDDEN], ["files"], "the hide ran (control)");
  assert.equal(state.shared[STORE], refs[STORE], "the stored tab is not written");
  assert.equal(state.shared[LAYOUT_STORE], refs[LAYOUT_STORE], "no split, so the layout store is not written");
  assert.equal(state.shared[SETTINGS], refs[SETTINGS], "the settings store is not written");
  assert.deepEqual(state.shared[SETTINGS], NON_DEFAULT);
  assert.deepEqual(state.closed, ["menu-1"], "the menu closes");
});

test("AC34 Hide tab adds to a list that already holds a tab, in canonical order", async () => {
  const sidebar = await mount({ tab: "git", layout: { order: [...MIDDLE] }, hidden: ["files"] });
  const menu = openMenu(sidebar, "changes", [OPEN, HIDE], ["Open below", "Hide tab"]);
  press(menu, HIDE);
  assert.deepEqual(state.shared[HIDDEN], ["files", "changes"]);
  assert.deepEqual(state.shared[STORE], { tab: "git" });
  assert.deepEqual(state.closed, ["menu-1"]);
});

test("AC34 Hide tab on the stored tab writes the list and the first enabled tab of the stored order in the same turn", async () => {
  const sidebar = await mount({ tab: "files", layout: { order: [...FILES_SECOND], split: null, splitTop: 240 }, hidden: ["git"], settings: NON_DEFAULT });
  const menu = openMenu(sidebar, "files", [HIDE], ["Hide tab"]);
  const refs = refsOf();
  press(menu, HIDE);
  assert.deepEqual(state.shared[HIDDEN], ["files", "git"]);
  // Changes is the first enabled tab of the stored order: not Notes (canonical first) and not Git (order[0], hidden).
  assert.deepEqual(state.shared[STORE], { tab: "changes" });
  assert.equal(state.shared[LAYOUT_STORE], refs[LAYOUT_STORE], "no split, so the layout store is not written");
  assert.equal(state.shared[SETTINGS], refs[SETTINGS], "the settings store is not written");
  assert.deepEqual(state.closed, ["menu-1"]);
});

test("AC34 Hide tab on the bottom tab of the split closes the split and keeps the stored tab and the rest of the layout", async () => {
  const sidebar = await mount({
    tab: "files",
    layout: { order: [...FILES_SECOND], split: { ...FILES_OVER_CHANGES }, splitTop: 240 },
    settings: NON_DEFAULT,
  });
  const menu = openMenu(sidebar, "changes", [CLOSE, HIDE], ["Close below", "Hide tab"]);
  const refs = refsOf();
  press(menu, HIDE);
  assert.deepEqual(state.shared[HIDDEN], ["changes"]);
  assert.deepEqual(state.shared[LAYOUT_STORE], { order: [...FILES_SECOND], split: null, splitTop: 240 });
  assert.equal(state.shared[STORE], refs[STORE], "the stored tab is not written");
  assert.equal(state.shared[SETTINGS], refs[SETTINGS], "the settings store is not written");
  assert.deepEqual(state.closed, ["menu-1"]);
});

test("AC34 Hide tab on the top tab of the split moves the stored tab, closes the split and writes the list in the same turn", async () => {
  const sidebar = await mount({
    tab: "files",
    layout: { order: [...FILES_SECOND], split: { ...FILES_OVER_CHANGES }, splitTop: 240 },
    settings: NON_DEFAULT,
  });
  const menu = openMenu(sidebar, "files", [HIDE], ["Hide tab"]);
  const refs = refsOf();
  press(menu, HIDE);
  assert.deepEqual(state.shared[HIDDEN], ["files"]);
  assert.deepEqual(state.shared[STORE], { tab: "git" });
  assert.deepEqual(state.shared[LAYOUT_STORE], { order: [...FILES_SECOND], split: null, splitTop: 240 });
  assert.equal(state.shared[SETTINGS], refs[SETTINGS], "the settings store is not written");
  assert.deepEqual(state.closed, ["menu-1"]);
});

test("AC34 Hide tab on a tab outside the split leaves the layout store as it was", async () => {
  const layout = { order: [...FILES_SECOND], split: { ...FILES_OVER_CHANGES }, splitTop: 240 };
  const sidebar = await mount({ tab: "files", layout });
  const menu = openMenu(sidebar, "git", [OPEN, HIDE], ["Open below", "Hide tab"]);
  const refs = refsOf();
  press(menu, HIDE);
  assert.deepEqual(state.shared[HIDDEN], ["git"], "the hide ran (control)");
  assert.equal(state.shared[LAYOUT_STORE], refs[LAYOUT_STORE], "the layout store is not written");
  assert.equal(state.shared[STORE], refs[STORE], "the stored tab is not written");
  assert.deepEqual(state.shared[LAYOUT_STORE], layout);
});

test("AC34 after Hide tab the sidebar draws no segment for the hidden tab", async () => {
  const sidebar = await mount({ tab: "git", layout: { order: [...MIDDLE] } });
  const menu = openMenu(sidebar, "files", [OPEN, HIDE], ["Open below", "Hide tab"]);
  press(menu, HIDE);
  const next = sidebar.view.render(sidebar.cx);
  assert.ok(seg(next, "git") && seg(next, "notes") && seg(next, "changes"), "control: the other tabs are drawn");
  assert.equal(seg(next, "files"), null);
});

// ---- AC35: a stale menu and Esc ----

test("AC35 a menu whose tab got hidden since it opened writes nothing and closes", async () => {
  const sidebar = await mount({ tab: "git", layout: { order: [...MIDDLE] }, settings: NON_DEFAULT });
  const menu = openMenu(sidebar, "files", [OPEN, HIDE], ["Open below", "Hide tab"]);
  state.shared[HIDDEN] = ["files"];
  const refs = refsOf();
  press(menu, HIDE);
  assertNoWrite(refs, "in the turn of the press");
  await settle();
  assertNoWrite(refs, "after the press settles");
  assert.deepEqual(state.shared[HIDDEN], ["files"], "control: the stored list is as it was set");
  assert.deepEqual(state.closed, ["menu-1"]);
});

test("AC35 a menu whose tab is now the last enabled tab writes nothing and closes", async () => {
  const sidebar = await mount({ tab: "git", layout: { order: [...MIDDLE] }, settings: NON_DEFAULT });
  const menu = openMenu(sidebar, "files", [OPEN, HIDE], ["Open below", "Hide tab"]);
  state.shared[HIDDEN] = ["git", "notes", "changes"];
  state.shared[STORE] = { tab: "files" };
  const refs = refsOf();
  press(menu, HIDE);
  assertNoWrite(refs, "in the turn of the press");
  await settle();
  assertNoWrite(refs, "after the press settles");
  assert.deepEqual(state.shared[HIDDEN], ["git", "notes", "changes"], "control: the list still hides the other three");
  assert.deepEqual(state.closed, ["menu-1"]);
});

test("AC35 Esc closes the menu and writes nothing", async () => {
  const sidebar = await mount({ tab: "changes", layout: { order: [...MIDDLE] }, settings: NON_DEFAULT });
  const menu = openMenu(sidebar, "changes", [HIDE], ["Hide tab"]);
  const refs = refsOf();
  const key = handler(findById(menu.tree, "sidebar-menu"), "on_key_down");
  assert.equal(typeof key, "function", "the menu listens to keys");
  key({ key: "escape" }, menu.cx);
  assert.deepEqual(state.closed, ["menu-1"]);
  assertNoWrite(refs, "after Esc");
  assert.equal(state.shared[HIDDEN], undefined, "control: nothing was hidden");
});

// ---- AC36: the existing rows behave as today ----

test("AC36 Open below on a non-top tab writes the split as today and not the hidden list", async () => {
  const layout = { order: [...MIDDLE], splitTop: 240 };
  const sidebar = await mount({ tab: "files", layout, hidden: ["git"], settings: NON_DEFAULT });
  const menu = openRow(sidebar, "changes", OPEN, "Open below");
  const refs = refsOf();
  press(menu, OPEN);
  assert.deepEqual(state.shared[LAYOUT_STORE], { ...layout, split: { top: "files", below: "changes" } });
  assert.equal(state.shared[HIDDEN], refs[HIDDEN], "the hidden list is not written");
  assert.equal(state.shared[STORE], refs[STORE], "the stored tab is not written");
  assert.equal(state.shared[SETTINGS], refs[SETTINGS], "the settings store is not written");
  assert.deepEqual(state.closed, ["menu-1"]);
});

test("AC36 Close below on the bottom tab removes the split as today and not the hidden list", async () => {
  const layout = { order: [...FILES_SECOND], split: { ...FILES_OVER_CHANGES }, splitTop: 240 };
  const sidebar = await mount({ tab: "files", layout, hidden: ["notes"], settings: NON_DEFAULT });
  const menu = openRow(sidebar, "changes", CLOSE, "Close below");
  const refs = refsOf();
  press(menu, CLOSE);
  assert.deepEqual(state.shared[LAYOUT_STORE], { ...layout, split: null });
  assert.equal(state.shared[HIDDEN], refs[HIDDEN], "the hidden list is not written");
  assert.equal(state.shared[STORE], refs[STORE], "the stored tab is not written");
  assert.equal(state.shared[SETTINGS], refs[SETTINGS], "the settings store is not written");
  assert.deepEqual(state.closed, ["menu-1"]);
});
