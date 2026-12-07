// V7: the "Needs you" pill (now in the Agents header, `ag-needs`) does what ⌘J does: the next blocked agent after the
// focused one, in the Agents list's own order (nextBlocked(this.order)), wrapping around.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, fakeCx, findById } from "./support/mod-stubs.js";

let listed = [];
let focusedPane = null;
const stubs = globalThis.__herdsidianStubs;
stubs.herdr.spaces = () => [{ id: "a", name: "alpha", folder: "/r/a", tabs: [], status: "idle" }];
stubs.herdr.panes = () => [];
stubs.herdr.machines = () => [{ name: null, layout: "ready" }];
stubs.herdr.terminals = () => [];
stubs.herdr.setAgentOrder = () => {};
stubs.herdr.agents = () => listed;
stubs.herdr.focused = () => (focusedPane ? { pane: focusedPane } : null);

const { default: Agents } = await import("../mods/guide-agents/main.js");

beforeEach(() => {
  state.runs = [];
  state.shared = { "herdsidian.settings": { contextInSidebar: false } };
  state.layout = { id: "root", children: [] };
  listed = [];
  focusedPane = null;
  localStorage.removeItem("pins"); localStorage.removeItem("changed");
});

// `seq` is the model's order: the list shows the newest first inside one status.
const agent = (pane, status, seq) => ({ address: `t${pane}`, pane, status, seq, space: "a", space_name: "alpha", tab: "x", program: { key: "claude", name: "claude" }, focused: pane === focusedPane });
const click = () => {
  const view = new Agents(), cx = fakeCx();
  view.init({}, cx);
  const pill = findById(view.render(cx), "ag-needs");
  assert.ok(pill, "the Agents header draws ag-needs");
  pill.onClick({}, cx);
};

test("from a focused blocked agent the pill goes to the next blocked one", () => {
  listed = [agent("p1", "blocked", 3), agent("p2", "working", 2), agent("p3", "blocked", 1)];
  focusedPane = "p1";
  click();
  assert.deepEqual(state.runs, [["pane.focus", { pane: "p3" }]]);
});

test("the pill wraps around to the first blocked agent", () => {
  listed = [agent("p1", "blocked", 3), agent("p2", "working", 2), agent("p3", "blocked", 1)];
  focusedPane = "p3";
  click();
  assert.deepEqual(state.runs, [["pane.focus", { pane: "p1" }]]);
});

test("the pill follows the Agents list's own order, not the model order", () => {
  // The list puts the newest of one status first, so it reads p3, p2, p1 while the model has p1, p2, p3.
  listed = [agent("p1", "blocked", 1), agent("p2", "blocked", 2), agent("p3", "blocked", 3)];
  focusedPane = "p2";
  click();
  assert.deepEqual(state.runs, [["pane.focus", { pane: "p1" }]]);
});

test("the pill reaches an archived blocked agent, after the visible ones", () => {
  state.shared["herdsidian.archived"] = { spaces: [], agents: ["tp1"] };
  listed = [agent("p1", "blocked", 3), agent("p2", "working", 2), agent("p3", "idle", 1)];
  focusedPane = "p2";
  click();
  assert.deepEqual(state.runs, [["pane.focus", { pane: "p1" }]]);
});
