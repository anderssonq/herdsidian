// Herdsidian 1.13.0, the left sidebar's Search row (F1, F2) and the brand block's new header height (L2, L3).
// `herdsidian-chrome` with props { search: true } draws the Search row (its own layout block under the brand);
// with props { footer: true } it draws nothing (the footer moved to herdsidian-status, U5).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, element, walk } from "./support/mod-stubs.js";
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
const byId = (tree, id) => walk(tree).find((n) => call(n, "id")?.[0] === id) ?? null;
const texts = (node) => walk(node).flatMap((n) => n.kids.filter((c) => typeof c === "string"));
const hints = (keyHints) => { state.shared["herdsidian.settings"] = { keyHints }; };
const render = (props) => { state.props = props; return new Chrome().render({}); };
const tipped = (tree) => { const node = walk(tree).find((n) => /^Search/.test(String(call(n, "tooltip")?.[0]))); assert.ok(node, "a node with the tooltip Search"); return node; };
const sized = (node, px) => call(node, "size")?.[0] === px || (call(node, "w")?.[0] === px && call(node, "h")?.[0] === px);

beforeEach(() => {
  state.shared = {}; state.runs = []; state.keys = BOUND; state.props = {};
  state.layout = { id: "root", children: [] };
});

// F1: the row

test("F1: the row is 30 px high, radius 8, on the pill fill, with the search icon and the word Search", () => {
  const tree = render({ search: true });
  const row = byId(tree, "sidebar-search");
  assert.ok(row, "sidebar-search is drawn");
  assert.deepEqual(call(row, "h"), [30]);
  assert.deepEqual(call(row, "rounded"), [RADIUS.card]);
  assert.deepEqual(call(row, "bg"), [tokens(THEME).pill]);
  const icon = walk(row).find((n) => n.kind === "svg" && n.arg === SEARCH_ICON);
  assert.ok(icon, "the search icon");
  assert.deepEqual(call(icon, "size"), [14]);
  assert.ok(texts(row).includes("Search"));
});

test("F1: the block sits on the sidebar sheet with 8 px at the sides", () => {
  const tree = render({ search: true });
  assert.deepEqual(call(tree, "bg"), [tokens(THEME).glass]);
  assert.deepEqual(call(tree, "px"), [8]);
});

test("F1: the bound key shows only when Key hints is Always", () => {
  hints("always");
  assert.ok(texts(byId(render({ search: true }), "sidebar-search")).includes("⌘K"));
  state.keys = [{ section: "global", action: "mod.open:herdsidian", keys: "cmd-alt-p" }];
  assert.ok(texts(byId(render({ search: true }), "sidebar-search")).includes("⌥⌘P"), "the key comes from keys()");
  for (const mode of ["modifier", "off"]) {
    hints(mode);
    state.keys = BOUND;
    assert.ok(!texts(byId(render({ search: true }), "sidebar-search")).includes("⌘K"), `no key for ${mode}`);
  }
});

test("F1: with no binding the row shows no key cap even when Key hints is Always", () => {
  hints("always");
  state.keys = {};
  const words = texts(byId(render({ search: true }), "sidebar-search"));
  assert.deepEqual(words, ["Search"]);
});

test("F1: a click runs the palette", () => {
  const row = byId(render({ search: true }), "sidebar-search");
  assert.ok(row, "sidebar-search is drawn");
  row.onClick({}, { stop_propagation() {} });
  assert.deepEqual(state.runs, [["mod.open", { name: "herdsidian" }]]);
});

test("F1: the Search block draws no brand, no sheen texture and no footer row", () => {
  const tree = render({ search: true });
  assert.ok(!texts(tree).includes("Herdsidian"));
  assert.ok(!walk(tree).some((n) => n.kind === "svg" && /header-dots/.test(n.arg)));
  assert.equal(byId(tree, "settings"), null);
  assert.equal(byId(tree, "sidebar-toggle"), null);
});

test("F1: the brand block has no Search row", () => {
  assert.equal(byId(render({}), "sidebar-search"), null);
});

// F2: the rail

test("F2: on the rail Search is one 28 px icon button with the tooltip Search and the key", () => {
  state.layout = RAIL;
  const tree = render({ search: true });
  const button = tipped(tree);
  assert.ok(sized(button, 28), "28 px");
  assert.ok(walk(button).some((n) => n.kind === "svg" && n.arg === SEARCH_ICON), "the search icon");
  assert.ok(!texts(button).includes("Search"), "icon only");
  assert.match(call(button, "tooltip")[0], /^Search\s+(·\s*)?⌘K$/);
  assert.ok(!walk(tree).some((n) => call(n, "h")?.[0] === 30), "not the 30 px row");
});

test("F2: the rail tooltip names the key for Always and On hover, and only Search for Off", () => {
  state.layout = RAIL;
  for (const mode of ["always", "modifier"]) {
    hints(mode);
    assert.match(call(tipped(render({ search: true })), "tooltip")[0], /⌘K/, mode);
  }
  hints("off");
  assert.deepEqual(call(tipped(render({ search: true })), "tooltip"), ["Search"]);
});

test("F2: a click on the rail button runs the palette", () => {
  state.layout = RAIL;
  const button = tipped(render({ search: true }));
  button.onClick({}, { stop_propagation() {} });
  assert.deepEqual(state.runs, [["mod.open", { name: "herdsidian" }]]);
});

// The brand block and the footer

test("L3: the brand block keeps the dot texture, now 40 px high, and the name and toggle", () => {
  const tree = render({});
  const dots = walk(tree).find((n) => n.kind === "svg" && n.arg === "mods/herdsidian-chrome/header-dots.svg");
  assert.ok(dots, "header-dots.svg");
  assert.deepEqual(call(dots, "h"), [40]);
  assert.ok(texts(tree).includes("Herdsidian"));
  assert.ok(byId(tree, "sidebar-toggle"));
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
