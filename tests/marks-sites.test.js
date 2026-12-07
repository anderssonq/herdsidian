// S1, S2, S3, S4, S5 at the small call sites: the palette's agent row, the toast card badge and both Archived
// headers draw `statusMark` (files mods/<mod>/status/*.svg), never a round status dot. The pane header is in
// polish-pane. The tint is the one `statusColor(t, status, surface)` gives for the surface the site names, and it
// has 3:1 on the plain surface (checked here with a contrast written in the test).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, fakeCx, element, walk, findById } from "./support/mod-stubs.js";
import { CLEAR } from "../lib/tokens.js";
import { themeOf } from "./support/themes.js";
import { contrast, expectedColor, sidebarBackdrops, isHex, marks, anyMarks, sizeOf, tintOf, spinsOf, roundDots } from "./support/marks-kit.js";

const THEMES = ["carbon", "carbon_light", "catppuccin", "catppuccin_light", "midnight", "midnight_light", "nord", "nord_light"];
const STATUSES = ["working", "blocked", "done", "idle", "unknown"];
const carbon = themeOf("carbon");
// The sidebar sheet over its real backdrops (D5): glass off over chrome, glass on over white and over black; dark and light.
const SHEETS = [carbon, themeOf("carbon", { glass: true }), themeOf("nord_light"), themeOf("nord_light", { glass: true })];

const stubs = globalThis.__herdsidianStubs;
let AGENTS = [], SPACES = [], MACHINES = [];
stubs["gpui-kit"].image = (path) => element("image", path);
stubs["gpui-kit"].svg = (path) => element("svg", path);
let current = carbon;
stubs.herdr.theme = () => current;
stubs.herdr.spaces = () => SPACES;
stubs.herdr.panes = () => [];
stubs.herdr.machines = () => MACHINES;
stubs.herdr.terminals = () => [];
stubs.herdr.agents = () => AGENTS;
stubs.herdr.focused = () => null;
stubs.herdr.setAgentOrder = () => {};

const { paletteCard } = await import("../mods/herdsidian/palette-view.js");
const { cardView } = await import("../mods/herdsidian-toast/card-view.js");
const { default: Agents } = await import("../mods/guide-agents/main.js");
const { default: Spaces } = await import("../mods/guide-spaces/main.js");

const call = (node, name) => node.calls.findLast(([n]) => n === name)?.[1];
const byId = (tree, id) => walk(tree).find((n) => call(n, "id")?.[0] === id) ?? null;
const lower = (v) => String(v).toLowerCase();

// One mark of a status: the triangle (blocked) or the shape, at `size` px, tinted by the pushed color of `surface`
// and with 3:1 on `plain`; a blocked mark also has its "!" layer in the ink, 4.5:1 on the triangle.
function assertMark(root, mod, status, { size, surface, plain, t, nth = 0, label }) {
  const shape = marks(root, mod, status)[nth];
  assert.ok(shape, `${label}: mods/${mod}/status/${status}.svg is drawn`);
  assert.equal(sizeOf(shape), size, `${label}: ${size} px`);
  const want = expectedColor(t, status, surface);
  assert.ok(isHex(tintOf(shape)), `${label}: the tint is #rrggbb, got ${tintOf(shape)}`);
  assert.equal(lower(tintOf(shape)), lower(want.color), `${label}: the color pushed for surface "${surface}"`);
  assert.ok([].concat(plain).every((p) => contrast(tintOf(shape), p) >= 3), `${label}: 3:1 on the plain ${surface} (${[].concat(plain)})`);
  if (status === "blocked") {
    const bang = marks(root, mod, "blocked-mark")[nth];
    assert.ok(bang, `${label}: the "!" layer mods/${mod}/status/blocked-mark.svg is drawn`);
    assert.equal(lower(tintOf(bang)), lower(want.ink), `${label}: the "!" is in the ink`);
    assert.ok(["#000000", "#ffffff"].includes(lower(tintOf(bang))), `${label}: the "!" is black or white`);
    assert.ok(contrast(tintOf(bang), tintOf(shape)) >= 4.5, `${label}: the "!" has 4.5:1 on the triangle`);
  }
  return shape;
}

// ---- the palette's agent row (S2, S3, S4) ----

const MODEL = (agent) => ({
  input: {}, focus: {}, linking: null, tabs: [], top: null, empty: null, selected: null, window: null, preview: null, error: null, footer: [],
  sections: [{ kind: "agents", title: "Agents", rows: [{ kind: "agent", key: "agent:a1", label: "claude", detail: "", agent }] }],
});
const ON = { key() {}, tab() {}, choose() {}, scroll() {} };
const paletteRow = (t, status) => findById(
  paletteCard(t, MODEL({ status, program: { name: "claude" }, space_name: "alpha", title: "fix it" }), ON), "row-agent:a1");

for (const status of STATUSES) {
  test(`palette: the agent row of a ${status} agent draws the ${status} mark (12 px, the pill's 11 px for blocked) for surface "popover", in the 8 themes`, () => {
    for (const name of THEMES) {
      const t = themeOf(name), row = paletteRow(t, status);
      assert.ok(row, `${name}: the row is drawn`);
      assertMark(row, "herdsidian", status, { size: status === "blocked" ? 11 : 12, surface: "popover", plain: t.popover, t, label: `${name} palette row` });
      assert.equal(roundDots(row).length, 0, `${name}: no round status dot is left in the row`);
    }
  });
}

test("palette: a working mark turns (spin 900), the others stay still (S3)", () => {
  for (const status of STATUSES) {
    const row = paletteRow(carbon, status), [path] = marks(row, "herdsidian", status);
    assert.ok(path, `${status}: the mark is drawn`);
    assert.equal(spinsOf(path, row), status === "working", `${status}: spin(900) only while working`);
  }
});

test("palette: a blocked row shows only the Needs you pill with its 11 px triangle, no separate row mark; other rows hold one 12 px mark", () => {
  const blocked = paletteRow(carbon, "blocked");
  assert.equal(marks(blocked, "herdsidian", "blocked").length, 1, "one triangle: the pill's, no repeated row mark");
  assert.equal(marks(blocked, "herdsidian", "blocked-mark").length, 1, "one \"!\" layer");
  assert.ok(walk(blocked).some((n) => n.kids.includes("Needs you")), "the pill is drawn");
  for (const status of ["working", "done", "idle", "unknown"]) {
    assert.equal(anyMarks(paletteRow(carbon, status), "herdsidian").length, 1, `${status}: one mark and nothing else`);
  }
});

// ---- the toast card badge (S2, S4) ----

const NOW = 100000;
const CARD = (kind) => ({ id: 7, key: "pane-1", kind, login: null, title: "Claude Code finished", sub: "herdsidian · feat/x", letter: "C",
  icon: null, action: null, at: NOW, ttl: kind === "done" ? 5000 : null, expires: kind === "done" ? NOW + 5000 : null, left: null, entered: true, leaving: false });
const HANDLERS = { onGo() {}, onClose() {}, onCopy() {}, onOpen() {}, onHover() {} };
const badgeOf = (t, kind) => findById(cardView(CARD(kind), t, HANDLERS, NOW, { copied: false, cap: "⌘J", agoText: "now" }), "toast-badge-7");

for (const [kind, status, ring] of [["done", "done", 12], ["blocked", "blocked", 16]]) {
  test(`toast: the ${kind} badge draws the ${status} mark for surface "popover" inside its ${ring} px ring, in the 8 themes`, () => {
    for (const name of THEMES) {
      const t = themeOf(name), badge = badgeOf(t, kind);
      assert.ok(badge, `${name}: the badge is drawn`);
      const [shape] = marks(badge, "herdsidian-toast", status);
      assert.ok(shape, `${name}: mods/herdsidian-toast/status/${status}.svg is in the badge`);
      const size = sizeOf(shape);
      assert.ok(size >= 11 && size <= ring, `${name}: the mark is 11 px or more and fits the ${ring} px ring, got ${size}`);
      assertMark(badge, "herdsidian-toast", status, { size, surface: "popover", plain: t.popover, t, label: `${name} toast badge` });
      assert.equal(roundDots(badge).filter((n) => n !== badge).length, 0, `${name}: no round status dot inside the ring`);
    }
  });
}

test("toast: the ring keeps its popover fill and its size, and an error or info card has no badge", () => {
  const done = badgeOf(carbon, "done"), blocked = badgeOf(carbon, "blocked");
  assert.deepEqual([call(done, "size"), call(blocked, "size")], [[12], [16]]);
  assert.deepEqual([call(done, "bg"), call(blocked, "bg")], [[carbon.popover], [carbon.popover]]);
  for (const kind of ["error", "info"]) assert.equal(badgeOf(carbon, kind), null);
});

// ---- the Archived headers (S2, S4, S5) ----

const KEY = "herdsidian.archived";
const agent = (address, seq, over = {}) => ({ address, pane: `p-${address}`, status: "idle", seq, space: "a", space_name: "alpha", tab: "x", program: { key: "claude", name: "claude" }, focused: false, ...over });
const space = (id, over = {}) => ({ id, name: id, folder: `/r/${id}`, tabs: [], status: "idle", ...over });

beforeEach(() => {
  state.shared = { "herdsidian.settings": { contextInSidebar: false } };
  state.runs = []; state.commands = []; state.layout = { id: "root", children: [] };
  localStorage.removeItem("pins"); localStorage.removeItem("changed");
  current = carbon;
  AGENTS = []; SPACES = []; MACHINES = [{ name: null, layout: "ready" }];
});

function treeOf(View) {
  const view = new View(), cx = fakeCx();
  view.init({}, cx);
  return view.render(cx);
}

test("Agents: the Archived header draws the blocked mark at 11 px for surface \"sidebar\" when an archived agent is blocked", () => {
  SPACES = [space("a")];
  AGENTS = [agent("t1", 3, { status: "blocked" }), agent("t2", 2)];
  state.shared[KEY] = { spaces: [], agents: ["t1"] };
  const header = byId(treeOf(Agents), "ag-archived");
  assert.ok(header, "the header is drawn");
  for (const t of SHEETS) {
    current = t;
    const head = byId(treeOf(Agents), "ag-archived");
    assertMark(head, "guide-agents", "blocked", { size: 11, surface: "sidebar", plain: sidebarBackdrops(t), t, label: `agents archived (glass ${t.background === CLEAR ? "on" : "off"}, ${t.canvas})` });
  }
  assert.equal(roundDots(header).length, 0, "no round dot is left in the header");
  assert.equal(anyMarks(header, "guide-agents").length, 2, "the triangle and its \"!\" layer, nothing else");
});

test("Agents: the Archived header has no mark when no archived agent is blocked", () => {
  SPACES = [space("a")];
  AGENTS = [agent("t1", 3, { status: "blocked" }), agent("t2", 2)];
  state.shared[KEY] = { spaces: [], agents: ["t2"] };
  const header = byId(treeOf(Agents), "ag-archived");
  assert.ok(header, "the header is drawn");
  assert.equal(anyMarks(header, "guide-agents").length, 0);
  assert.equal(roundDots(header).length, 0);
});

test("Spaces: the Archived header draws the blocked mark at 11 px for surface \"sidebar\" when an archived space is blocked", () => {
  SPACES = [space("a"), space("b", { status: "blocked" })];
  state.shared[KEY] = { spaces: ["b"], agents: [] };
  const header = byId(treeOf(Spaces), "spaces-archived");
  assert.ok(header, "the header is drawn");
  for (const t of SHEETS) {
    current = t;
    const head = byId(treeOf(Spaces), "spaces-archived");
    assertMark(head, "guide-spaces", "blocked", { size: 11, surface: "sidebar", plain: sidebarBackdrops(t), t, label: `spaces archived (glass ${t.background === CLEAR ? "on" : "off"}, ${t.canvas})` });
  }
  assert.equal(roundDots(header).length, 0, "no round dot is left in the header");
  assert.equal(anyMarks(header, "guide-spaces").length, 2, "the triangle and its \"!\" layer, nothing else");
});

test("Spaces: the Archived header has no mark when no archived space is blocked", () => {
  SPACES = [space("a", { status: "blocked" }), space("b")];
  state.shared[KEY] = { spaces: ["b"], agents: [] };
  const header = byId(treeOf(Spaces), "spaces-archived");
  assert.ok(header, "the header is drawn");
  assert.equal(anyMarks(header, "guide-spaces").length, 0);
  assert.equal(roundDots(header).length, 0);
});

// ---- S5: a dot that is not a status stays ----

test("S5: the machine connection dot of Spaces stays a 6 px round dot in ansi2 (connected)", () => {
  SPACES = [space("a"), space("b", { machine: "devbox" })];
  const head = byId(treeOf(Spaces), "machine-local");
  assert.ok(head, "control: the machine header is drawn");
  const dots = roundDots(head).filter((n) => call(n, "size")?.[0] === 6);
  assert.equal(dots.length, 1);
  assert.deepEqual(call(dots[0], "bg"), [carbon.ansi2]);
  assert.equal(anyMarks(head, "guide-spaces").length, 0, "it is not a status mark");
});
