// ADR-0022, U1 to U4, L1, L4, N2: the pure one-time migration of the person's layout file from the 1.12 shape.
// migrateLayout(text) changes a file only when it has the exact 1.12 shape, and then only the listed fields.
// The expected 1.13 tree is built here from the 1.12 fixture by the spec's field list, not read from the repo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { migrateLayout, isOldShape } from "../lib/layout-migrate.js";

const FIXTURE = readFileSync(new URL("./fixtures/layout-1.12.0.json", import.meta.url), "utf8");
const SHIPPED = new URL("../layouts/herdsidian.json", import.meta.url);
const SEARCH = { id: "sidebar-search", type: "block", content: { mod: "herdsidian-chrome", props: { search: true } }, size: { px: 38 } };

const text = (tree) => JSON.stringify(tree, null, 2) + "\n";
const old = () => JSON.parse(FIXTURE);

// The node with that id, and the node whose children hold it.
function find(node, id, parent = null) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return { node, parent };
  for (const child of node.children ?? []) {
    const hit = find(child, id, node);
    if (hit) return hit;
  }
  return null;
}
const node = (tree, id) => find(tree, id)?.node;

// The spec's field list (U1, P1, L4, L2), applied to a copy of a 1.12 tree.
function migrated(tree) {
  const next = structuredClone(tree);
  const status = find(next, "status");
  status.parent.children = status.parent.children.filter((c) => c.id !== "status");
  node(next, "brand").size = { px: 40 };
  node(next, "tabs").size = { px: 38 };
  const footer = node(next, "sidebar-footer");
  footer.size = { px: 44 };
  footer.content.mod = "herdsidian-status";
  node(next, "work-body").padding = [2, 4];
  if (Object.hasOwn(next, "traffic_lights")) next.traffic_lights = [16, 13];
  if (!node(next, "sidebar-search")) {
    const brand = find(next, "brand");
    brand.parent.children.splice(brand.parent.children.indexOf(brand.node) + 1, 0, structuredClone(SEARCH));
  }
  return next;
}

// Every leaf of a layout tree by a path of node ids: `#<id>.<key>…`, a node's children as its list of ids.
// Arrays that are not children (padding, traffic_lights, floating) are one leaf each.
function leaves(tree) {
  const out = {};
  const value = (v, path) => {
    if (v && typeof v === "object" && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) value(x, `${path}.${k}`);
    else out[path] = JSON.stringify(v);
  };
  const visit = (n, path) => {
    for (const [k, v] of Object.entries(n)) {
      if (k === "children" && Array.isArray(v)) {
        out[`${path}.children`] = JSON.stringify(v.map((c) => c.id));
        for (const c of v) visit(c, `#${c.id}`);
      } else value(v, `${path}.${k}`);
    }
  };
  visit(tree, "#root");
  return out;
}
function changedPaths(before, after) {
  const a = leaves(before), b = leaves(after);
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).sort();
}

// Every `padding` in the tree.
const paddings = (n, out = []) => {
  if (n && Object.hasOwn(n, "padding")) out.push(n.padding);
  for (const c of n?.children ?? []) paddings(c, out);
  return out;
};

// Variants of the 1.12 file a person can have.
function glassOff() {
  const tree = old();
  tree.background = "chrome";
  delete tree.colors;
  node(tree, "work-body").background = "chrome";
  return tree;
}
function gutterHex() {
  const tree = old();
  node(tree, "work-body").background = "#15191dd6";
  return tree;
}
function lightTheme() {
  const tree = old();
  tree.theme = "hs_nord_light";
  return tree;
}
function personEdited() {
  const tree = old();
  node(tree, "sidebar").size = { px: 320 };
  tree.theme = "hs_catppuccin";
  tree.ui_font = "Inter";
  tree.floating.push({ id: "my-float", content: { mod: "my-mod" }, edge: "bottom", align: "end" });
  node(tree, "spaces").size = { weight: 3 };
  node(tree, "spaces").min = 120;
  node(tree, "herdsidian").size = { px: 500 };
  node(tree, "herdsidian").hidden = false;
  node(tree, "main").content.pane.radius = 4;
  node(tree, "sidebar-footer").content.props = { footer: true, compact: true };
  tree.terminal_padding = [12, 8];
  tree.divider = { width: 2, color: "accent" };
  return tree;
}

test("the 1.12 file gives the 1.13 tree: status gone, 40/38/44 px, footer on herdsidian-status, padding [2, 4], lights [16, 13], Search after brand", () => {
  const out = migrateLayout(FIXTURE);
  assert.equal(out.changed, true);
  assert.deepEqual(JSON.parse(out.text), migrated(old()));
});

test("the output is written as JSON.stringify(tree, null, 2) plus a newline", () => {
  const out = migrateLayout(FIXTURE);
  assert.equal(out.text, text(JSON.parse(out.text)));
});

test("only the planned paths change, and nothing else", () => {
  const out = migrateLayout(FIXTURE);
  assert.deepEqual(changedPaths(old(), JSON.parse(out.text)), [
    "#brand.size.px",
    "#root.traffic_lights",
    "#sidebar-footer.content.mod",
    "#sidebar-footer.size.px",
    "#sidebar-search.content.mod",
    "#sidebar-search.content.props.search",
    "#sidebar-search.id",
    "#sidebar-search.size.px",
    "#sidebar-search.type",
    "#sidebar.children",
    "#status.content.mod",
    "#status.id",
    "#status.size.px",
    "#status.type",
    "#tabs.size.px",
    "#work-body.padding",
    "#work.children",
  ]);
  const after = JSON.parse(out.text);
  assert.deepEqual(node(after, "sidebar").children.map((c) => c.id), ["brand", "sidebar-search", "sidebar-lists", "sidebar-footer"]);
  assert.deepEqual(node(after, "work").children.map((c) => c.id), ["tabs", "work-body"]);
  assert.deepEqual(node(after, "sidebar-search"), SEARCH);
  assert.deepEqual(node(after, "sidebar-footer").content, { mod: "herdsidian-status", props: { footer: true } });
});

test("the shipped layouts/herdsidian.json is the migration of the 1.12 file, byte for byte (P2)", () => {
  const shipped = readFileSync(SHIPPED, "utf8");
  assert.deepEqual(JSON.parse(shipped), migrated(old()));
  assert.equal(migrateLayout(FIXTURE).text, shipped);
});

test("an already migrated file comes back as the same string, unchanged", () => {
  const done = text(migrated(old()));
  const out = migrateLayout(done);
  assert.equal(out.changed, false);
  assert.equal(out.text, done);
});

test("twice is the same as once", () => {
  for (const tree of [old(), glassOff(), gutterHex(), personEdited()]) {
    const once = migrateLayout(text(tree));
    const twice = migrateLayout(once.text);
    assert.equal(once.changed, true);
    assert.equal(twice.changed, false);
    assert.equal(twice.text, once.text);
  }
});

test("glass off: every glass field stays as the person has it", () => {
  const before = glassOff();
  const after = JSON.parse(migrateLayout(text(before)).text);
  assert.deepEqual(after, migrated(before));
  assert.equal(after.background, "chrome");
  assert.equal(Object.hasOwn(after, "colors"), false);
  assert.equal(node(after, "work-body").background, "chrome");
  assert.equal(after.window_blur, true);
  assert.equal(after.terminal_opacity, 0);
  assert.equal(node(after, "main").content.pane.background, "surface");
});

test("glass on: the gutter hex stays", () => {
  const before = gutterHex();
  const after = JSON.parse(migrateLayout(text(before)).text);
  assert.deepEqual(after, migrated(before));
  assert.equal(node(after, "work-body").background, "#15191dd6");
  assert.deepEqual(after.colors, { background: "#00000000" });
  assert.equal(after.background, "#00000000");
});

test("a light theme pick in the file stays", () => {
  const before = lightTheme();
  const after = JSON.parse(migrateLayout(text(before)).text);
  assert.deepEqual(after, migrated(before));
  assert.equal(after.theme, "hs_nord_light");
});

test("fields the person edited outside the listed ones stay", () => {
  const before = personEdited();
  const after = JSON.parse(migrateLayout(text(before)).text);
  assert.deepEqual(after, migrated(before));
  assert.deepEqual(node(after, "sidebar").size, { px: 320 });
  assert.equal(after.theme, "hs_catppuccin");
  assert.equal(after.ui_font, "Inter");
  assert.deepEqual(after.floating.map((f) => f.id), ["herdsidian-router", "my-float"]);
  assert.deepEqual(node(after, "spaces").size, { weight: 3 });
  assert.equal(node(after, "herdsidian").hidden, false);
  assert.deepEqual(node(after, "sidebar-footer").content, { mod: "herdsidian-status", props: { footer: true, compact: true } });
});

test("a person's own value in a listed field is overwritten (U1)", () => {
  const before = old();
  node(before, "brand").size = { px: 60 };
  node(before, "tabs").size = { px: 44 };
  node(before, "sidebar-footer").size = { px: 90 };
  before.traffic_lights = [20, 20];
  node(before, "work-body").padding = 6;
  const out = migrateLayout(text(before));
  assert.equal(out.changed, true);
  const after = JSON.parse(out.text);
  assert.deepEqual(node(after, "brand").size, { px: 40 });
  assert.deepEqual(node(after, "tabs").size, { px: 38 });
  assert.deepEqual(node(after, "sidebar-footer").size, { px: 44 });
  assert.deepEqual(after.traffic_lights, [16, 13]);
  assert.deepEqual(node(after, "work-body").padding, [2, 4]);
  assert.deepEqual(after, migrated(before));
});

test("traffic_lights is set only when the file has the key", () => {
  const before = old();
  delete before.traffic_lights;
  const after = JSON.parse(migrateLayout(text(before)).text);
  assert.equal(Object.hasOwn(after, "traffic_lights"), false);
  assert.deepEqual(after, migrated(before));
});

test("a sidebar-search node already in the file is kept as it is and not added twice", () => {
  const before = old();
  const own = { id: "sidebar-search", type: "block", content: { mod: "my-search" }, size: { px: 50 } };
  node(before, "sidebar").children.push(own);
  const after = JSON.parse(migrateLayout(text(before)).text);
  assert.deepEqual(after, migrated(before));
  assert.deepEqual(node(after, "sidebar").children.map((c) => c.id), ["brand", "sidebar-lists", "sidebar-footer", "sidebar-search"]);
  assert.deepEqual(node(after, "sidebar-search"), own);
});

test("never a 4-value padding, also when the file had one", () => {
  const four = old();
  node(four, "work-body").padding = [0, 4, 4, 4];
  for (const tree of [old(), glassOff(), personEdited(), four]) {
    const after = JSON.parse(migrateLayout(text(tree)).text);
    assert.deepEqual(node(after, "work-body").padding, [2, 4]);
    for (const p of paddings(after)) assert.ok(typeof p === "number" || (Array.isArray(p) && p.length === 2), `padding ${JSON.stringify(p)}`);
  }
});

// U3: a file that is not the exact 1.12 shape is left alone: same string, changed false.
const foreign = {
  "no status node": (t) => { const s = find(t, "status"); s.parent.children.splice(s.parent.children.indexOf(s.node), 1); },
  "no brand node": (t) => { const s = find(t, "brand"); s.parent.children.splice(s.parent.children.indexOf(s.node), 1); },
  "no sidebar-footer node": (t) => { const s = find(t, "sidebar-footer"); s.parent.children.splice(s.parent.children.indexOf(s.node), 1); },
  "no tabs node": (t) => { const s = find(t, "tabs"); s.parent.children.splice(s.parent.children.indexOf(s.node), 1); },
  "no work-body node": (t) => { const s = find(t, "work-body"); s.parent.children.splice(s.parent.children.indexOf(s.node), 1); },
  "status on another mod": (t) => { node(t, "status").content.mod = "workspace-status"; },
  "status not a block": (t) => { node(t, "status").type = "column"; node(t, "status").children = []; },
  "brand on another mod": (t) => { node(t, "brand").content.mod = "workspace-chrome"; },
  "sidebar-footer on another mod": (t) => { node(t, "sidebar-footer").content.mod = "workspace-chrome"; },
  "tabs on another mod": (t) => { node(t, "tabs").content.mod = "tabs"; },
  "sidebar-footer with no props": (t) => { delete node(t, "sidebar-footer").content.props; },
  "sidebar-footer with footer false": (t) => { node(t, "sidebar-footer").content.props.footer = false; },
  "sidebar-footer with footer 1": (t) => { node(t, "sidebar-footer").content.props.footer = 1; },
  "brand with the footer prop": (t) => { node(t, "brand").content.props = { footer: true }; },
  "status twice": (t) => { const s = find(t, "status"); s.parent.children.push(structuredClone(s.node)); },
  "brand twice": (t) => { const s = find(t, "brand"); s.parent.children.push(structuredClone(s.node)); },
  "sidebar-footer twice": (t) => { const s = find(t, "sidebar-footer"); s.parent.children.unshift(structuredClone(s.node)); },
  "tabs twice": (t) => { const s = find(t, "tabs"); s.parent.children.push(structuredClone(s.node)); },
  "work-body twice": (t) => { const s = find(t, "work-body"); s.parent.children.push(structuredClone(s.node)); },
};
for (const [name, change] of Object.entries(foreign)) {
  test(`a file that is not the 1.12 shape is left alone: ${name}`, () => {
    const tree = old();
    change(tree);
    const input = text(tree);
    const out = migrateLayout(input);
    assert.equal(out.changed, false);
    assert.equal(out.text, input);
  });
}

test("bad input comes back as it is, unchanged, with no throw", () => {
  for (const input of [null, undefined, "", "{", "[]", "42", "null", "{}", "\"text\""]) {
    let out;
    assert.doesNotThrow(() => { out = migrateLayout(input); }, `input ${JSON.stringify(input)}`);
    assert.equal(out.changed, false, `input ${JSON.stringify(input)}`);
    assert.equal(out.text, input, `input ${JSON.stringify(input)}`);
  }
});

test("migrateLayout is pure: the same input gives the same output", () => {
  const a = migrateLayout(FIXTURE), b = migrateLayout(FIXTURE);
  assert.deepEqual(a, b);
});

test("isOldShape: true for the 1.12 tree and for any tree with a status block on herdsidian-status", () => {
  assert.equal(isOldShape(old()), true);
  assert.equal(isOldShape({ id: "root", children: [{ id: "status", type: "block", content: { mod: "herdsidian-status" } }] }), true);
  const deep = { id: "root", children: [{ id: "a", type: "row", children: [{ id: "b", type: "column", children: [{ id: "status", type: "block", content: { mod: "herdsidian-status" } }] }] }] };
  assert.equal(isOldShape(deep), true);
});

test("isOldShape: false for a migrated tree, other status nodes, and no tree", () => {
  assert.equal(isOldShape(migrated(old())), false);
  const otherMod = old();
  node(otherMod, "status").content.mod = "workspace-status";
  assert.equal(isOldShape(otherMod), false);
  const notBlock = old();
  node(notBlock, "status").type = "column";
  assert.equal(isOldShape(notBlock), false);
  assert.equal(isOldShape({ id: "root", children: [{ id: "sidebar-footer", type: "block", content: { mod: "herdsidian-status" } }] }), false);
  for (const tree of [{}, null, undefined, [], "status", 42]) assert.equal(isOldShape(tree), false, JSON.stringify(tree));
});

test("isOldShape does not change the tree it reads", () => {
  const tree = old();
  const copy = structuredClone(tree);
  isOldShape(tree);
  assert.deepEqual(tree, copy);
});
