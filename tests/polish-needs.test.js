// The "Needs you" signal (F4). The status bar pill moved to the Agents header (layout-rework B4):
// the sidebar footer draws none, and the wording helper `needsLabel` lives in guide-agents.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, findById } from "./support/mod-stubs.js";

// The stub's agents() is read when the mod loads, so point it at a list the tests set.
let listed = [];
globalThis.__herdsidianStubs.herdr.agents = () => listed;

const { default: Status } = await import("../mods/herdsidian-status/main.js");
const guide = await import("../mods/guide-agents/main.js");
const { STATUS_TEXT } = guide;

beforeEach(() => {
  state.runs = [];
  listed = [];
});

const agent = (pane, status) => ({ address: `t${pane}`, pane, status });
const render = () => new Status().render();

test("the footer shows no Needs you pill without a blocked agent", () => {
  listed = [agent("p1", "working"), agent("p2", "done"), agent("p3", "idle")];
  assert.equal(findById(render(), "status-needs"), null);
});

test("the footer shows no Needs you pill with one or several blocked agents", () => {
  listed = [agent("p1", "working"), agent("p2", "blocked")];
  assert.equal(findById(render(), "status-needs"), null);
  listed = [agent("p1", "blocked"), agent("p2", "blocked"), agent("p3", "blocked"), agent("p4", "idle")];
  assert.equal(findById(render(), "status-needs"), null);
});

test("the status mod no longer exports the pill's wording", async () => {
  const status = await import("../mods/herdsidian-status/main.js");
  assert.equal(status.needsLabel, undefined);
  assert.equal(status.inListOrder, undefined);
});

test("the pill says Needs you for one blocked agent and counts from two (needsLabel lives in guide-agents)", () => {
  assert.equal(typeof guide.needsLabel, "function", "guide-agents exports needsLabel");
  assert.equal(guide.needsLabel(1), "Needs you");
  assert.equal(guide.needsLabel(2), "Needs you · 2");
  assert.equal(guide.needsLabel(3), "Needs you · 3");
});

test("the Agents list words blocked as Needs you", () => {
  assert.equal(STATUS_TEXT.blocked, "Needs you");
  assert.deepEqual(Object.values(STATUS_TEXT), ["Working", "Needs you", "Done", "Idle"]);
});
