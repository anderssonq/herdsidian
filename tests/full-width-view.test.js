// Full width in the views (PR 2): the sidebar copy (header button, commands, collapse, inset, press stops, the
// snap at a release and its hint, the edge handle) and the palette (the Settings row, the exits before a hide).
// Written from the spec and the plan's contracts only. Each "not drawn" has a control that shows the same render
// can draw it. The sidebar and palette copies run against the kit's layout simulator (apply), so the layout tree
// after a command is read, not assumed. Middle values: widths 500 and 1000, the left sidebar hidden, zoom 1.25.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

// The mods bind these herdr functions when they load, so forwarders go in first (the kit imports the mods).
await import("./support/mod-stubs.js");
const stubs = globalThis.__herdsidianStubs;
const cfg = { settings: { zoom: 1 }, window: { platform: "macos", titlebar: "none", fullscreen: false } };
let AGENTS = [];
stubs.herdr.settings = () => cfg.settings;
stubs.herdr.window = () => cfg.window;
stubs.herdr.agents = () => AGENTS;
stubs.herdr.focused = () => null;
stubs.herdr.panes = () => [];
stubs.herdr.machines = () => [{ name: null, layout: "ready" }];
stubs.herdr.terminals = () => [];
stubs.herdr.knownAgents = async () => [];
stubs.herdr.setAgentOrder = () => {};

const kit = await import("./support/full-width-kit.js");
const {
  state, settle, findById, walk, handler, press, text, row, click,
  FULL, fullLayout, apply, mountSidebar, mountPaletteOn, setViewport, dragTo, releaseAt, moveTo,
} = kit;
const palette = await import("../mods/herdsidian/palette.js");
const { headerInset } = await import("../mods/herdsidian/sidebar.js");

const SETTINGS = "herdsidian.settings";
const REC = Object.freeze({ width: 500, left: true, work: true });
const ON = Object.freeze([
  ["layout.hide", { id: "sidebar" }], ["layout.hide", { id: "work" }], ["layout.resize", { id: "herdsidian", weight: 1 }],
]);
const OFF_500 = Object.freeze([
  ["layout.resize", { id: "herdsidian", px: 500 }], ["layout.show", { id: "work" }], ["layout.show", { id: "sidebar" }],
]);
const TOGGLE = ["layout.toggle", { id: "herdsidian" }];
const BINDINGS = [{ section: "layout:herdsidian", keys: "cmd-shift-m", action: "herdsidian.full" }];

const full = (over = {}) => fullLayout({ size: { weight: 1 }, left: false, work: false, ...over });
const num = (v) => Number.parseFloat(String(v));
const lastCall = (node, name) => node?.calls.findLast(([n]) => n === name)?.[1];
const tipOf = (node) => lastCall(node, "tooltip")?.[0];
const texts = (node) => walk(node).flatMap((n) => n.kids.filter((k) => typeof k === "string")).join("");
const ids = (tree) => walk(tree).map((n) => n.nodeId).filter(Boolean);
const at = (layout, id) => {
  const hit = (n) => (n?.id === id ? n : (n?.children ?? []).map(hit).find(Boolean) ?? null);
  return hit(layout);
};
const dropWork = (layout) => ({ ...layout, children: layout.children.filter((c) => c.id !== "work") });

// The nodes from the root to the node with that id, or null.
function pathTo(node, id, trail = []) {
  if (!node || typeof node !== "object" || !("kids" in node)) return null;
  const here = [...trail, node];
  if (node.nodeId === id) return here;
  for (const kid of node.kids) { const found = pathTo(kid, id, here); if (found) return found; }
  return null;
}
// The smallest node that holds both ids: the header of the sidebar.
function headerOf(tree) {
  const a = pathTo(tree, "sidebar-tab-notes"), b = pathTo(tree, "notes-collapse");
  assert.ok(a && b, "control: the header draws the tab control and the collapse button");
  let i = 0;
  while (a[i + 1] && a[i + 1] === b[i + 1]) i++;
  return a[i];
}
// Whether the left press on `node` stops propagation (a cx that counts the calls).
function stops(node, cx) {
  const fn = handler(node, "on_mouse_down", "left");
  if (!fn) return false;
  let count = 0;
  const saved = cx.stop_propagation;
  cx.stop_propagation = () => { count++; };
  fn({ position: { x: 5, y: 5 } }, cx);
  cx.stop_propagation = saved;
  return count > 0;
}
const anyStops = (nodes, cx) => nodes.some((n) => stops(n, cx));

// Applies what the sidebar ran to the layout the sidebar reads, then forgets the runs.
function commit(mount) {
  state.layout = apply(state.layout, state.runs);
  state.runs = [];
  return mount.tree();
}
// The record that was stored at each run (the first command of a plan must see it already).
function watchRuns() {
  const seen = [], runs = state.runs, push = runs.push.bind(runs);
  // Not enumerable, so deepEqual on state.runs still compares only the commands.
  Object.defineProperty(runs, "push", {
    value: (...args) => { seen.push(structuredClone(state.shared[FULL] ?? null)); return push(...args); },
    enumerable: false, configurable: true,
  });
  return seen;
}
const snapshot = () => ({ keys: Object.keys(state.shared).sort(), values: { ...state.shared } });
function assertNoWrite(before, label) {
  assert.deepEqual(Object.keys(state.shared).sort(), before.keys, `${label}: the store keys`);
  for (const key of before.keys) assert.equal(state.shared[key], before.values[key], `${label}: ${key}`);
}
// Two mounts of the same layout publish the same stores (the mount's own vault, changes and auto values), so a
// baseline mount's snapshot is compared by value: same keys, same content per key.
function assertSameStores(before, label) {
  assert.deepEqual(Object.keys(state.shared).sort(), before.keys, `${label}: the store keys`);
  for (const key of before.keys) assert.deepEqual(state.shared[key], before.values[key], `${label}: ${key}`);
}
const settingsWith = (keyHints) => ({ [SETTINGS]: { keyHints } });
const mount = (layout = fullLayout(), more = {}) => mountSidebar({ layout, shared: {}, ...more });
const renderOf = (m) => m.tree();
// The handlers can be attached only while a drag runs, so the root is rendered again before each event.
const upAt = (m, x) => { m.tree(); return releaseAt(m, x); };
const moveAt = (m, x, button) => { m.tree(); return moveTo(m, x, button); };
function pressFull(m) {
  const button = findById(m.tree(), "notes-full");
  assert.ok(button, "control: notes-full is drawn");
  button.onClick(null, m.cx);
}
const hintOf =(tree) => findById(tree, "notes-snap-hint");

beforeEach(() => {
  setViewport(1920);
  cfg.settings = { zoom: 1 };
  cfg.window = { platform: "macos", titlebar: "none", fullscreen: false };
  state.keys = {};
  state.props = {};
  AGENTS = [];
  localStorage.removeItem("width");
});

// ---- AC21: the button, the tooltip, the commands ----

test("AC21 the header has notes-full before notes-collapse, and the tooltip says Full width", async () => {
  const m = await mount(fullLayout());
  const order = ids(renderOf(m));
  assert.ok(order.includes("notes-collapse"), "control: the collapse button is drawn");
  assert.ok(order.indexOf("notes-full") >= 0, "notes-full is drawn");
  assert.ok(order.indexOf("notes-full") < order.indexOf("notes-collapse"), "before the collapse button");
  assert.equal(tipOf(findById(m.tree(), "notes-full")), "Full width");
});

test("AC21 the tooltip says Exit full width while full width is on", async () => {
  const m = await mount(full(), { shared: { [FULL]: { ...REC } } });
  assert.equal(tipOf(findById(m.tree(), "notes-full")), "Exit full width");
});

for (const hints of ["modifier", "always"]) {
  test(`AC21 with key hints ${hints} the tooltip ends with two spaces and the key`, async () => {
    state.keys = BINDINGS;
    const m = await mount(fullLayout(), { shared: settingsWith(hints) });
    assert.equal(tipOf(findById(m.tree(), "notes-full")), "Full width  ⇧⌘M");
    state.layout = full();
    assert.equal(tipOf(findById(m.tree(), "notes-full")), "Exit full width  ⇧⌘M");
  });
}

test("AC21 with key hints off the tooltip has no key, with the key bound", async () => {
  state.keys = BINDINGS;
  const m = await mount(fullLayout(), { shared: settingsWith("off") });
  assert.equal(tipOf(findById(m.tree(), "notes-full")), "Full width");
});

test("AC21 a layout with no work node draws no notes-full", async () => {
  const m = await mount(dropWork(fullLayout()));
  assert.ok(findById(m.tree(), "notes-collapse"), "control: the header is drawn");
  assert.equal(findById(m.tree(), "notes-full"), null);
});

test("AC21 a block with max 760 draws no notes-full", async () => {
  const m = await mount(fullLayout({ max: 760 }));
  assert.ok(findById(m.tree(), "notes-collapse"), "control: the header is drawn");
  assert.equal(findById(m.tree(), "notes-full"), null);
});

test("AC21 the full command from 500 px turns it on: the record, then the three commands", async () => {
  const m = await mount(fullLayout({ width: 500 }), { commands: ["full"] });
  assert.deepEqual(state.runs, ON);
  assert.deepEqual(state.shared[FULL], REC);
  const next = apply(state.layout, state.runs);
  assert.equal(at(next, "work").hidden, true);
  assert.equal(at(next, "sidebar").hidden, true);
  assert.deepEqual(at(next, "herdsidian").size, { weight: 1 });
  assert.ok(m.view);
});

test("AC21 the full command from 1000 px keeps that width in the record", async () => {
  await mount(fullLayout({ width: 1000 }), { commands: ["full"] });
  assert.deepEqual(state.runs, ON);
  assert.deepEqual(state.shared[FULL], { width: 1000, left: true, work: true });
});

test("AC21 the full command with the left sidebar hidden does not hide it again and records left false", async () => {
  await mount(fullLayout({ width: 500, left: false }), { commands: ["full"] });
  assert.deepEqual(state.runs, [ON[1], ON[2]]);
  assert.deepEqual(state.shared[FULL], { width: 500, left: false, work: true });
});

test("AC21 the full command in full width turns it off: the commands, then the record is cleared", async () => {
  await mount(full(), { shared: { [FULL]: { ...REC } }, commands: ["full"] });
  assert.deepEqual(state.runs, OFF_500);
  assert.ok(state.shared[FULL] == null, "the record is cleared");
  const next = apply(full(), state.runs);
  assert.deepEqual(at(next, "herdsidian").size, { px: 500 });
  assert.equal(at(next, "work").hidden, undefined);
  assert.equal(at(next, "sidebar").hidden, undefined);
});

test("AC21 the full-off command does nothing when full width is off", async () => {
  const settings = { keyHints: "always" };
  // The command runs inside the mount, so the baseline is a mount without it: same stores, no command.
  const base = await mount(fullLayout(), { shared: { [SETTINGS]: settings } });
  base.tree();
  await settle();
  const before = snapshot();
  const m = await mount(fullLayout(), { shared: { [SETTINGS]: settings }, commands: ["full-off"] });
  assert.ok(findById(m.tree(), "notes-collapse"), "control: the sidebar is mounted");
  assert.ok(base.view, "control: the baseline mounted");
  assert.deepEqual(state.runs, []);
  await settle();
  assert.deepEqual(state.runs, []);
  assertSameStores(before, "after settle");
  assert.equal(state.shared[SETTINGS], settings, "the settings object is the same one");
});

test("AC21 the full-off command leaves full width when it is on", async () => {
  await mount(full(), { shared: { [FULL]: { ...REC } }, commands: ["full-off"] });
  assert.deepEqual(state.runs, OFF_500);
  assert.ok(state.shared[FULL] == null);
});

test("AC21 the notes-full button stores the record before the first command, and clears it after the last", async () => {
  const m = await mount(fullLayout());
  const seen = watchRuns();
  pressFull(m);
  assert.deepEqual(state.runs, ON);
  assert.deepEqual(seen, [REC, REC, REC], "the record was there at every command");
  commit(m);
  const off = watchRuns();
  pressFull(m);
  assert.deepEqual(state.runs, OFF_500);
  assert.deepEqual(off, [REC, REC, REC]);
  assert.ok(state.shared[FULL] == null, "cleared after the last command");
});

test("AC21 a press with no work node writes nothing and runs nothing", async () => {
  const base = await mount(dropWork(fullLayout()));
  base.tree();
  await settle();
  const before = snapshot();
  const m = await mount(dropWork(fullLayout()), { commands: ["full"] });
  assert.ok(findById(m.tree(), "notes-collapse"), "control: mounted");
  assert.ok(base.view, "control: the baseline mounted");
  assert.deepEqual(state.runs, []);
  await settle();
  assert.deepEqual(state.runs, []);
  assertSameStores(before, "after settle");
  assert.equal(state.shared[FULL], undefined, "no record");
});

// ---- AC21: the Settings row, pure ----

const inputs = (over = {}) => ({ settings: { keyHints: "modifier", usageInStatus: true }, sidebarHidden: false, sidebarRail: false, sidebarTab: "notes", hiddenTabs: [], ...over });
const withRow = (sections, added) => sections.map((s) => (s.title !== "Layout" ? s : { ...s, rows: s.rows.flatMap((r) => (r.id === "sidebar-width" ? [r, added] : [r])) }));

test("AC21 fullRow says On and Off and runs herdsidian.full", () => {
  assert.deepEqual(palette.fullRow(true), { id: "full-width", label: "Full width", detail: "On", action: { type: "run", name: "herdsidian.full", args: {} } });
  assert.deepEqual(palette.fullRow(false), { id: "full-width", label: "Full width", detail: "Off", action: { type: "run", name: "herdsidian.full", args: {} } });
});

for (const on of [false, true]) {
  test(`AC21 settingsTab with full ${on} puts full-width right after sidebar-width and changes nothing else`, () => {
    const base = palette.settingsTab(inputs());
    const got = palette.settingsTab(inputs({ full: on }));
    const layout = got.find((s) => s.title === "Layout").rows.map((r) => r.id);
    assert.equal(layout[layout.indexOf("sidebar-width") + 1], "full-width");
    assert.ok(layout.includes("sidebar-width"), "control: the section has the sidebar-width row");
    assert.deepEqual(got, withRow(base, palette.fullRow(on)));
  });
}

test("AC21 settingsTab with full missing, null or not a boolean equals today's output", () => {
  const base = palette.settingsTab(inputs());
  assert.ok(!base.flatMap((s) => s.rows).some((r) => r.id === "full-width"), "control: today's output has no row");
  assert.deepEqual(palette.settingsTab(inputs({ full: null })), base);
  assert.deepEqual(palette.settingsTab(inputs({ full: undefined })), base);
  assert.deepEqual(palette.settingsTab(inputs({ full: "yes" })), base);
});

test("AC21 modelKey differs for full true, false and null", () => {
  const key = { query: "", tab: "all", notes: null, notesError: null, doc: {}, linking: null, starter: null, agents: [], order: [], layoutName: "herdsidian", bindings: [], sidebarHidden: false, hasList: true };
  const make = (full) => palette.modelKey({ ...key, full });
  assert.ok(palette.sameKey(make(true), make(true)), "control: the same input gives the same key");
  assert.ok(!palette.sameKey(make(true), make(false)));
  assert.ok(!palette.sameKey(make(false), make(null)));
  assert.ok(!palette.sameKey(make(true), make(null)));
});

// ---- AC21 and AC25: the Settings row in the real palette ----

test("AC21 the palette shows the Full width row as Off, and a click runs herdsidian.full and keeps it open", async () => {
  const p = await mountPaletteOn(fullLayout(), {});
  assert.ok(text(row(p.tree(), "full-width")).includes("Full width"));
  assert.ok(text(row(p.tree(), "full-width")).includes("Off"));
  click(p.tree(), "full-width", p.cx);
  assert.deepEqual(state.runs, [["herdsidian.full", {}]]);
  assert.deepEqual(state.closed, []);
});

test("AC21 the palette shows On with the full tree", async () => {
  const p = await mountPaletteOn(full(), { [FULL]: { ...REC } });
  assert.ok(text(row(p.tree(), "full-width")).includes("On"));
  assert.ok(!text(row(p.tree(), "full-width")).includes("Off"));
});

test("AC21 the palette has no Full width row with the sidebar hidden", async () => {
  const p = await mountPaletteOn(fullLayout({ hidden: true }), {});
  assert.ok(row(p.tree(), "right-sidebar"), "control: the Layout rows are drawn");
  assert.equal(row(p.tree(), "full-width"), null);
});

test("AC21 the palette has no Full width row where the layout cannot do it", async () => {
  const p = await mountPaletteOn(fullLayout({ max: 760 }), {});
  assert.ok(row(p.tree(), "right-sidebar"), "control: the Layout rows are drawn");
  assert.equal(row(p.tree(), "full-width"), null);
});

// ---- AC25: the palette leaves full width before it hides the sidebar or focuses an agent ----

test("AC25 the right-sidebar row in full width runs the exit commands, then layout.toggle, and clears the record", async () => {
  const p = await mountPaletteOn(full(), { [FULL]: { ...REC } });
  click(p.tree(), "right-sidebar", p.cx);
  await settle();
  assert.deepEqual(state.runs, [...OFF_500, TOGGLE]);
  assert.ok(state.shared[FULL] == null);
});

test("AC25 the right-sidebar row with full width off runs only layout.toggle", async () => {
  const p = await mountPaletteOn(fullLayout(), {});
  click(p.tree(), "right-sidebar", p.cx);
  await settle();
  assert.deepEqual(state.runs, [TOGGLE]);
});

test("AC25 an agent row in full width runs the exit commands before the focus command", async () => {
  AGENTS = [{ address: "t1", pane: "p-t1", status: "idle", seq: 1, space: "a", space_name: "a", tab: "x", program: { key: "claude", name: "Claude Code" }, focused: false }];
  const p = await mountPaletteOn(full(), { [FULL]: { ...REC } });
  p.view.on.tab("agents", p.cx);
  p.tree();
  p.view.on.choose("agent:t1", p.cx);
  await settle();
  assert.deepEqual(state.runs.slice(0, 3), OFF_500);
  assert.equal(state.runs.length, 4);
  assert.match(state.runs[3][0], /focus/);
  assert.ok(state.shared[FULL] == null);
});

test("AC25 an agent row with full width off runs no layout command", async () => {
  AGENTS = [{ address: "t1", pane: "p-t1", status: "idle", seq: 1, space: "a", space_name: "a", tab: "x", program: { key: "claude", name: "Claude Code" }, focused: false }];
  const p = await mountPaletteOn(fullLayout(), {});
  p.view.on.tab("agents", p.cx);
  p.tree();
  p.view.on.choose("agent:t1", p.cx);
  await settle();
  assert.ok(state.runs.some(([name]) => /focus/.test(name)), "control: the focus command ran");
  assert.deepEqual(state.runs.filter(([name]) => name.startsWith("layout.")), []);
});

// ---- AC23: from the rail, and the collapse while full ----

test("AC23 the full command from a 44 px sidebar gives the wide sidebar and records the rail", async () => {
  const rail = await mount(fullLayout({ width: 44 }));
  assert.ok(findById(rail.tree(), "sidebar-rail-notes"), "control: 44 px draws the rail");
  const m = await mount(fullLayout({ width: 44 }), { commands: ["full"] });
  assert.deepEqual(state.runs, ON);
  assert.deepEqual(state.shared[FULL], { width: "rail", left: true, work: true });
  state.layout = apply(state.layout, state.runs);
  const tree = m.tree();
  assert.ok(findById(tree, "sidebar-tab-notes"), "the header is drawn");
  assert.equal(findById(tree, "sidebar-rail-notes"), null, "not the rail");
});

test("AC23 notes-collapse in full width ends it and leaves the rail, with the width kept for Expand", async () => {
  const m = await mount(full(), { shared: { [FULL]: { ...REC } } });
  localStorage.setItem("width", "380");
  findById(m.tree(), "notes-collapse").onClick(null, m.cx);
  assert.deepEqual(state.runs, [["layout.resize", { id: "herdsidian", px: 44 }], ["layout.show", { id: "work" }], ["layout.show", { id: "sidebar" }]]);
  assert.equal(localStorage.getItem("width"), "500");
  assert.ok(state.shared[FULL] == null);
  const next = apply(state.layout, state.runs);
  assert.deepEqual(at(next, "herdsidian").size, { px: 44 });
  assert.equal(at(next, "work").hidden, undefined);
  assert.equal(at(next, "sidebar").hidden, undefined);
});

test("AC23 the rail command in full width does the same, with a width of 1000", async () => {
  await mount(full(), { shared: { [FULL]: { width: 1000, left: true, work: true } }, commands: ["rail"] });
  assert.deepEqual(state.runs, [["layout.resize", { id: "herdsidian", px: 44 }], ["layout.show", { id: "work" }], ["layout.show", { id: "sidebar" }]]);
  assert.equal(localStorage.getItem("width"), "1000");
  assert.ok(state.shared[FULL] == null);
});

test("AC23 collapse in full width with the left sidebar hidden before does not show it", async () => {
  const m = await mount(full(), { shared: { [FULL]: { width: 500, left: false, work: true } } });
  findById(m.tree(), "notes-collapse").onClick(null, m.cx);
  assert.deepEqual(state.runs, [["layout.resize", { id: "herdsidian", px: 44 }], ["layout.show", { id: "work" }]]);
});

// ---- AC24: the inset, the tab control, the header drag area, the press stops ----

test("AC24 headerInset is 12 off, and clears the window buttons on macOS with no title bar", () => {
  const lights = [16, 13];
  assert.equal(headerInset({ on: false, platform: "macos", titlebar: "none", fullscreen: false, lights, zoom: 1 }), 12);
  assert.equal(headerInset({ on: true, platform: "macos", titlebar: "none", fullscreen: false, lights, zoom: 1 }), 80);
  assert.equal(headerInset({ on: true, platform: "macos", titlebar: "none", fullscreen: false, lights, zoom: 1.25 }), 64);
});

test("AC24 headerInset stays 12 in OS full screen, on another platform, with a system title bar, or with no lights", () => {
  const base = { on: true, platform: "macos", titlebar: "none", fullscreen: false, lights: [16, 13], zoom: 1.25 };
  assert.equal(headerInset(base), 64, "control: the base case insets");
  assert.equal(headerInset({ ...base, fullscreen: true }), 12);
  assert.equal(headerInset({ ...base, platform: "linux" }), 12);
  assert.equal(headerInset({ ...base, titlebar: "system" }), 12);
  assert.equal(headerInset({ ...base, lights: undefined }), 12);
});

test("L2 the right sidebar header is 40 px high, in the full tree and at normal width", async () => {
  const m = await mount(full(), { shared: { [FULL]: { ...REC } } });
  assert.equal(num(lastCall(headerOf(m.tree()), "h")?.[0]), 40, "full tree");
  const normal = await mount(fullLayout());
  assert.equal(num(lastCall(headerOf(normal.tree()), "h")?.[0]), 40, "normal width");
});

test("L3 the right sidebar header keeps its dot texture, and the texture is 40 px high", async () => {
  const m = await mount(full(), { shared: { [FULL]: { ...REC } } });
  const dots = walk(headerOf(m.tree())).find((n) => n.kind === "svg" && n.arg === "mods/herdsidian/header-dots.svg");
  assert.ok(dots, "the header draws mods/herdsidian/header-dots.svg");
  assert.equal(num(lastCall(dots, "h")?.[0]), 40);
});

test("AC24 in the full tree the header pads left by the inset, at zoom 1 and at zoom 1.25", async () => {
  const m = await mount(full(), { shared: { [FULL]: { ...REC } } });
  assert.equal(num(lastCall(headerOf(m.tree()), "pl")?.[0]), 80);
  cfg.settings = { zoom: 1.25 };
  assert.equal(num(lastCall(headerOf(m.tree()), "pl")?.[0]), 64);
});

test("AC24 in full width the tab control is at most 420 wide and the drag strip follows it", async () => {
  const m = await mount(full(), { shared: { [FULL]: { ...REC } } });
  const tree = m.tree();
  const header = headerOf(tree);
  const control = pathTo(tree, "sidebar-tab-notes").slice(pathTo(tree, "sidebar-tab-notes").indexOf(header) + 1);
  assert.ok(control.some((n) => num(lastCall(n, "max_w")?.[0]) === 420), "the tab control has max_w 420");
  const order = ids(tree);
  assert.ok(order.indexOf("sidebar-tab-notes") < order.indexOf("notes-header-drag"), "the strip follows the tab control");
  assert.ok(order.indexOf("notes-header-drag") < order.indexOf("notes-full"), "and comes before the buttons");
});

test("AC24 at normal width there is no drag strip and no 420 cap", async () => {
  const m = await mount(fullLayout());
  const tree = m.tree();
  const header = headerOf(tree);
  assert.equal(findById(tree, "notes-header-drag"), null);
  const control = pathTo(tree, "sidebar-tab-notes").slice(pathTo(tree, "sidebar-tab-notes").indexOf(header) + 1);
  assert.ok(!control.some((n) => num(lastCall(n, "max_w")?.[0]) === 420));
});

test("AC24 the left press is stopped on the tab control, both buttons and the body, not on the drag strip", async () => {
  const m = await mount(full(), { shared: { [FULL]: { ...REC } } });
  const tree = m.tree();
  const header = headerOf(tree);
  const below = (id) => { const p = pathTo(tree, id); return p.slice(p.indexOf(header) + 1); };
  assert.ok(anyStops(below("sidebar-tab-notes"), m.cx), "the tab control");
  assert.ok(anyStops(below("notes-full"), m.cx), "notes-full");
  assert.ok(anyStops(below("notes-collapse"), m.cx), "notes-collapse");
  const body = pathTo(tree, "notes-tree");
  assert.ok(body, "control: the body is drawn");
  assert.ok(anyStops(body.slice(1), m.cx), "the body");
  assert.ok(findById(tree, "notes-header-drag"), "control: the strip is drawn");
  assert.ok(!anyStops(pathTo(tree, "notes-header-drag"), m.cx), "not on the strip, nor on a node above it");
});

test("AC24 the left press is stopped on the rail root", async () => {
  const m = await mount(fullLayout({ width: 44 }));
  const tree = m.tree();
  const rail = pathTo(tree, "sidebar-rail-notes");
  assert.ok(rail, "control: the rail is drawn");
  assert.ok(anyStops(rail, m.cx));
});

// ---- the render writes nothing ----

test("a render of the sidebar copy writes no store and runs no command, on and off", async () => {
  for (const [layout, shared] of [[fullLayout({ width: 1000 }), {}], [full(), { [FULL]: { ...REC } }]]) {
    const m = await mount(layout, { shared });
    const before = snapshot();
    renderOf(m); renderOf(m); renderOf(m);
    assert.ok(findById(m.tree(), "notes-collapse"), "control: it rendered");
    assertNoWrite(before, "after renders");
    assert.deepEqual(state.runs, []);
  }
});

// ---- rev 2: the snap at a release ----

// 1920 wide, the left sidebar 248: the widest normal width is 1144 (the plan's table); 1104 is that minus the back-off.
test("snap: a drag to 900 and a release run nothing", async () => {
  const m = await mount(fullLayout({ width: 500 }));
  m.tree();
  const tree = dragTo(m, 900);
  assert.ok(findById(tree, "notes-collapse"), "control: it rendered");
  assert.equal(hintOf(tree), null);
  upAt(m, 900);
  assert.deepEqual(state.runs, []);
});

test("snap: past the limit the hint is drawn and nothing runs; the release stores the record, then turns full width on", async () => {
  const m = await mount(fullLayout({ width: 500 }));
  m.tree();
  const tree = dragTo(m, 1200);
  assert.ok(hintOf(tree), "the hint is drawn");
  assert.ok(texts(hintOf(tree)).includes("Release for full width"));
  assert.deepEqual(state.runs, []);
  const seen = watchRuns();
  upAt(m, 1000);
  assert.deepEqual(state.runs, ON);
  assert.deepEqual(seen, [{ width: 1104, left: true, work: true }, { width: 1104, left: true, work: true }, { width: 1104, left: true, work: true }]);
  commit(m);
  const next = state.layout;
  assert.equal(at(next, "work").hidden, true);
  assert.equal(at(next, "sidebar").hidden, true);
  assert.deepEqual(at(next, "herdsidian").size, { weight: 1 });
});

test("snap: the limit itself does not snap and one more px does (1920, left sidebar shown)", async () => {
  const m = await mount(fullLayout({ width: 500 }));
  m.tree();
  assert.equal(hintOf(dragTo(m, 1144)), null, "the limit");
  upAt(m, 1000);
  assert.deepEqual(state.runs, [], "the limit: no snap");
  assert.ok(hintOf(dragTo(m, 1145)), "limit + 1");
  upAt(m, 1000);
  assert.deepEqual(state.runs, ON);
});

test("snap: with the left sidebar hidden the limit is 1393", async () => {
  const m = await mount(fullLayout({ width: 500, left: false }));
  m.tree();
  assert.equal(hintOf(dragTo(m, 1393)), null);
  assert.ok(hintOf(dragTo(m, 1394)));
  upAt(m, 1000);
  assert.deepEqual(state.runs, [ON[1], ON[2]]);
  assert.deepEqual(state.shared[FULL], { width: 1353, left: false, work: true });
});

test("snap: on a 1440 window the limit is 664", async () => {
  setViewport(1440);
  const m = await mount(fullLayout({ width: 500 }));
  m.tree();
  assert.equal(hintOf(dragTo(m, 664)), null);
  assert.ok(hintOf(dragTo(m, 665)));
  upAt(m, 800);
  assert.deepEqual(state.runs, ON);
  assert.deepEqual(state.shared[FULL], { width: 624, left: true, work: true });
});

test("snap: a mount that starts over the limit is not armed until a drag step", async () => {
  const m = await mount(fullLayout({ width: 1300 }));
  const tree = m.tree();
  assert.ok(findById(tree, "notes-collapse"), "control: it rendered");
  assert.equal(hintOf(tree), null);
  upAt(m, 1000);
  assert.deepEqual(state.runs, []);
  assert.ok(hintOf(dragTo(m, 1500)), "control: a drag step arms it");
});

test("snap: a viewport made smaller between renders does not arm it", async () => {
  const m = await mount(fullLayout({ width: 900 }));
  m.tree();
  setViewport(1100);
  const tree = m.tree();
  assert.ok(findById(tree, "notes-collapse"), "control: it rendered");
  assert.equal(hintOf(tree), null, "900 is over the new limit, but nobody dragged");
  upAt(m, 1000);
  assert.deepEqual(state.runs, []);
  assert.ok(hintOf(dragTo(m, 950)), "control: a drag step arms it at the new size");
});

test("snap: the width that full width off asked for does not arm it", async () => {
  const m = await mount(full(), { shared: { [FULL]: { width: 1300, left: true, work: true } } });
  m.tree();
  pressFull(m);
  assert.deepEqual(state.runs, [["layout.resize", { id: "herdsidian", px: 1300 }], ["layout.show", { id: "work" }], ["layout.show", { id: "sidebar" }]]);
  const tree = commit(m);
  assert.ok(findById(tree, "notes-collapse"), "control: it rendered at 1300");
  assert.equal(hintOf(tree), null);
  upAt(m, 1000);
  assert.deepEqual(state.runs, []);
});

test("snap: the width that collapse asked for does not arm it", async () => {
  const m = await mount(fullLayout({ width: 500 }));
  m.tree();
  findById(m.tree(), "notes-collapse").onClick(null, m.cx);
  const tree = commit(m);
  assert.ok(findById(tree, "sidebar-rail-notes"), "control: the rail is drawn");
  assert.equal(hintOf(tree), null);
  upAt(m, 1000);
  assert.deepEqual(state.runs, []);
});

test("snap: a release with nothing armed runs nothing", async () => {
  const m = await mount(fullLayout({ width: 500 }));
  m.tree();
  await settle();
  assert.ok(findById(m.tree(), "notes-collapse"), "control: mounted");
  await settle();
  const before = snapshot();
  upAt(m, 1000);
  assert.deepEqual(state.runs, []);
  assertNoWrite(before, "in the same turn");
  await settle();
  assert.deepEqual(state.runs, []);
  assertNoWrite(before, "after settle");
});

test("snap: the arm is dropped after one release", async () => {
  const m = await mount(fullLayout({ width: 500 }));
  m.tree();
  dragTo(m, 900);
  upAt(m, 900);
  assert.deepEqual(state.runs, []);
  setViewport(1100);
  const tree = m.tree();
  assert.ok(findById(tree, "notes-collapse"), "control: it rendered at 1100");
  assert.equal(hintOf(tree), null, "900 is over the new limit but the arm is gone");
  upAt(m, 900);
  assert.deepEqual(state.runs, []);
  assert.ok(hintOf(dragTo(m, 950)), "control: a new drag step arms it again");
});

// ---- rev 2: the handle ----

const grab = (m, x = 3) => {
  const edge = findById(m.tree(), "notes-full-edge");
  assert.ok(edge, "control: the handle is drawn");
  press(edge, { position: { x, y: 100 } }, m.cx);
  return m.tree();
};
const fullMount = (record = REC, over = {}) => mount(full(over), { shared: { [FULL]: { ...record } } });

test("handle: in the full tree notes-full-edge is at left 0, top 40, width 6, and it is absent at normal width", async () => {
  const m = await fullMount();
  const edge = findById(m.tree(), "notes-full-edge");
  assert.ok(edge, "the handle is drawn");
  assert.equal(num(lastCall(edge, "left")?.[0]), 0);
  assert.equal(num(lastCall(edge, "top")?.[0]), 40);
  assert.equal(num(lastCall(edge, "w")?.[0]), 6);
  const normal = await mount(fullLayout());
  assert.ok(findById(normal.tree(), "notes-collapse"), "control: the normal render is drawn");
  assert.equal(findById(normal.tree(), "notes-full-edge"), null);
});

test("handle: the press stops propagation", async () => {
  const m = await fullMount();
  const edge = findById(m.tree(), "notes-full-edge");
  assert.ok(stops(edge, m.cx));
});

test("handle: a release at x 1100 ends full width at viewport minus x, with the columns back, and clears the record", async () => {
  const m = await fullMount();
  grab(m);
  moveAt(m, 1100);
  upAt(m, 1100);
  assert.deepEqual(state.runs, [["layout.resize", { id: "herdsidian", px: 820 }], ["layout.show", { id: "work" }], ["layout.show", { id: "sidebar" }]]);
  assert.ok(state.shared[FULL] == null);
  const next = apply(state.layout, state.runs);
  assert.deepEqual(at(next, "herdsidian").size, { px: 820 });
  assert.equal(at(next, "work").hidden, undefined);
  assert.equal(at(next, "sidebar").hidden, undefined);
});

test("handle: a release under 24 px from the edge runs nothing and stays full", async () => {
  const m = await fullMount();
  grab(m);
  moveAt(m, 10);
  upAt(m, 10);
  assert.deepEqual(state.runs, []);
  assert.deepEqual(state.shared[FULL], REC);
  assert.ok(findById(m.tree(), "notes-full-edge"), "still full: the handle is still drawn");
});

test("handle: a release at 24 px from the edge ends full width", async () => {
  const m = await fullMount();
  grab(m);
  moveAt(m, 24);
  upAt(m, 24);
  assert.equal(state.runs.length, 3);
  assert.equal(state.runs[0][0], "layout.resize");
});

test("handle: a release far to the right gives 160 px", async () => {
  const m = await fullMount();
  grab(m);
  moveAt(m, 1900);
  upAt(m, 1900);
  assert.deepEqual(state.runs[0], ["layout.resize", { id: "herdsidian", px: 160 }]);
});

test("handle: a release far to the left of the limit gives the limit minus the back-off (1104)", async () => {
  const m = await fullMount();
  grab(m);
  moveAt(m, 100);
  upAt(m, 100);
  assert.deepEqual(state.runs[0], ["layout.resize", { id: "herdsidian", px: 1104 }]);
});

test("handle: with the left sidebar hidden in the record the limit has no left part (1353)", async () => {
  const m = await fullMount({ width: 500, left: false, work: true });
  grab(m);
  moveAt(m, 100);
  upAt(m, 100);
  assert.deepEqual(state.runs, [["layout.resize", { id: "herdsidian", px: 1353 }], ["layout.show", { id: "work" }]]);
});

test("handle: the preview line is drawn only between the press and the release, at the moved x", async () => {
  const m = await fullMount();
  const before = m.tree();
  assert.ok(findById(before, "notes-full-edge"), "control: the handle is drawn");
  assert.equal(findById(before, "notes-full-edge-line"), null, "before the press");
  grab(m);
  moveAt(m, 1100);
  const line = findById(m.tree(), "notes-full-edge-line");
  assert.ok(line, "during the drag");
  assert.equal(num(lastCall(line, "left")?.[0]), 1100);
  assert.equal(num(lastCall(line, "w")?.[0]), 2);
  moveAt(m, 700);
  assert.equal(num(lastCall(findById(m.tree(), "notes-full-edge-line"), "left")?.[0]), 700);
  upAt(m, 10);
  assert.equal(findById(m.tree(), "notes-full-edge-line"), null, "after the release");
});

test("handle: the preview line follows the pointer divided by the zoom", async () => {
  cfg.settings = { zoom: 1.25 };
  const m = await fullMount();
  grab(m);
  moveAt(m, 1000);
  assert.equal(num(lastCall(findById(m.tree(), "notes-full-edge-line"), "left")?.[0]), 800);
});

test("handle: a move with another button cancels the drag", async () => {
  const m = await fullMount();
  grab(m);
  moveAt(m, 1100);
  assert.ok(findById(m.tree(), "notes-full-edge-line"), "control: the line is drawn");
  moveAt(m, 1000, "right");
  assert.equal(findById(m.tree(), "notes-full-edge-line"), null);
  upAt(m, 1000);
  assert.deepEqual(state.runs, []);
  assert.deepEqual(state.shared[FULL], REC);
});

test("handle: a release with no press runs nothing", async () => {
  const m = await fullMount();
  assert.ok(findById(m.tree(), "notes-full-edge"), "control: the handle is drawn");
  upAt(m, 1100);
  assert.deepEqual(state.runs, []);
  assert.deepEqual(state.shared[FULL], REC);
});

test("handle: the width it set does not arm the snap", async () => {
  const m = await fullMount();
  grab(m);
  moveAt(m, 100);
  upAt(m, 100);
  const tree = commit(m);
  assert.ok(findById(tree, "notes-collapse"), "control: it rendered at the handle's width");
  assert.equal(hintOf(tree), null);
  upAt(m, 1000);
  assert.deepEqual(state.runs, []);
});

// ---- the press reads the layout at the press, not the one of the last render ----

const nodeClick = (await import("./support/sidebar-kit.js")).click;
const refStores = () => ({ ...state.shared });

test("press: a button drawn while full width was off, pressed after the layout is on, exits full width", async () => {
  const m = await mount(fullLayout({ width: 500 }));
  const button = findById(m.tree(), "notes-full");
  assert.ok(button, "control: notes-full is drawn while off");
  state.layout = apply(state.layout, ON);
  state.shared[FULL] = { ...REC };
  nodeClick(button, m.cx);
  assert.deepEqual(state.runs, OFF_500);
  assert.ok(state.shared[FULL] == null);
});

test("press: a button drawn while full width was on, pressed after the layout is normal, turns it on", async () => {
  const m = await fullMount();
  const button = findById(m.tree(), "notes-full");
  assert.equal(tipOf(button), "Exit full width", "control: drawn while on");
  state.layout = fullLayout({ width: 500 });
  delete state.shared[FULL];
  nodeClick(button, m.cx);
  assert.deepEqual(state.runs, ON);
  assert.deepEqual(state.shared[FULL], REC);
});

for (const [label, cannot] of [["no work node", (l) => dropWork(l)], ["max 760", () => fullLayout({ max: 760 })]]) {
  test(`press: a button drawn while it could, pressed after the layout has ${label}, does nothing`, async () => {
    const m = await mount(fullLayout({ width: 500 }));
    const button = findById(m.tree(), "notes-full");
    assert.ok(button, "control: notes-full is drawn while it can");
    state.layout = cannot(fullLayout({ width: 500 }));
    const before = refStores();
    nodeClick(button, m.cx);
    assert.deepEqual(state.runs, []);
    assertNoWrite({ keys: Object.keys(before).sort(), values: before }, "after the press");
  });
}

// ---- the snap release honours the arm ----

function assertStaysNormal(m, before) {
  assert.deepEqual(state.runs, []);
  assertNoWrite(before, "the stores");
  assert.equal(state.shared[FULL], undefined, "no record");
  assert.equal(at(apply(state.layout, state.runs), "work").hidden, undefined, "the work column is still shown");
}

test("release: a mount over the limit, never dragged, enters no full width at a release", async () => {
  const m = await mount(fullLayout({ width: 1300 }));
  m.tree();
  await settle();
  const before = snapshot();
  upAt(m, 1000);
  assert.ok(findById(m.tree(), "notes-collapse"), "control: still the normal sidebar");
  assertStaysNormal(m, before);
  await settle();
  assertStaysNormal(m, before);
});

test("release: a window made smaller puts the sidebar over the limit, and a release still does nothing", async () => {
  const m = await mount(fullLayout({ width: 900 }));
  m.tree();
  await settle();
  setViewport(1100);
  m.tree();
  const before = snapshot();
  upAt(m, 1000);
  assertStaysNormal(m, before);
});

test("release: control, a real drag past the limit and a release enters full width", async () => {
  const m = await mount(fullLayout({ width: 500 }));
  m.tree();
  assert.ok(hintOf(dragTo(m, 1300)), "armed and over");
  upAt(m, 1000);
  assert.deepEqual(state.runs, ON);
  assert.deepEqual(state.shared[FULL], { width: 1104, left: true, work: true });
});

// ---- the snap is armed only by a drag with the left button held (review fix) ----

const resizeTo = (px) => { state.layout = apply(state.layout, [["layout.resize", { id: "herdsidian", px }]]); };

test("release: armed, then the window made smaller, then a release enters no full width", async () => {
  const m = await mount(fullLayout({ width: 500 }));
  m.tree();
  assert.ok(hintOf(dragTo(m, 1300)), "control: armed and over");
  setViewport(1700);
  m.tree();
  const before = snapshot();
  upAt(m, 1000);
  assertStaysNormal(m, before);
});

test("release: a release while the rail is drawn drops the arm, so Expand over the limit and a release do nothing", async () => {
  setViewport(1440);
  const m = await mount(fullLayout({ width: 500 }));
  m.tree();
  assert.ok(hintOf(dragTo(m, 700)), "control: armed and over the 664 limit");
  const rail = dragTo(m, 44);
  assert.ok(findById(rail, "sidebar-rail-notes"), "control: the rail is drawn");
  assert.equal(typeof handler(rail, "on_window_mouse_up", "left"), "function", "the rail root takes the left release");
  upAt(m, 1420);
  localStorage.setItem("width", "700");
  findById(m.tree(), "notes-expand").onClick(null, m.cx);
  assert.deepEqual(state.runs, [["layout.resize", { id: "herdsidian", px: 700 }]], "control: Expand restores 700");
  const tree = commit(m);
  assert.ok(findById(tree, "notes-collapse"), "control: the normal sidebar at 700");
  assert.equal(hintOf(tree), null);
  const before = snapshot();
  upAt(m, 1000);
  assertStaysNormal(m, before);
});

test("release: a px change with no held-button move (a settle resize), then a release, does nothing", async () => {
  const m = await mount(fullLayout({ width: 500 }));
  m.tree();
  resizeTo(1300);
  const tree = m.tree();
  assert.ok(findById(tree, "notes-collapse"), "control: it rendered at 1300");
  assert.equal(hintOf(tree), null, "nobody dragged");
  const before = snapshot();
  upAt(m, 1000);
  assertStaysNormal(m, before);
});

test("release: a pointer move with no button held drops the arm and the hint", async () => {
  const m = await mount(fullLayout({ width: 500 }));
  m.tree();
  assert.ok(hintOf(dragTo(m, 1300)), "control: armed and over");
  moveAt(m, 700, null);
  assert.equal(hintOf(m.tree()), null);
  const before = snapshot();
  upAt(m, 1000);
  assertStaysNormal(m, before);
});

test("release: control, moves with the left button held and a px past the limit, then a release, enter full width", async () => {
  const m = await mount(fullLayout({ width: 500 }));
  m.tree();
  moveAt(m, 700, "left");
  resizeTo(1300);
  assert.ok(hintOf(m.tree()), "armed and over");
  moveAt(m, 620, "left");
  upAt(m, 620);
  assert.deepEqual(state.runs, ON);
  assert.deepEqual(state.shared[FULL], { width: 1104, left: true, work: true });
});

// ---- Send to agent leaves full width first, so it never pastes into a hidden terminal (review fix) ----

const AGENT = Object.freeze({ address: "t1", program: { key: "claude", name: "Claude Code" } });
const isFocus = ([name]) => name === "pane.focus";

test("send: Send to agent in full width runs the exit commands before the focus and clears the record", async () => {
  const m = await fullMount();
  m.view.scene = () => ({ agent: AGENT, space: { machine: null }, notes: [{ path: "a.md", scope: "agent" }] });
  m.view.send(m.cx);
  await settle();
  assert.deepEqual(state.runs.slice(0, 3), OFF_500);
  assert.deepEqual(state.runs[3], ["pane.focus", { terminal: "t1" }]);
  assert.ok(state.shared[FULL] == null);
});

test("send: Send to agent with full width off runs no layout command", async () => {
  const m = await mount(fullLayout({ width: 500 }));
  m.view.scene = () => ({ agent: AGENT, space: { machine: null }, notes: [{ path: "a.md", scope: "agent" }] });
  m.view.send(m.cx);
  await settle();
  assert.ok(state.runs.some(isFocus), "control: the focus command ran");
  assert.deepEqual(state.runs.filter(([name]) => name.startsWith("layout.")), []);
});

test("send: the text menu's Send to agent in full width leaves full width before the focus", async () => {
  const m = await fullMount();
  m.view.scene = () => ({ agent: AGENT });
  m.cx.read_from_clipboard = () => "some text";
  m.view.textMenus.send(m.cx);
  await settle();
  assert.deepEqual(state.runs.slice(0, 3), OFF_500);
  assert.deepEqual(state.runs[3], ["pane.focus", { terminal: "t1" }]);
  assert.ok(state.shared[FULL] == null);
});

test("send: the palette's ⌘↵ in full width leaves full width before the focus", async () => {
  const p = await mountPaletteOn(full(), { [FULL]: { ...REC } });
  const exec = state.exec;
  state.exec = async () => ({ code: 0, stdout: "1700000000\n", stderr: "" });
  try {
    p.view.vault = "/vault";
    p.view.target = { ...p.view.target, agent: AGENT, space: { machine: null } };
    p.view.selectedRow = () => ({ kind: "note", path: "a.md", label: "a", key: "note:a.md" });
    p.view.send(p.cx);
    await settle();
  } finally { state.exec = exec; }
  assert.deepEqual(state.runs.slice(0, 3), OFF_500);
  assert.deepEqual(state.runs[3], ["pane.focus", { terminal: "t1" }]);
  assert.ok(state.shared[FULL] == null);
});

test("send: the palette's ⌘↵ with full width off runs no layout command", async () => {
  const p = await mountPaletteOn(fullLayout(), {});
  const exec = state.exec;
  state.exec = async () => ({ code: 0, stdout: "1700000000\n", stderr: "" });
  try {
    p.view.vault = "/vault";
    p.view.target = { ...p.view.target, agent: AGENT, space: { machine: null } };
    p.view.selectedRow = () => ({ kind: "note", path: "a.md", label: "a", key: "note:a.md" });
    p.view.send(p.cx);
    await settle();
  } finally { state.exec = exec; }
  assert.ok(state.runs.some(isFocus), "control: the focus command ran");
  assert.deepEqual(state.runs.filter(([name]) => name.startsWith("layout.")), []);
});
