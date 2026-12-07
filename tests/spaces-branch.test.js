// Herdsidian 1.13.0, Spaces (B2, S2): the branch the status bar showed is a chip on the selected space's row, and a
// blocked space (row) or a blocked or done space (rail) shows the status mark in place of the round dot.
//
// Assumed of the build: the chip is a node with `max_w(90)` after the name, with the branch icon
// (mods/workspace-chrome/branch.svg) and the name; marks are the svg of mods/guide-spaces/status/<status>.svg inside an
// element sized 11.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, fakeCx, walk } from "./support/mod-stubs.js";
import { themeOf } from "./support/themes.js";
import { tokens, RADIUS } from "../lib/tokens.js";

const stubs = globalThis.__herdsidianStubs;
const THEME = themeOf("carbon");
let SPACES = [];
stubs.herdr.spaces = () => SPACES;
stubs.herdr.panes = () => [];
stubs.herdr.theme = () => THEME;

const { default: Spaces } = await import("../mods/guide-spaces/main.js");

const tokensMod = await import("../mods/guide-spaces/tokens.js");
const RAIL = { id: "root", children: [{ id: "sidebar", size: { px: 44 } }] };
const BRANCH_ICON = "mods/workspace-chrome/branch.svg";
const MARKS = "mods/guide-spaces/status/";
const call = (node, name) => node?.calls.find(([n]) => n === name)?.[1];
const byId = (tree, id) => walk(tree).find((n) => call(n, "id")?.[0] === id) ?? null;
const texts = (node) => walk(node).flatMap((n) => n.kids.filter((c) => typeof c === "string"));
const git = (over = {}) => ({ name: "herdr", branch: "spike", ahead: 0, behind: 0, repo: "[null,\"/r/.git\"]", linked: false, ...over });
const space = (id, over = {}) => ({ id, name: id, folder: `/r/${id}`, tabs: [], status: "idle", active: false, ...over });
const chipOf = (row) => walk(row).find((n) => call(n, "max_w")?.[0] === 90) ?? null;
const mark = (node, status, size = 11) => walk(node).some((n) => call(n, "size")?.[0] === size && walk(n).some((m) => m.kind === "svg" && m.arg === `${MARKS}${status}.svg`));
const anyMark = (node) => walk(node).some((n) => n.kind === "svg" && String(n.arg).startsWith(MARKS));
const roundDots = (node) => walk(node).filter((n) => call(n, "rounded_full") && Number(call(n, "size")?.[0]) <= 8);

// The color tinting the mark svg of `status`: its own text_color, else the nearest holder's, up to `root`.
function tint(root, status) {
  const svgNode = walk(root).find((n) => n.kind === "svg" && n.arg === `${MARKS}${status}.svg`);
  assert.ok(svgNode, `the ${status} mark is drawn`);
  const holders = [svgNode, ...walk(root).filter((n) => n !== svgNode && walk(n).includes(svgNode)).reverse()];
  return holders.map((n) => call(n, "text_color")?.[0]).find(Boolean);
}
const want = (status, surface = "sidebar") => {
  assert.equal(typeof tokensMod.statusColor, "function", "tokens.js exports statusColor");
  return tokensMod.statusColor(THEME, status, surface).color;
};

beforeEach(() => {
  state.shared = {}; state.runs = []; state.layout = { id: "root", children: [] };
  SPACES = [];
});

function mount(gits = {}) {
  const view = new Spaces(), cx = fakeCx();
  cx.timer = { every() {} };
  view.init({}, cx);
  for (const [folder, info] of Object.entries(gits)) view.git[JSON.stringify([null, folder])] = info;
  return { view, cx, tree: () => view.render(cx), row: (id) => byId(view.render(cx), `space-${id}`) };
}

// B2: the chip

test("B2: the selected space's row shows its branch in a chip after the name", () => {
  SPACES = [space("a", { active: true }), space("b")];
  const row = mount({ "/r/a": git({ ahead: 2 }) }).row("a");
  const chip = chipOf(row);
  assert.ok(chip, "a chip with max_w 90");
  assert.ok(texts(chip).includes("spike"));
  assert.ok(walk(chip).some((n) => n.kind === "svg" && n.arg === BRANCH_ICON), "the branch icon");
  const all = walk(row);
  const name = all.findIndex((n) => n.kids.includes("a"));
  const pills = all.findIndex((n) => n.kids.includes("↑2"));
  assert.ok(name >= 0 && pills >= 0, "the name and the pills are drawn");
  assert.ok(name < all.indexOf(chip), "after the name");
  assert.ok(all.indexOf(chip) < pills, "before the pills, which keep their place");
});

test("B2: the chip is 11 px muted text on the pill fill, and truncates", () => {
  SPACES = [space("a", { active: true })];
  const chip = chipOf(mount({ "/r/a": git({ branch: "feat/a-very-long-branch-name" }) }).row("a"));
  assert.ok(chip, "a chip with max_w 90");
  assert.deepEqual(call(chip, "bg"), [tokens(THEME).pill]);
  const own = walk(chip).filter((n) => call(n, "text_size")?.[0] === 11 && call(n, "text_color")?.[0] === THEME.muted);
  assert.ok(own.length > 0, "text_size 11 in the muted color");
  assert.ok(walk(chip).some((n) => call(n, "truncate")), "the name truncates");
  assert.ok(walk(chip).some((n) => call(n, "rounded")?.[0] <= RADIUS.card), "rounded like the pills");
});

test("B2: the space name keeps at least 60 px and truncates last", () => {
  SPACES = [space("alpha-space", { active: true })];
  const row = mount({ "/r/alpha-space": git() }).row("alpha-space");
  const name = walk(row).find((n) => n.kids.includes("alpha-space"));
  assert.ok(name);
  assert.deepEqual(call(name, "min_w"), [60]);
  assert.ok(call(name, "truncate"));
});

test("B2: in a short row the chip shrinks first and the name keeps its room (the name truncates last)", () => {
  SPACES = [space("alpha-space", { active: true })];
  const row = mount({ "/r/alpha-space": git({ branch: "feat/a-very-long-branch-name" }) }).row("alpha-space");
  const name = walk(row).find((n) => n.kids.includes("alpha-space"));
  const chip = chipOf(row);
  assert.ok(name && chip, "the name and the chip are drawn");
  const noShrink = (n) => Boolean(call(n, "flex_none") || call(n, "flex_shrink_0") || call(n, "flex_shrink")?.[0] === 0);
  const factor = (n) => call(n, "flex_shrink")?.[0] ?? 1; // 1 is the default
  assert.ok(!noShrink(name), "the name keeps shrinking as a last resort (no flex_none, flex_shrink_0, flex_shrink(0))");
  assert.equal(factor(name), 1, "the name's shrink factor is 1");
  // flex_1 ignores the initial size (basis 0): the name would never shrink from its full length, and the chip only
  // after the name is at 60 px. flex_auto (basis = content) or flex_grow without a zero basis keeps the content size.
  assert.ok(!call(name, "flex_1"), "the name is not flex_1 (basis 0)");
  const basis = call(name, "flex_basis")?.[0];
  assert.ok(!(basis === 0 || basis === "0" || basis === "0%" || basis === "0px"), "the name has no zero flex_basis");
  assert.deepEqual(call(name, "min_w"), [60]);
  assert.ok(call(name, "truncate"), "the name truncates when even 60 px are not there");
  assert.ok(call(chip, "flex_shrink")?.[0] >= 100, "the chip shrinks first and much faster: flex_shrink(n >= 100), since shrink is shared by factor x starting width");
  assert.ok(factor(chip) > factor(name), "chip shrink factor > name shrink factor");
  const minChip = call(chip, "min_w")?.[0];
  assert.ok(minChip >= 0 && minChip <= 24, "a small chip min_w, at most the icon width");
  assert.ok(walk(chip).some((n) => call(n, "truncate")), "the chip's name truncates");
});

test("B2: only the selected row has a chip", () => {
  SPACES = [space("a", { active: true }), space("b")];
  const m = mount({ "/r/a": git(), "/r/b": git({ branch: "other" }) });
  assert.ok(chipOf(m.row("a")));
  assert.equal(chipOf(m.row("b")), null);
  assert.ok(!texts(m.row("b")).includes("other"));
});

test("B2: a selected space that is not a repo has no chip", () => {
  SPACES = [space("a", { active: true })];
  assert.equal(chipOf(mount({ "/r/a": null }).row("a")), null);
  assert.equal(chipOf(mount().row("a")), null, "git not read yet");
});

test("B2: a selected repo with no branch (detached head) has no chip", () => {
  SPACES = [space("a", { active: true })];
  assert.equal(chipOf(mount({ "/r/a": git({ branch: null }) }).row("a")), null);
});

test("B2: a selected worktree row shows its own branch", () => {
  SPACES = [space("a"), space("w", { active: true })];
  const m = mount({ "/r/a": git({ branch: "main" }), "/r/w": git({ branch: "feat/w", linked: true }) });
  const chip = chipOf(m.row("w"));
  assert.ok(chip, "the worktree row, under its checkout, has the chip");
  assert.ok(texts(chip).includes("feat/w"));
});

test("B2: the row tooltip does not change", () => {
  SPACES = [space("a", { active: true })];
  const row = mount({ "/r/a": git({ ahead: 2, behind: 1 }) }).row("a");
  assert.deepEqual(call(row, "tooltip"), ["herdr · spike · ↑2 ↓1 · ⌃1"]);
});

test("B2: the rail shows no chip and no branch", () => {
  state.layout = RAIL;
  SPACES = [space("a", { active: true })];
  const tree = mount({ "/r/a": git() }).tree();
  assert.equal(chipOf(tree), null);
  assert.ok(!texts(tree).includes("spike"));
});

// S2: marks

test("S2: a blocked space row shows the blocked mark, 11 px, and no round dot", () => {
  SPACES = [space("a"), space("b", { status: "blocked" })];
  const m = mount();
  assert.ok(mark(m.row("b"), "blocked"));
  assert.equal(tint(m.row("b"), "blocked"), want("blocked"), "statusColor(blocked, sidebar)");
  assert.equal(roundDots(m.row("b")).length, 0);
  assert.equal(anyMark(m.row("a")), false, "the idle row has none");
});

test("S2: a done or working space row shows no mark (a row speaks up only when blocked)", () => {
  SPACES = [space("a", { status: "done" }), space("b", { status: "working" })];
  const m = mount();
  assert.equal(anyMark(m.row("a")), false);
  assert.equal(anyMark(m.row("b")), false);
});

test("S2: the blocked mark keeps the pills and the key cap in place", () => {
  state.shared["herdsidian.settings"] = { keyHints: "always" };
  SPACES = [space("b", { status: "blocked" })];
  const row = mount({ "/r/b": git({ ahead: 3, behind: 1 }) }).row("b");
  assert.ok(texts(row).includes("↑3") && texts(row).includes("↓1") && texts(row).includes("⌃1"));
  assert.ok(mark(row, "blocked"));
});

test("S2: the Archived header shows the blocked mark when an archived space is blocked", () => {
  state.shared["herdsidian.archived"] = { spaces: ["b"], agents: [] };
  SPACES = [space("a"), space("b", { status: "blocked" })];
  const head = byId(mount().tree(), "spaces-archived");
  assert.ok(head);
  assert.ok(mark(head, "blocked"));
  assert.equal(roundDots(head).length, 0);
});

test("S2: the rail glyph of a blocked or done space is the status mark, not a dot", () => {
  state.layout = RAIL;
  SPACES = [space("a", { status: "blocked" }), space("b", { status: "done" }), space("c", { status: "idle" }), space("d", { status: "working" })];
  const m = mount();
  assert.ok(mark(m.row("a"), "blocked"));
  assert.ok(mark(m.row("b"), "done"));
  assert.equal(tint(m.row("a"), "blocked"), want("blocked"));
  assert.equal(tint(m.row("b"), "done"), want("done"));
  assert.equal(anyMark(m.row("c")), false);
  assert.equal(anyMark(m.row("d")), false);
  for (const id of ["a", "b"]) assert.ok(!texts(m.row(id)).includes("●"), `${id}: no round dot glyph`);
});

test("S4: the active rail row is drawn on t.raised, so its mark uses the raised surface; other rows keep sidebar", () => {
  state.layout = RAIL;
  SPACES = [space("a", { status: "blocked", active: true }), space("b", { status: "blocked" })];
  const m = mount();
  assert.equal(tint(m.row("a"), "blocked"), want("blocked", "raised"), "active row: raised");
  assert.equal(tint(m.row("b"), "blocked"), want("blocked", "sidebar"), "other row: sidebar");
});

// F2 (owner default r1): the Search button of the rail lives at the top of the Spaces rail list.

const BOUND = [{ section: "global", action: "mod.open:herdsidian", keys: "cmd-k" }];

test("F2: the Spaces rail has a 28 px Search icon button at the top of the list", () => {
  state.layout = RAIL; state.keys = BOUND;
  SPACES = [space("a"), space("b")];
  const tree = mount().tree();
  const button = byId(tree, "spaces-rail-search");
  assert.ok(button, "spaces-rail-search is drawn");
  assert.ok(call(button, "size")?.[0] === 28 || (call(button, "w")?.[0] === 28 && call(button, "h")?.[0] === 28), "28 px");
  assert.ok(walk(button).some((n) => n.kind === "svg" && n.arg === "mods/workspace-chrome/search.svg"), "the search icon");
  assert.ok(!texts(button).includes("Search"), "icon only");
  const all = walk(tree);
  assert.ok(all.indexOf(button) < all.indexOf(byId(tree, "space-a")), "above the first row");
});

test("F2: the rail Search button is fixed above the scrolling list, so it stays visible with many spaces", () => {
  state.layout = RAIL; state.keys = BOUND;
  SPACES = Array.from({ length: 30 }, (_, i) => space(`s${i}`));
  const tree = mount().tree();
  const button = byId(tree, "spaces-rail-search");
  assert.ok(button, "spaces-rail-search is drawn");
  const scroller = walk(tree).find((n) => call(n, "overflow_y_scrollbar"));
  assert.ok(scroller, "the rail list scrolls");
  assert.ok(!walk(scroller).includes(button), "the button is not inside the scrolling list");
  const all = walk(tree);
  assert.ok(all.indexOf(button) < all.indexOf(scroller), "above it");
});

test("F2: the rail button's tooltip is Search plus the key unless Key hints is Off; a click runs the palette", () => {
  state.layout = RAIL; state.keys = BOUND;
  SPACES = [space("a")];
  for (const mode of ["always", "modifier"]) {
    state.shared["herdsidian.settings"] = { keyHints: mode };
    assert.match(String(call(byId(mount().tree(), "spaces-rail-search"), "tooltip")?.[0]), /^Search\s+(·\s*)?⌘K$/, mode);
  }
  state.shared["herdsidian.settings"] = { keyHints: "off" };
  assert.deepEqual(call(byId(mount().tree(), "spaces-rail-search"), "tooltip"), ["Search"]);
  const button = byId(mount().tree(), "spaces-rail-search");
  button.onClick({}, { stop_propagation() {} });
  assert.deepEqual(state.runs, [["mod.open", { name: "herdsidian" }]]);
});

test("F2: the wide Spaces list has no Search button", () => {
  state.keys = BOUND;
  SPACES = [space("a")];
  assert.equal(byId(mount().tree(), "spaces-rail-search"), null);
});
