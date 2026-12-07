// U5, P5, P6: new mods on a 1.12-shaped layout that is not migrated yet. The `status` block (herdsidian-status
// with no props) and the chrome footer branch (herdsidian-chrome with footer: true) draw nothing and start
// nothing. herdsidian-status with footer: true, or with no props on a layout with no `status` block, is the footer.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { state, fakeCx, settle, element, walk, findById } from "./support/mod-stubs.js";
import { themeOf } from "./support/themes.js";

const stubs = globalThis.__herdsidianStubs;
let asked = 0, execs = 0, agentsFail = false;
stubs["gpui-base"].HoverCard = { new: (id) => element("hovercard", id) };
stubs["gpui-kit"].image = (path) => element("image", path);
stubs.herdr.knownAgents = async () => {
  asked += 1;
  if (agentsFail) throw new Error("shell timed out");
  return [{ key: "claude", name: "Claude Code", icon: "icons/claude.svg", tint: true, installed: true }];
};
stubs.herdr.theme = () => themeOf("carbon");
stubs.herdr.updates = () => ({ app: { ready: false } });

const { default: Status } = await import("../mods/herdsidian-status/main.js");
const { default: Chrome } = await import("../mods/herdsidian-chrome/main.js");

const FIXTURE = readFileSync(new URL("./fixtures/layout-1.12.0.json", import.meta.url), "utf8");
const OLD = () => JSON.parse(FIXTURE);

// The 1.13 tree for the cases that need a layout with no `status` block (the spec's field list, U1).
function NEW() {
  const tree = OLD();
  const sidebar = tree.children.find((c) => c.id === "sidebar"), work = tree.children.find((c) => c.id === "work");
  work.children = work.children.filter((c) => c.id !== "status");
  sidebar.children.find((c) => c.id === "brand").size = { px: 40 };
  work.children.find((c) => c.id === "tabs").size = { px: 38 };
  const footer = sidebar.children.find((c) => c.id === "sidebar-footer");
  footer.size = { px: 44 };
  footer.content.mod = "herdsidian-status";
  work.children.find((c) => c.id === "work-body").padding = [2, 4];
  tree.traffic_lights = [16, 13];
  sidebar.children.splice(1, 0, { id: "sidebar-search", type: "block", content: { mod: "herdsidian-chrome", props: { search: true } }, size: { px: 38 } });
  return tree;
}

// No child, no fill: the element shows nothing.
function drawsNothing(tree) {
  const all = walk(tree);
  return all.every((n) => n.kids.length === 0 && !n.calls.some(([name]) => name === "bg"));
}

// A herdsidian-status copy with those props on that layout, its cx recording every timer, rendered three times.
async function mountStatus(props, layout) {
  state.layout = layout;
  state.props = props;
  const cx = fakeCx(), timers = [];
  cx.timer.after = (ms) => { timers.push(["after", ms]); return { cancel() {} }; };
  cx.timer.every = (ms) => { timers.push(["every", ms]); return { cancel() {} }; };
  const view = new Status();
  view.init(props, cx);
  await settle();
  let tree;
  for (let i = 0; i < 3; i++) {
    tree = view.render(cx);
    await settle();
  }
  return { view, cx, timers, tree };
}

beforeEach(() => {
  asked = 0;
  execs = 0;
  agentsFail = false;
  state.shared = {};
  state.runs = [];
  state.exec = async () => { execs += 1; return { code: 0, stdout: "", stderr: "" }; };
});

test("herdsidian-status with no props in the old status block draws nothing", async () => {
  const { tree } = await mountStatus({}, OLD());
  assert.ok(drawsNothing(tree), "an empty element");
});

test("herdsidian-status with no props in the old status block starts no Usage load and no timer", async () => {
  // A load started by mistake would fail here and also set its 5 s retry timer.
  agentsFail = true;
  const { timers } = await mountStatus({}, OLD());
  assert.equal(asked, 0, "knownAgents is not asked");
  assert.equal(execs, 0, "no Usage command runs");
  assert.deepEqual(timers, [], "no timer");
});

test("herdsidian-status with footer: true draws the footer, also while the layout still has the status block", async () => {
  for (const layout of [OLD(), NEW()]) {
    const { tree } = await mountStatus({ footer: true }, layout);
    assert.equal(drawsNothing(tree), false);
    assert.ok(findById(tree, "footer-settings"), "the footer's Settings button");
  }
});

test("herdsidian-status with no props on a layout with no status block draws the footer", async () => {
  const { tree } = await mountStatus({}, NEW());
  assert.equal(drawsNothing(tree), false);
  assert.ok(findById(tree, "footer-settings"), "the footer's Settings button");
});

test("herdsidian-chrome with footer: true draws nothing", () => {
  for (const layout of [OLD(), NEW()]) {
    state.layout = layout;
    state.props = { footer: true };
    const view = new Chrome(), cx = fakeCx();
    view.init?.({ footer: true }, cx);
    const tree = view.render(cx);
    assert.ok(drawsNothing(tree), "an empty element");
    assert.equal(findById(tree, "settings"), null);
    assert.equal(findById(tree, "machine"), null);
  }
});
