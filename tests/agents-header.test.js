// Herdsidian 1.13.0, the Agents header (B3, B4): "Agents · N" and the "Needs you" pill that the status bar held.
// The pill `ag-needs` is a sibling of `ag-section`, so it shows when the list is folded; it does what ⌘J does
// (nextBlocked(this.order)) and does not fold the header. On the rail a 28 px triangle button `ag-needs-rail` does it.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, fakeCx, walk } from "./support/mod-stubs.js";
import { themeOf } from "./support/themes.js";

const stubs = globalThis.__herdsidianStubs;
const THEME = themeOf("carbon");
let AGENTS = [], TERMINALS = [], FOCUSED = null;
stubs.herdr.spaces = () => [{ id: "a", name: "alpha", folder: "/r/a", tabs: [], status: "idle" }];
stubs.herdr.panes = () => [];
stubs.herdr.machines = () => [{ name: null, layout: "ready" }];
stubs.herdr.terminals = () => TERMINALS;
stubs.herdr.agents = () => AGENTS;
stubs.herdr.focused = () => (FOCUSED ? { pane: FOCUSED } : null);
stubs.herdr.setAgentOrder = () => {};
stubs.herdr.theme = () => THEME;

const agentsMod = await import("../mods/guide-agents/main.js");
const Agents = agentsMod.default;
const tokensMod = await import("../mods/guide-agents/tokens.js");

const KEY = "herdsidian.archived";
const RAIL = { id: "root", children: [{ id: "sidebar", size: { px: 44 } }] };
const call = (node, name) => node?.calls.find(([n]) => n === name)?.[1];
const calls = (node, name) => node.calls.filter(([n]) => n === name).map(([, a]) => a);
const byId = (tree, id) => walk(tree).find((n) => call(n, "id")?.[0] === id) ?? null;
const need = (tree, id) => { const node = byId(tree, id); assert.ok(node, `${id} is drawn`); return node; };
const ids = (tree) => walk(tree).map((n) => call(n, "id")?.[0]).filter(Boolean);
const texts = (node) => walk(node).flatMap((n) => n.kids.filter((c) => typeof c === "string"));
const agent = (address, seq, status, over = {}) => ({ address, pane: `p-${address}`, status, seq, space: "a", space_name: "alpha", tab: "x", program: { key: "claude", name: "claude" }, focused: false, ...over });
const BOUND = [{ section: "global", action: "guide-agents.next-blocked", keys: "cmd-j" }];
const hints = (keyHints) => { state.shared["herdsidian.settings"] = { contextInSidebar: false, keyHints }; };
const parentOf = (tree, node) => walk(tree).find((n) => n.kids.includes(node)) ?? null;
const triangle = (node) => walk(node).some((n) => n.kind === "svg" && n.arg === "mods/guide-agents/status/blocked.svg");

beforeEach(() => {
  state.shared = { "herdsidian.settings": { contextInSidebar: false } };
  state.runs = []; state.commands = []; state.keys = {}; state.layout = { id: "root", children: [] };
  localStorage.removeItem("pins"); localStorage.removeItem("changed");
  AGENTS = []; TERMINALS = []; FOCUSED = null;
});

function mount() {
  const view = new Agents(), cx = fakeCx();
  let stops = 0;
  cx.stop_propagation = () => { stops++; };
  view.init({}, cx);
  return { view, cx, tree: () => view.render(cx), stops: () => stops };
}
// The handler a builder set with on_mouse_down (the last argument, with or without a button name).
const downOf = (node) => calls(node, "on_mouse_down").at(-1)?.at(-1);

// B3: the count

test("B3: the header says Agents and the number of agents the list shows", () => {
  AGENTS = [agent("t1", 3, "idle"), agent("t2", 2, "working"), agent("t3", 1, "blocked")];
  assert.ok(texts(byId(mount().tree(), "ag-section")).includes("Agents · 3"));
});

test("B3: the Agents label cannot push the header past the sidebar: min_w 0 and truncation", () => {
  AGENTS = [agent("t1", 1, "idle")];
  const tree = mount().tree();
  const holder = walk(byId(tree, "ag-section")).find((n) => n.kids.includes("Agents · 1"));
  assert.ok(holder, "the text holder of Agents · N");
  assert.deepEqual(call(holder, "min_w"), [0]);
  assert.ok(["truncate", "text_ellipsis", "overflow_hidden"].some((name) => call(holder, name)), "truncates");
});

test("B3: archived agents and sub-agents are not counted", () => {
  state.shared[KEY] = { spaces: [], agents: ["t3"] };
  AGENTS = [agent("t1", 3, "idle"), agent("t2", 2, "working"), agent("t3", 1, "idle")];
  // The archived agent is still alive (ADR-0006), so the archive keeps it while the machine is heard.
  TERMINALS = [
    { address: "t3", state: "live", name: "t3", program: { key: "claude", name: "claude" } },
    { address: "t1.1", parent: "t1", state: "live", name: "helper", status: "working", program: { key: "claude", name: "claude" } },
  ];
  assert.ok(texts(byId(mount().tree(), "ag-section")).includes("Agents · 2"));
});

test("B3: the count follows the list and shows when the section is folded", () => {
  AGENTS = [agent("t1", 2, "idle"), agent("t2", 1, "idle")];
  const m = mount();
  byId(m.tree(), "ag-section").onClick({}, m.cx);
  assert.ok(texts(byId(m.tree(), "ag-section")).includes("Agents · 2"));
  AGENTS = [agent("t1", 1, "idle")];
  assert.ok(texts(byId(m.tree(), "ag-section")).includes("Agents · 1"));
});

test("B3: with no agent the header says Agents · 0", () => {
  assert.ok(texts(byId(mount().tree(), "ag-section")).includes("Agents · 0"));
});

// B4: the pill

test("B4: no pill without a blocked agent", () => {
  AGENTS = [agent("t1", 3, "working"), agent("t2", 2, "done"), agent("t3", 1, "idle")];
  assert.equal(byId(mount().tree(), "ag-needs"), null);
});

test("B4: the pill is a sibling of ag-section and says Needs you for one blocked agent", () => {
  AGENTS = [agent("t1", 2, "working"), agent("t2", 1, "blocked")];
  const tree = mount().tree();
  const pill = byId(tree, "ag-needs");
  assert.ok(pill, "ag-needs is drawn");
  const head = parentOf(tree, byId(tree, "ag-section"));
  assert.ok(walk(head).includes(pill), "in the same header row as ag-section");
  assert.ok(!walk(byId(tree, "ag-section")).includes(pill), "not inside ag-section, so the label's fold does not take it");
  assert.ok(texts(pill).includes("Needs you"));
});

test("B4: from two blocked agents the pill says Needs you · N", () => {
  AGENTS = [agent("t1", 3, "blocked"), agent("t2", 2, "blocked"), agent("t3", 1, "blocked"), agent("t4", 0, "idle")];
  assert.ok(texts(need(mount().tree(), "ag-needs")).includes("Needs you · 3"));
});

test("B4: needsLabel words one blocked agent as Needs you and several as Needs you · N", () => {
  assert.equal(typeof agentsMod.needsLabel, "function", "guide-agents/main.js exports needsLabel");
  assert.equal(agentsMod.needsLabel(1), "Needs you");
  assert.equal(agentsMod.needsLabel(2), "Needs you · 2");
});

test("B4: the count reaches archived blocked agents and leaves sub-agents out", () => {
  state.shared[KEY] = { spaces: [], agents: ["t2"] };
  AGENTS = [agent("t1", 3, "blocked"), agent("t2", 2, "blocked"), agent("t3", 1, "working")];
  TERMINALS = [{ address: "t3.1", parent: "t3", state: "live", name: "helper", status: "blocked", program: { key: "claude", name: "claude" } }];
  assert.ok(texts(need(mount().tree(), "ag-needs")).includes("Needs you · 2"), "visible and archived blocked agents; the blocked sub-agent of a working parent is not one");
});

test("B4: a blocked sub-agent under a working parent shows no pill", () => {
  AGENTS = [agent("t1", 1, "working")];
  TERMINALS = [{ address: "t1.1", parent: "t1", state: "live", name: "helper", status: "blocked", program: { key: "claude", name: "claude" } }];
  assert.equal(byId(mount().tree(), "ag-needs"), null);
});

test("B4: the pill shows also when the Agents section is folded", () => {
  AGENTS = [agent("t1", 1, "blocked")];
  const m = mount();
  byId(m.tree(), "ag-section").onClick({}, m.cx);
  const tree = m.tree();
  assert.ok(!ids(tree).includes("ag-t1"), "the section is folded");
  assert.ok(byId(tree, "ag-needs"));
});

test("S2, B4: the pill carries the triangle mark, not the round \"!\"", () => {
  AGENTS = [agent("t1", 1, "blocked")];
  const pill = need(mount().tree(), "ag-needs");
  assert.ok(triangle(pill), "the blocked triangle svg");
  assert.ok(walk(pill).some((n) => call(n, "size")?.[0] === 11 && walk(n).some((m) => m.kind === "svg" && m.arg === "mods/guide-agents/status/blocked.svg")), "11 px");
  assert.ok(!texts(pill).includes("!"));
  const svgNode = walk(pill).find((n) => n.kind === "svg" && n.arg === "mods/guide-agents/status/blocked.svg");
  const holders = walk(pill).filter((n) => n !== pill && walk(n).includes(svgNode));
  assert.equal(typeof tokensMod.statusColor, "function", "tokens.js exports statusColor");
  const want = tokensMod.statusColor(THEME, "blocked", "sidebar").color;
  assert.ok(holders.some((n) => call(n, "text_color")?.[0] === want), "the triangle is tinted with statusColor(blocked, sidebar)");
});

test("B4: the key cap shows only when Key hints is Always, outside the pill, ⌘J by default", () => {
  AGENTS = [agent("t1", 1, "blocked")];
  const head = (tree) => parentOf(tree, byId(tree, "ag-section"));
  hints("always");
  const tree = mount().tree();
  assert.ok(texts(head(tree)).includes("⌘J"), "default chord");
  assert.ok(!texts(need(tree, "ag-needs")).includes("⌘J"), "the key cap is not inside ag-needs");
  state.keys = [{ section: "global", action: "guide-agents.next-blocked", keys: "cmd-alt-j" }];
  assert.ok(texts(head(mount().tree())).includes("⌥⌘J"), "the bound chord");
  assert.ok(!texts(head(mount().tree())).includes("⌘J"));
  state.keys = {};
  for (const mode of ["modifier", "off"]) {
    hints(mode);
    assert.ok(!texts(head(mount().tree())).includes("⌘J"), `no key cap for ${mode}`);
  }
});

test("B4: the tooltip names the bound key unless Key hints is Off", () => {
  AGENTS = [agent("t1", 1, "blocked")];
  state.keys = [{ section: "global", action: "guide-agents.next-blocked", keys: "cmd-alt-j" }];
  for (const [mode, tip] of [["always", "Go to the blocked agent · ⌥⌘J"], ["modifier", "Go to the blocked agent · ⌥⌘J"], ["off", "Go to the blocked agent"]]) {
    hints(mode);
    assert.deepEqual(call(need(mount().tree(), "ag-needs"), "tooltip"), [tip], mode);
  }
  state.keys = {};
  hints("modifier");
  assert.deepEqual(call(need(mount().tree(), "ag-needs"), "tooltip"), ["Go to the blocked agent · ⌘J"], "default chord");
});

test("B4: a layout:<name> binding wins over a global one, for the cap and the tooltip", () => {
  AGENTS = [agent("t1", 1, "blocked")];
  state.shared.layout = "herdsidian";
  state.keys = [
    { section: "global", action: "guide-agents.next-blocked", keys: "cmd-alt-j" },
    { section: "layout:herdsidian", action: "guide-agents.next-blocked", keys: "ctrl-j" },
  ];
  hints("always");
  const tree = mount().tree();
  assert.ok(texts(parentOf(tree, byId(tree, "ag-section"))).includes("⌃J"), "cap");
  assert.ok(!texts(parentOf(tree, byId(tree, "ag-section"))).includes("⌥⌘J"));
  assert.deepEqual(call(need(tree, "ag-needs"), "tooltip"), ["Go to the blocked agent · ⌃J"]);
});

test("B4: a click focuses the next blocked agent after the focused one and does not fold the header", () => {
  AGENTS = [agent("t1", 3, "blocked"), agent("t2", 2, "working"), agent("t3", 1, "blocked")];
  FOCUSED = "p-t1";
  const m = mount();
  m.tree();
  need(m.tree(), "ag-needs").onClick({}, m.cx);
  assert.deepEqual(state.runs, [["pane.focus", { pane: "p-t3" }]]);
  assert.ok(m.stops() > 0, "the click stops its propagation");
  assert.ok(ids(m.tree()).includes("ag-t1"), "the list is not folded");
});

test("B4: the press stops its propagation too", () => {
  AGENTS = [agent("t1", 1, "blocked")];
  const m = mount();
  const down = downOf(need(m.tree(), "ag-needs"));
  assert.equal(typeof down, "function", "the pill handles on_mouse_down");
  const before = m.stops();
  down({}, m.cx);
  assert.equal(m.stops(), before + 1);
});

test("B4: the click reaches an archived blocked agent and does not restore it", () => {
  state.shared[KEY] = { spaces: [], agents: ["t1"] };
  AGENTS = [agent("t1", 3, "blocked"), agent("t2", 2, "working", { focused: true }), agent("t3", 1, "idle")];
  FOCUSED = "p-t2";
  const m = mount();
  need(m.tree(), "ag-needs").onClick({}, m.cx);
  assert.deepEqual(state.runs, [["pane.focus", { pane: "p-t1" }]]);
  assert.deepEqual(state.shared[KEY].agents, ["t1"]);
});

// B4: the rail

test("B4: on the rail no pill, a 28 px triangle button above the list with the count in its tooltip", () => {
  state.layout = RAIL;
  AGENTS = [agent("t1", 3, "blocked"), agent("t2", 2, "blocked"), agent("t3", 1, "blocked")];
  const tree = mount().tree();
  assert.equal(byId(tree, "ag-needs"), null);
  const button = byId(tree, "ag-needs-rail");
  assert.ok(button, "ag-needs-rail is drawn");
  assert.ok(call(button, "size")?.[0] === 28 || (call(button, "w")?.[0] === 28 && call(button, "h")?.[0] === 28), "28 px");
  assert.ok(triangle(button));
  assert.match(String(call(button, "tooltip")?.[0]), /\b3\b/);
  const order = ids(tree);
  assert.ok(order.indexOf("ag-needs-rail") < order.indexOf("ag-list"), "above the list");
});

test("B4: the rail button shows only with a blocked agent, and a click focuses the next blocked one", () => {
  state.layout = RAIL;
  AGENTS = [agent("t1", 2, "working")];
  assert.equal(byId(mount().tree(), "ag-needs-rail"), null);
  AGENTS = [agent("t1", 3, "blocked"), agent("t2", 2, "working"), agent("t3", 1, "blocked")];
  FOCUSED = "p-t1";
  const m = mount();
  need(m.tree(), "ag-needs-rail").onClick({}, m.cx);
  assert.deepEqual(state.runs, [["pane.focus", { pane: "p-t3" }]]);
});

test("B4: the expanded sidebar has no rail button", () => {
  AGENTS = [agent("t1", 1, "blocked")];
  assert.equal(byId(mount().tree(), "ag-needs-rail"), null);
});
