// The flat tab row (L3, L5, L6, T1 to T4): the row is the gutter's sheet (glass on) or the chrome (glass off),
// with no sheen and no dot texture; no track behind the tabs; a 28 px tab with radius 8, 4 px apart; the active
// tab raised with a 1 px edge and the top highlight; the others muted with a hover pill; + after the last tab;
// the sidebar toggle at the right end, and on Windows and Linux the window buttons after it.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import "./support/mod-stubs.js";
import { RADIUS, tokens } from "../lib/tokens.js";
import { gutterColor } from "../lib/glass.js";
import { themeOf } from "./support/themes.js";

// The mod captures these stubs when the kit loads it: they read variables the tests set.
const stubs = globalThis.__herdsidianStubs;
let current = themeOf("carbon", { glass: true });
let win = { platform: "macos", titlebar: "none", fullscreen: false };
stubs.herdr.theme = () => current;
stubs.herdr.window = () => win;
let paneList = [];
stubs.herdr.panes = () => paneList;
stubs.herdr.keys = () => ["1", "3"].map((n) => ({ section: "global", action: `tab.select:${n}`, keys: `cmd-${n}` }));
const { state, element, walk, findById, mountTabs, handler, styleOf } = await import("./support/sidebar-kit.js");
const tabsMod = await import("../mods/herdsidian-tabs/main.js");

const repo = new URL("../", import.meta.url).pathname;
const NAMES = ["carbon", "carbon_light", "catppuccin", "catppuccin_light", "midnight", "midnight_light", "nord", "nord_light"];
const hasCall = (node, name, arg) => node.calls.some(([n, args]) => n === name && (arg === undefined || args[0] === arg));
const callsOf = (node, name) => node.calls.filter(([n]) => n === name).map(([, args]) => args);
const WIDTHS = { t1: 40, t2: 60, t3: 80, t4: 100 };
const ROOT_PROPS = ["p", "px", "py", "pt", "pb", "pl", "pr"];

beforeEach(() => {
  current = themeOf("carbon", { glass: true });
  win = { platform: "macos", titlebar: "none", fullscreen: false };
  state.layout = { id: "root", children: [] };
  state.runs = [];
  paneList = [];
});

// The toolbar with the third tab active; `fire` reports the tab widths and draws again.
function mount() {
  const spaces = [{ id: "s1", name: "alpha", active: true,
    tabs: ["t1", "t2", "t3", "t4"].map((id, n) => ({ id, index: n + 1, name: `name-${id}`, active: id === "t3" })) }];
  const m = mountTabs({ spaces });
  m.tab = (id) => findById(m.tree, `tab-${id}`);
  m.fire = (widths) => {
    for (const [id, width] of Object.entries(widths)) handler(m.tab(id), "on_size_change")({ width, height: 28 }, m.cx);
    return (m.tree = m.view.render(m.cx));
  };
  return m;
}

test("the row is the gutter's color with the glass on, in the 8 themes", () => {
  for (const name of NAMES) {
    current = themeOf(name, { glass: true });
    const { tree } = mount();
    assert.equal(styleOf(tree, "bg"), gutterColor(current), name);
  }
});

test("the row is the theme's chrome with the glass off, in the 8 themes", () => {
  for (const name of NAMES) {
    current = themeOf(name);
    const { tree } = mount();
    assert.equal(styleOf(tree, "bg"), current.chrome, name);
  }
});

test("the row has no sheen and no dot texture, glass on or off", () => {
  for (const glass of [true, false]) {
    current = themeOf("carbon", { glass });
    const { tree } = mount();
    assert.ok(tree.kids.every((kid) => kid && typeof kid === "object" && "kids" in kid), `glass ${glass}: every child is an element, none is the sheen`);
    assert.ok(!walk(tree).some((n) => n.kind === "svg" && /header-dots/.test(n.arg)), `glass ${glass}: no dot texture`);
  }
});

test("the toolbar no longer ships the dot texture or its offset helper", () => {
  assert.ok(!existsSync(`${repo}mods/herdsidian-tabs/header-dots.svg`));
  assert.equal(tabsMod.blockX, undefined);
});

test("no track behind the tabs: tab-bar has no fill and no padding; its ids keep their order", () => {
  const m = mount();
  m.fire(WIDTHS);
  const bar = findById(m.tree, "tab-bar");
  assert.ok(!hasCall(bar, "bg"), "no fill");
  for (const name of ROOT_PROPS) assert.ok(!hasCall(bar, name), `no ${name}`);
  const order = walk(m.tree).map((n) => n.nodeId).filter((id) => ["tab-bar", "tab-scroll", "tabs-active-pill", "tab-t1"].includes(id));
  assert.deepEqual(order, ["tab-bar", "tab-scroll", "tabs-active-pill", "tab-t1"]);
  assert.ok(walk(bar).includes(findById(m.tree, "tab-scroll")), "tab-scroll is inside tab-bar");
});

test("a tab is 28 px high with radius 8", () => {
  const m = mount();
  assert.equal(RADIUS.card, 8);
  for (const id of ["t1", "t3"]) {
    assert.equal(styleOf(m.tab(id), "h"), 28, id);
    assert.equal(styleOf(m.tab(id), "rounded"), RADIUS.card, id);
  }
});

test("the tabs are 4 px apart", () => {
  assert.equal(styleOf(findById(mount().tree, "tab-scroll"), "gap"), 4);
});

test("the sliding pill sits 4 px after the tabs before it, 28 px high with radius 8", () => {
  const m = mount();
  m.fire(WIDTHS);
  const pill = findById(m.tree, "tabs-active-pill");
  assert.ok(pill, "the pill is drawn");
  assert.equal(styleOf(pill, "left"), 40 + 4 + 60 + 4);
  assert.equal(styleOf(pill, "w"), 80);
  assert.equal(styleOf(pill, "h"), 28);
  assert.equal(styleOf(pill, "rounded"), RADIUS.card);
});

// gpui keeps one border_color per element, so the 1 px edge is the node's own border in k.line (the last
// border_color it sets) and the top highlight is a 1 px child of the node.
const isHighlight = (n, k) => (hasCall(n, "h", 1) && hasCall(n, "bg", k.highlight))
  || (callsOf(n, "border_t").some(([w]) => w === 1) && hasCall(n, "border_color", k.highlight));
const assertRaised = (node, t, k, label) => {
  assert.equal(styleOf(node, "bg"), t.raised, `${label}: raised`);
  assert.ok(callsOf(node, "border").some(([width]) => width === 1), `${label}: 1 px border`);
  assert.equal(styleOf(node, "border_color"), k.line, `${label}: the last border_color is the tokens line`);
  assert.ok(walk(node).some((n) => n !== node && isHighlight(n, k)), `${label}: a 1 px child draws the top highlight`);
};

test("the sliding pill is raised with a 1 px line edge and the top highlight", () => {
  const t = current, k = tokens(t), m = mount();
  m.fire(WIDTHS);
  assertRaised(findById(m.tree, "tabs-active-pill"), t, k, "pill");
});

test("with no pill yet the active tab draws the same raised surface itself", () => {
  const t = current, k = tokens(t), m = mount();
  assertRaised(m.tab("t3"), t, k, "active tab");
});

test("the active tab has foreground text in medium weight; the others are muted with no fill", () => {
  const t = current, m = mount();
  assert.equal(styleOf(m.tab("t3"), "text_color"), t.foreground);
  assert.ok(hasCall(m.tab("t3"), "font_medium"));
  for (const id of ["t1", "t2", "t4"]) {
    assert.equal(styleOf(m.tab(id), "text_color"), t.muted, id);
    assert.ok(!hasCall(m.tab(id), "font_medium"), id);
    assert.notEqual(styleOf(m.tab(id), "bg"), t.raised, id);
    assert.notEqual(styleOf(m.tab(id), "bg"), tokens(t).pill, id);
  }
});

test("a hovered tab other than the active one gets the pill fill; the active one has no hover", () => {
  const k = tokens(current), m = mount();
  const hover = handler(m.tab("t1"), "hover");
  assert.equal(typeof hover, "function");
  const style = element("div");
  hover(style);
  assert.equal(styleOf(style, "bg"), k.pill);
  assert.equal(handler(m.tab("t3"), "hover"), undefined);
});

test("the New tab button follows the last tab", () => {
  const m = mount();
  const ids = walk(m.tree).map((n) => n.nodeId);
  assert.ok(ids.indexOf("tab-new") > ids.indexOf("tab-t4"));
});

test("on macOS the sidebar toggle is the last thing in the row, with today's tooltip", () => {
  const { tree } = mount();
  assert.equal(tree.kids.at(-1).nodeId, "sidebar-toggle");
  assert.equal(callsOf(findById(tree, "sidebar-toggle"), "tooltip")[0][0], "Right sidebar");
});

test("on Windows and Linux the window buttons come after the sidebar toggle", () => {
  for (const platform of ["windows", "linux"]) {
    win = { platform, titlebar: "none", fullscreen: false, buttons: true, maximized: false };
    const { tree } = mount();
    const ids = walk(tree).map((n) => n.nodeId).filter((id) => ["tab-bar", "tab-new", "search", "sidebar-toggle", "minimize", "maximize", "close-window"].includes(id));
    assert.deepEqual(ids, ["tab-bar", "tab-new", "sidebar-toggle", "minimize", "maximize", "close-window"], platform);
  }
});

test("with the left sidebar hidden on macOS the tabs start after the traffic lights", () => {
  state.layout = { id: "root", traffic_lights: [16, 13], children: [{ id: "sidebar", hidden: true, size: { px: 248 } }] };
  assert.equal(styleOf(mount().tree, "pl"), 16 + 64);
  state.layout = { id: "root", traffic_lights: [16, 13], children: [{ id: "sidebar", size: { px: 248 } }] };
  assert.equal(styleOf(mount().tree, "pl"), 16);
});

test("the tab row keeps its wheel, and a double click on a tab renames it", () => {
  const m = mount();
  const wheel = handler(m.tree, "on_scroll_wheel");
  wheel({ delta: { y: 3 } });
  wheel({ delta: { y: -3 } });
  assert.deepEqual(state.runs.map(([name]) => name), ["tab.prev", "tab.next"]);
  state.runs = [];
  handler(m.tab("t2"), "on_mouse_down", "left")({ click_count: 2 }, m.cx);
  assert.deepEqual(state.runs, [["tab.rename", { id: "t2" }]]);
});

test("inside a tab: status mark, program icon 14 px, name, key, then the close button on the active tab only", () => {
  paneList = ["t1", "t3"].map((tab) => ({ tab, program: { name: "Agent", icon: "mods/test/agent.svg", tint: true, agent: true } }));
  const spaces = [{ id: "s1", name: "alpha", active: true,
    tabs: ["t1", "t3"].map((id, n) => ({ id, index: id === "t1" ? 1 : 3, name: `name-${id}`, active: id === "t3", status: "working" })) }];
  const m = mountTabs({ spaces });
  state.shared["herdsidian.settings"] = { keyHints: "always" };
  m.tree = m.view.render(m.cx);
  const k = tokens(current);
  const parts = (id) => findById(m.tree, `tab-${id}`).kids.filter((kid) => !isHighlight(kid, k));
  const text = (node) => walk(node).flatMap((n) => n.kids).filter((kid) => typeof kid === "string");
  for (const [id, key, closes] of [["t3", "⌘3", true], ["t1", "⌘1", false]]) {
    const kids = parts(id);
    assert.ok(kids[0] && walk(kids[0]).some((n) => n.arg === "mods/herdsidian-tabs/status/working.svg"), `${id}: the status mark first`);
    assert.ok(kids.slice(1).every((kid) => !walk(kid).some((n) => /\/status\//.test(String(n.arg)))), `${id}: no other kid holds a status svg`);
    assert.equal(kids[1]?.arg, "mods/test/agent.svg", `${id}: the program icon second`);
    assert.ok(hasCall(kids[1], "size", 14), `${id}: 14 px`);
    assert.deepEqual(text(kids[2]), [`name-${id}`], `${id}: the name`);
    assert.deepEqual(text(kids[3]), [key], `${id}: the key`);
    assert.equal(kids.at(-1).nodeId === `close-${id}`, closes, `${id}: close button`);
    assert.equal(kids.length, closes ? 5 : 4, `${id}: nothing else`);
  }
});
