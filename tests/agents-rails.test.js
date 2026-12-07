// Herdsidian 1.13.0, Agents division (D1 to D6, S2, S3, Q9 variant B): the status sections of the Priority view have no
// title row; the 2 px rail in the status color of the row's RANK is a button (`rail-sec-N`, 6 px hit area, widens to
// 4 px on hover, tooltip and label "Fold <status>") that folds its section; folded, the section is one line: the rail
// plus a button `open-sec-N` "<status> · <count> ▸" that opens it. Pinned, Grouped by space and Archived keep their
// title and fold and get a rail per run of rows with one rank; the collapsed rail has no headers and no rails.
//
// What this file assumes of the build (the plan names these, the markup is the coder's):
// - a rail is a node with `w(2)` and a `bg(color)`, whose parent holds the rows of the run (sub-agent rows too);
//   the rail has no fixed pixel height (it fills the run);
// - color = statusColor(t, <status of the run's rank>, "sidebar").color from mods/guide-agents/tokens.js;
// - a status mark is the svg of mods/guide-agents/status/<status>.svg (blocked also has blocked-mark.svg), inside
//   an element sized to the mark; working turns with spin(900).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, fakeCx, element, walk } from "./support/mod-stubs.js";
import { themeOf } from "./support/themes.js";

const stubs = globalThis.__herdsidianStubs;
const THEME = themeOf("carbon");
let AGENTS = [], TERMINALS = [];
stubs.herdr.spaces = () => [{ id: "a", name: "alpha", folder: "/r/a", tabs: [], status: "idle" }];
stubs.herdr.panes = () => [];
stubs.herdr.machines = () => [{ name: null, layout: "ready" }];
stubs.herdr.terminals = () => TERMINALS;
stubs.herdr.agents = () => AGENTS;
let SHOWN = null;
stubs.herdr.focused = () => (SHOWN ? { agent: SHOWN } : null);
stubs.herdr.setAgentOrder = () => {};
stubs.herdr.theme = () => THEME;

const { default: Agents } = await import("../mods/guide-agents/main.js");
const rails = await import("../mods/guide-agents/rails.js").catch(() => null);
const tokensMod = await import("../mods/guide-agents/tokens.js");

const KEY = "herdsidian.archived";
const RAIL = { id: "root", children: [{ id: "sidebar", size: { px: 44 } }] };
const MARKS = "mods/guide-agents/status/";
const call = (node, name) => node?.calls.find(([n]) => n === name)?.[1];
const byId = (tree, id) => walk(tree).find((n) => call(n, "id")?.[0] === id) ?? null;
const ids = (tree) => walk(tree).map((n) => call(n, "id")?.[0]).filter(Boolean);
const texts = (node) => walk(node).flatMap((n) => n.kids.filter((c) => typeof c === "string"));
const agent = (address, seq, status, over = {}) => ({ address, pane: `p-${address}`, status, seq, space: "a", space_name: "alpha", tab: "x", program: { key: "claude", name: "claude" }, focused: false, ...over });
const sub = (address, parent, status) => ({ address, parent, state: "live", name: "helper", status, program: { key: "claude", name: "claude" } });
const recipe = (status, surface = "sidebar") => {
  assert.equal(typeof tokensMod.statusColor, "function", "mods/guide-agents/tokens.js exports statusColor (D5)");
  return tokensMod.statusColor(THEME, status, surface);
};
const colorOf = (status, surface) => recipe(status, surface).color;

beforeEach(() => {
  state.shared = { "herdsidian.settings": { contextInSidebar: false } };
  state.runs = []; state.commands = []; state.layout = { id: "root", children: [] };
  localStorage.removeItem("pins"); localStorage.removeItem("changed");
  AGENTS = []; TERMINALS = []; SHOWN = null;
});

function mount() {
  const view = new Agents(), cx = fakeCx();
  view.init({}, cx);
  return { view, cx, tree: () => view.render(cx) };
}

// The rails: each is a 2 px wide filled node; its run is what its parent holds.
const isBar = (n) => call(n, "w")?.[0] === 2 && Boolean(call(n, "bg"));
const ROW = /^(ag-t\d+|sub-t\d+(\.\d+)*)$/;
const rowsIn = (node) => walk(node).map((n) => call(n, "id")?.[0]).filter((id) => ROW.test(id ?? ""));
const parentOf = (tree, node) => walk(tree).find((n) => n.kids.includes(node)) ?? null;
// The rail of a Priority section is a button (id rail-sec-N) that holds the bar; its run is what the button's parent holds.
const railRoot = (tree, bar) => chain(tree, bar).find((n) => /^rail-sec-\d$/.test(call(n, "id")?.[0] ?? "")) ?? bar;
const allRuns = (tree) => walk(tree).filter(isBar).map((bar) => ({ bar, root: railRoot(tree, bar), color: call(bar, "bg")[0], rows: rowsIn(parentOf(tree, railRoot(tree, bar))) }));
const runs = (tree) => allRuns(tree).filter((r) => r.rows.length > 0);
const runOf = (tree, rowId) => runs(tree).find((r) => r.rows.includes(rowId));

// Two rows are 8 px apart when the nearest common parent has gap 8, or the second one's holder has mt/pt 8, or the
// first one's holder has mb/pb 8, or an 8 px spacer sits between the two holders.
const chain = (tree, node) => { const up = [node]; for (let p = parentOf(tree, up.at(-1)); p; p = parentOf(tree, p)) up.push(p); return up; };
function apart8(tree, aId, bId) {
  const [ca, cb] = [chain(tree, byId(tree, aId)), chain(tree, byId(tree, bId))];
  const p = ca.find((n) => cb.includes(n));
  const a = ca[ca.indexOf(p) - 1], b = cb[cb.indexOf(p) - 1];
  const eight = (node, ...names) => names.some((name) => call(node, name)?.[0] === 8);
  const spacer = p.kids.slice(p.kids.indexOf(a) + 1, p.kids.indexOf(b)).some((n) => n?.calls && (call(n, "h")?.[0] === 8 || eight(n, "mt", "pt")));
  return eight(p, "gap") || eight(b, "mt", "pt") || eight(a, "mb", "pb") || spacer;
}

const markPath = (status) => `${MARKS}${status}.svg`;
// An element of `size` px that holds the mark svg of `status`.
const hasMark = (node, status, size) => walk(node).some((n) => call(n, "size")?.[0] === size && walk(n).some((m) => m.kind === "svg" && m.arg === markPath(status)));
const anyMark = (node) => walk(node).some((n) => n.kind === "svg" && String(n.arg).startsWith(MARKS));
const svgOf = (node, status) => walk(node).find((n) => n.kind === "svg" && n.arg === markPath(status));
const roundDots = (node) => walk(node).filter((n) => call(n, "rounded_full") && Number(call(n, "size")?.[0]) <= 8);
const sorted = (list) => [...list].sort();
// The color that tints a mark's svg: its own text_color, else the nearest holder's, up to `root`.
function tintOf(tree, root, status) {
  const svgNode = svgOf(root, status);
  assert.ok(svgNode, `the ${status} mark svg is drawn`);
  for (const node of chain(tree, svgNode)) {
    if (call(node, "text_color")) return call(node, "text_color")[0];
    if (node === root) break;
  }
  return undefined;
}

const FOUR = () => [agent("t1", 4, "blocked"), agent("t2", 3, "done"), agent("t3", 2, "working"), agent("t4", 1, "idle")];

// railRuns (pure)

test("railRuns gives no run for no member", () => {
  assert.ok(rails, "mods/guide-agents/rails.js exists and exports railRuns (missing)");
  assert.deepEqual(rails.railRuns([], () => 1), []);
});

test("railRuns joins neighbours of one rank into one run, in order", () => {
  assert.ok(rails, "mods/guide-agents/rails.js exists (missing)");
  const [a, b, c] = [{ n: "a", r: 2 }, { n: "b", r: 2 }, { n: "c", r: 2 }];
  const out = rails.railRuns([a, b, c], (m) => m.r);
  assert.equal(out.length, 1);
  assert.equal(out[0].rank, 2);
  assert.deepEqual(out[0].members, [a, b, c]);
  assert.equal(out[0].members[0], a, "the members are the same objects, not copies");
});

test("railRuns starts a new run at each rank change and never merges a rank that comes back", () => {
  assert.ok(rails, "mods/guide-agents/rails.js exists (missing)");
  const m = [{ n: 1, r: 4 }, { n: 2, r: 4 }, { n: 3, r: 1 }, { n: 4, r: 4 }, { n: 5, r: 3 }, { n: 6, r: 3 }];
  const out = rails.railRuns(m, (x) => x.r);
  assert.deepEqual(out.map((r) => r.rank), [4, 1, 4, 3]);
  assert.deepEqual(out.map((r) => r.members.map((x) => x.n)), [[1, 2], [3], [4], [5, 6]]);
});

test("railRuns keeps rank 0 as its own rank and does not touch its input", () => {
  assert.ok(rails, "mods/guide-agents/rails.js exists (missing)");
  const m = Object.freeze([Object.freeze({ r: 0 }), Object.freeze({ r: 0 }), Object.freeze({ r: 1 })]);
  const out = rails.railRuns(m, (x) => x.r);
  assert.deepEqual(out.map((r) => [r.rank, r.members.length]), [[0, 2], [1, 1]]);
  assert.equal(m.length, 3);
});

test("RANK_STATUS names the status of each rank, rank 0 is unknown", () => {
  assert.ok(rails, "mods/guide-agents/rails.js exists (missing)");
  assert.deepEqual(rails.RANK_STATUS, { 0: "unknown", 1: "idle", 2: "working", 3: "done", 4: "blocked" });
});

// Priority view

const NAMES = { 4: "Needs you", 3: "Done", 2: "Working", 1: "Idle" };
const hasSvg = (node, name) => walk(node).some((n) => n.kind === "svg" && n.arg === `mods/workspace-chrome/${name}.svg`);

test("D1: the Priority sections have no title row", () => {
  AGENTS = FOUR();
  const tree = mount().tree();
  const list = byId(tree, "ag-list");
  assert.ok(list, "the list is drawn");
  assert.deepEqual(ids(tree).filter((id) => ROW.test(id)), ["ag-t1", "ag-t2", "ag-t3", "ag-t4"], "every agent is still listed");
  assert.deepEqual(ids(list).filter((id) => /^sec-\d$/.test(id)), [], "no section header row");
  assert.equal(walk(list).filter((n) => [22, 30].includes(call(n, "h")?.[0])).length, 0, "no title-row height");
  assert.equal(walk(list).filter((n) => n.kind === "svg" && /chevron/.test(n.arg)).length, 0, "no chevron while open");
});

test("Q9: the rail of each section is a 6 px button that widens to 4 px on hover, with the tooltip and label Fold <status>", () => {
  AGENTS = FOUR();
  const tree = mount().tree();
  for (const [rank, status] of [[4, "blocked"], [3, "done"], [2, "working"], [1, "idle"]]) {
    const button = byId(tree, `rail-sec-${rank}`);
    assert.ok(button, `rail-sec-${rank} is drawn`);
    assert.equal(typeof button.onClick, "function", "a click handler");
    assert.ok(call(button, "cursor_pointer"), "a button");
    assert.deepEqual(call(button, "w"), [6], "6 px hit area");
    const bar = walk(button).find(isBar);
    assert.ok(bar, "the visible 2 px rail is inside it");
    assert.deepEqual(call(bar, "bg"), [colorOf(status)], "status color");
    assert.deepEqual(call(button, "tooltip"), [`Fold ${NAMES[rank]}`]);
    assert.deepEqual(call(button, "accessibility_label"), [`Fold ${NAMES[rank]}`]);
    const widens = walk(button).some((n) => { const h = call(n, "hover"); if (!h) return false; const el = element("div"); h[0](el); return call(el, "w")?.[0] === 4; });
    assert.ok(widens, "a hover state sets the rail to 4 px");
  }
});

test("Q9: the rail button's tooltip and label say Open <status> when the section is folded; the button itself has a hover style", () => {
  AGENTS = FOUR();
  const m = mount();
  const open = byId(m.tree(), "rail-sec-2");
  assert.ok(open, "rail-sec-2 is drawn");
  assert.ok(call(open, "hover"), "the 6 px button has its own hover style, not only the inner bar");
  m.view.folded.add("sec-2");
  const folded = byId(m.tree(), "rail-sec-2");
  assert.ok(folded, "the rail stays beside the folded line");
  assert.deepEqual(call(folded, "tooltip"), ["Open Working"]);
  assert.deepEqual(call(folded, "accessibility_label"), ["Open Working"]);
  assert.deepEqual(call(open, "tooltip"), ["Fold Working"]);
});

test("Q9: a click on the rail folds the section to one line, and the line's button opens it again (same fold store)", () => {
  AGENTS = [agent("t1", 4, "blocked"), agent("t2", 3, "working"), agent("t3", 2, "working"), agent("t4", 1, "idle")];
  const m = mount();
  byId(m.tree(), "rail-sec-2").onClick({}, m.cx);
  const folded = m.tree();
  assert.ok(m.view.folded.has("sec-2"), "the Set that Pinned and the space groups use");
  assert.deepEqual(ids(folded).filter((id) => ROW.test(id)), ["ag-t1", "ag-t4"], "the rows are hidden");
  const line = byId(folded, "open-sec-2");
  assert.ok(line, "open-sec-2, the one-line button, is drawn");
  assert.ok(texts(line).some((s) => s.startsWith("Working · 2")), "Working · 2");
  assert.ok(texts(line).some((s) => s.includes("▸")) || hasSvg(line, "chevron-right"), "a ▸");
  assert.ok(byId(folded, "rail-sec-2"), "the rail stays beside the line");
  assert.deepEqual(allRuns(folded).filter((r) => r.rows.length).map((r) => r.rows), [["ag-t1"], ["ag-t4"]]);
  line.onClick({}, m.cx);
  const open = m.tree();
  assert.ok(!m.view.folded.has("sec-2"));
  assert.equal(byId(open, "open-sec-2"), null);
  assert.deepEqual(runs(open).map((r) => r.rows), [["ag-t1"], ["ag-t2", "ag-t3"], ["ag-t4"]]);
});

test("Q9: folding one section leaves the others open; the sections stay 8 px apart", () => {
  AGENTS = FOUR();
  const m = mount();
  byId(m.tree(), "rail-sec-3").onClick({}, m.cx);
  const tree = m.tree();
  assert.deepEqual(ids(tree).filter((id) => ROW.test(id)), ["ag-t1", "ag-t3", "ag-t4"]);
  assert.ok(apart8(tree, "ag-t1", "rail-sec-3"), "Needs you to the folded Done line");
  assert.ok(apart8(tree, "rail-sec-3", "rail-sec-2"), "the folded Done line to Working");
});

test("D1: one 2 px rail per status section, around its rows, in the color of its status", () => {
  AGENTS = [agent("t1", 5, "blocked"), agent("t2", 4, "blocked"), agent("t3", 3, "working"), agent("t4", 2, "working"), agent("t5", 1, "idle")];
  const found = runs(mount().tree());
  assert.equal(found.length, 3, "three sections, three rails");
  assert.deepEqual(found.map((r) => r.rows), [["ag-t1", "ag-t2"], ["ag-t3", "ag-t4"], ["ag-t5"]]);
  assert.deepEqual(found.map((r) => r.color), [colorOf("blocked"), colorOf("working"), colorOf("idle")]);
});

test("D1: Needs you, Done, Working and Idle each get their own color", () => {
  AGENTS = FOUR();
  const found = runs(mount().tree());
  assert.deepEqual(found.map((r) => r.rows), [["ag-t1"], ["ag-t2"], ["ag-t3"], ["ag-t4"]]);
  assert.deepEqual(found.map((r) => r.color), ["blocked", "done", "working", "idle"].map((s) => colorOf(s)));
  assert.equal(new Set(found.map((r) => r.color)).size, 4);
});

test("D1: the rail fills the run, so it has no fixed pixel height", () => {
  AGENTS = FOUR();
  const found = runs(mount().tree());
  assert.ok(found.length > 0, "there are rails");
  for (const { bar } of found) assert.notEqual(typeof call(bar, "h")?.[0], "number");
});

test("D1: the rail stretches to the height of its run (h_flex centers its children, so each level must opt out)", () => {
  AGENTS = [agent("t1", 3, "blocked"), agent("t2", 2, "blocked"), agent("t3", 1, "idle")];
  const tree = mount().tree();
  const found = allRuns(tree);
  assert.ok(found.length > 0, "there are rails");
  const stretches = (n) => Boolean(call(n, "self_stretch") || call(n, "h_full") || call(parentOf(tree, n), "items_stretch"));
  for (const { bar, root } of found) {
    for (const level of chain(tree, bar).slice(0, chain(tree, bar).indexOf(root) + 1)) {
      assert.ok(stretches(level), "the bar and its button have self_stretch or h_full, or their container has items_stretch");
    }
    assert.notEqual(typeof call(root, "h")?.[0], "number", "no fixed height");
  }
});

test("D1: the sections are 8 px apart, and the rows of one section are not", () => {
  AGENTS = [agent("t1", 6, "blocked"), agent("t2", 5, "blocked"), agent("t3", 4, "done"), agent("t4", 3, "working"), agent("t5", 2, "working"), agent("t6", 1, "idle")];
  const tree = mount().tree();
  assert.ok(runs(tree).length === 4, "four sections are drawn");
  assert.ok(apart8(tree, "ag-t2", "ag-t3"), "Needs you to Done");
  assert.ok(apart8(tree, "ag-t3", "ag-t4"), "Done to Working");
  assert.ok(apart8(tree, "ag-t5", "ag-t6"), "Working to Idle");
  assert.ok(!apart8(tree, "ag-t1", "ag-t2"), "two rows of one section");
  assert.ok(!apart8(tree, "ag-t4", "ag-t5"), "two rows of one section");
});

test("D1: a done agent that was looked at (held in Done) takes the Done rail, not the Idle one", () => {
  AGENTS = [agent("t1", 3, "done", { focused: true }), agent("t2", 2, "done"), agent("t3", 1, "idle")];
  const m = mount();
  m.tree();
  AGENTS = [agent("t1", 3, "idle", { focused: true }), agent("t2", 2, "done"), agent("t3", 1, "idle")];
  const found = runs(m.tree());
  assert.deepEqual(found.map((r) => sorted(r.rows)), [["ag-t1", "ag-t2"], ["ag-t3"]]);
  assert.deepEqual(found.map((r) => r.color), [colorOf("done"), colorOf("idle")]);
});

test("D1, D4: a parent ranked by a blocked sub-agent sits in the Needs you rail with its sub-agent row", () => {
  AGENTS = [agent("t1", 3, "working"), agent("t2", 2, "blocked"), agent("t3", 1, "idle")];
  TERMINALS = [sub("t1.1", "t1", "blocked")];
  const tree = mount().tree();
  const found = runs(tree);
  assert.deepEqual(found.map((r) => r.rows), [["ag-t1", "sub-t1.1", "ag-t2"], ["ag-t3"]]);
  assert.deepEqual(found.map((r) => r.color), [colorOf("blocked"), colorOf("idle")]);
  assert.equal(walk(tree).filter(isBar).length, 2, "the sub-agent row has no rail of its own");
});

test("S4: the sub-agent row that is shown sits on t.raised, so its mark uses the raised surface; others keep sidebar", () => {
  // carbon idle gives a different color on "raised" and on "sidebar" (#868686 vs #808080), so a wrong surface fails.
  assert.notEqual(colorOf("idle", "raised"), colorOf("idle", "sidebar"), "the fixture tells the surfaces apart");
  AGENTS = [agent("t1", 1, "working")];
  TERMINALS = [sub("t1.1", "t1", "idle"), sub("t1.2", "t1", "idle")];
  SHOWN = "t1.1";
  const tree = mount().tree();
  assert.equal(tintOf(tree, byId(tree, "sub-t1.1"), "idle"), colorOf("idle", "raised"), "shown row: raised");
  assert.equal(tintOf(tree, byId(tree, "sub-t1.2"), "idle"), colorOf("idle", "sidebar"), "other row: sidebar");
});

test("D4: a sub-agent row is inside its parent's rail", () => {
  AGENTS = [agent("t1", 2, "working"), agent("t2", 1, "idle")];
  TERMINALS = [sub("t1.1", "t1", "idle")];
  const tree = mount().tree();
  assert.deepEqual(runOf(tree, "ag-t1")?.rows, ["ag-t1", "sub-t1.1"]);
  assert.deepEqual(runOf(tree, "ag-t2")?.rows, ["ag-t2"]);
});

test("Q9: a stored fold of a status section hides its rows and shows its one line", () => {
  AGENTS = FOUR();
  const m = mount();
  m.view.folded.add("sec-2");
  m.view.folded.add("sec-1");
  const tree = m.tree();
  assert.deepEqual(ids(tree).filter((id) => ROW.test(id)), ["ag-t1", "ag-t2"]);
  assert.ok(texts(byId(tree, "open-sec-2")).some((s) => s.startsWith("Working · 1")));
  assert.ok(texts(byId(tree, "open-sec-1")).some((s) => s.startsWith("Idle · 1")));
  assert.equal(runs(tree).length, 2);
});

// Pinned, Grouped by space, Archived

test("D3: Pinned keeps its title and fold, and a rail per run of one rank", () => {
  localStorage.setItem("pins", JSON.stringify(["t1", "t2", "t3"]));
  AGENTS = [agent("t1", 4, "blocked"), agent("t2", 3, "blocked"), agent("t3", 2, "idle"), agent("t4", 1, "working")];
  const m = mount();
  const tree = m.tree();
  const head = byId(tree, "pinned");
  assert.ok(head && head.onClick, "the Pinned header is drawn and folds");
  assert.ok(texts(head).includes("Pinned"));
  assert.deepEqual(runs(tree).map((r) => r.rows), [["ag-t1", "ag-t2"], ["ag-t3"], ["ag-t4"]]);
  assert.deepEqual(runs(tree).map((r) => r.color), [colorOf("blocked"), colorOf("idle"), colorOf("working")]);
  head.onClick({}, m.cx);
  const folded = m.tree();
  assert.deepEqual(ids(folded).filter((id) => ROW.test(id)), ["ag-t4"], "folded Pinned hides its rows");
  assert.deepEqual(runs(folded).map((r) => r.rows), [["ag-t4"]]);
});

test("D3: Grouped by space keeps the space titles and their fold, with a rail per run of one rank", () => {
  state.shared["agents.sort"] = "grouped";
  AGENTS = [agent("t1", 5, "working"), agent("t2", 4, "working"), agent("t3", 3, "idle"), agent("t4", 2, "working"), agent("t5", 1, "blocked", { space: "b", space_name: "beta" })];
  const m = mount();
  const tree = m.tree();
  assert.ok(byId(tree, "sp-a")?.onClick && byId(tree, "sp-b")?.onClick, "both space headers fold");
  assert.deepEqual(runs(tree).map((r) => r.rows), [["ag-t1", "ag-t2"], ["ag-t3"], ["ag-t4"], ["ag-t5"]]);
  assert.deepEqual(runs(tree).map((r) => r.color), [colorOf("working"), colorOf("idle"), colorOf("working"), colorOf("blocked")]);
  byId(tree, "sp-a").onClick({}, m.cx);
  const folded = m.tree();
  assert.deepEqual(ids(folded).filter((id) => ROW.test(id)), ["ag-t5"]);
  assert.deepEqual(runs(folded).map((r) => r.rows), [["ag-t5"]]);
});

test("D3: an agent with no known status has its own rail in the unknown color", () => {
  state.shared["agents.sort"] = "grouped";
  AGENTS = [agent("t1", 2, "idle"), agent("t2", 1, "unknown")];
  const found = runs(mount().tree());
  assert.deepEqual(found.map((r) => r.rows), [["ag-t1"], ["ag-t2"]]);
  assert.deepEqual(found.map((r) => r.color), [colorOf("idle"), colorOf("unknown")]);
});

test("D3: Archived keeps its title and fold, and a rail per run of one rank when open", () => {
  state.shared[KEY] = { spaces: [], agents: ["t1", "t2", "t3"] };
  AGENTS = [agent("t1", 4, "blocked"), agent("t2", 3, "blocked"), agent("t3", 2, "idle"), agent("t4", 1, "working")];
  const m = mount();
  const closed = m.tree();
  assert.ok(byId(closed, "ag-archived")?.onClick);
  assert.deepEqual(runs(closed).map((r) => r.rows), [["ag-t4"]], "folded: no rows, no rails for them");
  byId(closed, "ag-archived").onClick({}, m.cx);
  const open = runs(m.tree());
  assert.deepEqual(open.map((r) => r.rows), [["ag-t4"], ["ag-t1", "ag-t2"], ["ag-t3"]]);
  assert.deepEqual(open.slice(1).map((r) => r.color), [colorOf("blocked"), colorOf("idle")]);
});

// The rail (collapsed sidebar)

test("D6: the collapsed rail draws no rails, its sections are 8 px apart and its rows show the mark", () => {
  state.layout = RAIL;
  AGENTS = [agent("t1", 4, "blocked"), agent("t2", 3, "working"), agent("t3", 2, "working"), agent("t4", 1, "idle")];
  const tree = mount().tree();
  assert.equal(walk(tree).filter(isBar).length, 0, "no rails");
  assert.deepEqual(ids(tree).filter((id) => /^(rail-|open-)?sec-/.test(id)), [], "no section headers, rail buttons or fold lines");
  assert.ok(apart8(tree, "ag-t1", "ag-t2"), "Needs you to Working");
  assert.ok(apart8(tree, "ag-t3", "ag-t4"), "Working to Idle");
  assert.ok(!apart8(tree, "ag-t2", "ag-t3"), "two rows of one section");
  assert.ok(texts(byId(tree, "ag-t1")).includes("1") && texts(byId(tree, "ag-t4")).includes("4"), "numbers stay the index in the whole list");
  for (const [id, status] of [["ag-t1", "blocked"], ["ag-t2", "working"], ["ag-t4", "idle"]]) {
    assert.ok(hasMark(byId(tree, id), status, 12), `${id} shows the ${status} mark at 12 px`);
    assert.equal(tintOf(tree, byId(tree, id), status), colorOf(status, "sidebar"), `${id}: statusColor(${status}, sidebar)`);
  }
  assert.equal(roundDots(tree).length, 0, "no round dot");
});

test("S2, S3: a done rail row shows the check, and a working one turns", () => {
  state.layout = RAIL;
  AGENTS = [agent("t1", 2, "done"), agent("t2", 1, "working")];
  const tree = mount().tree();
  assert.ok(hasMark(byId(tree, "ag-t1"), "done", 12));
  assert.equal(tintOf(tree, byId(tree, "ag-t1"), "done"), colorOf("done", "sidebar"));
  assert.deepEqual(call(svgOf(byId(tree, "ag-t2"), "working"), "spin"), [900]);
});

// Marks in the list

test("S2: the tile badge shows the status mark, 11 px in a 15 px ring, in the status color on the badge surface", () => {
  AGENTS = [agent("t1", 4, "blocked"), agent("t2", 3, "done"), agent("t3", 2, "working"), agent("t4", 1, "idle")];
  const tree = mount().tree();
  for (const [id, status] of [["ag-t1", "blocked"], ["ag-t2", "done"], ["ag-t3", "working"], ["ag-t4", "idle"]]) {
    const row = byId(tree, id);
    const ring = walk(row).find((n) => call(n, "size")?.[0] === 15 && call(n, "rounded_full") && walk(n).some((m) => m.kind === "svg" && m.arg === markPath(status)));
    assert.ok(ring, `${id}: the ${status} mark sits in a 15 px ring`);
    assert.ok(hasMark(ring, status, 11), `${id}: the mark is 11 px`);
    assert.equal(tintOf(tree, ring, status), colorOf(status, "badge"), `${id}: color`);
    assert.equal(roundDots(row).length, 0, `${id}: no round dot`);
  }
});

test("S4: the blocked mark is the triangle plus a second layer for the \"!\" in the ink color", () => {
  AGENTS = [agent("t1", 1, "blocked")];
  const tree = mount().tree();
  const row = byId(tree, "ag-t1");
  assert.equal(tintOf(tree, row, "blocked-mark"), recipe("blocked", "badge").ink);
  assert.ok(!texts(byId(tree, "ag-t1")).includes("!"), "the \"!\" is not text");
});

test("S2, S3: a sub-agent row shows the mark of its status, and a working one turns", () => {
  AGENTS = [agent("t1", 1, "idle")];
  TERMINALS = [sub("t1.1", "t1", "working")];
  const tree = mount().tree();
  const row = byId(tree, "sub-t1.1");
  assert.ok(hasMark(row, "working", 12));
  assert.deepEqual(call(svgOf(row, "working"), "spin"), [900]);
  assert.equal(tintOf(tree, row, "working"), colorOf("working", "sidebar"));
  assert.equal(roundDots(row).length, 0);
});

test("S2: a folded group header shows the mark of its most urgent status, none when all are idle", () => {
  state.shared["agents.sort"] = "grouped";
  AGENTS = [agent("t1", 3, "idle"), agent("t2", 2, "blocked"), agent("t3", 1, "idle", { space: "b", space_name: "beta" })];
  const m = mount();
  m.view.folded.add("sp-a");
  m.view.folded.add("sp-b");
  const tree = m.tree();
  assert.ok(hasMark(byId(tree, "sp-a"), "blocked", 12));
  assert.equal(tintOf(tree, byId(tree, "sp-a"), "blocked"), colorOf("blocked", "sidebar"));
  assert.equal(anyMark(byId(tree, "sp-b")), false);
});

test("S3: a working mark in a folded group header turns", () => {
  state.shared["agents.sort"] = "grouped";
  AGENTS = [agent("t1", 2, "working"), agent("t2", 1, "idle")];
  const m = mount();
  m.view.folded.add("sp-a");
  const tree = m.tree();
  const head = byId(tree, "sp-a");
  assert.ok(hasMark(head, "working", 12));
  assert.deepEqual(call(svgOf(head, "working"), "spin"), [900]);
  assert.equal(tintOf(tree, head, "working"), colorOf("working", "sidebar"));
});

test("D1: in the Priority view an agent with no known status stays in the Idle rail, and its mark is the unknown dash", () => {
  AGENTS = [agent("t1", 3, "working"), agent("t2", 2, "idle"), agent("t3", 1, "unknown")];
  const tree = mount().tree();
  const found = runs(tree);
  assert.deepEqual(found.map((r) => r.rows), [["ag-t1"], ["ag-t2", "ag-t3"]], "one rail per section");
  assert.deepEqual(found.map((r) => r.color), [colorOf("working"), colorOf("idle")], "the Idle rail color");
  assert.ok(svgOf(byId(tree, "ag-t3"), "unknown"), "the unknown dash mark");
  assert.equal(roundDots(byId(tree, "ag-t3")).length, 0);
});
