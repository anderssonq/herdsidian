// The sidebar footer (layout-rework P1 to P4, B1, B3, B4, Q6): `herdsidian-status` with
// props { footer: true } draws one 44 px row (machine, Usage pill, Add machine, Settings), or on the
// rail the Settings button alone. The Usage pill is a ring and a percent; the card keeps the bars.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, fakeCx, settle, element, walk, findById, svgPaths } from "./support/mod-stubs.js";

const stubs = globalThis.__herdsidianStubs;
const hooks = { knownAgents: async () => [], panes: [], focused: null, agents: [], spaces: [], updates: { app: { ready: false } } };
stubs["gpui-base"].HoverCard = { new: (id) => element("hovercard", id) };
stubs.herdr.knownAgents = (...args) => hooks.knownAgents(...args);
stubs.herdr.panes = () => hooks.panes;
stubs.herdr.focused = () => hooks.focused;
stubs.herdr.agents = () => hooks.agents;
stubs.herdr.spaces = () => hooks.spaces;
stubs.herdr.updates = () => hooks.updates;
stubs.herdr.keys = () => [];
stubs.herdr.settings = () => ({ theme: "hs_nord_theme" });
const T = { foreground: "#ffffff", muted: "#888888", accent: "#00ff00", blocked: "#ff0000", canvas: "#101010", chrome: "#202020", background: "#101010", raised: "#303030", working: "#0000ff" };
stubs.herdr.theme = () => new Proxy(T, { get: (target, key) => (typeof key === "string" ? target[key] ?? "#808080" : undefined) });

const { default: Status } = await import("../mods/herdsidian-status/main.js");
const { usageStatusControl } = await import("../mods/herdsidian-status/usage-view.js");
const tk = await import("../mods/herdsidian-status/tokens.js");
const k = tk.tokens(T);

const AGENTS = [
  { key: "opencode", name: "opencode", icon: "icons/opencode.svg", tint: true, installed: true },
  { key: "codex", name: "Codex", icon: "icons/codex.svg", tint: true, installed: true },
  { key: "claude", name: "Claude Code", icon: "icons/claude.svg", tint: true, installed: true },
  { key: "kiro", name: "Kiro", icon: "icons/kiro.svg", tint: true, installed: true },
];
const FAR = "2099-01-01T00:00:00Z";
const claudeBody = (five) => `{"five_hour":{"utilization":${five},"resets_at":"${FAR}"},"seven_day":{"utilization":25.0,"resets_at":"${FAR}"}}\n200`;
const CODEX = '{"timestamp":"2026-10-31T19:45:27.541Z","payload":{"type":"token_count","rate_limits":{"primary":{"used_percent":61.0,"window_minutes":300,"resets_at":4102444800},"secondary":{"used_percent":53.0,"window_minutes":10080,"resets_at":4102444800},"plan_type":"plus"}}}';
const OPENCODE = "│Total Cost      $30.95 │\n│Input            4.1M │\n│Output         325.2K │\n";
const ok = (stdout) => ({ code: 0, stdout, stderr: "" });

let claudePercent;
beforeEach(() => {
  claudePercent = 42;
  state.exec = async (command, args) => {
    if (command === "opencode") return ok(OPENCODE);
    return ok(args[1].includes("curl") ? claudeBody(claudePercent) : CODEX);
  };
  state.shared = {}; state.runs = []; state.props = { footer: true };
  state.layout = { id: "root", children: [{ id: "sidebar", size: { px: 248 } }] };
  hooks.knownAgents = async () => AGENTS;
  hooks.panes = []; hooks.focused = null; hooks.agents = []; hooks.spaces = [];
  hooks.updates = { app: { ready: false } };
});

const railAt = (px) => { state.layout = { id: "root", children: [{ id: "sidebar", size: { px } }] }; };
const start = async () => {
  const view = new Status(), cx = fakeCx();
  view.init({ footer: true }, cx);
  await settle();
  return view;
};
const call = (node, name) => node.calls.find(([n]) => n === name)?.[1][0];
const lastCall = (node, name) => node.calls.filter(([n]) => n === name).at(-1)?.[1][0];
const has = (node, name) => node.calls.some(([n]) => n === name);
const hovercard = (view) => walk(view.render()).find((n) => n.kind === "hovercard");
const control = (view) => call(hovercard(view), "trigger");
const textsOf = (node, out = []) => {
  if (typeof node === "string") out.push(node);
  else if (node && typeof node === "object" && "kids" in node) {
    for (const kid of node.kids) textsOf(kid, out);
    for (const [name, args] of node.calls) if (name !== "child" && name !== "children") for (const a of args) if (a && typeof a === "object" && "kids" in a) textsOf(a, out);
  }
  return out;
};
const hover = async (view) => { await view.hoverUsage(true); await settle(); };
const focusProgram = (key) => {
  hooks.panes = [{ pane: "p1", terminal: "t1", program: { key } }];
  hooks.focused = { pane: "p1" };
};
const is28 = (node) => call(node, "size") === 28 || (call(node, "w") === 28 && call(node, "h") === 28);
const isDot = (node) => call(node, "size") === 6 && has(node, "rounded_full") && lastCall(node, "bg") === T.accent;
const ringOf = (node) => walk(node).find((n) => n.kind === "svg" && String(n.arg).includes("/ring/"));

// ---- the wide footer (P1, B1) ----

test("P1: one 44 px row: the machine, the Usage pill, then Add machine and Settings, in that order", async () => {
  const view = await start();
  const tree = view.render();
  assert.ok(call(tree, "h") === 44 || has(tree, "size_full"), "the row fills its 44 px block");
  assert.ok(has(tree, "items_center"));
  const order = walk(tree);
  const nameAt = order.findIndex((n) => n.kids.includes("This computer"));
  const cardAt = order.findIndex((n) => n.kind === "hovercard");
  const addAt = order.findIndex((n) => n.nodeId === "footer-add");
  const settingsAt = order.findIndex((n) => n.nodeId === "footer-settings");
  assert.ok(nameAt >= 0, "the machine name");
  assert.ok(nameAt < cardAt && cardAt < addAt && addAt < settingsAt, `order ${[nameAt, cardAt, addAt, settingsAt]}`);
  assert.ok(svgPaths(tree).includes("mods/workspace-chrome/monitor.svg"), "the machine icon");
});

test("P1: the machine name truncates and takes the free width; a remote machine shows its name and the server icon", async () => {
  hooks.spaces = [{ active: true, machine: "build-box" }];
  const view = await start();
  const tree = view.render();
  const name = walk(tree).find((n) => n.kids.includes("build-box"));
  assert.ok(name, "the machine name");
  const holder = walk(tree).find((n) => has(n, "flex_1") && walk(n).some((x) => x.kids.includes("build-box")));
  assert.ok(holder, "a flex_1 box holds the name");
  assert.ok(has(name, "truncate") || has(holder, "truncate"), "it truncates");
  assert.ok(svgPaths(tree).includes("mods/workspace-chrome/server.svg"));
  assert.ok(!textsOf(tree).includes("This computer"));
});

test("P1: Add machine and Settings are 28 px buttons with tooltips and today's actions", async () => {
  const view = await start();
  const tree = view.render();
  const add = findById(tree, "footer-add");
  const settings = findById(tree, "footer-settings");
  assert.ok(add && settings, "both buttons");
  assert.ok(is28(add), "add is 28 px");
  assert.ok(is28(settings), "settings is 28 px");
  assert.match(String(call(add, "tooltip")), /Add machine/);
  assert.match(String(call(settings, "tooltip")), /^Settings/);
  add.onClick({}, fakeCx());
  settings.onClick({}, fakeCx());
  assert.deepEqual(state.runs, [["mod.open", { name: "machine-add" }], ["app.settings", undefined]]);
});

test("P1: Settings keeps the accent dot only while an update is ready", async () => {
  let view = await start();
  assert.ok(!walk(findById(view.render(), "footer-settings")).some(isDot), "no dot without an update");
  hooks.updates = { app: { ready: true } };
  view = await start();
  assert.ok(walk(findById(view.render(), "footer-settings")).some(isDot), "dot with an update ready");
});

test("P5: with no footer prop and no status block in the live layout the footer is drawn (the old mounts keep working)", async () => {
  state.props = {};
  const view = new Status();
  view.init({}, fakeCx());
  await settle();
  assert.ok(findById(view.render(), "footer-settings"));
  assert.equal(control(view).nodeId, "usage");
});

// ---- B1, B3, B4: what leaves the status bar ----

test("B1, B3, B4: the footer has no branch, no agent counts and no Needs you pill", async () => {
  state.shared["herdsidian.settings"] = { keyHints: "always" };
  hooks.spaces = [{ active: true, branch: "main" }];
  hooks.agents = [{ pane: "p1", status: "working" }, { pane: "p2", status: "blocked" }];
  const view = await start();
  const tree = view.render();
  const texts = textsOf(tree);
  for (const text of ["main", "1 working", "2 agents", "Needs you", "⌘J"]) assert.ok(!texts.includes(text), text);
  assert.equal(findById(tree, "status-needs"), null);
  assert.ok(!svgPaths(tree).includes("mods/workspace-chrome/branch.svg"));
});

// ---- the rail (P4) ----

for (const px of [44, 76]) {
  test(`P4: on the ${px} px rail the footer is the Settings button alone, centered, with the machine in its tooltip`, async () => {
    railAt(px);
    hooks.spaces = [{ active: true, machine: "build-box" }];
    hooks.agents = [{ pane: "p1", status: "blocked" }];
    focusProgram("claude");
    const view = await start();
    const tree = view.render();
    assert.ok(has(tree, "items_center") && has(tree, "justify_center"), "centered");
    const settings = findById(tree, "footer-settings");
    assert.ok(settings && is28(settings));
    assert.equal(call(settings, "tooltip"), "Settings · build-box");
    settings.onClick({}, fakeCx());
    assert.deepEqual(state.runs, [["app.settings", undefined]]);
    assert.equal(findById(tree, "footer-add"), null, "no Add machine");
    assert.equal(findById(tree, "usage"), null, "no Usage");
    assert.equal(walk(tree).find((n) => n.kind === "hovercard"), undefined, "no hover card");
    assert.ok(!textsOf(tree).includes("build-box"), "no machine name");
    assert.deepEqual(svgPaths(tree).filter((p) => !/settings\.svg$/.test(p)), [], "only the Settings glyph");
  });
}

test("P4: the rail tooltip names this computer when no remote machine is active, and the rail keeps the update dot", async () => {
  railAt(44);
  hooks.updates = { app: { ready: true } };
  const view = await start();
  const settings = findById(view.render(), "footer-settings");
  assert.equal(call(settings, "tooltip"), "Settings · This computer");
  assert.ok(walk(settings).some(isDot), "the update dot");
  hooks.updates = { app: { ready: false } };
  assert.ok(!walk(findById((await start()).render(), "footer-settings")).some(isDot), "no dot without an update");
});

test("P4: the rail loads no Usage agents and starts no timer", async () => {
  railAt(44);
  let asked = 0;
  hooks.knownAgents = async () => { asked++; return AGENTS; };
  const timers = [];
  const cx = fakeCx();
  cx.timer.after = (ms) => { timers.push(["after", ms]); return { cancel() {} }; };
  cx.timer.every = (ms) => { timers.push(["every", ms]); return { cancel() {} }; };
  const view = new Status();
  view.init({ footer: true }, cx);
  await settle();
  view.render();
  view.render();
  await settle();
  assert.equal(asked, 0);
  assert.deepEqual(timers, [], "no timer");
});

// ---- the Usage pill (P2, Q6) ----

test("P2: the pill is the hover card trigger `usage`, anchored bottom_left, with today's timing and 280 px card", async () => {
  const view = await start();
  const card = hovercard(view);
  assert.equal(call(card, "anchor"), "bottom_left");
  assert.equal(call(card, "open_delay"), 0);
  assert.equal(call(card, "close_delay"), 150);
  assert.equal(call(call(card, "content"), "w"), 280);
  const pill = call(card, "trigger");
  assert.equal(pill.nodeId, "usage");
  assert.ok(has(pill, "flex_none"));
});

test("P2: after a hover the pill is a ring and the percent of the primary provider, nothing else", async () => {
  const view = await start();
  await hover(view);
  const pill = control(view);
  assert.deepEqual(svgPaths(pill), ["mods/herdsidian-status/ring/ring-040.svg"]);
  assert.deepEqual(textsOf(findById(pill, "usage-percent")), ["42%"]);
  assert.deepEqual(textsOf(pill), ["42%"], "no window label, no other provider");
  for (const id of ["usage-bar", "usage-fill", "usage-label", "usage-divider", "usage-other-codex", "usage-other-opencode", "usage-other-kiro"]) {
    assert.equal(findById(pill, id), null, id);
  }
  assert.equal(lastCall(findById(pill, "usage-percent"), "text_color"), T.foreground);
});

test("P2: the ring file follows the percent in 5 % steps", async () => {
  claudePercent = 63;
  const view = await start();
  await hover(view);
  assert.deepEqual(svgPaths(control(view)), ["mods/herdsidian-status/ring/ring-065.svg"]);
});

test("P2: the pill shows the provider of the focused pane, else the primary fallback", async () => {
  focusProgram("codex");
  let view = await start();
  await hover(view);
  assert.deepEqual(svgPaths(control(view)), ["mods/herdsidian-status/ring/ring-060.svg"]);
  assert.deepEqual(textsOf(control(view)), ["61%"]);
  focusProgram("zsh");
  view = await start();
  await hover(view);
  assert.deepEqual(textsOf(control(view)), ["42%"], "no provider in the pane: Claude Code, the first installed");
  hooks.focused = null;
  view = await start();
  await hover(view);
  assert.deepEqual(textsOf(control(view)), ["42%"], "nothing focused");
});

test("P2: from 90 % the ring and the percent use the blocked color pushed for the sidebar", async () => {
  assert.equal(typeof tk.statusColor, "function", "statusColor is in tokens.js");
  const blocked = tk.statusColor(stubs.herdr.theme(), "blocked", "sidebar").color;
  claudePercent = 93;
  const view = await start();
  await hover(view);
  const pill = control(view);
  assert.equal(lastCall(findById(pill, "usage-percent"), "text_color"), blocked);
  assert.equal(lastCall(ringOf(pill), "text_color"), blocked);
  assert.deepEqual(svgPaths(pill), ["mods/herdsidian-status/ring/ring-095.svg"]);
  claudePercent = 89;
  const below = await start();
  await hover(below);
  assert.notEqual(lastCall(findById(control(below), "usage-percent"), "text_color"), blocked);
  assert.notEqual(lastCall(ringOf(control(below)), "text_color"), blocked);
});

test("P2: before the first hover the pill is the provider icon and the dash, with no ring", async () => {
  focusProgram("codex");
  const view = await start();
  const pill = control(view);
  assert.deepEqual(svgPaths(pill), ["icons/codex.svg"]);
  assert.deepEqual(textsOf(pill), ["–"]);
  assert.deepEqual(textsOf(findById(pill, "usage-percent")), ["–"]);
});

test("Plan answer: with no percent the pill shows the provider icon in place of the ring, then the text", async () => {
  focusProgram("opencode");
  const view = await start();
  await hover(view);
  const pill = control(view);
  assert.deepEqual(svgPaths(pill), ["icons/opencode.svg"]);
  assert.deepEqual(textsOf(pill), ["$30.95"]);
  const order = walk(pill);
  assert.ok(order.findIndex((n) => n.kind === "svg") < order.findIndex((n) => n.kids.includes("$30.95")), "icon first");
});

test("Plan answer: Grok's $1.00 and Kiro's 12.35 cr read the same way (icon, then the text)", () => {
  const month = (extra) => ({ state: "ok", data: { kind: "month", month: "2026-11", credits: null, costUsd: null, tokens: null, sessions: 1, turns: 1, skipped: 0, at: null, ...extra } });
  const grok = { key: "grok", name: "Grok", icon: "icons/grok.svg", tint: true };
  const kiro = { key: "kiro", name: "Kiro", icon: "icons/kiro.svg", tint: true };
  const pillOf = (p, entry) => call(usageStatusControl(T, k, { providers: [p], view: () => entry, now: 0, onHover() {}, card: element("div") }), "trigger");
  const grokPill = pillOf(grok, month({ costUsd: 1 }));
  assert.deepEqual(svgPaths(grokPill), ["icons/grok.svg"]);
  assert.deepEqual(textsOf(findById(grokPill, "usage-percent")), ["$1.00"]);
  const kiroPill = pillOf(kiro, month({ credits: 12.346 }));
  assert.deepEqual(svgPaths(kiroPill), ["icons/kiro.svg"]);
  assert.deepEqual(textsOf(findById(kiroPill, "usage-percent")), ["12.35 cr"]);
  assert.equal(findById(kiroPill, "usage-label"), null, "no month label");
});

test("P2: no reading (loading, error) is the provider icon and a dash", () => {
  const claude = { key: "claude", name: "Claude Code", icon: "icons/claude.svg", tint: true };
  for (const entry of [{ state: "loading" }, { state: "error", error: "timeout" }]) {
    const pill = call(usageStatusControl(T, k, { providers: [claude], view: () => entry, now: 0, onHover() {}, card: element("div") }), "trigger");
    assert.deepEqual(svgPaths(pill), ["icons/claude.svg"]);
    assert.deepEqual(textsOf(findById(pill, "usage-percent")), ["–"]);
  }
});

test("P2: with no provider the pill says Usage and draws no icon", async () => {
  hooks.knownAgents = async () => [];
  const view = await start();
  const pill = control(view);
  assert.deepEqual(svgPaths(pill), []);
  assert.ok(textsOf(pill).includes("Usage"));
});

test("P2: the pill never carries the bar, the window label, the divider or the other providers, even with every reading in", async () => {
  const view = await start();
  await hover(view);
  const everything = walk(control(view)).map((n) => n.nodeId).filter(Boolean);
  for (const id of everything) assert.ok(!/^usage-(bar|fill|label|divider|other-)/.test(id), id);
});

test("P2: the card keeps its bars and lists every provider", async () => {
  const view = await start();
  await hover(view);
  const content = call(hovercard(view), "content");
  const text = textsOf(content).join(" | ");
  for (const name of ["Claude Code", "Codex", "opencode"]) assert.ok(text.includes(name), name);
  assert.match(text, /5 h \| 42%/);
  assert.ok(walk(content).some((n) => call(n, "h") === 4 && has(n, "rounded_full") && typeof call(n, "w") === "number"), "a bar in the card");
});

test("P2: with Usage off in Settings there is no pill, but the machine and both buttons stay", async () => {
  state.shared["herdsidian.settings"] = { usageInStatus: false };
  const execs = [];
  state.exec = async (command) => { execs.push(command); return ok(""); };
  const view = await start();
  const tree = view.render();
  assert.equal(findById(tree, "usage"), null);
  assert.equal(walk(tree).find((n) => n.kind === "hovercard"), undefined);
  assert.ok(textsOf(tree).includes("This computer"));
  assert.ok(findById(tree, "footer-add") && findById(tree, "footer-settings"));
  await view.hoverUsage(true);
  await settle();
  assert.deepEqual(execs, []);
});

// ---- the "!" at 90 % (ruling): never in the pill, a blocked mark beside the value in the card ----

const MARK_FILES = ["mods/herdsidian-status/status/blocked.svg", "mods/herdsidian-status/status/blocked-mark.svg"];

test("ruling: at 90 % and over the pill has no mark and no '!', only the blocked color", async () => {
  claudePercent = 93;
  const view = await start();
  await hover(view);
  const pill = control(view);
  assert.deepEqual(svgPaths(pill), ["mods/herdsidian-status/ring/ring-095.svg"]);
  assert.ok(!textsOf(pill).includes("!"));
  assert.deepEqual(textsOf(pill), ["93%"]);
});

test("ruling: the card shows the blocked mark (triangle and '!' layer) beside the window value at 90 % or more, and only there", async () => {
  claudePercent = 93;
  const view = await start();
  await hover(view);
  const content = call(hovercard(view), "content");
  const paths = svgPaths(content).filter((p) => p.includes("/status/"));
  assert.deepEqual(paths, MARK_FILES, "one mark, two layers, for the one window over 90 %");
  const rows = walk(content).filter((n) => MARK_FILES.every((f) => svgPaths(n).includes(f)));
  const row = rows.filter((n) => textsOf(n).includes("5 h")).at(-1);
  assert.ok(row, "a node holds both mark layers and the 5 h label");
  const rowText = textsOf(row).join(" | ");
  assert.match(rowText, /5 h/);
  assert.match(rowText, /93%/);
  assert.doesNotMatch(rowText, /7 d/, "the 7 d window (25 %) has no mark");
  const mark = walk(row).find((n) => n.kind === "svg" && n.arg === MARK_FILES[0]);
  assert.equal(call(mark, "size") ?? call(mark, "w"), 11);
  assert.equal(typeof tk.statusColor, "function", "statusColor is in tokens.js");
  const { color, ink } = tk.statusColor(stubs.herdr.theme(), "blocked", "raised");
  assert.equal(lastCall(mark, "text_color"), color, "the triangle is the blocked color pushed for the raised card");
  const layer = walk(row).find((n) => n.kind === "svg" && n.arg === MARK_FILES[1]);
  assert.equal(lastCall(layer, "text_color"), ink, "the '!' layer is the ink");
});

test("ruling: the card has no blocked mark below 90 %", async () => {
  claudePercent = 89;
  const view = await start();
  await hover(view);
  assert.deepEqual(svgPaths(call(hovercard(view), "content")).filter((p) => p.includes("/status/")), []);
});

test("the footer renders when updates() has no app (herdr-app check), with no update dot", async () => {
  for (const answer of [{}, undefined, { app: null }]) {
    hooks.updates = answer;
    for (const px of [248, 44]) {
      railAt(px);
      const view = await start();
      let tree;
      assert.doesNotThrow(() => { tree = view.render(); }, `updates() = ${JSON.stringify(answer)} at ${px} px`);
      const settings = findById(tree, "footer-settings");
      assert.ok(settings, "the Settings button is drawn");
      assert.ok(!walk(settings).some(isDot), "no update dot");
    }
  }
});
