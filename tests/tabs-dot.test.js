// A tab's status in the toolbar is statusMark (S1, S2): one shape per status, working turning with spin(900) in the tabs too (Q10),
// tinted for the surface it sits on: "raised" on the active tab, "tabs" on the others (S4).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeCx, element, walk } from "./support/mod-stubs.js";
import * as tokens from "../lib/tokens.js";
import { themeOf } from "./support/themes.js";

const stubs = globalThis.__herdsidianStubs;
stubs["gpui-kit"].div = () => element("div");
stubs["gpui-kit"].svg = (path) => element("svg", path);
stubs["gpui-base"].h_flex = () => element("div");
let current = themeOf("carbon");
let statuses = ["working", "idle"];
stubs.herdr.spaces = () => [{ id: "s1", name: "alpha", active: true,
  tabs: statuses.map((status, n) => ({ id: `t${n + 1}`, name: `tab${n + 1}`, index: n + 1, active: n === 0, status })) }];
stubs.herdr.theme = () => current;

const { default: Tabs } = await import("../mods/herdsidian-tabs/main.js");

const hasCall = (node, name, arg) => node.calls.some(([n, args]) => n === name && (arg === undefined || args[0] === arg));
const lastArg = (node, name) => node.calls.findLast(([n]) => n === name)?.[1][0];
const render = () => {
  const view = new Tabs(), cx = fakeCx();
  view.init({}, cx);
  return view.render(cx);
};
const markOf = (tab, status) => walk(tab).find((n) => n.kind === "svg" && n.arg === `mods/herdsidian-tabs/status/${status}.svg`);

test("statusColor exists to tint the marks", () => {
  assert.equal(typeof tokens.statusColor, "function", "lib/tokens.js exports statusColor(t, status, surface)");
});

test("a working tab's mark is the working shape: 12 px, tinted, spin(900) and no round dot", () => {
  statuses = ["working", "idle"];
  current = themeOf("carbon");
  const tab = walk(render()).find((n) => n.nodeId === "tab-t1");
  const mark = markOf(tab, "working");
  assert.ok(mark, "an svg of mods/herdsidian-tabs/status/working.svg in the tab");
  assert.ok(hasCall(mark, "size", 12));
  assert.ok(hasCall(mark, "spin", 900), "working turns in the tabs too");
  assert.equal(lastArg(mark, "text_color"), tokens.statusColor(current, "working", "raised").color);
  assert.ok(!walk(tab).some((n) => hasCall(n, "rounded_full")), "no round dot");
});

test("each status draws its own shape, tinted for the surface: raised on the active tab, tabs on the others", () => {
  let differs = 0;
  for (const name of ["carbon", "carbon_light", "catppuccin", "catppuccin_light", "midnight", "midnight_light", "nord", "nord_light"]) {
    for (const glass of [false, true]) {
      current = themeOf(name, { glass });
      for (const status of ["working", "blocked", "done", "idle", "unknown"]) {
        statuses = [status, status];
        const tree = render();
        const active = markOf(walk(tree).find((n) => n.nodeId === "tab-t1"), status);
        const other = markOf(walk(tree).find((n) => n.nodeId === "tab-t2"), status);
        const label = `${name} glass ${glass} ${status}`;
        assert.ok(active && other, `${label}: the shape file`);
        const raised = tokens.statusColor(current, status, "raised").color, tabs = tokens.statusColor(current, status, "tabs").color;
        assert.equal(lastArg(active, "text_color"), raised, `${label}: active tab`);
        assert.equal(lastArg(other, "text_color"), tabs, `${label}: other tab`);
        if (status === "working") assert.ok(hasCall(active, "spin", 900) && hasCall(other, "spin", 900), `${label}: spin(900)`);
        else assert.ok(!hasCall(active, "spin") && !hasCall(other, "spin"), `${label}: no spin`);
        if (raised !== tabs) differs += 1;
      }
    }
  }
  assert.ok(differs > 0, "at least one case has a color that differs by surface, or this test proves nothing");
});

test("a tab with no status draws no mark", () => {
  statuses = [undefined, undefined];
  current = themeOf("carbon");
  const tree = render();
  assert.ok(!walk(tree).some((n) => n.kind === "svg" && /\/status\//.test(n.arg)));
});
