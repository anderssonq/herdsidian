// Herdsidian 1.13.0, Search in the sidebar brand row (F1, F2, Q8 variant A): `herdsidian-chrome` with no props draws the
// brand row: the traffic-light inset, a filled Search field `sidebar-search`, then the sidebar toggle. No logo, no name.
// props { search: true } (an old layout with the block) and { footer: true } draw nothing. The rail's Search button
// lives in guide-spaces (spaces-branch.test.js).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, element, fakeCx, walk } from "./support/mod-stubs.js";
import { themeOf } from "./support/themes.js";
import { tokens, RADIUS } from "../lib/tokens.js";

const stubs = globalThis.__herdsidianStubs;
const THEME = themeOf("carbon");
stubs["gpui-kit"].image = (path) => element("image", path);
stubs.herdr.theme = () => THEME;

const { default: Chrome } = await import("../mods/herdsidian-chrome/main.js");

const RAIL = { id: "root", children: [{ id: "sidebar", size: { px: 44 } }] };
const SEARCH_ICON = "mods/workspace-chrome/search.svg";
const BOUND = [{ section: "global", action: "mod.open:herdsidian", keys: "cmd-k" }];
const call = (node, name) => node?.calls.find(([n]) => n === name)?.[1];
const calls = (node, name) => node.calls.filter(([n]) => n === name).map(([, a]) => a);
const byId = (tree, id) => walk(tree).find((n) => call(n, "id")?.[0] === id) ?? null;
const texts = (node) => walk(node).flatMap((n) => n.kids.filter((c) => typeof c === "string"));
const hints = (keyHints) => { state.shared["herdsidian.settings"] = { keyHints }; };
const render = (props) => { state.props = props; return new Chrome().render({}); };
const need = (tree, id) => { const node = byId(tree, id); assert.ok(node, `${id} is drawn`); return node; };
const downOf = (node) => calls(node, "on_mouse_down").at(-1)?.at(-1);

beforeEach(() => {
  state.shared = {}; state.runs = []; state.keys = BOUND; state.props = {};
  state.layout = { id: "root", children: [] };
});

// F1: the field

test("F1: the brand row has a filled Search field: 26 px high, radius 8, pill fill, search icon 14, the word Search", () => {
  const field = need(render({}), "sidebar-search");
  assert.deepEqual(call(field, "h"), [26]);
  assert.deepEqual(call(field, "rounded"), [RADIUS.card]);
  assert.deepEqual(call(field, "bg"), [tokens(THEME).pill]);
  const icon = walk(field).find((n) => n.kind === "svg" && n.arg === SEARCH_ICON);
  assert.ok(icon, "the search icon");
  assert.deepEqual(call(icon, "size"), [14]);
  assert.ok(texts(field).includes("Search"));
});

test("F1: the field fills the row (flex 1, min_w 0) and truncates", () => {
  const field = need(render({}), "sidebar-search");
  assert.ok(call(field, "flex_1"), "flex_1");
  assert.deepEqual(call(field, "min_w"), [0]);
  assert.ok(walk(field).some((n) => call(n, "truncate")), "truncates");
});

test("F1: the row is the inset for the traffic lights, the field, then the sidebar toggle; no logo, no name", () => {
  const tree = render({});
  assert.deepEqual(call(tree, "pl"), [84], "the macOS traffic-light inset, as today");
  const all = walk(tree);
  const field = all.indexOf(need(tree, "sidebar-search")), toggle = all.indexOf(need(tree, "sidebar-toggle"));
  assert.ok(field < toggle, "the field comes before the toggle");
  assert.ok(!all.some((n) => n.kind === "image"), "no logo");
  assert.ok(!texts(tree).includes("Herdsidian"), "no name");
});

test("F1: the key cap shows only when Key hints is Always, from keys()", () => {
  hints("always");
  assert.ok(texts(need(render({}), "sidebar-search")).includes("⌘K"));
  state.keys = [{ section: "global", action: "mod.open:herdsidian", keys: "cmd-alt-p" }];
  assert.ok(texts(need(render({}), "sidebar-search")).includes("⌥⌘P"), "the key comes from keys()");
  state.shared.layout = "herdsidian";
  state.keys = [{ section: "global", action: "mod.open:herdsidian", keys: "cmd-k" }, { section: "layout:herdsidian", action: "mod.open:herdsidian", keys: "ctrl-p" }];
  assert.ok(texts(need(render({}), "sidebar-search")).includes("⌃P"), "a layout binding wins");
  state.shared.layout = undefined;
  for (const mode of ["modifier", "off"]) {
    hints(mode);
    state.keys = BOUND;
    assert.ok(!texts(need(render({}), "sidebar-search")).includes("⌘K"), `no key for ${mode}`);
  }
});

test("F1: with no binding the field shows no key cap even when Key hints is Always", () => {
  hints("always");
  state.keys = {};
  assert.deepEqual(texts(need(render({}), "sidebar-search")), ["Search"]);
});

test("F1: a click runs the palette and stops the press (the block is a window drag)", () => {
  const field = need(render({}), "sidebar-search");
  let stops = 0;
  const cx = { ...fakeCx(), stop_propagation() { stops++; } };
  field.onClick({}, cx);
  assert.deepEqual(state.runs, [["mod.open", { name: "herdsidian" }]]);
  assert.ok(stops > 0, "the click stops its propagation");
  assert.equal(typeof downOf(field), "function", "the press is handled");
  const before = stops;
  downOf(field)({}, cx);
  assert.equal(stops, before + 1, "the press stops its propagation");
});

test("F1: the field has a hover state, and 6 px separate it from the toggle", () => {
  const tree = render({});
  const field = need(tree, "sidebar-search");
  assert.ok(call(field, "hover"), "the field has a hover style");
  const toggle = need(tree, "sidebar-toggle");
  const row = tree;
  assert.ok(call(row, "gap")?.[0] === 6 || call(toggle, "ml")?.[0] === 6 || call(field, "mr")?.[0] === 6, "gap(6) on the row, ml(6) on the toggle or mr(6) on the field");
});

// The brand block

test("L3: the brand block keeps the dot texture, 40 px high", () => {
  const dots = walk(render({})).find((n) => n.kind === "svg" && n.arg === "mods/herdsidian-chrome/header-dots.svg");
  assert.ok(dots, "header-dots.svg");
  assert.deepEqual(call(dots, "h"), [40]);
});

test("F2: on the rail the brand has no Search (the lights only)", () => {
  state.layout = RAIL;
  const tree = render({});
  assert.equal(byId(tree, "sidebar-search"), null);
  assert.ok(!texts(tree).includes("Search"));
  assert.ok(!walk(tree).some((n) => /^Search/.test(String(call(n, "tooltip")?.[0]))), "no Search button");
  assert.ok(!walk(tree).some((n) => n.kind === "svg" && n.arg === SEARCH_ICON));
});

// Old layouts and the footer

test("Q8: props search is no longer a mode: an old layout's Search block draws nothing", () => {
  const tree = render({ search: true });
  assert.equal(walk(tree).length, 1, "one empty node");
  assert.deepEqual(texts(tree), []);
  assert.equal(byId(tree, "sidebar-search"), null);
});

test("U5: with props footer the block draws nothing", () => {
  const tree = render({ footer: true });
  assert.equal(walk(tree).length, 1, "one empty node");
  assert.deepEqual(texts(tree), []);
  for (const id of ["settings", "machine", "sidebar-search", "sidebar-toggle"]) assert.equal(byId(tree, id), null, id);
});

test("U5: with props footer the rail draws nothing either", () => {
  state.layout = RAIL;
  const tree = render({ footer: true });
  assert.equal(walk(tree).length, 1);
  assert.deepEqual(texts(tree), []);
});
